import { imageReferences, rebaseImageReferences } from "./model.js";
import { resolveImagePath } from "./image-paths.js";

export async function relocateDocumentImages(sources, fromPath, toPath, imageStore) {
  let replacements, imported, changed;
  for (let index = 0; index < sources.length; index++) {
    for (const icon of imageReferences(sources[index])) {
      if (icon.startsWith("/") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(icon) || icon.includes("${")) continue;
      if (!replacements) {
        replacements = new Map();
        imported = new Map();
        changed = new Set();
      }
      changed.add(index);
      if (replacements.has(icon)) continue;
      const original = resolveImagePath(icon, fromPath);
      if (!imported.has(original)) {
        const asset = await imageStore.importFile(original, toPath);
        imported.set(original, asset.icon);
      }
      replacements.set(icon, imported.get(original));
    }
  }
  if (!replacements) return sources;
  return sources.map((source, index) => changed.has(index) ? rebaseImageReferences(source, replacements) : source);
}
