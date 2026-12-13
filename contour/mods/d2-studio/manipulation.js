import { addNode, addArrow, nextId } from "./model.js";
import { fitNewNode } from "./text.js";

const directions = [
  ["nw", 0, 0, "nwse"], ["n", 0.5, 0, "ns"], ["ne", 1, 0, "nesw"], ["e", 1, 0.5, "ew"],
  ["se", 1, 1, "nwse"], ["s", 0.5, 1, "ns"], ["sw", 0, 1, "nesw"], ["w", 0, 0.5, "ew"],
];

// Keep controls a fixed screen distance apart even on small/zoomed-out shapes.
export function resizeHandles(box, zoom) {
  const padX = Math.max(4 / zoom, (36 / zoom - box.width) / 2);
  const padY = Math.max(4 / zoom, (36 / zoom - box.height) / 2);
  return directions.map(([corner, u, v, cursor]) => ({ corner, cursor,
    x: box.x + box.width * u + (2 * u - 1) * padX,
    y: box.y + box.height * v + (2 * v - 1) * padY,
  }));
}

export function connectionHandles(handles, zoom) {
  const offset = 19 / zoom;
  return [1, 3, 5, 7].map((index, i) => {
    const { x, y } = handles[index], [, u, v] = directions[index];
    return { side: ["top", "right", "bottom", "left"][i], x: x + (2 * u - 1) * offset, y: y + (2 * v - 1) * offset };
  });
}

export function adjacentShape(source, nodes, from, [dx, dy], style, arrow) {
  const id = nextId(source);
  const shape = from.shape === "image" || from.shape === "text" ? "rectangle" : from.shape;
  const node = fitNewNode({ ...style, id, label: id, shape,
    width: Math.max(40, Math.round(from.width)), height: Math.max(32, Math.round(from.height)) });
  const { width, height } = node;
  const xStep = dx * ((dx > 0 ? Math.round(from.width) : width) + 96);
  const yStep = dy * ((dy > 0 ? Math.round(from.height) : height) + 96);
  let x = Math.round(from.x) + xStep, y = Math.round(from.y) + yStep;
  // Jump past the far side of each obstacle, even for very wide imported nodes.
  for (let i = 0; i <= nodes.length; i++) {
    const n = nodes.find(n => x < n.x + n.width + 16 && x + width + 16 > n.x && y < n.y + n.height + 16 && y + height + 16 > n.y);
    if (!n) break;
    if (dx) x = Math.round(dx > 0 ? n.x + n.width + 96 : n.x - width - 96);
    else y = Math.round(dy > 0 ? n.y + n.height + 96 : n.y - height - 96);
  }
  node.x = x;
  node.y = y;
  const next = addArrow(addNode(source, node), { node: from.id }, { node: id }, arrow);
  return { source: next, id };
}

export function findMatches(nodes, edges, value) {
  const query = value.trim().toLowerCase();
  if (!query) return [];
  const matches = [];
  for (const n of nodes) if (`${n.id} ${n.label}`.toLowerCase().includes(query)) matches.push({ node: n.id });
  for (const e of edges) if (e.label.toLowerCase().includes(query)) matches.push({ edge: e.id });
  return matches;
}
