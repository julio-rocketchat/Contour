function localReference(reference) {
  if (typeof reference !== "string" || !reference.trim() || /[\x00-\x1f\x7f]/.test(reference)) throw new Error("An image file path without control characters is required.");
  if (!/^file:\/\//i.test(reference)) return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(reference) ? null : reference;
  const match = /^file:\/\/([^/]*)(\/[^?#]*)([?#].*)?$/i.exec(reference);
  if (!match) throw new Error("File URLs must contain an absolute path.");
  if (match[1] && match[1].toLowerCase() !== "localhost") return null;
  if (match[3]) throw new Error("Encode literal ? and # characters in image file URLs.");
  let path;
  try { path = decodeURIComponent(match[2]); }
  catch (_) { throw new Error("Image file URLs must contain valid percent-encoded paths."); }
  if (/[\x00-\x1f\x7f]/.test(path)) throw new Error("Image file URLs must not contain control characters.");
  return path;
}

export function resolveImagePath(icon, diagramPath) {
  let path = localReference(icon);
  if (path === null) return icon;
  if (!path.startsWith("/")) {
    const base = localReference(diagramPath);
    if (base === null || !base.startsWith("/")) throw new Error("Relative image references require an absolute diagram path.");
    path = base.slice(0, base.lastIndexOf("/") + 1) + path;
  }
  const parts = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return "/" + parts.join("/");
}
