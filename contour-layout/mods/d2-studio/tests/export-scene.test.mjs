import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PALETTES } from '../design.js';
import { prepareExport } from '../export-scene.js';
import { draftPrimitives } from '../geometry.js';
import { parseDocument } from '../model.js';
import { backgrounds } from '../paper.js';

const source = 'client: "A & B" { left: -80; top: 10; width: 150; height: 80; style.stroke-width: 2 }';
const options = { ...parseDocument(source), colors: PALETTES.light, format: 'svg', padding: 8 };

test('stroke bounds, text escaping and transparent paper are shared across exports', () => {
  const transparent = prepareExport({ ...options, background: false });
  assert.deepEqual(transparent.viewport, { x: -89, y: 1, width: 168, height: 98 });
  assert.match(transparent.svg, /viewBox="-89 1 168 98"/);
  assert.match(transparent.svg, />A &amp; B<\/text>/);
  assert.ok(!transparent.svg.includes(PALETTES.light.bg));
  for (const [paper] of backgrounds) {
    assert.equal(prepareExport({ ...options, paper, background: false }).svg, transparent.svg);
    const svg = prepareExport({ ...options, paper });
    const pdf = prepareExport({ ...options, paper, format: 'pdf' });
    const png = prepareExport({ ...options, paper, format: 'png', scale: 3 });
    assert.deepEqual(svg.scene, pdf.scene);
    assert.deepEqual(svg.scene, png.scene);
    assert.deepEqual(svg.viewport, transparent.viewport);
    if (paper !== 'plain') {
      const grid = svg.scene.primitives[0];
      assert.equal(grid.fill, null);
      assert.ok(grid.commands.some(([command]) => command === 'L'));
      assert.ok(grid.commands.every(([command]) => command === 'M' || command === 'L'));
    }
    assert.ok(svg.svg.includes(`fill="${PALETTES.light.bg}"`));
  }
});

test('selected arrows retain their canvas route around unexported obstacles', () => {
  const graph = parseDocument(`a: Start { left: 0; top: 0; width: 100; height: 80 }
b: End { left: 500; top: 0; width: 100; height: 80 }
c: Obstacle { left: 200; top: -10; width: 200; height: 100 }
a -> b: request`);
  const full = prepareExport({ ...options, ...graph });
  const arrow = prepareExport({ ...options, nodes: [], edges: graph.edges, routingNodes: graph.nodes });
  assert.match(arrow.svg, />request<\/text>/);
  assert.doesNotMatch(arrow.svg, /Start|End|Obstacle/);
  assert.deepEqual(arrow.scene.primitives[0], full.scene.primitives[0]);
  assert.ok(arrow.viewport.height > 100, 'the route detours around the obstructing node');
});

test('image exports preserve intrinsic aspect, opacity and frame even on transparent paper', () => {
  const graph = parseDocument('i: "" {shape: image; icon: "./mark.svg"; left: 20; top: 40; width: 160; height: 100; style.opacity: 0.4}');
  const image = { ...options, ...graph, padding: 0, background: false };
  assert.throws(() => prepareExport(image), /mark\.svg.*not loaded/);
  graph.nodes[0].imageState = { asset: { width: 64, height: 64, mime: 'image/svg+xml', filePath: '/private/mark.svg' } };
  const { viewport, svg } = prepareExport(image);
  assert.deepEqual(viewport, { x: 20, y: 40, width: 160, height: 100 });
  assert.match(svg, /<image x="50" y="40" width="100" height="100" opacity="0.4" href="d2-studio-image:\d+"/);
  assert.doesNotMatch(svg, /private|mark\.svg/);
});

test('draft arrows disappear inside their source and end at the cursor outside it', () => {
  const [node] = options.nodes;
  for (const mode of ['straight', 'curved', 'adaptive']) {
    assert.deepEqual(draftPrimitives(node, { x: 0, y: 50 }, options.colors, mode), []);
    const [line] = draftPrimitives(node, { x: 180, y: 140 }, options.colors, mode);
    assert.deepEqual(line.commands.at(-1).slice(-2), [180, 140]);
    assert.equal(line.stroke, options.colors.accent);
  }
});

test('invalid export settings do not silently alter requested output', () => {
  for (const [field, value] of Object.entries({ format: 'gif', background: 'false', paper: 'other',
    scale: 0, padding: -1, strength: 101 })) {
    assert.throws(() => prepareExport({ ...options, [field]: value }), /export|paper/i);
  }
});
