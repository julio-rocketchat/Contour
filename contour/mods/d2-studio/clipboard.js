import { parent, child, selectedTree } from "./hierarchy.js";
import { parseDocument, addNode, addArrow, nextId } from "./model.js";
import { edgeHandles, edgeRoute, edgeLabelBox } from "./geometry.js";
import { resolveImagePath } from "./image-paths.js";

const FORMAT = "d2-studio/clipboard";
const VERSION = 1;
import { shapeNames as SHAPES } from "./shapes.js";
const PORTS = new Set(["top", "right", "bottom", "left"]);
const TEXT_FIELDS = ["fontFamily", "fontSize", "fontColor", "bold", "italic", "textAlign", "verticalAlign", "wrap"];
const NODE_FIELDS = ["label", "shape", "blockLanguage", "icon", "opacity", "x", "y", "width", "height", "fill", "stroke", "borderRadius", "strokeWidth", "dashed", "shadow", "sketch", ...TEXT_FIELDS];
const EDGE_FIELDS = ["label", "labelOffset", "routing", "operator", "startHead", "endHead", "waypoints", "bend", "via", "sourcePort", "targetPort", "stroke", "width", "dash", "headSize", "labelPlate", "cornerRadius", ...TEXT_FIELDS];
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => typeof value === "number" && Number.isFinite(value);
const empty = source => ({ source, nodeIds: [], edgeIds: [] });

function invalid(message) {
  throw new Error(`Invalid Contour clipboard: ${message}.`);
}

function keys(value, allowed, name) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid(`unsupported ${name} fields`);
}

function point(value, name) {
  keys(value, ["x", "y"], name);
  if (!finite(value.x) || !finite(value.y)) invalid(`${name} must have finite x and y`);
}

function textFields(value) {
  for (const key of ["label", "fill", "stroke", "fontColor"]) {
    if (own(value, key) && typeof value[key] !== "string") invalid(`${key} must be a string`);
  }
  for (const key of ["bold", "italic", "wrap", "dash"]) {
    if (own(value, key) && typeof value[key] !== "boolean") invalid(`${key} must be a boolean`);
  }
  if (own(value, "fontFamily") && !["sans", "mono"].includes(value.fontFamily)) invalid("unsupported font family");
  if (own(value, "fontSize") && (!Number.isInteger(value.fontSize) || value.fontSize < 8 || value.fontSize > 100)) invalid("font size must be an integer from 8 to 100");
  if (own(value, "textAlign") && !["left", "center", "right"].includes(value.textAlign)) invalid("unsupported text alignment");
  if (own(value, "verticalAlign") && !["top", "middle", "bottom"].includes(value.verticalAlign)) invalid("unsupported vertical alignment");
}

function endpoint(value, ids) {
  keys(value, ["node", "point"], "endpoint");
  if (Object.keys(value).length !== 1) invalid("an endpoint must reference one copied node or point");
  if (own(value, "node")) {
    if (typeof value.node !== "string" || !ids.has(value.node)) invalid("endpoint references a missing copied node");
  } else point(value.point, "endpoint point");
}

function validate(snapshot) {
  keys(snapshot, ["format", "version", "bounds", "nodes", "edges"], "envelope");
  if (snapshot.format !== FORMAT || snapshot.version !== VERSION) invalid("unsupported clipboard format or version");
  if (!Array.isArray(snapshot.nodes) || !Array.isArray(snapshot.edges)) invalid("nodes and edges must be arrays");
  keys(snapshot.bounds, ["x", "y", "width", "height"], "bounds");
  const bounds = snapshot.bounds;
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(finite) || bounds.width < 0 || bounds.height < 0 ||
      !finite(bounds.x + bounds.width) || !finite(bounds.y + bounds.height)) invalid("invalid selection bounds");
  const ids = new Set();
  for (const node of snapshot.nodes) {
    keys(node, ["id", ...NODE_FIELDS], "node");
    if (typeof node.id !== "string" || !node.id || ids.has(node.id)) invalid("copied node IDs must be unique nonempty strings");
    ids.add(node.id);
    if (typeof node.label !== "string" || !SHAPES.has(node.shape)) invalid("node label or shape is missing or unsupported");
    if ((node.shape === "image" || own(node, "icon")) && (typeof node.icon !== "string" || !node.icon.trim())) invalid("image icons must be nonempty reference strings");
    if (![node.x, node.y, node.width, node.height].every(finite) || node.width <= 0 || node.height <= 0 ||
        !finite(node.x + node.width) || !finite(node.y + node.height)) invalid("invalid node geometry");
    if (own(node, "borderRadius") && (!finite(node.borderRadius) || node.borderRadius < 0)) invalid("invalid node border radius");
    textFields(node);
  }
  for (const edge of snapshot.edges) {
    keys(edge, ["source", "target", ...EDGE_FIELDS], "edge");
    endpoint(edge.source, ids);
    endpoint(edge.target, ids);
    if (own(edge, "routing") && !["adaptive", "straight", "curved"].includes(edge.routing)) invalid("unsupported arrow routing");
    if (own(edge, "bend") && !finite(edge.bend)) invalid("invalid arrow bend");
    if (own(edge, "via") && edge.via !== null) point(edge.via, "arrow waypoint");
    if (edge.labelOffset != null) point(edge.labelOffset, "arrow label offset");
    for (const key of ["sourcePort", "targetPort"]) {
      if (own(edge, key) && edge[key] !== null && !PORTS.has(edge[key])) invalid(`invalid ${key}`);
    }
    if (own(edge, "width") && (!finite(edge.width) || edge.width < 0)) invalid("invalid arrow width");
    textFields(edge);
  }
  return snapshot;
}

function attributes(item, fields) {
  const result = {};
  for (const key of fields) if (own(item, key)) result[key] = item[key];
  return result;
}

function absoluteIcon(icon, sourcePath) {
  try { return resolveImagePath(icon, sourcePath); }
  catch (error) { invalid(error.message); }
}

function snapshotSelection(source, nodeIds, edgeIds) {
  const wantedNodes = new Set(nodeIds ?? []), wantedEdges = new Set(edgeIds ?? []);
  if (!wantedNodes.size && !wantedEdges.size) return null;
  const document = parseDocument(source);
  for (const id of selectedTree(document.nodes,wantedNodes)) wantedNodes.add(id);
  const byId = new Map(document.nodes.map(node => [node.id, node]));
  const copied = new Map(), nodes = [], edges = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  function include(x, y) {
    if (!finite(x) || !finite(y)) invalid("selection geometry is not finite");
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  for (const node of document.nodes) {
    if (node.anchor || !wantedNodes.has(node.id)) continue;
    const id = child(copied.get(parent(node.id)),"node"+(nodes.length+1));
    copied.set(node.id, id);
    nodes.push({ id, ...attributes(node, NODE_FIELDS) });
    const diameter = Math.min(node.width, node.height);
    const x = node.shape === "circle" ? node.x + (node.width - diameter) / 2 : node.x;
    const y = node.shape === "circle" ? node.y + (node.height - diameter) / 2 : node.y;
    include(x, y);
    include(x + (node.shape === "circle" ? diameter : node.width), y + (node.shape === "circle" ? diameter : node.height));
  }
  for (const edge of document.edges) {
    if (!wantedEdges.has(edge.id) && !(copied.has(edge.source) && copied.has(edge.target))) continue;
    const sourceNode = byId.get(edge.source), targetNode = byId.get(edge.target);
    const handles = edgeHandles(edge, sourceNode, targetNode, document.nodes);
    const ref = (id, position) => copied.has(id) ? { node: copied.get(id) } : { point: position };
    edges.push({ ...attributes(edge, EDGE_FIELDS), source: ref(edge.source, handles.source), target: ref(edge.target, handles.target) });
    for (const position of edgeRoute(edge, sourceNode, targetNode, document.nodes)) include(position.x, position.y);
    if (edge.label && edge.labelOffset) {
      const box = edgeLabelBox(edge, sourceNode, targetNode, document.nodes);
      include(box.x, box.y);
      include(box.x + box.width, box.y + box.height);
    }
  }
  if (!nodes.length && !edges.length) return null;
  return { format: FORMAT, version: VERSION, bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY }, nodes, edges };
}

function translated(position, dx, dy) {
  const result = { x: position.x + dx, y: position.y + dy };
  point(result, "translated position");
  return result;
}

function insert(source, snapshot, dx, dy) {
  if (!snapshot.nodes.length && !snapshot.edges.length) return empty(source);
  if (!finite(dx) || !finite(dy)) invalid("translation must be finite");
  const initialEdges = parseDocument(source).edges.length;
  const ids = new Map(), nodeIds = [];
  for (const node of snapshot.nodes) {
    const scope = ids.get(parent(node.id));
    const id = scope ? child(scope,"shape"+(ids.size+1)) : nextId(source, node.shape === "text" ? "text" : "shape");
    source = addNode(source, { ...attributes(node, NODE_FIELDS), ...translated(node, dx, dy), id });
    ids.set(node.id, id);
    nodeIds.push(id);
  }
  const ref = value => own(value, "node") ? { node: ids.get(value.node) } : { point: translated(value.point, dx, dy) };
  for (const edge of snapshot.edges) {
    const options = attributes(edge, EDGE_FIELDS);
    if (options.via) options.via = translated(options.via, dx, dy);
    source = addArrow(source, ref(edge.source), ref(edge.target), options);
  }
  const edgeIds = snapshot.edges.length ? parseDocument(source).edges.slice(initialEdges).map(edge => edge.id) : [];
  return { source, nodeIds, edgeIds };
}

/** Portable, versioned clipboard data. Hidden anchors are represented only as endpoint points. */
export function copySelection(source, nodeIds, edgeIds, sourcePath = null) {
  const snapshot = snapshotSelection(source, nodeIds, edgeIds);
  if (!snapshot) return null;
  validate(snapshot);
  if (sourcePath !== null) {
    for (const node of snapshot.nodes) if (own(node, "icon")) node.icon = absoluteIcon(node.icon, sourcePath);
  }
  return JSON.stringify(snapshot);
}

/** at is the world-space center of the copied visible bounds. Invalid clipboard data throws atomically. */
export function pasteSelection(source, text, at) {
  if (typeof text !== "string") throw new Error("Clipboard contents must be text.");
  if (!text.length) return empty(source);
  point(at, "paste center");
  let value;
  try { value = JSON.parse(text); }
  catch (error) {
    if (/"format"\s*:\s*"d2-studio(?:\/|\\\/)clipboard"/.test(text)) invalid("malformed JSON envelope");
  }
  let snapshot;
  if (object(value) && value.format === FORMAT) snapshot = validate(value);
  else {
    // External text is data, never D2 source or executable clipboard instructions.
    const lines = text.split(/\r\n|\r|\n/);
    let longest = 0;
    for (const line of lines) longest = Math.max(longest, line.length);
    const width = Math.max(80, Math.min(640, longest * 8 + 16));
    const height = Math.max(40, lines.length * 20 + 16);
    snapshot = { format: FORMAT, version: VERSION, bounds: { x: 0, y: 0, width, height },
      nodes: [{ id: "node1", label: text, shape: "text", x: 0, y: 0, width, height, wrap: true }], edges: [] };
  }
  const bounds = snapshot.bounds;
  return insert(source, snapshot, at.x - (bounds.x + bounds.width / 2), at.y - (bounds.y + bounds.height / 2));
}

/** Duplicate the same snapshot with a translation, without consulting the system clipboard. */
export function duplicateSelection(source, nodeIds, edgeIds, offset = { x: 24, y: 24 }) {
  const snapshot = snapshotSelection(source, nodeIds, edgeIds);
  if (!snapshot) return empty(source);
  point(offset, "duplicate offset");
  validate(snapshot);
  return insert(source, snapshot, offset.x, offset.y);
}
