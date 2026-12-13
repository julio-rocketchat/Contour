const DRIVE = /^[A-Za-z]:[\\/]/;
const SHARE = /^\/\/[^/]+\/[^/]+/;

// Keep the spelling of filesystem paths (including symlink/.. components and
// literal backslashes in POSIX paths). Use slashes for Windows paths in JS.
export function normalizePath(path) {
  if (!path.includes("\\") || (path.startsWith("/") && !path.startsWith("//"))) return path;
  return path.replace(/\\/g, "/");
}

export function isAbsolutePath(path) {
  return typeof path === "string" && (path.startsWith("/") || DRIVE.test(path) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(path));
}

export function basename(path) {
  path = normalizePath(path);
  const end = path.replace(/\/+$/, "");
  if (DRIVE.test(path) && end.length === 2) return "";
  return end.slice(end.lastIndexOf("/") + 1);
}

// A leading slash without a drive or share is a POSIX root, not a fully
// qualified Windows path. Callers resolving Windows assets need the volume.
export function volumeRoot(path) {
  return DRIVE.test(path) ? path.slice(0, 3) : SHARE.exec(path)?.[0];
}

export function dirname(path) {
  path = normalizePath(path);
  const root = volumeRoot(path) ?? (path.startsWith("/") ? "/" : ".");
  const end = path.replace(/\/+$/, "");
  const slash = end.lastIndexOf("/");
  return slash < root.length ? root : end.slice(0, slash);
}

export function joinPath(folder, name) {
  if (!folder) return normalizePath(name);
  folder = normalizePath(folder);
  if (!folder.startsWith("/") || folder.startsWith("//")) name = normalizePath(name);
  return `${folder.replace(/\/+$/, "")}/${name}`;
}

export function isValidName(name, windows) {
  if (typeof name !== "string" || !name.trim() || name === "." || name === ".." || /[\/\\\x00-\x1F\x7F-\x9F]/.test(name)) return false;
  if (!windows) return true;
  // Windows reserves device names even with an extension (e.g. NUL.d2).
  return name.length <= 255 && !/[<>:"|?*]|[. ]$/.test(name) &&
    !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i.test(name);
}
