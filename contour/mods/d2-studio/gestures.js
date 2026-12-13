import { hitEdge } from "./geometry.js";
import { createResize } from "./resize.js";
import { resizeHandles, connectionHandles } from "./manipulation.js";

export function selectionFrame(view) {
  if (!view.selectionSize || view.selectedEdge || view.tool !== "select" || view.connectFrom || view.reconnect || view.labelEdit) return null;
  const node = view.selectionSize === 1 ? view.nodeById.get(view.selection.values().next().value) : null;
  const box = node ?? view.graphBounds(true);
  if (!box) return null;
  const handles = resizeHandles(box, view.camera.zoom);
  return { box, node, handles, ports: node ? connectionHandles(handles, view.camera.zoom) : [] };
}

// Pointer-down and hover share hit priorities, including labels over bend handles.
export function targetAt(view, point, modifiers, hover = false) {
  const z = view.camera.zoom;
  const near = h => h && Math.hypot(point.x - h.x, point.y - h.y) * z < 9;
  const frame = hover ? view.paintFrame : selectionFrame(view);
  if (frame && !modifiers.alt) {
    const handle = frame.handles.find(near);
    if (handle) return { kind: "resize", frame, handle, cursor: `${handle.cursor}_resize` };
    const port = frame.ports.find(near);
    if (port) return { kind: "connect", node: frame.node, port: port.side, cursor: "crosshair" };
  }
  const node = view.hitCanvasNode(point);
  const label = !node && view.hitArrowLabel(point, hover);
  if (label && !modifiers.alt && !modifiers.shift) return { kind: "label", edge: label, cursor: "grab" };
  if (view.selectedEdge && !modifiers.shift && !modifiers.alt) {
    const edge = view.edges.find(e => e.id === view.selectedEdge);
    const { handles } = view.edgeGeometry(edge);
    for (const end of ["source", "target"]) if (near(handles[end])) return { kind: "reconnect", end, edge, cursor: "crosshair" };
    const grip = edge.waypoints?.findIndex((_, i) => near(handles["waypoint" + i]));
    if (grip >= 0) return {kind:"waypoint", edge, grip, cursor:"grab"};
    if (near(handles.bend)) return { kind: "bend", edge, control: handles.bend, cursor: "grab" };
  }
  const cursor = modifiers.alt ? "copy" : "move";
  if (node) return { kind: "node", node, cursor };
  const edge = label || hitEdge(view.edges, view.allNodes, point, 7 / z, hover ? view.paintedEdges : null);
  if (edge) return { kind: "edge", edge, cursor: modifiers.alt ? cursor : "grab" };
  const box = frame?.box;
  if (box && !frame.node && point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height) return { kind: "group", cursor };
  return null;
}

export function beginSelection(view, base, event, cx) {
  const { shift, alt } = event.modifiers;
  const target = targetAt(view, base.point, event.modifiers);
  const previous = { nodes: [...view.selection], edges: [...view.edgeSelection] };
  if (!target) {
    view.drag = { ...base, kind: "marquee", append: shift, previous };
    if (!shift) { view.selection.clear(); view.edgeSelection.clear(); }
    view.syncInspector();
    return;
  }
  const { kind, node, edge, frame } = target;
  if (kind === "resize") {
    const box = { ...frame.box, width: Math.max(1, frame.box.width), height: Math.max(1, frame.box.height) };
    const plan = frame.node && !frame.node.container ? null : createResize(view.allNodes, view.edges, view.selection, view.edgeSelection, box);
    view.drag = { ...base, kind, node: box, plan, corner: target.handle.corner, cursor: target.cursor,
      targets: view.nodes.filter(n => !(plan?.nodeIds ?? view.selection).has(n.id)) };
  } else if (kind === "connect") {
    view.connectFrom = { node: node.id, port: target.port };
    view.drag = { ...base, kind };
  } else if (kind === "waypoint") {
    view.drag = { ...base, kind, edge, grip:target.grip, points:edge.waypoints };
  } else if (kind === "reconnect" || kind === "bend") {
    view.drag = { ...base, kind, edgeId: edge.id, end: target.end, control: target.control };
  } else if (kind === "label") {
    view.selectEdge(edge.id, cx);
    if (event.click_count === 2) view.startLabelEdit(cx);
    else view.drag = { ...base, kind, edge, offset: edge.labelOffset };
  } else {
    const edit = event.click_count === 2 && !alt && !shift && (node || edge);
    if (node && (edit || !view.selection.has(node.id))) view.select(node.id, cx);
    if (edge && (edit || !view.edgeSelection.has(edge.id))) view.selectEdge(edge.id, cx);
    if (edit) { view.startLabelEdit(cx); return; }
    if (edge && view.selectionSize === 1 && !alt && !shift) {
      const geometry = view.edgeGeometry(edge);
      if (!geometry.source.anchor || !geometry.target.anchor) {
        if (geometry.handles.bend) view.drag = { ...base, kind: "bend", edgeId: edge.id, control: geometry.handles.bend };
        return;
      }
    }
    // Defer Shift-click toggling until release so Shift can be held before dragging.
    const toggle = shift && !alt && (node || edge) ? { node: node?.id, edge: edge?.id } : null;
    view.startMove({ ...base, previous, toggle, duplicate: alt });
  }
}

export function canvasCursor(view) {
  if (view.drag) {
    if (view.drag.cursor) return view.drag.cursor;
    if (view.drag.kind === "move") return view.drag.duplicate ? "copy" : "move";
    if (["pan", "label", "bend"].includes(view.drag.kind)) return "grabbing";
    return "crosshair";
  }
  if (view.spaceHeld || view.tool === "hand") return "grab";
  if (view.tool !== "select" || view.connectFrom || view.reconnect) return view.tool === "text" ? "text" : "crosshair";
  return view.hover?.cursor || "default";
}
