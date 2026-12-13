import { basename, isAbsolutePath, isValidName, normalizePath } from "./paths.js";

export const BLANK_SOURCE = "vars: {\n  d2-config: {\n    layout-engine: tala\n  }\n}\n";

export function diagramName(value, windows = false) {
  if (/[\/\\\x00-\x1F\x7F-\x9F]/.test(value)) throw new Error("Names cannot contain slashes or control characters.");
  const name=value.trim().replace(/\.d2$/i,"").trimEnd();
  if (!name || name==="." || name==="..") throw new Error("Enter a canvas name.");
  if (windows && (!isValidName(name, true) || name.length + 3 > 255)) {
    throw new Error("Choose a valid Windows file name. Avoid reserved names, trailing dots and the characters < > : \" | ? *.");
  }
  return name;
}

// File recoveries are keyed by absolute path; untitled boards have a generated ID.
// The serialized value doubles as an optimistic concurrency token, including for
// records written before recovery supported multiple tabs.
function keyFor(id) {
  if (id.startsWith("untitled:") && isAbsolutePath(id.slice(9))) return id;
  return isAbsolutePath(id) ? `draft:${normalizePath(id)}` : `untitled:${id}`;
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export class DraftStore {
  constructor(storage) { this.override = storage; }
  get storage() { return this.override ?? localStorage; }

  token(id) { return this.storage.getItem(keyFor(id)) ?? null; }

  list() {
    const records = [];
    let damaged = 0;
    // Enumerate records, not the legacy index: an interrupted write can leave
    // a perfectly usable draft out of that index.
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key === "untitled:index" || key === "untitled:counter") continue;
      if (!key.startsWith("untitled:") && !key.startsWith("draft:")) continue;
      let id = key.slice(key.indexOf(":") + 1);
      if (key.startsWith("draft:") && !isAbsolutePath(id)) continue;
      // Older versions treated drive paths as untitled IDs. Keep these records
      // separate from file recoveries: they have no saved base to compare.
      if (key.startsWith("untitled:") && isAbsolutePath(id)) id = key;
      const draft = this.get(id);
      if (draft) records.push({ id, name: draft.name, updated: draft.updated, path: draft.path });
      else damaged++;
    }
    return { records: records.sort((a, b) => b.updated - a.updated), damaged };
  }

  has(id) { return this.token(id) !== null; }

  get(id) {
    const token = this.token(id);
    if (token === null) return null;
    let value;
    try { value = JSON.parse(token); } catch { return null; }
    if (typeof value?.source !== "string") return null;
    const path = isAbsolutePath(id) ? normalizePath(id) : null;
    if (path && typeof value.base !== "string") return null;
    const origin = value.originPath ?? (id.startsWith("untitled:") ? id.slice(9) : undefined);
    return { id: path ?? id, path, token, source: value.source, base: path ? value.base : null,
      name: path ? basename(path) : value.name || "Untitled",
      originPath: isAbsolutePath(origin) ? normalizePath(origin) : origin, created: value.created, updated: value.updated || 0 };
  }

  create() {
    const number = Number(this.storage.getItem("untitled:counter") || "0") + 1;
    this.storage.setItem("untitled:counter", String(number));
    return this.write({ id: newId(), name: number === 1 ? "Untitled" : `Untitled ${number}`, source: BLANK_SOURCE });
  }

  write({ id, name, source, base, originPath, created }) {
    const updated = Date.now(), path = isAbsolutePath(id) ? normalizePath(id) : null;
    if (path) id = path;
    if (isAbsolutePath(originPath)) originPath = normalizePath(originPath);
    const record = path ? { source, base, updated } : { id, name, source, originPath, created: created ?? updated, updated };
    const token = JSON.stringify(record);
    this.storage.setItem(keyFor(id), token);
    return { ...record, id, path, name, token };
  }

  rename(draft,name) {
    if (this.token(draft.id)!==draft.token) throw new Error("This draft changed in another tab. Reopen it from Drafts before renaming.");
    return this.write({...draft,name});
  }

  sync(previous, path, source, base, originPath, conflict = false) {
    if (path && source === base && !conflict) {
      if (previous) this.remove(previous);
      return null;
    }
    if (previous?.source === source && (!path || previous.base === base)) return previous;
    const id = path || previous.id;
    const name = path ? basename(path) : previous.name;
    if (this.token(id) !== (previous?.token ?? null)) {
      // Another tab saved, discarded or changed this record. Keep both versions.
      // Relative images still resolve from the original workspace until Save As.
      return this.write({ id: newId(), name: `${name.replace(/\.d2$/i, "")} (recovered)`, source, originPath });
    }
    return this.write({ id, name, source, base, created: previous?.created, originPath: previous?.originPath });
  }

  remove(draft) {
    const key = keyFor(draft.id);
    if (this.storage.getItem(key) !== draft.token) return false;
    this.storage.removeItem(key);
    if (this.storage.getItem("activeUntitled") === draft.id) this.storage.removeItem("activeUntitled");
    return true;
  }
}
