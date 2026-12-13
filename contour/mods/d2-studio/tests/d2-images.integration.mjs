// Run with the installed desktop helpers in tools/desktop_check.py's private home.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { mod } from '../agent-env.mjs';
import { portableImages } from '../icons.mjs';
import { autoLayoutSource, imageReferences } from '../model.js';

function render(source, cwd, engine) {
  const png = execFileSync('d2', ['--layout=' + engine, '--stdout-format=png', '-', '-'],
    { cwd, input:source, timeout:30000, maxBuffer:16 * 1024 * 1024 });
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.ok(png.readUInt32BE(16) > 100 && png.readUInt32BE(20) > 100);
}

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'Contour D2 α '));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return dir;
}

test('legacy OpenTelemetry stays vector; only the unsupported selector needs PNG, in both layout engines', async t => {
  const cwd = workspace(t), file = join(cwd,'Store Diagram.d2');
  const study = join(mod, 'agent-design/references/checkout-graphite');
  const mark = readFileSync(join(study, 'icons/opentelemetry.svg'), 'utf8');
  const legacy = mark.replace('<path', '<style>svg {enable-background:new 0 0 1000 1000}</style><path');
  const unsupported = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"><style>rect {fill:#a022bb}</style><rect x="5" y="2" width="30" height="16"/></svg>';
  writeFileSync(join(cwd, 'otel.svg'), legacy);
  writeFileSync(join(cwd, 'art.svg'), unsupported);
  const source = 'observe.otel: Collector { icon: "./otel.svg" }\napp: Store\napp.icon: "./art.svg"\napp -> observe.otel: OTLP # keep\n';
  writeFileSync(file, source);
  const preview = await portableImages.document(source, file, 'preview');
  assert.equal(existsSync(file+'.assets'),false);
  assert.match(preview.notices.join(' '), /art.svg.*PNG/);
  render(preview.source, cwd, 'elk');
  const copy = join(cwd,'portable.d2');
  const exported = await portableImages.document(source, file, 'copy', copy);
  const [svg,png] = imageReferences(exported.source);
  assert.match(svg,/^\.\/portable\.d2\.assets\/[a-f0-9]+\.svg$/);
  assert.match(png,/^\.\/portable\.d2\.assets\/[a-f0-9]+\.png$/);
  assert.doesNotMatch(readFileSync(resolve(cwd,svg),'utf8'), /enable-background/);
  const image = readFileSync(resolve(cwd,png));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [2048,1024]);
  assert.equal(readdirSync(copy+'.assets').length, 2);
  assert.match(exported.source,/OTLP # keep/);
  assert.equal(readFileSync(file,'utf8'),source);
  assert.equal(readFileSync(join(cwd,'otel.svg'),'utf8'),legacy);
  assert.equal(readFileSync(join(cwd,'art.svg'),'utf8'),unsupported);
  for (const engine of ['dagre','elk']) {
    render(exported.source, cwd, engine);
    render(autoLayoutSource(readFileSync(join(study,'diagram.d2'),'utf8')), study, engine);
  }
});

test('missing or unsafe icons get a visible marker in Split, never in an export or proposal', async t => {
  const dir = workspace(t), path = join(dir,'unavailable.d2');
  writeFileSync(join(dir,'unsafe.svg'), '<svg><script>void 0</script></svg>');
  const source = 'a: {shape: image; icon: "./missing.svg"}\nb: B {icon: "./unsafe.svg"}\na -> b';
  const preview = await portableImages.document(source,path,'preview');
  assert.match(preview.notices.join(' '),/missing\.svg.*unsafe\.svg/s);
  assert.ok(imageReferences(preview.source).every(icon => icon.endsWith('/unavailable.svg')));
  render(preview.source, dirname(path), 'dagre');
  for (const mode of ['repair','copy']) await assert.rejects(portableImages.document(source,path,mode), /missing\.svg/);
  assert.equal(existsSync(path+'.assets'), false);
});
