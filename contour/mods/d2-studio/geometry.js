import { pen } from "./themes.js";
import { extraOutline } from "./shapes.js";
import { layoutText, labelMetrics, nodeIconBox, nodeTextBox, nodeTextItem, textStyle } from "./text.js";
import { BoxIndex, labelLeg } from "./connectors.js";

const EPS = 1e-8;
const KAPPA = 0.5522847498307936;
const NORMAL = {
  top: { x: 0, y: -1 }, right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 },
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function screenPoint(world, camera) {
  return { x: world.x * camera.zoom + camera.x, y: world.y * camera.zoom + camera.y };
}

export function worldPoint(screen, camera) {
  return { x: (screen.x - camera.x) / camera.zoom, y: (screen.y - camera.y) / camera.zoom };
}

export function fitCamera(nodes, size) {
  if (!nodes.length) return { x: size.width / 2, y: size.height / 2, zoom: 1 };
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const node of nodes) {
    left = Math.min(left, node.x); top = Math.min(top, node.y);
    right = Math.max(right, node.x + (node.anchor === true ? 0 : node.width));
    bottom = Math.max(bottom, node.y + (node.anchor === true ? 0 : node.height));
    if (node.shape === "image" && node.label) {
      const caption = nodeTextBox(node);
      bottom = Math.max(bottom, caption.y + caption.height);
    }
  }
  const padding = Math.min(96, Math.min(size.width, size.height) * 0.16);
  const zoom = Math.min(1.5,
    Math.max(1, size.width - padding * 2) / Math.max(1, right - left),
    Math.max(1, size.height - padding * 2) / Math.max(1, bottom - top));
  return { x: size.width / 2 - (left + right) * zoom / 2,
    y: size.height / 2 - (top + bottom) * zoom / 2, zoom };
}

// Keep the world point under the cursor stationary while zooming.
export function zoomCamera(camera, screen, factor) {
  const world = worldPoint(screen, camera);
  const zoom = clamp(camera.zoom * factor, 0.05, 5);
  return { x: screen.x - world.x * zoom, y: screen.y - world.y * zoom, zoom };
}

function bounds(node) {
  if (node.anchor === true) return { x: node.x, y: node.y, width: 0, height: 0 };
  if (node.shape !== "circle") return { x: node.x, y: node.y, width: node.width, height: node.height };
  const diameter = Math.min(node.width, node.height);
  return { x: node.x + (node.width - diameter) / 2, y: node.y + (node.height - diameter) / 2,
    width: diameter, height: diameter };
}

function contains(node, point, hit = true) {
  if (node.anchor === true) return false;
  const b = bounds(node);
  if (point.x < b.x - EPS || point.x > b.x + b.width + EPS ||
      point.y < b.y - EPS || point.y > b.y + b.height + EPS) return false;
  if (hit && node.container) return point.y < b.y+40 || point.x < b.x+8 || point.x > b.x+b.width-8 || point.y > b.y+b.height-8;
  const u = (point.x - b.x) / b.width, v = (point.y - b.y) / b.height;
  switch (node.shape) {
    case "step":
      return u >= .16 * (1 - Math.abs(2*v - 1)) - EPS && u <= 1 - .18 * Math.abs(2*v - 1) + EPS;
    case "package": return u <= .33 + EPS || v >= Math.min(.14, (u - .33) * 1.75) - EPS;
    case "page": return u <= .8 + .8 * v + EPS;
    case "callout": return v <= .82 + EPS || (u >= .27 - (v-.82)*.04/.18 && u <= .42 - (v-.82)*.19/.18);
    case "circle": case "oval":
      return (2 * u - 1) ** 2 + (2 * v - 1) ** 2 <= 1 + EPS;
    case "diamond":
      return Math.abs(2 * u - 1) + Math.abs(2 * v - 1) <= 1 + EPS;
    case "hexagon":
      return u >= 0.24 * Math.abs(2 * v - 1) - EPS &&
        u <= 1 - 0.24 * Math.abs(2 * v - 1) + EPS;
    case "parallelogram":
      return u >= 0.18 * (1 - v) - EPS && u <= 1 - 0.18 * v + EPS;
    case "cylinder": {
      const ry = cylinderRadius(b.width, b.height), y = point.y - b.y;
      if (y >= ry && y <= b.height - ry) return true;
      const cy = y < ry ? ry : b.height - ry;
      return (2 * u - 1) ** 2 + ((y - cy) / ry) ** 2 <= 1 + EPS;
    }
    default: return true;
  }
}

// The revision belongs to allNodes, including anchors. Callers still perform
// their own exact shape tests and decide which kinds of nodes are eligible.
export function nearbyNodes(nodes, point, tolerance) {
  const index = nodeIndex(nodes);
  if (!index) return nodes;
  const { x, y } = point;
  return index.ordered(x - tolerance, y - tolerance, x + tolerance, y + tolerance).map(i => nodes[i]);
}

// Last node/edge is visually on top. Return the model object, or null.
export function hitNode(nodes, point) {
  nodes = nearbyNodes(nodes, point, EPS);
  for (let i = nodes.length - 1; i >= 0; i--) if (contains(nodes[i], point)) return nodes[i];
  return null;
}

export function ports(node) {
  const b = bounds(node), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const inset = node.shape === "parallelogram" ? b.width * 0.09 : 0;
  return [
    { side: "top", x: cx, y: b.y + (node.shape === "package" ? b.height * .14 : 0) },
    { side: "right", x: b.x + b.width - inset, y: cy },
    { side: "bottom", x: cx, y: b.y + b.height * (node.shape === "callout" ? .82 : node.shape === "document" ? .87375 : 1) },
    { side: "left", x: b.x + (node.shape === "step" ? b.width * .16 : inset), y: cy },
  ];
}

// Exact hits beat magnetic misses. Blank frame interiors never act like a
// filled shape, and a drop in the middle keeps the router free to change sides.
export function magneticTarget(nodes, point, tolerance) {
  const candidates = nearbyNodes(nodes, point, tolerance);
  let best = null, distance = tolerance;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const node = candidates[i];
    if (node.anchor || node.x > point.x + distance || node.y > point.y + distance ||
        node.x + node.width < point.x - distance || node.y + node.height < point.y - distance) continue;
    if (contains(node, point)) { best = node; break; }
    const b = bounds(node);
    const p = { x: clamp(point.x, b.x, b.x + b.width), y: clamp(point.y, b.y, b.y + b.height) };
    if (node.container && p.x === point.x && p.y === point.y) continue;
    const nearest = contains(node, p) ? p : boundaryToward(node, point);
    const gap = Math.hypot(nearest.x-point.x, nearest.y-point.y);
    if (gap < distance) { best = node; distance = gap; }
  }
  if (!best) return null;
  let side;
  distance = tolerance;
  for (const port of ports(best)) {
    const gap = Math.hypot(port.x-point.x, port.y-point.y);
    if (gap < distance) { side = port.side; distance = gap; }
  }
  return side ? { node: best.id, port: side } : { node: best.id };
}

function nearestSide(node, point, fallback) {
  const b = bounds(node);
  const dx = (point.x - b.x - b.width / 2) / Math.max(b.width, EPS);
  const dy = (point.y - b.y - b.height / 2) / Math.max(b.height, EPS);
  if (Math.abs(dx) + Math.abs(dy) < EPS) return fallback;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "bottom" : "top");
}

function center(node) {
  if (node.anchor === true) return { x: node.x, y: node.y };
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

function expanded(b, padding) {
  return { x: b.x - padding, y: b.y - padding, width: b.width + 2 * padding, height: b.height + 2 * padding };
}

function stub(node, port, clearance) {
  if (node.anchor === true) return { x: node.x, y: node.y };
  const b = bounds(node);
  switch (port.side) {
    case "top": return { x: port.x, y: b.y - clearance };
    case "right": return { x: b.x + b.width + clearance, y: port.y };
    case "bottom": return { x: port.x, y: b.y + b.height + clearance };
    default: return { x: b.x - clearance, y: port.y };
  }
}

function axis(side) { return side === "left" || side === "right" ? 0 : 1; }

function segmentClear(a, b, obstacles) {
  for (const box of obstacles) {
    if (Math.abs(a.y - b.y) < EPS) {
      if (a.y > box.y + EPS && a.y < box.y + box.height - EPS &&
          Math.max(Math.min(a.x, b.x), box.x) < Math.min(Math.max(a.x, b.x), box.x + box.width) - EPS) return false;
    } else if (a.x > box.x + EPS && a.x < box.x + box.width - EPS &&
        Math.max(Math.min(a.y, b.y), box.y) < Math.min(Math.max(a.y, b.y), box.y + box.height) - EPS) return false;
  }
  return true;
}

function simplify(points) {
  const result = [];
  for (const point of points) {
    const b = result[result.length - 1];
    if (b && Math.abs(point.x - b.x) + Math.abs(point.y - b.y) < EPS) continue;
    const a = result[result.length - 2];
    if (a && Math.abs((b.x - a.x) * (point.y - b.y) - (b.y - a.y) * (point.x - b.x)) < EPS &&
        (b.x - a.x) * (point.x - b.x) + (b.y - a.y) * (point.y - b.y) >= 0) result.pop();
    result.push(point);
  }
  return result;
}

// Orthogonal visibility grid around the node obstacles. A* tracks arrival
// axis so fewer bends win over equally short alternatives.
function elbowRoute(start, end, context, startSide, endSide = null, branch = null) {
  if (start.x === end.x && start.y === end.y) return [start, end];
  const left = Math.min(start.x, end.x) - 128, right = Math.max(start.x, end.x) + 128;
  const top = Math.min(start.y, end.y) - 128, bottom = Math.max(start.y, end.y) + 128;
  let obstacles = context.boxes(left, top, right, bottom);
  const candidates = [
    simplify([start, { x: end.x, y: start.y }, end]),
    simplify([start, { x: start.x, y: end.y }, end]),
  ];
  // Split near the common endpoint, not near the separate arrow tips.
  if ((branch==="out" && axis(startSide)===0) || (branch==="in" && axis(endSide)===1)) candidates.reverse();
  for (const candidate of candidates) {
    if (candidate.length < 2) continue;
    const first = candidate[1], last = candidate[candidate.length - 2];
    const sn = startSide === null ? null : NORMAL[startSide], en = endSide === null ? null : NORMAL[endSide];
    if (sn && (first.x - start.x) * sn.x + (first.y - start.y) * sn.y < -EPS) continue;
    if (en && (end.x - last.x) * en.x + (end.y - last.y) * en.y > EPS) continue;
    if (segmentClear(candidate[0], first, obstacles) &&
        (candidate.length === 2 || segmentClear(last, candidate[2], obstacles))) return candidate;
  }
  const startAxis = startSide === null ? null : axis(startSide), endAxis = endSide === null ? null : axis(endSide);
  const xs = [start.x, end.x], ys = [start.y, end.y];
  // Distant coordinates should not expand the visibility grid quadratically.
  for (const b of obstacles) {
    if ((context.local || obstacles.length > 24) &&
        (b.x > right || b.y > bottom || b.x + b.width < left || b.y + b.height < top)) continue;
    xs.push(b.x, b.x + b.width); ys.push(b.y, b.y + b.height);
  }
  const unique = values => [...new Set(values)].sort((a, b) => a - b);
  const xx = unique(xs), yy = unique(ys), width = xx.length;
  const first = yy.indexOf(start.y) * width + xx.indexOf(start.x);
  const last = yy.indexOf(end.y) * width + xx.indexOf(end.x);
  const count = width * yy.length * 2;
  if (count>131072) return candidates[0];
  // A wide obstacle intersecting the window can extend the grid beyond it.
  // Keep the original coordinates, but check steps against the full grid.
  if (context.local && (xx[0] < left || yy[0] < top || xx[width - 1] > right || yy[yy.length - 1] > bottom)) {
    obstacles = context.boxes(xx[0], yy[0], xx[width - 1], yy[yy.length - 1]);
  }
  const costs = new Float64Array(count).fill(Infinity);
  const previous = new Int32Array(count).fill(-1), visited = new Uint8Array(count);
  if (startAxis === null) {
    costs[first * 2] = 0;
    costs[first * 2 + 1] = 0;
  } else costs[first * 2 + startAxis] = 0;
  let finish = -1;
  const heap=[];
  const before=(a,b)=>a.score<b.score || a.score===b.score && a.state<b.state;
  function push(state) {
    const vertex=state>>1;
    const entry={state,score:costs[state]+Math.abs(xx[vertex%width]-end.x)+Math.abs(yy[Math.floor(vertex/width)]-end.y)};
    let i=heap.length;
    while(i>0) {
      const parent=(i-1)>>1;
      if (!before(entry,heap[parent])) break;
      heap[i]=heap[parent];i=parent;
    }
    heap[i]=entry;
  }
  for (const state of [first*2,first*2+1]) if (costs[state]===0) push(state);
  while (heap.length) {
    const current=heap[0].state, lastEntry=heap.pop();
    if (heap.length) {
      let i=0;
      while(2*i+1<heap.length) {
        let next=2*i+1;
        if (next+1<heap.length && before(heap[next+1],heap[next])) next++;
        if (!before(heap[next],lastEntry)) break;
        heap[i]=heap[next];i=next;
      }
      heap[i]=lastEntry;
    }
    if (visited[current]) continue;
    const vertex = current >> 1;
    if (vertex === last) { finish = current; break; }
    visited[current] = 1;
    const ix = vertex % width, iy = Math.floor(vertex / width);
    const from = { x: xx[ix], y: yy[iy] };
    for (let direction = 0; direction < 4; direction++) {
      const nx = ix + (direction === 0 ? 1 : direction === 2 ? -1 : 0);
      const ny = iy + (direction === 1 ? 1 : direction === 3 ? -1 : 0);
      if (nx < 0 || nx >= width || ny < 0 || ny >= yy.length) continue;
      const to = { x: xx[nx], y: yy[ny] };
      if (!segmentClear(from, to, obstacles)) continue;
      const nextVertex = ny * width + nx, nextAxis = direction % 2, next = nextVertex * 2 + nextAxis;
      const stepX = to.x - from.x, stepY = to.y - from.y;
      const startNormal = startSide === null ? null : NORMAL[startSide], endNormal = endSide === null ? null : NORMAL[endSide];
      if (vertex === first && startNormal && stepX * startNormal.x + stepY * startNormal.y < -EPS) continue;
      if (nextVertex === last && endNormal && stepX * endNormal.x + stepY * endNormal.y > EPS) continue;
      const cost = costs[current] + Math.abs(to.x - from.x) + Math.abs(to.y - from.y) +
        (nextAxis === current % 2 ? 0 : 16) + (nextVertex === last && endAxis !== null && nextAxis !== endAxis ? 16 : 0);
      if (cost < costs[next]) { costs[next] = cost; previous[next] = current; push(next); }
    }
  }
  // Overlapping nodes can contain each other's attachment points: no obstacle-
  // free route exists then. Still produce a finite, deterministic elbow.
  if (finish < 0) return [start, { x: end.x, y: start.y }, end];
  const points = [];
  for (let state = finish; state >= 0; state = previous[state]) {
    const vertex = state >> 1;
    points.push({ x: xx[vertex % width], y: yy[Math.floor(vertex / width)] });
  }
  return points.reverse();
}

const routeMemo = new WeakMap();
// Interactive scenes share one revision per geometry edit. Standalone callers
// can still mutate ordinary node arrays; those retain snapshot comparisons.
const revisions = new WeakMap();
const snapshots = new WeakMap();
export function invalidateRoutes(nodes, moved) {
  const state = revisions.get(nodes);
  if (!moved || !state?.index) {
    revisions.set(nodes, { token: {} });
    return;
  }
  // Refit changed leaves only. Retain one delta: routes that skipped a
  // revision must be recomputed rather than assuming old obstacles are safe.
  const dirty = { left:Infinity, top:Infinity, right:-Infinity, bottom:-Infinity };
  for (const { node, split } of moved) {
    if (split) continue;
    const index = state.positions.get(node), leaf = state.index.leaves[index], box = bounds(node);
    if (!node.anchor && !node.container) {
      dirty.left = Math.min(dirty.left, leaf.x, box.x);
      dirty.top = Math.min(dirty.top, leaf.y, box.y);
      dirty.right = Math.max(dirty.right, leaf.right, box.x + box.width);
      dirty.bottom = Math.max(dirty.bottom, leaf.bottom, box.y + box.height);
    }
    state.index.update(index, box);
  }
  state.previous = state.token;
  state.token = {};
  state.dirty = dirty;
}

function nodeIndex(nodes) {
  const revision = revisions.get(nodes);
  if (!revision || nodes.length <= 24) return null;
  if (!revision.index) {
    revision.index = new BoxIndex(nodes, bounds);
    revision.positions = new Map();
    for (let i=0; i<nodes.length; i++) revision.positions.set(nodes[i], i);
    // Keep only small sets for scans when most of the document is anchors.
    const shapes = [];
    for (const node of nodes) {
      if (!node.anchor && !node.container) shapes.push(node);
      if (shapes.length > 26) break;
    }
    revision.smallSet = shapes.length <= 26 ? shapes : null;
  }
  return revision.index;
}

function sameNodeGeometry(a, b) {
  return a.id === b.id && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height &&
    a.shape === b.shape && a.anchor === b.anchor && a.container === b.container;
}

function sameGeometry(snapshot, nodes) {
  if (snapshot.length !== nodes.length) return false;
  for (let i = 0; i < nodes.length; i++) {
    if (!sameNodeGeometry(snapshot[i], nodes[i])) return false;
  }
  return true;
}

function routing(edge) {
  return edge.routing === "straight" || edge.routing === "curved" ? edge.routing : "adaptive";
}

function nodeSnapshot(node) {
  return { id: node.id, x: node.x, y: node.y, width: node.width, height: node.height,
    shape: node.shape, anchor: node.anchor, container: node.container };
}

// Without explicit invalidation each lookup still checks for in-place edits,
// but edges in the same scene need only one copy of the obstacle geometry.
function geometrySnapshot(nodes) {
  let snapshot = snapshots.get(nodes);
  if (!snapshot || !sameGeometry(snapshot, nodes)) {
    snapshot = nodes.map(nodeSnapshot);
    snapshots.set(nodes, snapshot);
  }
  return snapshot;
}

function portOn(node, side) {
  return ports(node).find(port => port.side === side);
}

function mix(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function splitCubic(curve, t) {
  const a = mix(curve[0], curve[1], t), b = mix(curve[1], curve[2], t), c = mix(curve[2], curve[3], t);
  const d = mix(a, b, t), e = mix(b, c, t), middle = mix(d, e, t);
  return [[curve[0], a, d, middle], [middle, e, c, curve[3]]];
}

function cubicPoint(curve, t) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * curve[0].x + b * curve[1].x + c * curve[2].x + d * curve[3].x,
    y: a * curve[0].y + b * curve[1].y + c * curve[2].y + d * curve[3].y };
}

function cubicFlatness(curve) {
  return Math.max(distanceToSegment(curve[1], curve[0], curve[3]), distanceToSegment(curve[2], curve[0], curve[3]));
}

function sampleCubic(curve, result, depth = 0) {
  if (depth >= 16 || cubicFlatness(curve) <= 0.2) {
    result.push(curve[3]);
    return;
  }
  const [left, right] = splitCubic(curve, 0.5);
  sampleCubic(left, result, depth + 1);
  sampleCubic(right, result, depth + 1);
}

// Find the first exit from an endpoint shape, then retain the exact cubic
// subcurve. Painting and arrow tangents therefore use the same clipped curve.
function exitTime(curve, node, reverse) {
  let inside = reverse ? 1 : 0;
  for (let step = 1; step <= 128; step++) {
    let outside = reverse ? 1 - step / 128 : step / 128;
    if (contains(node, cubicPoint(curve, outside), false)) { inside = outside; continue; }
    for (let i = 0; i < 32; i++) {
      const middle = (inside + outside) / 2;
      if (contains(node, cubicPoint(curve, middle), false)) inside = middle;
      else outside = middle;
    }
    return outside;
  }
  return reverse ? 1 : 0;
}

function curvedGeometry(edge, source, target) {
  const a = center(source), b = center(target);
  const coincident = Math.hypot(b.x - a.x, b.y - a.y) < EPS;
  const sourcePort = source.anchor !== true && (edge.sourcePort || (coincident ? "right" : null));
  const targetPort = target.anchor !== true && (edge.targetPort || (coincident ? "top" : null));
  const from = sourcePort ? portOn(source, sourcePort) : a;
  const to = targetPort ? portOn(target, targetPort) : b;
  const dx = to.x - from.x, dy = to.y - from.y, distance = Math.hypot(dx, dy);
  const normal = distance > EPS ? { x: -dy / distance, y: dx / distance } :
    NORMAL[sourcePort || "right"];
  const lever = coincident ? Math.max(source.anchor === true ? 0 : Math.max(source.width, source.height),
    target.anchor === true ? 0 : Math.max(target.width, target.height), 40) : Math.max(24, distance / 3);
  let c1 = sourcePort ?
    { x: from.x + NORMAL[from.side].x * lever, y: from.y + NORMAL[from.side].y * lever } : mix(from, to, 1 / 3);
  let c2 = targetPort ?
    { x: to.x + NORMAL[to.side].x * lever, y: to.y + NORMAL[to.side].y * lever } : mix(from, to, 2 / 3);
  if (distance < EPS && (sourcePort || targetPort)) {
    // Two explicit identical ports still form a loop instead of a zero chord.
    c1 = { x: c1.x - normal.y * lever, y: c1.y + normal.x * lever };
    c2 = { x: c2.x + normal.y * lever, y: c2.y - normal.x * lever };
  }
  const base = cubicPoint([from, c1, c2, to], 0.5);
  const bend = Number.isFinite(edge.bend) ? edge.bend : 60, offset = 4 * bend / 3;
  c1 = { x: c1.x + normal.x * offset, y: c1.y + normal.y * offset };
  c2 = { x: c2.x + normal.x * offset, y: c2.y + normal.y * offset };
  let curve = [from, c1, c2, to];
  const start = source.anchor === true || sourcePort ? 0 : exitTime(curve, source, false);
  const end = target.anchor === true || targetPort ? 1 : exitTime(curve, target, true);
  if (start < end) {
    if (end < 1) curve = splitCubic(curve, end)[0];
    if (start > 0) curve = splitCubic(curve, start / end)[1];
  }
  const route = [curve[0]];
  sampleCubic(curve, route);
  return { route, curve, bendBase: base, bendNormal: normal,
    handle: { x: base.x + normal.x * bend, y: base.y + normal.y * bend } };
}

function adaptiveContext(source, target, allNodes) {
  const index = nodeIndex(allNodes);
  // With at most two endpoint replacements, retain the original all-coordinate
  // grid for small obstacle sets, even in a document with many anchors.
  const smallSet = index && revisions.get(allNodes).smallSet;
  const local = index && !smallSet;
  // Track every query, not just the final polyline. An obstacle leaving a
  // search window can open a shorter route.
  let region = local ? { left:Infinity, top:Infinity, right:-Infinity, bottom:-Infinity } : null;
  function include(left, top, right, bottom) {
    if (!region) return;
    region.left = Math.min(region.left,left); region.top = Math.min(region.top,top);
    region.right = Math.max(region.right,right); region.bottom = Math.max(region.bottom,bottom);
  }
  const endpoints = [];
  if (source.anchor !== true) endpoints.push(source);
  if (target.anchor !== true && target.id !== source.id) endpoints.push(target);
  const eligible = n => !n.anchor && !n.container && n.id !== source.id && n.id !== target.id;
  let gap = Infinity;
  for (const endpoint of endpoints) {
    const a = bounds(endpoint);
    function consider(node) {
      const b = bounds(node), separation = Math.max(b.x - a.x - a.width, a.x - b.x - b.width,
        b.y - a.y - a.height, a.y - b.y - b.height);
      if (separation > EPS) gap = Math.min(gap, separation);
    }
    // At 72 units of separation the escape stub already reaches its cap.
    include(a.x - 72, a.y - 72, a.x + a.width + 72, a.y + a.height + 72);
    if (local) index.some(a.x - 72, a.y - 72, a.x + a.width + 72, a.y + a.height + 72, i => {
      if (eligible(allNodes[i])) consider(allNodes[i]);
    });
    else for (const node of smallSet || allNodes) if (eligible(node)) consider(node);
    for (const node of endpoints) if (node !== endpoint) consider(node);
  }
  const clearance = Math.min(24, gap / 3), padding = clearance / 3;
  const anchors = [source, target].filter(node => node.anchor === true);
  function obstacle(node) {
    const b = bounds(node);
    let pad = padding;
    // Keep an otherwise free endpoint outside a shape's clearance envelope.
    for (const endpoint of anchors) {
      const separation = Math.max(b.x - endpoint.x, endpoint.x - b.x - b.width,
        b.y - endpoint.y, endpoint.y - b.y - b.height);
      if (separation >= 0) pad = Math.min(pad, separation / 2);
    }
    return expanded(b, pad);
  }
  let all;
  function boxes(left, top, right, bottom) {
    if (all) return all;
    const result = [];
    if (!local || left === undefined) {
      region = null;
      // Full scans retain document order for waypoint tie breaking.
      for (const node of smallSet || allNodes) if (eligible(node)) result.push(obstacle(node));
      all = result;
    } else {
      include(left - padding - EPS, top - padding - EPS, right + padding + EPS, bottom + padding + EPS);
      index.some(left - padding - EPS, top - padding - EPS, right + padding + EPS, bottom + padding + EPS, i => {
        const node = allNodes[i];
        if (eligible(node)) result.push(obstacle(node));
      });
    }
    for (const node of endpoints) result.push(obstacle(node));
    return result;
  }
  return { clearance, boxes, local, get region() { return region; } };
}

function insideBox(point, box) {
  return point.x > box.x + EPS && point.x < box.x + box.width - EPS &&
    point.y > box.y + EPS && point.y < box.y + box.height - EPS;
}

// A waypoint inside a node has no obstacle-free solution. Snap it to the
// nearest free grid point, including when several node bounds overlap.
function freeWaypoint(point, context) {
  const nearby = context.boxes(point.x, point.y, point.x, point.y);
  if (!nearby.some(box => insideBox(point, box))) return { x: point.x, y: point.y };
  const obstacles = context.boxes();
  const xs = [point.x], ys = [point.y];
  for (const box of obstacles) {
    xs.push(box.x, box.x + box.width); ys.push(box.y, box.y + box.height);
  }
  let best = null, distance = Infinity;
  for (const x of xs) {
    if ((x - point.x) ** 2 >= distance) continue;
    for (const y of ys) {
      const squared = (x - point.x) ** 2 + (y - point.y) ** 2;
      if (squared >= distance) continue;
      const candidate = { x, y };
      if (!obstacles.some(box => insideBox(candidate, box))) {
        best = candidate; distance = squared;
      }
    }
  }
  return best;
}

function routeMidpoint(route) {
  let length = 0;
  for (let i = 1; i < route.length; i++) length += Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y);
  let remaining = length / 2;
  for (let i = 1; i < route.length; i++) {
    const segment = Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y);
    if (segment > EPS && remaining <= segment) return mix(route[i - 1], route[i], remaining / segment);
    remaining -= segment;
  }
  return route[0];
}

function lanePort(node,side,edge) {
  if (!side) return center(node);
  const port=portOn(node,side);
  if (!edge.lane || edge.via || node.container) return port;
  const horizontal=side==="left" || side==="right";
  const delta=edge.lane*Math.min(32,(horizontal?node.height:node.width)*.74/(edge.lanes-1));
  const aim={x:port.x+(horizontal?0:delta),y:port.y+(horizontal?delta:0)};
  return {...boundaryToward(node,aim),side};
}

function adaptiveGeometry(edge, source, target, allNodes) {
  const sourceSide = source.anchor === true ? null : edge.sourcePort ?? nearestSide(source, center(target), "right");
  const targetSide = target.anchor === true ? null : edge.targetPort ?? nearestSide(target, center(source), "top");
  const from = lanePort(source,sourceSide,edge);
  const to = lanePort(target,targetSide,edge);
  const context = adaptiveContext(source, target, allNodes), { clearance } = context;
  const start = stub(source, from, clearance), end = stub(target, to, clearance);
  const via = edge.via ? freeWaypoint(edge.via, context) : null;
  let middle;
  if (via) {
    middle = [...elbowRoute(start, via, context, sourceSide),
      ...elbowRoute(via, end, context, null, targetSide)];
  } else if (sourceSide !== null && Math.hypot(from.x - to.x, from.y - to.y) < EPS && sourceSide === targetSide) {
    const normal = NORMAL[sourceSide], tangent = { x: -normal.y, y: normal.x };
    const far = freeWaypoint({ x: start.x + normal.x * 28 + tangent.x * 40,
      y: start.y + normal.y * 28 + tangent.y * 40 }, context);
    const corner = freeWaypoint({ x: start.x + normal.x * 28, y: start.y + normal.y * 28 }, context);
    middle = [...elbowRoute(start, corner, context, sourceSide),
      ...elbowRoute(corner, far, context, null),
      ...elbowRoute(far, end, context, null, targetSide)];
  } else middle = elbowRoute(start,end,context,sourceSide,targetSide,edge.branch);
  let route = simplify([from, ...middle, to]);
  if (route.length < 2) route = [from, to];
  else route[route.length - 1] = to;
  return { route, curve: null, handle: via ?? routeMidpoint(route), region:context.region };
}

function unchangedObstacles(memo, state, nodes) {
  if (!state) return !!memo.nodes && sameGeometry(memo.nodes, nodes);
  if (memo.revision === state.token) return true;
  const r = memo.region, d = state.dirty;
  if (!r || !d || memo.revision !== state.previous) return false;
  if (d.left <= r.right && d.right >= r.left && d.top <= r.bottom && d.bottom >= r.top) return false;
  memo.revision = state.token;
  return true;
}

function sameWaypoints(saved, points) {
  if (!points?.length) return !saved;
  if (saved?.length !== points.length) return false;
  for (let i=0; i<points.length; i++) {
    if (saved[i].x !== points[i].x || saved[i].y !== points[i].y) return false;
  }
  return true;
}

export function edgeGeometry(edge, source, target, allNodes) {
  const loop = source.id === target.id && !source.anchor;
  const mode = loop && edge.routing === "straight" ? "adaptive" : routing(edge), memo = routeMemo.get(edge);
  const state = revisions.get(allNodes), revision = state?.token;
  if (memo && memo.source === source.id && memo.target === target.id &&
      memo.sourcePort === edge.sourcePort && memo.targetPort === edge.targetPort &&
      memo.branch === edge.branch && memo.lane === edge.lane && memo.lanes === edge.lanes &&
      memo.routing === mode && memo.bend === edge.bend && memo.viaX === edge.via?.x && memo.viaY === edge.via?.y &&
      sameNodeGeometry(memo.sourceGeometry, source) && sameNodeGeometry(memo.targetGeometry, target) &&
      sameWaypoints(memo.waypoints, edge.waypoints) &&
      (mode !== "adaptive" || memo.waypoints || unchangedObstacles(memo, state, allNodes))) return memo;
  let geometry;
  if (edge.waypoints?.length) {
    const a = center(source), b = center(target);
    const midX = (a.x+b.x)/2, midY = (a.y+b.y)/2;
    const points = edge.waypoints.map(p => ({x: p.x+midX, y: p.y+midY}));
    const from = edge.sourcePort ? portOn(source, edge.sourcePort) : boundaryToward(source, points[0]);
    const to = edge.targetPort ? portOn(target, edge.targetPort) : boundaryToward(target, points[points.length-1]);
    geometry = { route: [from, ...points, to], curve:null, waypoints:edge.waypoints.map(p=>({x:p.x,y:p.y})) };
  } else if (loop && !edge.sourcePort && !edge.targetPort && mode !== "curved") {
    const a = portOn(source,"right"), b = portOn(source,"top");
    const corner = edge.via || {x:a.x+52,y:b.y-52};
    geometry = { route:[a,{x:corner.x,y:a.y},corner,{x:b.x,y:corner.y},b], curve:null, handle:corner };
  } else if (mode === "curved") geometry = curvedGeometry(edge, source, target);
  else if (mode === "straight") {
    const a = center(source), b = center(target), coincident = Math.hypot(a.x - b.x, a.y - b.y) < EPS;
    let from = edge.sourcePort ? portOn(source, edge.sourcePort) : null;
    let to = edge.targetPort ? portOn(target, edge.targetPort) : null;
    if (!from) from = coincident ? portOn(source, "right") : boundaryToward(source, to ?? b);
    if (!to) to = coincident ? portOn(target, "left") : boundaryToward(target, from);
    geometry = { route: [from, to], curve: null, handle: null };
  } else geometry = adaptiveGeometry(edge, source, target, allNodes);
  const result = { ...geometry, source: source.id, target: target.id,
    sourcePort: edge.sourcePort, targetPort: edge.targetPort, routing: mode,
    branch: edge.branch, lane: edge.lane, lanes: edge.lanes,
    bend: edge.bend, viaX: edge.via?.x, viaY: edge.via?.y,
    sourceGeometry: nodeSnapshot(source), targetGeometry: nodeSnapshot(target),
    revision, nodes: mode === "adaptive" && !geometry.waypoints && !revision ? geometrySnapshot(allNodes) : null };
  routeMemo.set(edge, result);
  return result;
}

export function edgeRoute(edge, source, target, allNodes = [source, target]) {
  return edgeGeometry(edge, source, target, allNodes).route;
}

export function edgeHandles(edge, source, target, allNodes = [source, target]) {
  const geometry = edgeGeometry(edge, source, target, allNodes), route = geometry.route;
  return { source: { x: route[0].x, y: route[0].y },
    target: { x: route[route.length - 1].x, y: route[route.length - 1].y },
    ...(edge.waypoints?.length && Object.fromEntries(edge.waypoints.map((_,i)=>["waypoint"+i,route[i+1]]))),
    bend: geometry.handle ? { x: geometry.handle.x, y: geometry.handle.y } : null };
}

export function bendEdge(edge, source, target, point, allNodes = [source, target]) {
  if (routing(edge) === "curved" && !edge.waypoints?.length) {
    const { bendBase, bendNormal } = edgeGeometry(edge, source, target, allNodes);
    return { bend: (point.x - bendBase.x) * bendNormal.x + (point.y - bendBase.y) * bendNormal.y };
  }
  return { via: freeWaypoint(point, adaptiveContext(source, target, allNodes)) };
}

function hitCubic(curve, point, tolerance, depth = 0) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of curve) {
    left = Math.min(left, p.x); top = Math.min(top, p.y);
    right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
  }
  if (point.x < left - tolerance || point.x > right + tolerance ||
      point.y < top - tolerance || point.y > bottom + tolerance) return false;
  if (depth >= 20 || cubicFlatness(curve) <= Math.min(0.05, Math.max(0.0001, tolerance / 64))) {
    return distanceToSegment(point, curve[0], curve[3]) <= tolerance;
  }
  const [a, b] = splitCubic(curve, 0.5);
  return hitCubic(a, point, tolerance, depth + 1) || hitCubic(b, point, tolerance, depth + 1);
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
  const t = squared > 0 ? clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / squared, 0, 1) : 0;
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

// Tolerance is in world units; use e.g. 7 / camera.zoom for a 7px target.
export function hitEdge(edges, nodes, point, tolerance = 6, painted = null) {
  let byId;
  if (!painted) {
    // A standalone hit test owns its revision only for this batch. The caller
    // may mutate the array before the next test without invalidating routes.
    if (nodes.length > 24 && !revisions.has(nodes)) {
      nodes = nodes.slice();
      invalidateRoutes(nodes);
    }
    const revision = revisions.get(nodes);
    byId = revision?.byId;
    if (!byId) {
      byId = new Map();
      for (const node of nodes) byId.set(node.id, node);
      if (revision) revision.byId = byId;
    }
  }
  for (let i = edges.length - 1; i >= 0; i--) {
    const edge = edges[i];
    if (!edge.selected && edge.stroke && !visible(edge.stroke)) continue;
    let geometry;
    if (painted) geometry = painted.get(edge.id)?.geometry;
    else {
      const source = byId.get(edge.source), target = byId.get(edge.target);
      if (!source || !target) continue;
      geometry = edgeGeometry(edge, source, target, nodes);
    }
    if (!geometry) continue;
    const reach = tolerance + (edge.width ?? 1.5) / 2;
    if (geometry.curve) {
      if (hitCubic(geometry.curve, point, reach)) return edge;
    } else for (let j = 1; j < geometry.route.length; j++) {
      const a = geometry.route[j - 1], b = geometry.route[j];
      if (point.x < Math.min(a.x, b.x) - reach || point.x > Math.max(a.x, b.x) + reach ||
          point.y < Math.min(a.y, b.y) - reach || point.y > Math.max(a.y, b.y) + reach) continue;
      if (distanceToSegment(point, a, b) <= reach) return edge;
    }
  }
  return null;
}

function cylinderRadius(width, height) { return Math.min(height * 0.15, width * 0.12, 20); }

function ellipse(builder, width, height) {
  const x = width / 2, y = height / 2, kx = x * KAPPA, ky = y * KAPPA;
  return builder.move_to(width, y)
    .cubic_bezier_to(x, height, width, y + ky, x + kx, height)
    .cubic_bezier_to(0, y, x - kx, height, 0, y + ky)
    .cubic_bezier_to(x, 0, 0, y - ky, x - kx, 0)
    .cubic_bezier_to(width, y, x + kx, 0, width, y - ky).close();
}

function outline(builder, shape, width, height, cylinderRy, radius) {
  const extra = extraOutline(builder, shape, width, height, radius);
  if (extra) return extra;
  let points;
  switch (shape) {
    case "circle": case "oval": return ellipse(builder, width, height).build();
    case "diamond": points = [[width / 2, 0], [width, height / 2], [width / 2, height], [0, height / 2]]; break;
    case "hexagon": points = [[width * 0.24, 0], [width * 0.76, 0], [width, height / 2],
      [width * 0.76, height], [width * 0.24, height], [0, height / 2]]; break;
    case "parallelogram": points = [[width * 0.18, 0], [width, 0], [width * 0.82, height], [0, height]]; break;
    case "cylinder": {
      const ry = cylinderRy, kx = width * KAPPA / 2, ky = ry * KAPPA;
      return builder.move_to(0, ry)
        .cubic_bezier_to(width / 2, 0, 0, ry - ky, width / 2 - kx, 0)
        .cubic_bezier_to(width, ry, width / 2 + kx, 0, width, ry - ky)
        .line_to(width, height - ry)
        .cubic_bezier_to(width / 2, height, width, height - ry + ky, width / 2 + kx, height)
        .cubic_bezier_to(0, height - ry, width / 2 - kx, height, 0, height - ry + ky).close().build();
    }
    default: points = [[0, 0], [width, 0], [width, height], [0, height]];
  }
  return builder.add_polygon(points, true).build();
}

function visible(color) { return color !== "none" && color !== "transparent"; }

// The scene is in world coordinates. Commands use SVG order: C c1x c1y c2x
// c2y x y. Native painting and all export formats consume these same commands.
function commandBuilder(x = 0, y = 0) {
  const commands = [];
  return {
    move_to(px, py) { commands.push(["M", px + x, py + y]); return this; },
    line_to(px, py) { commands.push(["L", px + x, py + y]); return this; },
    cubic_bezier_to(px, py, ax, ay, bx, by) {
      commands.push(["C", ax + x, ay + y, bx + x, by + y, px + x, py + y]); return this;
    },
    close() { commands.push(["Z"]); return this; },
    add_polygon(points, closed) {
      points.forEach(([px, py], index) => index ? this.line_to(px, py) : this.move_to(px, py));
      if (closed) this.close();
      return this;
    },
    build() { return commands; },
  };
}

function pathPrimitive(commands, fill = null, stroke = null, width = 0, dash = null) {
  return { type: "path", commands, fill, stroke, width, dash };
}

function textPrimitive(item, box, kind, color) {
  const layout = layoutText(item, box, kind);
  return { type: "text", ...layout, color: layout.fontColor ?? color };
}
function imagePrimitives(node, box, colors) {
  const result = [], asset = node.imageState?.asset;
  const commands = outline(commandBuilder(box.x, box.y), "rectangle", box.width, box.height), standalone = node.shape === "image";
  if (standalone && node.fill != null && visible(node.fill)) result.push(pathPrimitive(commands, node.fill));
  if (asset) {
    const scale = Math.min(box.width / asset.width, box.height / asset.height);
    const width = asset.width * scale, height = asset.height * scale;
    result.push({ type: "image", opacity:node.opacity, box: { x: box.x + (box.width - width) / 2,
      y: box.y + (box.height - height) / 2, width, height }, path: asset.displayPath ?? asset.path, filePath: asset.filePath, mime: asset.mime ?? "image/png" });
  } else {
    result.push(pathPrimitive(commands, null, colors.muted, 1.4, [6, 4]));
    const label = node.imageState?.loading ? "Loading image…" :
      `Image unavailable${node.imageState?.error ? `\n${node.imageState.error}` : ""}`;
    result.push(textPrimitive({ label, fontSize: 11, verticalAlign: "top" },
      { x: box.x + 8, y: box.y + 8, width: Math.max(1, box.width - 16), height: Math.max(1, box.height - 16) },
      "node", colors.muted));
  }
  if (standalone && node.stroke != null && visible(node.stroke)) result.push(pathPrimitive(commands, null, node.stroke, 1.4));
  return result;
}

function dashPattern(length = 4) {
  return [length * 1.5, length];
}

export function shapePrimitives(node, colors, ignoreEditing = false) {
  if (node.anchor === true) return [];
  const b = bounds(node), result = [];
  const fill = node.fill ?? colors.node, stroke = node.stroke ?? colors.stroke;
  if (node.shape === "image") result.push(...imagePrimitives(node, b, colors));
  else if (node.shape !== "text") {
    const ry = cylinderRadius(b.width, b.height);
    const commands = outline(commandBuilder(b.x, b.y), node.shape, b.width, b.height, ry, node.borderRadius);
    if (node.shadow) result.push(pathPrimitive(outline(commandBuilder(b.x + 4, b.y + 5), node.shape, b.width, b.height, ry, node.borderRadius), "#00000040"));
    if (visible(fill)) result.push(pathPrimitive(commands, fill));
    if (visible(stroke) && node.strokeWidth !== 0) {
      const dash = node.dashed ? dashPattern(node.dashLength) : null;
      if (node.sketch) for (let i=0;i<2;i++) result.push(pathPrimitive(pen(commands,i),null,stroke,(node.strokeWidth??1)*.58,dash));
      else result.push(pathPrimitive(commands,null,stroke,node.strokeWidth??1,dash));
      if (node.shape === "cylinder") {
        const seam = commandBuilder(b.x, b.y).move_to(0, ry)
          .cubic_bezier_to(b.width / 2, 2 * ry, 0, ry + ry * KAPPA,
            b.width / 2 - b.width * KAPPA / 2, 2 * ry)
          .cubic_bezier_to(b.width, ry, b.width / 2 + b.width * KAPPA / 2,
            2 * ry, b.width, ry + ry * KAPPA).build();
        result.push(pathPrimitive(seam,null,stroke,node.strokeWidth ?? 1,dash));
      }
    }
  }
  if (node.icon && node.shape !== "image") result.push(...imagePrimitives(node, nodeIconBox(node), colors));
  if ((node.shape !== "image" || node.label) && (ignoreEditing || !node.editing)) {
    result.push(textPrimitive(nodeTextItem(node), nodeTextBox(node), "node", colors.fg));
  }
  if (node.shape !== "image" && node.opacity != null && node.opacity !== 1) {
    for (const primitive of result) primitive.opacity = node.opacity;
  }
  return result;
}

function labelBox(edge, route, curved) {
  const leg=curved?1:labelLeg(route,edge.branch);
  let a=route[leg-1],b=route[leg]??a;
  if (curved) {
    const midpoint = routeMidpoint(route);
    let nearest = Infinity;
    for (let i = 1; i < route.length; i++) {
      const distance = distanceToSegment(midpoint, route[i - 1], route[i]);
      if (distance < nearest) { nearest = distance; a = route[i - 1]; b = route[i]; }
    }
    const dx = b.x - a.x, dy = b.y - a.y;
    a = { x: midpoint.x - dx / 2, y: midpoint.y - dy / 2 };
    b = { x: midpoint.x + dx / 2, y: midpoint.y + dy / 2 };
  }
  const style = textStyle(edge, "edge");
  const content = labelMetrics(edge, 226, "edge");
  const width = Math.max(36, Math.ceil(Math.max(content.widest, style.wrap ? Math.min(226, content.width) : content.width)) + 14);
  const height = Math.max(style.lineHeight, content.height) + 8;
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  // Store displacement in world units so the label follows the routed arrow.
  return { x: (horizontal ? x - width / 2 : x + 8) + (edge.labelOffset?.x ?? 0),
    y: (horizontal ? y - height - 7 : y - height / 2) + (edge.labelOffset?.y ?? 0), width, height };
}

export function edgeLabelBox(edge, source, target, allNodes = [source, target], geometry = edgeGeometry(edge, source, target, allNodes)) {
  return labelBox(edge, geometry.route, !!geometry.curve);
}

// Cut the route instead of painting a background that breaks transparent export.
import { roundedRoute } from "./connectors.js";
function routeCommands(route, curve, box, width, radius) {
  const padding = width / 2, left = box ? box.x-padding : Infinity, right = box ? box.x+box.width+padding : Infinity;
  const top = box ? box.y-padding : Infinity, bottom = box ? box.y+box.height+padding : Infinity;
  const builder = commandBuilder();
  let drawing = false;
  function start(point) {
    if (!drawing) builder.move_to(point.x, point.y);
    drawing = true;
  }
  function line(a, b) {
    if (!box) {start(a);builder.line_to(b.x,b.y);return;}
    let enter = 0, exit = 1;
    const dx = b.x - a.x, dy = b.y - a.y;
    for (const [p, q] of [[-dx, a.x - left], [dx, right - a.x], [-dy, a.y - top], [dy, bottom - a.y]]) {
      if (p === 0) { if (q < 0) { start(a); builder.line_to(b.x, b.y); return; } }
      else if (p < 0) enter = Math.max(enter, q / p);
      else exit = Math.min(exit, q / p);
    }
    if (enter > exit) { start(a); builder.line_to(b.x, b.y); return; }
    if (enter > 0) {
      const end = mix(a, b, enter);
      start(a); builder.line_to(end.x, end.y);
    }
    drawing = false;
    if (exit < 1) {
      const begin = mix(a, b, exit);
      start(begin); builder.line_to(b.x, b.y);
    }
  }
  function cubic(points, depth = 0) {
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    if (maxX < left || minX > right || maxY < top || minY > bottom) {
      start(points[0]);
      builder.cubic_bezier_to(points[3].x, points[3].y, points[1].x, points[1].y, points[2].x, points[2].y);
    } else if (depth >= 16 || (minX >= left && maxX <= right && minY >= top && maxY <= bottom)) {
      drawing = false;
    } else {
      const [a, b] = splitCubic(points, 0.5);
      cubic(a, depth + 1); cubic(b, depth + 1);
    }
  }
  if (curve) cubic(curve);
  else roundedRoute(route,radius,line,cubic);
  return builder.build();
}

export function routePrimitives(route, colors, edge, curve, ignoreSelection = false, measuredBox) {
  if (route.length < 2) return [];
  const result = [], color = !ignoreSelection && edge.selected ? colors.accent : edge.stroke ?? colors.stroke;
  const box = measuredBox !== undefined ? measuredBox : edge.label && (ignoreSelection || !edge.editing) ? labelBox(edge, route, !!curve) : null;
  const degenerate = !curve && route.every(point => Math.hypot(point.x - route[0].x, point.y - route[0].y) < EPS);
  if (visible(color) && !degenerate) {
    const width = edge.width ?? 1.5;
    const commands=routeCommands(route,curve,box,width,edge.cornerRadius ?? 10);
    if (commands.length && width > 0) result.push(pathPrimitive(commands, null, color, width,
      edge.dash ? dashPattern(edge.dashLength) : null));
    const head = (tip, previous, type) => {
      const length = Math.hypot(tip.x-previous.x,tip.y-previous.y);
      if (length < EPS) return;
      const ux = (tip.x-previous.x)/length, uy = (tip.y-previous.y)/length;
      const scale=(edge.headSize ?? 10)/10 * Math.min(1.45,Math.max(.85,Math.sqrt(width/1.5)));
      const p = (d,n) => [tip.x+scale*(-d*ux+n*uy),tip.y+scale*(-d*uy-n*ux)];
      if (type === "circle") {
        const [x,y] = p(5,0);
        result.push(pathPrimitive(ellipse(commandBuilder(x-5*scale,y-5*scale),10*scale,10*scale).build(),color));
      } else if (type === "arrow" || type === "cf-one" || type === "cf-many") {
        const path = commandBuilder();
        if (type === "arrow") path.move_to(...p(11,5)).line_to(...p(0,0)).line_to(...p(11,-5));
        else {
          path.move_to(...p(11,6)).line_to(...p(11,-6));
          if (type === "cf-many") path.move_to(...p(0,6)).line_to(...p(11,0)).line_to(...p(0,-6));
        }
        result.push(pathPrimitive(path.build(), null, color, Math.max(1, width)));
      } else {
        const points = type === "diamond" ? [p(0,0),p(7,5),p(14,0),p(7,-5)] : type === "box" ? [p(0,5),p(10,5),p(10,-5),p(0,-5)] : [p(0,0),p(11,5),p(11,-5)];
        result.push(pathPrimitive(commandBuilder().add_polygon(points,true).build(),color));
      }
    };
    if (edge.operator === "<->") head(route[0],curve?.[1] ?? route[1],edge.startHead);
    if (edge.operator !== "--") head(route[route.length-1],curve?.[2] ?? route[route.length-2],edge.endHead);
  }
  if (box) {
    if (edge.labelPlate) result.push(pathPrimitive(outline(commandBuilder(box.x,box.y),"rectangle",box.width,box.height,0,6),colors.panel,colors.border,1));
    result.push(textPrimitive(edge, { x: box.x + 7, y: box.y + 4,
      width: box.width - 14, height: box.height - 8 }, "edge", colors.muted));
  }
  return result;
}

export function primitiveBounds(primitive) {
  if (primitive.type === "text" || primitive.type === "image") return primitive.box;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  // Including cubic controls is conservative and never clips a curve.
  for (const command of primitive.commands) for (let i = 1; i < command.length; i += 2) {
    left = Math.min(left, command[i]); right = Math.max(right, command[i]);
    top = Math.min(top, command[i + 1]); bottom = Math.max(bottom, command[i + 1]);
  }
  const padding = (primitive.width ?? 0) / 2;
  return { x: left - padding, y: top - padding,
    width: right - left + padding * 2, height: bottom - top + padding * 2 };
}

// For a selection, keep the full routing context so an exported arrow follows
// the same path even when its endpoints or obstacles are not being drawn.
export function createScene(nodes, edges, colors, routingNodes = nodes) {
  const primitives = [], byId = new Map(routingNodes.map(node => [node.id, node]));
  for (const node of nodes) {
    if ((node.icon || node.shape === "image") && !node.imageState?.asset) {
      const reason = node.imageState?.error || (node.imageState?.loading ? "Image is still loading." : "Image is not loaded.");
      throw new Error(`Cannot export image "${node.id}" (${node.icon ?? "no file reference"}): ${reason}`);
    }
  }
  for (const node of nodes) if (node.container) primitives.push(...shapePrimitives(node,colors,true));
  for (const edge of edges) {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    if (!source || !target) throw new Error(`Missing endpoint for connection ${edge.id}.`);
    const geometry = edgeGeometry(edge, source, target, routingNodes);
    primitives.push(...routePrimitives(geometry.route, colors, edge, geometry.curve, true));
  }
  for (const node of nodes) if (!node.container) primitives.push(...shapePrimitives(node, colors, true));
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  // Transparent image content can be smaller than its rectangular node.
  for (const node of nodes) if (node.shape === "image") {
    const b = bounds(node);
    left = Math.min(left, b.x); top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.width); bottom = Math.max(bottom, b.y + b.height);
  }
  for (const primitive of primitives) {
    const b = primitiveBounds(primitive);
    left = Math.min(left, b.x); top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.width); bottom = Math.max(bottom, b.y + b.height);
  }
  return { primitives, bounds: primitives.length ? { x: left, y: top, width: right - left, height: bottom - top } :
    { x: 0, y: 0, width: 1, height: 1 }, background: colors.bg };
}

// Clip against the outline, not the frame's smaller selectable region.
function boundaryToward(node, target) {
  if (node.anchor === true) return center(node);
  const origin = center(node);
  const dx = target.x - origin.x, dy = target.y - origin.y, length = Math.hypot(dx, dy);
  if (length < EPS) return portOn(node, "right");
  // Extend the ray past the full node even if the other endpoint is inside it.
  const reach = Math.max(node.width, node.height, 1) * 2;
  const ray = { x: dx / length * reach, y: dy / length * reach };
  let inside = 0, outside = 1;
  for (let i = 0; i < 32; i++) {
    const t = (inside + outside) / 2;
    if (contains(node, { x: origin.x + ray.x * t, y: origin.y + ray.y * t }, false)) inside = t;
    else outside = t;
  }
  return { x: origin.x + ray.x * outside, y: origin.y + ray.y * outside };
}
