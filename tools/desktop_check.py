"""Exercise the installed helpers on real files in a disposable Herdr home."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def check(home):
    # A check started in a Herdr terminal must not inherit its core session.
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('HC_', 'HERDR_'))}
    env.update(HERDR_APP_HOME=str(home), HERDR_TELEMETRY='0', HERDR_APP_NO_UPDATE='1',
               HC_SESSION=home.parent.name, PYTHONUTF8='1')
    mod = home / 'mods/d2-studio'
    install = [sys.executable, ROOT / 'install.py', '--cli', '--bin-dir', home / 'bin']
    subprocess.run(install, env=env, check=True)
    subprocess.run([*install, '--layout'], env=env, check=True)
    launcher = home / 'bin' / ('contour.cmd' if os.name == 'nt' else 'contour')
    assert launcher.exists()
    document = home / 'Entrega & 配送.d2'
    shutil.copyfile(ROOT / 'examples/canvas/delivery.d2', document)
    # Let cmd.exe run the launcher by name, without treating its directory as
    # command text or losing the quotes around the document argument.
    command = [os.environ['COMSPEC'], '/d', '/c', launcher.name] if os.name == 'nt' else [launcher]
    report = subprocess.check_output([*command, 'inspect', document, '--id', 'compile', '--source'],
                                     cwd=launcher.parent, env=env, timeout=30)
    inspected = json.loads(report)
    assert inspected['nodes'][0]['label'] == 'Build' and inspected['source'] == document.read_bytes().decode()
    layout = home / 'layouts/herdr-contour.json'
    assert layout.read_bytes() == (ROOT / 'contour-layout/layouts/herdr-contour.json').read_bytes()
    layout.write_bytes(b'local edits')
    assert subprocess.run([*install, '--layout'], env=env).returncode and layout.read_bytes() == b'local edits'
    runtime = home / 'contour-runtime'
    python = sys.executable if sys.platform == 'darwin' else runtime / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')

    def run(script, *args, fail=False):
        command = [python, '-B', '-E', '-s', '-X', 'utf8', mod / script, *args]
        result = subprocess.run(command, env=env, capture_output=True, encoding='utf-8', timeout=90)
        assert (result.returncode != 0) == fail, (script, result.stdout, result.stderr)
        return result.stdout

    workspace = home / 'São Paulo & diagrams'
    source = home / 'board.d2'
    source.write_text('a -> b: café', encoding='utf-8')
    before = time.monotonic()
    run('desktop.py', 'd2', source, workspace, '10', 'draft', 'validate', '-')
    print(f'Draft creation and validation: {(time.monotonic()-before)*1000:.0f} ms', flush=True)
    target = workspace / 'Plan α.d2'
    target.write_bytes(b'keep')
    run('desktop.py', 'rename', source, target, fail=True)
    assert target.read_bytes() == b'keep' and source.read_text(encoding='utf-8') == 'a -> b: café'
    target.unlink()
    if os.name == 'posix':
        target.symlink_to(workspace / 'missing')
        run('desktop.py', 'rename', source, target, fail=True)
        assert target.is_symlink() and source.is_file()
        target.unlink()
    run('desktop.py', 'rename', source, target)
    assert not source.exists() and target.read_text(encoding='utf-8') == 'a -> b: café'
    shutil.copyfile(target, workspace / 'dependency.d2')
    source.write_text('...@dependency.d2', encoding='utf-8')
    svg = workspace / 'Build & 設計.svg'
    run('desktop.py', 'd2', source, workspace, '20', 'file', '-', svg)
    assert 'café' in svg.read_text(encoding='utf-8')
    run('desktop.py', 'remove', svg)
    assert not svg.exists()
    source.write_text('a: {', encoding='utf-8')
    run('desktop.py', 'd2', source, workspace, '10', 'file', 'validate', '-', fail=True)

    def catalog(action, *args):
        descriptor = json.loads(run('icon-packs.py', action, home, *args))
        return json.loads(Path(descriptor['indexPath']).read_bytes())

    expected = sum(len(pack['icons']) for pack in json.loads((mod / 'icon-catalog.json').read_bytes())['packs'])
    assert catalog('load')['total'] == expected
    pack = workspace / 'local pack'
    (pack / 'category').mkdir(parents=True)
    image = pack / 'category/arrow.svg'
    shutil.copyfile(mod / 'contour-dark.svg', image)
    assert catalog('import-folder', pack)['total'] == expected + 1
    archive = workspace / 'local.zip'
    with zipfile.ZipFile(archive, 'w') as stream:
        stream.write(image, 'nested/arrow.svg')
    assert catalog('import-zip', archive)['total'] == expected + 2
    assert catalog('load')['total'] == expected + 2
    subprocess.run(['node', '--test', mod / 'tests/d2-images.integration.mjs'], check=True, env=env)
    if sys.platform != 'darwin':
        for test in ('image_backend.py', 'export_backend.py'):
            subprocess.run([python, '-B', '-X', 'utf8', mod / 'tests' / test], check=True, env=env)
    if len(sys.argv) == 2:
        subprocess.run([python, '-B', '-X', 'utf8', ROOT / 'tools/visual_check.py', sys.argv[1], home], env=env, check=True)
    # Test native path parsing in this disposable copy. The installer must
    # then treat the replacement entry point as a customization and leave it alone.
    probe = (ROOT / 'tools/resize-check.js').read_bytes()
    (mod / 'main.js').write_bytes(probe)
    subprocess.run(['herdr-app', 'check', mod], env=env, check=True)
    assert subprocess.run(install, env=env).returncode and (mod / 'main.js').read_bytes() == probe
    print(f'Checked both packages, D2, rename, {expected} icons, folder and ZIP imports.')


if __name__ == '__main__':
    # Keep the local core's Unix socket below the macOS sockaddr_un limit.
    with tempfile.TemporaryDirectory(dir='/tmp' if os.name == 'posix' else None) as tmp:
        check(Path(tmp) / 'Contour 台')
