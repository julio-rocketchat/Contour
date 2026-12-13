import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addArrow, parseDocument, parseNodeKey } from '../model.js';
import { createMove, previewMove, moveSource } from '../selection.js';
import { arrangeSelection } from '../alignment.js';
import { createResize, previewResize, resizeSource } from '../resize.js';

const position = ({ x, y }) => [x, y];
const frame = ({ x, y, width, height }) => [x, y, width, height];
const point = (x, y) => ({ point: { x, y } });
const connected = `a: { left: 100; top: 100 }
b: { left: 360; top: 180 }
c: { left: 640; top: 300 }
a <- b -> c: request # keep this # @d2-studio {"routing":"curved","bend":-34,"sourcePort":"right","targetPort":"top"}
a <-> c: reply # @d2-studio {"sourcePort":"bottom","targetPort":"left","waypoints":[{"x":10,"y":22}]}
b -> b: retry
`;

test('nudging attached arrows alone leaves native D2 chains, ports and nodes intact', () => {
  const { nodes, edges } = parseDocument(connected);
  const ids = new Set(edges.map(edge => edge.id));
  const plan = createMove(nodes, edges, new Set(), ids);
  previewMove(plan, -1, 0);
  assert.equal(moveSource(connected, plan), connected);
  assert.deepEqual(nodes, parseDocument(connected).nodes);
  assert.equal(arrangeSelection(connected, [], ids, 'row'), connected);
  assert.equal(arrangeSelection(connected, ['b'], ids, 'left'), connected);
});

test('dragging a mixed selection moves only selected shapes, free ends and absolute controls', () => {
  let source = addArrow(connected, { node: 'a' }, point(700, 80), { sourcePort: 'top', via: { x: 440, y: 30 } });
  source = addArrow(source, point(20, 350), { node: 'b' }, { targetPort: 'bottom' });
  source = addArrow(source, point(200, 470), point(400, 490), { routing: 'curved', bend: -19 });
  const { nodes, edges } = parseDocument(source), before = parseDocument(source);
  const plan = createMove(nodes, edges, new Set(['a']), new Set(edges.map(e => e.id)));
  previewMove(plan, 34, 12);
  previewMove(plan, 0, 0);
  assert.equal(moveSource(source, plan), source);
  assert.deepEqual(edges, before.edges);
  assert.deepEqual(nodes, before.nodes);
  previewMove(plan, 50, -10);
  assert.deepEqual(nodes.map(position), [[150, 90], [360, 180], [640, 300], [750, 70], [70, 340], [250, 460], [450, 480]]);
  const saved = moveSource(source, plan);
  assert.match(saved, /a <- b -> c: request # keep this/);
  const restored = parseDocument(saved);
  before.edges[4].via = { x: 490, y: 20 };
  assert.deepEqual(restored.edges, before.edges);
  assert.deepEqual(restored.nodes, nodes);
});

test('shared free ends stay shared across a joint move and split only for a partial move', () => {
  const source = `joint: { left: 300; top: 220; width: 1; height: 1 } # @d2-studio-anchor
a -> joint -> b # @d2-studio {"sourcePort":"right","targetPort":"left"}
`;
  for (const all of [true, false]) {
    const { nodes, edges } = parseDocument(source);
    const plan = createMove(nodes, edges, new Set(), new Set(all ? ['edge-0', 'edge-1'] : ['edge-0']));
    previewMove(plan, 50, 20);
    const saved = parseDocument(moveSource(source, plan));
    const [first, second] = saved.edges;
    assert.deepEqual([first.source, first.sourcePort, second.target, second.targetPort], ['a', 'right', 'b', 'left']);
    assert.equal(first.target === second.source, all);
    assert.deepEqual(position(saved.nodes.find(n => n.id === first.target)), [350, 240]);
    assert.deepEqual(position(saved.nodes.find(n => n.id === second.source)), all ? [350, 240] : [300, 220]);
  }
});

test('arranging free arrows translates both endpoints without picking up attached arrows', () => {
  let source = addArrow(connected, point(500, 300), point(700, 300), { routing: 'straight', via: { x: 605, y: 224 } });
  source = addArrow(source, { node: 'b' }, point(40, 50), { sourcePort: 'left' });
  const before = parseDocument(source);
  const saved = parseDocument(arrangeSelection(source, ['a'], before.edges.map(e => e.id), 'left'));
  assert.deepEqual(saved.nodes.map(position), [[100, 100], [360, 180], [640, 300], [100, 300], [300, 300], [40, 50]]);
  before.edges[4].via = { x: 205, y: 224 };
  assert.deepEqual(saved.edges, before.edges);
});

const grouped = `first: { left: 10; top: 20; width: 100; height: 80 }
app.inner.a: { left: 500; top: 400; width: 100; height: 64 }
app.inner.b: { left: 690; top: 490; width: 110; height: 80 }
app.c: { left: 535; top: 630; width: 110; height: 80 }
last: { left: 1490; top: 1320; width: 120; height: 72 }
app.inner.a -> app.c: internal # @d2-studio {"sourcePort":"bottom","targetPort":"top","via":{"x":567,"y":541}}
app.inner.b -> last: external # @d2-studio {"sourcePort":"right","targetPort":"left"}
`;
const roots = ['first', 'app', 'last'];
const nested = ['app', parseNodeKey('app.inner'), parseNodeKey('app.inner.a')];

test('alignment, distribution and packing translate nested frames as single items', () => {
  const before = parseDocument(grouped);
  for (const operation of ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom', 'row', 'column', 'distribute-h', 'distribute-v']) {
    const result = arrangeSelection(grouped, [...roots, ...nested], ['edge-1'], operation);
    assert.equal(result, arrangeSelection(grouped, roots, [], operation), operation);
    const { nodes, edges } = parseDocument(result);
    const dx = nodes[1].x - before.nodes[1].x, dy = nodes[1].y - before.nodes[1].y;
    assert.ok(dx || dy, operation);
    for (let i = 1; i <= 5; i++) {
      const { x, y, width, height } = before.nodes[i];
      assert.deepEqual(frame(nodes[i]), [x + dx, y + dy, width, height], operation);
    }
    assert.deepEqual(edges[0], { ...before.edges[0], via: { x: 567 + dx, y: 541 + dy } });
    assert.deepEqual(edges[1], before.edges[1]);
  }
  assert.equal(arrangeSelection(grouped, nested, [], 'row'), grouped);
  assert.equal(arrangeSelection(grouped, [...nested, 'first'], [], 'distribute-h'), grouped);
});

test('group resize scales internal controls once and leaves external attachments in place', () => {
  const source = grouped + 'app.inner.a -> app.inner.b # @d2-studio {"waypoints":[{"x":-35,"y":12},{"x":24,"y":56}]}\n';
  const { nodes, edges } = parseDocument(source), before = parseDocument(source);
  const { x, y, width, height } = nodes[1], box = { x, y, width, height };
  const plan = createResize(nodes, edges, new Set(nested), new Set(['edge-1']), box);
  previewResize(plan, { ...box, width: width * 3, height: height * 2 });
  previewResize(plan, box);
  assert.equal(resizeSource(source, plan), source);
  previewResize(plan, { ...box, width: width * 2, height: height * 3 });
  const saved = parseDocument(resizeSource(source, plan));
  assert.deepEqual(saved.nodes[0], before.nodes[0]);
  assert.deepEqual(saved.nodes.at(-1), before.nodes.at(-1));
  for (let i = 1; i <= 5; i++) {
    const n = before.nodes[i];
    assert.deepEqual(frame(saved.nodes[i]), [x + 2 * (n.x - x), y + 3 * (n.y - y), 2 * n.width, 3 * n.height]);
  }
  assert.deepEqual(saved.edges[0], { ...before.edges[0], via: { x: x + 2 * (567 - x), y: y + 3 * (541 - y) } });
  assert.deepEqual(saved.edges[1], before.edges[1]);
  assert.deepEqual(saved.edges[2].waypoints, [{ x: -70, y: 36 }, { x: 48, y: 168 }]);
});
