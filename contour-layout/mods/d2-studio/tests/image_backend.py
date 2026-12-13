"""Standalone portable image backend checks. All writes are confined to temporary homes."""
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

from PIL import Image

MOD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(MOD))
import image_assets as media

CACHE = 'data/d2-studio-images'


def invoke(script, *args, env=None):
    result = subprocess.run([sys.executable, '-B', MOD / script, *args], env=env, capture_output=True, timeout=30)
    if result.returncode:
        raise AssertionError(result.stderr.decode('utf-8', 'replace'))
    return json.loads(result.stdout)


class ImageBackend(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name).resolve()
        self.diagram = self.home / 'résumé 1.d2'

    def batch(self, files, *, thumbnail=True, **options):
        job = self.home / 'job.json'
        job.write_text(json.dumps({'files': list(map(str, files)), 'thumbnail': thumbnail, **options}), encoding='utf-8')
        return invoke('image_assets.py', 'batch', job, '', self.home, CACHE)

    def test_bundled_icon_thumbnails(self):
        icons = sorted((MOD / 'icons').rglob('*.svg'))
        self.assertTrue(icons)
        result = self.batch(icons)
        self.assertEqual(result['errors'], [])
        self.assertEqual([item['file'] for item in result['assets']], list(map(str, icons)))
        for item in result['assets']:
            with self.subTest(file=item['file']):
                asset = item['asset']
                self.assertEqual(asset['mime'], 'image/svg+xml')
                self.assertNotIn('displayPath', asset)
                self.assertNotIn('icon', asset)
                with Image.open(self.home / asset['thumbnailPath']) as preview:
                    self.assertEqual(max(preview.size), 128)
                    self.assertIsNotNone(preview.getbbox())

    def test_svg_vector_roundtrip_and_presentation(self):
        source = self.home / 'vector.jpg'
        source.write_bytes(b'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
                            viewBox="0 0 20 10" role="img" data-ignored="ignored">
            <metadata><untrusted/></metadata><!-- comment -->
            <style type="text/css"><![CDATA[.face { fill: url(#paint); }]]></style>
            <defs><linearGradient id="paint"><stop stop-color="#ff0000" offset="0"/></linearGradient>
                <rect id="tile" class="face" width="10" height="10"/></defs>
            <use xlink:href="#tile"/>
        </svg>''')
        asset = invoke('image_assets.py', 'import', source, self.diagram, self.home, CACHE)
        vector = Path(asset['filePath']).read_bytes()
        self.assertNotIn(b'ignored', vector)
        self.assertNotIn(b'untrusted', vector)
        self.assertNotIn(b'comment', vector)
        self.assertIn(b'linearGradient', vector)
        self.assertEqual(media.sanitized_svg(vector), vector)
        digest = hashlib.sha256(vector).hexdigest()
        self.assertEqual(asset['path'], f'{CACHE}/{digest}.svg')
        self.assertEqual(asset['icon'], f'./{self.diagram.name}.assets/{digest}.svg')
        self.assertEqual((self.home / asset['icon']).read_bytes(), vector)
        self.assertEqual((asset['width'], asset['height']), (20, 10))
        with Image.open(self.home / asset['displayPath']) as image:
            self.assertEqual(image.size, (512, 256))
            self.assertEqual(image.getpixel((128, 128)), (255, 0, 0, 255))
            self.assertEqual(image.getpixel((450, 128))[3], 0)
        loaded = invoke('image_assets.py', 'read', self.home / asset['icon'], self.diagram, self.home, CACHE)
        self.assertEqual(loaded, {key: value for key, value in asset.items() if key != 'icon'})

    def test_import_normalizes_only_standalone_background_rules(self):
        source = self.home / 'icon.svg'
        original = b'''<svg viewBox="0 0 20 10">
            <defs><style type="text/css">svg {enable-background:new 0 0 1000 1000}</style></defs>
            <style><![CDATA[.face{fill:red} svg { enable-background : new 0 0 20 10 ; }
                svg{enable-background:accumulate} .svg{enable-background:new}
                g svg{enable-background:new} svg{enable-background:new;stroke:none}]]></style>
            <rect class="face" width="10" height="10"/>
        </svg>'''
        source.write_bytes(original)
        previous = media.sanitized_svg(original)
        self.assertIn(b'svg {enable-background:new 0 0 1000 1000}', previous)
        self.assertEqual(media.sanitized_svg(previous), previous)
        asset = invoke('image_assets.py', 'import', source, self.diagram, self.home, CACHE)
        self.assertTrue(asset['normalized'])
        vector = Path(asset['filePath']).read_bytes()
        self.assertEqual((self.home / asset['icon']).read_bytes(), vector)
        self.assertEqual(vector.count(b'<style'), 1)
        self.assertEqual(vector.count(b'enable-background'), 3)
        for rule in (b'.face{fill:red}', b'.svg{enable-background:new}', b'g svg{enable-background:new}',
                     b'svg{enable-background:new;stroke:none}'):
            self.assertIn(rule, vector)
        loaded = media.main(['read', source, '', self.home, CACHE])
        self.assertEqual(loaded['path'], asset['path'])
        self.assertTrue(loaded['normalized'])
        batch = self.batch([source, asset['filePath']])
        self.assertEqual(batch['errors'], [])
        first, cached = (item['asset'] for item in batch['assets'])
        self.assertTrue(first['normalized'])
        self.assertNotIn('normalized', cached)
        self.assertEqual(first['path'], cached['path'])
        self.assertEqual(source.read_bytes(), original)

    def test_batch_rasterizes_only_valid_vectors(self):
        source = self.home / 'icon.svg'
        original = b'''<svg viewBox="0 0 4.5 2.25">
            <style>svg{enable-background:new}.face{fill:#123456}</style>
            <rect class="face" width="2.25" height="2.25"/>
        </svg>'''
        source.write_bytes(original)
        raster = self.home / 'small.png'
        Image.new('RGBA', (7, 3), 'blue').save(raster)
        unsafe = self.home / 'unsafe.svg'
        unsafe.write_bytes(b'<svg><style>svg {enable-background:url(https://example.invalid)}</style></svg>')
        batch = self.batch([unsafe, source, raster], thumbnail=False, rasterize=True)
        self.assertEqual([item['file'] for item in batch['errors']], [str(unsafe)])
        self.assertEqual([item['file'] for item in batch['assets']], [str(source), str(raster)])
        asset, unchanged = (item['asset'] for item in batch['assets'])
        self.assertEqual(unchanged, media.process(raster, None, self.home, CACHE))
        self.assertEqual(asset['mime'], 'image/png')
        self.assertNotIn('normalized', asset)
        self.assertNotIn('displayPath', asset)
        self.assertNotIn('thumbnailPath', asset)
        path = Path(asset['filePath'])
        self.assertEqual(path, self.home / asset['path'])
        self.assertEqual(asset['path'], f'{CACHE}/{hashlib.sha256(path.read_bytes()).hexdigest()}.png')
        with Image.open(path) as image:
            self.assertEqual(image.size, (2048, 1024))
            self.assertEqual((asset['width'], asset['height']), image.size)
            self.assertEqual(image.getpixel((512, 512)), (18, 52, 86, 255))
            self.assertEqual(image.getpixel((1536, 512))[3], 0)
        self.assertEqual(source.read_bytes(), original)

    def test_fractional_units_and_implicit_viewport(self):
        for attrs, expected in [('viewBox="0 0 7 14"', (7, 14)),
                                ('width="1in" height="36pt"', (96, 48)),
                                ('width="50%" viewBox="0 0 14 28"', (7, 14)),
                                ('width="1.25" height="2.01"', (2, 3))]:
            with self.subTest(attrs=attrs):
                vector = media.sanitized_svg(f'<svg {attrs}/>'.encode())
                self.assertEqual(media.svg_size(vector), expected)

    def test_unsafe_vectors(self):
        invalid = [
            '<!DOCTYPE svg [<!ENTITY x "a">]><svg/>', '<?test data?><svg/>',
            '<svg xmlns="urn:not-svg"/>', '<svg><foreignObject/></svg>', '<svg><image/></svg>',
            '<svg><script/></svg>', '<svg onload="bad()"/>', '<svg><text>label</text></svg>',
            '<svg><use href="file:///image.svg"/></svg>', '<svg><use href="#missing"/></svg>',
            '<svg><path id="a"/><rect id="a"/></svg>', '<svg><use id="a" href="#a"/></svg>',
            '<svg><g id="a"><use href="#b"/></g><use id="b" href="#a"/></svg>',
            '<svg><path fill="url(#tile)"/><g id="tile"/></svg>',
            '<svg><linearGradient><use href="#a"/></linearGradient><path id="a"/></svg>',
            '<svg><style>path { fill: url(https://example.invalid/a); }</style></svg>',
            '<svg><style>path { mask: url(#m); }</style><mask id="m"/></svg>',
            '<svg><style>@import "remote";</style></svg>', '<svg style="clip-path:inherit"/>',
            '<svg style="fill:u&#114;l(data:image/png,abc)"/>', r'<svg style="fill:u\72l(bad)"/>',
            '<svg width="1e1000"/>', '<svg viewBox="0 0 8193 1"/>', '<svg width="8000" height="4100"/>',
            '<svg>' + '<g>' * 65 + '</g>' * 65 + '</svg>',
            '<svg><path id="p0"/>' + ''.join(f'<g id="p{i}"><use href="#p{i-1}"/><use href="#p{i-1}"/></g>'
                                              for i in range(1, 18)) + '</svg>',
            '<svg><style>* { fill:url(#g) }</style><linearGradient id="g">' + '<stop/>' * 320 + '</linearGradient></svg>',
            '<svg><path id="p" d="' + 'M0 0L1 1' * 8192 + '"/>' + '<use href="#p"/>' * 1600 + '</svg>',
        ]
        for source in invalid:
            with self.subTest(svg=source[:90]), self.assertRaises(ValueError):
                media.sanitized_svg(source.encode())
        with self.assertRaises(ValueError):
            media.sanitized_svg(b'<svg/>' + b' ' * media.MAX_SVG)
        disguised = self.home / 'unsafe.png'
        disguised.write_bytes(b'\xef\xbb\xbf<svg><script/></svg>')
        with self.assertRaisesRegex(ValueError, 'Unsafe or unsupported SVG'):
            media.process(disguised, self.diagram, self.home, CACHE)
        self.assertFalse((self.home / CACHE).exists())

    def test_raster_orientation_first_frame_and_alpha(self):
        jpeg = BytesIO()
        exif = Image.Exif()
        exif[274] = 6
        Image.new('RGB', (12, 8), 'red').save(jpeg, 'JPEG', exif=exif)
        asset = media.import_bytes(jpeg.getvalue(), self.diagram, self.home)
        self.assertEqual((asset['width'], asset['height']), (8, 12))
        self.assertNotIn('displayPath', asset)
        self.assertEqual(asset['mime'], 'image/png')
        with Image.open(self.home / asset['icon']) as image:
            self.assertEqual(image.format, 'PNG')
            self.assertEqual(image.size, (8, 12))
            self.assertNotIn(274, image.getexif())
        gif = BytesIO()
        first = Image.new('RGBA', (8, 8), (0, 0, 0, 0))
        first.putpixel((0, 0), (255, 0, 0, 255))
        first.save(gif, 'GIF', save_all=True, append_images=[Image.new('RGBA', (8, 8), 'blue')])
        asset = media.import_bytes(gif.getvalue(), None, self.home, thumbnail=True)
        with Image.open(self.home / asset['thumbnailPath']) as image:
            self.assertEqual(image.size, (8, 8))
            self.assertEqual(image.getpixel((0, 0)), (255, 0, 0, 255))
            self.assertEqual(image.getpixel((7, 7))[3], 0)

    def test_raster_formats_and_windows_clipboard_dibs(self):
        source = Image.new('RGB', (256, 64), 'red')
        for fmt in ('PNG', 'BMP', 'TIFF', 'WEBP', 'HEIF'):
            with self.subTest(fmt=fmt):
                data = BytesIO()
                source.save(data, fmt)
                asset = media.import_bytes(data.getvalue(), None, self.home, thumbnail=True)
                with Image.open(self.home / asset['thumbnailPath']) as image:
                    self.assertEqual(image.size, (128, 32))
                    self.assertGreater(image.getpixel((50, 20))[0], 240)
        bmp = BytesIO()
        source.save(bmp, 'BMP')
        dib = media.import_bytes(bmp.getvalue()[14:], None, self.home)
        with Image.open(dib['filePath']) as image:
            self.assertEqual(image.getpixel((0, 0)), (255, 0, 0))
        header = bytearray(124)
        struct.pack_into('<IiiHHII', header, 0, 124, 1, -1, 1, 32, 3, 4)
        struct.pack_into('<IIII', header, 40, 0xff0000, 0xff00, 0xff, 0xff000000)
        dibv5 = media.import_bytes(bytes(header) + b'\x11\x22\x33\x80', None, self.home)
        with Image.open(dibv5['filePath']) as image:
            self.assertEqual(image.getpixel((0, 0)), (51, 34, 17, 128))

    def test_mixed_batch_limits_and_cache_collision(self):
        good = self.home / 'ok.png'
        Image.new('RGB', (16, 16), 'green').save(good)
        too_wide = self.home / 'wide.png'
        Image.new('RGB', (8193, 1)).save(too_wide)
        too_large = self.home / 'big.png'
        with too_large.open('wb') as stream:
            stream.truncate(media.MAX_BYTES + 1)
        bad = self.home / 'bad.png'
        bad.write_bytes(b'not an image')
        invalid = ['relative.png', too_wide, too_large, bad, self.home]
        result = self.batch([*invalid, good])
        self.assertEqual([item['file'] for item in result['errors']], list(map(str, invalid)))
        self.assertEqual([item['file'] for item in result['assets']], [str(good)])
        cache = Path(result['assets'][0]['asset']['filePath'])
        cache.write_bytes(b'x' * cache.stat().st_size)
        with self.assertRaisesRegex(ValueError, 'unexpected contents'):
            media.process(good, self.diagram, self.home, CACHE)
        self.assertEqual(cache.read_bytes(), b'x' * cache.stat().st_size)
        self.assertFalse((self.home / (self.diagram.name + '.assets')).exists())
        job = self.home / 'too-many.json'
        job.write_text(json.dumps({'files': ['file'] * 4097}), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'batch job'):
            media.main(['batch', job, '', self.home, CACHE])

    @unittest.skipIf(sys.platform == 'win32', 'Linux selection commands use POSIX pipes')
    def test_linux_selection_protocols(self):
        # Private selection providers, not the machine's live clipboard. Any request
        # for a filename or text target instead of the image will fail the test.
        for tool, query, read in [('wl-paste', '--list-types', '--no-newline --type'),
                                  ('xclip', '-selection clipboard -out -target TARGETS', '-selection clipboard -out -target')]:
            with self.subTest(tool=tool):
                binary = self.home / tool
                binary.write_text(f'''#!/bin/sh
case "$*" in
  "{query}") printf '%s\\n' 'text/uri-list' "$OFFER" ;;
  "{read} image/svg+xml") printf '%s' '<svg width="5" height="6"><circle r="3"/></svg>' ;;
  *) exit 1 ;;
esac
''', encoding='utf-8')
                binary.chmod(0o700)
                env = dict(os.environ, PATH=str(self.home), DISPLAY=':1', WAYLAND_DISPLAY='wayland-test', OFFER='text/plain')
                self.assertIsNone(invoke('clipboard_image.py', self.home, self.diagram, env=env))
                env['OFFER'] = 'image/svg+xml'
                asset = invoke('clipboard_image.py', self.home, self.diagram, env=env)
                self.assertEqual((asset['width'], asset['height']), (5, 6))
                self.assertTrue((self.home / asset['icon']).is_file())
                binary.unlink()


if __name__ == '__main__':
    unittest.main()
