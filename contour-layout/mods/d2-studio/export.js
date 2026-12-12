import { exec, writeTextFile } from "herdr";
import { createScene } from "./geometry.js";

function xml(value) {
  return Array.from(String(value), character => {
    const code = character.codePointAt(0);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) ||
        (code >= 0xD800 && code <= 0xDFFF) || code === 0xFFFE || code === 0xFFFF) return "�";
    return character;
  }).join("").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function viewport(scene, padding = 24) {
  if (!Number.isFinite(padding) || padding < 0) throw new Error("Export padding must be nonnegative.");
  return { x: scene.bounds.x - padding, y: scene.bounds.y - padding,
    width: Math.max(1, scene.bounds.width + padding * 2),
    height: Math.max(1, scene.bounds.height + padding * 2) };
}

export function sceneToSvg(scene, { background = true, padding = 24 } = {}) {
  const box = viewport(scene, padding), parts = [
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
    parts.push(`<g clip-path="url(#${id})" fill="${xml(primitive.color)}" font-family="${xml(primitive.fontFamily)}" font-size="${primitive.fontSize}" font-weight="${primitive.bold ? 700 : 400}" font-style="${primitive.italic ? "italic" : "normal"}">`);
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

async function run(command, args, timeout = 30000) {
  const result = await exec(command, args, { timeout });
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || `Export command failed (${result.code}).`);
  return result.stdout.trim();
}

// The destination is always new: image-free SVG uses the host's null snapshot
// guard; the native helper publishes all other exports with an exclusive link.
import { paperLines,paperWeight } from "./paper.js";
export async function exportDiagram({ nodes, edges, colors, format, path, home, background = true, scale = 2, paper="plain", strength=24 }, _cx) {
  if (!["svg", "png", "pdf"].includes(format)) throw new Error("Choose SVG, PNG, or PDF export.");
  if (typeof path !== "string" || !path) throw new Error("Choose an export destination.");
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("Export scale must be positive.");
  const scene = createScene(nodes, edges, colors);
  if (paper!=="plain" && background) {
    const box=viewport(scene),commands=[];
    paperLines(paper,{zoom:1,x:-box.x,y:-box.y},box,(x,y,a,b)=>commands.push(["M",x+box.x,y+box.y],["L",a+box.x,b+box.y]));
    const stroke="#"+[1,3,5].map(i=>Math.round(parseInt(colors.bg.slice(i,i+2),16)*(1-strength/100)+parseInt(colors.muted.slice(i,i+2),16)*strength/100).toString(16).padStart(2,"0")).join("");
    scene.primitives.unshift({type:"path",commands,stroke,width:paperWeight(paper),fill:null,dash:null});
  }
  const svg = format === "svg" ? sceneToSvg(scene, { background }) : undefined;
  if (format === "svg" && !scene.primitives.some(primitive => primitive.type === "image")) {
    await writeTextFile(path, svg, null);
    return path;
  }
  if (typeof home !== "string" || !home) throw new Error("The app home is required for native export.");
  const directory = await run("/usr/bin/mktemp", ["-d", "/tmp/d2-studio-export.XXXXXXXX"]);
  try {
    const input = `${directory}/scene.json`;
    await writeTextFile(input, JSON.stringify({ scene, viewport: viewport(scene), background, scale, svg }), null);
    await run("/usr/bin/swift", [`${home}/mods/d2-studio/render-export.swift`, input, format, path], 120000);
    return path;
  } finally {
    await run("/bin/rm", ["-rf", "--", directory]);
  }
}
