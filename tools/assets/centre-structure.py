"""Bake repeatable masonry and authored lettering for the central facades.

Usage: python tools/assets/centre-structure.py apps/web/public/scenery/centre C:/Windows/Fonts
The two JPEG inputs are the previously rectified owner-prepared derivatives.
Only the finished masonry and outlined lettering are loaded by the new materials.
"""

import argparse
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps


def ashlar(destination, name, color, source=None):
    width, height = 256, 192
    random = Random(18027)
    if source:
        image, bounds = source
        sample = Image.open(destination / image).convert('L').crop(bounds)
        sample = ImageOps.autocontrast(sample, cutoff=1).resize((128, 96), Image.Resampling.BICUBIC)
        sample_blur = sample.filter(ImageFilter.GaussianBlur(2.9))
        sample, sample_blur = sample.load(), sample_blur.load()
    image = Image.new('RGB', (width, height))
    pixels = image.load()
    tints = [[random.uniform(-3.5, 3.5) for _ in range(4)] for _ in range(4)]
    for y in range(height):
        row, joint_y = divmod(y, 48)
        for x in range(width):
            stone_x, joint_x = divmod((x + 32 * (row % 2)) % width, 64)
            grain = random.gauss(0, 1.8)
            if source:
                sx = x if x < 128 else 255 - x
                sy = y if y < 96 else 191 - y
                grain += max(-3, min(3, (sample[sx, sy] - sample_blur[sx, sy]) * .15))
            edge = -11 if joint_x == 0 or joint_y == 0 else 3 if joint_x == 1 or joint_y == 1 else 0
            value = tints[row][stone_x] + grain + edge
            pixels[x, y] = tuple(max(0, min(255, round(channel + value))) for channel in color)
    image.save(destination / f'{name}-ashlar.jpg', quality=89, subsampling=0, optimize=True)


def letters(canvas, text, font, color, center, height, max_width, tracking=0):
    font = ImageFont.truetype(font, 120)
    bbox = font.getbbox(text)
    width = bbox[2] - bbox[0] + 6 + (len(text) - 1) * tracking
    tight = Image.new('RGBA', (width, bbox[3] - bbox[1] + 6))
    draw = ImageDraw.Draw(tight)
    x = 3 - bbox[0]
    for ch in text:
        draw.text((x, 3 - bbox[1]), ch, font=font, fill=color)
        x += font.getlength(ch) + tracking
    render_width = min(max_width, round(tight.width * height / tight.height * 1.19))
    tight = tight.resize((render_width, height), Image.Resampling.LANCZOS)
    canvas.alpha_composite(tight, (center - tight.width // 2, (canvas.height - tight.height) // 2))


def leaf_border(canvas):
    draw = ImageDraw.Draw(canvas)
    for reflect in (False, True):
        x = (lambda p: canvas.width - p) if reflect else (lambda p: p)
        for k in range(3):
            i = 9 * k
            draw.line([(x(56 + i), 63), (x(38 + i), 44), (x(24 + i), 22)], fill=(92, 118, 88, 190), width=2)
            draw.ellipse((min(x(21 + i), x(31 + i)), 17 + 5 * k,
                          max(x(21 + i), x(31 + i)), 31 + 5 * k), fill=(85, 112, 87, 174))
            draw.ellipse((min(x(42 + i), x(53 + i)), 29 + 5 * k,
                          max(x(42 + i), x(53 + i)), 39 + 5 * k), fill=(85, 112, 87, 174))


def bake(destination, fonts):
    ashlar(destination, 'hall', (158, 157, 152), ('hall-front.jpg', (35, 17, 101, 58)))
    ashlar(destination, 'university', (148, 147, 141), ('university-front.jpg', (417, 34, 587, 73)))
    ashlar(destination, 'arcade', (150, 153, 153))

    clinic = Image.new('RGBA', (1352, 80))
    letters(clinic, '22-я  Поликлиника', fonts / 'segoesc.ttf', (50, 83, 73), 676, 63, 1095)
    leaf_border(clinic)
    clinic.save(destination / 'arcade-clinic-letters.png', optimize=True)

    studio = Image.new('RGBA', (1270, 80))
    letters(studio, 'СТУДИЯ КУХНИ', fonts / 'ARIALNB.TTF', (131, 51, 74), 347, 36, 385, 5)
    letters(studio, 'Giulia Novars', fonts / 'arialbd.ttf', (131, 51, 74), 869, 54, 565)
    studio.save(destination / 'arcade-studio-letters.png', optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    parser.add_argument('fonts', type=Path)
    args = parser.parse_args()
    bake(args.destination, args.fonts)
