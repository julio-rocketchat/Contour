"""Portable image import, icon preparation and shared SVG validation for D2 Studio."""
import hashlib
from io import BytesIO
import json
import math
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from xml.etree import ElementTree as XML

from defusedxml.ElementTree import DefusedXMLParser
from defusedxml.common import DefusedXmlException
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener
import resvg_py

MAX_BYTES = 40 * 1024 * 1024
MAX_SVG = 4 * 1024 * 1024
MAX_SIDE = 8192
MAX_PIXELS = 32_000_000
SIZE_ERROR = 'Images must be at most 8192 px per side and 32 megapixels. Resize this image before importing it.'
RASTER_ERROR = 'Unsupported or damaged raster image. Choose a PNG, JPEG, WebP, GIF, SVG, TIFF, HEIC, or BMP file.'
register_heif_opener(thumbnails=False)


def check_size(width, height):
    if not (0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE and width * height <= MAX_PIXELS):
        raise ValueError(SIZE_ERROR)


# Keep the accepted rendering vocabulary and reference limits in sync with image-assets.swift.
SVG_NS = 'http://www.w3.org/2000/svg'
XLINK_NS = 'http://www.w3.org/1999/xlink'
SODIPODI = '{http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd}'
INKSCAPE = '{http://www.inkscape.org/namespaces/inkscape}'
ELEMENTS = set('''svg g a defs path rect circle ellipse line polyline polygon linearGradient radialGradient
                  stop clipPath mask use symbol title desc style'''.split())
GRADIENTS = {'linearGradient', 'radialGradient'}
PROPERTIES = set('''fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin
    stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity color stop-color stop-opacity
    clip-path clip-rule mask display visibility overflow color-interpolation color-rendering shape-rendering
    vector-effect paint-order isolation mix-blend-mode enable-background marker marker-start marker-mid marker-end
    font-style font-variant font-weight font-stretch font-size line-height font-family -inkscape-font-specification
    text-indent text-align text-decoration text-decoration-line letter-spacing word-spacing text-transform
    writing-mode direction baseline-shift text-anchor'''.split())
ATTRIBUTES = set('''id class transform d points x y x1 y1 x2 y2 cx cy r rx ry width height viewBox
    preserveAspectRatio version gradientUnits gradientTransform spreadMethod offset fx fy fr clipPathUnits
    maskUnits maskContentUnits pathLength xml:space'''.split())
IGNORED = {'aria-label', 'aria-hidden', 'role', 'focusable', 'pointer-events'}
IDENTIFIER = re.compile(r'[A-Za-z0-9_.:/-]{1,256}')
LOCAL_URL = re.compile(r'''url\s*\(\s*(['"]?)#(''' + IDENTIFIER.pattern + r''')\1\s*\)''', re.I)
FUNCTION = re.compile(r'(?<![A-Za-z0-9_-])([A-Za-z_-][A-Za-z0-9_-]*)\s*\(')
SELECTOR = re.compile(r'[A-Za-z0-9_./#,\s>+*:\[\]="|~-]+')
NUMBER = r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?'
LENGTH = re.compile(f'({NUMBER})(px|in|cm|mm|pt|pc|em|ex|%)?', re.I)
UNITS = {'': 1, 'px': 1, 'in': 96, 'cm': 96 / 2.54, 'mm': 96 / 25.4, 'pt': 96 / 72,
         'pc': 16, 'em': 16, 'ex': 8}


def _unsafe(reason):
    raise ValueError('Unsafe or unsupported SVG: ' + reason)


class _SVGTree(XML.TreeBuilder):
    """Stop oversized trees before building the full document, including discarded metadata."""
    count = depth = 0

    def start(self, tag, attrs):
        self.count += 1
        if self.count > 20_000 or self.depth > 64:
            _unsafe('too many elements or nested groups.')
        self.depth += 1
        return super().start(tag, attrs)

    def end(self, tag):
        self.depth -= 1
        return super().end(tag)

    def pi(self, target, text):
        _unsafe('processing instructions are not allowed.')


def _parse_svg(data):
    if len(data) > MAX_SVG:
        _unsafe('use a UTF-8 SVG of at most 4 MiB.')
    parser = DefusedXMLParser(target=_SVGTree(), encoding='utf-8', forbid_dtd=True)
    try:
        source = data.decode('utf-8')
        if '\x00' in source or re.search(r'<!(?!--|\[CDATA\[)|<\?(?!xml\s)|<(?:[\w-]+:)?(?:script|foreignObject|font|font-face|text|tspan|image|animate|animateTransform|set)\b', source, re.I):
            _unsafe('DTDs, entities, processing instructions, scripts, text/fonts, embedded images, and animation are not allowed.')
        parser.feed(source)
        return parser.close()
    except UnicodeError as error:
        raise ValueError('Unsafe or unsupported SVG: use a UTF-8 SVG of at most 4 MiB.') from error
    except (XML.ParseError, DefusedXmlException) as error:
        raise ValueError('Unsafe or unsupported SVG: invalid XML.') from error


class _SVGValidator:
    def __init__(self):
        # Every reference contributes to the subtree of each enclosing ID, including
        # the synthetic document root. Count repeated uses, not just distinct edges.
        self.types = {}
        self.weights = {'': 0}
        self.graph = {'': []}
        self.edges = 0
        self.gradients = set()
        self.stylesheet_targets = set()
        self.expanded = {}
        self.visiting = set()

    def reference(self, target, owners):
        self.edges += len(owners)
        if self.edges > 100_000:
            _unsafe('too many fragment references.')
        for owner in owners:
            self.graph[owner].append(target)

    def property(self, key, value, owners):
        if '\\' in value or '@' in value or '/*' in value or '{' in value or '}' in value:
            _unsafe('external resources and escaped CSS are not allowed.')
        plain = LOCAL_URL.sub('', value)
        if re.search(r'(?:https?|file|data|javascript):|url\s*\(', plain, re.I):
            _unsafe('only local fragment CSS URLs are allowed.')
        for match in FUNCTION.finditer(plain):
            if match[1].lower() not in ('rgb', 'rgba', 'hsl', 'hsla'):
                _unsafe('unsupported CSS function.')
        if key in ('mask', 'clip-path') and re.fullmatch(r'\s*inherit(?:\s*!\s*important)?\s*', value, re.I):
            _unsafe('inherited masks/clip paths are unsupported; use explicit fragment attributes.')
        for match in LOCAL_URL.finditer(value):
            target = match[2]
            if key in ('fill', 'stroke'):
                self.gradients.add(target)
            if owners is None:
                if key not in ('fill', 'stroke'):
                    _unsafe('stylesheet fragment URLs support only gradient fills/strokes; put masks/clips on explicit attributes.')
                self.stylesheet_targets.add(target)
            else:
                self.reference(target, owners)

    def declarations(self, css, owners):
        for declaration in css.split(';'):
            if not declaration.strip():
                continue
            key, colon, value = declaration.partition(':')
            key = key.strip().lower()
            if not colon or key not in PROPERTIES:
                _unsafe('invalid or unsupported CSS declaration.')
            self.property(key, value, owners)

    def stylesheet(self, css):
        if len(css) > 262_144 or '@' in css or '\\' in css or '/*' in css:
            _unsafe('unsupported stylesheet.')
        pos = 0
        while pos < len(css):
            start = css.find('{', pos)
            if start == -1 and not css[pos:].strip():
                break
            end = css.find('}', start + 1)
            if start == -1 or end == -1 or not SELECTOR.fullmatch(css, pos, start):
                _unsafe('invalid stylesheet or unsupported CSS selector.')
            self.declarations(css[start + 1:end], None)
            pos = end + 1

    def walk(self, node, owners, in_gradient=False):
        name = node.tag.removeprefix('{' + SVG_NS + '}')
        if name not in ELEMENTS:
            _unsafe('unsupported element or namespace: ' + name[:128] + '.')
        if in_gradient and name not in ('stop', 'title', 'desc'):
            _unsafe('gradients may contain only stops and descriptions.')
        node.tag = name
        identifier = node.get('id')
        if identifier is not None:
            if not IDENTIFIER.fullmatch(identifier) or identifier in self.types:
                _unsafe('invalid or duplicate element ID.')
            self.types[identifier] = name
            self.graph[identifier] = []
            self.weights[identifier] = 0
            owners = (*owners, identifier)
        # Repeated <use> of a huge path can otherwise expand a small element
        # count into gigabytes of geometry in the renderer.
        weight = 1 + (len(node.get('d', '')) + len(node.get('points', ''))) // 1024
        for owner in owners:
            self.weights[owner] += weight

        attributes = {}
        for key, value in node.items():
            if key.startswith((INKSCAPE, SODIPODI, 'data-')) or key in IGNORED:
                continue
            if key == '{' + XLINK_NS + '}href':
                key = 'xlink:href'
            elif key == '{http://www.w3.org/XML/1998/namespace}space':
                key = 'xml:space'
            if key in ('href', 'xlink:href'):
                if not value.startswith('#') or not IDENTIFIER.fullmatch(value[1:]):
                    _unsafe('only local fragment hrefs are allowed.')
                self.reference(value[1:], owners)
                if name in GRADIENTS:
                    self.gradients.add(value[1:])
            elif key == 'type':
                if name != 'style' or value.lower() != 'text/css':
                    _unsafe('unsupported content type.')
            elif key == 'style':
                self.declarations(value, owners)
            elif key in PROPERTIES:
                self.property(key, value, owners)
            elif key not in ATTRIBUTES or '\\' in value or '@' in value:
                _unsafe('unsupported attribute: ' + key[:128] + '.')
            attributes[key] = value
        node.attrib = attributes

        if name in ('style', 'title', 'desc'):
            if len(node):
                _unsafe('unexpected child element in ' + name + '.')
            if name == 'style':
                self.stylesheet(node.text or '')
            return
        if (node.text or '').strip():
            _unsafe('unexpected text content.')
        node.text = None
        kept = []
        for child in node:
            if (child.tail or '').strip():
                _unsafe('unexpected text content.')
            child.tail = None
            if child.tag in ('metadata', '{' + SVG_NS + '}metadata', SODIPODI + 'namedview'):
                continue
            self.walk(child, owners, in_gradient or name in GRADIENTS)
            kept.append(child)
        node[:] = kept

    def expansion(self, owner):
        if owner in self.visiting:
            _unsafe('cyclic fragment references.')
        if owner not in self.graph:
            _unsafe('unresolved fragment #' + owner + '.')
        if len(self.visiting) >= 64:
            _unsafe('fragment references are too deeply nested.')
        if owner not in self.expanded:
            self.visiting.add(owner)
            weight, depth = self.weights[owner], 1
            for target in self.graph[owner]:
                size, levels = self.expansion(target)
                depth = max(depth, levels + 1)
                weight += size
                if weight > 100_000 or depth > 64:
                    _unsafe('fragment expansion is too complex.')
            self.visiting.remove(owner)
            self.expanded[owner] = weight, depth
        return self.expanded[owner]

    def validate(self, root):
        if root.tag not in ('svg', '{' + SVG_NS + '}svg'):
            _unsafe('expected an SVG root.')
        self.walk(root, ('',))
        for target in self.gradients:
            if self.types.get(target) not in GRADIENTS:
                _unsafe('gradient links and fill/stroke URLs must reference local linear/radial gradients; pattern paints are unsupported.')
        # A stylesheet can apply each paint to every expanded drawing element.
        document, _ = self.expansion('')
        total = document
        for target in self.stylesheet_targets:
            total += document * self.expansion(target)[0]
            if total > 100_000:
                _unsafe('aggregate stylesheet/fragment expansion is too complex.')


def _dimensions(root, limit=None):
    viewbox = root.get('viewBox')
    reference = (300, 150)
    if viewbox is not None:
        parts = re.split(r'[\s,]+', viewbox.strip(), maxsplit=4)
        if len(parts) != 4 or any(not re.fullmatch(NUMBER, part) for part in parts):
            _unsafe('invalid viewBox.')
        coords = tuple(map(float, parts))
        if not all(map(math.isfinite, coords)) or min(coords[2:]) <= 0:
            _unsafe('invalid viewBox.')
        reference = coords[2:]
    size = []
    for key, base in zip(('width', 'height'), reference):
        value = root.get(key, '100%').strip()
        match = LENGTH.fullmatch(value)
        if not match:
            _unsafe('invalid dimensions.')
        unit = (match[2] or '').lower()
        amount = float(match[1])
        size.append(amount / 100 * base if unit == '%' else amount * UNITS[unit])
    if viewbox and ('width' in root.attrib) != ('height' in root.attrib):
        missing = 0 if 'height' in root.attrib else 1
        size[missing] = size[1 - missing] * reference[missing] / reference[1 - missing]
    check_size(*size)
    # Give resvg a bounded viewport even if no intrinsic size was specified.
    for key, value in zip(('width', 'height'), size):
        if key not in root.attrib or root.get(key).strip().endswith('%'):
            root.set(key, str(value))
    dimensions = tuple(map(math.ceil, size))
    check_size(*dimensions)
    return dimensions if limit is None else _scaled(*size, limit)


# D2 rejects this obsolete rule. Match only a complete rule in an already
# validated, flat stylesheet, never a selector suffix or a mixed declaration.
_BACKGROUND_RULE = re.compile(r'(?:^|(?<=\}))\s*svg\s*\{\s*enable-background\s*:[^;{}]*(?:;\s*)?\}', re.I)


def _normalize_svg_styles(root):
    changed = False
    empty = set()
    for style in root.iter('style'):
        css, count = _BACKGROUND_RULE.subn('', style.text or '')
        if count:
            changed = True
            style.text = css
            if not css.strip():
                empty.add(style)
    if empty:
        for parent in root.iter():
            if parent.find('style') is not None:
                parent[:] = [child for child in parent if child not in empty]
    return changed


def _prepare_svg(data, *, normalize=False, limit=None):
    root = _parse_svg(data)
    _SVGValidator().validate(root)
    size = _dimensions(root, limit)
    # Emit namespaces last, including on the first pass when dimensions are inferred.
    root.set('xmlns', SVG_NS)
    root.set('xmlns:xlink', XLINK_NS)
    encoded = XML.tostring(root, encoding='utf-8')
    if len(encoded) > MAX_SVG:
        _unsafe('sanitized SVG exceeds 4 MiB.')
    normalized = normalize and b'<style' in encoded and _normalize_svg_styles(root)
    if normalized:
        encoded = XML.tostring(root, encoding='utf-8')
    return encoded, size, normalized


def sanitized_svg(data: bytes) -> bytes:
    """Validate untrusted UTF-8 SVG, including assets read back from disk for export."""
    return _prepare_svg(data)[0]


def svg_size(sanitized: bytes) -> tuple[int, int]:
    return _dimensions(_parse_svg(sanitized))


def _png(image):
    output = BytesIO()
    image.save(output, 'PNG')
    return output.getvalue()


def render_svg(sanitized: bytes, width: int, height: int) -> bytes:
    """Rasterize the output of sanitized_svg to an exact-size PNG."""
    check_size(width, height)
    png = resvg_py.svg_to_bytes(svg_string=sanitized.decode('utf-8'), width=width, height=height,
                                dpi=96, skip_system_fonts=True)
    # resvg fits within the target box, rounding physical units independently.
    with Image.open(BytesIO(png), formats=['PNG']) as image:
        if image.size == (width, height):
            return png
        return _png(image.resize((width, height), Image.Resampling.LANCZOS))


def _scaled(width, height, limit):
    scale = limit / max(width, height)
    return max(1, int(width * scale + 0.5)), max(1, int(height * scale + 0.5))


def _raster(data, thumbnail):
    # An explicit decoder list keeps XML, file references and external converters
    # out of the raster pipeline regardless of the filename or clipboard format.
    try:
        with Image.open(BytesIO(data), formats=['PNG', 'JPEG', 'WEBP', 'GIF', 'TIFF', 'HEIF', 'BMP', 'DIB']) as source:
            check_size(*source.size)
            ImageOps.exif_transpose(source, in_place=True)
            size = source.size
            check_size(*size)
            if 'transparency' in source.info or source.mode in ('P', 'PA', 'La', 'RGBa'):
                image = source.convert('RGBA')
            elif source.mode not in ('L', 'LA', 'RGB', 'RGBA', 'I;16'):
                image = source.convert('RGB')
            else:
                image = source
            profile = image.info.get('icc_profile') if source.mode != 'CMYK' else None
            image.info.clear()
            if profile:
                image.info['icc_profile'] = profile
            encoded = _png(image)
            small = None
            if thumbnail:
                small = encoded if max(size) <= 128 else _png(image.resize(_scaled(*size, 128), Image.Resampling.LANCZOS))
            return encoded, size, small
    except Image.DecompressionBombError as error:
        raise ValueError(SIZE_ERROR) from error
    except (OSError, EOFError, SyntaxError, IndexError, KeyError, OverflowError) as error:
        raise ValueError(RASTER_ERROR) from error


def _read_file(path, limit, message):
    info = path.stat()
    if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= limit:
        raise ValueError(message)
    with path.open('rb') as stream:
        data = stream.read(info.st_size)
        if len(data) != info.st_size or stream.read(1):
            raise ValueError(message)
    return data


def _matches(path, data):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size != len(data):
        return False
    view = memoryview(data)
    with path.open('rb') as stream:
        for offset in range(0, len(data), 1024 * 1024):
            chunk = view[offset:offset + 1024 * 1024]
            if stream.read(len(chunk)) != chunk:
                return False
        return not stream.read(1)


def _write_asset(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        matches = _matches(path, data)
    except FileNotFoundError:
        fd, temporary = tempfile.mkstemp(dir=path.parent, prefix='.d2-image-', suffix='.tmp')
        try:
            with os.fdopen(fd, 'wb') as stream:
                stream.write(data)
            try:
                # Windows rename is exclusive even on volumes without hard links.
                if os.name == 'nt':
                    os.rename(temporary, path)
                else:
                    os.link(temporary, path)
                return
            except FileExistsError:
                matches = _matches(path, data)
        finally:
            Path(temporary).unlink(missing_ok=True)
    if not matches:
        raise ValueError('An image asset already exists with unexpected contents: ' + str(path))


def import_bytes(data, diagram, home, cache_directory='data/d2-studio-images', *, thumbnail=False, svg=False,
                 rasterize=False):
    if not 0 < len(data) <= MAX_BYTES:
        raise ValueError('Choose a regular image file of at most 40 MiB.')
    cache = Path(cache_directory)
    if cache.anchor or '..' in cache.parts:
        raise ValueError('Invalid image cache directory.')
    home = Path(home).absolute()
    prefix = data[:1024].decode('utf-8', 'replace').lstrip('\ufeff \n\t\r')
    svg = svg or prefix.startswith('<') or data.startswith((b'\xff\xfe', b'\xfe\xff'))
    if svg:
        encoded, size, normalized = _prepare_svg(data, normalize=True, limit=2048 if rasterize else None)
        preview = None
        if thumbnail or not rasterize:
            preview = render_svg(encoded, *_scaled(*size, 128 if thumbnail else 512))
        if rasterize:
            encoded = render_svg(encoded, *size)
            svg = False
    else:
        encoded, size, preview = _raster(data, thumbnail)
    digest = hashlib.sha256(encoded).hexdigest()
    filename = digest + ('.svg' if svg else '.png')
    relative = cache / filename
    _write_asset(home / relative, encoded)
    result = {'path': relative.as_posix(), 'filePath': str(home / relative), 'width': size[0], 'height': size[1],
              'mime': 'image/svg+xml' if svg else 'image/png'}
    if svg and normalized:
        result['normalized'] = True
    if preview is not None:
        relative = cache / (digest + ('-thumb-128.png' if thumbnail else '-display-512.png'))
        _write_asset(home / relative, preview)
        result['thumbnailPath' if thumbnail else 'displayPath'] = relative.as_posix()
    if diagram is not None:
        path = Path(diagram).absolute()
        folder = path.name + '.assets'
        _write_asset(path.parent / folder / filename, encoded)
        result['icon'] = f'./{folder}/{filename}'
    return result


def process(file, diagram, home, cache_directory, thumbnail=False, *, rasterize=False):
    path = Path(file)
    data = _read_file(path, MAX_BYTES, 'Choose a regular image file of at most 40 MiB.')
    return import_bytes(data, diagram, home, cache_directory, thumbnail=thumbnail,
                        svg=path.suffix.lower() == '.svg', rasterize=rasterize)


def main(args):
    if len(args) != 5 or args[0] not in ('read', 'import', 'batch'):
        raise ValueError('Usage: image_assets.py read|import IMAGE DIAGRAM APP_HOME CACHE_DIRECTORY, or batch JOB_JSON IGNORED APP_HOME CACHE_DIRECTORY')
    action, file, diagram, home, cache = args
    if action != 'batch':
        return process(file, diagram if action == 'import' else None, home, cache)
    error = 'Invalid or oversized icon batch job.'
    try:
        job = json.loads(_read_file(Path(file), 1024 * 1024, error))
    except (ValueError, RecursionError) as exc:
        raise ValueError(error) from exc
    files = job.get('files') if isinstance(job, dict) else None
    if not isinstance(files, list) or len(files) > 4096 or not all(isinstance(item, str) for item in files):
        raise ValueError(error)
    assets, errors = [], []
    for item in files:
        try:
            if not Path(item).is_absolute():
                raise ValueError('Batch image paths must be absolute.')
            asset = process(item, None, home, cache, thumbnail=job.get('thumbnail') is True,
                            rasterize=job.get('rasterize') is True)
            assets.append({'file': item, 'asset': asset})
        except (ValueError, OSError, RuntimeError) as exc:
            errors.append({'file': item, 'error': str(exc)[:2048]})
    return {'assets': assets, 'errors': errors}


def run_cli(command):
    try:
        result = command(sys.argv[1:])
        sys.stdout.buffer.write(json.dumps(result, sort_keys=True, separators=(',', ':')).encode('utf-8'))
    except (ValueError, OSError, RuntimeError) as exc:
        sys.stderr.buffer.write((str(exc) + '\n').encode('utf-8', 'replace'))
        sys.exit(1)


if __name__ == '__main__':
    run_cli(main)
