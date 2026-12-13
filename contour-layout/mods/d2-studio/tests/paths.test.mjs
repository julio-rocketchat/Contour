// node --experimental-webstorage --test tests/paths.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { basename, dirname, isAbsolutePath, isValidName, joinPath, normalizePath } from '../paths.js';
import { DraftStore, diagramName } from '../drafts.js';
import { resolveImagePath } from '../image-paths.js';
import { relocateDocumentImages } from '../document-images.js';
import { imageReferences } from '../model.js';

test('absolute document paths retain their filesystem root and symlink components', () => {
  for (const [file, folder, normalized] of [
    ['/board.d2', '/', '/board.d2'],
    ['C:\\board.d2', 'C:/', 'C:/board.d2'],
    ['d:/link\\../board.d2', 'd:/link/..', 'd:/link/../board.d2'],
    ['\\\\team\\share\\board.d2', '//team/share', '//team/share/board.d2'],
    ['/dir\\name/link/../board.d2', '/dir\\name/link/..', '/dir\\name/link/../board.d2'],
  ]) {
    assert.equal(isAbsolutePath(file), true);
    assert.equal(normalizePath(file), normalized);
    assert.equal(basename(file), 'board.d2');
    assert.equal(dirname(file), folder);
    assert.equal(joinPath(folder, basename(file)), normalized);
  }
  assert.equal(dirname('C:\\'), 'C:/');
  assert.equal(dirname('\\\\team\\share\\'), '//team/share');
  assert.equal(joinPath('C:\\', 'a\\b'), 'C:/a/b');
  assert.equal(joinPath('/tmp/', 'a\\b'), '/tmp/a\\b');
  for (const path of ['C:board.d2', '\\board.d2', 'local/board.d2', 'file:///work/a.d2', 'https://host/a']) {
    assert.equal(isAbsolutePath(path), false);
  }
});

test('Windows diagram names reject devices, alternate streams and invalid components without restricting POSIX punctuation', () => {
  for (const name of ['con', 'NUL.txt', 'Prn.data', 'aux', 'conin$', 'COM1', 'lpt²', 'LPT9 .log', 'app:stream', 'x*', 'a?', 'b|c', 'a"b', '<draft>', 'end.']) {
    assert.equal(isValidName(name, true), false, name);
    assert.throws(() => diagramName(name + '.d2', true));
    assert.equal(diagramName(name + '.d2', false), name);
  }
  for (const name of ['.', '..', 'a/b', 'a\\b', 'a\0b', 'a\nb']) assert.equal(isValidName(name, true), false);
  assert.equal(isValidName('file ', true), false);
  assert.equal(diagramName('  São Paulo - COM10.D2  ', true), 'São Paulo - COM10');
  assert.throws(() => diagramName('x'.repeat(253), true));
});

test('image paths resolve local URLs, dot components and Windows separators relative to the correct volume', () => {
  assert.equal(resolveImagePath('file:///C:/Art/Logo%20%231.png'), 'C:/Art/Logo #1.png');
  assert.equal(resolveImagePath('file://localhost/D:/a%20b.svg'), 'D:/a b.svg');
  assert.equal(resolveImagePath('D:\\assets\\logo.png', 'C:/board.d2'), 'D:/assets/logo.png');
  assert.equal(resolveImagePath('..\\img/logo.png', 'file:///C:/work/docs/board.d2'), 'C:/work/img/logo.png');
  assert.equal(resolveImagePath('../../img.png', 'C:\\board.d2'), 'C:/img.png');
  assert.equal(resolveImagePath('icon\\1.png', '/work/doc.d2'), '/work/icon\\1.png');
  assert.equal(resolveImagePath('file:///work/a%3Fb.svg'), '/work/a?b.svg');
  const shared = '\\\\team\\files\\work\\board.d2';
  assert.equal(resolveImagePath('/art/雨.png', 'E:/docs/board.d2'), 'E:/art/雨.png');
  assert.equal(resolveImagePath('\\art\\雨.png', 'file:///E:/docs/board.d2'), 'E:/art/雨.png');
  assert.equal(resolveImagePath('\\art\\雨.png', shared), '//team/files/art/雨.png');
  assert.equal(resolveImagePath('..\\..\\img.png', shared), '//team/files/img.png');
  assert.equal(resolveImagePath('//team/files/img.png', shared), '//team/files/img.png');
});

test('Unicode file URLs round-trip percent and hash characters without decoding twice', t => {
  const folder = mkdtempSync(join(tmpdir(), 'São Paulo & 台北 '));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const icon = join(folder, 'π # %2F.svg');
  writeFileSync(icon, 'original');
  const resolved = resolveImagePath(pathToFileURL(icon).href, join(folder, '图.d2'));
  assert.equal(readFileSync(resolved, 'utf8'), 'original');
});

test('relative assets follow POSIX symlinks before parent traversal', { skip: process.platform === 'win32' }, t => {
  const folder = mkdtempSync(join(tmpdir(), 'assets '));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'art', 'nested'), { recursive: true });
  symlinkSync(join(folder, 'art', 'nested'), join(folder, 'link'));
  writeFileSync(join(folder, 'art', 'logo.svg'), 'linked');
  writeFileSync(join(folder, 'logo.svg'), 'wrong');
  const resolved = resolveImagePath('link/../logo.svg', join(folder, '图.d2'));
  assert.equal(readFileSync(resolved, 'utf8'), 'linked');
});

test('remote or ambiguous references cannot be opened as local image files', () => {
  for (const icon of [
    'https://host/logo.png', 'data:image/png;base64,abc', 'file://host/a.png', 'file:////host/share/a.png',
    'file://localhost/%2Fhost/share/a.png', 'file:///%5Chost/share/a.png', '//host/share/a.png',
    '\\\\host\\share\\a.png', '/\\host/share/a.png', '\\\\?\\C:\\a.png', 'C:relative.png',
    'file:///C:/a.png?x', 'file:///C:/a.png#x', 'file:///C:/%00a.png', 'file:///a%zz.png',
    'file:///C:/bad%2Fname.png', 'file:///C:/bad%5Cname.png', 'icons/NUL.png', 'icons/a.png:stream',
  ]) assert.throws(() => resolveImagePath(icon, 'C:/diagram.d2'), undefined, icon);
  assert.throws(() => resolveImagePath('//team/other/a.png', '//team/files/diagram.d2'));
  assert.throws(() => resolveImagePath('\\art\\image.png', '/work/doc.d2'));
  assert.throws(() => resolveImagePath('icon.png', 'relative.d2'));
});

test('Save As rebases relative assets once across undo snapshots, leaving absolute and remote source text intact', async () => {
  const icons = ['.\\assets\\a.svg', './assets/a.svg', 'D:\\assets\\b.png', '\\\\host\\share\\c.png', 'file:///C:/d.png', 'https://host/e.png'];
  const source = icons.map((icon, i) => `n${i}.icon: ${JSON.stringify(icon)}\n`).join('');
  const from = '\\\\team\\files\\work\\board.d2', to = 'C:/out/copy.d2';
  const imports = [];
  const copies = await relocateDocumentImages([source, source], from, to, {
    async importFile(...args) {
      imports.push(args);
      return { icon: './copy.d2.assets/image.svg' };
    },
  });
  assert.deepEqual(imports, [['//team/files/work/assets/a.svg', to, from]]);
  for (const copy of copies) assert.deepEqual(imageReferences(copy), ['./copy.d2.assets/image.svg', './copy.d2.assets/image.svg', ...icons.slice(2)]);
});

test('drive and share recoveries use one token for both slash spellings while preserving old untitled edits', () => {
  sessionStorage.clear();
  const a = new DraftStore(sessionStorage), b = new DraftStore(sessionStorage);
  for (const file of ['C:\\work\\board.d2', '\\\\team\\files\\board.d2']) {
    const path = normalizePath(file);
    const saved = a.sync(null, file, 'first', 'disk', file);
    assert.equal(b.get(path).name, 'board.d2');
    assert.equal(b.get(file).path, path);
    assert.equal(b.get(file).base, 'disk');
    assert.ok(a.list().records.some(record => record.path === path));
    const newer = b.sync(b.get(path), path, 'second', 'disk', path);
    assert.equal(a.remove(saved), false);
    const recovered = a.sync(saved, file, 'conflicting', 'disk', file);
    assert.equal(recovered.path, null);
    assert.equal(a.get(recovered.id).originPath, path);
    assert.equal(a.get(file).source, 'second');
    assert.equal(b.remove(newer), true);
    assert.equal(a.get(file), null);
  }
  const legacy = 'C:\\work\\legacy.d2';
  sessionStorage.setItem(`untitled:${legacy}`, JSON.stringify({ id: legacy, name: 'Old', source: 'old edits' }));
  a.sync(null, legacy, 'new edits', 'disk', legacy);
  const old = b.list().records.find(draft => draft.name === 'Old');
  assert.equal(b.get(old.id).source, 'old edits');
  assert.equal(b.get(old.id).originPath, 'C:/work/legacy.d2');
  assert.equal(b.remove(b.get(old.id)), true);
  assert.equal(a.get(legacy).source, 'new edits');
});
