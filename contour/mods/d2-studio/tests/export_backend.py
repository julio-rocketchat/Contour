"""Standalone portable export checks. Requires the portable renderer dependencies."""

import base64
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from xml.etree import ElementTree

from PIL import Image


MODULE = Path(__file__).resolve().parents[1]


def box(x, y, width, height):
    return dict(x=x, y=y, width=width, height=height)


class ExportTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name) / 'drawing space é'
        self.cache = self.home / 'data' / 'd2-studio-images'
        self.cache.mkdir(parents=True)
        self.items = []
        self.document = dict(scene=dict(primitives=self.items, background='rebeccapurple'),
                             viewport=box(-8, 2, 80, 48), scale=3, background=False)

    def asset(self, data, extension, rect):
        path = self.cache / (hashlib.sha256(data).hexdigest() + '.' + extension)
        path.write_bytes(data)
        image = dict(type='image', box=rect, filePath=str(path),
                     mime='image/svg+xml' if extension == 'svg' else 'image/png')
        self.items.append(image)
        return image

    def render(self, fmt, *, fail=False, destination=None):
        scene = self.home / 'scene.json'
        scene.write_text(json.dumps(self.document), encoding='utf-8')
        path = destination or self.home / ('out.' + fmt)
        result = subprocess.run([sys.executable, '-B', '-E', '-s', '-X', 'utf8',
                                 MODULE / 'render_export.py', scene, fmt, path],
                                env=dict(os.environ, HERDR_APP_HOME=str(self.home)),
                                capture_output=True, encoding='utf-8', timeout=30)
        self.assertEqual(list(self.home.glob('.d2-export-*.tmp')), [])
        self.assertEqual(result.returncode, 1 if fail else 0, result.stderr)
        if fail:
            self.assertTrue(result.stderr.strip())
            self.assertNotIn('Traceback', result.stderr)
            if destination is None:
                self.assertFalse(path.exists())
            return result.stderr
        return path

    def test_native_scale_orientation_alpha_and_dashes(self):
        self.document['viewport']['width'] = 80.25
        self.items.extend([
            dict(type='path', fill='hsla(.5turn 100% 50% / 50%)', commands=[
                ['M', -8, 2], ['L', 12, 2], ['L', 12, 12], ['L', -8, 12], ['Z']]),
            dict(type='path', stroke='#f008', width=2, dash=[4], commands=[['M', -8, 22], ['L', 50, 22]]),
            dict(type='path', stroke='rgb(0 100% 0)', width=1,
                 commands=[['M', -8, 42], ['C', 0, 32, 4, 32, 12, 42]]),
        ])
        with Image.open(self.render('png')) as image:
            self.assertEqual(image.size, (241, 144))
            self.assertEqual(image.getpixel((4, 4)), (0, 255, 255, 128))
            self.assertEqual(image.getpixel((5, 60)), (255, 0, 0, 136))
            self.assertEqual(image.getpixel((18, 60))[3], 0)
            self.assertEqual(image.getpixel((30, 97)), (0, 255, 0, 255))
            self.assertEqual(image.getpixel((238, 140))[3], 0)

    def test_opacity_applies_to_fill_dash_and_text_without_zero_width_hairlines(self):
        self.items.extend([
            dict(type='path', fill='#f008', opacity=0.5, commands=[
                ['M', -8, 2], ['L', 12, 2], ['L', 12, 12], ['L', -8, 12], ['Z']]),
            dict(type='path', stroke='blue', width=2, opacity=0.25, dash=[3, 3],
                 commands=[['M', -8, 17], ['L', 50, 17]]),
            dict(type='path', stroke='red', width=0, commands=[['M', -8, 21], ['L', 50, 21]]),
            dict(type='text', box=box(0, 25, 64, 24), fontFamily='Helvetica', fontSize=16,
                 color='black', opacity=0.5, lines=[dict(text='Tests', **box(0, 25, 64, 24))]),
        ])
        with Image.open(self.render('png')) as image:
            self.assertEqual(image.getpixel((4, 4)), (255, 0, 0, 68))
            self.assertEqual(image.getpixel((4, 45)), (0, 0, 255, 64))
            self.assertEqual(image.getpixel((12, 45))[3], 0)
            self.assertIsNone(image.crop((0, 54, 200, 61)).getbbox())
            alpha = image.crop((0, 69, 220, 144)).getchannel('A')
            self.assertEqual(alpha.getextrema(), (0, 128))

    def test_text_fallback_alignment_clipping_and_vector_pdf(self):
        self.items.append(dict(type='text', box=box(0, 2, 66, 30), fontFamily='Absent Family 12345',
                               fontSize=14, bold=True, italic=True, color='navy', textAlign='right',
                               lines=[dict(text='Abé', **box(0, 2, 64, 24)),
                                      dict(text='clipped', **box(0, 34, 64, 16))]))
        with Image.open(self.render('png')) as image:
            left, top, right, bottom = image.getbbox()
            self.assertGreater(left, 98)
            self.assertGreater(right, 202)
            self.assertLessEqual(right, 222)
            self.assertGreater(top, 0)
            self.assertLessEqual(bottom, 90)
        self.asset(b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2">'
                   b'<path d="M0 0 L2 0 L2 2 Z" fill="blue"/></svg>', 'svg', box(0, 32, 10, 10))
        pdf = self.render('pdf').read_bytes()
        self.assertTrue(pdf.startswith(b'%PDF-'))
        self.assertIn(b'/MediaBox [0 0 80 48]', pdf)
        self.assertIn(b'/Font', pdf)
        self.assertNotIn(b'/Subtype /Image', pdf)

    def test_original_images_orientation_styles_and_embedding(self):
        source = Image.new('RGBA', (2, 2), 'red')
        source.paste('blue', (0, 1, 2, 2))
        stream = io.BytesIO()
        source.save(stream, 'PNG')
        self.items.append(dict(type='path', commands=[]))
        self.asset(stream.getvalue(), 'png', box(-8, 2, 20, 20))['opacity'] = 0.5
        self.asset(b'<svg viewBox="0 0 2 2"><style>.hot {fill:lime;}</style>'
                   b'<rect class="hot" width="2" height="2"/></svg>', 'svg', box(12, 2, 20, 20))
        self.asset(b'<svg viewBox="0 0 2 2"><rect width="2" height="1" fill="blue"/></svg>',
                   'svg', box(32, 2, 20, 20))
        with Image.open(self.render('png')) as image:
            self.assertEqual(image.getpixel((10, 4)), (255, 0, 0, 128))
            self.assertEqual(image.getpixel((10, 54)), (0, 0, 255, 128))
            self.assertEqual(image.getpixel((90, 30)), (0, 255, 0, 255))
            self.assertEqual(image.getpixel((140, 10)), (0, 0, 255, 255))
            self.assertEqual(image.getpixel((140, 50))[3], 0)
        self.document['svg'] = '<svg>' + ''.join(
            f'<image href="d2-studio-image:{n}"/>' for n in (1, 2, 3, 2)) + '</svg>'
        elements = ElementTree.parse(self.render('svg')).getroot()
        self.assertEqual(elements[0].get('href'), 'data:image/png;base64,' + base64.b64encode(stream.getvalue()).decode())
        self.assertEqual(elements[1].get('href'), elements[3].get('href'))
        for element in elements[1:]:
            prefix, data = element.get('href').split(',')
            self.assertEqual(prefix, 'data:image/svg+xml;base64')
            self.assertTrue(ElementTree.fromstring(base64.b64decode(data)).tag.endswith('svg'))

    def test_unsafe_and_unapproved_cache_files(self):
        image = self.asset(b'<svg><use href="file:///not-an-asset"/></svg>', 'svg', box(0, 0, 4, 4))
        self.document['svg'] = '<svg><image href="d2-studio-image:0"/></svg>'
        self.assertIn('Unsafe', self.render('svg', fail=True))
        path = Path(image['filePath'])
        path.write_bytes(b'<svg/>')
        self.assertIn('content', self.render('png', fail=True))
        outside = self.home / path.name
        path.rename(outside)
        image['filePath'] = str(outside)
        self.assertIn('path', self.render('pdf', fail=True))

    def test_exclusive_publication_and_rejected_dimensions(self):
        self.document['background'] = True
        path = self.render('png')
        with Image.open(path) as image:
            self.assertEqual(image.convert('RGB').getpixel((80, 60)), (102, 51, 153))
        before = path.read_bytes()
        self.render('pdf', destination=path, fail=True)
        self.assertEqual(path.read_bytes(), before)
        self.document['viewport'] = box(0, 0, 4000, 4000)
        path.unlink()
        self.assertIn('too large', self.render('png', fail=True))
        self.document['viewport'] = box(0, 0, 1, 1)
        self.items.append(dict(type='path', commands=[['C', 1, 2, 3, 4]]))
        self.assertIn('command', self.render('png', fail=True))


if __name__ == '__main__':
    unittest.main()
