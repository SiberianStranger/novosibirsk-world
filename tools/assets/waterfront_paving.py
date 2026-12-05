"""Rectify the empty foreground paving in K.Artem.1's CC BY-SA 4.0 photograph."""
import argparse
import hashlib
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageOps

SOURCE_SHA256 = "6afe4943f6491e7e31617d13becaaebc14b0173a33e00cb5fd6be9982cffe51d"
SOURCE_QUAD = (178, 2136, 118, 2374, 1076, 2363, 952, 2127)


def make_paving(source: Path, output: Path) -> None:
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected waterfront paving photograph")
    with Image.open(source) as image:
        patch = ImageOps.grayscale(image).transform(
            (192, 192), Image.Transform.QUAD, SOURCE_QUAD, Image.Resampling.BICUBIC
        )
    detail = ImageChops.subtract(patch, patch.filter(ImageFilter.GaussianBlur(14)), scale=0.62, offset=179)
    texture = Image.new("L", (384, 384))
    for y in range(2):
        for x in range(2):
            tile = ImageOps.mirror(detail) if x else detail
            texture.paste(ImageOps.flip(tile) if y else tile, (x * 192, y * 192))
    texture.convert("RGB").save(output, "WEBP", quality=91, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    make_paving(args.source, args.output)
