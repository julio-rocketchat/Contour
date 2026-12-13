const MIN_WIDTH = 40;
const MIN_HEIGHT = 32;
const EPSILON = 1e-7;

function settings(options) {
  return { grid: false, guides: true, gridSize: 16, tolerance: 6, bypass: false, aspect: false, ...options };
}

function coordinates(box, axis) {
  const start = axis === "x" ? box.x : box.y;
  const size = axis === "x" ? box.width : box.height;
  return [start, start + size / 2, start + size];
}

function nearestGuide(values, targets, axis, tolerance) {
  let distance = Infinity, best = null;
  const size = axis === "x" ? "width" : "height";
  for (const target of targets) {
    const start = target[axis], half = target[size] / 2;
    for (let k=0; k<3; k++) {
      const value = start + k*half;
      for (let i=0; i<values.length; i++) {
        const delta = value - values[i], d = Math.abs(delta);
        if (d <= tolerance && d < distance) {
          best = { delta, value };
          if (!d) return best;
          distance = d;
        }
      }
    }
  }
  return best;
}

function matchingGuides(box, targets, axes) {
  const result = [];
  for (const axis of axes) {
    const values = coordinates(box, axis);
    const perpendicular = axis === "x" ? "y" : "x";
    const size = axis === "x" ? "height" : "width";
    const span = axis === "x" ? "width" : "height";
    for (const target of targets) {
      const origin = target[axis], half = target[span] / 2;
      for (let k=0; k<3; k++) {
        const value = origin + k*half;
        if (Math.abs(values[0]-value) >= EPSILON && Math.abs(values[1]-value) >= EPSILON &&
            Math.abs(values[2]-value) >= EPSILON) continue;
        const start = Math.min(box[perpendicular], target[perpendicular]);
        const end = Math.max(box[perpendicular] + box[size], target[perpendicular] + target[size]);
        const existing = result.find(guide => guide.axis === axis && Math.abs(guide.value - value) < EPSILON);
        if (existing) {
          existing.start = Math.min(existing.start, start);
          existing.end = Math.max(existing.end, end);
        } else result.push({ axis, value, start, end });
      }
    }
  }
  return result;
}

// Only compare neighbours in the same row/column. Two linear passes avoid
// considering every pair of shapes on each mouse move.
function spacing(box, targets, axis, tolerance) {
  const horizontal = axis === "x";
  const cross = horizontal ? "y" : "x", span = horizontal ? "height" : "width";
  const size = horizontal ? "width" : "height";
  const start = box[axis], end = start + box[size];
  const far = t => t[axis] + t[size];
  const overlaps = (a, b) => a[cross] < b[cross] + b[span] && b[cross] < a[cross] + a[span];
  let left, right, prev, next;
  for (const t of targets) {
    if (!overlaps(box, t)) continue;
    if (far(t) <= start && (!left || far(t) > far(left))) left = t;
    if (t[axis] >= end && (!right || t[axis] < right[axis])) right = t;
  }
  if (!left && !right) return null;
  for (const t of targets) {
    if (!overlaps(box, t)) continue;
    if (left && far(t) <= left[axis] && overlaps(left, t) && (!prev || far(t) > far(prev))) prev = t;
    if (right && t[axis] >= far(right) && overlaps(right, t) && (!next || t[axis] < next[axis])) next = t;
  }
  let best = null;
  function offer(delta, a, b, c) {
    if (Math.abs(delta) > tolerance || (best && Math.abs(best.delta) <= Math.abs(delta))) return;
    if ((left && start + delta < far(left)) || (right && end + delta > right[axis])) return;
    best = { delta, parts: [a, b, c], cross, span, axis, size };
  }
  if (left && right) offer((far(left) + right[axis] - start - end) / 2, left, box, right);
  if (prev) offer(far(left) + left[axis] - far(prev) - start, prev, left, box);
  if (next) offer(right[axis] - (next[axis] - far(right)) - end, box, right, next);
  return best;
}

function gapGuides({ parts, cross, span, axis, size }) {
  const result = [];
  for (let i = 0; i < 2; i++) {
    const a = parts[i], b = parts[i + 1], start = a[axis] + a[size], end = b[axis];
    const value = (Math.max(a[cross], b[cross]) + Math.min(a[cross] + a[span], b[cross] + b[span])) / 2;
    result.push({ axis: cross, value, start, end, gap: Math.round(end - start) });
  }
  return result;
}

/** Absolute drag deltas; tolerance is supplied in world units (screen pixels / zoom). */
export function snapMove(box, dx, dy, targets = [], options = {}) {
  const opts = settings(options);
  const locked = opts.constrain ? Math.abs(dx) >= Math.abs(dy) ? "y" : "x" : null;
  if (locked === "x") dx = 0;
  if (locked === "y") dy = 0;
  if (opts.bypass) return { dx, dy, guides: [] };
  const moved = { x: box.x + dx, y: box.y + dy, width: box.width, height: box.height };
  const axes = [], gaps = [];
  for (const axis of ["x", "y"]) {
    if (axis === locked) continue;
    const guide = opts.guides ? nearestGuide(coordinates(moved, axis), targets, axis, opts.tolerance) : null;
    const equal = opts.guides ? spacing(moved, targets, axis, opts.tolerance) : null;
    if (equal && (!guide || Math.abs(equal.delta) <= Math.abs(guide.delta))) {
      moved[axis] += equal.delta;
      gaps.push(equal);
    } else if (guide) {
      moved[axis] += guide.delta;
      axes.push(axis);
    } else if (opts.grid) moved[axis] = Math.round(moved[axis] / opts.gridSize) * opts.gridSize;
  }
  const guides = matchingGuides(moved, targets, axes);
  for (const gap of gaps) guides.push(...gapGuides(gap));
  return { dx: moved.x - box.x, dy: moved.y - box.y, guides };
}

export function snapPoint(point, options = {}) {
  const opts = settings(options);
  if (!opts.grid || opts.bypass) return { x: point.x, y: point.y };
  return { x: Math.round(point.x / opts.gridSize) * opts.gridSize,
    y: Math.round(point.y / opts.gridSize) * opts.gridSize };
}

/** Opposite edges stay fixed. Proportional side drags expand around the cross-axis center. */
export function snapResize(node, corner, dx, dy, targets = [], options = {}) {
  const opts = settings(options);
  const west = corner.includes("w"), north = corner.includes("n");
  const sx = west ? -1 : corner.includes("e") ? 1 : 0;
  const sy = north ? -1 : corner.includes("s") ? 1 : 0;
  const axesInUse = !sx ? ["y"] : !sy ? ["x"] : ["x", "y"];
  const fixedX = west ? node.x + node.width : node.x;
  const fixedY = north ? node.y + node.height : node.y;
  const ratio = node.width / node.height;
  const floorW = opts.minWidth ?? Math.min(node.width, MIN_WIDTH);
  const floorH = opts.minHeight ?? Math.min(node.height, MIN_HEIGHT);
  const minWidth = opts.aspect ? Math.max(floorW, floorH * ratio) : floorW;
  const minHeight = opts.aspect ? minWidth / ratio : floorH;
  let width = node.width + sx * dx, height = node.height + sy * dy;
  if (opts.aspect) {
    const scaleX = width / node.width, scaleY = height / node.height;
    const scale = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
    width = Math.max(minWidth, node.width * scale);
    height = width / ratio;
  } else {
    width = Math.max(minWidth, width);
    height = Math.max(minHeight, height);
  }
  const boxFor = (w, h) => ({
    x: !sx ? node.x + (node.width - w) / 2 : west ? fixedX - w : fixedX,
    y: !sy ? node.y + (node.height - h) / 2 : north ? fixedY - h : fixedY,
    width: w, height: h,
  });
  if (opts.bypass) return { ...boxFor(width, height), guides: [] };

  const candidates = { x: [], y: [] };
  if (opts.guides) {
    for (const axis of axesInUse) {
      const sign = axis === "x" ? sx : sy;
      const fixed = axis === "x" ? fixedX : fixedY;
      const length = axis === "x" ? width : height;
      for (const target of targets) {
        for (const value of coordinates(target, axis)) {
          // Only the moving edge and center can influence a resize, not the fixed edge.
          for (const fraction of [1, 0.5]) {
            const delta = (value - (fixed + sign * length * fraction)) / fraction;
            const next = length + sign * delta;
            const minimum = axis === "x" ? minWidth : minHeight;
            if (next >= minimum - EPSILON && Math.abs(delta) <= opts.tolerance) {
              candidates[axis].push({ length: Math.max(minimum, next), distance: Math.abs(delta) });
            }
          }
        }
      }
      candidates[axis].sort((a, b) => a.distance - b.distance);
    }
  }

  const axes = [];
  if (opts.aspect) {
    let best = null;
    for (const axis of axesInUse) {
      for (const candidate of candidates[axis]) {
        const w = axis === "x" ? candidate.length : candidate.length * ratio;
        const h = w / ratio;
        const distance = Math.hypot(w - width, h - height);
        if (distance <= opts.tolerance && (!best || distance < best.distance)) best = { w, h, axis, distance };
      }
    }
    if (best) {
      width = best.w;
      height = best.h;
      axes.push(best.axis);
    } else if (opts.grid) {
      let gridBest = null;
      for (const axis of axesInUse) {
        const sign = axis === "x" ? sx : sy;
        const fixed = axis === "x" ? fixedX : fixedY;
        const length = axis === "x" ? width : height;
        const active = fixed + sign * length;
        const snapped = Math.round(active / opts.gridSize) * opts.gridSize;
        const next = sign * (snapped - fixed);
        const w = axis === "x" ? next : next * ratio;
        const h = w / ratio;
        if (w < minWidth - EPSILON || h < minHeight - EPSILON) continue;
        const distance = Math.hypot(w - width, h - height);
        if (!gridBest || distance < gridBest.distance) gridBest = { w, h, distance };
      }
      if (gridBest) { width = gridBest.w; height = gridBest.h; }
    }
  } else {
    for (const axis of axesInUse) {
      let length = axis === "x" ? width : height;
      if (candidates[axis].length) {
        length = candidates[axis][0].length;
        axes.push(axis);
      } else if (opts.grid) {
        const fixed = axis === "x" ? fixedX : fixedY, sign = axis === "x" ? sx : sy;
        length = sign * (Math.round((fixed + sign * length) / opts.gridSize) * opts.gridSize - fixed);
        length = Math.max(axis === "x" ? minWidth : minHeight, length);
      }
      if (axis === "x") width = length;
      else height = length;
    }
  }
  const box = boxFor(width, height);
  return { ...box, guides: matchingGuides(box, targets, axes) };
}
