"""Bake the complete Krasny Prospekt entrance inscription on a front-facing plane."""
import argparse
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont

INSCRIPTION = "НОВОСИБИРСКИЙ ГОСУДАРСТВЕННЫЙ УНИВЕРСИТЕТ АРХИТЕКТУРЫ, ДИЗАЙНА И ИСКУССТВ"
ROOT = Path(__file__).resolve().parents[2]


def generate(font_path):
    face = ImageFont.truetype(str(font_path), 104)
    left, top, right, bottom = face.getbbox(INSCRIPTION)
    letters = Image.new("L", (right-left+8, bottom-top+8))
    ImageDraw.Draw(letters).text((4-left, 4-top), INSCRIPTION, font=face, fill=255)
    letters = letters.resize((1958, 63), Image.Resampling.LANCZOS)
    mask = Image.new("L", (2048, 96))
    mask.paste(letters, (45, 15))
    art = Image.new("RGB", mask.size, (166, 158, 142))
    # Painted shadow and bevel follow a single local light direction, with square lettering preserved at both ends.
    rail = ImageDraw.Draw(art)
    rail.rectangle((44, 78, 2004, 81), fill=(103, 88, 64))
    rail.line((45, 78, 2003, 78), fill=(172, 150, 99))
    art.paste((83, 74, 60), mask=ImageChops.offset(mask, 2, 3))
    art.paste((115, 95, 60), mask=mask)
    art.paste((194, 166, 107), mask=ImageChops.multiply(mask, ImageChops.offset(mask, -1, -1)))
    art.paste((208, 186, 132), mask=ImageChops.subtract(mask, ImageChops.offset(mask, 0, 2)))
    assert mask.getbbox()[0] >= 40 and mask.getbbox()[2] <= 2012
    out = ROOT/"apps/web/public/scenery/university-sign.webp"
    art.save(out, lossless=True, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font", required=True, type=Path, help="Path to DejaVuSans-Bold.ttf")
    generate(parser.parse_args().font)
