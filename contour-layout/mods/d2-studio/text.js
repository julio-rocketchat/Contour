import { MONO } from "./design.js";
import { equalSides } from "./shapes.js";
// Shared world-space line boxes: native painting and exports must not rewrap them.
const ALIGN = new Set(["left", "center", "right"]);
const VERTICAL = new Set(["top", "middle", "bottom"]);
const segmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
const ASCII_WIDTHS = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];

export function textStyle(item, kind = "node") {
  const edge = kind === "edge", size = item?.fontSize;
  const fontSize = Number.isInteger(size) && size >= 8 && size <= 100 ? size : edge || item?.container ? 12 : 14;
  return {
    fontFamily: item?.fontFamily === "mono" || item?.fontFamily === MONO ? MONO : "Helvetica",
    fontSize,
    ...(typeof item?.fontColor === "string" ? { fontColor: item.fontColor } : {}),
    bold: item?.bold === true, italic: item?.italic === true,
    textAlign: ALIGN.has(item?.textAlign) ? item.textAlign : "center",
    verticalAlign: VERTICAL.has(item?.verticalAlign) ? item.verticalAlign : "middle",
    wrap: item?.wrap !== false,
    lineHeight: fontSize * (edge ? 1.3 : 1.35),
  };
}

// Fractional content rectangles, in the coordinates of the painted outlines.
// In particular the cylinder lid, person head and callout tail are not space
// for labels. Sizing and painting must use the very same rectangles.
const RECT = [.06, .12, .88, .76];
const CONTENT = {
  diamond: [.26, .26, .48, .48], circle: [.15, .15, .70, .70], oval: [.15, .15, .70, .70],
  hexagon: [.20, .12, .60, .76], parallelogram: [.17, .12, .66, .76], step: [.18, .12, .64, .76],
  cylinder: [.06, .31, .88, .54], package: [.06, .18, .88, .74], page: [.12, .12, .76, .76],
  document: [.06, .08, .88, .67], callout: [.06, .08, .88, .68], stored_data: [.25, .12, .65, .76],
  cloud: [.17, .22, .66, .65], person: [.15, .55, .70, .40],
};
const ICON = 48, MIN_ICON = 24, GAP = 10;

function nodeContentBox(node) {
  const [left, top, w, h] = CONTENT[node.shape] ?? RECT;
  const diameter = Math.min(node.width, node.height);
  const width = node.shape === "circle" ? diameter : node.width, height = node.shape === "circle" ? diameter : node.height;
  return { x: node.x + (node.width - width) / 2 + width * left,
    y: node.y + (node.height - height) / 2 + height * top, width: width * w, height: height * h };
}

function iconContent(node) {
  const box = nodeContentBox(node), hasLabel = !!String(node.label ?? "");
  const gap = hasLabel ? Math.min(GAP, box.height * 0.1) : 0;
  const naturalLabelHeight = hasLabel ? labelMetrics(node, box.width).height : 0;
  const available = box.height - gap;
  const labelHeight = Math.min(naturalLabelHeight, available - Math.min(MIN_ICON, available / 2));
  const size = Math.min(ICON, box.width, available - labelHeight);
  const y = box.y + (box.height - size - gap - labelHeight) / 2;
  return { icon: { x: box.x + (box.width - size) / 2, y, width: size, height: size },
    text: { x: box.x, y: y + size + gap, width: box.width, height: labelHeight } };
}

export function nodeIconBox(node) {
  if (node.shape === "image") return { x: node.x, y: node.y, width: node.width, height: node.height };
  return node.icon ? iconContent(node).icon : null;
}

export function nodeTextBox(node) {
  if (node.container) return { x:node.x+10, y:node.y+6, width:Math.max(1,node.width-20), height:32 };
  if (node.shape === "image") {
    const style = textStyle(node), metrics = labelMetrics(node, node.width);
    const width = Math.max(node.width, style.wrap ? metrics.widest : metrics.width);
    return { x: node.x + (node.width - width) / 2, y: node.y + node.height + 8, width, height: metrics.height };
  }
  return node.icon ? iconContent(node).text : nodeContentBox(node);
}

function graphemes(text) {
  if (!/[^\x00-\x7f]/.test(text)) return text;
  if (segmenter) return Array.from(segmenter.segment(text), part => part.segment);
  const result = [];
  let join = false, regional = false;
  for (const point of text) {
    const code = point.codePointAt(0), mark = /\p{Mark}/u.test(point) || code === 0xfe0f || code === 0xfe0e || code >= 0x1f3fb && code <= 0x1f3ff;
    const flag = code >= 0x1f1e6 && code <= 0x1f1ff;
    if (result.length && (mark || join || code === 0x200d || flag && regional)) result[result.length - 1] += point;
    else result.push(point);
    join = code === 0x200d;
    regional = flag && !regional;
  }
  return result;
}

function advance(text, style) {
  if (text === "\t") return style.fontSize * (style.fontFamily === MONO ? 2.4 : 1.112);
  const code = text.codePointAt(0);
  if (code > 126 && /^[\p{Mark}\u200d\ufe0e\ufe0f]+$/u.test(text)) return 0;
  const wide = (code > 255 || text.length > 1) &&
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3\u3000-\u303f\uff01-\uff60]/u.test(text);
  if (style.fontFamily === MONO) return style.fontSize * (wide ? 1.2 : 0.61);
  const units = wide ? 1.1 : code >= 32 && code <= 126 ? ASCII_WIDTHS[code - 32] / 1000 : 0.75;
  return units * style.fontSize * (style.bold ? 1.12 : 1) * (style.italic ? 1.03 : 1);
}

function slice(parts, start, end) {
  const segment = parts.slice(start, end);
  return typeof segment === "string" ? segment : segment.join("");
}

// Measure without allocating any line boxes. The optional output is populated
// only for painting; measurements and actual breaks follow the same pass.
export function measureText(label, style, width = Infinity, output = null) {
  let natural = 0, widest = 0, count = 0;
  for (const line of String(label ?? "").split(/\r\n?|\n/)) {
    const parts = graphemes(line);
    let start = 0, used = 0, total = 0, lastSpace = -1, word = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i], next = advance(part, style);
      total += next;
      widest = Math.max(widest, next);
      if (!style.wrap || width === Infinity) continue;
      const space = /\s/u.test(part);
      // A word moved after a space can itself be wider than a whole line.
      while (i > start && used + next > width) {
        const stop = !space && lastSpace > start ? lastSpace : i;
        if (output) output.push(slice(parts, start, stop).trimEnd());
        count++;
        if (space) {
          while (i + 1 < parts.length && /\s/u.test(parts[i + 1])) {
            const skipped = advance(parts[++i], style);
            total += skipped;
            widest = Math.max(widest, skipped);
          }
          start = i + 1;
          used = word = 0;
          break;
        }
        start = stop === i ? i : stop + 1;
        used = word = stop === i ? 0 : word;
        lastSpace = -1;
      }
      if (start > i) continue;
      used += next;
      if (space) { lastSpace = i; word = 0; }
      else word += next;
    }
    natural = Math.max(natural, total);
    if (!start || start < parts.length) {
      if (output) output.push(start ? slice(parts, start) : line);
      count++;
    }
  }
  return { width: natural, widest, height: count * style.lineHeight };
}

function fits(metrics, box, wrap) {
  return metrics.height <= box.height + 1e-6 && (wrap ? metrics.widest : metrics.width) <= box.width + 1e-6;
}

export function nodeTextItem(node) {
  if (!node.blockLanguage) return node;
  const md = ["md", "markdown"].includes(node.blockLanguage);
  const label = md ? node.label.replace(/^#{1,6}\s+/gm,"").replace(/\*\*(.+?)\*\*/g,"$1").replace(/^[-*] /gm,"• ") : node.label;
  return { ...node, label, textAlign:node.textAlign ?? "left", verticalAlign:node.verticalAlign ?? "top",
    fontFamily:md ? node.fontFamily : "mono" };
}

// Constrained imports and explicit dimensions take precedence over auto-growth.
// Check the smallest display size without allocating line boxes or rewriting D2.
export function textOverflows(node) {
  if (!node.label || node.anchor || node.shape === "image") return false;
  const item = nodeTextItem(node), box = nodeTextBox(node), style = textStyle(item);
  style.fontSize = 8;
  style.lineHeight = 8 * 1.35;
  return !fits(measureText(item.label, style, box.width), box, style.wrap);
}

// Bound both caches to live objects, not arbitrary strings or zoom levels.
// During a drag only line placement changes, never the line breaks.
const measurements = new WeakMap(), layouts = new WeakMap();
function matches(entry, item, style, width) {
  return entry && entry.label === item.label && entry.width === width &&
    entry.size === style.fontSize && entry.family === style.fontFamily &&
    entry.bold === style.bold && entry.italic === style.italic &&
    entry.wrap === style.wrap && entry.lineHeight === style.lineHeight;
}

function signature(item, style, width) {
  return { label:item.label, width, size:style.fontSize, family:style.fontFamily, bold:style.bold,
    italic:style.italic, wrap:style.wrap, lineHeight:style.lineHeight };
}

export function labelMetrics(item, width, kind = "node") {
  const style = textStyle(item, kind);
  let entry = measurements.get(item);
  if (!matches(entry, item, style, width)) {
    entry = signature(item, style, width);
    entry.metrics = measureText(item.label, style, width);
    measurements.set(item, entry);
  }
  return entry.metrics;
}

export function layoutText(item, box, kind = "node") {
  const style = textStyle(item, kind);
  let entry = layouts.get(item);
  if (!matches(entry, item, style, box.width) || entry.height !== box.height) {
    entry = signature(item, style, box.width);
    entry.height = box.height;
    entry.layout = wrapLabel(item, box, kind, style);
    layouts.set(item, entry);
  }
  const { lines, height, fontSize, lineHeight } = entry.layout;
  const offset = style.verticalAlign === "top" ? 0 : style.verticalAlign === "bottom" ? box.height - height : (box.height - height) / 2;
  return { ...style, fontSize, lineHeight, box, lines: lines.map((text, index) => ({
    text, x: box.x, y: box.y + offset + index * lineHeight, width: box.width, height: lineHeight,
  })), height };
}

function wrapLabel(item, box, kind, style) {
  const lines = [];
  let metrics = measureText(item?.label, style, box.width, lines);
  // Imported or deliberately constrained geometry cannot be rewritten while
  // painting. Use the largest readable size that fits, without editing D2.
  if (kind === "node" && box.height > 0 && style.fontSize > 8 && !fits(metrics, box, style.wrap)) {
    let low = 8, high = style.fontSize - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      style.fontSize = mid;
      style.lineHeight = mid * 1.35;
      if (fits(measureText(item?.label, style, box.width), box, style.wrap)) low = mid;
      else high = mid - 1;
    }
    style.fontSize = low;
    style.lineHeight = low * 1.35;
    lines.length = 0;
    metrics = measureText(item?.label, style, box.width, lines);
  }
  return { lines:lines.map(text => text.replaceAll("\t", "    ")), height:metrics.height,
    fontSize:style.fontSize, lineHeight:style.lineHeight };
}

function canFit(node) {
  return !node.anchor && !node.container && node.shape !== "image" && !node.blockLanguage;
}

// Only an explicit Fit command may tighten a frame. Automatic edits keep its
// origin, current width for wrapping, and any extra room the user provided.
function fitSize(node, { tight = false, fixedWidth = false, fixedHeight = false, ratio = 0 } = {}) {
  if (!tight && !canFit(node)) return { width: node.width, height: node.height };
  const style = textStyle(node), [, , w, h] = CONTENT[node.shape] ?? RECT;
  const icon = node.icon ? tight ? ICON : MIN_ICON : 0;
  const gap = icon && node.label ? GAP : 0;
  const metrics = measureText(node.label, style, style.wrap ? node.width * w : Infinity);
  const minimum = Math.ceil(Math.max(icon, style.wrap ? metrics.widest : metrics.width) / w);
  let width = fixedWidth ? node.width : Math.max(minimum, tight ? node.shape === "text" ? 32 : 48 : node.width);
  if (tight && style.wrap) width = Math.max(width, node.width);
  const floor = tight ? node.shape === "text" ? 24 : 32 : node.height;
  const required = size => {
    const text = !node.label ? 0 : size === node.width || !style.wrap ? metrics.height : measureText(node.label, style, size * w).height;
    return Math.max(floor, Math.ceil((text + icon + gap) / h));
  };
  if (equalSides(node.shape)) ratio = 1;
  if (!ratio && !fixedHeight) return { width, height: required(width) };
  // Wrapping changes as a square grows. Find the smallest sufficient side,
  // not the height of a one-character column at the initial width.
  width = Math.max(width, Math.ceil(floor * ratio));
  let high = fixedHeight ? Math.ceil(metrics.width / w) : Math.max(width, Math.ceil(required(width) * ratio));
  // Widening cannot help if the explicit line breaks alone exceed the height.
  if (fixedHeight && (high <= width || required(width) <= floor || required(high) > floor)) return { width, height: floor };
  while (width < high) {
    const mid = Math.floor((width + high) / 2);
    if (required(mid) <= (fixedHeight ? floor : mid / ratio)) high = mid;
    else width = mid + 1;
  }
  return { width, height: fixedHeight ? floor : width / ratio };
}

export function fitTextNode(node) {
  // Fitting a group header must never tighten the frame around its children.
  if (node.container) {
    const header = measureText(node.label, textStyle(node));
    return { width: Math.max(node.width, Math.ceil(header.width) + 20), height: node.height };
  }
  if (node.anchor || node.shape === "image") return { width: node.width, height: node.height };
  const code = node.blockLanguage && !["md", "markdown"].includes(node.blockLanguage);
  return fitSize(code ? { ...node, fontFamily: "mono" } : node, { tight: true });
}

export function fitNewNode(node) {
  return Object.assign(node, fitSize(node));
}

const METRICS = ["label", "shape", "icon", "fontSize", "fontFamily", "bold", "italic", "wrap", "width"];
const DEFAULTS = { fontSize: 14, fontFamily: "sans", bold: false, italic: false, wrap: true, icon: null };

export function fitNodeChanges(node, changes) {
  const shape = changes.shape ?? node.shape;
  const fixedWidth = changes.width !== undefined, fixedHeight = changes.height !== undefined;
  if (equalSides(shape) && (fixedWidth || fixedHeight)) {
    if (fixedWidth && fixedHeight && changes.width !== changes.height) throw new Error(`${shape} requires equal width and height.`);
    const side = changes.width ?? changes.height;
    return { ...changes, width: side, height: side };
  }
  if (fixedWidth && fixedHeight || !METRICS.some(key =>
    Object.hasOwn(changes, key) && (node[key] ?? DEFAULTS[key]) !== changes[key])) return changes;
  const next = { ...node, ...changes };
  const { width, height } = fitSize(next, { fixedWidth, fixedHeight });
  if (width === next.width && (fixedHeight || height === next.height)) return changes;
  return { ...changes, ...(width !== next.width && { width }), ...(!fixedHeight && height !== next.height && { height }) };
}

export function fitEditedLabel(node, label) {
  return fitNodeChanges(node, { label });
}

// Adjust the preview itself so pointer-up commits exactly what was displayed.
// Keep the opposite grip fixed, centering growth on an undragged axis.
export function fitResize(node, box, corner, aspect) {
  if (!canFit(node) || !node.label && !node.icon) return false;
  const width = Math.round(box.width), height = Math.round(box.height);
  const size = fitSize({ ...node, width, height }, { ratio: aspect ? node.width / node.height : 0 });
  if (size.width <= width && Math.round(size.height) <= height) return false;
  box.x += (box.width - size.width) * (corner.includes("w") ? 1 : corner.includes("e") ? 0 : .5);
  box.y += (box.height - size.height) * (corner.includes("n") ? 1 : corner.includes("s") ? 0 : .5);
  Object.assign(box, size);
  return true;
}
