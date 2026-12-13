import { appHome, exec, window as hostWindow, writeTextFile } from "herdr";
import { joinPath } from "./paths.js";

// A check loads the module without a window. Don't cache that absence.
let desktop;
export function platform() {
  return desktop ??= hostWindow()?.platform;
}

export function canvasFont(family) {
  if (family !== "Helvetica") return family;
  return platform() === "windows" ? "Arial" : platform() === "linux" ? "Liberation Sans" : family;
}

export function shortcut(label) {
  if (platform() === "macos" || !/[⌘⇧⌥]/.test(label)) return label;
  return label.replace(/⇧⌘/g,"Ctrl+Shift+").replace(/⌥⌘/g,"Ctrl+Alt+")
    .replace(/⌘/g,"Ctrl+").replace(/⇧/g,"Shift+").replace(/⌥ ?/g,"Alt+").replace(/↵/g,"Enter");
}

// The Apple backends keep their existing native rendering and clipboard APIs.
// Other desktops use only the private environment created by setup_runtime.py.
export async function helper(name, args, timeout = 30000) {
  const home = appHome(), os = platform();
  const swift = os === "macos" && name !== "desktop" && name !== "icon-packs";
  const program = swift ? "swift" : os === "macos" ? "python3" :
    joinPath(home, os === "windows" ? "contour-runtime/Scripts/python.exe" : "contour-runtime/bin/python");
  const script = swift ? name.replace(/_/g,"-") + ".swift" : name + ".py";
  const flags = swift ? [] : ["-B", "-E", "-s", "-X", "utf8"];
  const result = await exec(program, [...flags, joinPath(home, "mods/d2-studio/" + script), ...args], { timeout });
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || name + " failed (" + result.code + ").");
  return result.stdout;
}

// Each document owns a private directory. Never reuse a host image path for
// different pixels, even after an undo, a document switch or a theme change.
export function labelStore(home) {
  let token, closed = false;
  const folder = () => 'contour-labels-' + token;
  const remove = () => helper('desktop', ['labels-stop', home, token]);
  return {
    path: index => `${folder()}/${index}.png`,
    async draw(lines, first, remaining) {
      if (!token) token = (await helper('desktop', ['labels-start', home])).trim();
      if (closed) { await remove(); return []; }
      const directory = joinPath(home, folder());
      await writeTextFile(joinPath(directory, 'lines.json'), JSON.stringify(lines), null);
      return JSON.parse(await helper('labels', [directory, String(first), String(remaining)]));
    },
    async close() {
      closed = true;
      if (token) await remove();
    },
  };
}

export function removeFile(path) {
  return helper("desktop", ["remove", path]);
}

// Herdr's exec has no stdin. Keep source out of argv and never overwrite a file.
export async function withInput(text, action) {
  const path = joinPath(appHome(), ".contour-" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".tmp");
  await writeTextFile(path, text, null);
  try { return await action(path); }
  finally { await removeFile(path); }
}
