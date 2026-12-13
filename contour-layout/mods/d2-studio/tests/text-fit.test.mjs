import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument, patchNode } from '../model.js';
import { applyOperations } from '../operations.js';
import { applyStyles } from '../styles.js';
import { themeSource } from '../themes.js';
import { pasteSelection } from '../clipboard.js';
import { adjacentShape } from '../manipulation.js';
import { fitEditedLabel, fitNodeChanges, fitResize, fitTextNode, layoutText, measureText, nodeIconBox, nodeTextBox } from '../text.js';
import { shapePrimitives } from '../geometry.js';
import { analyze } from '../quality.js';
import { prepareExport } from '../export-scene.js';
import { PALETTES } from '../design.js';

// Check the line boxes handed to the native painter and export, not just D2 dimensions.
function assertFits(node) {
  const text = shapePrimitives(node, { fg: 'black', node: 'white', stroke: 'black' }).at(-1);
  assert.equal(text.type, 'text');
  assert.equal(text.fontSize, node.fontSize ?? 14, `${node.id} must keep the requested size`);
  const box = text.box;
  for (const line of text.lines) {
    assert.ok(line.y >= box.y - 1e-6 && line.y + line.height <= box.y + box.height + 1e-6, node.id);
    assert.ok(measureText(line.text, text).width <= box.width + 1e-6, `${node.id}: ${line.text}`);
  }
  if (node.icon && node.shape !== 'image') {
    const icon = nodeIconBox(node);
    assert.ok(icon.width >= 24 && icon.y + icon.height < box.y, node.id);
  }
  return text.lines.map(line => line.text);
}

const source = 'card: A { left: 60; top: 90; width: 96; height: 50 } # preserve\nother: B { left: 824; top: 90; width: 75; height: 31 }\ncard -> other: route # @d2-studio {"via":{"x":428,"y":48}}\n';

test('label edits and operation updates produce the same wrapped geometry and leave neighbors alone', () => {
  const label = 'A\n\n' + '東e\u0301\u{1f469}\u200d\u{1f4bb}'.repeat(10);
  const { nodes: [before, other], edges } = parseDocument(source);
  const interactive = patchNode(source, 'card', fitEditedLabel(before, label));
  const updated = applyOperations(source, [{ op: 'update', id: 'card', label }]);
  assert.equal(updated, interactive);
  const { nodes: [card, untouched], edges: routes } = parseDocument(updated);
  assert.deepEqual(untouched, other);
  assert.deepEqual(routes, edges);
  assert.match(updated, /# preserve/);
  assert.deepEqual([card.x, card.y, card.width], [60, 90, 96]);
  const lines = assertFits(card);
  assert.deepEqual(lines.slice(0, 2), ['A', '']);
  assert.equal(lines.slice(2).join(''), label.slice(3));
  assert.ok(lines.every(line => !/^[\u0301\u200d\u{1f4bb}]|\u200d$/u.test(line)));
  assert.deepEqual(fitEditedLabel(card, 'short'), { label: 'short' });
});

test('a word that moves to a fresh line can still require a token break', () => {
  const item = { label: 'i WW\r\n\r\nend', fontSize: 14 };
  const text = layoutText(item, { x: 0, y: 0, width: 24, height: 140 });
  assert.deepEqual(text.lines.map(line => line.text), ['i', 'W', 'W', '', 'end']);
});

test('a supplied height fits wrapped text by growing only the free axis', () => {
  const label = 'Gateway service '.repeat(5).trim();
  const result = applyOperations('', [{ op: 'add', id: 'n', label, height: 60, style: { fontSize: 16 } }]);
  const [node] = parseDocument(result).nodes;
  assert.equal(node.height, 60);
  assert.equal(assertFits(node).join(' '), label);
});

test('explicit Fit still sizes code blocks and never collapses a container around its children', () => {
  const node = { shape: 'rectangle', x: 0, y: 0, width: 85, height: 40, blockLanguage: 'js', label: 'const iiiiiiiiiiiiii = 123;\n'.repeat(4) };
  assertFits({ ...node, ...fitTextNode(node) });
  const group = { container: true, width: 420, height: 500, label: 'Services' };
  assert.deepEqual(fitTextNode(group), { width: group.width, height: group.height });
});

test('add sizes before placement, accounts for icons and honors supplied dimensions', () => {
  const label = 'Business events\n' + 'WWW'.repeat(7);
  const result = applyOperations(source, [
    { op: 'add', id: 'store', near: 'card', label, shape: 'cylinder', icon: './db.svg', style: { wrap: false, fontSize: 24 } },
    { op: 'add', id: 'decision', near: 'store', label, shape: 'diamond', width: 138, icon: './ok.svg' },
    { op: 'add', id: 'manual', label, width: 88, height: 45 },
    { op: 'update', id: 'manual', label: label + '!', width: 92, height: 51, fontSize: 28 },
  ]);
  const { nodes: [card, other, store, decision, manual] } = parseDocument(result);
  assert.deepEqual(assertFits(store), label.split('\n'));
  assert.equal(decision.width, 138);
  assertFits(decision);
  assert.deepEqual([manual.width, manual.height, manual.fontSize], [92, 51, 28]);
  for (const [a, b] of [[store, other], [store, card], [decision, store]]) {
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
  }
});

test('font changes, style paste, icon attachment and themes fit at the final effective style', () => {
  const original = 'a: iiiiiiiiiiiiiiii { width: 90; height: 40 }\nb: World { width: 82; height: 44 }\n';
  const styled = applyStyles(original, ['a', 'b'], [], { kind: 'any', values: { fontFamily: 'mono', fontSize: 36, bold: true, wrap: false } });
  for (const node of parseDocument(styled).nodes) assertFits(node);
  const themed = parseDocument(themeSource(original, 'Modern')).nodes[0];
  assertFits(themed);
  const [a] = parseDocument(original).nodes;
  const icon = { icon: './attached.svg' };
  const attached = parseDocument(applyOperations(original, [{ op: 'update', id: a.id, ...icon }])).nodes[0];
  assert.deepEqual(attached, { ...a, ...fitNodeChanges(a, icon) });
  assertFits(attached);
  const painted = applyStyles('a: LongLabel {width: 25; height: 18}\n', ['a'], [], { kind: 'node', values: { fill: 'pink' } });
  const [tiny] = parseDocument(painted).nodes;
  assert.deepEqual([tiny.width, tiny.height], [25, 18]);
});

test('circle and square growth reflows instead of using the original narrow column height', () => {
  for (const shape of ['circle', 'square']) {
    const result = applyOperations('', [{ op: 'add', id: 'n', shape, label: 'W'.repeat(60), fontSize: 25 }]);
    const [node] = parseDocument(result).nodes;
    assertFits(node);
    assert.equal(node.width, node.height);
    assert.ok(node.width < 500);
    assert.deepEqual(fitNodeChanges(node, { height: 96 }), { width: 96, height: 96 });
  }
});

test('resizing reflows wrapped text and respects fixed opposite grips and Shift aspect', () => {
  const node = { id: 'n', shape: 'rectangle', x: 20, y: 50, width: 320, height: 160, label: 'narrow box with several words' };
  const preview = { x: 268, y: 170, width: 72, height: 40 };
  assert.ok(fitResize(node, preview, 'nw', false));
  assert.equal(preview.width, 72);
  assert.equal(preview.y + preview.height, 210);
  assertFits({ ...node, ...preview });
  const proportional = { x: 20, y: 110, width: 80, height: 40 };
  assert.ok(fitResize(node, proportional, 'e', true));
  assert.equal(proportional.width, proportional.height * 2);
  assert.equal(proportional.y + proportional.height / 2, 130);
  assertFits({ ...node, ...proportional });
});

test('pasting long text and adding a styled neighbor both fit before positioning', () => {
  const text = 'W'.repeat(400);
  const [pasted] = parseDocument(pasteSelection('', text, { x: 900, y: 900 }).source).nodes;
  assert.equal(assertFits(pasted).join(''), text);
  assert.ok(Math.abs(pasted.y + pasted.height / 2 - 900) <= .5);
  const { nodes } = parseDocument(source);
  const connected = adjacentShape(source, nodes, nodes[0], [-1, 0], { fontSize: 64, wrap: false }, {});
  const added = parseDocument(connected.source).nodes.at(-1);
  assertFits(added);
  assert.ok(added.x + added.width < nodes[0].x);
});

test('constrained imports use a readable display size without rewriting D2; image captions remain external', () => {
  const node = { shape: 'rectangle', label: 'WWW', width: 66, height: 26, x: 1, y: 2, wrap: false, fontSize: 28 };
  const box = nodeTextBox(node), painted = layoutText(node, box);
  assert.ok(painted.fontSize >= 8 && painted.height <= box.height && measureText(node.label, painted).width <= box.width);
  assert.equal(node.fontSize, 28);
  const image = { ...node, shape: 'image', icon: './keep.png' };
  const caption = nodeTextBox(image);
  assert.ok(caption.y > image.y + image.height);
  assert.equal(caption.x + caption.width / 2, image.x + image.width / 2);
  assert.equal(layoutText(image, caption).fontSize, image.fontSize);
  for (const special of [image, { ...node, container: true }, { ...node, blockLanguage: 'js' }]) {
    assert.deepEqual(fitEditedLabel(special, 'Long'.repeat(10)), { label: 'Long'.repeat(10) });
  }
});

test('an impossible fixed size raises a specific diagnostic before publishing, and Fit resolves it', () => {
  const source = 'small: "Long unbreakable identification" { width: 35; height: 18 }';
  const graph = parseDocument(source);
  const options = { format:'svg', colors:PALETTES.light };
  assert.deepEqual(analyze(graph).map(i => [i.kind,...i.ids]), [['text-overflow','small']]);
  assert.throws(() => prepareExport({...options,...graph}), /small.*clipped/i);
  const fixed = parseDocument(patchNode(source, 'small', fitTextNode(graph.nodes[0])));
  assert.deepEqual(analyze(fixed), []);
  const scene = prepareExport({...options,...fixed}).scene;
  const label = scene.primitives.find(p => p.type === 'text');
  assert.equal(label.lines.map(line=>line.text).join('').replaceAll(' ', ''), 'Longunbreakableidentification');
});
