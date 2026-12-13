import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PALETTES } from '../design.js';
import { renderDiagram } from '../render.mjs';

const source = `group: Cluster
group.web: Browser { left: 0; top: 0; width: 140; height: 80 }
group.api: Gateway { left: 300; top: 0; width: 140; height: 80 }
group.web -> group.api: forwards
external: Elsewhere { icon: "https://example.com/image.png" }`;

async function destination(t) {
  const dir = await mkdtemp(join(tmpdir(), 'contour svg '));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { path: join(dir, 'drawing.d2'), output: join(dir, 'drawing.svg'), source };
}

test('exporting a container includes descendants and internal links but not unrelated assets', async t => {
  const opts = await destination(t);
  const result = await renderDiagram({ ...opts, ids: ['group'], theme: 'sepia', paper: 'dots' });
  const svg = await readFile(opts.output, 'utf8');
  assert.ok(svg.includes(`width="${result.width}" height="${result.height}"`));
  assert.ok(svg.includes(`fill="${PALETTES.sepia.bg}"`));
  for (const label of ['Cluster', 'Browser', 'Gateway', 'forwards']) assert.ok(svg.includes(`>${label}</text>`));
  assert.doesNotMatch(svg, /Elsewhere|example\.com/);
  await assert.rejects(renderDiagram({ ...opts, ids: ['group.api'] }), { code: 'EEXIST' });
  assert.equal(await readFile(opts.output, 'utf8'), svg);
});

test('an edge selector exports just that arrow and its label', async t => {
  const opts = await destination(t);
  await renderDiagram({ ...opts, ids: ['(group.web -> group.api)[0]'], background: false });
  const svg = await readFile(opts.output, 'utf8');
  assert.match(svg, />forwards<\/text>/);
  assert.doesNotMatch(svg, /Cluster|Browser|Gateway|Elsewhere/);
});

test('live palette overrides apply to the exported background and labels', async t => {
  const opts = await destination(t);
  const colors = { ...PALETTES.dark, bg: '#162738', fg: '#fabced' };
  await renderDiagram({ ...opts, ids: ['group.web'], colors });
  const svg = await readFile(opts.output, 'utf8');
  assert.ok(svg.includes(`fill="${colors.bg}"`));
  assert.ok(svg.includes(`fill="${colors.fg}"`));
});

test('unsupported D2 never publishes a partial render, even for an otherwise valid selection', async t => {
  const opts = await destination(t);
  for (const extra of ['cluster: { hidden: Secret }', '(a -> b)[0].style.stroke: red', 'layers: { next: { n: Hidden } }']) {
    const source = `a -> b\n${extra}`;
    await assert.rejects(renderDiagram({ ...opts, source, ids: ['a'] }), /incomplete.*D2 source/i);
  }
  assert.deepEqual(await readdir(join(opts.path, '..')), []);
});

test('bad selectors, malformed source, unavailable assets and unknown palettes leave no output', async t => {
  const opts = await destination(t);
  await assert.rejects(renderDiagram(opts), /external.*example\.com.*local image/i);
  await assert.rejects(renderDiagram({ ...opts, ids: ['absent'] }), /absent/);
  await assert.rejects(renderDiagram({ ...opts, ids: [] }), /at least one/);
  await assert.rejects(renderDiagram({ ...opts, source: 'n: { label: Bad' }), /Unterminated/);
  await assert.rejects(renderDiagram({ ...opts, theme: 'constructor' }), /canvas theme/);
  assert.deepEqual(await readdir(join(opts.path, '..')), []);
});
