import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join } from 'node:path';
import { helper, home } from './agent-env.mjs';
import { PALETTES } from './design.js';
import { prepareExport } from './export-scene.js';
import { invalidateRoutes } from './geometry.js';
import { selectedTree } from './hierarchy.js';
import { resolveImagePath } from './image-paths.js';
import { assertEditable, nodeKey, parseDocument } from './model.js';
import { diagramIds } from './operations.js';

function selection(graph, ids) {
  if (ids === undefined) return graph;
  if (!Array.isArray(ids) || !ids.length) throw new Error('Choose at least one node or arrow to render.');
  const { nodeIds, edgeIds } = diagramIds(graph).selection(ids);
  const included = selectedTree(graph.nodes, nodeIds);
  return {
    nodes: graph.nodes.filter(node => included.has(node.id)),
    edges: graph.edges.filter(edge => edgeIds.has(edge.id) || (included.has(edge.source) && included.has(edge.target))),
  };
}

// Both native helpers consume file inputs, not diagram contents in argv.
async function withInput(document, run) {
  const folder = await mkdtemp(join(tmpdir(), 'contour-render-'));
  try {
    const input = join(folder, 'input.json');
    await writeFile(input, JSON.stringify(document), { mode: 0o600 });
    return await run(input);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function loadImages(nodes, path) {
  const references = new Map();
  function imageError(node, reason) {
    return new Error(`Cannot render image ${nodeKey(node.id)} (${node.icon || 'no file reference'}): ${reason}`);
  }
  for (const node of nodes) {
    if (!node.icon && node.shape !== 'image') continue;
    let file;
    try { file = resolveImagePath(node.icon, path); }
    catch (error) { throw imageError(node, error.message); }
    if (!references.has(file)) references.set(file, []);
    references.get(file).push(node);
  }
  if (!references.size) return;

  // Normalize and deduplicate first. A single native process handles the usual
  // diagram; keep larger batches under the helpers' 1 MiB JSON input limit.
  async function load(files) {
    const result = await withInput({ files }, input => helper('image_assets',
      ['batch', input, '', home, 'data/d2-studio-images'], 120000));
    const { assets, errors } = JSON.parse(result);
    if (errors.length) {
      const { file, error } = errors[0];
      throw imageError(references.get(file)[0], error);
    }
    for (const { file, asset } of assets) {
      for (const node of references.get(file)) node.imageState = { asset };
    }
  }
  let files = [], bytes = 0;
  for (const file of references.keys()) {
    const size = Buffer.byteLength(JSON.stringify(file)) + 1;
    if (files.length && (files.length === 4096 || bytes + size > 1024 * 1024 - 12)) {
      await load(files);
      files = [];
      bytes = 0;
    }
    files.push(file);
    bytes += size;
  }
  await load(files);
}

export async function renderDiagram({ source, path, output, format, theme = 'dark', scale = 2,
  paper = 'plain', strength = 24, background = true, padding = 24, ids }) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('An absolute diagram path is required.');
  if (typeof output !== 'string' || !isAbsolute(output)) throw new Error('An absolute export destination is required.');
  if (format === undefined) format = extname(output).slice(1).toLowerCase();
  if (typeof theme !== 'string' || !Object.hasOwn(PALETTES, theme)) {
    throw new Error('Choose a canvas theme: ' + Object.keys(PALETTES).join(', ') + '.');
  }
  assertEditable(source);
  const graph = parseDocument(source);
  const { nodes, edges } = selection(graph, ids);
  if (!nodes.length && !edges.length) throw new Error(['No canvas objects to render.', ...graph.warnings].join(' '));
  await loadImages(nodes, path);
  // This graph is private and will not be mutated during export. One revision
  // avoids a full obstacle snapshot per adaptive edge.
  invalidateRoutes(graph.nodes);
  const document = prepareExport({ nodes, edges, routingNodes: graph.nodes, colors: PALETTES[theme],
    format, scale, paper, strength, background, padding });
  if (document.svg && !document.scene.primitives.some(item => item.type === 'image')) {
    await writeFile(output, document.svg, { flag: 'wx' });
  } else {
    await withInput(document, input => helper('render_export', [input, format, output], 120000));
  }
  const { width, height } = document.viewport;
  return { output, format, width: format === 'png' ? Math.ceil(width * scale) : width,
    height: format === 'png' ? Math.ceil(height * scale) : height, warnings: graph.warnings };
}
