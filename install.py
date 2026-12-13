"""Install the requested gallery package without replacing local changes."""
import argparse
import filecmp
import os
from pathlib import Path
import shutil
import shlex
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


def cli_launcher(mod, directory):
    if not shutil.which('node') or int(subprocess.check_output(
            ['node', '-p', 'process.versions.node.split(".")[0]'], text=True).strip()) < 24:
        raise ValueError('The optional contour CLI requires Node.js 24 or newer on PATH.')
    script = mod / 'contour.mjs'
    if os.name == 'nt':
        path = directory / 'contour.cmd'
        # cmd.exe reads batch files in the console code page. Keep the launcher
        # ASCII without changing that code page, even under a Unicode user profile.
        # With -e, the first argument after -- takes the script's place in argv.
        uri = script.as_uri().replace('%', '%%')
        command = f'@echo off\r\nsetlocal DisableDelayedExpansion\r\nnode --input-type=module -e "import \'{uri}\'" -- contour %*\r\n'
    else:
        path = directory / 'contour'
        command = '#!/bin/sh\nexec node ' + shlex.quote(str(script)) + ' "$@"\n'
    content = command.encode('utf-8')
    if os.path.lexists(path) and (path.is_symlink() or not path.is_file() or path.read_bytes() != content):
        raise ValueError(f'Another launcher already exists: {path}. Choose a different --bin-dir.')
    return path, content


def install(layout, cli=False, bin_dir=None):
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
    if cli:
        launcher, content = cli_launcher(dest, bin_dir.resolve() if bin_dir else Path.home() / '.local/bin')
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
    if cli:
        launcher.parent.mkdir(parents=True, exist_ok=True)
        if not launcher.exists():
            with launcher.open('xb') as stream:
                stream.write(content)
        launcher.chmod(0o755)
        print(f'CLI: {launcher}. Add {launcher.parent} to PATH and run contour --help.')
    if layout:
        print('Switch when ready: herdr-app do layout.switch --name herdr-contour')
    print('In the Herdr command palette, choose Open Contour as a tab.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--layout', action='store_true', help='also install the terminal layout')
    parser.add_argument('--cli', action='store_true', help='install the optional contour command for Node.js 24+')
    parser.add_argument('--bin-dir', type=Path, help='launcher directory for --cli (default: ~/.local/bin)')
    try:
        args = parser.parse_args()
        if args.bin_dir and not args.cli:
            parser.error('--bin-dir requires --cli')
        install(args.layout, args.cli, args.bin_dir)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f'Contour: {error}')
