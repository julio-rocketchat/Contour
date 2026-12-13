"""Install the requested gallery package without replacing local changes."""
import argparse
import filecmp
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'contour/mods/d2-studio'))
from desktop import rename_new
from setup_runtime import app_home, prepare

GENERATED = {'gpui-kit.d.ts', 'jsconfig.json', '.DS_Store', '__pycache__'}


def identical(source, target):
    if target.is_symlink() or not target.is_dir():
        return False
    entries = filecmp.dircmp(source, target, ignore=list(GENERATED))
    return not (entries.left_only or entries.right_only or entries.common_funny) and all(
        not (target / name).is_symlink() and filecmp.cmp(source / name, target / name, shallow=False)
        for name in entries.common_files
    ) and all(identical(source / name, target / name) for name in entries.common_dirs)


def install(layout):
    home = app_home()
    package = ROOT / ('contour-layout' if layout else 'contour')
    source = package / 'mods/d2-studio'
    dest = home / 'mods/d2-studio'
    files = [Path('layouts/herdr-contour.' + ext) for ext in ('png', 'json')] if layout else []
    for command in ('herdr-app', 'd2'):
        if not shutil.which(command):
            raise ValueError(f'Install {command} and put it on PATH.')
    reuse = os.path.lexists(dest)
    if reuse and not identical(source, dest):
        raise ValueError(f'Different mod already present: {dest}. No files replaced.')
    for path in files:
        if os.path.lexists(home / path):
            raise ValueError(f'Already exists: {home / path}. No files replaced.')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=home, prefix='.contour-') as stage:
        # Herdr generates editor declarations on check. Never touch the checkout.
        copy = Path(stage) / dest.name
        shutil.copytree(source, copy, ignore=shutil.ignore_patterns(*GENERATED))
        subprocess.run(['herdr-app', 'check', str(copy)], check=True)
        prepare(home)
        if not reuse:
            for name in ('gpui-kit.d.ts', 'jsconfig.json'):
                (copy / name).unlink(missing_ok=True)
            rename_new(copy, dest)
        for path in files:
            (home / path).parent.mkdir(parents=True, exist_ok=True)
            staged = Path(stage) / path.name
            shutil.copyfile(package / path, staged)
            rename_new(staged, home / path)
    if layout:
        print('Switch when ready: herdr-app do layout.switch --name herdr-contour')
    print('In the Herdr command palette, choose Open Contour as a tab.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--layout', action='store_true', help='also install the terminal layout')
    try:
        install(parser.parse_args().layout)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f'Contour: {error}')
