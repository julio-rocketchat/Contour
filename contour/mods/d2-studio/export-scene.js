import { createScene, invalidateRoutes } from "./geometry.js";
import { SEP, selectedTree } from "./hierarchy.js";
import { backgrounds, paperColor, paperLines, paperWeight } from "./paper.js";
import { textOverflows } from "./text.js";

function assertComplete(issues) {
  if (!issues?.length) return;
  const reason = issues[0].replaceAll(SEP, ".");
  throw new Error(`Cannot render an incomplete diagram. ${reason} Resolve unsupported D2 in Source or export the D2 source instead.`);
}

export function requireTextFit(nodes) {
  const clipped = nodes.find(textOverflows);
  if (clipped) throw new Error(`The label on ${clipped.id.replaceAll(SEP, ".")} is clipped. Enlarge the shape or fit its label before exporting.`);
}

// Filter what is drawn, never the geometry used to route or place labels.
// Both callers supply a private graph parsed from the full source revision.
export function selectForExport(graph, selection) {
  assertComplete(graph.renderIssues);
  const routingNodes = graph.nodes;
  let { nodes, edges } = graph;
  if (selection) {
    const { nodeIds, edgeIds } = selection;
    if (!nodeIds.size && !edgeIds.size) throw new Error("Choose at least one node or arrow to render.");
    const included = selectedTree(nodes, nodeIds);
    nodes = nodes.filter(node => included.has(node.id));
    let found = 0;
    edges = edges.filter(edge => {
      if (edgeIds.has(edge.id)) { found++; return true; }
      return included.has(edge.source) && included.has(edge.target);
    });
    if (nodes.length !== included.size || found !== edgeIds.size) {
      throw new Error("The selection changed. Select the objects to export again.");
    }
  }
  if (!nodes.length && !edges.length) throw new Error("No canvas objects to render.");
  invalidateRoutes(routingNodes);
  return { nodes, edges, routingNodes };
}

function xml(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, "�")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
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
    const opacity = primitive.opacity == null ? "" : ` opacity="${primitive.opacity}"`;
    if (primitive.type === "path") {
      const commands = primitive.commands.map(command => command.join(" ")).join(" ");
      const dash = primitive.dash ? ` stroke-dasharray="${primitive.dash.join(" ")}"` : "";
      parts.push(`<path d="${commands}" fill="${xml(primitive.fill ?? "none")}" stroke="${xml(primitive.stroke ?? "none")}" stroke-width="${primitive.width ?? 1}"${dash}${opacity}/>`);
      continue;
    }
    const clip = primitive.box, id = `text-clip-${index}`;
    parts.push(`<defs><clipPath id="${id}"><rect x="${clip.x}" y="${clip.y}" width="${clip.width}" height="${clip.height}"/></clipPath></defs>`);
    const family = primitive.fontFamily === "Helvetica" ? "Helvetica, Arial, Liberation Sans, sans-serif"
      : `${xml(primitive.fontFamily)}, Menlo, Consolas, Liberation Mono, monospace`;
    parts.push(`<g clip-path="url(#${id})" fill="${xml(primitive.color)}"${opacity} font-family="${family}" font-size="${primitive.fontSize}" font-weight="${primitive.bold ? 700 : 400}" font-style="${primitive.italic ? "italic" : "normal"}">`);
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

export function prepareExport({ nodes, edges, routingNodes, renderIssues, colors, format, background = true, scale = 2,
  paper = "plain", strength = 24, padding = 24 }) {
  assertComplete(renderIssues);
  if (!["svg", "png", "pdf"].includes(format)) throw new Error("Choose SVG, PNG, or PDF export.");
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("Export scale must be positive.");
  if (typeof background !== "boolean") throw new Error("Export background must be true or false.");
  if (!backgrounds.some(([id]) => id === paper)) throw new Error("Choose paper: " + backgrounds.map(([id]) => id).join(", ") + ".");
  if (!Number.isFinite(strength) || strength < 0 || strength > 100) throw new Error("Paper strength must be between 0 and 100.");
  requireTextFit(nodes);
  const scene = createScene(nodes, edges, colors, routingNodes);
  if (!scene.primitives.length) throw new Error("No visible canvas objects to render.");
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
