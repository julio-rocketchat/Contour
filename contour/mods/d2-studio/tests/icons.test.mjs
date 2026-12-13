import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { iconAsset, readIconIndex } from '../icon-catalog.js';

// A fresh home exercises the checkout path without a desktop or native runtime.
const home = await mkdtemp(join(tmpdir(), 'contour-icons-'));
after(() => rm(home, { recursive: true, force: true }));
const previous = process.env.HERDR_APP_HOME;
process.env.HERDR_APP_HOME = home;
const { searchIcons, placeIcon } = await import('../icons.mjs');
if (previous === undefined) delete process.env.HERDR_APP_HOME;
else process.env.HERDR_APP_HOME = previous;

test('icon search combines aliases, tags and filters, and accepts an exact qualified ID', async () => {
  const result = await searchIcons('db datastore', { pack: 'Security', category: 'data' });
  assert.deepEqual(result.items.map(item => item.id), ['security:database']);
  assert.equal((await searchIcons('db', { pack: 'kubernetes' })).total, 0);
  const exact = await searchIcons('kubernetes:pod');
  assert.deepEqual(exact.items.map(item => item.id), ['kubernetes:pod']);
  assert.equal(exact.items[0].pack, 'kubernetes');
  assert.ok(exact.items[0].tags.includes('container'));
  assert.equal(iconAsset(exact.items[0], 'dark'), exact.items[0].asset);
});

test('icon pagination counts all matches before slicing and exposes both artwork variants', async () => {
  const all = await searchIcons('actor', { category: 'Actors' });
  const page = await searchIcons('actor', { category: 'actors', offset: 1, limit: 2 });
  assert.equal(page.total, all.total);
  assert.deepEqual(page.items, all.items.slice(1, 3));
  const user = all.items.find(item => item.id === 'security:user-round');
  assert.notEqual(iconAsset(user, 'dark'), iconAsset(user, 'light'));
  for (const mode of ['light', 'dark']) {
    const path = iconAsset(user, mode);
    assert.ok(path.endsWith(`user-round-${mode}.svg`));
    assert.match(await readFile(path, 'utf8'), /<svg/);
  }
  await assert.rejects(searchIcons('', { offset: -1 }), /offset/);
  await assert.rejects(searchIcons('', { limit: 1.5 }), /limit/);
});

test('placement refuses remote sources, unknown pack IDs and redirected asset folders', async () => {
  const diagram = join(home, 'Team diagram.d2');
  await assert.rejects(placeIcon('https://example.org/a.svg', diagram), /local image/);
  await assert.rejects(placeIcon('file://server/path.svg', diagram), /local image/);
  await assert.rejects(placeIcon('unknown:icon', diagram), /Unknown icon ID/);
  await assert.rejects(placeIcon('security:user-round', 'relative.d2'), /absolute diagram/);
  await symlink(home, diagram + '.assets', 'junction');
  await assert.rejects(placeIcon('kubernetes:pod', diagram), /symbolic link/);
  await assert.rejects(placeIcon('./local.svg', diagram), /symbolic link/);
});

test('installed index cannot reference a metadata page outside the icon library', async () => {
  const root = '/home/test/data/d2-studio-icon-packs';
  const read = async () => JSON.stringify({ version: 1, packs: [], pages: [`${root}/../another.json`] });
  await assert.rejects(readIconIndex('/home/test', `${root}/index.json`, read), /metadata path/);
});
