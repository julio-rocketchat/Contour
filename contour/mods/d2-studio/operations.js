import {
  addNode, assertEditable, declarationWriter, deleteItems, imageReferences, nodeKey, parseDocument,
  parseNodeKey, patchEdge, patchNode, validateColor,
} from "./model.js";
import { SEP, leaf, parent, selectedTree } from "./hierarchy.js";
import { createMove, previewMove, moveSource } from "./selection.js";
import { captureStyle, rememberedStyle } from "./styles.js";
import { equalSides } from "./shapes.js";
import { fitNodeChanges } from "./text.js";
import { edgeLabelBox, edgeRoute, invalidateRoutes } from "./geometry.js";

// Keep the initial handles for the whole transaction. Deleting a parallel
// arrow must not silently retarget a later operation to its successor.
function indexIds(graph, handles, next) {
  const nodes = new Map(), edges = new Map(), byName = new Map();
  for (const { id } of graph.nodes) {
    const name = nodeKey(id);
    nodes.set(id, name);
    byName.set(name, { kind: "node", id });
  }
  for (const [i, edge] of graph.edges.entries()) {
    if (!handles[i]) {
      const pair = `(${nodes.get(edge.source)} ${edge.operator} ${nodes.get(edge.target)})`;
      const n = next.get(pair) ?? 0;
      handles[i] = `${pair}[${n}]`;
      next.set(pair, n + 1);
    }
    edges.set(edge.id, handles[i]);
    byName.set(handles[i], { kind: "edge", id: edge.id });
  }
  function resolve(name) {
    const item = byName.get(name);
    if (!item) throw new Error(`Unknown diagram ID ${JSON.stringify(name)}. Inspect the diagram for available IDs.`);
    return item;
  }
  function selection(ids) {
    if (!Array.isArray(ids)) throw new Error("Expected an array of diagram IDs.");
    const nodeIds = new Set(), edgeIds = new Set();
    for (const name of ids) {
      const { kind, id } = resolve(name);
      (kind === "node" ? nodeIds : edgeIds).add(id);
    }
    return { nodeIds, edgeIds };
  }
  return { node: id => nodes.get(id), edge: id => edges.get(id), resolve, selection };
}

export function diagramIds(graph) {
  return indexIds(graph, [], new Map());
}

function styleOf(item, kind) {
  // Without a canvas palette, absent colors should stay theme-dependent.
  const { values } = captureStyle(item, kind, {});
  for (const key of ["fill", "stroke", "fontColor", "sketch", "opacity"]) {
    if (item[key] !== undefined) values[key] = item[key];
    else if (values[key] === undefined) delete values[key];
  }
  return values;
}

export function inspectDiagram(source, ids = []) {
  const graph = parseDocument(source), names = diagramIds(graph);
  const { nodeIds, edgeIds } = names.selection(ids);
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const adjacent = new Set(), nodes = [], neighbors = [], edges = [];
  invalidateRoutes(graph.nodes);
  for (const edge of graph.edges) {
    if (ids.length && !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)) continue;
    if (ids.length) {
      adjacent.add(edge.source);
      adjacent.add(edge.target);
    }
    const a = byId.get(edge.source), b = byId.get(edge.target);
    const { operator, label, routing, bend, via, waypoints, sourcePort, targetPort, labelOffset, startHead, endHead } = edge;
    edges.push({
      id: names.edge(edge.id), from: names.node(edge.source), to: names.node(edge.target), operator, label,
      routing, bend, via, sourcePort, targetPort, labelOffset: labelOffset ?? null,
      ...(waypoints && { waypoints }), ...(startHead && { startHead }), ...(endHead && { endHead }),
      style: styleOf(edge, "edge"), route: edgeRoute(edge, a, b, graph.nodes),
      ...(label && { labelBox: edgeLabelBox(edge, a, b, graph.nodes) }),
    });
  }
  for (const node of graph.nodes) {
    const selected = !ids.length || nodeIds.has(node.id);
    if (!selected && !adjacent.has(node.id)) continue;
    const { id, label, shape, x, y, width, height, pinned, container, anchor, blockLanguage } = node;
    (selected ? nodes : neighbors).push({
      id: names.node(id), label, shape, x, y, width, height, pinned, icon: node.icon ?? null,
      ...(parent(id) && { parent: names.node(parent(id)) }), ...(container && { container }),
      ...(anchor && { anchor }), ...(blockLanguage && { blockLanguage }), style: styleOf(node, "node"),
    });
  }
  const icons = ids.length ? nodes.concat(neighbors).map(n => n.icon).filter(Boolean) : imageReferences(source);
  return {
    counts: { nodes: graph.nodes.length, edges: graph.edges.length }, nodes, edges,
    ...(ids.length && { neighbors }), icons: [...new Set(icons)],
    warnings: graph.warnings.map(message => message.replaceAll(SEP, ".")),
  };
}

const shared = ["stroke", "fontFamily", "fontSize", "fontColor", "bold", "italic", "textAlign", "verticalAlign", "wrap", "sketch"];
const styles = {
  node: new Set([...shared, "fill", "strokeWidth", "dashed", "borderRadius", "opacity", "shadow"]),
  edge: new Set([...shared, "width", "dash", "cornerRadius", "headSize", "labelPlate"]),
};
const attributes = {
  node: new Set(["label", "x", "y", "width", "height", "shape", "icon"]),
  edge: new Set(["label", "operator", "routing", "bend", "via", "waypoints", "sourcePort", "targetPort", "labelOffset", "startHead", "endHead"]),
};
const aliases = new Map([
  ["foreground", "fontColor"], ["font-color", "fontColor"], ["font", "fontFamily"], ["font-size", "fontSize"],
  ["stroke-width", "strokeWidth"], ["border-radius", "borderRadius"],
]);

function object(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${name} must be an object.`);
}

function changes(fields, kind) {
  const result = {};
  function put(name, value, style) {
    let key = aliases.get(name) ?? name;
    if (kind === "edge" && key === "strokeWidth") key = "width";
    if (kind === "edge" && key === "dashed") key = "dash";
    if (!styles[kind].has(key) && (style || !attributes[kind].has(key))) {
      throw new Error(`Unsupported ${kind} field: ${style ? "style." : ""}${name}.`);
    }
    if (Object.hasOwn(result, key)) throw new Error(`Duplicate ${kind} field: ${key}.`);
    if (key === "fill" || key === "stroke") validateColor(value, key);
    if ((key === "label" || key === "icon") && typeof value === "string" && value.includes("${")) {
      throw new Error(`${key} cannot contain D2 variable substitutions.`);
    }
    if (kind === "edge" && key === "width") {
      value = rememberedStyle(null, "edge", { width: value }).width;
      if (value !== null && (!Number.isInteger(value) || value < 0 || value > 15)) throw new Error("Edge width must be 0-15 or the canvas default 1.5.");
    } else if (["x", "y", "width", "height", "borderRadius"].includes(key) && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error(`${key} must be a nonnegative integer.`);
    }
    result[key] = value;
  }
  for (const [key, value] of Object.entries(fields)) {
    if (key === "style") {
      object(value, "style");
      for (const [name, field] of Object.entries(value)) put(name, field, true);
    } else put(key, value, false);
  }
  return result;
}

function findNode(graph, names, name) {
  const { kind, id } = names.resolve(name);
  const node = kind === "node" && graph.nodes.find(n => n.id === id);
  if (!node || node.anchor) throw new Error(`Expected a visible node ID, got ${name}.`);
  return node;
}

// Use the editor grid unless an anchor is specified. Only the new node moves.
function place(graph, names, id, fields, near) {
  const scope = parent(id), frame = scope && findNode(graph, names, nodeKey(scope));
  const anchor = near === undefined ? null : findNode(graph, names, near);
  const { x, y, width = 160, height = 80 } = fields;
  if (x !== undefined && y !== undefined) {
    if (anchor) throw new Error("Use near or explicit coordinates, not both.");
    return { x, y };
  }
  const ancestors = new Set();
  for (let p = scope; p; p = parent(p)) ancestors.add(p);
  const obstacles = graph.nodes.filter(n => !n.anchor && !ancestors.has(n.id));
  if (graph.edges.length) {
    const byId = new Map(graph.nodes.map(n => [n.id, n]));
    invalidateRoutes(graph.nodes);
    for (const edge of graph.edges) {
      const a = byId.get(edge.source), b = byId.get(edge.target);
      if (edge.label) obstacles.push(edgeLabelBox(edge, a, b, graph.nodes));
      // Reserve each existing run, not the whole bounding box of an elbow.
      // In particular a manually routed arrow won't detour around a new node.
      const points = edgeRoute(edge, a, b, graph.nodes);
      for (let i = 1; i < points.length; i++) {
        const p = points[i-1], q = points[i];
        obstacles.push({x:Math.min(p.x,q.x), y:Math.min(p.y,q.y),
          width:Math.abs(p.x-q.x), height:Math.abs(p.y-q.y)});
      }
    }
  }
  const fits = (left, top) => left >= 0 && top >= 0 && (!frame?.pinned || (left >= frame.x + 16 && top >= frame.y + 44 &&
    left + width <= frame.x + frame.width - 16 && top + height <= frame.y + frame.height - 16));
  const blocker = (left, top) => obstacles.find(n => left < n.x + n.width + 16 && left + width + 16 > n.x &&
    top < n.y + n.height + 16 && top + height + 16 > n.y);
  const count = graph.nodes.length;
  let left = x ?? (frame ? Math.max(0, Math.ceil(frame.x + 16)) : 80 + count % 3 * 260);
  let top = y ?? (frame ? Math.max(0, Math.ceil(frame.y + 44)) : 80 + Math.floor(count / 3) * 180);
  if (anchor) {
    const cx = anchor.x + (anchor.width - width) / 2, cy = anchor.y + (anchor.height - height) / 2;
    for (const [a, b] of [[anchor.x + anchor.width + 100, cy], [cx, anchor.y + anchor.height + 80],
      [anchor.x - width - 100, cy], [cx, anchor.y - height - 80]]) {
      const px = x ?? Math.max(0, Math.round(a)), py = y ?? Math.max(0, Math.round(b));
      if (fits(px, py) && !blocker(px, py)) return { x: px, y: py };
    }
    if (!frame) {
      left = x ?? Math.max(0, Math.round(cx));
      top = y ?? Math.ceil(anchor.y + anchor.height + 80);
    }
  }
  // Jump past each blocker. In a bounded frame, wrap to the next free
  // row when we hit the right edge instead of giving up on the first row.
  const start = left;
  let nextRow = Infinity;
  while (fits(left, top)) {
    const hit = blocker(left, top);
    if (!hit) return { x: left, y: top };
    const below = Math.ceil(hit.y + hit.height + 16);
    if (y === undefined && (x !== undefined || !frame?.pinned)) {
      if (below <= top) break;
      top = below;
    } else {
      const right = Math.ceil(hit.x + hit.width + 16);
      if (right <= left) break;
      left = right;
      nextRow = Math.min(nextRow, below);
      if (y === undefined && !fits(left, top)) {
        left = start;
        top = nextRow;
        nextRow = Infinity;
      }
    }
  }
  throw new Error("No free space in this container. Supply explicit x and y or resize it first.");
}

function editNode(source, graph, node, fields) {
  if (fields.x !== undefined || fields.y !== undefined) {
    const dx = (fields.x ?? node.x) - node.x, dy = (fields.y ?? node.y) - node.y;
    if (dx || dy) {
      const plan = createMove(graph.nodes, graph.edges, new Set([node.id]), new Set());
      previewMove(plan, dx, dy);
      if (plan.nodes.some(item => item.node.x < 0 || item.node.y < 0)) {
        throw new Error("This move would give a node negative D2 coordinates.");
      }
      source = moveSource(source, plan);
      delete fields.x;
      delete fields.y;
    }
  }
  return Object.keys(fields).length ? patchNode(source, node.id, fields) : source;
}

function applyOne(source, operation, batch) {
  object(operation, "Operation");
  const { op, ...args } = operation;
  if (op === "add") {
    const { id, near, ...rest } = args;
    const key = parseNodeKey(id), patch = changes(rest, "node");
    const defaults = equalSides(patch.shape) ? { width: 100, height: 100 } : { width: 160, height: 80 };
    const fields = { ...defaults, ...fitNodeChanges(defaults, { label: patch.shape === "image" ? "" : leaf(key), ...patch }) };
    if (fields.x !== undefined && fields.y !== undefined && near === undefined) {
      batch.writer ??= declarationWriter(source);
      batch.writer.add({id:key, ...fields});
      return source;
    }
    source = flush(source, batch);
    const graph = parseDocument(source), names = indexIds(graph, batch.handles, batch.next);
    const position = place(graph, names, key, fields, near);
    return addNode(source, { id: key, ...fields, ...position });
  }
  if (op === "connect") {
    const { from, to, ...rest } = args;
    const { label, ...options } = changes(rest, "edge");
    batch.writer ??= declarationWriter(source);
    batch.writer.connect(from, to, label, options);
    return source;
  }
  if (!["delete", "move", "update"].includes(op)) throw new Error(`Unsupported operation: ${op}.`);
  source = flush(source, batch);
  const graph = parseDocument(source), names = indexIds(graph, batch.handles, batch.next);
  const { id, ...rest } = args;
  const target = names.resolve(id);
  const node = target.kind === "node" && findNode(graph, names, id);
  if (op === "delete") {
    if (Object.keys(rest).length) throw new Error("delete accepts only id.");
    if (!node) assertEditable(source, true);
    const removed = node && selectedTree(graph.nodes, new Set([node.id]));
    batch.handles = graph.edges.filter(edge => node ? !removed.has(edge.source) && !removed.has(edge.target) : edge.id !== target.id)
      .map(edge => names.edge(edge.id));
    return node ? deleteItems(source, [node.id]) : deleteItems(source, [], [target.id]);
  }
  if (op === "move" && (!node || Object.keys(rest).length !== 2 || !("x" in rest) || !("y" in rest))) {
    throw new Error("move requires a node id, x and y only.");
  }
  if (node) {
    const fields = fitNodeChanges(node, changes(rest, "node"));
    if (!Object.keys(fields).length) throw new Error("Expected node changes.");
    return editNode(source, graph, node, fields);
  }
  const { from, to, ...attributes } = rest;
  const fields = changes(attributes, "edge");
  if (from !== undefined) fields.source = findNode(graph, names, from).id;
  if (to !== undefined) fields.target = findNode(graph, names, to).id;
  if (fields.source || fields.target || fields.operator) assertEditable(source, true);
  if (!Object.keys(fields).length) throw new Error("Expected edge changes.");
  return patchEdge(source, target.id, fields);
}

function flush(source, batch) {
  if (!batch.writer) return source;
  const next = batch.writer.finish();
  batch.writer = null;
  assertEditable(next);
  return next;
}

// Keep handles and uncommitted declarations private across desktop yields.
export function* operationSteps(source, operations) {
  if (!Array.isArray(operations)) throw new Error("Expected an array of diagram operations.");
  assertEditable(source);
  const batch = { handles: [], next: new Map() };
  for (const [i, operation] of operations.entries()) {
    try {
      source = applyOne(source, operation, batch);
      if (!batch.writer) assertEditable(source);
      if (i === operations.length - 1) source = flush(source, batch);
    } catch (error) {
      throw new Error(`Operation ${i + 1}: ${error.message.replaceAll(SEP, ".")}`);
    }
    yield;
  }
  return source;
}

export function applyOperations(source, operations) {
  const steps = operationSteps(source, operations);
  let step;
  do { step = steps.next(); } while (!step.done);
  return step.value;
}
