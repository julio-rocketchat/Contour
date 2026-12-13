import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDocument } from '../model.js';
import { analyze, improve } from '../quality.js';

const node = (id, x, y, w = 80, h = 60) =>
  `${id}: {left: ${x - w / 2}; top: ${y - h / 2}; width: ${w}; height: ${h}}\n`;
const issues = source => analyze(parseDocument(source));
const horizontal = node('a', -240, 0) + node('b', 240, 0);
const vertical = node('c', 0, -160) + node('d', 0, 160);

test('nested frames are not obstacles, but overlapping sibling shapes are reported with public IDs', () => {
  const shapes = node('scope.team.a', 0, 0) + node('scope.team.b', 60, 0) + node('scope.team.c', 140, 0);
  const found = issues(shapes);
  assert.deepEqual(found.map(item => [item.kind, item.severity, item.ids, item.at]), [
    ['node-overlap', 'error', ['scope.team.a', 'scope.team.b'], { x: 30, y: 0 }],
  ]);
  assert.equal(improve(shapes), shapes);
  const fork = node('box.a', 0, 0) + node('box.b', 300, -100) + node('box.c', 300, 100) +
    'box.a -> box.b: Yes\nbox.a -> box.c: No\n';
  assert.deepEqual(issues(fork), []);
  assert.equal(improve(fork), fork);
});

test('a selected edge detours around a crossing without moving nodes or the other arrow', () => {
  const source = horizontal + vertical + 'a -> b\nc -> d\n';
  const [problem] = issues(source);
  assert.equal(problem.kind, 'edge-crossing');
  assert.equal(problem.severity, 'warning');
  assert.deepEqual(problem.at, { x: 0, y: 0 });
  assert.deepEqual(problem.ids, ['(a -> b)[0]', '(c -> d)[0]']);
  const fixed = improve(source, [problem.ids[0]]);
  assert.deepEqual(issues(fixed), []);
  assert.deepEqual(parseDocument(fixed).nodes, parseDocument(source).nodes);
  assert.deepEqual(parseDocument(fixed).edges[1], parseDocument(source).edges[1]);
  assert.equal(improve(fixed), fixed);
});

test('a selected group routes its obstructed chord and retains other arrow metadata and comments', () => {
  const untouched = 'c -> d # @d2-studio {"routing":"straight"}\n';
  const source = node('team.a', -240, 0) + node('b', 240, 0) + node('block', 0, 0) +
    node('c', -240, 300) + node('d', 240, 300) + node('keep', 0, 300) +
    'team.a -> b # ordinary comment # @d2-studio {"routing":"straight","headSize":11}\n' + untouched;
  assert.deepEqual(issues(source).map(i => [i.kind, i.ids[1]]), [['edge-node', 'block'], ['edge-node', 'keep']]);
  const fixed = improve(source, ['team']);
  assert.deepEqual(issues(fixed).map(i => i.ids), [['(c -> d)[0]', 'keep']]);
  assert.equal(parseDocument(fixed).edges[0].headSize, 11);
  assert.match(fixed, /# ordinary comment/);
  assert.ok(fixed.endsWith(untouched));
  assert.equal(improve(fixed, ['team']), fixed);
  assert.deepEqual(issues(improve(fixed)), []);
});

test('label collisions on parallel arrows can be repaired individually', () => {
  const source = horizontal + 'a -> b: request # @d2-studio {"routing":"straight","labelOffset":{"x":4,"y":0}}\n' +
    'a -> b: response # @d2-studio {"routing":"straight"}\n';
  assert.deepEqual(issues(source).map(i => i.kind), ['label-overlap']);
  assert.equal(improve(source, ['(a -> b)[0]']), source);
  const fixed = improve(source, ['(a -> b)[1]']);
  assert.deepEqual(issues(fixed), []);
  assert.deepEqual(parseDocument(fixed).edges[0], parseDocument(source).edges[0]);
  assert.equal(improve(fixed), fixed);
});

test('a wide label in a short gap moves clear of both endpoints, preserving the rest of a chain', () => {
  const source = node('a', 0, 0) + node('b', 104, 0) + node('c', 500, 0) + 'a -> b -> c: submit order # keep\n';
  assert.deepEqual(issues(source).map(i => [i.kind, i.ids[1]]), [['label-node', 'a'], ['label-node', 'b']]);
  const fixed = improve(source);
  assert.deepEqual(issues(fixed), []);
  const { edges } = parseDocument(fixed);
  assert.equal(edges[0].label, 'submit order');
  assert.deepEqual(edges[1], parseDocument(source).edges[1]);
  assert.match(fixed, /# keep/);
  assert.equal(improve(fixed), fixed);
});

test('manual paths remain intact even when they cross or pass through an obstacle', () => {
  const base = horizontal + vertical;
  for (const metadata of [{ via: { x: -40, y: 0 } }, { sourcePort: 'right' },
    { routing: 'curved', bend: -36 }, { waypoints: [{ x: -60, y: 0 }, { x: 60, y: 0 }] }]) {
    const source = base + `a -> b # @d2-studio ${JSON.stringify(metadata)}\nc -> d # @d2-studio {"targetPort":"top"}\n`;
    assert.deepEqual(issues(source).map(i => i.kind), ['edge-crossing']);
    assert.equal(improve(source), source);
  }
  const pinned = horizontal + node('wall', 0, 0) + 'a -> b # @d2-studio {"waypoints":[{"x":0,"y":0}]}\n';
  assert.deepEqual(issues(pinned).map(i => i.kind), ['edge-node']);
  assert.equal(improve(pinned), pinned);
});

test('a diagonal through an empty shape corner is not an obstruction', () => {
  const chord = node('a', -200, 200) + node('b', 200, -200) + 'a -> b # @d2-studio {"routing":"straight"}\n';
  for (const shape of ['circle', 'diamond', 'oval']) {
    const corner = node('corner', 40, 40, 100, 100) + `corner.shape: ${shape}\n`;
    assert.deepEqual(issues(chord + corner), []);
    assert.deepEqual(issues(chord + node('middle', 0, 0) + `middle.shape: ${shape}\n`).map(i => i.kind), ['edge-node']);
  }
});

test('repairing a crossing in a labeled fork keeps the other leg in place', () => {
  const source = horizontal + vertical + node('extra', -540, 0) +
    'a -> b: send\nc -> d: check\na -> extra: retry\n';
  const fixed = improve(source, ['(a -> b)[0]']);
  assert.deepEqual(issues(fixed), []);
  assert.ok(fixed.endsWith('c -> d: check\na -> extra: retry\n'));
  assert.equal(improve(fixed), fixed);
});

test('overlapping bounding corners alone do not count as an overlap', () => {
  for (const shape of ['circle', 'diamond', 'oval']) {
    const shapes = node('a', 0, 0, 60, 60) + `a.shape: ${shape}\nb.shape: ${shape}\n`;
    assert.deepEqual(issues(shapes + node('b', 50, 50, 60, 60)), []);
    assert.deepEqual(issues(shapes + node('b', 20, 20, 60, 60)).map(i => i.kind), ['node-overlap']);
  }
});
