// node --experimental-webstorage --test tests/recovery.test.mjs
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DraftStore, diagramName } from '../drafts.js';
import { resolveImagePath } from '../image-paths.js';
import { HistoryImageError, relocateDocumentImages } from '../document-images.js';

// Node's per-process Web Storage keeps tests out of real Herdr workspaces.
const tabs = [new DraftStore(sessionStorage), new DraftStore(sessionStorage)];
const [a, b] = tabs;
const path = '/work/diagram.d2';
beforeEach(() => sessionStorage.clear());

test('renaming Untitled 7 survives edits and reopening without changing the draft or its asset base',()=>{
  let d;
  for (let i=0;i<7;i++) d=a.create();
  assert.equal(d.name,'Untitled 7');
  const renamed=a.rename(d,diagramName('  My architecture.d2  '));
  assert.equal(renamed.source,d.source);
  assert.equal(renamed.id,d.id);
  assert.equal(renamed.created,d.created);
  const edited=a.sync(renamed,null,'api -> db',null,path);
  assert.equal(edited.id,d.id);
  assert.equal(b.get(d.id).name,'My architecture');
  assert.equal(b.list().records.find(r=>r.id===d.id).name,'My architecture');
  assert.equal(b.get(d.id).source,'api -> db');
});

test('renaming a stale draft cannot overwrite newer content or resurrect a discarded draft',()=>{
  const d=a.create(),current=b.sync(b.get(d.id),null,'other edit',null,path);
  assert.throws(()=>a.rename(d,'Old tab'),/another tab/);
  assert.equal(a.get(d.id).source,'other edit');
  b.remove(current);
  assert.throws(()=>a.rename(d,'Deleted'),/another tab/);
  assert.equal(a.get(d.id),null);
});

test('canvas names preserve punctuation and Unicode, without allowing paths or empty filenames',()=>{
  assert.equal(diagramName('  São Paulo - v2.1.D2 '),'São Paulo - v2.1');
  for(const name of [' ','..','.d2','../board','a\\b','a\nb']) assert.throws(()=>diagramName(name));
});

test('two tabs editing the same untitled diagram retain both versions and the original asset base', () => {
  const initial = a.create();
  const other = b.get(initial.id);
  const origin = `/drafts/${initial.id}/Untitled.d2`;
  a.sync(initial, null, 'left', null, origin);
  const fork = b.sync(other, null, 'right', null, origin);
  assert.notEqual(fork.id, initial.id);
  assert.equal(a.get(initial.id).source, 'left');
  assert.equal(b.get(fork.id).source, 'right');
  assert.equal(resolveImagePath('icons/db.svg', b.get(fork.id).originPath), `/drafts/${initial.id}/icons/db.svg`);
  assert.equal(a.list().records.length, 2);
});

test('a stale discard or completed Save As cannot remove a newer version', () => {
  const draft = a.create();
  const candidate = b.get(draft.id);
  a.sync(draft, null, 'newer', null, path);
  assert.equal(b.remove(candidate), false);
  assert.equal(a.get(draft.id).source, 'newer');
});

test('closing an unchanged stale tab does not resurrect a discarded draft, but editing forks it', () => {
  const draft = a.create();
  const other = b.get(draft.id);
  assert.equal(a.remove(draft), true);
  b.sync(other, null, other.source, null, path);
  assert.equal(a.list().records.length, 0);
  const fork = b.sync(other, null, 'continued editing', null, path);
  assert.notEqual(fork.id, draft.id);
  assert.equal(a.get(fork.id).source, 'continued editing');
});

test('clean tabs and concurrent edits do not overwrite or erase a file recovery', () => {
  const saved = a.sync(null, path, 'unsaved A', 'disk', path);
  b.sync(null, path, 'disk', 'disk', path);
  assert.equal(a.get(path).source, 'unsaved A');
  const fork = b.sync(null, path, 'unsaved B', 'disk', path);
  assert.equal(fork.path, null);
  assert.equal(fork.originPath, path);
  assert.equal(a.get(path).source, 'unsaved A');
  a.sync(saved, path, 'unsaved A', 'unsaved A', path);
  assert.equal(a.get(path), null);
  assert.equal(b.get(fork.id).source, 'unsaved B');
});

test('a file save racing a second edit only clears its own snapshot', () => {
  const first = a.sync(null, path, 'one', 'disk', path);
  b.sync(b.get(path), path, 'two', 'disk', path);
  a.sync(first, path, 'one', 'one', path);
  assert.equal(b.get(path).source, 'two');
});

test('undo to a stale base stays recoverable while the external file conflicts', () => {
  const draft = a.sync(null, path, 'edit', 'old', path);
  a.sync(draft, path, 'old', 'old', path, true);
  assert.equal(a.get(path).source, 'old');
  assert.equal(a.get(path).base, 'old');
});

test('legacy records survive a broken index, unrelated corrupt records and empty source', () => {
  sessionStorage.setItem('untitled:index', 'not json');
  sessionStorage.setItem('untitled:legacy', JSON.stringify({ id: 'legacy', name: 'Sketch', source: '' }));
  sessionStorage.setItem(`draft:${path}`, JSON.stringify({ source: 'recovered', base: 'disk' }));
  sessionStorage.setItem('draft:/corrupt.d2', '{');
  const { records, damaged } = a.list();
  assert.equal(damaged, 1);
  assert.deepEqual(records.map(d => d.name).sort(), ['Sketch', 'diagram.d2']);
  assert.equal(a.get('legacy').source, '');
  assert.equal(a.get(path).base, 'disk');
  const fork = a.sync(null, '/corrupt.d2', 'new edit', 'disk', '/corrupt.d2');
  assert.equal(a.get(fork.id).source, 'new edit');
  assert.equal(sessionStorage.getItem('draft:/corrupt.d2'), '{');
});

test('Save a Copy distinguishes a missing history asset from a missing current asset', async () => {
  const current = 'a: Current\n', previous = 'a: {icon: "./removed.svg"}\n';
  const store = { async importFile() { throw new Error('File not found'); } };
  const copy = sources => relocateDocumentImages(sources, path, '/new/board.d2', store);
  await assert.rejects(copy([current, previous]), error => error instanceof HistoryImageError && /removed.svg/.test(error.message));
  assert.deepEqual(await copy([current]), [current]);
  await assert.rejects(copy([previous, current]), error => !(error instanceof HistoryImageError) && /File not found/.test(error.message));
});
