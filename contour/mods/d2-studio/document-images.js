import { imageReferences, rebaseImageReferences } from "./model.js";
import { resolveImagePath } from "./image-paths.js";
import { isAbsolutePath } from "./paths.js";
export class HistoryImageError extends Error {}

export async function relocateDocumentImages(sources, fromPath, toPath, imageStore) {
  let replacements, imported, changed;
  for (let index = 0; index < sources.length; index++) {
    for (const icon of imageReferences(sources[index])) {
      if (isAbsolutePath(icon) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(icon) || icon.includes("${")) continue;
      if (!replacements) {
        replacements = new Map();
        imported = new Map();
        changed = new Set();
      }
      changed.add(index);
      if (replacements.has(icon)) continue;
      let original;
      try {
        original = resolveImagePath(icon, fromPath);
        if (!imported.has(original)) {
          const asset = await imageStore.importFile(original, toPath, fromPath);
          imported.set(original, asset.icon);
        }
      } catch (error) {
        if (index === 0) throw error;
        throw new HistoryImageError(`Cannot copy an image used only in undo history: ${icon}. ${error.message}`);
      }
      replacements.set(icon, imported.get(original));
    }
  }
  if (!replacements) return sources;
  return sources.map((source, index) => changed.has(index) ? rebaseImageReferences(source, replacements) : source);
}
