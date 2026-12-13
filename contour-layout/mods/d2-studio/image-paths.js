import { dirname, isAbsolutePath, isValidName, joinPath, normalizePath, volumeRoot } from "./paths.js";

const LOCAL_ONLY = "Import a local image file. Remote URLs and embedded image URIs are not supported by this canvas.";

function localReference(reference) {
  if (typeof reference !== "string" || !reference.trim() || /[\x00-\x1f\x7f]/.test(reference)) throw new Error("An image file path without control characters is required.");
  if (!/^file:\/\//i.test(reference)) {
    if (/^(?:\/\\|\\\/)/.test(reference)) throw new Error(LOCAL_ONLY);
    if (isAbsolutePath(reference)) return normalizePath(reference);
    if (/^[A-Za-z][A-Za-z0-9+.-]*:|^\\\\/.test(reference)) throw new Error(LOCAL_ONLY);
    return reference;
  }
  const match = /^file:\/\/([^/]*)(\/[^?#]*)([?#].*)?$/i.exec(reference);
  if (!match) throw new Error("File URLs must contain an absolute path.");
  if (match[1] && match[1].toLowerCase() !== "localhost") throw new Error(LOCAL_ONLY);
  if (match[3]) throw new Error("Encode literal ? and # characters in image file URLs.");
  let path;
  try { path = decodeURIComponent(match[2]); }
  catch (_) { throw new Error("Image file URLs must contain valid percent-encoded paths."); }
  if (/[\x00-\x1f\x7f]/.test(path)) throw new Error("Image file URLs must not contain control characters.");
  // Encoded separators cannot occur inside a filename. Preserve literal
  // backslashes on POSIX, where they are not directory separators.
  if (/^\/[\\/]/.test(path) || /%2f/i.test(match[2]) || (/^\/[A-Za-z]:/.test(path) && /%5c/i.test(match[2]))) throw new Error(LOCAL_ONLY);
  return /^\/[A-Za-z]:[\\/]/.test(path) ? normalizePath(path.slice(1)) : path;
}

function shareRoot(path) {
  const share = /^\/\/([^/]+)\/([^/]+)/.exec(path);
  if (!share || /^[.?]+$/.test(share[1]) || /^\.{1,2}$/.test(share[2])) throw new Error(LOCAL_ONLY);
  return share[0];
}

export function resolveImagePath(icon, diagramPath) {
  let path = localReference(icon), base;
  if (/^[\\/](?!\/)/.test(path)) {
    // On Windows a rooted reference inherits the document's volume, never
    // the drive the desktop or CLI happened to launch from.
    if (diagramPath) base = localReference(diagramPath);
    const volume = base && volumeRoot(base);
    if (volume) path = joinPath(volume, path.slice(1));
    else if (path.startsWith("\\")) throw new Error(LOCAL_ONLY);
  } else if (!isAbsolutePath(path)) {
    base = localReference(diagramPath);
    if (!isAbsolutePath(base)) throw new Error("Relative image references require an absolute diagram path.");
    path = joinPath(dirname(base), path);
  }
  // A diagram on a share can use its own assets, but a document cannot
  // silently initiate a connection to another share or a device namespace.
  let root = path.startsWith("/") ? "/" : path.slice(0, 3);
  if (path.startsWith("//")) {
    const share = shareRoot(path);
    if (!base && diagramPath) base = localReference(diagramPath);
    if (!base || shareRoot(base).toLowerCase() !== share.toLowerCase()) throw new Error(LOCAL_ONLY);
    root = share + "/";
  }
  const parts = [];
  for (const part of path.slice(root.length).split("/")) {
    if (!part || part === ".") continue;
    if (root === "/") {
      // Only the filesystem can resolve link/.. correctly on POSIX.
      if (part !== ".." || parts.length) parts.push(part);
    } else if (part === "..") parts.pop();
    else {
      if (!isValidName(part, true)) throw new Error("Invalid Windows image path component: " + part);
      parts.push(part);
    }
  }
  return root + parts.join("/");
}
