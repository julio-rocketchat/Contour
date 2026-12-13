import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addArrow, addNode, parseDocument } from '../model.js';
import { applyStyles, captureStyle, rememberedStyle } from '../styles.js';

const colors = { fg: '#171717', muted: '#737373', node: '#FFFFFF', stroke: '#404040' };

test('a node snapshot restores palette and text defaults without copying content, icon or dimensions', () => {
  const source = `sample: { label: First; left: 3; top: 5; width: 370; height: 100; style.border-radius: 12 }
card: Second { left: 70; top: 90; width: 185; height: 71; icon: "./keep.svg"; style: { fill: blue; stroke: red; font: mono; font-size: 30; font-color: green; bold: true; italic: true } } # keep me # @d2-studio-text {"textAlign":"right","verticalAlign":"bottom","wrap":false}
`;
  const [sample, card] = parseDocument(source).nodes;
  const style = captureStyle(sample, 'node', colors);
  assert.deepEqual(style, { kind: 'node', values: {
    fill: colors.node, stroke: colors.stroke, borderRadius: 12, fontColor: colors.fg, fontFamily: 'sans',
    strokeWidth: 1, dashed: false, shadow: false,
    fontSize: 14, bold: false, italic: false, textAlign: 'center', verticalAlign: 'middle', wrap: true,
  } });
  const pasted = applyStyles(source, ['card'], [], style);
  const [original, result] = parseDocument(pasted).nodes;
  assert.deepEqual(original, sample);
  assert.deepEqual(captureStyle(result, 'node', colors), style);
  for (const key of ['id', 'label', 'icon', 'shape', 'x', 'y', 'width', 'height']) assert.equal(result[key], card[key]);
  assert.equal(result.fontFamily, undefined);
  assert.match(pasted, /# keep me/);
  assert.equal(applyStyles(pasted, ['card'], [], style), pasted);
});

test('pasting an arrow style on mixed targets keeps each chain segment, endpoint and label position', () => {
  const source = `box: { shape: oval; width: 235; style.fill: orange }
note: { shape: text; width: 108 }
box -> note: sample { style.stroke: purple; style.stroke-width: 3; style.stroke-dash: 4; style.font: mono } # @d2-studio {"routing":"straight","textAlign":"left","wrap":false,"labelOffset":{"x":1,"y":2}}
box <- api -> note: sends # keep this # @d2-studio {"routing":"curved","bend":-12,"sourcePort":"right","targetPort":"top","labelOffset":{"x":45,"y":-3}}
`;
  const { edges } = parseDocument(source);
  const style = captureStyle(edges[0], 'edge', colors);
  assert.deepEqual(style.values, {
    stroke: 'purple', width: 3, dash: true, fontFamily: 'mono', fontSize: 12, fontColor: colors.muted,
    cornerRadius:10, headSize:10, labelPlate:false,
    textAlign: 'left', verticalAlign: 'middle', wrap: false, bold: false, italic: false,
  });
  const pasted = applyStyles(source, new Set(['box', 'note']), new Set(['edge-1', 'edge-2']), style);
  const { nodes: [box, note], edges: updated } = parseDocument(pasted);
  assert.deepEqual([box.width, box.shape, box.fill, box.stroke], [235, 'oval', 'orange', 'purple']);
  assert.deepEqual([note.width, note.shape, note.stroke], [108, 'text', undefined]);
  for (const node of [box, note]) {
    assert.deepEqual([node.fontFamily, node.fontSize, node.fontColor, node.textAlign, node.wrap], ['mono', 12, colors.muted, 'left', false]);
  }
  assert.deepEqual(updated[0], edges[0]);
  for (const i of [1, 2]) {
    assert.deepEqual(captureStyle(updated[i], 'edge', colors), style);
    for (const key of ['source', 'target', 'label', 'routing', 'bend', 'sourcePort', 'targetPort', 'labelOffset']) {
      assert.deepEqual(updated[i][key], edges[i][key]);
    }
  }
  assert.match(pasted, /# keep this/);
});

test('bulk changes distinguish line width from geometry and skip hidden free endpoint anchors', () => {
  const source = addArrow('box: { width: 250; height: 110 }\n', { node: 'box' }, { point: { x: 70, y: 33 } }, { label: 'kept', dash: true });
  const { nodes, edges: [edge] } = parseDocument(source);
  const ids = nodes.map(node => node.id);
  assert.equal(applyStyles(source, ids, [], { kind: 'any', values: { width: 2 } }), source);
  const pasted = applyStyles(source, ids, [edge.id], { kind: 'any', values: {
    width: 2, dash: false, stroke: 'navy', fill: 'pink', italic: true, height: 15, x: -40, shape: 'text',
    label: 'ignored', source: 'other', targetPoint: { x: 0, y: 0 }, routing: 'straight', labelOffset: { x: 4, y: 5 },
  } });
  const result = parseDocument(pasted);
  assert.deepEqual(result.nodes[0], { ...nodes[0], stroke: 'navy', fill: 'pink', italic: true });
  assert.deepEqual(result.nodes[1], nodes[1]);
  assert.deepEqual(result.edges, [{ ...edge, width: 2, dash: false, dashLength: 0, stroke: 'navy', italic: true }]);
});

test('copying the default line removes native width overrides instead of writing a fractional D2 width', () => {
  const source = `a -> b
b -> c: keep { style: { stroke-width: 3; stroke-dash: 4 } } # @d2-studio {"labelOffset":{"x":9,"y":-2}}
`;
  const [sample, target] = parseDocument(source).edges;
  const style = captureStyle(sample, 'edge', colors);
  assert.equal(style.values.width, 1.5);
  const pasted = applyStyles(source, [], [target.id], style);
  assert.doesNotMatch(pasted, /stroke-width/);
  const result = parseDocument(pasted).edges[1];
  assert.deepEqual(captureStyle(result, 'edge', colors), style);
  assert.deepEqual(result.labelOffset, target.labelOffset);
  assert.deepEqual(rememberedStyle(target, 'edge', { width: null }), { width: null });
  assert.deepEqual(rememberedStyle(target, 'edge', { width: style.values.width }), { width: null });
});

test('tool preferences contain only applicable edits and can be spread into native creation options', () => {
  const changes = { fontSize: 21, wrap: false, stroke: 'teal', fill: 'red', width: 0, height: 55, dash: true,
    icon: './other.svg', label: 'ignored', sourcePort: 'left', labelOffset: { x: 1, y: 2 }, via: { x: 4, y: 3 } };
  const text = rememberedStyle({ shape: 'text' }, 'node', changes);
  const line = rememberedStyle({}, 'edge', changes);
  assert.deepEqual(text, { fontSize: 21, wrap: false });
  assert.deepEqual(line, { fontSize: 21, wrap: false, stroke: 'teal', width: 0, dash: true });
  const source = addNode('a\n', { id: 'note', shape: 'text', ...text });
  const { nodes, edges: [edge] } = parseDocument(addArrow(source, { node: 'a' }, { node: 'note' }, line));
  assert.deepEqual([nodes[1].label, nodes[1].fontSize, nodes[1].wrap], ['note', 21, false]);
  assert.deepEqual([edge.width, edge.stroke, edge.dash, edge.labelOffset, edge.sourcePort], [0, 'teal', true, undefined, null]);
});

test('image defaults are transparent, and copying plain text cannot erase another shape’s paint', () => {
  const source = 'photo: { shape: image; icon: "./image.svg" }\nnote: { shape: text; style.bold: true }\na: { style.fill: red; style.stroke: green }\na -> note: link { style.stroke: orange; style.stroke-width: 2 }\n';
  const [image, note] = parseDocument(source).nodes;
  const imageStyle = captureStyle(image, 'node', colors);
  assert.deepEqual([imageStyle.values.fill, imageStyle.values.stroke], ['transparent', 'transparent']);
  const styled = applyStyles(source, ['a'], ['edge-0'], captureStyle(note, 'node', colors));
  const { nodes, edges: [edge] } = parseDocument(styled);
  assert.deepEqual([nodes[2].bold, nodes[2].fill, nodes[2].stroke], [true, 'red', 'green']);
  assert.deepEqual([edge.bold, edge.stroke, edge.width, edge.fontColor], [true, 'orange', 2, colors.fg]);
});
