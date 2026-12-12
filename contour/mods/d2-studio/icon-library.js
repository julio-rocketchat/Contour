import { exec, readTextFile } from "herdr";

const FAVORITES_KEY = "iconLibrary:favorites:v1";
const RECENTS_KEY = "iconLibrary:recents:v1";
const MAX_FAVORITES = 20000;
const MAX_RECENTS = 100;
const ALIASES = {
  k8s: "kubernetes", kube: "kubernetes", aws: "amazon web services", amazon: "aws",
  gcp: "google cloud", google: "gcp", azure: "microsoft azure", msft: "microsoft",
  cncf: "cloud native computing foundation", db: "database", databases: "database",
  postgres: "postgresql", postgre: "postgresql", js: "javascript", ts: "typescript",
  auth: "authentication authorization identity", iam: "identity access management",
  s3: "simple storage service", ec2: "elastic compute cloud", vpc: "virtual private cloud",
};

function normalized(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9\u0080-\uffff]+/g, " ").trim();
}

function storedIds(key, maximum) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? Array.from(new Set(value.filter(id => typeof id === "string" && id.length <= 200))).slice(0, maximum) : [];
  } catch (_) { return []; }
}

function pagePath(home, path) {
  const root = `${home}/data/d2-studio-icon-packs/`;
  if (typeof path !== "string" || !path.startsWith(root) || path.slice(root.length).split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("Invalid icon-library metadata path.");
  }
  return path;
}

async function metadata(home, path) {
  const source = await readTextFile(pagePath(home, path));
  if (source === null) throw new Error("Icon-library metadata is missing. Reopen the library to prepare it again.");
  return JSON.parse(source);
}

async function readPages(home, paths) {
  if (!Array.isArray(paths) || paths.length > 2000) throw new Error("Invalid icon-library metadata pages.");
  const result = [];
  for (const path of paths) {
    const page = await metadata(home, path);
    if (!Array.isArray(page)) throw new Error("Invalid icon-library metadata page.");
    for (const item of page) result.push(item);
  }
  return result;
}

export class IconLibrary {
  constructor(home) {
    this.home = home.replace(/\/+$/, "");
    this.icons = [];
    this.packs = [];
    this.loaded = false;
    this._loading = null;
    this._mutations = Promise.resolve();
    this._favorites = new Set(storedIds(FAVORITES_KEY, MAX_FAVORITES));
    this._recents = storedIds(RECENTS_KEY, MAX_RECENTS);
    this._byId = new Map();
    this._search = new Map();
    this._categories = new Map();
  }

  async _command(action, value) {
    const args = [`${this.home}/mods/d2-studio/icon-packs.py`, action, this.home];
    if (value !== undefined) args.push(value);
    const result = await exec("/usr/bin/python3", args, { timeout: 600000 });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Could not prepare the local icon library.");
    const descriptor = JSON.parse(result.stdout);
    if (typeof descriptor.home !== "string" || !descriptor.home.startsWith("/")) throw new Error("Invalid canonical icon-library home.");
    this.home = descriptor.home;
    return descriptor;
  }

  async _adopt(indexPath) {
    const index = await metadata(this.home, indexPath);
    if (index.version !== 1 || !Array.isArray(index.packs) || index.packs.length > 100) throw new Error("Unsupported icon-library index.");
    const icons = await readPages(this.home, index.pages);
    if (icons.length > 20000) throw new Error("The local icon library exceeds its size limit.");
    const packsById = new Map(index.packs.map(pack => [pack.id, pack]));
    const byId = new Map(), search = new Map(), categories = new Map([["all", new Set()]]);
    for (const icon of icons) {
      const pack = packsById.get(icon.packId);
      if (!pack || byId.has(icon.id)) throw new Error("Invalid or duplicate icon-library record.");
      byId.set(icon.id, icon);
      const words = normalized([icon.name, icon.category, icon.packId, pack.name, ...(icon.tags || [])].join(" "));
      const tokens = words.split(" ");
      const expanded = [];
      for (const word of tokens) if (ALIASES[word]) expanded.push(ALIASES[word]);
      search.set(icon.id, normalized(`${words} ${expanded.join(" ")}`));
      if (!categories.has(icon.packId)) categories.set(icon.packId, new Set());
      categories.get(icon.packId).add(icon.category);
      categories.get("all").add(icon.category);
    }
    // Nothing observable changes until every page and search record is ready.
    Object.assign(this, { icons, packs: index.packs, _byId: byId, _search: search, _categories: categories, loaded: true });
  }

  async load() {
    if (this.loaded) return this;
    if (!this._loading) {
      this._loading = (async () => {
        const descriptor = await this._command("load");
        await this._adopt(descriptor.indexPath);
        return this;
      })().finally(() => { this._loading = null; });
    }
    return this._loading;
  }

  categories(pack = "all") {
    return Array.from(this._categories.get(pack) || []).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  }

  search({ query = "", pack = "all", category = "all", mode = "all", offset = 0, limit = 48 } = {}) {
    const tokens = normalized(query).split(" ").filter(Boolean).map(token => ALIASES[token] ? [token, ALIASES[token]] : [token]);
    const recent = mode === "recent" || mode === "recents";
    const favorite = mode === "favorite" || mode === "favorites";
    const source = recent ? this._recents.map(id => this._byId.get(id)).filter(Boolean) : this.icons;
    offset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
    limit = Number.isFinite(limit) ? Math.max(1, Math.min(240, Math.floor(limit))) : 48;
    const items = [];
    let total = 0;
    for (const icon of source) {
      if (pack !== "all" && icon.packId !== pack || category !== "all" && icon.category !== category) continue;
      if (favorite && !this._favorites.has(icon.id)) continue;
      const words = this._search.get(icon.id);
      if (tokens.length && !tokens.every(aliases => aliases.some(token => words.includes(token)))) continue;
      if (total >= offset && items.length < limit) items.push(icon);
      total++;
    }
    return { items, total };
  }

  toggleFavorite(id) {
    if (this._favorites.has(id)) this._favorites.delete(id);
    else {
      if (typeof id !== "string" || id.length > 200 || this._favorites.size >= MAX_FAVORITES) return false;
      this._favorites.add(id);
    }
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(this._favorites)));
    return this._favorites.has(id);
  }

  isFavorite(id) { return this._favorites.has(id); }

  recordUse(id) {
    if (typeof id !== "string" || id.length > 200) return;
    this._recents = [id, ...this._recents.filter(value => value !== id)].slice(0, MAX_RECENTS);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(this._recents));
  }

  asset(icon, appearance) {
    const record = typeof icon === "string" ? this._byId.get(icon) : icon;
    return record?.variants?.[appearance] || record?.asset || null;
  }

  _mutate(operation) {
    const result = this._mutations.then(operation);
    this._mutations = result.catch(() => {});
    return result;
  }

  _import(action, path) {
    return this._mutate(async () => {
      await this.load();
      const descriptor = await this._command(action, path);
      try {
        const report = await metadata(this.home, descriptor.reportPath);
        const skipped = await readPages(this.home, report.skippedPages);
        const warnings = await readPages(this.home, report.warningPages);
        await this._adopt(descriptor.indexPath);
        return { pack: report.pack, imported: report.imported, skipped, warnings };
      } catch (cause) {
        this.loaded = false;
        const error = new Error(`Icons were imported, but the library could not refresh: ${cause.message || cause}. Reopen the library to reload.`);
        error.committed = true;
        throw error;
      }
    });
  }

  importFolder(path) { return this._import("import-folder", path); }
  importZip(path) { return this._import("import-zip", path); }

  removePack(id) {
    return this._mutate(async () => {
      await this.load();
      const descriptor = await this._command("remove", id);
      try {
        await this._adopt(descriptor.indexPath);
      } catch (cause) {
        this.loaded = false;
        const error = new Error(`The pack was removed, but the library could not refresh: ${cause.message || cause}. Reopen the library to reload.`);
        error.committed = true;
        throw error;
      }
    });
  }
}
