import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PALETTES } from '../design.js';
import { prepareExport, selectForExport } from '../export-scene.js';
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
  const selected = selectForExport(graph, { nodeIds: new Set(), edgeIds: new Set([graph.edges[0].id]) });
  const arrow = prepareExport({ ...options, ...selected });
  assert.match(arrow.svg, />request<\/text>/);
  assert.doesNotMatch(arrow.svg, /Start|End|Obstacle/);
  assert.deepEqual(arrow.scene.primitives, full.scene.primitives.slice(0, arrow.scene.primitives.length));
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

test('container selection preserves nested icons, explicit crossing arrows and their real endpoints', () => {
  const graph = parseDocument(`group: Cluster
group.inner.a: App { icon: "./app.svg"; left: 0; top: 0 }
group.inner.b: DB { left: 300; top: 0 }
external: Outside { icon: "./other.svg"; left: 700; top: 0 }
group.inner.a -> group.inner.b: internal
group.inner.b -> external: selected
group.inner.b -> external: omitted`);
  const selected = selectForExport(graph, { nodeIds: new Set(['group']), edgeIds: new Set([graph.edges[1].id]) });
  const app = selected.nodes.find(n => n.label === 'App');
  app.imageState = { asset: { width: 48, height: 24, mime: 'image/svg+xml', filePath: '/private/app.svg' } };
  const { svg, scene } = prepareExport({ ...options, ...selected });
  for (const label of ['Cluster', 'inner', 'App', 'DB', 'internal', 'selected']) assert.ok(svg.includes(`>${label}</text>`));
  assert.doesNotMatch(svg, /Outside|omitted|private/);
  assert.deepEqual(scene.primitives.filter(p => p.type === 'image').map(p => p.filePath), ['/private/app.svg']);
  assert.throws(() => prepareExport({ ...options, ...selected, routingNodes: selected.nodes }), /endpoint/i);
});

test('refuse incomplete selections and diagrams instead of dropping objects', () => {
  const graph = parseDocument('ok: Visible\ncluster: { hidden: Secret }');
  assert.throws(() => prepareExport({ ...options, ...graph }), /incomplete.*nested.*D2 source/i);
  assert.throws(() => selectForExport(graph, { nodeIds: new Set(['ok']), edgeIds: new Set() }), /incomplete/i);
  assert.throws(() => selectForExport(options, { nodeIds: new Set(['client', 'unknown']), edgeIds: new Set() }), /selection/i);
  assert.throws(() => selectForExport(options, { nodeIds: new Set(['client']), edgeIds: new Set(['unknown']) }), /selection/i);
});

test('export opacity, dashed paths, label plates and tabs survive SVG serialization', () => {
  const graph = parseDocument(`a: "X\\tY" { left: 0; top: 0; style.opacity: 0.4; style.stroke-dash: 3 }
b: Done { left: 400; top: 0 }
a -> b: test { style.stroke-dash: 3 } # @d2-studio {"labelPlate":true}`);
  const { scene, svg } = prepareExport({ ...options, ...graph });
  assert.match(svg, /<path [^>]*stroke-dasharray="[^"]+"[^>]*opacity="0.4"/);
  assert.match(svg, /<g [^>]*opacity="0.4"[^>]*>\s*<text [^>]*>X    Y<\/text>/);
  assert.ok(scene.primitives.some(p => p.type === 'path' && p.fill === options.colors.panel && p.stroke === options.colors.border));
  assert.ok(scene.primitives.filter(p => p.dash).length >= 2);
});

test('invalid export settings do not silently alter requested output', () => {
  for (const [field, value] of Object.entries({ format: 'gif', background: 'false', paper: 'other',
    scale: 0, padding: -1, strength: 101 })) {
    assert.throws(() => prepareExport({ ...options, [field]: value }), /export|paper/i);
  }
});
