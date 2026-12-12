import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseDocument, patchNodes, patchEdge, autoLayoutSource } from '../model.js';
import { SceneIds } from '../scene.js';

const run = (args, input) => execFileSync('d2', args, { input, encoding:'utf8', stdio:['pipe','pipe','pipe'] });
test('bulk source edits preserve unrelated bytes, CRLF and comments and compile using stock D2', () => {
  const source = ['# title','a: Alpha { left: 40; top: 50 } # local','b: Beta','c: Other { style.fill: red }','a -> b: request', ''].join('\r\n');
  const changed = patchNodes(source, [['a',{x:120}],['b',{label:'Queue'}]]);
  assert.equal(changed, source.replace('40','120').replace('Beta','"Queue"'));
  const final = patchEdge(changed,'edge-0',{labelOffset:{x:10,y:15}});
  run(['validate','-'], final);
  const portable = autoLayoutSource(final);
  assert.match(run(['--layout=dagre','-','-'], portable), /<svg/);
  assert.equal(parseDocument(portable).edges[0].label,'request');
  assert.throws(() => patchNodes(source, [['a',{x:120}],['missing',{x:4}]]));
  assert.equal(parseDocument(source).nodes[0].x,40);
});
test('selection follows a parallel arrow on reorder, insert, edit and delete',()=>{
  const ids=new SceneIds(), a=parseDocument('a -> b: first\na -> b: second').edges;
  ids.reconcile([],a,new Set());
  const b=parseDocument('x -> y\na -> b: second\na -> b: first').edges;
  const selection=ids.reconcile(a,b,new Set([a[1].id]),null,true);
  assert.equal(b[1].uid,a[1].uid);
  const c=parseDocument('a -> b: renamed\na -> b: first').edges;
  assert.deepEqual([...ids.reconcile(b,c,selection,null,true)],[c[0].id]);
  assert.equal(c[0].uid,a[1].uid);
});
