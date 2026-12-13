import { parseDocument, patchNodes, patchEdge } from "./model.js";
import { edgeRoute } from "./geometry.js";
import { parent } from "./hierarchy.js";
import { translatedNode } from "./selection.js";

const OPERATIONS = new Set(["left", "hcenter", "right", "top", "vcenter", "bottom", "distribute-h", "distribute-v", "row", "column"]);

function routeBounds(route) {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of route) {
    x = Math.min(x, point.x);
    y = Math.min(y, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { x, y, width: right - x, height: bottom - y };
}

/** One source mutation; selected attached arrows follow shapes rather than count as items. */
export function arrangeSelection(source, nodeIds, edgeIds, operation) {
  if (!OPERATIONS.has(operation)) return source;
  const { nodes, edges } = parseDocument(source);
  const byId = new Map(), nodeItems = new Map(), items = [];
  const pickedNodes = new Set(nodeIds), pickedEdges = new Set(edgeIds);
  // The parser emits parents before children, even for implicit containers.
  // Let every descendant inherit the outermost selected frame's translation.
  for (const node of nodes) {
    byId.set(node.id, node);
    if (node.anchor) continue;
    const owner = nodeItems.get(parent(node.id));
    if (owner) nodeItems.set(node.id, owner);
    else if (pickedNodes.has(node.id)) {
      const item = { box: node, dx: 0, dy: 0 };
      nodeItems.set(node.id, item);
      items.push(item);
    }
  }
  for (const edge of edges) {
    if (!pickedEdges.has(edge.id)) continue;
    const start = byId.get(edge.source), end = byId.get(edge.target);
    if (!start.anchor || !end.anchor) continue;
    const route = edgeRoute(edge, start, end, nodes);
    items.push({ edge, start, end, box: routeBounds(route), dx: 0, dy: 0 });
  }
  const distribute = operation === "distribute-h" || operation === "distribute-v";
  if (items.length < (distribute ? 3 : 2)) return source;

  const horizontal = ["left", "hcenter", "right", "distribute-h", "row"].includes(operation);
  const axis = horizontal ? "x" : "y", size = horizontal ? "width" : "height";
  const delta = horizontal ? "dx" : "dy";
  if (operation === "row" || operation === "column") {
    const cross = horizontal ? "y" : "x", span = horizontal ? "height" : "width";
    const center = (Math.min(...items.map(i => i.box[cross])) + Math.max(...items.map(i => i.box[cross] + i.box[span]))) / 2;
    items.sort((a, b) => a.box[axis] - b.box[axis]);
    let position = items[0].box[axis];
    for (const item of items) {
      item[delta] = position - item.box[axis];
      item[horizontal ? "dy" : "dx"] = center - item.box[span] / 2 - item.box[cross];
      position += item.box[size] + 48;
    }
  } else if (distribute) {
    const ordered = [...items].sort((a, b) => a.box[axis] - b.box[axis]);
    const first = ordered[0], last = ordered[ordered.length - 1];
    const span = last.box[axis] + last.box[size] - first.box[axis];
    const gap = (span - ordered.reduce((total, item) => total + item.box[size], 0)) / (ordered.length - 1);
    let position = first.box[axis] + first.box[size] + gap;
    for (let index = 1; index < ordered.length - 1; index++) {
      const item = ordered[index];
      item[delta] = position - item.box[axis];
      position += item.box[size] + gap;
    }
  } else {
    const start = Math.min(...items.map(item => item.box[axis]));
    const end = Math.max(...items.map(item => item.box[axis] + item.box[size]));
    const fraction = operation === "hcenter" || operation === "vcenter" ? 0.5 :
      operation === "right" || operation === "bottom" ? 1 : 0;
    const position = start + (end - start) * fraction;
    for (const item of items) item[delta] = position - item.box[axis] - item.box[size] * fraction;
  }

  // Round the translation once, not each child position independently.
  for (const item of items) {
    item.dx = Math.round(item.dx);
    item.dy = Math.round(item.dy);
  }
  const updates = [];
  for (const [id, { dx, dy }] of nodeItems) {
    if (!dx && !dy) continue;
    const node = byId.get(id);
    updates.push(translatedNode(node, node, dx, dy));
  }
  if (updates.length) source = patchNodes(source, updates);
  for (const { edge, start, end, dx, dy } of items) {
    if (!edge || (!dx && !dy)) continue;
    const changes = {
      sourcePoint: { x: start.x + dx, y: start.y + dy },
      targetPoint: { x: end.x + dx, y: end.y + dy },
    };
    if (edge.via) changes.via = { x: edge.via.x + dx, y: edge.via.y + dy };
    source = patchEdge(source, edge.id, changes);
  }
  // Waypoints on attached arrows follow the average endpoint motion. In particular,
  // moving only one endpoint must not drag an outside shape or a shared anchor.
  for (const edge of edges) {
    if (!edge.via) continue;
    const from = nodeItems.get(edge.source), to = nodeItems.get(edge.target);
    if (!from && !to) continue;
    const dx = ((from?.dx ?? 0) + (to?.dx ?? 0)) / 2;
    const dy = ((from?.dy ?? 0) + (to?.dy ?? 0)) / 2;
    if (dx !== 0 || dy !== 0) source = patchEdge(source, edge.id, { via: { x: edge.via.x + dx, y: edge.via.y + dy } });
  }
  return source;
}
