import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const helper = join(import.meta.dirname, '..', 'image-assets.swift');

test('macOS normalizes only standalone SVG background rules and renders fallback PNGs from validated vectors',
  { skip: process.platform !== 'darwin' }, async t => {
    const home = await mkdtemp(join(tmpdir(), 'contour svg '));
    t.after(() => rm(home, { recursive: true, force: true }));
    const job = join(home, 'job.json');
    const batch = async (files, options = {}) => {
      await writeFile(job, JSON.stringify({ files, thumbnail: false, ...options }));
      const { stdout } = await run('swift', [helper, 'batch', job, '', home, 'cache'], { timeout: 30000 });
      return JSON.parse(stdout);
    };
    const source = join(home, 'icon.svg');
    const unsafe = join(home, 'external.svg');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="8" viewBox="0 0 16 8">
      <style>svg {enable-background:new 0 0 1000 1000}</style>
      <style type="text/css"><![CDATA[.ink {fill:red} svg { enable-background : new 0 0 16 8; }
        svg{enable-background:accumulate} .svg{enable-background:new} svg{enable-background:new;stroke:none}]]></style>
      <rect class="ink" x="4.0078125" width="0.015625" height="8"/>
    </svg>`;
    await writeFile(source, svg);
    await writeFile(unsafe, svg.replace('new 0 0 1000 1000', 'url(https://example.invalid/a)'));
    const vectors = await batch([source]);
    assert.deepEqual(vectors.errors, []);
    const vector = vectors.assets[0].asset;
    assert.equal(vector.mime, 'image/svg+xml');
    assert.equal(vector.normalized, true);
    const normalized = await readFile(vector.filePath, 'utf8');
    assert.equal(normalized.match(/<style\b/g)?.length, 1);
    assert.doesNotMatch(normalized, /new 0 0|accumulate/);
    assert.match(normalized, /\.ink \{fill:red\}/);
    assert.match(normalized, /\.svg\{enable-background:new\} svg\{enable-background:new;stroke:none\}/);

    const display = join(home, vector.displayPath);
    const result = await batch([vector.filePath, unsafe, display], { rasterize: true });
    assert.deepEqual(result.errors.map(item => item.file), [unsafe]);
    assert.match(result.errors[0].error, /Unsafe or unsupported SVG/);
    assert.deepEqual(result.assets.map(item => item.file), [vector.filePath, display]);
    const [{ asset }, { asset: raster }] = result.assets;
    assert.deepEqual([raster.width, raster.height], [512, 256]);
    assert.equal(raster.normalized, undefined);
    assert.equal(asset.normalized, undefined);
    assert.equal(asset.displayPath, undefined);
    assert.equal(asset.mime, 'image/png');
    assert.deepEqual([asset.width, asset.height], [2048, 1024]);
    const png = await readFile(asset.filePath);
    assert.equal(asset.path, `cache/${createHash('sha256').update(png).digest('hex')}.png`);
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2048, 1024]);
    // The two-pixel line lies inside a single pixel of the 512px display copy.
    const { stdout } = await run('swift', ['-e', `
      import AppKit
      let bitmap = NSBitmapImageRep(data: try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))!
      print((512...515).map { Int(bitmap.colorAt(x: $0, y: 512)!.alphaComponent * 255) })
    `, asset.filePath], { timeout: 30000 });
    assert.deepEqual(JSON.parse(stdout), [0, 255, 255, 0]);
    assert.equal(await readFile(source, 'utf8'), svg);
  });
