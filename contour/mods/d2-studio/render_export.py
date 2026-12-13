"""Render the top-down scene emitted by export.js on Linux and Windows."""

import base64
import colorsys
import hashlib
import io
import json
import math
import os
import re
import stat
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

import skia
from PIL import Image, ImageColor

from image_assets import (
    MAX_BYTES, MAX_PIXELS, MAX_SIDE, MAX_SVG, check_size, render_svg, sanitized_svg, svg_size,
)


APP_HOME = Path(os.environ.get('HERDR_APP_HOME') or Path(__file__).absolute().parents[2])
CACHE = APP_HOME / 'data' / 'd2-studio-images'
PDF_DPI = 288
SANS = ['Helvetica', 'Arial', 'Liberation Sans', 'DejaVu Sans', 'Noto Sans']
MONO = ['Geist Mono', 'Consolas', 'Liberation Mono', 'DejaVu Sans Mono', 'Noto Sans Mono', 'Courier New']


def number(value):
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 3.4e38:
        raise ValueError('Expected a finite scene coordinate.')
    return value


def box(item):
    return skia.Rect.MakeXYWH(*(number(item[key]) for key in ('x', 'y', 'width', 'height')))


def channel(token, divisor=1):
    if token.endswith('%'):
        token, divisor = token[:-1], 100
    return max(0, min(1, number(float(token)) / divisor))


def opacity(item):
    value = number(item['opacity']) if item.get('opacity') is not None else 1
    if not 0 <= value <= 1:
        raise ValueError('Opacity must be between 0 and 1.')
    return value


@lru_cache(maxsize=256)
def color(value, alpha_scale=1):
    value = value.strip().lower()
    if value in ('none', 'transparent'):
        return skia.ColorTRANSPARENT
    if value.startswith('#') or value in ImageColor.colormap:
        r, g, b, a = ImageColor.getcolor(value, 'RGBA')
        return skia.ColorSetARGB(int(a * alpha_scale + 0.5), r, g, b)
    match = re.fullmatch(r'(rgba?|hsla?)\(([^()]*)\)', value)
    if not match:
        raise ValueError(f'Unsupported color: {value}')
    tokens = re.split(r'[,/\s]+', match[2].strip())
    if len(tokens) not in (3, 4):
        raise ValueError(f'Invalid color: {value}')
    alpha = channel(tokens[3]) if len(tokens) == 4 else 1
    if match[1].startswith('rgb'):
        rgb = [channel(token, 255) for token in tokens[:3]]
    else:
        hue = tokens[0]
        unit = 360
        for suffix, turns in (('turn', 1), ('deg', 360), ('rad', math.tau)):
            if hue.endswith(suffix):
                hue, unit = hue[:-len(suffix)], turns
                break
        rgb = colorsys.hls_to_rgb(number(float(hue)) / unit % 1, channel(tokens[2]), channel(tokens[1]))
    return skia.ColorSetARGB(*(int(c * 255 + 0.5) for c in (alpha * alpha_scale, *rgb)))


def cached_image(primitive):
    mime = primitive['mime'] if primitive.get('mime') is not None else 'image/png'
    extension = {'image/png': '.png', 'image/svg+xml': '.svg'}.get(mime)
    path = Path(primitive['filePath'])
    # Check the lexical path before even stat'ing it (in particular, no UNC
    # lookups for paths supplied by the scene). Never follow cache redirects.
    if path.parent != CACHE or path.suffix != extension or not re.fullmatch('[a-f0-9]{64}', path.stem):
        raise ValueError('Invalid cached image path.')
    for directory in (CACHE.parent, CACHE):
        info = directory.lstat()
        if not stat.S_ISDIR(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('Invalid image cache directory.')
    limit = MAX_SVG if extension == '.svg' else MAX_BYTES
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= limit:
        raise ValueError('Invalid cached image.')
    flags = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_BINARY', 0)
    flags |= getattr(os, 'O_NONBLOCK', 0)
    with os.fdopen(os.open(path, flags), 'rb') as source:
        if not os.path.samestat(info, os.fstat(source.fileno())):
            raise ValueError('Cached image changed during export.')
        data = source.read(info.st_size)
    if hashlib.sha256(data).hexdigest() != path.stem:
        raise ValueError('Cached image content does not match its name.')
    if extension == '.svg':
        data = sanitized_svg(data)
    else:
        with Image.open(io.BytesIO(data), formats=['PNG']) as image:
            check_size(*image.size)
            image.verify()
    return mime, data


def write_svg(output, document):
    svg = document['svg']
    images = {str(i): item for i, item in enumerate(document['scene']['primitives']) if item['type'] == 'image'}
    missing = set(images)
    # Stream each substitution instead of repeatedly copying the entire document.
    start = 0
    for token in re.finditer(r'href="d2-studio-image:(\d+)"', svg):
        item = images.get(token[1])
        if item is None:
            raise ValueError(f'Unexpected SVG image reference: {token[1]}')
        missing.discard(token[1])
        mime, data = cached_image(item)
        output.write(svg[start:token.start()].encode('utf-8'))
        output.write(f'href="data:{mime};base64,'.encode('ascii'))
        output.write(base64.b64encode(data))
        output.write(b'"')
        start = token.end()
    if missing:
        raise ValueError(f'Missing SVG image reference: {min(missing, key=int)}')
    output.write(svg[start:].encode('utf-8'))


def draw_path(canvas, item):
    path = skia.Path()
    commands = {'M': (2, path.moveTo), 'L': (2, path.lineTo), 'C': (6, path.cubicTo), 'Z': (0, path.close)}
    for command in item['commands']:
        if not command or command[0] not in commands:
            raise ValueError('Invalid scene path command.')
        count, apply = commands[command[0]]
        if len(command) != count + 1:
            raise ValueError('Invalid scene path command.')
        apply(*(number(n) for n in command[1:]))
    alpha = opacity(item)
    if item.get('fill') is not None:
        canvas.drawPath(path, skia.Paint(AntiAlias=True, Color=color(item['fill'], alpha)))
    if item.get('stroke') is None:
        return
    width = number(item['width']) if item.get('width') is not None else 1
    if width < 0:
        raise ValueError('Negative stroke width.')
    # A zero width is invisible in SVG but a device hairline in Skia.
    if width == 0:
        return
    paint = skia.Paint(AntiAlias=True, Color=color(item['stroke'], alpha), Style=skia.Paint.kStroke_Style,
                       StrokeWidth=width, StrokeMiter=4, StrokeCap=skia.Paint.kButt_Cap,
                       StrokeJoin=skia.Paint.kMiter_Join)
    if item.get('dash'):
        dash = [number(n) for n in item['dash']]
        if min(dash) < 0 or not any(dash):
            raise ValueError('Invalid stroke dash lengths.')
        if len(dash) % 2:
            dash *= 2
        effect = skia.DashPathEffect.Make(dash, 0)
        if effect is None:
            raise ValueError('Invalid stroke dash lengths.')
        paint.setPathEffect(effect)
    canvas.drawPath(path, paint)


class TextRenderer:
    def __init__(self):
        manager = skia.FontMgr.RefDefault()
        if not manager.countFamilies():
            raise ValueError('No system fonts available. Install a sans-serif and a monospace font.')
        self.fonts = skia.textlayout.FontCollection()
        self.fonts.setDefaultFontManager(manager)
        self.unicode = skia.Unicodes.ICU.Make()

    def draw(self, canvas, item):
        family = item['fontFamily']
        families = MONO if family.lower() in ('mono', 'monospace', 'geist mono') else SANS
        if family not in (families[0], 'mono', 'monospace', 'sans', 'sans-serif'):
            families = [family, *(name for name in families if name != family)]
        style = skia.textlayout.TextStyle()
        style.setFontFamilies(families)
        style.setFontSize(number(item['fontSize']))
        style.setColor(color(item['color'], opacity(item)))
        if item.get('italic'):
            style.setFontStyle(skia.FontStyle.BoldItalic() if item.get('bold') else skia.FontStyle.Italic())
        elif item.get('bold'):
            style.setFontStyle(skia.FontStyle.Bold())
        paragraph = skia.textlayout.ParagraphStyle()
        paragraph.setTextStyle(style)
        align = {'left': 0, 'right': 1}.get(item.get('textAlign'), 0.5)
        canvas.save()
        canvas.clipRect(box(item['box']), skia.ClipOp.kIntersect, True)
        for line in item['lines']:
            if not line['text']:
                continue
            # Use SkParagraph for shaping, bidi and glyph fallback, but never
            # rewrap lines already laid out by text.js.
            builder = skia.textlayout.ParagraphBuilder(paragraph, self.fonts, self.unicode)
            builder.addText(line['text'].replace('\t', '    '))
            run = builder.Build()
            run.layout(math.inf)
            x = number(line['x']) + align * (number(line['width']) - run.MaxIntrinsicWidth)
            y = number(line['y']) + (number(line['height']) - run.Height) / 2
            run.paint(canvas, x, y)
        canvas.restore()


# Skia's SVG DOM silently ignores stylesheets, SVG2 links and some paint
# syntax. Let resvg handle those icons instead of losing their artwork.
RESVG_FEATURES = re.compile(
    rb'<(?:\w+:)?(?:style|use|symbol|mask|a)\b|\bhref\s*=|\b(?:hsla?|rgba)\s*\('
    rb'|#[0-9a-f]{4}(?:[0-9a-f]{4})?\b|\b(?:mix-blend-mode|vector-effect|paint-order)\b', re.I)


def draw_vector(canvas, rect, data, opacity):
    if RESVG_FEATURES.search(data):
        return False
    dom = skia.SVGDOM.MakeFromStream(skia.MemoryStream(data))
    if dom is None:
        return False
    size = dom.containerSize()
    if size.width() <= 0 or size.height() <= 0:
        size = skia.Size.Make(*svg_size(data))
        dom.setContainerSize(size)
    canvas.save()
    canvas.clipRect(rect)
    if opacity < 1:
        canvas.saveLayerAlpha(rect, round(opacity * 255))
    canvas.translate(rect.left(), rect.top())
    canvas.scale(rect.width() / size.width(), rect.height() / size.height())
    dom.render(canvas)
    if opacity < 1:
        canvas.restore()
    canvas.restore()
    return True


def draw_image(canvas, item, density):
    rect = box(item['box'])
    alpha = opacity(item)
    mime, data = cached_image(item)
    if rect.isEmpty() or not alpha:
        return
    if mime == 'image/svg+xml':
        if draw_vector(canvas, rect, data, alpha):
            return
        # Only the unsupported icon is rasterized, not the page. Respect the
        # image decoder's allocation limits even for a very large PDF page.
        w, h = rect.width(), rect.height()
        factor = min(density, MAX_SIDE / max(w, h), math.sqrt(MAX_PIXELS / (w * h)))
        width, height = max(1, math.ceil(w * factor)), max(1, math.ceil(h * factor))
        if width * height > MAX_PIXELS:
            width = MAX_PIXELS // height
        data = render_svg(data, width, height)
    encoded = skia.Image.MakeFromEncoded(skia.Data.MakeWithoutCopy(data))
    image = encoded.makeRasterImage() if encoded is not None else None
    if image is None:
        raise ValueError('Cannot decode cached image.')
    if image.width() > rect.width() * density or image.height() > rect.height() * density:
        sampling = skia.SamplingOptions(skia.FilterMode.kLinear, skia.MipmapMode.kLinear)
    else:
        sampling = skia.SamplingOptions(skia.CubicResampler.CatmullRom())
    canvas.drawImageRect(image, rect, sampling, skia.Paint(AntiAlias=True, Alphaf=alpha))


def draw(document, canvas, scale, density):
    scene, viewport = document['scene'], document['viewport']
    canvas.scale(scale, scale)
    canvas.translate(-viewport['x'], -viewport['y'])
    if document['background'] and scene.get('background') is not None:
        canvas.drawRect(box(viewport), skia.Paint(AntiAlias=True, Color=color(scene['background'])))
    text = None
    for item in scene['primitives']:
        if item['type'] == 'path':
            draw_path(canvas, item)
        elif item['type'] == 'image':
            draw_image(canvas, item, density)
        elif item['type'] == 'text':
            if text is None:
                text = TextRenderer()
            text.draw(canvas, item)
        else:
            raise ValueError(f"Unknown scene primitive: {item['type']}")


def render(document, format, output):
    viewport = document['viewport']
    width, height = number(viewport['width']), number(viewport['height'])
    scale = number(document['scale'])
    number(viewport['x'])
    number(viewport['y'])
    if min(width, height, scale) <= 0 or not isinstance(document['background'], bool):
        raise ValueError('Invalid export dimensions or background.')
    if format == 'svg':
        write_svg(output, document)
    elif format == 'png':
        wide, high = math.ceil(width * scale), math.ceil(height * scale)
        if max(wide, high) > 32768 or wide * high > 128_000_000:
            raise ValueError('PNG is too large; lower the export scale or use SVG/PDF.')
        info = skia.ImageInfo.MakeN32Premul(wide, high, skia.ColorSpace.MakeSRGB())
        surface = skia.Surface(info)
        canvas = surface.getCanvas()
        canvas.clear(skia.ColorTRANSPARENT)
        draw(document, canvas, scale, scale)
        png = surface.makeImageSnapshot().encodeToData(skia.kPNG, 100)
        if png is None:
            raise ValueError('Cannot encode PNG output.')
        output.write(png)
    elif format == 'pdf':
        stream = skia.DynamicMemoryWStream()
        metadata = skia.PDF.Metadata()
        metadata.fRasterDPI = PDF_DPI
        with skia.PDF.MakeDocument(stream, metadata) as pdf:
            with pdf.page(width, height) as canvas:
                draw(document, canvas, 1, PDF_DPI / 72)
        output.write(stream.detachAsData())
    else:
        raise ValueError('Expected svg, png, or pdf.')


def export(document, format, destination):
    fd, temporary = tempfile.mkstemp(prefix='.d2-export-', suffix='.tmp', dir=destination.parent)
    try:
        with os.fdopen(fd, 'wb') as output:
            render(document, format, output)
        # Both operations publish atomically without replacing a file or link.
        # Windows rename also works on volumes without hard-link support.
        if os.name == 'nt':
            os.rename(temporary, destination)
            return
        os.link(temporary, destination)
    finally:
        Path(temporary).unlink(missing_ok=True)


if __name__ == '__main__':
    try:
        if len(sys.argv) != 4:
            raise ValueError('Usage: render_export.py scene.json svg|png|pdf destination')
        with open(sys.argv[1], encoding='utf-8') as source:
            export(json.load(source), sys.argv[2], Path(sys.argv[3]))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError, RuntimeError,
            MemoryError, Image.DecompressionBombError) as error:
        sys.exit(str(error) or 'Cannot allocate export canvas.')
