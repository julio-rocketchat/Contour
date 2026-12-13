"""Join native Herdr frames on Linux and Windows with Contour's private Pillow."""
import json
from pathlib import Path
import sys

from PIL import Image


def registration(image, odd):
    # The alternating bar is outside the crop. Its width measures backing
    # pixels per logical unit, and its color rejects a stale frame.
    pixels = image.load()
    for y in range(min(image.height, 512)):
        span = 0
        for x in range(image.width):
            r, g, b = pixels[x, y][:3]
            matches = (r > 235 and g < 20 and b > 235) if odd else (r < 20 and g > 235 and b < 20)
            if matches:
                span += 1
            elif span >= 64:
                scale = span / 128
                return x - span, y + round(16 * scale), scale
            else:
                span = 0
    raise ValueError('Herdr did not draw the requested capture tile.')


def assemble(plan, destination):
    canvas = None
    for index, tile in enumerate(plan['tiles']):
        with Image.open(tile['file']) as image:
            left, top, scale = registration(image, index % 2)
            if canvas is None:
                density = scale
                width, height = round(plan['width'] * scale), round(plan['height'] * scale)
                if width * height > 128_000_000:
                    raise ValueError('Canvas is too large. Lower the capture scale.')
                canvas = Image.new('RGB', (width, height))
            x, y = round(tile['x'] * scale), round(tile['y'] * scale)
            right = left + round((tile['x'] + tile['width']) * scale) - x
            bottom = top + round((tile['y'] + tile['height']) * scale) - y
            if scale != density or right > image.width or bottom > image.height:
                raise ValueError('The desktop scale or window size changed during capture.')
            canvas.paste(image.crop((left, top, right, bottom)), (x, y))
    if canvas is None:
        raise ValueError('No frames to capture.')
    if density != plan['scale']:
        size = (plan['width'] * plan['scale'], plan['height'] * plan['scale'])
        canvas = canvas.resize(size, Image.Resampling.LANCZOS)
    with open(destination, 'xb') as output:
        canvas.save(output, 'PNG')
    print(density)


if __name__ == '__main__':
    try:
        assemble(json.loads(Path(sys.argv[1]).read_text('utf-8')), sys.argv[2])
    except (OSError, ValueError) as error:
        sys.exit(f'Capture: {error}')
