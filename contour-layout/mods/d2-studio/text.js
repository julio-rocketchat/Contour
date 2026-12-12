import { MONO } from "./design.js";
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

function insets(shape) {
  return { x: shape === "diamond" ? 0.22 : shape === "circle" || shape === "oval" ? 0.14 :
    shape === "hexagon" || shape === "parallelogram" ? 0.16 : 0.06, y: shape === "diamond" ? 0.22 : 0.12 };
}

function nodeContentBox(node) {
  const inset = { ...insets(node.shape) }, diameter = Math.min(node.width, node.height);
  if (node.icon) {
    if (node.shape === "diamond") inset.x = inset.y = 0.26;
    else if (node.shape === "circle" || node.shape === "oval") inset.x = inset.y = 0.15;
    else if (node.shape === "cylinder") inset.y = 0.2;
  }
  const width = node.shape === "circle" ? diameter : node.width, height = node.shape === "circle" ? diameter : node.height;
  return { x: node.x + (node.width - width) / 2 + width * inset.x,
    y: node.y + (node.height - height) / 2 + height * inset.y,
    width: width * (1 - 2 * inset.x), height: height * (1 - 2 * inset.y) };
}

function iconContent(node) {
  const box = nodeContentBox(node), hasLabel = !!String(node.label ?? "");
  const gap = hasLabel ? Math.min(10, box.height * 0.1) : 0;
  const naturalLabelHeight = hasLabel ? layoutText(node, { ...box, height: 0 }).height : 0;
  const size = Math.max(0, Math.min(48, box.width, box.height - gap - Math.min(naturalLabelHeight, box.height / 2)));
  const labelHeight = Math.min(naturalLabelHeight, Math.max(0, box.height - size - gap));
  const y = box.y + (box.height - size - gap - labelHeight) / 2;
  return { icon: { x: box.x + (box.width - size) / 2, y, width: size, height: size },
    text: { x: box.x, y: y + size + gap, width: box.width, height: labelHeight } };
}

export function nodeIconBox(node) {
  if (node.shape === "image") return { x: node.x, y: node.y, width: node.width, height: node.height };
  return node.icon ? iconContent(node).icon : null;
}

export function nodeTextBox(node) {
  if (node.container) return { x:node.x+10, y:node.y+6, width:node.width-20, height:32 };
  if (node.shape === "image") {
    const box = { x: node.x, y: node.y + node.height + 8, width: node.width, height: 0 };
    return { ...box, height: layoutText(node, box).height };
  }
  return node.icon ? iconContent(node).text : nodeContentBox(node);
}

function graphemes(text) {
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
  if (/^[\p{Mark}\u200d\ufe0e\ufe0f]+$/u.test(text)) return 0;
  if (style.fontFamily === MONO) return style.fontSize * (/[^\u0000-\u00ff]/u.test(text) && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}]/u.test(text) ? 1.2 : 0.6);
  const code = text.codePointAt(0);
  const units = code >= 32 && code <= 126 ? ASCII_WIDTHS[code - 32] / 1000 : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u.test(text) ? 1 : 0.65;
  return units * style.fontSize * (style.bold ? 1.04 : 1);
}

function wrapLine(text, width, style) {
  if (!style.wrap || !text) return [text];
  const parts = graphemes(text), lines = [];
  let start = 0;
  while (start < parts.length) {
    let end = start, used = 0, breakAt = -1;
    while (end < parts.length) {
      const next = advance(parts[end], style);
      if (end > start && used + next > width) break;
      used += next;
      if (/\s/u.test(parts[end])) breakAt = end + 1;
      end++;
    }
    if (end === parts.length) { lines.push(parts.slice(start).join("")); break; }
    const stop = breakAt > start ? breakAt : end;
    lines.push(parts.slice(start, stop).join("").replace(/\s+$/u, ""));
    start = stop;
    while (start < parts.length && /\s/u.test(parts[start])) start++;
  }
  return lines;
}

export function layoutText(item, box, kind = "node") {
  const style = textStyle(item, kind), lines = [];
  for (const line of String(item?.label ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    for (const wrapped of wrapLine(line, Math.max(0, box.width), style)) lines.push(wrapped);
  }
  const height = lines.length * style.lineHeight;
  const offset = style.verticalAlign === "top" ? 0 : style.verticalAlign === "bottom" ? box.height - height : (box.height - height) / 2;
  return { ...style, box, lines: lines.map((text, index) => ({ text, x: box.x, y: box.y + offset + index * style.lineHeight, width: box.width, height: style.lineHeight })), height };
}

export function fitTextNode(node) {
  const style = textStyle(node), inset = insets(node.shape);
  const hasIcon = !!node.icon && node.shape !== "image";
  if (hasIcon) {
    if (node.shape === "diamond") inset.x = inset.y = 0.26;
    else if (node.shape === "circle" || node.shape === "oval") inset.x = inset.y = 0.15;
    else if (node.shape === "cylinder") inset.y = 0.2;
  }
  const iconHeight = hasIcon ? 48 + (String(node.label ?? "") ? 10 : 0) : 0;
  let naturalWidth = 0, widestGlyph = 0;
  for (const line of String(node.label ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    let lineWidth = 0;
    for (const part of graphemes(line)) {
      const width = advance(part, style);
      lineWidth += width;
      widestGlyph = Math.max(widestGlyph, width);
    }
    naturalWidth = Math.max(naturalWidth, lineWidth);
  }
  const minWidth = node.shape === "text" ? 32 : 48, minHeight = node.shape === "text" ? 24 : 32;
  let width = Math.max(minWidth, style.wrap ? Math.max(node.width || minWidth, Math.ceil(widestGlyph / (1 - 2 * inset.x))) :
    Math.ceil(naturalWidth / (1 - 2 * inset.x)));
  if (hasIcon) width = Math.max(width, Math.ceil(48 / (1 - 2 * inset.x)));
  const box = { x: 0, y: 0, width: width * (1 - 2 * inset.x), height: 0 };
  let height = Math.max(minHeight, Math.ceil((layoutText(node, box).height + iconHeight) / (1 - 2 * inset.y)));
  if (node.shape === "circle") {
    width = Math.max(width, height);
    box.width = width * (1 - 2 * inset.x);
    height = Math.max(width, Math.ceil((layoutText(node, box).height + iconHeight) / (1 - 2 * inset.y)));
    width = height;
  }
  return { width, height };
}

export function fitEditedLabel(node,label) {
  if (node.container || node.shape==="image" || node.blockLanguage) return {label};
  const {width,height}=fitTextNode({...node,label});
  if (node.shape==="text") return {label,width,height};
  const side=Math.max(width,height,node.width,node.height);
  const equal=node.shape==="circle" || node.shape==="square";
  const w=equal?side:width,h=equal?side:height;
  return {label,...(w>node.width && {width:w}),...(h>node.height && {height:h})};
}
