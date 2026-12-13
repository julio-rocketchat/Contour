import { imageReferences, rebaseImageReferences } from './model.js';
import { resolveImagePath } from './image-paths.js';
import { basename, joinPath, normalizePath } from './paths.js';

// Both Herdr and Node pass job files to the same desktop helper. No D2 source,
// user-provided filenames or image bytes are interpolated into the probe.
export function d2Images(home, helper, withInput) {
  async function prepare(files, diagram, mode) {
    const results = [];
    // Bound the native job and its response, even for long, non-ASCII paths.
    for (let start = 0; start < files.length;) {
      let end = start, size = 0;
      while (end < files.length && end - start < 128) {
        const length = JSON.stringify(files[end]).length + 1;
        if (end > start && size + length > 250000) break;
        size += length;
        end++;
      }
      const output = await withInput(JSON.stringify(files.slice(start, end)), input =>
        helper('desktop', ['d2-images', input, home, diagram, mode], 120000));
      results.push(...JSON.parse(output));
      start = end;
    }
    if (mode !== 'preview') {
      const index = results.findIndex(item => item.error);
      if (index >= 0) throw new Error(`Image ${basename(files[index])}: ${results[index].error}`);
    }
    return results;
  }

  // Preview is cache-only. Repair changes only incompatible references in a
  // candidate. Copy is for a self-contained export with its own sidecar.
  async function document(source, path, mode, destination = path, cache) {
    const references = new Map(), pending = new Set();
    for (const ref of imageReferences(source)) {
      if (references.has(ref)) continue;
      const file = resolveImagePath(ref, path);
      references.set(ref, file);
      if (!cache?.has(file)) pending.add(file);
    }
    const files = [...pending];
    const assets = await prepare(files, destination, mode);
    const prepared = cache ?? new Map();
    for (let i = 0; i < files.length; i++) prepared.set(files[i], assets[i]);
    const replacements = new Map(), notices = [];
    for (const [ref, file] of references) {
      const asset = prepared.get(file);
      if (asset.error) {
        // A shape:image needs a real icon to remain valid D2. Mark it visibly
        // only in the temporary preview. Never publish a substitute.
        replacements.set(ref, joinPath(home, 'mods/d2-studio/unavailable.svg'));
        notices.push(`${basename(file)} unavailable: ${asset.error}`);
        continue;
      }
      const replacement = mode === 'preview' ? normalizePath(asset.filePath) : asset.icon;
      if (replacement && replacement !== ref) replacements.set(ref, replacement);
      if (asset.rasterized) notices.push(`${basename(file)}: using a high-resolution PNG for D2`);
      else if (asset.normalized && mode === 'repair') notices.push(`${basename(file)}: normalized SVG for D2`);
    }
    if (cache) for (const file of files) if (cache.get(file)?.error) cache.delete(file);
    return { source: rebaseImageReferences(source, replacements), notices };
  }
  return { prepare, document };
}
