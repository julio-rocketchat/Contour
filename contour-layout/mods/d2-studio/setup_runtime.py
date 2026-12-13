"""Prepare private media dependencies without altering the system Python."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import venv


def app_home():
    config = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config')
    home = Path(os.environ.get('HERDR_APP_HOME') or config / 'herdr-app')
    if not home.is_absolute():
        raise ValueError('HERDR_APP_HOME must be absolute.')
    return home


def prepare(home):
    if sys.platform == 'darwin':
        if not shutil.which('swift') or not shutil.which('python3'):
            raise ValueError('Install Apple Command Line Tools: xcode-select --install')
        return
    if sys.platform not in ('linux', 'win32') or sys.version_info[:2] != (3, 12):
        raise ValueError('Linux and Windows require Python 3.12 with venv and pip.')
    if sys.platform == 'linux':
        wayland = os.environ.get('WAYLAND_DISPLAY') or os.environ.get('WAYLAND_SOCKET')
        clipboard = 'wl-paste' if wayland else 'xclip'
        if not shutil.which(clipboard):
            print('For image paste, install ' + ('wl-clipboard' if clipboard == 'wl-paste' else clipboard), file=sys.stderr)
    runtime = home / 'contour-runtime'
    python = runtime / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    requirements = Path(__file__).with_name('requirements.txt')
    marker = runtime / '.contour-requirements'
    created = not os.path.lexists(runtime)
    if created:
        runtime.mkdir(parents=True)
    elif runtime.is_symlink() or runtime.is_junction() or not marker.is_file():
        raise ValueError(f'Cannot replace an existing environment: {runtime}')
    install = created or marker.read_bytes() != requirements.read_bytes()
    try:
        if created:
            venv.create(runtime, with_pip=True)
        if install:
            subprocess.run([python, '-I', '-m', 'pip', '--disable-pip-version-check', 'install',
                            '--only-binary=:all:', '--require-hashes', '-r', requirements], check=True)
        subprocess.run([python, '-I', '-c', 'import PIL.Image, pillow_heif, defusedxml, resvg_py, skia'], check=True)
        if install:
            shutil.copyfile(requirements, marker)
    except (OSError, ValueError, subprocess.SubprocessError, KeyboardInterrupt):
        if created:
            shutil.rmtree(runtime)
        raise


if __name__ == '__main__':
    try:
        prepare(app_home())
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f'Contour runtime: {error}')
