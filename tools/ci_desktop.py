"""Install pinned, verified upstream desktop builds into the CI scratch directory."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys

# D2 0.10.1, Herdr Desktop 0.1.21 and herdr-core 0.1.23.
BUILDS = {
    'darwin': ('macos-arm64', 'macos-aarch64',
               '2584f207ac2d8ccd8fb5caee1312e4dd88c8d4d00102641e3be144c9cd211bbe',
               '059211c15036c5c71ae5c8dd6b7f628c787d60cfd1d189314f50c88d6a2345dc',
               '42627cb9328d181b80aaa82f64e4f404fd7df12f9f8c723269d7208d5ea76d09'),
    'linux': ('linux-amd64', 'linux-x86_64',
              '4a1660ec19c85ff359e7345524f4707bd9884fd891daeea656f5ff8640956403',
              'bcd5055b2309268cdd9e7fa4b6ddfa3e3abc5c6ffb133dcbe61cea44a4a51d35',
              'c2779a183d8dae5183e08a3492b7fcb24e95d5da26386428365a884a9c02066d'),
    'win32': ('windows-amd64', 'windows-x86_64',
              '4a5e0b0bae2214e431291c338c652b2fab4f0e943223faefc781161ac1903854',
              'f3aa46d831b820315c5df0a07be39cbe7e88adbc0c5fbd648ab3c357806621f1',
              '453e31fdb4827b087ae0e8e596e73882fe66be0d6c9e9d27afe4a90f8b31d723'),
}
root = Path(os.environ['RUNNER_TEMP']) / 'desktop'
root.mkdir()


def unpack(url, sha):
    archive = root / url.rsplit('/', 1)[1]
    subprocess.run(['curl', '-fsSL', url, '-o', archive], check=True)
    with archive.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != sha:
            raise ValueError(f'Checksum mismatch for {archive.name}')
    shutil.unpack_archive(archive, root, **({} if archive.suffix == '.zip' else {'filter': 'data'}))


d2, target, d2_sha, app_sha, core_sha = BUILDS[sys.platform]
unpack(f'https://github.com/terrastruct/d2/releases/download/v0.10.1/d2-v0.10.1-{d2}.tar.gz', d2_sha)
unpack(f'https://releases.herdr.dev/app/0.1.21/herdr-app-{target}.tar.gz', app_sha)
ext = 'zip' if os.name == 'nt' else 'tar.gz'
unpack(f'https://releases.herdr.dev/core/0.1.23/herdr-core-{target}.{ext}', core_sha)
if sys.platform == 'darwin':
    (root / 'herdr-app').symlink_to(root / 'Herdr.app/Contents/MacOS/Herdr')
with open(os.environ['GITHUB_PATH'], 'a', encoding='utf-8') as path:
    for directory in (root, root / 'd2-v0.10.1/bin', root / 'herdr-app'):
        if directory.is_dir():
            print(directory, file=path)
