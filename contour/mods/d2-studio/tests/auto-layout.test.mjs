import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoLayoutSource, parseDocument } from '../model.js';
import { relocateDocumentImages } from '../document-images.js';

test('export removes only layout locks and editor hints, preserving content and normal comments', () => {
  const source = `vars: { d2-config: { layout-engine: tala } }
a: "left: 200; top: 90" { left: 20; top: 40; width: 140; style.fill: navy } # keep # @d2-studio-text {"wrap":false}
a.left: 22
b.top: 50
b.left: 66
a -> b: "left: 1" # request # @d2-studio {"routing":"curved","labelOffset":{"x":55,"y":65}}
`;
  const output = autoLayoutSource(source);
  const { nodes, edges } = parseDocument(output);
  assert.deepEqual(nodes.map(n => [n.id, n.label, n.pinned]), [['a','left: 200; top: 90',false],['b','b',false]]);
  assert.deepEqual([nodes[0].width, nodes[0].fill], [140, 'navy']);
  assert.deepEqual(edges.map(e => [e.source, e.target, e.label]), [['a','b','left: 1']]);
  assert.match(output, /layout-engine: dagre/);
  assert.match(output, /# keep/);
  assert.match(output, /# request/);
  assert.doesNotMatch(output, /@d2-studio|a\.left|b\.top|b\.left|top: 40/);
  assert.equal(autoLayoutSource(output), output);
});

test('flat attributes and image references remain editable when sharing with a different folder', async () => {
  const original = '"service.port": { shape: image; left: 9; top: 4; icon: "./assets/icon.svg" }\n';
  const [copy] = await relocateDocumentImages([autoLayoutSource(original)], '/from/source.d2', '/to/copy.d2', {
    async importFile(path, dest) {
      assert.deepEqual([path, dest], ['/from/assets/icon.svg','/to/copy.d2']);
      return { icon: './copy.assets/icon.svg' };
    },
  });
  const [image] = parseDocument(copy).nodes;
  assert.deepEqual([image.id, image.icon, image.pinned], ['service.port', './copy.assets/icon.svg', false]);
});
