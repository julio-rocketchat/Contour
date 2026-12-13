import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionEndpoint, connect, connectionOptions, endpointChanges, endpointNode } from '../connections.js';
import { bendEdge, edgeHandles, edgeLabelBox, edgeRoute, invalidateRoutes, ports } from '../geometry.js';
import { beginSelection, selectionFrame } from '../gestures.js';
import { parseDocument, patchEdge, patchNode, autoLayoutSource } from '../model.js';

const source = 'api: API { left: 80; top: 100; width: 120; height: 80 }\nstore: DB { left: 440; top: 100; width: 120; height: 80 }\n';
const { nodes } = parseDocument(source);
const byId = new Map(nodes.map(node => [node.id, node]));
const at = (x, y, zoom = 1, options = {}) => connectionEndpoint(nodes, { x, y }, zoom, options);

test('all four visible handles bind to their own side after moving a service and reopening the D2', () => {
  const view = { camera:{zoom:1}, tool:'select', selectionSize:1, selection:new Set(['api']), edgeSelection:new Set(), nodeById:byId };
  const frame = selectionFrame(view);
  for (const [i, handle] of frame.ports.entries()) {
    beginSelection(view, {point:handle}, {modifiers:{}});
    const side = ['top','right','bottom','left'][i];
    const saved = connect(source, view.connectFrom, at(437, 140), {});
    const graph = parseDocument(patchNode(saved, 'store', {x: 400, y: 460}));
    const [edge] = graph.edges;
    assert.deepEqual([edge.source,edge.sourcePort,edge.target,edge.targetPort], ['api',side,'store','left']);
    const handles = edgeHandles(edge, ...graph.nodes, graph.nodes);
    const {x,y} = ports(nodes[0])[i];
    assert.deepEqual(handles.source, {x,y});
    assert.deepEqual(handles.target, {x:400,y:500});
    assert.match(autoLayoutSource(saved), /api -> store/);
    view.connectFrom = null;
  }
});

test('magnet radius follows zoom, interior remains adaptive, bypass gives an unsnapped free point', () => {
  for (const zoom of [.25, 1, 4]) {
    assert.deepEqual(at(440-9/zoom,140,zoom), {node:'store',port:'left'});
    assert.ok(at(440-11/zoom,140,zoom).point);
    assert.deepEqual(at(500,140,zoom), {node:'store'});
  }
  assert.deepEqual(at(438,117), {node:'store'});
  assert.deepEqual(at(438.2,139.8,1,{grid:true,bypass:true}), {point:{x:438,y:140}});
  assert.deepEqual(at(391,141,1,{grid:true}), {point:{x:384,y:144}});
});

test('free endpoint preview and persisted paths agree for each connector mode', () => {
  const from = at(140,99), target = at(345,24,1,{grid:true});
  for (const routing of ['adaptive','curved','straight']) {
    const preview = edgeRoute(connectionOptions(from,target,{routing}), endpointNode(from,byId,'source'), endpointNode(target,byId,'target'), nodes);
    const graph = parseDocument(connect(source,from,target,{routing}));
    const [edge] = graph.edges;
    const saved = edgeRoute(edge, graph.nodes[0], graph.nodes.find(n=>n.id===edge.target), graph.nodes);
    assert.deepEqual(preview, saved);
    assert.deepEqual([saved.at(-1).x,saved.at(-1).y], [352,32]);
  }
});

test('reconnecting clears only the moved port and manual waypoints still honor fixed sides', () => {
  let saved = connect(source, at(140,180), at(440,140), {waypoints:[{x:0,y:-80}]});
  const update = endpoint => { saved = patchEdge(saved,'edge-0',endpointChanges('target', endpoint)); return parseDocument(saved).edges[0]; };
  const edge = update(at(500,99));
  const grips = edgeHandles(edge, ...nodes, nodes);
  assert.deepEqual(grips.source,{x:140,y:180});
  assert.deepEqual(grips.target,{x:500,y:100});
  assert.equal(update(at(500,140)).targetPort,null);
  const free = update(at(438,140,1,{bypass:true}));
  assert.equal(free.sourcePort,'bottom');
  assert.equal(parseDocument(saved).nodes.find(n=>n.id===free.target).anchor,true);
  assert.equal(update(at(440,140)).target,'store');
  assert.equal(parseDocument(saved).nodes.length,2);
});

test('blank frame interiors, hidden anchors and diamond corners are not magnetic surfaces', () => {
  const graph = [{...nodes[0],shape:'diamond'}, {...nodes[1],container:true}, {id:'hidden',x:300,y:150,width:1,height:1,anchor:true}];
  invalidateRoutes(graph);
  for (const point of [{x:82,y:102},{x:500,y:150},{x:300,y:150}]) {
    assert.deepEqual(connectionEndpoint(graph,point,1,{}),{point});
  }
  assert.deepEqual(connectionEndpoint(graph,{x:76,y:140},1,{}),{node:'api',port:'left'});
  const step = {...nodes[0],shape:'step'};
  assert.equal(ports(step)[3].x,step.x + step.width*.16);
});

test('fixed sides also survive self-loops', () => {
  for (const routing of ['straight','adaptive','curved']) {
    const graph = parseDocument(connect(source,at(80,140),at(140,180),{routing}));
    const handles = edgeHandles(graph.edges[0],graph.nodes[0],graph.nodes[0],graph.nodes);
    assert.deepEqual(handles.source,{x:80,y:140});
    assert.deepEqual(handles.target,{x:140,y:180});
  }
});

test('bending an adaptive connector avoids a nearby obstruction and preserves locked sides', () => {
  const graph = parseDocument(connect(source, at(200,140), at(440,140), {}));
  const [a,b] = graph.nodes, [edge] = graph.edges;
  const obstacle = { ...a, id:'other', x:270, y:100 };
  const all = [a,b,obstacle];
  const {via} = bendEdge(edge,a,b,{x:300,y:140},all);
  assert.ok(via.x <= 270 || via.x >= 390 || via.y <= 100 || via.y >= 180);
  const route = edgeRoute({...edge,via},a,b,all);
  assert.ok(route.some(p => p.x === via.x || p.y === via.y));
  assert.equal(route[0].side,'right');
  assert.equal(route.at(-1).side,'left');
});

test('explicitly unwrapped wide arrow labels grow instead of clipping to the wrap limit', () => {
  const edge = {label:'W'.repeat(40), wrap:false, fontSize:18, routing:'straight'};
  const box = edgeLabelBox(edge, ...nodes, nodes);
  assert.ok(box.width > 600);
  assert.ok(edgeLabelBox({...edge,wrap:true}, ...nodes, nodes).height > box.height);
});
