import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function board(t) {
  const dir = mkdtempSync(join(tmpdir(), 'board '));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const file = join(dir,'untitled.d2');
  function cli(args, status=0, input='') {
    const result = spawnSync(process.execPath,[join(import.meta.dirname,'../contour.mjs'),...args],{
      cwd:dir, input, encoding:'utf8', env:{...process.env,HERDR_APP_HOME:dir}
    });
    assert.equal(result.status,status,result.stderr || result.stdout);
    return JSON.parse(status===1 ? result.stderr : result.stdout);
  }
  return {file,cli};
}

test('operations preview does not save, stale and invalid writes preserve a concurrent edit',t=>{
  const {file,cli} = board(t);
  const first = cli(['create',file,'--ops','-'],0,JSON.stringify([{op:'add',id:'api',label:'Primary API'}]));
  const original = readFileSync(file,'utf8');
  const ops = JSON.stringify([{op:'add',id:'store',near:'api'}, {op:'connect',from:'api',to:'store',label:'Save'}]);
  const preview = cli(['edit',file,'--ops',ops]);
  assert.match(preview.source,/api -> store/);
  assert.equal(readFileSync(file,'utf8'),original);
  cli(['create',file,'--ops','[{"op":"add","id":"other"}]'],1);
  const external = original+'\n# teammate comment\n';
  writeFileSync(file,external);
  assert.match(cli(['edit',file,'--ops',ops,'--write','--revision',first.revision],1).error,/stale/i);
  cli(['edit',file,'--ops','[{"op":"delete","id":"api"},{"op":"move","id":"oops","x":0,"y":0}]','--write'],1);
  assert.equal(readFileSync(file,'utf8'),external);
  cli(['edit',file,'--ops',ops,'--write']);
  assert.match(readFileSync(file,'utf8'),/# teammate comment/);
  assert.equal(cli(['inspect',file,'--id','store']).neighbors[0].label,'Primary API');
});

test('D2 validity differs from a visual error and the diagnostic identifies both shapes',t=>{
  const {file,cli} = board(t);
  writeFileSync(file,'a: {left: 20; top: 20; width: 120; height: 72}\nb: {left: 40; top: 40; width: 120; height: 72}\n');
  assert.equal(cli(['validate',file]).valid,true);
  const issue = cli(['validate',file,'--visual'],2).issues.find(i=>i.kind==='node-overlap');
  assert.deepEqual(issue.ids.sort(),['a','b']);
  writeFileSync(file,'a: {');
  assert.match(cli(['validate',file],1).error,/:1:4:/);
});

test('valid D2 with omitted content fails visual validation without touching the source', t => {
  const {file, cli} = board(t);
  const source = 'client: Browser\nservice: { worker: Worker }\n';
  writeFileSync(file, source);
  assert.equal(cli(['validate', file]).valid, true);
  const report = cli(['validate', file, '--visual'], 2);
  assert.ok(report.issues.some(issue => issue.kind === 'incomplete-render' && /service/.test(issue.message)));
  assert.equal(readFileSync(file, 'utf8'), source);
});

test('offline design references resolve outside the working directory and keep their local images', t => {
  const {cli} = board(t);
  const index = cli(['design']);
  const examples = {obsidian:'Rocket.Chat', paper:'Argo CD', midnight:'OpenTelemetry', graphite:'Checkout API'};
  for (const [theme, actor] of Object.entries(examples)) {
    const ref = cli(['design', theme]);
    assert.ok(readFileSync(ref.source,'utf8').includes(actor));
    const stages = (theme === 'graphite' ? [ref.before, ref.firstPass, ref.image] : [ref.image]).map(path => readFileSync(path));
    for (const [i, stage] of stages.entries()) {
      assert.equal(stage.toString('ascii',1,4),'PNG');
      assert.ok(!stages.slice(0,i).some(earlier => stage.equals(earlier)), 'Expected distinct stages of the redesign');
    }
    assert.equal(cli(['validate',ref.source,'--visual']).valid, true);
  }
  assert.ok(index.topics.includes('quality-review'));
  assert.match(cli(['design','../contour.mjs'],1).error,/design topic/);
  assert.match(cli(['design','paper','midnight'],1).error,/design topic/);
});

test('live previews require an inspected revision and a separate PNG destination', t => {
  const {cli,file} = board(t);
  writeFileSync(file, 'a -> b');
  for (const args of [['-o','image.png'],['--revision','r'],['--revision','r','-o',file]]) {
    assert.match(cli(['live','preview','--fix',...args],1).error,/revision.*png/);
  }
  assert.equal(readFileSync(file,'utf8'),'a -> b');
});
