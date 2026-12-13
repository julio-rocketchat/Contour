import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const renderer = join(import.meta.dirname, '..', 'render-export.swift');

test('macOS embeds repeated SVG icons and rejects changed cache content without publishing',
  { skip: process.platform !== 'darwin' }, async t => {
    const home = await mkdtemp(join(tmpdir(), 'contour export é '));
    t.after(() => rm(home, { recursive: true, force: true }));
    const cache = join(home, 'data', 'd2-studio-images');
    await mkdir(cache, { recursive: true });
    const asset = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path fill="red" d="M0 0H2V2Z"/></svg>';
    const filePath = join(cache, createHash('sha256').update(asset).digest('hex') + '.svg');
    await writeFile(filePath, asset);
    const input = join(home, 'scene.json');
    const viewport = { x: 0, y: 0, width: 40, height: 20 };
    const icon = { type: 'image', filePath, mime: 'image/svg+xml', box: viewport };
    const svg = '<svg><image href="d2-studio-image:0"/><text>Résumé</text><image href="d2-studio-image:1"/></svg>';
    await writeFile(input, JSON.stringify({ scene: { primitives: [icon, icon] }, viewport, background: false, scale: 1, svg }));
    const render = name => run('swift', [renderer, input, 'svg', join(home, name)],
      { env: { ...process.env, HERDR_APP_HOME: home }, timeout: 30000 });
    await render('drawing.svg');
    const result = await readFile(join(home, 'drawing.svg'), 'utf8');
    const refs = [...result.matchAll(/href="data:image\/svg\+xml;base64,([^"]+)"/g)];
    assert.equal(refs.length, 2);
    assert.equal(refs[0][1], refs[1][1]);
    assert.match(Buffer.from(refs[0][1], 'base64').toString(), /fill="red"/);
    assert.match(result, /<text>Résumé<\/text>/);
    assert.doesNotMatch(result, /d2-studio-image|file:/);
    await writeFile(filePath, asset.replace('red', 'blue'));
    await assert.rejects(render('broken.svg'), /content does not match/i);
    assert.deepEqual((await readdir(home)).sort(), ['data', 'drawing.svg', 'scene.json']);
  });
