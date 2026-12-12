import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addArrow, parseDocument } from '../model.js';
import { createResize, previewResize, resizeSource } from '../resize.js';

const frame = ({ x, y, width, height }) => [x, y, width, height];
const point = (x, y) => ({ point: { x, y } });

test('absolute previews preserve outside attachments and isolate shared chain metadata', () => {
  const source = `a: { left: 0; top: 0; width: 80; height: 64 }
b: { left: 120; top: 0; width: 100; height: 64 }
c: { left: 300; top: 0; width: 80; height: 64 }
a -> b -> c: data # keep this # @d2-studio {"routing":"curved","bend":-20,"sourcePort":"right","targetPort":"left","labelOffset":{"x":3,"y":-7}}
`;
  const { nodes, edges } = parseDocument(source), original = parseDocument(source);
  const box = { x: 0, y: 0, width: 300, height: 100 };
  const plan = createResize(nodes, edges, new Set(['a', 'b']), new Set(['edge-1']), box);
  previewResize(plan, { x: -55, y: 5, width: 247, height: 83 });
  const next = { x: -100, y: 35, width: 450, height: 200 };
  previewResize(plan, next);
  previewResize(plan, next);
  assert.deepEqual(nodes.map(frame), [[-100, 35, 120, 128], [80, 35, 150, 128], [300, 0, 80, 64]]);
  assert.deepEqual(edges[0], original.edges[0]);
  assert.deepEqual(edges[1], { ...original.edges[1], bend: -40, labelOffset: { x: 4.5, y: -14 } });
  const saved = resizeSource(source, plan);
  assert.match(saved, /# keep this/);
  const restored = parseDocument(saved);
  assert.deepEqual(restored.nodes, nodes);
  assert.deepEqual(restored.edges, edges);
  previewResize(plan, box);
  assert.deepEqual(nodes, original.nodes);
  assert.deepEqual(edges, original.edges);
  assert.equal(resizeSource(source, plan), source);
});

test('disconnected arrows resize their free endpoints, absolute via and signed normal bend', () => {
  let source = addArrow('', point(10, 5), point(120, 5), { via: { x: 50, y: 79 } });
  source = addArrow(source, point(210, 5), point(210, 105), { routing: 'curved', bend: -12 });
  const { nodes, edges } = parseDocument(source);
  const plan = createResize(nodes, edges, new Set(), new Set(['edge-0', 'edge-1']), { x: 10, y: 5, width: 200, height: 100 });
  previewResize(plan, { x: -10, y: 15, width: 400, height: 50 });
  assert.deepEqual(nodes.map(frame), [[-10, 15, 1, 1], [210, 15, 1, 1], [390, 15, 1, 1], [390, 65, 1, 1]]);
  assert.deepEqual(edges[0].via, { x: 70, y: 52 });
  assert.equal(edges[1].bend, -24);
  const saved = parseDocument(resizeSource(source, plan));
  assert.deepEqual(saved.nodes, nodes);
  assert.deepEqual(saved.edges, edges);
});

test('a zero-height selection stays finite and its shortest arrow survives rounding', () => {
  let source = addArrow('', point(0, 5), point(100, 5), { routing: 'straight' });
  source = addArrow(source, point(400, 5), point(410, 5), { routing: 'straight' });
  const { nodes, edges } = parseDocument(source);
  const plan = createResize(nodes, edges, new Set(), new Set(['edge-0', 'edge-1']), { x: 0, y: 5, width: 410, height: 0 });
  previewResize(plan, { x: 0, y: 12, width: 0, height: 0 });
  const saved = parseDocument(resizeSource(source, plan));
  assert.deepEqual(saved.nodes.map(n => [n.x, n.y]), [[0, 12], [10, 12], [40, 12], [41, 12]]);
});

test('group minimum respects imported small shapes and the smallest normal dimension', () => {
  const source = `a: { left: 0; top: 0; width: 12; height: 64 }
b: { left: 20; top: 80; width: 80; height: 80 }
`;
  const { nodes, edges } = parseDocument(source);
  const box = { x: 0, y: 0, width: 100, height: 160 };
  const plan = createResize(nodes, edges, new Set(['a', 'b']), new Set(), box);
  assert.equal(plan.minWidth, 100);
  assert.equal(plan.minHeight, 80);
  previewResize(plan, { ...box, width: 0, height: 0 });
  assert.deepEqual(parseDocument(resizeSource(source, plan)).nodes.map(frame), [[0, 0, 12, 32], [20, 40, 80, 40]]);
});

const shared = `a: { left: 0; top: 0 }
b: { left: 400; top: 0 }
joint: { label: ""; left: 200; top: 40; width: 1; height: 1; style.opacity: 0 } # @d2-studio-anchor
a -> joint -> b # @d2-studio {"via":{"x":180,"y":120}}
`;

test('a shared anchor splits only for the selected arrow, in preview and persisted source', () => {
  const { nodes, edges } = parseDocument(shared);
  const box = { x: 160, y: 40, width: 40, height: 80 };
  const plan = createResize(nodes, edges, new Set(), new Set(['edge-0']), box);
  previewResize(plan, { ...box, width: 80, height: 160 });
  assert.equal(plan.overrides.get('edge-0').target.x, 240);
  assert.equal(nodes.find(n => n.id === 'joint').x, 200);
  assert.deepEqual(edges[1].via, { x: 180, y: 120 });
  const saved = parseDocument(resizeSource(shared, plan));
  assert.deepEqual(saved.edges[1], edges[1]);
  assert.deepEqual(saved.edges[0].via, { x: 200, y: 200 });
  assert.equal(saved.nodes.find(n => n.id === saved.edges[0].target).x, 240);
  assert.equal(saved.nodes.find(n => n.id === 'joint').x, 200);
});

test('all owners selected keeps the same shared hidden anchor and transforms it once', () => {
  const { nodes, edges } = parseDocument(shared);
  const box = { x: 160, y: 40, width: 240, height: 80 };
  const plan = createResize(nodes, edges, new Set(), new Set(['edge-0', 'edge-1']), box);
  previewResize(plan, { ...box, width: 480 });
  const saved = parseDocument(resizeSource(shared, plan));
  assert.equal(saved.edges[0].target, 'joint');
  assert.equal(saved.edges[1].source, 'joint');
  assert.equal(saved.nodes.find(n => n.id === 'joint').x, 240);
  assert.deepEqual(saved.edges.map(e => e.via), [{ x: 200, y: 120 }, { x: 200, y: 120 }]);
});
