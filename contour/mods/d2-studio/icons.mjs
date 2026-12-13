import { hash } from 'node:crypto';
import { existsSync, lstatSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { home, mod, helper } from './agent-env.mjs';
import { PALETTES } from './design.js';
import { iconAsset, iconKeywords, iconQuery, readIconIndex } from './icon-catalog.js';
import { resolveImagePath } from './image-paths.js';
import { normalizePath } from './paths.js';

const qualified = /^[a-z0-9][a-z0-9._-]{0,95}:[a-z0-9][a-z0-9._-]{0,95}$/i;
const readText = path => readFile(path, 'utf8');

function bundledAsset(file) {
  const path = file.replace(/^(?:mods\/d2-studio\/)?icons\//, '');
  if (/[\\:]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Invalid built-in icon path.');
  }
  return { filePath: join(mod, 'icons', path) };
}

async function loadCatalog() {
  // The installed helper validates pack snapshots and prepares missing assets. A
  // checkout can search the bundled metadata without building a thumbnail cache.
  if (existsSync(join(home, 'mods/d2-studio/icon-catalog.json'))) {
    const descriptor = JSON.parse(await helper('icon-packs', ['load', home], 600000));
    return readIconIndex(normalizePath(descriptor.home), descriptor.indexPath, readText);
  }
  const { version, packs } = JSON.parse(await readText(join(mod, 'icon-catalog.json')));
  if (version !== 1) throw new Error('Unsupported built-in icon catalog.');
  const icons = [];
  for (const pack of packs) {
    for (const { id, name, category, tags, file, variants, sha256 } of pack.icons) {
      const artwork = {};
      for (const [mode, path] of Object.entries(variants || {})) artwork[mode] = bundledAsset(path);
      icons.push({ id: `${pack.id}:${id}`, name, category, tags, packId: pack.id,
        asset: bundledAsset(file), variants: artwork, sha256 });
    }
  }
  return { packs, icons };
}

// One CLI invocation can place many icons in the same edit.
let catalog;
async function index() {
  const { packs, icons } = await loadCatalog();
  const byPack = new Map(packs.map(pack => [pack.id, pack]));
  const byId = new Map();
  for (const icon of icons) {
    if (!byPack.has(icon.packId) || byId.has(icon.id)) throw new Error('Invalid or duplicate icon-library record.');
    byId.set(icon.id, icon);
  }
  return { byPack, byId };
}

function item(icon, pack) {
  const variants = {};
  for (const [mode, asset] of Object.entries(icon.variants || {})) variants[mode] = asset.filePath;
  return { id: icon.id, name: icon.name, pack: pack.id, packName: pack.name,
    category: icon.category, tags: icon.tags, asset: icon.asset.filePath, variants };
}

export async function searchIcons(query = '', { pack = 'all', category = 'all', limit = 20, offset = 0 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 240) throw new Error('Icon limit must be an integer from 1 to 240.');
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Icon offset must be a nonnegative integer.');
  const { byPack, byId } = await (catalog ??= index());
  pack = pack.toLowerCase();
  category = category.toLowerCase();
  query = query.trim().toLowerCase();
  const exact = qualified.test(query), matches = iconQuery(query);
  const items = [];
  let total = 0;
  for (const icon of byId.values()) {
    if (pack !== 'all' && pack !== icon.packId.toLowerCase()) continue;
    if (category !== 'all' && category !== icon.category.toLowerCase()) continue;
    const owner = byPack.get(icon.packId);
    if (exact ? icon.id.toLowerCase() !== query : query && !matches(iconKeywords(icon, owner))) continue;
    if (total >= offset && items.length < limit) items.push(item(icon, owner));
    total++;
  }
  return { items, total, limit, offset };
}

export async function placeIcon(id, diagramPath, theme = 'dark') {
  if (!isAbsolute(diagramPath)) throw new Error('Icon placement requires an absolute diagram path.');
  let source = id;
  if (qualified.test(id)) {
    const { byId } = await (catalog ??= index());
    const icon = byId.get(id);
    if (!icon) throw new Error(`Unknown icon ID: ${id}. Search icons for a pack:icon ID or supply a local image path.`);
    if (!Object.hasOwn(PALETTES, theme)) throw new Error(`Unknown canvas theme: ${theme}.`);
    const asset = iconAsset(icon, PALETTES[theme].light ? 'light' : 'dark');
    source = asset.filePath;
    if (asset === icon.asset && icon.sha256 && hash('sha256', await readFile(source)) !== icon.sha256) {
      throw new Error(`Built-in icon checksum mismatch: ${id}.`);
    }
  }
  const file = resolveImagePath(source, diagramPath);
  if (lstatSync(diagramPath + '.assets', { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error('The diagram asset folder must not be a symbolic link.');
  }
  const result = await helper('image_assets', ['import', file, diagramPath, home, 'data/d2-studio-images']);
  return JSON.parse(result).icon;
}
