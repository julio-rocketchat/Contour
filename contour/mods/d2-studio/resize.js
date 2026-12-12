import { patchNodes, patchEdge } from "./model.js";

// A point may be shared by multiple segments of a parsed D2 chain. Only
// replace it on the selected edge, never mutate the original metadata.
function pointPlan(point) {
  return point && { original: point, preview: { ...point } };
}

export function createResize(nodes, edges, nodeIds, edgeIds, box) {
  const plan = {
    box: { ...box }, nodes: [], edges: [], overrides: new Map(),
    minWidth: Math.min(1, box.width || 1), minHeight: Math.min(1, box.height || 1),
  };
  const byId = edgeIds.size ? new Map() : null;
  for (const node of nodes) {
    byId?.set(node.id, node);
    if (node.anchor || !nodeIds.has(node.id)) continue;
    const { x, y, width, height } = node;
    plan.nodes.push({ node, x, y, width, height });
    if (node.shape === "circle" || node.shape === "square") plan.proportional = true;
    // Apply the editor's size limits to each shape, not the group frame.
    // An imported shape below the minimum must not grow on pointer-down.
    plan.minWidth = Math.max(plan.minWidth, box.width * Math.min(1, 40 / width));
    plan.minHeight = Math.max(plan.minHeight, box.height * Math.min(1, 32 / height));
  }
  if (!byId) return plan;

  // In hand-edited D2, several arrows can reference one hidden anchor. Move
  // it once, or split off the picked endpoints if another arrow must stay put.
  const fixed = new Set(), anchors = new Map();
  for (const edge of edges) {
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
    if (!edgeIds.has(edge.id)) continue;
    const source = byId.get(edge.source), target = byId.get(edge.target);
    const sourcePoint = track(source), targetPoint = track(target);
    if (sourcePoint || targetPoint) {
      plan.overrides.set(edge.id, { source: sourcePoint?.node ?? source, target: targetPoint?.node ?? target });
    }
    const dx = target.x + (target.anchor ? 0 : target.width / 2) - source.x - (source.anchor ? 0 : source.width / 2);
    const dy = target.y + (target.anchor ? 0 : target.height / 2) - source.y - (source.anchor ? 0 : source.height / 2);
    if (source.anchor && target.anchor) {
      // Even the shortest disconnected arrow needs distinct integer endpoints.
      if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) {
        plan.minWidth = Math.max(plan.minWidth, box.width / Math.max(1, Math.abs(dx)));
      } else if (dy !== 0) {
        plan.minHeight = Math.max(plan.minHeight, box.height / Math.max(1, Math.abs(dy)));
      }
    }
    const curved = edge.routing === "curved";
    if (!sourcePoint && !targetPoint && !curved && !edge.via && !edge.labelOffset) continue;
    plan.edges.push({ edge, sourcePoint, targetPoint, via: pointPlan(edge.via), offset: pointPlan(edge.labelOffset),
      bend: edge.bend, dx, dy, span: curved ? Math.hypot(dx, dy) : null });
  }
  return plan;
}

function position(value, origin, next, scale) {
  return scale === 1 ? value + (next - origin) : next + (value - origin) * scale;
}

export function previewResize(plan, nextBox) {
  const { box } = plan;
  // Collinear arrow selections can have a zero span: translate that axis only.
  const sx = box.width ? Math.max(plan.minWidth, nextBox.width) / box.width : 1;
  const sy = box.height ? Math.max(plan.minHeight, nextBox.height) / box.height : 1;
  for (const { node, x, y, width, height } of plan.nodes) {
    node.x = position(x, box.x, nextBox.x, sx);
    node.y = position(y, box.y, nextBox.y, sy);
    if (!node.anchor) {
      node.width = width * sx;
      node.height = height * sy;
    }
  }
  for (const { edge, via, offset, bend, dx, dy, span } of plan.edges) {
    if (via) {
      via.preview.x = position(via.original.x, box.x, nextBox.x, sx);
      via.preview.y = position(via.original.y, box.y, nextBox.y, sy);
      edge.via = via.preview;
    }
    if (offset) {
      offset.preview.x = offset.original.x * sx;
      offset.preview.y = offset.original.y * sy;
      edge.labelOffset = offset.preview;
    }
    if (span !== null) {
      // Bend is signed distance normal to the chord. Its projected scale is
      // area scale divided by chord scale (sy for a horizontal arrow).
      const scale = sx === sy ? sx : span ? sx * sy * span / Math.hypot(dx * sx, dy * sy) : Math.sqrt(sx * sy);
      edge.bend = bend * scale;
    }
  }
}

function rounded(value, original, minimum = -Infinity) {
  return value === original ? original : Math.max(minimum, Math.round(value));
}

function changedPoint(point, original) {
  const x = rounded(point.x, original.x), y = rounded(point.y, original.y);
  return x === original.x && y === original.y ? null : { x, y };
}

// The caller commits this single source string against the drag-start source.
export function resizeSource(source, plan) {
  const updates = [];
  for (const item of plan.nodes) {
    if (item.split) continue;
    const { node } = item;
    const point = changedPoint(node, item);
    if (node.anchor) {
      if (point) updates.push([node.id, point]);
    } else {
      const width = rounded(node.width, item.width, 1), height = rounded(node.height, item.height, 1);
      if (point || width !== item.width || height !== item.height) {
        updates.push([node.id, { x: point?.x ?? item.x, y: point?.y ?? item.y, width, height }]);
      }
    }
  }
  if (updates.length) source = patchNodes(source, updates);
  for (const { edge, sourcePoint, targetPoint, bend, via, offset } of plan.edges) {
    const changes = {};
    const start = sourcePoint && changedPoint(sourcePoint.node, sourcePoint);
    const end = targetPoint && changedPoint(targetPoint.node, targetPoint);
    const waypoint = via && changedPoint(edge.via, via.original);
    if (start) changes.sourcePoint = start;
    if (end) changes.targetPoint = end;
    if (waypoint) changes.via = waypoint;
    if (edge.bend !== bend) changes.bend = edge.bend;
    if (offset && (edge.labelOffset.x !== offset.original.x || edge.labelOffset.y !== offset.original.y)) {
      changes.labelOffset = edge.labelOffset;
    }
    if (Object.keys(changes).length) source = patchEdge(source, edge.id, changes);
  }
  return source;
}
