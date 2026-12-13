"""Capture the real Herdr canvas under an isolated local profile, never a user's tab."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from PIL import Image, ImageChops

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
        if name == 'split' and not any((home / 'data').glob('d2-preview-*.png')):
            continue
        app('shot', target)
        with Image.open(target) as shot:
            # Require visible diagram nodes, not just a successful window launch.
            region = shot.crop((shot.width // 2, shot.height // 6, shot.width, shot.height * 5 // 6)) if name == 'split' else shot
            colors = region.convert('RGB').getcolors(100000)
            if name == 'split' and not any(rgb == (37, 39, 72) and n >= 40 for n, rgb in colors or []):
                continue
            area = sum(count for count, rgb in colors or [] if max(abs(a-b) for a,b in zip(color,rgb)) <= 2)
            if area > (400 if name == 'canvas' else shot.width * shot.height // 6):
                print(name, shot.size, flush=True)
                return
    raise RuntimeError(f'{name} did not render: {status.get("layout")}, {status.get("overlays")}')


def check_live():
    def live(*args, fail=False):
        result = subprocess.run(['node', home / 'mods/d2-studio/contour.mjs', 'live', *args],
                                capture_output=True, timeout=50)
        if fail:
            assert result.returncode == 1, result.stdout
            return json.loads(result.stderr)['error']
        assert not result.returncode, result.stderr
        return json.loads(result.stdout)

    def wait_for(condition):
        deadline = time.monotonic() + 10
        while not condition():
            if time.monotonic() > deadline:
                raise RuntimeError(f'Live state did not settle: {app("status").stdout}')
            time.sleep(.1)

    original = fixture.read_bytes()
    app('do', 'd2-studio.live')
    wait_for(lambda: list(home.glob('contour-live-*')))
    state = live('inspect', '--source')
    assert state['viewport']['zoom'] > 0 and state['source'] == original.decode()
    live('select', '--id', 'compile', '--fit')
    selected = live('inspect', '--selection')
    assert selected['selection'] == ['compile'] and selected['nodes'][0]['label'] == 'Build'
    preview = profile / 'selection.png'
    live('render', '--selection', '-o', preview)
    with Image.open(preview) as tile:
        assert tile.width > tile.height and tile.convert('RGB').getcolors(100000)
        assert tile.convert('RGB').getpixel((tile.width // 4, tile.height // 3)) == (37, 39, 72)
    ops = json.dumps([{'op': 'add', 'id': 'cache', 'near': 'compile', 'label': 'Cache'},
                      {'op': 'connect', 'from': 'compile', 'to': 'cache', 'label': 'Store'}])
    proposal = ['propose', '--ops', ops, '--revision', state['revision'], '--title', 'Cache build artifacts']
    assert live(*proposal)['pending']
    assert live('inspect', '--source')['source'] == state['source'] and fixture.read_bytes() == original
    app('shot', output / 'review.png')
    app('do', 'd2-studio.review-discard')
    assert live('inspect', '--source')['source'] == state['source']
    assert live(*proposal)['pending']
    app('do', 'd2-studio.review-accept')
    wait_for(lambda: not live('inspect')['pending'])
    changed = live('inspect')
    assert changed['counts'] == {key: n + 1 for key, n in state['counts'].items()}
    assert 'changed' in live(*proposal, fail=True)
    app('do', 'd2-studio.undo')
    restored = live('inspect', '--source')
    assert restored['source'] == state['source'] and restored['selection'] == ['compile']
    wait_for(lambda: fixture.read_bytes() == original)
    app('do', 'd2-studio.live')
    wait_for(lambda: not list(home.glob('contour-live-*')))
    app('do', 'd2-studio.fit')
    print('Live selection, discard, apply, stale revision, one-step undo and disconnect passed.', flush=True)


version = app('--version').stdout.decode('utf-8').strip().split()[-1]
(home / 'update-notes.json').write_text(json.dumps({'last_run': version, 'presented': []}), encoding='utf-8')
process = subprocess.Popen(['herdr-app'], env=env, cwd=profile)
try:
    until = time.monotonic() + 25
    while app('status', check=False).returncode:
        if process.poll() is not None or time.monotonic() >= until:
            raise RuntimeError('No Herdr window in this desktop session.')
        time.sleep(.25)
    capture('canvas', (37, 39, 72))
    check_live()
    app('do', 'd2-studio.light')
    capture('paper', (247, 247, 245))
    app('do', 'd2-studio.dark')
    capture('obsidian', (16, 17, 19))
    app('do', 'd2-studio.split')
    capture('split', (255, 255, 255))
    if os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and sys.platform != 'darwin':
        # Never change a developer's clipboard. Exercise the real OS on disposable runners.
        original = output / 'canvas.png'

        def verify_paste(kind):
            asset = json.loads(subprocess.check_output([sys.executable, '-B', home / 'mods/d2-studio/clipboard_image.py',
                                                        home, fixture], env=env))
            with Image.open(original) as before, Image.open(asset['filePath']) as after:
                assert before.size == after.size
                diff = ImageChops.difference(after.convert('RGB'), before.convert('RGB'))
                if diff.getbbox():
                    after.save(output / 'pasted.png')
                    raise AssertionError(f'Clipboard pixel mismatch: {diff.getbbox()}, {diff.getextrema()}')
                print('Native image clipboard:', kind, after.size, flush=True)

        if sys.platform == 'win32':
            def powershell(command):
                subprocess.run(['powershell.exe', '-NoProfile', '-STA', '-Command',
                                "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; " + command],
                               env=dict(env, CONTOUR_SHOT=str(original)), check=True)

            powershell('$image=[Drawing.Image]::FromFile($env:CONTOUR_SHOT); '
                       '[Windows.Forms.Clipboard]::SetImage($image); $image.Dispose()')
            verify_paste('bitmap')
            powershell('$stream=[IO.MemoryStream]::new([IO.File]::ReadAllBytes($env:CONTOUR_SHOT)); '
                       '[Windows.Forms.Clipboard]::SetData("PNG",$stream); $stream.Dispose()')
        else:
            subprocess.run(['xclip', '-selection', 'clipboard', '-t', 'image/png', '-i', original], check=True)
        verify_paste('PNG')
finally:
    if process.poll() is None:
        app('do', 'window.close', check=False)
        try:
            process.wait(timeout=6)
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait(timeout=5)
    subprocess.run(['herdr-core', 'server', 'stop'], env=env, cwd=profile, timeout=10)

# The screenshot command must be able to start and clean up its own desktop.
cover = profile / 'cover.png'
subprocess.run(['node', home / 'mods/d2-studio/contour.mjs', 'capture', fixture,
                '--theme', 'midnight', '--scale', '2', '-o', cover], check=True, timeout=120)
with Image.open(cover) as shot:
    assert shot.size == (2592, 1416)
    colors = shot.convert('RGB').getcolors(100000) or []
    assert any(color == (37, 39, 72) and count > 400 for count, color in colors)
shutil.copyfile(cover, output / 'cover.png')
