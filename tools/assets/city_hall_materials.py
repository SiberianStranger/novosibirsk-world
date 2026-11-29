"""Prepare City Hall details from the licensed Bukharov photograph, plus an original stone tile."""
from pathlib import Path
from random import Random
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[2]
out = root / "apps/web/public/scenery"
source = root / "local/research/square-perimeter/hall2.jpg"
with Image.open(source) as photo:
    photo.draft("RGB", (1800, 670))
    # Control points refer to the (100,200) crop in the 1999 x 765 decoded image.
    parts = [
        [(181,197),(181,235),(204,230),(204,193)],
        [(336,169),(335,210),(358,206),(358,166)],
        [(439,73),(439,110),(456,106),(456,69)],
        [(358,19),(357,67),(382,61),(382,11)],
    ]
    atlas = Image.new("RGB", (768,256))
    for i, points in enumerate(parts):
        coords = tuple(n for x,y in points for n in (x+100,y+200))
        patch = photo.transform((192,256), Image.Transform.QUAD, coords, Image.Resampling.BICUBIC)
        atlas.paste(patch, (i*192,0))
    atlas.save(out/"city-hall-details.webp", quality=90)
rng = Random(34)
stone = Image.new("RGB",(256,128))
draw = ImageDraw.Draw(stone)
for row in range(4):
    for column in range(-1,5):
        x,y = column*64+(row%2)*32,row*32
        tone = rng.randrange(-4,5)
        draw.rectangle((x,y,x+63,y+31),fill=(204+tone,197+tone,174+tone))
        draw.line((x,y,x+63,y),fill=(163,158,140))
        draw.line((x,y,x,y+31),fill=(173,168,148))
stone.save(out/"city-hall-stone.webp",quality=90)
