"""Local commands that require file descriptors or an exclusive rename."""
import ctypes
import os
from pathlib import Path
import shutil
import subprocess
import sys
import re
import secrets
import json


def rename_new(source, target):
    if sys.platform == 'win32':
        os.rename(source, target)  # On Windows this refuses an existing destination.
    elif sys.platform == 'linux':
        libc = ctypes.CDLL(None, use_errno=True)
        # AT_FDCWD, RENAME_NOREPLACE: never race an exists() check against rename().
        if libc.renameat2(-100, os.fsencode(source), -100, os.fsencode(target), 1):
            code = ctypes.get_errno()
            raise OSError(code, os.strerror(code), target)
    else:
        subprocess.run(['swift', str(Path(__file__).with_name('rename-file.swift')), source, target], check=True)


def d2_executable():
    # A Windows .cmd shim would pass the document's filenames through cmd.exe.
    executable = shutil.which('d2.exe' if os.name == 'nt' else 'd2')
    if not executable and sys.platform == 'darwin':
        # Finder-launched apps often lack the Homebrew directories in PATH.
        executable = shutil.which('d2', path='/opt/homebrew/bin:/usr/local/bin')
    if not executable:
        raise ValueError('Install the D2 CLI and restart Herdr with d2 on PATH.')
    return os.path.abspath(executable)


def run_d2(source, directory, seconds, create, *args):
    executable = d2_executable()
    if create == 'draft':
        Path(directory).mkdir(parents=True, exist_ok=True)
    # Preserve the document directory for relative D2 imports, not for tool lookup.
    with open(source, 'rb') as stream:
        try:
            return subprocess.run([executable, *args], cwd=directory,
                                  stdin=stream, timeout=float(seconds),
                                  creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0).returncode
        except subprocess.TimeoutExpired as error:
            raise TimeoutError(f'D2 timed out after {seconds} seconds.') from error


if __name__ == '__main__':
    try:
        action, *args = sys.argv[1:]
        if action in ('live-start', 'labels-start'):
            token = secrets.token_hex(8)
            (Path(args[0]) / ('contour-' + action.split('-')[0] + '-' + token)).mkdir(mode=0o700)
            print(token)
        elif action in ('live-stop', 'labels-stop'):
            home, token = args
            if not re.fullmatch('[a-f0-9]{16}', token):
                raise ValueError('Invalid session.')
            folder = Path(home) / ('contour-' + action.split('-')[0] + '-' + token)
            if folder.exists():
                shutil.rmtree(folder)
        elif action == 'remove':
            Path(args[0]).unlink(missing_ok=True)
        elif action == 'rename':
            rename_new(*args)
        elif action == 'd2':
            sys.exit(run_d2(*args))
        elif action == 'd2-images':
            from d2_images import prepare
            print(json.dumps(prepare(*args, d2_executable), ensure_ascii=False))
        else:
            raise ValueError('Unknown desktop operation.')
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print('That name already exists.' if isinstance(error, FileExistsError) else str(error), file=sys.stderr)
        sys.exit(1)
