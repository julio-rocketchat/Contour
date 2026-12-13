import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { LabelCache } from '../label-cache.js';
import { layoutText } from '../text.js';

const run = promisify(execFile);
const style = { fontFamily:'mono', label:'Checkout ↔ worker', fontSize:14 };
const label = { ...layoutText(style, {x:0, y:0, width:200, height:50}), color:'#465EA0' };
const [line] = label.lines;

test('complex text and repeated labels alone do not start overview work', () => {
  const cache = new LabelCache();
  cache.begin(.3, true);
  for (let i=0; i<100; i++) {
    cache.lookup(label, line);
    cache.lookup(label, { ...line, text:`${i} 字` });
    cache.lookup(label, { ...line, text:`${i} e\u0301` });
    cache.lookup({ ...label, italic:true }, { ...line, text:`${i}` });
  }
  assert.equal(cache.ready, false);
});

test('CoreText cache never swaps stationary text, paints stale labels or bypasses clipping',
  { skip:process.platform !== 'darwin' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'contour labels '));
    t.after(() => rm(dir, {recursive:true, force:true}));
    const cache = new LabelCache({
      path: i => join(dir, `${i}.png`),
      async draw(lines, index, remaining) {
        await writeFile(join(dir, 'lines.json'), JSON.stringify(lines));
        const result = await run('swift', [join(import.meta.dirname, '..', 'labels.swift'), dir, String(index), String(remaining)]);
        return JSON.parse(result.stdout);
      },
    });
    cache.begin(.4, true);
    cache.lookup(label, line);
    cache.lookup({ ...label, bold:true }, line);
    await cache.prepare();
    assert.equal(cache.lookup(label, line).alpha, 0);
    cache.begin(.4, false);
    assert.equal(cache.lookup(label, line).alpha, 0);
    cache.begin(.44, false);
    const regular = cache.lookup(label, line);
    assert.equal(regular.alpha, 1);
    const bold = cache.lookup({ ...label, bold:true }, line);
    assert.notDeepEqual(await readFile(regular.path), await readFile(bold.path));
    assert.equal(cache.lookup(label, { ...line, width:15 }), null);
    assert.equal(cache.lookup(label, { ...line, text:'Changed' }), null);
    assert.equal(cache.lookup({ ...label, color:'#FFFFFF' }, line), null);
    assert.equal(cache.lookup({ ...label, italic:true }, line), null);
    cache.begin(.7, false);
    const mix = cache.lookup(label, line).alpha;
    assert.ok(mix > 0 && mix < 1);
    cache.begin(1, false);
    assert.equal(cache.lookup(label, line), null);
  });
