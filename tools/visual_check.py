"""Capture the real Herdr canvas under an isolated local profile, never a user's tab."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from PIL import Image

home = Path(os.environ['HERDR_APP_HOME'])
output = Path(sys.argv[1]).resolve()
output.mkdir(exist_ok=True, parents=True)
profile = home.parent / 'u'
profile.mkdir()
env = dict(os.environ, HOME=str(profile), USERPROFILE=str(profile), XDG_CONFIG_HOME=str(profile / '.config'),
           XDG_DATA_HOME=str(profile / 'data'), XDG_STATE_HOME=str(profile / 'state'),
           HC_SESSION=home.parent.name)
fixture = profile / 'Delivery.d2'
shutil.copyfile(Path(__file__).resolve().parents[1] / 'examples/canvas/delivery.d2', fixture)
layout = {'id': 'surface', 'type': 'block', 'titlebar': 'none',
          'content': {'mod': 'd2-studio', 'props': {'path': str(fixture), 'transient': True}}}
(home / 'layouts/proof.json').write_text(json.dumps(layout), encoding='utf-8')
(home / 'shared.json').write_text(json.dumps({'layout': 'proof', 'frame.welcomed': 'skipped'}), encoding='utf-8')


def app(*args, check=True):
    return subprocess.run(['herdr-app', *args], env=env, cwd=profile, capture_output=True,
                          timeout=10, check=check)


def capture(name, color):
    target = output / (name + '.png')
    until = time.monotonic() + 18
    while time.monotonic() < until:
        time.sleep(0.35)
        status = json.loads(app('status').stdout)
        if status['errors']:
            raise RuntimeError(status['errors'])
        app('shot', target)
        with Image.open(target) as shot:
            # Require visible diagram nodes, not just a successful window launch.
            colors = shot.convert('RGB').getcolors(100000)
            area = sum(count for count, rgb in colors or [] if max(abs(a-b) for a,b in zip(color,rgb)) <= 2)
            if area > (400 if name == 'canvas' else shot.width * shot.height // 6):
                print(name, shot.size, flush=True)
                return
    raise RuntimeError(f'{name} did not render: {status.get("layout")}, {status.get("overlays")}')


process = subprocess.Popen(['herdr-app'], env=env, cwd=profile)
try:
    until = time.monotonic() + 25
    while app('status', check=False).returncode:
        if process.poll() is not None or time.monotonic() >= until:
            raise RuntimeError('No Herdr window in this desktop session.')
        time.sleep(.25)
    capture('canvas', (37, 39, 72))
    app('do', 'd2-studio.light')
    capture('paper', (247, 247, 245))
    app('do', 'd2-studio.dark')
    capture('obsidian', (16, 17, 19))
    app('do', 'd2-studio.split')
    capture('split', (255, 255, 255))
    assert any((home / 'data').glob('d2-preview-*.png')), 'D2 did not produce the preview'
finally:
    if process.poll() is None:
        app('do', 'window.close', check=False)
        try:
            process.wait(timeout=6)
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait(timeout=5)
    subprocess.run(['herdr-core', 'server', 'stop'], env=env, cwd=profile, timeout=10)
