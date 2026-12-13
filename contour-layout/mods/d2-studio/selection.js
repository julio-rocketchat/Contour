import { selectedTree } from "./hierarchy.js";
import { patchNodes, patchEdge } from "./model.js";

export function pointPlan(point) {
  return point && { original: point, preview: { ...point } };
}

// Pin the computed dimensions when positioning an implicit D2 container.
// Once it has a left attribute its frame is no longer derived from its children.
export function translatedNode(node, origin, dx, dy) {
  const position = { x: origin.x + dx, y: origin.y + dy };
  if (node.container && !node.pinned) {
    position.width = node.width;
    position.height = node.height;
  }
  return [node.id, position];
}

export function createMove(nodes, edges, nodeIds, edgeIds) {
  nodeIds = selectedTree(nodes,nodeIds);
  const plan = { nodeIds, nodes: [], edges: [], overrides: new Map(), dx: 0, dy: 0 };
  const byId = edgeIds.size ? new Map() : null;
  for (const node of nodes) {
    byId?.set(node.id, node);
    if (node.anchor || !nodeIds.has(node.id)) continue;
    const { x, y, width, height } = node;
    plan.nodes.push({ node, x, y, width, height });
  }

  // Only free endpoints participate in an edge transform. A hidden anchor
  // shared with an unselected edge needs a private preview and a split on save.
  const fixed = new Set(), anchors = new Map();
  if (byId) for (const edge of edges) {
    if (edgeIds.has(edge.id)) continue;
    if (byId.get(edge.source).anchor) fixed.add(edge.source);
    if (byId.get(edge.target).anchor) fixed.add(edge.target);
  }
  function track(node) {
    if (!node.anchor) return null;
    let item = anchors.get(node.id);
    if (!item) {
      const split = fixed.has(node.id);
      item = { node: split ? { ...node } : node, x: node.x, y: node.y, split };
      anchors.set(node.id, item);
      plan.nodes.push(item);
    }
    return item.split ? item : null;
  }
  for (const edge of edges) {
    const picked = edgeIds.has(edge.id);
    if (!picked && (!(edge.via || edge.waypoints?.length) || !nodeIds.has(edge.source) || !nodeIds.has(edge.target))) continue;
    const source = picked && byId.get(edge.source), target = picked && byId.get(edge.target);
    const sourcePoint = picked && track(source), targetPoint = picked && track(target);
    if (sourcePoint || targetPoint) {
      plan.overrides.set(edge.id, { source: sourcePoint?.node ?? source, target: targetPoint?.node ?? target });
    }
    plan.edges.push({ edge, source, target, sourcePoint, targetPoint, via: pointPlan(edge.via) });
  }
  return plan;
}

export function previewMove(plan, dx, dy) {
  if (dx === plan.dx && dy === plan.dy) return;
  const moving = dx !== 0 || dy !== 0;
  for (const item of plan.nodes) {
    item.node.x = item.x + dx;
    item.node.y = item.y + dy;
  }
  // Bends and manual waypoints are relative to the endpoints. Only via is absolute.
  for (const { edge, via } of plan.edges) {
    if (!via) continue;
    via.preview.x = via.original.x + dx;
    via.preview.y = via.original.y + dy;
    edge.via = moving ? via.preview : via.original;
  }
  plan.dx = dx;
  plan.dy = dy;
}

export function moveSource(source, plan) {
  const dx = Math.round(plan.dx), dy = Math.round(plan.dy);
  if (dx === 0 && dy === 0) return source;
  const updates = [];
  for (const item of plan.nodes) {
    if (!item.split) updates.push(translatedNode(item.node, item, dx, dy));
  }
  if (updates.length) source = patchNodes(source, updates);
  for (const { edge, sourcePoint, targetPoint, via } of plan.edges) {
    if (!sourcePoint && !targetPoint && !via) continue;
    const changes = {};
    if (sourcePoint) changes.sourcePoint = { x: sourcePoint.x + dx, y: sourcePoint.y + dy };
    if (targetPoint) changes.targetPoint = { x: targetPoint.x + dx, y: targetPoint.y + dy };
    if (via) changes.via = { x: via.original.x + dx, y: via.original.y + dy };
    source = patchEdge(source, edge.id, changes);
  }
  return source;
}
