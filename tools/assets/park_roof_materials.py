"""Bake the park crown from credited CC0 branches, and original theatre roof sheets."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance
from random import Random
from math import cos, sin, pi

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "apps/web/public/scenery"


def crown():
    tile = 256
    atlas = Image.new("RGBA", (tile * 3, tile))
    rng = Random(34)
    twigs = []
    for number in (10, 17, 30):
        with Image.open(ROOT / f"local/scenery-inputs/vegetation_tree_branch_{number}.png") as source:
            twig = source.convert("RGBA")
            twigs.append(twig.crop(twig.getchannel("A").getbbox()))
    for i in range(3):
        bunch = Image.new("RGBA", (tile, tile))
        for j in range(32):
            angle = j * 2.39996
            radius = (j / 32) ** .55
            x = 128 + 75 * radius * cos(angle)
            y = 125 + 74 * radius * sin(angle)
            twig = twigs[(i+j)%3].copy()
            side = rng.randint(56, 90)
            twig.thumbnail((side, side), Image.Resampling.LANCZOS)
            twig = twig.rotate(rng.randrange(360), expand=True)
            rgb = ImageEnhance.Brightness(twig.convert("RGB")).enhance(rng.uniform(.70,.90))
            twig = Image.merge("RGBA", (*rgb.split(),twig.getchannel("A")))
            bunch.alpha_composite(twig,(int(x-twig.width/2),int(y-twig.height/2)))
        atlas.alpha_composite(bunch.resize((tile,232), Image.Resampling.LANCZOS),(i*tile,0))
    ImageDraw.Draw(atlas).rectangle((0,240,767,255),fill=(91,83,60,255))
    atlas.save(OUT / "park-branches.webp", quality=90, method=4)



def opera():
    # Local metres cover the whole theatre. X increases from the west portico to the rear.
    w, h = 896, 704
    pixels = np.empty((h,w,3), np.uint8)
    x = (np.arange(w)+.5)*180/w-90
    noise = np.random.default_rng(81514)
    for row in range(h):
        z = (row+.5)*144/h-72
        # Course seams run uphill on the east half-ring, longitudinally on the portico.
        rear = x>55
        radial = np.hypot(x-50,z)
        bearing = np.arctan2(z,x-50)
        az = np.where(rear, bearing*29, z)
        run = np.where(rear, radial, x)
        sheet = np.floor(az/1.02)
        phase = (az/1.02)%1
        folded = np.exp(-(np.minimum(phase,1-phase)/.12)**2)
        course = np.minimum(run%6.8,6.8-run%6.8)
        # Replaced sheet groups end at transverse laps. Rust principally follows
        # neighboring sheets; it does not form a tiled motif across unrelated pitches.
        course_x = np.floor((x+92)/5.8)*5.8-92
        course_z = np.floor((z+72)/1.02)*1.02-72
        west = np.zeros_like(x)
        for x0,x1,z0,z1,intensity in [
            (-90,-80,-28,27,.35),(-80,-66,-15,-1,.57),(-61,-37,-16,0,.83),
            (-54,-41,4,16,.69),(-82,-70,10,18,.75),(-79,-63,1,4,.39)]:
            west = np.maximum(west, ((course_x>=x0)&(course_x<=x1)&
                              (course_z>=z0)&(course_z<=z1))*intensity)
        rim = ((np.hypot(x+2,z)>33)&(np.hypot(x+2,z)<40))*.51
        east = ((radial>23)&rear)*.64
        wings = ((x>20)&(x<50)&(abs(z)>32)) * (.08 if z<0 else .22)
        patch = np.clip(np.maximum.reduce((west,rim,east,wings)) +
                        .18*np.sin(sheet*17.6) + .13*np.cos(run*.54+sheet),0,1)
        mottling = np.clip(.77+.26*np.sin(run*1.6+sheet*18.33)+noise.normal(0,.115,w),.24,1.16)
        stain = np.clip((patch-.27)*1.48*mottling,0,.93)
        grain = noise.normal(0,3,w) + 5*np.sin(sheet*3.17) - 23*folded - 11*np.exp(-(course/.17)**2)
        for k,(zinc,rust) in enumerate(zip((162,166,164),(134,88,55))):
            pixels[row,:,k]=np.clip(zinc*(1-stain)+rust*stain+grain,0,255)
    Image.fromarray(pixels).save(OUT/"opera-sheet-roofs.webp",quality=89,method=5)


if __name__ == "__main__":
    crown()
    opera()
