import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { addNode, parseDocument, patchNode, patchEdge, autoLayoutSource, regroup, expandContainers } from '../model.js';
import { shapes, equalSides } from '../shapes.js';
import { tidy } from '../layout.js';
import { parent } from '../hierarchy.js';

function check(source) {
  const run=(args,input)=>execFileSync('d2',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe']});
  run(['validate','-'],source);
  const portable=autoLayoutSource(source);
  assert.doesNotMatch(portable,/\b(?:left|top):|@d2-studio/);
  for (const engine of ['dagre','elk']) assert.match(run(['--layout='+engine,'--target=','-','-'],portable),/<svg/);
}

test('native shape and style library round trips with both standard renderers',()=>{
  let s='';
  for(const [shape,label] of shapes) {
    s=addNode(s,{id:'n_'+shape,label,shape,width:160,height:equalSides(shape)?160:96,...(shape==='text'?{}:{shadow:true,dashed:true,strokeWidth:2})});
  }
  const nodes=parseDocument(s).nodes;
  assert.deepEqual(nodes.map(n=>n.shape),shapes.map(([shape])=>shape));
  assert.equal(nodes[0].shadow,true);
  check(s);
});
test('changing one direction and routing one segment leaves the other leg untouched',()=>{
  let s=patchEdge('a -> b -> c: path\n','edge-1',{operator:'<->',startHead:'diamond',endHead:'circle',waypoints:[{x:2,y:-40},{x:35,y:20}]});
  const {edges}=parseDocument(s);
  assert.equal(edges[0].operator,'->');
  assert.equal(edges[1].operator,'<->');
  assert.equal(edges[1].endHead,'circle');
  assert.equal(edges[1].waypoints[1].y,20);
  check(s);
  check(patchEdge(s,'edge-0',{operator:'--'}));
});
test('nested grouping preserves quoted dots, cross-boundary arrows and comments through layout and ungroup',()=>{
  const input='"a.b": Alpha {left: 100; top: 100}\nb: Beta {left: 340; top: 110}\nc: C\n"a.b" -> b -> c -> "a.b" # keep\n';
  const inner=regroup(input,new Set(['a.b','b']),'boundary');
  const outer=regroup(inner.source,new Set([...inner.selected,'c']),'group');
  for(const vertical of [false,true]) {
    const {nodes,edges}=parseDocument(outer.source);
    const placed=tidy(outer.source,nodes,edges,vertical);
    const graph=parseDocument(placed);
    assert.equal(graph.edges.length,3);
    assert.equal(graph.nodes.filter(n=>n.container).length,2);
    for(const n of graph.nodes) if(parent(n.id)) {
      const frame=graph.nodes.find(f=>f.id===parent(n.id));
      assert.ok(n.x>=frame.x && n.y>=frame.y && n.x+n.width<=frame.x+frame.width && n.y+n.height<=frame.y+frame.height);
    }
    assert.match(placed,/# keep/);check(placed);
    const flat=regroup(regroup(placed,new Set(outer.selected),'ungroup').source,new Set(inner.selected),'ungroup');
    assert.equal(parseDocument(flat.source).edges[0].source,'a.b');check(flat.source);
  }
});
test('block labels survive edits with braces, pipes and inner indentation',()=>{
  const js='if (a || b) {\n  log(a);\n}';
  const s=addNode(addNode('',{id:'m',blockLanguage:'md',label:'# Title\n\n- Item'}),{id:'j',blockLanguage:'js',label:js});
  const changed=patchNode(s,'m',{label:'# Changed\n\n- Next'});
  const [m,j]=parseDocument(changed).nodes;
  assert.equal(j.label,js);assert.equal(m.blockLanguage,'md');assert.equal(m.label,'# Changed\n\n- Next');
  check(changed);
});

test('importing block containers preserves scope, comments, styling and nested edge chains',()=>{
  const input='services: Services {style.stroke: green; a: A; b: B; db: {store: Data {shape: cylinder}}; a -> b -> db.store # inside\n}\nservices.b -> outside';
  const converted=expandContainers(input);
  const {nodes,edges}=parseDocument(converted);
  assert.equal(nodes.find(n=>n.label==='Services').stroke,'green');
  assert.equal(edges[1].target,nodes.find(n=>n.label==='Data').id);
  assert.equal(edges[2].source,edges[1].source);
  assert.match(converted,/# inside/);
  assert.throws(()=>expandContainers('group: {a -> _.out}'),/relative/);
  check(tidy(converted,nodes,edges));
});
