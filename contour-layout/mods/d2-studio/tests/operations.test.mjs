import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseDocument } from '../model.js';
import { applyOperations, diagramIds, inspectDiagram } from '../operations.js';

const edit = (source, ...ops) => applyOperations(source, ops);
const validate = source => execFileSync('d2', ['validate', '-'], { input: source, stdio: 'pipe' });
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('inspection disambiguates quoted dots and canvas edge IDs, and scopes graph context', () => {
  const source = `"app.api": Not nested
app.api: API { icon: "./api.svg"; style.fill: white }
edge-0 <- app.api: call
app.api -> edge-0: retry
edge-0 -- db
other: { icon: "./other.svg" }
`;
  const all = inspectDiagram(source), api = inspectDiagram(source, ['app.api']);
  assert.deepEqual(api.counts, { nodes: 6, edges: 3 });
  assert.deepEqual(api.nodes.map(n => n.id), ['app.api']);
  assert.equal(api.nodes[0].parent, 'app');
  assert.equal(api.nodes[0].style.fill, 'white');
  assert.deepEqual(api.icons, ['./api.svg']);
  assert.deepEqual(all.icons, ['./api.svg', './other.svg']);
  assert.equal(all.nodes[0].id, '"app.api"');
  assert.deepEqual(api.neighbors.map(n => n.id), ['edge-0']);
  assert.deepEqual(api.edges.map(e => e.id), ['(app.api -> edge-0)[0]', '(app.api -> edge-0)[1]']);
  assert.ok(api.edges.every(e => e.from === 'app.api' && e.to === 'edge-0' && e.route.length >= 2 && e.labelBox.width > 0));
  assert.deepEqual(inspectDiagram(source, [api.edges[1].id]).neighbors.map(n => n.id), ['app.api', 'edge-0']);
  assert.match(api.warnings.join(' '), /grid/);
  assert.doesNotMatch(JSON.stringify(api), /\\u001f/);
  const names = diagramIds(parseDocument(source));
  const { nodeIds, edgeIds } = names.selection(['app.api', 'edge-0', api.edges[0].id]);
  assert.deepEqual([...nodeIds].map(names.node), ['app.api', 'edge-0']);
  assert.deepEqual([...edgeIds].map(names.edge), [api.edges[0].id]);
  assert.throws(() => inspectDiagram(source, ['app.ap1']), /Unknown diagram ID/);
});

test('adding next to a busy anchor preserves all original geometry and avoids nodes and labels', () => {
  const source = `api: { left: 80; top: 80 }
right: { left: 620; top: 80 }
api -> right: Existing route label
below: { left: 80; top: 240 }
`;
  const original = inspectDiagram(source);
  const result = edit(source,
    { op: 'add', id: 'db', near: 'api', shape: 'cylinder', width: 180, height: 100 },
    { op: 'add', id: 'cache', near: 'api', shape: 'square', width: 120 },
    { op: 'add', id: 'service', near: 'api' },
    { op: 'add', id: 'worker', near: 'api' });
  const { nodes, edges } = inspectDiagram(result);
  assert.deepEqual(nodes.slice(0, original.nodes.length), original.nodes);
  for (const added of nodes.slice(original.nodes.length)) {
    assert.equal(added.pinned, true);
    assert.ok(!nodes.some(other => other !== added && overlaps(added, other)));
    assert.ok(!overlaps(added, edges[0].labelBox));
  }
  assert.equal(nodes.find(n => n.id === 'cache').height, 120);
  validate(result);
});

test('adding a neighbor does not cover an existing unlabelled route', () => {
  const source = `a: { left: 80; top: 80; width: 160; height: 80 }
b: { left: 680; top: 80; width: 160; height: 80 }
a -> b
`;
  const { nodes, edges } = inspectDiagram(edit(source, {op:'add', id:'c', near:'a'}));
  const c = nodes.find(n => n.id === 'c');
  assert.ok(c.y >= 120 || c.y + c.height <= 120 || c.x >= 680 || c.x + c.width <= 240);
  assert.deepEqual(edges[0].route, inspectDiagram(source).edges[0].route);
});

test('new IDs, literal labels, style and routing round trip through D2 without extra declarations', () => {
  const label = 'A: "quoted" # note\n} ; fake -> node; @other.d2';
  const source = edit('',
    { op: 'add', id: 'api', x: 40, y: 30, foreground: 'white', style: { fill: '#234', strokeWidth: 3, fontSize: 17 } },
    { op: 'add', id: '"db.prod"', near: 'api', label, shape: 'cylinder', icon: './db.svg' },
    { op: 'connect', from: 'api', to: '"db.prod"', label, style: { stroke: 'navy', dashed: true, 'stroke-width': 3 } },
    { op: 'update', id: '(api -> "db.prod")[0]', routing: 'curved', bend: -38, labelOffset: { x: 3, y: -8 } });
  validate(source);
  const { nodes: [api, db], edges: [edge], counts } = inspectDiagram(source);
  assert.deepEqual(counts, { nodes: 2, edges: 1 });
  assert.deepEqual([db.label, db.icon, edge.label], [label, './db.svg', label]);
  assert.deepEqual([api.style.fontColor, api.style.fontSize, api.style.strokeWidth], ['white', 17, 3]);
  assert.deepEqual([edge.routing, edge.bend, edge.style.dash, edge.style.width], ['curved', -38, true, 3]);
  assert.deepEqual(edge.labelOffset, { x: 3, y: -8 });
  const changed = edit(source, { op: 'update', id: db.id, icon: null },
    { op: 'update', id: edge.id, labelOffset: null, style: { width: 1.5 } });
  assert.equal(inspectDiagram(changed).edges[0].labelOffset, null);
  assert.doesNotMatch(changed, /db\.svg|stroke-width: 1\.5/);
});

test('parallel arrows keep their identity throughout deletions, chain splits and rewiring', () => {
  const source = 'x -> y\na -> b -> c: one # preserve note\na -> b: two\na -> b: three\n';
  const result = edit(source,
    { op: 'delete', id: 'x' }, { op: 'delete', id: '(a -> b)[0]' },
    { op: 'update', id: '(a -> b)[1]', to: 'c', label: 'changed' },
    { op: 'update', id: '(a -> b)[2]', style: { stroke: 'red' } });
  assert.match(result, /# preserve note/);
  assert.deepEqual(inspectDiagram(result).edges.map(e => [e.id, e.label, e.style.stroke]), [
    ['(b -> c)[0]', 'one', undefined], ['(a -> c)[0]', 'changed', undefined], ['(a -> b)[0]', 'three', 'red'],
  ]);
  assert.throws(() => edit(source, { op: 'delete', id: '(a -> b)[0]' },
    { op: 'update', id: '(a -> b)[0]', label: 'wrong arrow' }), /Operation 2: Unknown/);
});

test('container moves translate descendants and internal bends, deletion removes only the subtree', () => {
  let source = 'app: { left: 20; top: 30; width: 600; height: 240 }\napp.api: { left: 60; top: 90 }\nother: { left: 900; top: 200 }\n';
  source = edit(source, { op: 'add', id: 'app.db', near: 'app.api' },
    { op: 'connect', from: 'app.api', to: 'app.db', via: { x: 256, y: 108 } },
    { op: 'connect', from: 'app.db', to: 'other' }, { op: 'move', id: 'app', x: 120, y: 80 });
  const { nodes, edges } = inspectDiagram(source);
  assert.deepEqual(nodes.map(n => [n.label, n.x, n.y]), [['app', 120, 80], ['api', 160, 140], ['other', 900, 200], ['db', 420, 140]]);
  assert.deepEqual(edges[0].via, { x: 356, y: 158 });
  const rest = inspectDiagram(edit(source, { op: 'delete', id: 'app' }));
  assert.deepEqual(rest.nodes, [nodes[2]]);
  assert.deepEqual(rest.edges, []);
});

test('opaque source and comments survive unrelated edits, unsafe destructive edits are refused', () => {
  const source = '# Header\r\nclasses: { item: { style.fill: red } }\r\nbox: { child: Nested }\r\na: A # named\r\n';
  const changed = edit(source, { op: 'update', id: 'a', label: 'New' });
  assert.equal(changed, source.replace('a: A', 'a: "New"'));
  assert.throws(() => edit(source, { op: 'delete', id: 'a' }), /safely delete/);
  assert.throws(() => edit(source, { op: 'add', id: 'box.new' }), /Unknown/);
  assert.throws(() => edit('a: {', { op: 'add', id: 'b' }), /Unterminated/);
  const indexed = `a -> b
(a -> b)[0].style.stroke: red
`;
  assert.throws(() => edit(indexed, { op: 'delete', id: '(a -> b)[0]' }), /edge selectors/);
});

test('bounded placement wraps to free rows and keeps squares valid after resizing', () => {
  const source = edit('app: { left: 0; top: 0; width: 200; height: 325 }',
    { op: 'add', id: 'app.first', shape: 'square', width: 100 },
    { op: 'update', id: 'app.first', height: 130 },
    { op: 'add', id: 'app.second', label: '@not-an-import.d2' });
  const { nodes: [frame, first, second] } = inspectDiagram(source);
  assert.equal(first.width, 130);
  assert.ok(second.y >= first.y + first.height);
  assert.ok(second.y + second.height <= frame.y + frame.height);
  assert.throws(() => edit(source, { op: 'add', id: 'app.third' }), /No free space/);
  validate(source);
});

test('invalid operations cannot become implicit nodes, imports, declarations or ignored options', () => {
  const source = 'a -> b: original\n';
  const bad = [
    { op: 'update', id: 'missing', fill: 'navy' }, { op: 'move', id: 'a', x: 10 },
    { op: 'add', id: 'db', x: -40, y: 30 }, { op: 'move', id: 'b', x: 0, y: -1 },
    { op: 'connect', from: 'a', to: 'typo' }, { op: 'connect', from: 'a', to: 'b', labelOffset: { x: 1, Y: 2 } },
    { op: 'add', id: 'typo.db' }, { op: 'add', id: 'db', near: 'typo' }, { op: 'add', id: 'a' },
    { op: 'add', id: 'classes' }, { op: 'add', id: 'a--new' }, { op: 'add', id: 'a\n...@other.d2' },
    { op: 'add', id: 'db; evil' }, { op: 'add', id: 'a.style.fill' }, { op: 'add', id: 'db', label: '${foo}' },
    { op: 'update', id: 'a', shape: 'imag' }, { op: 'update', id: 'a', fill: 'notacolor' },
    { op: 'update', id: 'a', style: { x: 3 } }, { op: 'update', id: 'a', stroke: 'red', style: { stroke: 'blue' } },
    { op: 'update', id: 'a', typo: true }, { op: 'delete', id: 'a', unknown: true },
    { op: 'update', id: '(a -> b)[0]', to: 'typo' }, { op: 'update', id: '(a -> b)[0]', fill: 'red' },
    { op: 'update', id: '(a -> b)[0]', style: { width: 1.25 } }, { op: 'update', id: 'a', x: Infinity },
    JSON.parse('{"op":"add","id":"db","__proto__":{"label":"oops"}}'),
  ];
  for (const op of bad) assert.throws(() => edit(source, { op: 'update', id: 'a', label: 'first' }, op), /Operation 2:/, JSON.stringify(op));
  assert.equal(inspectDiagram(source).nodes[0].label, 'a');
});

test('one batch preserves nested declarations, edge handles and errors across geometry edits', () => {
  const original = '# notes\r\nroot: {left: 0; top: 0; width: 900; height: 360}\r\n';
  const ops = [
    {op:'add',id:'root.api',x:50,y:80},
    {op:'add',id:'root.db',x:540,y:80},
    {op:'connect',from:'root.api',to:'root.db',label:'primary'},
    {op:'connect',from:'root.api',to:'root.db',label:'replica'},
    {op:'delete',id:'(root.api -> root.db)[0]'},
    {op:'add',id:'other',x:0,y:500},
    {op:'connect',from:'root.api',to:'root.db',label:'new'},
    {op:'update',id:'(root.api -> root.db)[1]',label:'kept'},
    {op:'connect',from:'root.db',to:'other',label:'export'},
  ];
  const result = applyOperations(original, ops);
  assert.ok(result.startsWith(original));
  assert.doesNotMatch(result, /(?<!\r)\n/);
  assert.deepEqual(inspectDiagram(result).edges.map(e=>e.label), ['kept','new','export']);
  assert.throws(()=>edit(original,...ops,ops[0]),/Operation 10: Node .*already exists/);
  assert.throws(()=>edit(original,ops[0],ops[2],ops[1]),/Operation 2: Unknown diagram ID/);
  assert.throws(()=>edit(original,ops[0],{op:'add',id:'missing.child',x:1,y:2}),/Operation 2: Unknown diagram ID/);
  assert.equal(inspectDiagram(original).counts.nodes,1);
});
