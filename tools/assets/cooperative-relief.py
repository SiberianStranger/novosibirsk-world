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


def store_glazing(folder):
    """A four-cell atlas of neutral interiors and sky reflection through glass."""
    atlas = Image.new('RGB', (384, 144))
    source = Image.open(folder / 'coop-avenue.jpg').convert('RGB')
    controls = [(347, 296, 357, 324), (361, 301, 366, 330), (811, 300, 819, 325), (868, 313, 876, 332)]
    colors = [(54, 67, 67), (67, 77, 70), (60, 66, 59), (51, 62, 64)]
    for index, (bounds, color) in enumerate(zip(controls, colors)):
        w, h = 96, 144
        plate = Image.new('RGB', (w, h), color)
        draw = ImageDraw.Draw(plate)
        for y in range(h):
            tone = round(17 * (1 - y / h))
            draw.line((0, y, w, y), fill=tuple(v + tone for v in color))
        draw.polygon([(0, 13), (27, 3), (65, h), (46, h)], fill=tuple(c + 19 for c in color))
        draw.rectangle((63, 53 + index * 5, 83, 111), fill=tuple(c - 14 for c in color))
        draw.rectangle((12, 111, 93, 143), fill=tuple(c - 13 for c in color))
        for y in [90, 116]:
            draw.rectangle((42, y, 85, y + 4), fill=tuple(c + 7 for c in color))
        grain = source.crop(bounds).resize((w, h), Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(2))
        atlas.paste(Image.blend(plate.filter(ImageFilter.GaussianBlur(2.4)), grain, .23), (index * w, 0))
    atlas.save(folder / 'coop-store-glazing.jpg', quality=89, optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('asset_directory', type=Path)
    parser.add_argument('fonts', type=Path)
    args = parser.parse_args()
    plaster(args.asset_directory)
    signage(args.asset_directory, args.fonts)
    store_glazing(args.asset_directory)
