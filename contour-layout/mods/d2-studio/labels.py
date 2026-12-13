"""Small overview labels for the Windows and Linux canvas, not for exports."""
import json
import math
from functools import lru_cache
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont


@lru_cache(maxsize=4)
def face(mono, bold):
    if mono:
        font = ImageFont.truetype(str(Path(__file__).with_name('typefaces') / 'GeistMono-Variable.ttf'), 48)
        font.set_variation_by_axes([700 if bold else 400])
        return font
    if sys.platform == 'win32':
        name = 'arialbd.ttf' if bold else 'arial.ttf'
    else:
        name = 'LiberationSans-Bold.ttf' if bold else 'LiberationSans-Regular.ttf'
    try:
        return ImageFont.truetype(name, 48)
    except OSError:
        return None


def draw(label, path, remaining):
    font = face(label['mono'], label['bold'])
    if font is None:
        return None
    text = label['text']
    advance = font.getlength(text) / 2
    width = math.ceil(advance) + 6
    if width > 2048 or width * 36 > remaining:
        return None
    # Supersample to preserve fractional advances and antialias small stems.
    image = Image.new('RGBA', (width * 2, 72))
    ImageDraw.Draw(image).text((6, 36), text, label['color'], font=font, anchor='lm', stroke_width=1)
    image.resize((width, 36), Image.Resampling.LANCZOS).save(path)
    return width, advance


def render(folder, first, remaining):
    request = folder / 'lines.json'
    labels = json.loads(request.read_text(encoding='utf-8'))
    request.unlink()
    rows = []
    for i, label in enumerate(labels, first):
        row = draw(label, folder / f'{i}.png', remaining)
        if row:
            remaining -= row[0] * 36
        rows.append(row)
    return rows


if __name__ == '__main__':
    print(json.dumps(render(Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]))))
