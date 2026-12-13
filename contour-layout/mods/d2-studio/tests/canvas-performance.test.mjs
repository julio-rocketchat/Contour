import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument, positionEditor } from '../model.js';
import { createMove, previewMove, moveSource } from '../selection.js';
import { layoutText, nodeTextBox } from '../text.js';
import { edgeRoute, invalidateRoutes, hitNode } from '../geometry.js';
import { viewport } from '../viewport.js';

function move(graph, ids, dx, dy) {
  const plan = createMove(graph.nodes, graph.edges, new Set(ids), new Set());
  previewMove(plan, dx, dy);
  return plan;
}

test('successive coordinate edits match the source writer across digit boundaries and reversed selections', () => {
  let source = '# left: 123 🚚\r\na: A { top: 9; left: 6 } # keep\r\nb: B\r\nb.left: 17\r\nc: {left: 300; top: 311}\r\nb.top: 8\r\na -> b: sync\r\n';
  const editor = positionEditor(source);
  for (const [ids,dx,dy] of [[['a'],105.8,1.3],[['c','a'],-104.6,900],[['b'],20,990],[['c'],9,-991]]) {
    const plan = move(parseDocument(source), ids, dx, dy);
    source = moveSource(source, plan);
    assert.equal(editor.move(plan), source);
  }
  assert.match(source, /# keep\r\n/);
  assert.deepEqual(parseDocument(source).nodes.map(n=>[n.x,n.y]), [[7,910],[37,998],[204,220]]);
});

test('origin crossings, implicit containers and via edits stay on the structural edit path', () => {
  const source = 'a: {left: 1; top: 10}\nb: {left: 120; top: 20}\na -> b # @d2-studio {"via":{"x":55,"y":60}}\n';
  const editor = positionEditor(source);
  assert.equal(editor.move(move(parseDocument(source), ['a'], -2, 0)), null);
  assert.equal(editor.move(move(parseDocument(source), ['a','b'], 5, 0)), null);
  assert.equal(positionEditor('group.a: {left: 3; top: 4}\n'), null);
  const plan = move(parseDocument(source), ['b'], 10, 0);
  assert.equal(editor.move(plan), moveSource(source, plan));
});

test('wrapping and image captions follow edits and translation without stale lines', () => {
  const item = { label:'These 👩‍💻 labels wrap across lines', fontSize:22, shape:'image', x:0,y:0,width:70,height:40 };
  for (const edit of [{}, {x:700,y:50}, {bold:true,wrap:false}, {label:'注釈\ncaption',width:200}, {fontSize:12,verticalAlign:'bottom'}]) {
    Object.assign(item, edit);
    const fresh = {...item};
    const box = nodeTextBox(item);
    assert.deepEqual(box, nodeTextBox(fresh));
    assert.deepEqual(layoutText(item,box), layoutText(fresh,box));
  }
});

const far = Array.from({length:130}, (_,i)=>`remote${i}: {left:${3000+i*160}; top:40}\n`).join('');
const pair = 'a: {left:0; top:0; width:80; height:60}\nb: {left:440; top:0; width:80; height:60}\n';

test('moving obstacles into and out of a route updates elbows and hits, even across skipped frames', () => {
  const {nodes,edges:[edge]} = parseDocument(pair + far + 'a -> b\n');
  const route = () => edgeRoute(edge, nodes[0], nodes[1], nodes);
  invalidateRoutes(nodes);
  const original = route();
  const wall = nodes[2];
  wall.x = 190; wall.y = 5;
  invalidateRoutes(nodes,[{node:wall}]);
  assert.notDeepEqual(route(), original);
  assert.equal(hitNode(nodes,{x:220,y:30}),wall);
  wall.y = 800;
  invalidateRoutes(nodes,[{node:wall}]);
  nodes[3].y += 50;
  invalidateRoutes(nodes,[{node:nodes[3]}]);
  assert.deepEqual(route(), original);
  assert.equal(hitNode(nodes,{x:220,y:30}),null);
  edge.waypoints = [{x:2,y:100}];
  const manual = route();
  edge.waypoints[0].y = -60;
  assert.notDeepEqual(route(),manual);
  delete edge.waypoints;
  assert.deepEqual(route(),original);
});

test('a viewport between offscreen endpoints retains crossing lines, offset labels, and live previews', () => {
  const source = pair + far + 'a -> b: sync # @d2-studio {"routing":"straight","labelOffset":{"x":0,"y":500}}\n';
  const { nodes, edges } = parseDocument(source);
  const view = {nodes,edges,allNodes:nodes,nodeById:new Map(nodes.map(n=>[n.id,n])),graphSource:source,
    size:{width:160,height:80},camera:{x:-180,y:0,zoom:1}};
  const across = viewport(view);
  assert.deepEqual(across.nodes, []);
  assert.deepEqual(across.edges, edges);
  view.camera.y = -460;
  assert.deepEqual(viewport(view).edges,edges);
  view.camera.y = -800;
  assert.deepEqual(viewport(view).edges,[]);
  view.drag = {kind:'move'};
  const plan = move({nodes,edges},['a'],210,820);
  assert.deepEqual(viewport(view).nodes,[nodes[0]]);
  view.drag = null;
  view.graphSource = moveSource(source,plan);
  assert.deepEqual(viewport(view).nodes,[nodes[0]]);
});
