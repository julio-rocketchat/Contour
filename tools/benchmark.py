"""Measure native render cadence in a private, disposable Herdr profile."""
import sys
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile
import time

TOOLS = Path(__file__).resolve().parent
SIZES = (250, 500, 1000)
GESTURES = ('pan', 'drag', 'zoom', 'drop', 'pan:map')


def board(count):
    # Count both objects and connectors. Stable density and camera across sizes.
    links = count // 3
    lines = [f'n{i}: Service {i} {{left: {120+i%12*240}; top: {100+i//12*140}; width: 144; height: 72}}'
             for i in range(count-links)]
    lines.extend(f'n{2*i} -> n{2*i+1}: sync' for i in range(links))
    return '\n'.join(lines) + '\n'


def measure(profile, frames, offscreen):
    home = profile / 'h'
    mod = home / 'mods/d2-studio'
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('HC_', 'HERDR_'))}
    env.update(HERDR_APP_HOME=str(home), HC_SESSION=profile.name, HERDR_APP_NO_UPDATE='1', HERDR_TELEMETRY='0',
               HOME=str(profile), USERPROFILE=str(profile), APPDATA=str(profile/'roaming'), LOCALAPPDATA=str(profile/'local'),
               XDG_CONFIG_HOME=str(profile/'.config'), XDG_CACHE_HOME=str(profile/'cache'),
               XDG_DATA_HOME=str(profile/'data'), XDG_STATE_HOME=str(profile/'state'))
    if sys.platform != 'darwin':
        # Live sharing needs the same private helper runtime as an installation.
        subprocess.run([sys.executable, TOOLS.parent/'install.py'], env=env, check=True)
    else:
        shutil.copytree(TOOLS.parent / 'contour/mods/d2-studio', mod)
    (mod / 'main.js').rename(mod / 'base.js')
    shutil.copyfile(TOOLS / 'benchmark.js', mod / 'main.js')
    data = {str(n): board(n) for n in SIZES}
    data.update(frames=frames, view=dict(x=0, y=0, zoom=.55), target=dict(x=120, y=100),
                tests=[f'{n}:{g}' for n in SIZES for g in GESTURES])
    (mod / 'data.js').write_text('export const data=' + json.dumps(data) + ';', encoding='utf-8')
    fixture = profile / 'bench.d2'
    fixture.write_text(data[str(SIZES[0])], encoding='utf-8')

    def app(*args, check=True):
        return subprocess.run(['herdr-app', *args], cwd=profile, env=env, timeout=10, capture_output=True, check=check)

    (home/'layouts').mkdir()
    version = app('--version').stdout.decode().strip().split()[-1]
    for key, value in {
        'settings': {'zoom': 1.1}, 'shared': {'layout':'bench', 'frame.welcomed':'skipped'},
        'update-notes': {'last_run':version, 'presented':[]},
        'layouts/bench': {'type':'block', 'id':'surface', 'titlebar':'none',
                          'content':{'mod':'d2-studio', 'props':{'path':str(fixture), 'transient':True}}},
    }.items():
        (home/(key+'.json')).write_text(json.dumps(value), encoding='utf-8')
    result = home / 'results.json'
    process = subprocess.Popen(['herdr-app'], cwd=profile, env=env)
    try:
        until = time.monotonic() + 30 + frames*2
        while not result.exists() or not result.stat().st_size:
            if process.poll() is not None or time.monotonic() >= until:
                raise RuntimeError(f'Native benchmark did not complete: {app("status", check=False).stdout}')
            if offscreen:
                # A sleeping display suspends frame callbacks. Explicitly
                # request paints but never use their intervals as FPS.
                app('shot', str(profile/'frame.png'), check=False)
                time.sleep(.02)
            else:
                time.sleep(.2)
        status = json.loads(app('status').stdout)
        if status['errors']:
            raise RuntimeError(status['errors'])
        return json.loads(result.read_bytes())
    finally:
        try:
            if process.poll() is None:
                app('do', 'window.close', check=False)
                process.wait(timeout=6)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)
        finally:
            subprocess.run(['herdr-core', 'server', 'stop'], env=env, cwd=profile, timeout=10, capture_output=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--frames', type=int, default=30)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--strict', action='store_true', help='fail above a 60 Hz mean render interval or 10 ms release')
    modes.add_argument('--offscreen', action='store_true', help='force native frames and time only JS work, not cadence')
    args = parser.parse_args()
    if args.frames < 2:
        parser.error('at least two frames are required')
    # Keep the private core socket below the macOS sockaddr_un limit.
    with tempfile.TemporaryDirectory(prefix='ctb-', dir='/tmp' if os.name == 'posix' else None) as tmp:
        rows = measure(Path(tmp).resolve(), args.frames, args.offscreen)
    failures = []
    for row in rows:
        name = row['name']
        if row['nodes'] + row['edges'] != int(name.split(':')[0]) or not row['live']:
            raise RuntimeError('Unexpected benchmark workload: ' + name)
        release = name.endswith(':drop')
        samples = row['samples']
        if release:
            metric, values = 'release', [b-a for a, b in row['breakdown'][1:]]
        elif args.offscreen:
            metric, values = 'JS build', [sample[3] for sample in samples[1:]]
        else:
            metric, values = 'redraw', [b[0]-a[0] for a, b in zip(samples, samples[1:])]
        mean = statistics.mean(values)
        p95 = sorted(values)[math.ceil(.95*len(values))-1]
        print(f'{name:16} {metric:8} mean {mean:6.2f} ms  p95 {p95:3} ms')
        if mean > (10 if release else 1000/60 + 1/len(values)):
            failures.append(name)
    if failures and args.strict:
        raise SystemExit('Over budget: ' + ', '.join(failures))


if __name__ == '__main__':
    main()
