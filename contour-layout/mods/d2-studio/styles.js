import { parseDocument, patchNodes, patchEdge } from "./model.js";
import { fitNodeChanges, textStyle } from "./text.js";

const TEXT = ["fontFamily", "fontSize", "fontColor", "bold", "italic", "textAlign", "verticalAlign", "wrap"];
const SHARED = [...TEXT, "stroke"];
const NODE = [...SHARED, "fill", "strokeWidth", "dashed", "shadow"];
const RECTANGLE = [...NODE, "borderRadius"];
const EDGE = [...SHARED, "width", "dash", "cornerRadius", "headSize", "labelPlate"];
const DEFAULT_LINE_WIDTH = 1.5;

function fields(item, kind, from) {
  if (kind === "node" && item.shape === "text") return TEXT;
  if (kind === "node" && item.shape === "image") return [...SHARED, "fill"];
  if (from !== "any" && from !== kind) return SHARED;
  if (kind === "edge") return EDGE;
  return item.shape === "rectangle" ? RECTANGLE : NODE;
}

export function captureStyle(item, kind, colors) {
  const text = textStyle(item, kind), edge = kind === "edge", image = item.shape === "image";
  const values = {};
  for (const field of fields(item, kind, kind)) {
    switch (field) {
      case "fontFamily": values.fontFamily = item.fontFamily ?? "sans"; break;
      case "fontColor": values.fontColor = text.fontColor ?? (edge ? colors.muted : colors.fg); break;
      case "stroke": values.stroke = item.stroke ?? (image ? "transparent" : colors.stroke); break;
      case "fill": values.fill = item.fill ?? (image ? "transparent" : colors.node); break;
      case "strokeWidth": values.strokeWidth = item.strokeWidth ?? 1; break;
      case "dashed": case "shadow": values[field] = !!item[field]; break;
      case "width": values.width = item.width ?? DEFAULT_LINE_WIDTH; break;
      case "dash": values.dash = item.dash ?? false; break;
      case "cornerRadius": case "headSize": values[field]=item[field] ?? 10; break;
      case "labelPlate": values.labelPlate=!!item.labelPlate; break;
      case "borderRadius": values.borderRadius = item.borderRadius ?? 0; break;
      default: values[field] = text[field];
    }
  }
  return { kind, values };
}

// Avoid adding declarations or editor metadata for an already-effective default.
// Palette colors, in contrast, are part of the copied appearance.
const DEFAULTS = {
  node: captureStyle({ shape: "rectangle" }, "node", {}).values,
  edge: captureStyle({}, "edge", {}).values,
};

function stylePatch(item, kind, values, from, skipUnchanged) {
  const patch = {};
  for (const field of fields(item, kind, from)) {
    let value = values[field];
    if (value === undefined) continue;
    // The canvas default is fractional. Restore it by removing the integer D2 override.
    if (field === "width" && value === DEFAULT_LINE_WIDTH) value = null;
    if (skipUnchanged && value === (item[field] ?? (field === "width" ? null : DEFAULTS[kind][field]))) continue;
    patch[field] = value;
  }
  return patch;
}

export function rememberedStyle(item, kind, changes) {
  return stylePatch(item, kind, changes, kind, false);
}

export function applyStyles(source, nodeIds, edgeIds, style) {
  const selectedNodes = nodeIds instanceof Set ? nodeIds : new Set(nodeIds);
  const selectedEdges = edgeIds instanceof Set ? edgeIds : new Set(edgeIds);
  if (!selectedNodes.size && !selectedEdges.size) return source;
  const { nodes, edges } = parseDocument(source);
  const updates = [];
  for (const node of nodes) {
    if (node.anchor || !selectedNodes.has(node.id)) continue;
    const patch = stylePatch(node, "node", style.values, style.kind, true);
    if (Object.keys(patch).length) updates.push([node.id, fitNodeChanges(node, patch)]);
  }
  if (updates.length) source = patchNodes(source, updates);
  for (const edge of edges) {
    if (!selectedEdges.has(edge.id)) continue;
    const patch = stylePatch(edge, "edge", style.values, style.kind, true);
    if (Object.keys(patch).length) source = patchEdge(source, edge.id, patch);
  }
  return source;
}
