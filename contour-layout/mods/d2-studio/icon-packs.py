#!/usr/bin/env python3
"""Offline icon-pack preparation. Stdout is a small descriptor, never the catalog."""
import contextlib
from collections import deque
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tempfile
import unicodedata
import zipfile

SCHEMA = 1
MAX_PACKS = 100
MAX_ICONS = 5000
MAX_LIBRARY_ICONS = 20000
MAX_ENTRIES = 10000
MAX_FILE = 16 * 1024 * 1024
MAX_SVG = 4 * 1024 * 1024
MAX_TOTAL = 256 * 1024 * 1024
MAX_ARCHIVE = 128 * 1024 * 1024
MAX_MANIFEST = 1024 * 1024
PAGE_BYTES = 384 * 1024
EXTENSIONS = {'.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.tif', '.tiff', '.heic', '.heif', '.bmp'}
ID = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$')
SHA = re.compile(r'^[a-fA-F0-9]{64}$')


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')


def atomic_json(path, value, limit=None):
    data = encoded(value)
    if limit is not None and len(data) > limit:
        raise ValueError('Metadata exceeds its size limit.')
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix='.write-', dir=str(path.parent))
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def read_json(path, limit=MAX_MANIFEST):
    with open(path, 'rb') as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError('Metadata is too large: ' + str(path.name))
    try:
        return json.loads(data.decode('utf-8'))
    except (UnicodeError, ValueError, RecursionError) as error:
        raise ValueError('Invalid JSON metadata: ' + str(path.name)) from error


def cached_json(path):
    try:
        return read_json(path)
    except (OSError, ValueError):
        return None


def text(value, field, default='', maximum=512):
    if value is None:
        value = default
    if not isinstance(value, str) or len(value) > maximum or any(ord(c) < 32 for c in value):
        raise ValueError('Invalid ' + field + '.')
    return value.strip()


def identifier(value, field):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError('Invalid ' + field + ': use 1-96 letters, digits, dots, underscores or hyphens.')
    return value


def relative(value):
    if not isinstance(value, str) or not value or len(value.encode('utf-8')) > 1024:
        raise ValueError('Invalid relative filename.')
    if '\\' in value or ':' in value or any(ord(c) < 32 for c in value):
        raise ValueError('Unsafe filename: ' + value[:160])
    parts = value.split('/')
    if os.name == 'nt' and any(part.endswith((' ', '.')) or Path(part).is_reserved() for part in parts):
        raise ValueError('Reserved Windows filename: ' + value[:160])
    if any(part in ('', '.', '..') or len(part.encode('utf-8')) > 255 for part in parts) or len(parts) > 32:
        raise ValueError('Unsafe filename: ' + value[:160])
    return str(PurePosixPath(value))


def digest_file(path):
    result = hashlib.sha256()
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(chunk)
    return result.hexdigest()


def pages(directory, prefix, items):
    paths, group, size = [], [], 2
    for item in items:
        item_size = len(encoded(item)) + 1
        if item_size > PAGE_BYTES:
            raise ValueError('An icon metadata record is too large.')
        if group and size + item_size > PAGE_BYTES:
            path = directory / ('%s-%04d.json' % (prefix, len(paths)))
            atomic_json(path, group, PAGE_BYTES)
            paths.append(str(path))
            group, size = [], 2
        group.append(item)
        size += item_size
    if group:
        path = directory / ('%s-%04d.json' % (prefix, len(paths)))
        atomic_json(path, group, PAGE_BYTES)
        paths.append(str(path))
    return paths


def valid_asset(asset, home):
    if not isinstance(asset, dict) or asset.get('mime') not in ('image/svg+xml', 'image/png'):
        return False
    if not isinstance(asset.get('width'), (int, float)) or not isinstance(asset.get('height'), (int, float)):
        return False
    if not 0 < asset['width'] <= 100000 or not 0 < asset['height'] <= 100000:
        return False
    try:
        for key in ('path', 'thumbnailPath'):
            part = relative(asset[key])
            if not part.startswith('data/d2-studio-images/') or not (home / part).is_file():
                return False
        return Path(asset['filePath']) == home / asset['path']
    except (KeyError, ValueError, TypeError):
        return False


class Backend:
    def __init__(self, home):
        self.home = Path(home).expanduser().resolve()
        self.mod = self.home / 'mods/d2-studio'
        self.media = self.mod / ('image-assets.swift' if sys.platform == 'darwin' else 'image_assets.py')
        self.media_hash = digest_file(self.media)
        self.root = self.home / 'data/d2-studio-icon-packs'
        self.root.mkdir(parents=True, exist_ok=True)
        self.registry_path = self.root / 'registry.json'
        self.catalog = read_json(self.mod / 'icon-catalog.json', 16 * 1024 * 1024)
        if not isinstance(self.catalog, dict) or self.catalog.get('version') != 1:
            raise ValueError('Unsupported built-in icon catalog.')
        self.revision = text(self.catalog.get('revision'), 'catalog revision', maximum=256)
        if not self.revision:
            raise ValueError('The built-in catalog needs a revision.')
        raw_packs = self.catalog.get('packs')
        if not isinstance(raw_packs, list) or not raw_packs or len(raw_packs) > MAX_PACKS:
            raise ValueError('Invalid built-in pack list.')
        self.builtin_ids = set()
        for pack in raw_packs:
            if not isinstance(pack, dict):
                raise ValueError('Invalid built-in pack metadata.')
            pack_id = identifier(pack.get('id'), 'built-in pack ID')
            if pack_id in self.builtin_ids:
                raise ValueError('Duplicate built-in pack ID.')
            self.builtin_ids.add(pack_id)
        self.registry = read_json(self.registry_path) if self.registry_path.exists() else {'version': SCHEMA, 'packs': []}
        if not isinstance(self.registry, dict) or self.registry.get('version') != SCHEMA or not isinstance(self.registry.get('packs'), list):
            raise ValueError('Invalid local icon-pack registry.')
        if len(self.registry['packs']) > MAX_PACKS:
            raise ValueError('Too many registered icon packs.')
        for entry in self.registry['packs']:
            identifier(entry.get('id'), 'registered pack ID')
            self.snapshot_path(entry.get('snapshot'))

    def snapshot_path(self, value):
        if not isinstance(value, str) or not re.fullmatch(r'prepared/[a-f0-9]{64}/index.json', value):
            raise ValueError('Invalid local pack metadata path.')
        return self.root / value

    def pack_metadata(self, raw, default_id, default_name, builtin=False):
        return {
            'id': identifier(raw.get('id', default_id), 'pack ID'),
            'name': text(raw.get('name'), 'pack name', default_name, 160) or default_name,
            'version': text(raw.get('version'), 'pack version', '1', 96),
            'source': text(raw.get('source'), 'pack source', '', 2048),
            'license': text(raw.get('license'), 'pack license', 'Not specified', 2048),
            'builtin': builtin,
        }

    def icons_metadata(self, raw_icons, pack, builtin=False):
        if not isinstance(raw_icons, list) or not raw_icons or len(raw_icons) > MAX_ICONS:
            raise ValueError('A pack must contain 1-%d icons.' % MAX_ICONS)
        result, seen = [], set()
        for raw in raw_icons:
            if not isinstance(raw, dict):
                raise ValueError('Invalid icon metadata.')
            file = self.icon_file(raw.get('file'), builtin)
            if Path(file).suffix.lower() not in EXTENSIONS:
                raise ValueError('Unsupported icon filename: ' + file)
            default_id = hashlib.sha256(file.encode('utf-8')).hexdigest()[:24]
            local_id = identifier(raw.get('id', default_id), 'icon ID')
            if local_id in seen:
                raise ValueError('Duplicate icon ID: ' + local_id)
            seen.add(local_id)
            tags = raw.get('tags', [])
            if not isinstance(tags, list) or len(tags) > 32:
                raise ValueError('Icon tags must contain at most 32 strings.')
            tags = [text(tag, 'icon tag', maximum=96) for tag in tags]
            variants = raw.get('variants', {})
            if not isinstance(variants, dict) or any(key not in ('light', 'dark') for key in variants):
                raise ValueError('Icon variants must contain only light and dark filenames.')
            variants = {key: self.icon_file(value, builtin) for key, value in variants.items()}
            if any(Path(value).suffix.lower() not in EXTENSIONS for value in variants.values()):
                raise ValueError('Unsupported variant filename: ' + file)
            if builtin and (not isinstance(raw.get('sha256'), str) or not SHA.fullmatch(raw['sha256'])):
                raise ValueError('A built-in icon needs a SHA-256 digest: ' + file)
            result.append({
                'id': pack['id'] + ':' + local_id,
                'name': text(raw.get('name'), 'icon name', inferred_name(file), 160) or inferred_name(file),
                'category': text(raw.get('category'), 'icon category', 'General', 160) or 'General',
                'tags': tags, 'packId': pack['id'], 'file': file, 'variants': variants,
                'expectedHash': raw.get('sha256', '').lower() if builtin else '',
            })
        return result

    def icon_file(self, value, builtin):
        path = relative(value)
        if builtin:
            for prefix in ('mods/d2-studio/icons/', 'icons/'):
                if path.startswith(prefix):
                    path = path[len(prefix):]
                    break
            path = relative(path)
        return path

    def prepare_assets(self, files, stage):
        assets, errors, pending = {}, {}, deque()
        media_revision = self.media_hash[:16]
        for file, value in files.items():
            path, sha = value
            cache = self.root / 'assets' / (media_revision + '-' + sha + '.json')
            if cache.exists():
                asset = cached_json(cache)
                if valid_asset(asset, self.home):
                    assets[file] = asset
                    continue
            pending.append((file, path, sha, cache))
        while pending:
            batch, size = [], 0
            while pending and len(batch) < 96 and (not batch or size + pending[0][1].stat().st_size <= 64 * 1024 * 1024):
                item = pending.popleft()
                batch.append(item)
                size += item[1].stat().st_size
            job = stage / 'media-job.json'
            atomic_json(job, {'files': [str(item[1]) for item in batch], 'thumbnail': True})
            program = ['swift'] if sys.platform == 'darwin' else [sys.executable, '-B', '-E', '-s', '-X', 'utf8']
            process = subprocess.run([*program, str(self.media), 'batch', str(job), '', str(self.home), 'data/d2-studio-images'], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
            if process.returncode:
                detail = process.stderr.decode('utf-8', 'replace').strip()[:4096]
                raise ValueError(detail or 'Could not prepare icon images.')
            if len(process.stdout) > 2 * 1024 * 1024:
                raise ValueError('Image helper returned too much metadata.')
            response = json.loads(process.stdout.decode('utf-8'))
            prepared = {item['file']: item['asset'] for item in response.get('assets', [])}
            failed = {item['file']: str(item.get('error', 'Invalid image.'))[:2048] for item in response.get('errors', [])}
            for file, path, sha, cache in batch:
                asset = prepared.get(str(path))
                if asset is not None and valid_asset(asset, self.home):
                    assets[file] = asset
                    atomic_json(cache, asset, PAGE_BYTES)
                else:
                    errors[file] = failed.get(str(path), 'Image helper did not produce a safe image and thumbnail.')
        return assets, errors

    def prepare(self, pack, icons, source, key=None, builtin=False):
        files, errors, skipped, warnings = {}, {}, [], []
        for icon in icons:
            for file in [icon['file']] + list(icon['variants'].values()):
                if file in files or file in errors:
                    continue
                path = source / file
                try:
                    if path.is_symlink() or not path.is_file() or source.resolve() not in path.resolve().parents:
                        raise ValueError('Missing file or unsafe symbolic link.')
                    size = path.stat().st_size
                    limit = MAX_SVG if path.suffix.lower() == '.svg' else MAX_FILE
                    if not 0 < size <= limit:
                        raise ValueError('Image must be nonempty and at most %d MiB.' % (limit // 1024 // 1024))
                    files[file] = (path, digest_file(path))
                except (OSError, ValueError) as error:
                    errors[file] = str(error)
            if builtin and icon['file'] in files and files[icon['file']][1] != icon['expectedHash']:
                raise ValueError('Built-in icon checksum mismatch: ' + icon['file'])
        if sum(path.stat().st_size for path, _ in files.values()) > MAX_TOTAL:
            raise ValueError('Pack images exceed 256 MiB.')
        if key is None:
            key = hashlib.sha256(encoded({'schema': SCHEMA, 'pack': pack, 'icons': icons, 'hashes': {file: sha for file, (_, sha) in files.items()}, 'errors': errors, 'media': self.media_hash})).hexdigest()
        destination = self.root / 'prepared' / key
        index_path = destination / 'index.json'
        if index_path.exists():
            cached = cached_json(index_path)
            if self.snapshot_valid(cached):
                return cached, index_path
        destination.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='.media-', dir=str(self.root)) as temporary:
            assets, failures = self.prepare_assets(files, Path(temporary))
        errors.update(failures)
        skipped = [{'file': file, 'error': error} for file, error in sorted(errors.items())]
        prepared_icons = []
        for icon in icons:
            file = icon['file']
            if file not in assets:
                continue
            record = {key: icon[key] for key in ('id', 'name', 'category', 'tags', 'packId')}
            record['asset'] = assets[file]
            variants = {}
            for appearance, variant in icon['variants'].items():
                if variant in assets:
                    variants[appearance] = assets[variant]
                else:
                    warnings.append(icon['name'] + ': ' + appearance + ' variant skipped; the default icon will be used.')
            if variants:
                record['variants'] = variants
            prepared_icons.append(record)
        if not prepared_icons:
            details = '; '.join(item['file'] + ': ' + item['error'] for item in skipped[:12])
            more = ' (+%d more invalid files)' % (len(skipped) - 12) if len(skipped) > 12 else ''
            raise ValueError('No valid icons were found. ' + details + more)
        prepared_icons.sort(key=lambda icon: (icon['name'].casefold(), icon['id']))
        snapshot = {'version': SCHEMA, 'pack': pack, 'count': len(prepared_icons), 'pages': pages(destination, 'icons', prepared_icons), 'skippedPages': pages(destination, 'skipped', skipped), 'warningPages': pages(destination, 'warnings', warnings)}
        atomic_json(index_path, snapshot, PAGE_BYTES)
        return snapshot, index_path

    def snapshot_valid(self, snapshot):
        try:
            if not isinstance(snapshot, dict) or snapshot.get('version') != SCHEMA:
                return False
            pack = snapshot['pack']
            identifier(pack['id'], 'cached pack ID')
            if not isinstance(pack.get('builtin'), bool) or self.pack_metadata(pack, pack['id'], pack['id'], pack['builtin']) != pack:
                return False
            if type(snapshot['count']) is not int or not 1 <= snapshot['count'] <= MAX_ICONS:
                return False
            seen = set()
            for key in ('pages', 'skippedPages', 'warningPages'):
                references = snapshot[key]
                if not isinstance(references, list) or len(references) > 2000:
                    return False
                for page in references:
                    path = Path(page)
                    if not path.is_absolute() or self.root not in path.resolve().parents or not path.is_file():
                        return False
                    records = read_json(path, PAGE_BYTES)
                    if not isinstance(records, list):
                        return False
                    for record in records:
                        if key == 'warningPages':
                            if not isinstance(record, str):
                                return False
                        elif key == 'skippedPages':
                            if not isinstance(record, dict) or not isinstance(record.get('file'), str) or not isinstance(record.get('error'), str):
                                return False
                        else:
                            if not isinstance(record, dict) or record.get('packId') != pack['id'] or not isinstance(record.get('id'), str) or record['id'] in seen:
                                return False
                            if not record['id'].startswith(pack['id'] + ':'):
                                return False
                            identifier(record['id'][len(pack['id']) + 1:], 'cached icon ID')
                            if not isinstance(record.get('name'), str) or not isinstance(record.get('category'), str) or not isinstance(record.get('tags'), list) or any(not isinstance(tag, str) for tag in record['tags']):
                                return False
                            if not text(record['name'], 'cached icon name', maximum=160) or not text(record['category'], 'cached icon category', maximum=160) or len(record['tags']) > 32:
                                return False
                            for tag in record['tags']:
                                text(tag, 'cached icon tag', maximum=96)
                            variants = record.get('variants', {})
                            if not isinstance(variants, dict) or any(key not in ('light', 'dark') for key in variants):
                                return False
                            if not valid_asset(record.get('asset'), self.home) or any(not valid_asset(asset, self.home) for asset in variants.values()):
                                return False
                            seen.add(record['id'])
            return len(seen) == snapshot['count']
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return False

    def builtins(self):
        key = hashlib.sha256(encoded({'revision': self.revision, 'schema': SCHEMA, 'media': self.media_hash})).hexdigest()
        cache = self.root / 'builtin' / key / 'index.json'
        if cache.exists():
            snapshots = cached_json(cache)
            if isinstance(snapshots, list) and len(snapshots) == len(self.builtin_ids) and all(self.snapshot_valid(snapshot) and snapshot['pack']['builtin'] for snapshot in snapshots) and {snapshot['pack']['id'] for snapshot in snapshots} == self.builtin_ids:
                return snapshots
        snapshots = []
        count = 0
        for raw in self.catalog['packs']:
            pack = self.pack_metadata(raw, raw['id'], raw['id'], True)
            icons = self.icons_metadata(raw.get('icons'), pack, True)
            count += len(icons)
            if count > MAX_LIBRARY_ICONS:
                raise ValueError('The built-in library exceeds 20,000 icons.')
            pack_key = hashlib.sha256((key + ':' + pack['id']).encode('utf-8')).hexdigest()
            snapshot, _ = self.prepare(pack, icons, self.mod / 'icons', pack_key, True)
            snapshots.append(snapshot)
        atomic_json(cache, snapshots, PAGE_BYTES)
        return snapshots

    def publish_library(self, builtins, registry=None):
        snapshots = list(builtins)
        for entry in (registry if registry is not None else self.registry)['packs']:
            if entry['id'] not in self.builtin_ids:
                snapshots.append(read_json(self.snapshot_path(entry['snapshot'])))
        if any(not self.snapshot_valid(snapshot) for snapshot in snapshots):
            raise ValueError('Cached icon-pack metadata or assets are missing or invalid. Reimport the affected custom pack before changing the library.')
        count = sum(snapshot['count'] for snapshot in snapshots)
        if count > MAX_LIBRARY_ICONS:
            raise ValueError('The icon library is limited to 20,000 icons.')
        descriptor = {'version': SCHEMA, 'revision': self.revision, 'packs': [snapshot['pack'] for snapshot in snapshots], 'pages': [page for snapshot in snapshots for page in snapshot['pages']], 'total': count}
        key = hashlib.sha256(encoded(descriptor)).hexdigest()
        path = self.root / 'libraries' / (key + '.json')
        atomic_json(path, descriptor, PAGE_BYTES)
        return str(path)

    def load(self):
        return {'indexPath': self.publish_library(self.builtins())}

    def import_pack(self, action, input_path):
        source_path = Path(input_path).expanduser()
        if not source_path.is_absolute() or source_path.is_symlink() or (os.name == 'nt' and source_path.is_junction()):
            raise ValueError('Choose an absolute local path, not a symbolic link.')
        if action == 'import-folder':
            validate_folder_source(source_path, self.home)
        builtins = self.builtins()
        with tempfile.TemporaryDirectory(prefix='.import-', dir=str(self.root)) as temporary:
            source = Path(temporary) / 'source'
            source.mkdir()
            if action == 'import-zip':
                names, warnings = copy_zip(source_path, source)
            else:
                names, warnings = copy_folder(source_path, source)
            manifest_path = source / 'pack.json'
            manifest = read_json(manifest_path) if manifest_path.exists() else {}
            if not isinstance(manifest, dict):
                raise ValueError('pack.json must contain an object.')
            origin = str(source_path.resolve())
            default_id = 'custom-' + hashlib.sha256(origin.encode('utf-8')).hexdigest()[:24]
            default_name = source_path.stem if action == 'import-zip' else source_path.name
            pack = self.pack_metadata(manifest, default_id, default_name or 'Custom icons')
            if pack['id'] in self.builtin_ids:
                raise ValueError('A custom pack cannot replace the built-in pack ' + pack['id'] + '.')
            if 'icons' in manifest:
                raw_icons = manifest['icons']
            else:
                raw_icons = [{'file': name, 'name': inferred_name(name), 'category': inferred_category(name)} for name in sorted(names) if Path(name).suffix.lower() in EXTENSIONS]
            icons = self.icons_metadata(raw_icons, pack)
            snapshot, snapshot_path = self.prepare(pack, icons, source)
            existing = [entry for entry in self.registry['packs'] if entry['id'] != pack['id']]
            if len(existing) + len(builtins) >= MAX_PACKS:
                raise ValueError('The library is limited to 100 packs.')
            if sum(item['count'] for item in builtins) + sum(read_json(self.snapshot_path(item['snapshot']))['count'] for item in existing) + snapshot['count'] > MAX_LIBRARY_ICONS:
                raise ValueError('The library is limited to 20,000 icons.')
            report_dir = snapshot_path.parent
            report = dict(snapshot)
            report['imported'] = snapshot['count']
            report['warningPages'] = list(snapshot['warningPages']) + pages(report_dir, 'import-warnings', warnings)
            report_path = report_dir / 'report.json'
            atomic_json(report_path, report, PAGE_BYTES)
            if not self.snapshot_valid(report):
                raise ValueError('The prepared import report or its assets are incomplete; the pack was not imported.')
            registry = {'version': SCHEMA, 'packs': existing + [{'id': pack['id'], 'snapshot': snapshot_path.relative_to(self.root).as_posix()}]}
            index_path = self.publish_library(builtins, registry)
            # The membership pointer is the sole commit point; invalid/empty packs never reach it.
            atomic_json(self.registry_path, registry, PAGE_BYTES)
            self.registry = registry
            return {'indexPath': index_path, 'reportPath': str(report_path)}

    def remove(self, pack_id):
        identifier(pack_id, 'pack ID')
        if pack_id in self.builtin_ids:
            raise ValueError('Built-in packs cannot be removed.')
        builtins = self.builtins()
        registry = {'version': SCHEMA, 'packs': [entry for entry in self.registry['packs'] if entry['id'] != pack_id]}
        index_path = self.publish_library(builtins, registry)
        atomic_json(self.registry_path, registry, PAGE_BYTES)
        self.registry = registry
        return {'indexPath': index_path}


def validate_folder_source(source, home):
    source = Path(source).expanduser()
    if not source.is_absolute() or source.is_symlink() or not source.is_dir() or (os.name == 'nt' and source.is_junction()):
        raise ValueError('Choose an absolute local icon folder, not a symbolic link.')
    source = source.resolve()
    for generated in (home / 'data/d2-studio-icon-packs', home / 'data/d2-studio-images'):
        generated = generated.resolve()
        if source == generated or source in generated.parents or generated in source.parents:
            raise ValueError('The icon folder must not overlap the app icon-pack or image-cache directories. Choose a separate folder so originals stay untouched.')


def inferred_name(file):
    value = Path(file).stem
    value = re.sub(r'([a-z0-9])([A-Z])', r'\1 \2', value)
    return re.sub(r'[_\-]+', ' ', value).strip()[:160] or 'Icon'


def inferred_category(file):
    parts = PurePosixPath(file).parts
    return re.sub(r'[_\-]+', ' ', parts[-2]).strip()[:160] if len(parts) > 1 else 'General'


def bounded_copy(stream, target, maximum):
    total = 0
    with open(target, 'xb') as output:
        while True:
            block = stream.read(min(1024 * 1024, maximum - total + 1))
            if not block:
                return total
            total += len(block)
            if total > maximum:
                raise ValueError('File exceeds the import size limit: ' + target.name)
            output.write(block)


def folder_entries(root):
    def fail(error):
        raise error

    if os.name == 'nt':
        for directory, directories, files in os.walk(root, onerror=fail):
            current = Path(directory).relative_to(root)
            yield current, directories, files, None
    else:
        # Descriptor-relative traversal prevents following a replaced directory.
        with contextlib.ExitStack() as stack:
            fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            stack.callback(os.close, fd)
            for directory, directories, files, parent in os.fwalk('.', dir_fd=fd, onerror=fail):
                yield Path(directory), directories, files, parent


def open_icon(root, file, parent):
    if parent is not None:
        return os.open(Path(file).name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    # Windows has no dir_fd or O_NOFOLLOW. Check the actual opened handle,
    # including parent junctions, before reading any image bytes.
    import ctypes
    import msvcrt
    from ctypes import wintypes
    path = root / file
    fd = os.open(path, os.O_RDONLY | os.O_BINARY)
    try:
        final_path = ctypes.windll.kernel32.GetFinalPathNameByHandleW
        final_path.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
        buf = ctypes.create_unicode_buffer(32768)
        length = final_path(msvcrt.get_osfhandle(fd), buf, len(buf), 0)
        actual = buf.value
        if actual.startswith('\\\\?\\UNC\\'):
            actual = '\\\\' + actual[8:]
        elif actual.startswith('\\\\?\\'):
            actual = actual[4:]
        if not 0 < length < len(buf) or Path(actual) != path:
            raise ValueError('Cannot verify local icon file: ' + file)
        return fd
    except BaseException:
        os.close(fd)
        raise


def copy_folder(root, destination):
    if not root.is_dir():
        raise ValueError('Choose a local icon-pack folder.')
    names, warnings, count, total = set(), [], 0, 0
    root = root.resolve()

    for current, directories, files, parent in folder_entries(root):
        if len(current.parts) > 32:
            raise ValueError('Icon folder nesting exceeds 32 levels.')
        count += len(directories) + len(files)
        if count > MAX_ENTRIES:
            raise ValueError('An icon pack may contain at most 10,000 filesystem entries.')
        for name in directories + files:
            file = relative((current / name).as_posix())
            info = os.stat(name, dir_fd=parent, follow_symlinks=False) if parent is not None else (root / file).lstat()
            if stat.S_ISLNK(info.st_mode) or (os.name == 'nt' and info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                raise ValueError('Folder symbolic links are not allowed: ' + file)
            if stat.S_ISDIR(info.st_mode):
                continue
            if not stat.S_ISREG(info.st_mode):
                raise ValueError('Only regular files are supported: ' + file)
        for name in sorted(files):
            file = (current / name).as_posix()
            suffix = Path(file).suffix.lower()
            if file != 'pack.json' and suffix not in EXTENSIONS:
                continue
            limit = MAX_MANIFEST if file == 'pack.json' else MAX_SVG if suffix == '.svg' else MAX_FILE
            with os.fdopen(open_icon(root, file, parent), 'rb') as stream:
                opened = os.fstat(stream.fileno())
                if not stat.S_ISREG(opened.st_mode):
                    raise ValueError('Only regular files are supported: ' + file)
                if opened.st_size > limit:
                    raise ValueError('File exceeds the import size limit: ' + file)
                if opened.st_size > MAX_TOTAL - total:
                    raise ValueError('Pack files exceed 256 MiB.')
                target = destination / file
                target.parent.mkdir(parents=True, exist_ok=True)
                total += bounded_copy(stream, target, min(limit, MAX_TOTAL - total))
            names.add(file)
    return names, warnings


def copy_zip(archive_path, destination):
    if not archive_path.is_file() or archive_path.stat().st_size > MAX_ARCHIVE:
        raise ValueError('ZIP archives must be local files no larger than 128 MiB.')
    names, warnings = set(), []
    with zipfile.ZipFile(archive_path) as archive:
        entries = archive.infolist()
        if len(entries) > MAX_ENTRIES:
            raise ValueError('A ZIP may contain at most 10,000 entries.')
        total, normalized, validated = 0, set(), []
        for entry in entries:
            file = relative(entry.filename[:-1] if entry.is_dir() else entry.filename)
            # ZIP preserves orig_filename before NUL truncation; never accept the truncated alias.
            if entry.orig_filename != entry.filename:
                raise ValueError('Unsafe ZIP filename.')
            folded = unicodedata.normalize('NFC', file).casefold()
            if folded in normalized:
                raise ValueError('Duplicate or colliding ZIP filename: ' + file)
            normalized.add(folded)
            mode = entry.external_attr >> 16
            kind = stat.S_IFMT(mode)
            if entry.flag_bits & 1:
                raise ValueError('Encrypted ZIP archives are not supported.')
            if kind not in (0, stat.S_IFREG, stat.S_IFDIR) or stat.S_ISLNK(mode):
                raise ValueError('ZIP links and special files are not allowed: ' + file)
            if (kind == stat.S_IFDIR) != entry.is_dir() and kind != 0:
                raise ValueError('Inconsistent ZIP entry type: ' + file)
            if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise ValueError('Unsupported ZIP compression: ' + file)
            if entry.file_size > MAX_FILE or entry.file_size < 0 or entry.compress_size < 0:
                raise ValueError('ZIP entry exceeds 16 MiB: ' + file)
            if entry.file_size > max(1, entry.compress_size) * 200:
                raise ValueError('ZIP compression ratio exceeds the safety limit: ' + file)
            total += entry.file_size
            if total > MAX_TOTAL:
                raise ValueError('Expanded ZIP files exceed 256 MiB.')
            validated.append((entry, file))
        # Do not extract anything until every archive entry has passed validation.
        for entry, file in validated:
            if entry.is_dir():
                continue
            suffix = Path(file).suffix.lower()
            if file != 'pack.json' and suffix not in EXTENSIONS:
                continue
            limit = MAX_MANIFEST if file == 'pack.json' else MAX_SVG if suffix == '.svg' else MAX_FILE
            if entry.file_size > limit:
                raise ValueError('File exceeds the import size limit: ' + file)
            target = destination / file
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(entry) as stream:
                actual = bounded_copy(stream, target, limit)
            if actual != entry.file_size:
                raise ValueError('ZIP entry size mismatch: ' + file)
            names.add(file)
    return names, warnings


def main():
    if len(sys.argv) not in (3, 4) or sys.argv[1] not in ('load', 'import-folder', 'import-zip', 'remove'):
        raise ValueError('Usage: icon-packs.py load APP_HOME | import-folder|import-zip|remove APP_HOME PATH_OR_ID')
    action, home = sys.argv[1:3]
    if action != 'load' and len(sys.argv) != 4:
        raise ValueError('A local pack path or pack ID is required.')
    root = Path(home).expanduser().resolve() / 'data/d2-studio-icon-packs'
    if action == 'import-folder':
        validate_folder_source(Path(sys.argv[3]), Path(home).expanduser().resolve())
    root.mkdir(parents=True, exist_ok=True)
    with open(root / '.registry.lock', 'a') as lock:
        if os.name == 'nt':
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        backend = Backend(home)
        if action == 'load':
            result = backend.load()
        elif action == 'remove':
            result = backend.remove(sys.argv[3])
        else:
            result = backend.import_pack(action, sys.argv[3])
        result['home'] = str(backend.home)
    print(json.dumps(result, ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(str(error)[:16384] or type(error).__name__, file=sys.stderr)
        sys.exit(1)
