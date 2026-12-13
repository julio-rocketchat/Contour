"""Prepare private preview assets or publish portable copies, never edit originals."""
import filecmp
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


CACHE = 'data/d2-studio-images'
FLAGS = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0


def convert(files, home, folder, *, rasterize=False):
    # Use the same validators, decoders and content-addressed cache as Canvas.
    script = Path(__file__).parent
    command = (['swift', script / 'image-assets.swift'] if sys.platform == 'darwin' else
               [sys.executable, '-B', '-E', '-s', '-X', 'utf8', script / 'image_assets.py'])
    job = folder / 'images.json'
    job.write_text(json.dumps({'files': files, 'rasterize': rasterize}, ensure_ascii=False), encoding='utf-8')
    result = subprocess.run([*command, 'batch', job, '', home, CACHE], capture_output=True,
                            timeout=45, creationflags=FLAGS)
    if result.returncode:
        raise ValueError(result.stderr.decode('utf-8', 'replace').strip() or 'Image preparation failed.')
    return json.loads(result.stdout)


def incompatible(executable, cache, names):
    # Only generated cache filenames reach the probe. D2 validate doesn't build
    # the raster scene; exercise the same importer as Split, not the SVG writer.
    source = ''.join(f'n{i}: {{icon: "./{name}"; width: 64; height: 64}}\n' for i, name in enumerate(names))
    result = subprocess.run([executable, '--layout=dagre', '--stdout-format=png', '--scale=0.25', '-', '-'],
                            input=source.encode(), cwd=cache, timeout=15, creationflags=FLAGS,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if not result.returncode:
        return
    message = result.stderr.decode('utf-8', 'replace').strip()
    if 'SVG asset' not in message and 'd2svgimport' not in message:
        raise ValueError(message or 'D2 could not check the diagram icons.')
    if len(names) == 1:
        yield names[0]
        return
    # Isolate failures without depending on D2's formatting of shape names or paths.
    middle = len(names) // 2
    yield from incompatible(executable, cache, names[:middle])
    yield from incompatible(executable, cache, names[middle:])


def publish(asset, diagram):
    source = Path(asset['filePath'])
    folder = Path(diagram + '.assets')
    if folder.is_symlink():
        raise ValueError('The diagram asset folder must not be a symbolic link.')
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / source.name
    if not os.path.lexists(target):
        # Do not hard-link the shared cache to user-editable files.
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            staged = Path(temp) / source.name
            shutil.copyfile(source, staged)
            try:
                # Windows rename is exclusive, including on volumes without hard links.
                if os.name == 'nt':
                    os.rename(staged, target)
                else:
                    os.link(staged, target)
            except FileExistsError:
                pass
            else:
                return f'./{folder.name}/{source.name}'
    if target.is_symlink() or not target.is_file() or not filecmp.cmp(source, target, shallow=False):
        raise ValueError(f'An image asset already exists with unexpected contents: {target}')
    return f'./{folder.name}/{source.name}'


def prepare(job, home, diagram, mode, d2):
    files = json.loads(Path(job).read_bytes())
    if mode not in ('preview', 'repair', 'copy') or not isinstance(files, list):
        raise ValueError('Invalid D2 image request.')
    cache = Path(home) / CACHE
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        batch = convert(files, home, folder)
        assets = {entry['file']: entry['asset'] for entry in batch['assets']}
        errors = {entry['file']: entry['error'] for entry in batch['errors']}
        vectors = {}
        for file, asset in assets.items():
            if asset['mime'] == 'image/svg+xml':
                vectors.setdefault(Path(asset['filePath']).name, []).append(file)
        if vectors:
            executable = d2()
            names = list(vectors)
            failed = [name for start in range(0, len(names), 32)
                      for name in incompatible(executable, cache, names[start:start + 32])]
            if failed:
                raster = convert([str(cache / name) for name in failed], home, folder, rasterize=True)
                for entry in raster['assets']:
                    for file in vectors[Path(entry['file']).name]:
                        assets[file] = dict(entry['asset'], rasterized=True)
                for entry in raster['errors']:
                    for file in vectors[Path(entry['file']).name]:
                        errors[file] = entry['error']
                        del assets[file]
    if mode != 'preview' and not errors:
        for asset in assets.values():
            if mode == 'copy' or asset.get('normalized') or asset.get('rasterized'):
                asset['icon'] = publish(asset, diagram)
    return [{'error': errors[file]} if file in errors else assets[file] for file in files]
