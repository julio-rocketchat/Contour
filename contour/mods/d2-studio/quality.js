import { parseDocument, patchEdge } from "./model.js";
import { edgeGeometry, edgeLabelBox, invalidateRoutes } from "./geometry.js";
import { BoxIndex, distributeRoutes } from "./connectors.js";
import { SEP, selectedTree } from "./hierarchy.js";
import { diagramIds } from "./operations.js";
import { textOverflows } from "./text.js";

const EPS = 1e-6;
const right = b => b.x + b.width;
const bottom = b => b.y + b.height;
const cx = b => b.x + b.width / 2;
const cy = b => b.y + b.height / 2;

function nodeBox(node) {
  if (node.shape !== "circle") return node;
  const size = Math.min(node.width, node.height);
  return { ...node, x: cx(node) - size / 2, y: cy(node) - size / 2, width: size, height: size };
}

function overlap(a, b) {
  return a.x < right(b) - EPS && b.x < right(a) - EPS && a.y < bottom(b) - EPS && b.y < bottom(a) - EPS;
}

// The vertical slices of diamonds and ellipses shrink toward their corners.
// For two such shapes the sum of their half-heights is concave, so there is
// just one maximum to check in the shared horizontal interval.
const tapered = box => box.shape === "circle" || box.shape === "oval" || box.shape === "diamond";

function halfHeight(box, x) {
  const u = Math.min(1, Math.abs(x - cx(box)) * 2 / box.width);
  return box.height / 2 * (box.shape === "diamond" ? 1 - u : Math.sqrt(1 - u * u));
}

function shapeOverlap(a, b) {
  if (!overlap(a, b)) return false;
  if (!tapered(a) && !tapered(b)) return true;
  const dy = Math.abs(cy(a) - cy(b)) + EPS;
  let lo = Math.max(a.x, b.x), hi = Math.min(right(a), right(b));
  if (!tapered(a) || !tapered(b)) {
    const shape = tapered(a) ? a : b, rect = shape === a ? b : a;
    return halfHeight(shape, Math.max(lo, Math.min(hi, cx(shape)))) + rect.height / 2 > dy;
  }
  const reach = x => halfHeight(a, x) + halfHeight(b, x);
  for (let i = 0; i < 32; i++) {
    const x = lo + (hi - lo) / 3, y = hi - (hi - lo) / 3;
    const first = reach(x), second = reach(y);
    if (Math.max(first, second) > dy) return true;
    if (first < second) lo = x;
    else hi = y;
  }
  return false;
}

function intersectionCenter(a, b) {
  return { x: (Math.max(a.x, b.x) + Math.min(right(a), right(b))) / 2,
    y: (Math.max(a.y, b.y) + Math.min(bottom(a), bottom(b))) / 2 };
}

function measure(edge, scene, withLabel = true) {
  const { nodes, byId } = scene, from = byId.get(edge.source), to = byId.get(edge.target);
  const geometry = edgeGeometry(edge, from, to, nodes), { route } = geometry;
  let x = Infinity, y = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of route) {
    x = Math.min(x, point.x); y = Math.min(y, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  }
  const line = { edge, geometry, route, label: null, box: { x, y, width: maxX - x, height: maxY - y } };
  if (withLabel) measureLabel(line, scene);
  return line;
}

function measureLabel(line, { nodes, byId }) {
  const { edge } = line;
  if (edge.label) line.label = edgeLabelBox(edge, byId.get(edge.source), byId.get(edge.target), nodes, line.geometry);
}

function extent({ box, label }) {
  if (!label) return box;
  const x = Math.min(box.x, label.x), y = Math.min(box.y, label.y);
  return { x, y, width: Math.max(right(box), right(label)) - x, height: Math.max(bottom(box), bottom(label)) - y };
}

function someObstacle(scene, box, test) {
  return scene.shapeIndex.some(box.x, box.y, right(box), bottom(box), i => {
    const node = scene.shapes[i];
    return !node.container && test(node);
  });
}

function someLine(scene, box, test) {
  return scene.lineIndex.some(box.x, box.y, right(box), bottom(box), i => test(scene.lines[i]));
}

function nearby(index, box, after) {
  return index.ordered(box.x, box.y, right(box), bottom(box), after);
}

function prepare(graph) {
  // Keep the shared routing revision local. analyze() callers may mutate
  // graph.nodes later without opting into explicit cache invalidation.
  const nodes = graph.nodes.slice();
  invalidateRoutes(nodes);
  const shapes = nodes.filter(n => !n.anchor).map(nodeBox);
  const scene = { nodes, shapes, shapeIndex: new BoxIndex(shapes), byId: new Map() };
  for (const node of nodes) scene.byId.set(node.id, node);
  scene.lines = graph.edges.map(edge => measure(edge, scene));
  scene.lineIndex = new BoxIndex(scene.lines, extent);
  return scene;
}

// Clip to the open interior: a line grazing a border is not an obstruction.
function obstruction(line, box) {
  if (!overlap(line.box, box)) return null;
  const points = line.route;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y;
    if (!dx && !dy) continue;
    if (Math.max(a.x, b.x) <= box.x + EPS || Math.min(a.x, b.x) >= right(box) - EPS ||
        Math.max(a.y, b.y) <= box.y + EPS || Math.min(a.y, b.y) >= bottom(box) - EPS) continue;
    const x0 = (box.x - a.x) / dx, x1 = (right(box) - a.x) / dx;
    const y0 = (box.y - a.y) / dy, y1 = (bottom(box) - a.y) / dy;
    const enter = Math.max(0, Math.min(x0, x1), Math.min(y0, y1));
    const exit = Math.min(1, Math.max(x0, x1), Math.max(y0, y1));
    if (exit <= enter + EPS) continue;
    let t = (enter + exit) / 2;
    if (box.shape === "oval" || box.shape === "circle" || box.shape === "diamond") {
      const x = (a.x - cx(box)) * 2 / box.width, y = (a.y - cy(box)) * 2 / box.height;
      const u = dx * 2 / box.width, v = dy * 2 / box.height;
      const clamp = value => Math.max(enter, Math.min(exit, value));
      if (box.shape === "diamond") {
        t = Math.abs(u) > Math.abs(v) ? clamp(-x / u) : clamp(-y / v);
        if (Math.abs(x + u * t) + Math.abs(y + v * t) >= 1 - EPS) continue;
      } else {
        t = clamp(-(x * u + y * v) / (u * u + v * v));
        if ((x + u * t) ** 2 + (y + v * t) ** 2 >= 1 - EPS) continue;
      }
    }
    return { x: a.x + dx * t, y: a.y + dy * t };
  }
  return null;
}

// Proper intersections only. Common ports, fork trunks and elbow touches are
// not crossings. A sampled curve may cross exactly at an interior vertex.
function crossing(first, second) {
  if (!overlap(first.box, second.box)) return null;
  const p = first.route, q = second.route;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], dx = p[i].x - a.x, dy = p[i].y - a.y;
    for (let j = 1; j < q.length; j++) {
      const b = q[j - 1], ex = q[j].x - b.x, ey = q[j].y - b.y;
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < EPS) continue;
      const t = ((b.x - a.x) * ey - (b.y - a.y) * ex) / det;
      const u = ((b.x - a.x) * dy - (b.y - a.y) * dx) / det;
      if (t < -EPS || u < -EPS || t >= 1 - EPS || u >= 1 - EPS) continue;
      if (t < EPS && (i === 1 || ((p[i - 2].x - a.x) * ey - (p[i - 2].y - a.y) * ex) * det >= 0)) continue;
      if (u < EPS && (j === 1 || (dx * (q[j - 2].y - b.y) - dy * (q[j - 2].x - b.x)) * det >= 0)) continue;
      return { x: a.x + dx * t, y: a.y + dy * t };
    }
  }
  return null;
}

function blocked(line, node) {
  return node.id !== line.edge.source && node.id !== line.edge.target && obstruction(line, node);
}

/** Locations are in canvas world coordinates, independent of export scale. */
export function analyze(graph) {
  const { shapes, shapeIndex, lines, lineIndex } = prepare(graph), ids = diagramIds(graph), issues = [];
  function report(kind, a, b, at, message) {
    issues.push({ kind, severity: kind === "edge-crossing" ? "warning" : "error", ids: [a, b], at, message });
  }
  for (const node of graph.nodes) if (textOverflows(node)) {
    const id = ids.node(node.id);
    issues.push({ kind:"text-overflow", severity:"error", ids:[id], at:{x:cx(node),y:cy(node)},
      message:`The label on ${id} is clipped. Enlarge the shape or fit its label.` });
  }
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i];
    for (const j of nearby(shapeIndex, a, i)) {
      const b = shapes[j];
      if (!shapeOverlap(a, b) || b.id.startsWith(a.id + SEP) || a.id.startsWith(b.id + SEP)) continue;
      const left = ids.node(a.id), right = ids.node(b.id);
      report("node-overlap", left, right, intersectionCenter(a, b), `${left} overlaps ${right}.`);
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], id = ids.edge(line.edge.id);
    const region = extent(line);
    for (const j of nearby(shapeIndex, region)) {
      const node = shapes[j];
      if (node.container) continue;
      const at = blocked(line, node);
      if (at) report("edge-node", id, ids.node(node.id), at, `${id} passes through ${ids.node(node.id)}.`);
      if (line.label && shapeOverlap(line.label, node)) report("label-node", id, ids.node(node.id),
        intersectionCenter(line.label, node), `The label on ${id} overlaps ${ids.node(node.id)}.`);
    }
    for (const j of nearby(lineIndex, region, i)) {
      const other = lines[j], at = crossing(line, other);
      if (at) report("edge-crossing", id, ids.edge(other.edge.id), at, `${id} crosses ${ids.edge(other.edge.id)}.`);
      if (line.label && other.label && overlap(line.label, other.label)) report("label-overlap", id,
        ids.edge(other.edge.id), intersectionCenter(line.label, other.label), `Labels on ${id} and ${ids.edge(other.edge.id)} overlap.`);
    }
  }
  return issues;
}

function labelBlocked(box, id, scene) {
  return someObstacle(scene, box, node => shapeOverlap(box, node)) ||
    someLine(scene, box, other => other.edge.id !== id && other.label && overlap(box, other.label));
}

// Keep the label attached to a real leg, preferring the smallest displacement.
function placeLabel(line, scene) {
  const { label, route, edge } = line;
  if (!label || !labelBlocked(label, edge.id, scene)) return true;
  if (edge.labelOffset) return false;
  let best = null, distance = Infinity;
  const { width, height } = label;
  function tryCenter(x, y) {
    const dx = Math.round(x - cx(label)), dy = Math.round(y - cy(label));
    const d = dx * dx + dy * dy;
    if (d >= distance) return;
    const box = { x: label.x + dx, y: label.y + dy, width, height };
    if (labelBlocked(box, edge.id, scene) || obstruction(line, box) ||
        someLine(scene, box, other => other.edge.id !== edge.id && obstruction(other, box))) return;
    distance = d;
    best = { x: dx, y: dy };
  }
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], dx = b.x - a.x, dy = b.y - a.y;
    for (const fraction of [0.5, 0.25, 0.75]) {
      const x = a.x + dx * fraction, y = a.y + dy * fraction;
      for (const gap of [8, 24, 48, 72]) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          tryCenter(x, y - height / 2 - gap); tryCenter(x, y + height / 2 + gap);
        } else {
          tryCenter(x - width / 2 - gap, y); tryCenter(x + width / 2 + gap, y);
        }
      }
    }
  }
  if (!best) return false;
  line.edge = { ...edge, labelOffset: best };
  line.label = { ...label, x: label.x + best.x, y: label.y + best.y };
  return true;
}

function cost(route) {
  let length = 0;
  for (let i = 1; i < route.length; i++) length += Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y);
  return length + 16 * (route.length - 2);
}

// Pinning one leg of a fork removes it from automatic trunk distribution.
// Accept the edit only if the other legs and their labels stay in place.
function keepsFork(trial, scene) {
  const edges = distributeRoutes(scene.lines.map(({ edge }) =>
    edge.id === trial.edge.id ? trial.edge : { ...edge, branch: undefined }));
  return scene.lines.every((other, i) => {
    if (other.edge.id === trial.edge.id || other.edge.branch === edges[i].branch) return true;
    const after = measure(edges[i], scene);
    return after.label?.x === other.label?.x && after.label?.y === other.label?.y &&
      after.route.length === other.route.length &&
      after.route.every((p, index) => p.x === other.route[index].x && p.y === other.route[index].y);
  });
}

// A straight chord may just need the normal obstacle router. To avoid a
// crossing, try short elbows and lanes outside the conflicting tips as well.
function reroute(line, scene) {
  const { edge } = line;
  if (edge.source === edge.target || edge.waypoints?.length || edge.via || edge.sourcePort || edge.targetPort ||
      edge.routing === "curved" || edge.labelOffset || edge.lanes) return null;
  let left = Infinity, top = Infinity, farX = -Infinity, farY = -Infinity;
  function include(box) {
    left = Math.min(left, box.x); top = Math.min(top, box.y);
    farX = Math.max(farX, right(box)); farY = Math.max(farY, bottom(box));
  }
  someObstacle(scene, line.box, node => {
    if (blocked(line, node)) include(node);
  });
  someLine(scene, line.box, other => {
    if (other === line || !crossing(line, other)) return;
    include(other.box);
    include(scene.byId.get(other.edge.source)); include(scene.byId.get(other.edge.target));
  });
  if (left === Infinity) return null;
  const start = scene.byId.get(edge.source), end = scene.byId.get(edge.target);
  const x1 = start.anchor ? start.x : cx(start), y1 = start.anchor ? start.y : cy(start);
  const x2 = end.anchor ? end.x : cx(end), y2 = end.anchor ? end.y : cy(end);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  let best = null, limit = 2.5 * cost(line.route) + 120;
  function consider(candidate) {
    const trial = measure(candidate, scene, false), score = cost(trial.route);
    if (score >= limit || someObstacle(scene, trial.box, node => blocked(trial, node)) ||
        someLine(scene, trial.box, other => other !== line &&
          (crossing(trial, other) || other.label && obstruction(trial, other.label)))) return;
    measureLabel(trial, scene);
    if (!placeLabel(trial, scene)) return;
    best = trial;
    limit = score;
  }
  // Joining a bundle or fork would silently change other arrows on reparse.
  if (edge.routing === "straight" && !scene.lines.some(({ edge: other }) => other !== edge &&
      (other.source === edge.source || other.target === edge.target || other.source === edge.target && other.target === edge.source))) {
    consider({ ...edge, routing: "adaptive" });
  }
  function bends(...points) {
    const waypoints = points.map(([x, y]) => ({ x: x - mx, y: y - my }));
    consider({ ...edge, routing: "adaptive", branch: undefined, waypoints });
  }
  const xs = [left - 24, farX + 24], ys = [top - 24, farY + 24];
  const outsideX = (x, node) => x < node.x - EPS || x > right(node) + EPS;
  const outsideY = (y, node) => y < node.y - EPS || y > bottom(node) + EPS;
  if (outsideX(x2, start) && outsideY(y1, end)) bends([x2, y1]);
  if (outsideX(x1, end) && outsideY(y2, start)) bends([x1, y2]);
  for (const x of [mx, ...xs]) if (y1 !== y2 && outsideX(x, start) && outsideX(x, end)) bends([x, y1], [x, y2]);
  for (const y of [my, ...ys]) if (x1 !== x2 && outsideY(y, start) && outsideY(y, end)) bends([x1, y], [x2, y]);
  for (const x of xs) for (const y of ys) {
    if (outsideX(x, start) && outsideY(y, end)) bends([x, y1], [x, y], [x2, y]);
    if (outsideY(y, start) && outsideX(x, end)) bends([x1, y], [x, y], [x, y2]);
  }
  return best && edge.branch && !keepsFork(best, scene) ? null : best;
}

/** Only change selected arrows and arrows attached to selected shapes. */
export function improve(source, ids = []) {
  const graph = parseDocument(source);
  const selection = Array.isArray(ids) && !ids.length ? null : diagramIds(graph).selection(ids);
  const nodes = selection && selectedTree(graph.nodes, selection.nodeIds);
  const scene = prepare(graph);
  const targets = [];
  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    if (!selection || selection.edgeIds.has(e.id) || nodes.has(e.source) || nodes.has(e.target)) targets.push(i);
  }
  // A later repair can free space for an earlier one. Each accepted route is
  // clear of every obstruction and crossing, and a placed label stays fixed.
  let changed;
  do {
    changed = false;
    for (const i of targets) {
      const replacement = reroute(scene.lines[i], scene);
      if (replacement) {
        scene.lines[i] = replacement;
        scene.lineIndex.update(i, extent(replacement));
        changed = true;
      }
    }
    for (const i of targets) {
      const line = scene.lines[i], before = line.edge;
      placeLabel(line, scene);
      if (line.edge !== before) {
        scene.lineIndex.update(i, extent(line));
        changed = true;
      }
    }
  } while (changed);
  for (const i of targets) {
    const initial = graph.edges[i], { edge } = scene.lines[i];
    if (initial === edge) continue;
    const patch = {};
    for (const key of ["routing", "waypoints", "labelOffset"]) if (edge[key] !== initial[key]) patch[key] = edge[key];
    source = patchEdge(source, edge.id, patch);
  }
  return source;
}
