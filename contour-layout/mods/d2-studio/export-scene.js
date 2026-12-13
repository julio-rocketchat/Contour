import { createScene } from "./geometry.js";
import { backgrounds, paperColor, paperLines, paperWeight } from "./paper.js";

function xml(value) {
  return Array.from(String(value), character => {
    const code = character.codePointAt(0);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) ||
        (code >= 0xD800 && code <= 0xDFFF) || code === 0xFFFE || code === 0xFFFF) return "�";
    return character;
  }).join("").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function viewport(scene, padding) {
  if (!Number.isFinite(padding) || padding < 0) throw new Error("Export padding must be nonnegative.");
  return { x: scene.bounds.x - padding, y: scene.bounds.y - padding,
    width: Math.max(1, scene.bounds.width + padding * 2),
    height: Math.max(1, scene.bounds.height + padding * 2) };
}

function sceneToSvg(scene, box, background) {
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">`,
  ];
  if (background && scene.background) parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="${xml(scene.background)}"/>`);
  for (let index = 0; index < scene.primitives.length; index++) {
    const primitive = scene.primitives[index];
    if (primitive.type === "image") {
      const box = primitive.box;
      parts.push(`<image x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" opacity="${primitive.opacity??1}" href="d2-studio-image:${index}"/>`);
      continue;
    }
    if (primitive.type === "path") {
      const commands = primitive.commands.map(command => command.join(" ")).join(" ");
      const dash = primitive.dash ? ` stroke-dasharray="${primitive.dash.join(" ")}"` : "";
      parts.push(`<path d="${commands}" fill="${xml(primitive.fill ?? "none")}" stroke="${xml(primitive.stroke ?? "none")}" stroke-width="${primitive.width ?? 0}"${dash}/>`);
      continue;
    }
    const clip = primitive.box, id = `text-clip-${index}`;
    parts.push(`<defs><clipPath id="${id}"><rect x="${clip.x}" y="${clip.y}" width="${clip.width}" height="${clip.height}"/></clipPath></defs>`);
    const family = primitive.fontFamily === "Helvetica" ? "Helvetica, Arial, Liberation Sans, sans-serif"
      : `${xml(primitive.fontFamily)}, Consolas, Liberation Mono, monospace`;
    parts.push(`<g clip-path="url(#${id})" fill="${xml(primitive.color)}" font-family="${family}" font-size="${primitive.fontSize}" font-weight="${primitive.bold ? 700 : 400}" font-style="${primitive.italic ? "italic" : "normal"}">`);
    const anchor = primitive.textAlign === "left" ? "start" : primitive.textAlign === "right" ? "end" : "middle";
    for (const line of primitive.lines) {
      const x = line.x + (anchor === "middle" ? line.width / 2 : anchor === "end" ? line.width : 0);
      parts.push(`<text x="${x}" y="${line.y + line.height / 2}" text-anchor="${anchor}" dominant-baseline="central" xml:space="preserve" style="white-space:pre">${xml(line.text)}</text>`);
    }
    parts.push("</g>");
  }
  parts.push("</svg>");
  return parts.join("\n");
}

export function prepareExport({ nodes, edges, routingNodes, colors, format, background = true, scale = 2,
  paper = "plain", strength = 24, padding = 24 }) {
  if (!["svg", "png", "pdf"].includes(format)) throw new Error("Choose SVG, PNG, or PDF export.");
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("Export scale must be positive.");
  if (typeof background !== "boolean") throw new Error("Export background must be true or false.");
  if (!backgrounds.some(([id]) => id === paper)) throw new Error("Choose paper: " + backgrounds.map(([id]) => id).join(", ") + ".");
  if (!Number.isFinite(strength) || strength < 0 || strength > 100) throw new Error("Paper strength must be between 0 and 100.");
  const scene = createScene(nodes, edges, colors, routingNodes);
  const box = viewport(scene, padding);
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite)) throw new Error("Invalid export bounds.");
  if (paper !== "plain" && background && strength > 0) {
    const commands = [];
    paperLines(paper, { zoom: 1, x: -box.x, y: -box.y }, box, (x, y, a, b) => {
      commands.push(["M", x + box.x, y + box.y], ["L", a + box.x, b + box.y]);
    });
    const stroke = paperColor(paper, colors, strength);
    scene.primitives.unshift({ type: "path", commands, stroke, width: paperWeight(paper), fill: null, dash: null });
  }
  const svg = format === "svg" ? sceneToSvg(scene, box, background) : undefined;
  return { scene, viewport: box, background, scale, svg };
}
