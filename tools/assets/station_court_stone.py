"""Rectify an unobstructed stone sample from the credited CC BY 3.0 photograph."""
import argparse
import hashlib
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageOps


SOURCE_SHA256 = "6e8542946efd1532d22f30e1f7ffbc3ba45939a558180618f5949eaddacef0b7"
SOURCE_QUAD = (2485, 2414, 2542, 2547, 2944, 2423, 2833, 2325)


def texture(source: Path, output: Path) -> None:
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected source photograph")
    with Image.open(source) as photo:
        patch = ImageOps.grayscale(photo).transform(
            (192, 192), Image.Transform.QUAD, SOURCE_QUAD, Image.Resampling.BICUBIC
        )
    grain = ImageChops.subtract(patch, patch.filter(ImageFilter.GaussianBlur(12)), scale=0.78, offset=205)
    mirrored = Image.new("L", (384, 384))
    mirrored.paste(grain, (0, 0))
    mirrored.paste(ImageOps.mirror(grain), (192, 0))
    mirrored.paste(ImageOps.flip(grain), (0, 192))
    mirrored.paste(ImageOps.flip(ImageOps.mirror(grain)), (192, 192))
    mirrored.convert("RGB").save(output, "WEBP", quality=89, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    texture(args.source, args.output)
