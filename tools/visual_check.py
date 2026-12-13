"""Capture the real Herdr canvas under an isolated local profile, never a user's tab."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from PIL import Image, ImageChops

# Require the disposable installation from desktop_check, never an ambient
# HERDR_APP_HOME inherited from the developer's running desktop.
home = Path(sys.argv[2])
output = Path(sys.argv[1]).resolve()
output.mkdir(exist_ok=True, parents=True)
profile = home.parent / 'u'
profile.mkdir()
env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('HC_', 'HERDR_'))}
env.update(HERDR_APP_HOME=str(home), HERDR_APP_NO_UPDATE='1', HERDR_TELEMETRY='0', HC_SESSION=home.parent.name,
           HOME=str(profile), USERPROFILE=str(profile), APPDATA=str(profile / 'roaming'), LOCALAPPDATA=str(profile / 'local'),
           XDG_CONFIG_HOME=str(profile / '.config'), XDG_CACHE_HOME=str(profile / 'cache'),
           XDG_DATA_HOME=str(profile / 'data'), XDG_STATE_HOME=str(profile / 'state'))
fixture = profile / 'Delivery & 配送.d2'
shutil.copyfile(Path(__file__).resolve().parents[1] / 'examples/canvas/delivery.d2', fixture)
# Old drawings may reference SVGs that validate as D2 but fail scene import.
legacy = profile / 'legacy.svg'
legacy.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48">'
                  '<style>svg {enable-background:new 0 0 48 48}</style>'
                  '<circle cx="24" cy="24" r="20" fill="#ed7916"/></svg>', encoding='utf-8')
with fixture.open('a', encoding='utf-8') as stream:
    stream.write('\ntest.icon: "./legacy.svg"\n')
layout = {'id': 'surface', 'type': 'block', 'titlebar': 'none',
          'content': {'mod': 'd2-studio', 'props': {'path': str(fixture), 'transient': True}}}
with (home / 'layouts/proof.json').open('x', encoding='utf-8') as stream:
    json.dump(layout, stream)
with (home / 'shared.json').open('x', encoding='utf-8') as stream:
    json.dump({'layout': 'proof', 'frame.welcomed': 'skipped'}, stream)


def app(*args, check=True):
    return subprocess.run(['herdr-app', *args], env=env, cwd=profile, capture_output=True,
                          timeout=10, check=check)


def capture(name, color):
    target = output / (name + '.png')
    # Split includes a cold D2 PNG render, which can take up to 30 seconds.
    until = time.monotonic() + (40 if name == 'split' else 18)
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
                                env=env, cwd=profile, capture_output=True, timeout=50)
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
    assert Path(state['path']).samefile(fixture)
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
    candidate = output / 'candidate.png'
    proposed = live('preview', '--ops', ops, '--revision', state['revision'], '-o', candidate)
    assert proposed['changed'] and proposed['revision'] == state['revision']
    assert any('legacy.svg' in notice for notice in proposed['imageNotices'])
    with Image.open(candidate) as image:
        assert image.format == 'PNG' and image.width == proposed['preview']['width']
    untouched = live('inspect', '--source')
    assert not untouched['pending'] and untouched['source'] == state['source'] and fixture.read_bytes() == original
    assert untouched['selection'] == ['compile'] and untouched['revision'] == state['revision']
    review = live(*proposal)
    assert review['pending'] and review['imageNotices'] == proposed['imageNotices']
    blocked = profile / 'blocked.png'
    assert 'pending' in live('preview', '--ops', ops, '--revision', state['revision'], '-o', blocked, fail=True)
    assert not blocked.exists()
    assert live('inspect', '--source')['source'] == state['source'] and fixture.read_bytes() == original
    app('shot', output / 'review.png')
    app('do', 'd2-studio.review-discard')
    wait_for(lambda: not live('inspect')['pending'])
    assert live('inspect', '--source')['source'] == state['source']
    assert live(*proposal)['pending']
    app('do', 'd2-studio.review-accept')
    wait_for(lambda: not live('inspect')['pending'])
    changed = live('inspect')
    assert changed['counts'] == {key: n + 1 for key, n in state['counts'].items()}
    assert './legacy.svg' not in live('inspect', '--source')['source']
    assert 'changed' in live(*proposal, fail=True)
    assert 'changed' in live('preview', '--ops', ops, '--revision', state['revision'], '-o', blocked, fail=True)
    assert not blocked.exists()
    app('do', 'd2-studio.undo')
    wait_for(lambda: live('inspect')['revision'] != changed['revision'])
    restored = live('inspect', '--source')
    assert restored['source'] == state['source'] and restored['selection'] == ['compile']
    wait_for(lambda: fixture.read_bytes() == original)

    # A large proposal must reach one review without interrupting Herdr's
    # listener. Test the real embedded runtime, not just Node's D2 compiler.
    batch = []
    for group, left in [('first', 80), ('second', 2520)]:
        batch.append(dict(op='add', id=group, x=left, y=1200, width=2280, height=1320))
        for i in range(90):
            batch.append(dict(op='add', id=f'{group}.service{i}', x=left + 60 + (i % 10) * 220,
                              y=1280 + (i // 10) * 135, width=160, height=80))
        for i in range(0, 60, 2):
            batch.append({'op':'connect', 'from':f'{group}.service{i}', 'to':f'{group}.service{i+1}'})
    changes = profile / 'two-diagrams.json'
    changes.write_text(json.dumps(batch), encoding='utf-8')
    review = live('propose', '--ops', '@' + str(changes), '--revision', restored['revision'], '--title', 'Two diagrams')
    assert review['pending'] and review['changed']
    during = live('inspect', '--source')
    assert during['pending'] == 'Two diagrams' and during['source'] == state['source']
    app('do', 'd2-studio.review-discard')
    wait_for(lambda: not live('inspect')['pending'])
    assert live('inspect')['revision'] == restored['revision'] and fixture.read_bytes() == original
    app('do', 'd2-studio.live')
    wait_for(lambda: not list(home.glob('contour-live-*')))
    app('do', 'd2-studio.fit')
    print('Live selection, discard, apply, stale revision, one-step undo, multi-diagram review and disconnect passed.', flush=True)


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
    assert b'./legacy.svg' in fixture.read_bytes() and b'enable-background' in legacy.read_bytes()
    if os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted':
        # Never change a developer's clipboard. Exercise the real OS on disposable runners.
        original = output / 'canvas.png'

        def verify_paste(kind):
            mod = home / 'mods/d2-studio'
            reader = (['swift', mod / 'clipboard-image.swift'] if sys.platform == 'darwin' else
                      [sys.executable, '-B', '-E', '-s', '-X', 'utf8', mod / 'clipboard_image.py'])
            asset = json.loads(subprocess.check_output([*reader, home, fixture], env=env, timeout=60))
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
                               env=dict(env, CONTOUR_SHOT=str(original)), check=True, timeout=15)

            powershell('$image=[Drawing.Image]::FromFile($env:CONTOUR_SHOT); '
                       '[Windows.Forms.Clipboard]::SetImage($image); $image.Dispose()')
            verify_paste('bitmap')
            powershell('$stream=[IO.MemoryStream]::new([IO.File]::ReadAllBytes($env:CONTOUR_SHOT)); '
                       '[Windows.Forms.Clipboard]::SetData("PNG",$stream); $stream.Dispose()')
        elif sys.platform == 'darwin':
            subprocess.run(['swift', '-e', '''
import AppKit
let png = try Data(contentsOf: URL(fileURLWithPath: ProcessInfo.processInfo.environment["CONTOUR_SHOT"]!))
NSPasteboard.general.clearContents()
guard NSPasteboard.general.setData(png, forType: .png) else { exit(1) }
'''], env=dict(env, CONTOUR_SHOT=str(original)), check=True, timeout=30)
        else:
            subprocess.run(['xclip', '-selection', 'clipboard', '-t', 'image/png', '-i', original], check=True, timeout=10)
        verify_paste('PNG')
finally:
    try:
        if process.poll() is None:
            try:
                app('do', 'window.close', check=False)
                process.wait(timeout=6)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
    finally:
        subprocess.run(['herdr-core', 'server', 'stop'], env=env, cwd=profile, timeout=10)

# The screenshot command must be able to start and clean up its own desktop.
cover = profile / 'cover.png'
subprocess.run(['node', home / 'mods/d2-studio/contour.mjs', 'capture', fixture,
                '--theme', 'midnight', '--scale', '2', '-o', cover], env=env, cwd=profile, check=True, timeout=120)
with Image.open(cover) as shot:
    assert shot.size == (2592, 1416)
    colors = shot.convert('RGB').getcolors(100000) or []
    assert any(color == (37, 39, 72) and count > 400 for count, color in colors)
shutil.copyfile(cover, output / 'cover.png')
