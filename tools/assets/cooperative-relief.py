"""Bake the co-operative's concrete grain and period signage from the study.

Run with the public centre asset directory and the directory containing Arial.
The grain input is the already rectified coop-avenue.jpg. The text atlas is
original typesetting based on the owner views dated 2020.
"""

import argparse
from pathlib import Path
from math import cos, pi, sin
from random import Random

from PIL import Image, ImageDraw, ImageFilter, ImageFont


def plaster(folder):
    source = Image.open(folder / 'coop-avenue.jpg').convert('L').crop((303, 7, 330, 66))
    small = source.resize((96, 96), Image.Resampling.BICUBIC)
    smooth = small.filter(ImageFilter.GaussianBlur(3))
    random = Random(1178)
    tile = Image.new('RGB', (192, 192))
    for y in range(tile.height):
        for x in range(tile.width):
            sx, sy = min(x, 191 - x), min(y, 191 - y)
            grain = max(-5, min(5, (small.getpixel((sx, sy)) - smooth.getpixel((sx, sy))) * .45))
            tone = 1.8 * cos(2 * pi * (x + y) / 192) + 1.4 * sin(4 * pi * y / 192)
            variation = grain + tone + random.gauss(0, 1.3)
            tile.putpixel((x, y), tuple(round(channel + variation) for channel in (140, 140, 136)))
    tile.save(folder / 'coop-plaster.jpg', quality=89, optimize=True)


def signage(folder, fonts):
    pale = (233, 229, 215, 255)
    signs = [
        ('ОБЛПОТРЕБСОЮЗ', 'arialbd.ttf', pale),
        ('НОВОСИБИРСКИЙ', 'arialbd.ttf', pale),
        ('СОЮЗ ПОТРЕБИТЕЛЬСКИХ ОБЩЕСТВ', 'arialbd.ttf', pale),
        ('РИВ ГОШ', 'arialbd.ttf', (248, 235, 170, 255)),
        ('БАТONO', 'arial.ttf', (232, 216, 176, 255)),
        ('KFC', 'arialbi.ttf', (255, 249, 239, 255)),
        ('СОТЫЙ', 'arialbd.ttf', pale),
    ]
    opera = [('Marriott', 'georgiab.ttf', pale), ('ПОЛИКЛИНИКА', 'arialbd.ttf', pale)]
    for name, rows, height in [('coop', signs, 384), ('opera', opera, 96)]:
        atlas = Image.new('RGBA', (1024, height))
        for row, (text, font_file, ink) in enumerate(rows):
            font = ImageFont.truetype(fonts / font_file, 106)
            box = font.getbbox(text)
            plate = Image.new('RGBA', (box[2] - box[0] + 12, box[3] - box[1] + 12))
            ImageDraw.Draw(plate).text((6 - box[0], 6 - box[1]), text, font=font, fill=ink)
            atlas.alpha_composite(plate.resize((976, 34), Image.Resampling.LANCZOS), (24, row * 48 + 7))
        atlas.save(folder / f'{name}-lettering.png', optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('asset_directory', type=Path)
    parser.add_argument('fonts', type=Path)
    args = parser.parse_args()
    plaster(args.asset_directory)
    signage(args.asset_directory, args.fonts)
