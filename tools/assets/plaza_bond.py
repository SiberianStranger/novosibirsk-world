"""Original concrete paving studies for the memorial square in Novosibirsk."""
import math
from pathlib import Path
import random

from PIL import Image, ImageDraw


DESTINATION = Path(__file__).resolve().parents[2] / "apps/web/public/scenery"
SIZE = 384
CELL = 64


def generate(bond: bool):
    rng = random.Random(19013 if bond else 19019)
    stone = Image.new("RGB", (SIZE, SIZE))
    pixels = stone.load()
    tones = [[rng.uniform(-5, 5) for _ in range(6)] for _ in range(6)]
    for y in range(SIZE):
        for x in range(SIZE):
            col, u = divmod(x, CELL)
            row, v = divmod(y, CELL)
            u += .5
            v += .5
            edge = min(u, v, CELL - u, CELL - v)
            groove = 0.
            inlay = 0.
            if bond:
                # One square contains two half-width blocks and two long strips.
                # Adjoining moulds reverse the arrangement across their shared edge.
                k = CELL - v if (row + col) % 2 else v
                inner = min(abs(k - 32), abs(u - 32) if k < 32 else abs(k - 48))
                groove = max(0., 1 - inner / 1.35) * 30
            else:
                # Slim light dividers enclose a larger six-by-six field of slabs.
                dist = min(x + .5, y + .5, SIZE - x - .5, SIZE - y - .5)
                inlay = 32 if dist < 2.5 else -13 if dist < 3.6 else 0
            grain = rng.gauss(0, 3.9) + 2 * math.cos(2 * math.pi * x / SIZE) * math.sin(4 * math.pi * y / SIZE)
            shade = round((151 if bond else 146) + tones[row][col] + grain + inlay
                          - groove - max(0., 1 - edge / 1.45) * 29)
            pixels[x, y] = (shade + 4, shade + 2, shade)
    draw = ImageDraw.Draw(stone, "RGBA")
    for _ in range(12):
        x, y = rng.randint(2, SIZE - 5), rng.randint(2, SIZE - 5)
        draw.ellipse((x, y, x + rng.randint(1, 2), y + 1), fill=(62, 61, 57, 80))
    return stone


if __name__ == "__main__":
    for name, bond in [("plaza-slabs", False), ("plaza-bond", True)]:
        generate(bond).save(DESTINATION / (name + ".webp"), quality=86, method=5)
