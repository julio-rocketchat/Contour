import { parseDocument, patchNodes, patchEdge } from "./model.js";
import { edgeRoute } from "./geometry.js";
import { createMove, previewMove } from "./selection.js";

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
  const byId = new Map(nodes.map(node => [node.id, node]));
  const pickedNodes = new Set(nodeIds), pickedEdges = new Set(edgeIds);
  const selected = new Set(nodes.filter(node => !node.anchor && pickedNodes.has(node.id)).map(node => node.id));
  const items = [];
  for (const node of nodes) {
    if (selected.has(node.id)) items.push({ node, box: node, dx: 0, dy: 0 });
  }
  for (const edge of edges) {
    if (!pickedEdges.has(edge.id) || selected.has(edge.source) || selected.has(edge.target)) continue;
    const route = edgeRoute(edge, byId.get(edge.source), byId.get(edge.target), nodes);
    items.push({ edge, box: routeBounds(route), dx: 0, dy: 0 });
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

  const nodeDeltas = new Map();
  for (const item of items) {
    if (item.node && (item.dx !== 0 || item.dy !== 0)) nodeDeltas.set(item.node.id, item);
  }
  // Plans capture the original clipped endpoints before any real shape is moved.
  const arrowMoves = [];
  for (const item of items) {
    if (!item.edge || (item.dx === 0 && item.dy === 0)) continue;
    const plan = createMove(nodes, edges, new Set(), new Set([item.edge.id]));
    previewMove(plan, item.dx, item.dy);
    arrowMoves.push({ item, moved: plan.edges[0] });
  }
  if (nodeDeltas.size) source = patchNodes(source, Array.from(nodeDeltas, ([id, item]) =>
    [id, { x: Math.round(item.node.x + item.dx), y: Math.round(item.node.y + item.dy) }]));
  for (const { item, moved } of arrowMoves) {
    const changes = {
      sourcePoint: { x: Math.round(moved.sourceOrigin.x + item.dx), y: Math.round(moved.sourceOrigin.y + item.dy) },
      targetPoint: { x: Math.round(moved.targetOrigin.x + item.dx), y: Math.round(moved.targetOrigin.y + item.dy) },
      sourcePort: null, targetPort: null,
    };
    if (moved.via) changes.via = { x: moved.via.x + item.dx, y: moved.via.y + item.dy };
    if (moved.bendHandle) changes.bend = moved.edge.bend;
    source = patchEdge(source, item.edge.id, changes);
  }
  // Waypoints on attached arrows follow the average endpoint motion. In particular,
  // moving only one endpoint must not drag an outside shape or a shared anchor.
  for (const edge of edges) {
    if (!edge.via) continue;
    const from = nodeDeltas.get(edge.source), to = nodeDeltas.get(edge.target);
    if (!from && !to) continue;
    const dx = ((from?.dx ?? 0) + (to?.dx ?? 0)) / 2;
    const dy = ((from?.dy ?? 0) + (to?.dy ?? 0)) / 2;
    if (dx !== 0 || dy !== 0) source = patchEdge(source, edge.id, { via: { x: edge.via.x + dx, y: edge.via.y + dy } });
  }
  return source;
}
