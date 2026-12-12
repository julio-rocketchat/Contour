import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDocument, patchEdge } from '../model.js';

test('moving one label on a D2 chain preserves other arrows, comments and automatic node layout', () => {
  const source = 'client -> api -> queue: sends # keep this\n';
  const moved = patchEdge(source, 'edge-1', { labelOffset: { x: -40.5, y: 80 } });
  const { nodes, edges } = parseDocument(moved);
  assert.deepEqual(edges.map(e => [e.source, e.target, e.label, e.labelOffset]), [
    ['client', 'api', 'sends', undefined], ['api', 'queue', 'sends', { x: -40.5, y: 80 }],
  ]);
  assert.equal(nodes.some(n => n.pinned), false);
  assert.match(moved, /# keep this/);
});

test('editing the label keeps its offset and resetting it preserves the route', () => {
  const source = 'a -> b: first # @d2-studio {"routing":"curved","bend":-72}\n';
  const moved = patchEdge(source, 'edge-0', { labelOffset: { x: 90, y: 12 } });
  const edited = patchEdge(moved, 'edge-0', { label: 'new text' });
  assert.deepEqual(parseDocument(edited).edges[0].labelOffset, { x: 90, y: 12 });
  const reset = parseDocument(patchEdge(edited, 'edge-0', { labelOffset: null })).edges[0];
  assert.equal(reset.labelOffset, undefined);
  assert.equal(reset.label, 'new text');
  assert.equal(reset.bend, -72);
  assert.equal(reset.routing, 'curved');
});

test('invalid label coordinates cannot enter a diagram', () => {
  for (const labelOffset of [{ x: NaN, y: 1 }, { x: 2 }, { x: 0, y: '3' }]) {
    assert.throws(() => patchEdge('a -> b: text', 'edge-0', { labelOffset }), /finite numeric/);
  }
});
