import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapMove, snapResize } from '../snapping.js';
import { resizeHandles, connectionHandles, adjacentShape, findMatches } from '../manipulation.js';
import { parseDocument } from '../model.js';

const box = { x: 103, y: 87, width: 120, height: 60 };

test('all eight handles keep the opposite side fixed and ignore perpendicular side drag noise', () => {
  const expected = {
    nw: [119, 77, 104, 70], n: [103, 77, 120, 70], ne: [103, 77, 136, 70], e: [103, 87, 136, 60],
    se: [103, 87, 136, 50], s: [103, 87, 120, 50], sw: [119, 87, 104, 50], w: [119, 87, 104, 60],
  };
  for (const [corner, coords] of Object.entries(expected)) {
    const { x, y, width, height } = snapResize(box, corner, 16, -10);
    assert.deepEqual([x, y, width, height], coords, corner);
  }
  const east = snapResize(box, 'e', 14, 200, [], { grid: true });
  assert.deepEqual([east.width, east.y, east.height], [137, 87, 60]);
  const west = snapResize(box, 'w', 400, 0, [], { minWidth: 80 });
  assert.equal(west.x, 143);
  assert.equal(west.width, 80);
  const image = snapResize(box, 'n', 500, -30, [], { aspect: true });
  assert.deepEqual([image.width, image.height, image.x, image.y], [180, 90, 73, 57]);
});

test('connection ports and resize grips remain distinct when zoomed out', () => {
  for (const z of [0.1, 1, 3]) {
    const handles = resizeHandles(box, z);
    const all = [...handles, ...connectionHandles(handles, z)];
    for (let i = 0; i < all.length; i++) for (const b of all.slice(i + 1)) {
      assert.ok(Math.hypot(all[i].x - b.x, all[i].y - b.y) * z >= 17.99);
    }
  }
});

test('Shift lock survives grid, alignment guides, and temporary bypass', () => {
  const targets = [{ ...box, x: 153, y: 90 }];
  const moved = snapMove(box, 48, 3, targets, { constrain: true, grid: true });
  assert.deepEqual([moved.dx, moved.dy], [50, 0]);
  assert.deepEqual(snapMove(box, -12, 42, targets, { constrain: true, grid: true, bypass: true }), { dx: 0, dy: 42, guides: [] });
});

test('equal gaps work in the middle and on either end, on both axes and with varying sizes', () => {
  const rect = (x, width = 60) => ({ x, y: 20, width, height: 50 });
  for (const [targets, at, expected] of [
    [[rect(0, 100), rect(220)], 134, 130], [[rect(0), rect(90, 100)], 217, 220], [[rect(90), rect(180)], 4, 0],
  ]) {
    const moved = snapMove(rect(0), at, 0, targets);
    assert.equal(moved.dx, expected);
    assert.deepEqual(moved.guides.filter(g => g.gap != null).map(g => g.gap), [30, 30]);
    const flip = ({ x, y, width, height }) => ({ x: y, y: x, width: height, height: width });
    assert.equal(snapMove(flip(rect(0)), 0, at, targets.map(flip)).dy, expected);
    assert.equal(snapMove(rect(0), at, 0, targets, { guides: false }).dx, at);
    assert.equal(snapMove(rect(0), at, 200, targets).dx, at);
  }
});

test('connected creation skips occupied positions while leaving the original shape and comments intact', () => {
  const src = 'a: First { left: 80; top: 100; width: 100; height: 40 } # original\nb: Second { left: 276; top: 100; width: 100; height: 40 }\n';
  const { nodes } = parseDocument(src);
  const { source, id } = adjacentShape(src, nodes, nodes[0], [1, 0], { fill: 'navy' }, { dash: true });
  assert.ok(source.startsWith(src));
  const { nodes: result, edges: [edge] } = parseDocument(source);
  assert.deepEqual([result[2].x, result[2].y, result[2].fill, edge.source, edge.target, edge.dash], [472, 100, 'navy', 'a', id, true]);
});

test('case-insensitive search matches IDs and labels once and includes arrow labels', () => {
  const { nodes, edges } = parseDocument('api: API\nworker: Shipping\napi -> worker: API request\n');
  assert.deepEqual(findMatches(nodes, edges, '  api '), [{ node: 'api' }, { edge: 'edge-0' }]);
  assert.deepEqual(findMatches(nodes, edges, 'work'), [{ node: 'worker' }]);
  assert.deepEqual(findMatches(nodes, edges, ' '), []);
});
