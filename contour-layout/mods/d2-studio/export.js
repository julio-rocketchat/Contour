import { writeTextFile } from "herdr";
import { helper, withInput } from "./platform.js";
import { prepareExport, selectForExport } from "./export-scene.js";
import { assertEditable, parseDocument } from "./model.js";

export function exportSnapshot(source, selection) {
  assertEditable(source);
  return selectForExport(parseDocument(source), selection);
}

// The destination is always new: image-free SVG uses the host's null snapshot
// guard; the native helper publishes all other exports with an exclusive link.
export async function exportDiagram(options) {
  const { format, path, imageStore, documentPath, nodes } = options;
  if (typeof path !== "string" || !path) throw new Error("Choose an export destination.");
  for (const node of nodes) {
    if (node.icon || node.shape === "image") node.imageState = imageStore.state(node.icon, documentPath);
  }
  await imageStore.ready(nodes);
  const document = prepareExport(options);
  if (document.svg && !document.scene.primitives.some(primitive => primitive.type === "image")) {
    await writeTextFile(path, document.svg, null);
  } else {
    await withInput(JSON.stringify(document), input => helper("render_export", [input, format, path], 120000));
  }
  return path;
}
