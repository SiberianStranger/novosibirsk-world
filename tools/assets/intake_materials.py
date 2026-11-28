"""Prepare a small local material study from selected ZIP members."""

import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageDraw, ImageOps


RECIPES = {
    "cedar": ("CL04_CalocedrusDecurrens_FBX.zip", "CL04_Leaf01Front_dif_su.png", "CL04_Leaf01_alp_su.png", 384),
    "spindle": ("SH06_EuonymusEuropaea.zip", "SH06_Leaf01Front_dif_su.png", "SH06_Leaf01_alp_su.png", 384),
    "hair": ("Textures_Hair_1k(1).zip", "Color.png", "Opacity.png", 512),
    "moss": ("moss_texture.zip", "moss_basecolor.png", None, 512),
    "brick": ("Texrure_Standart_PBR.zip", "Brick_Diffuse.png", None, 512),
    "field-grass": ("Field+Textures.zip", "Grass_Diffuse.jpg", None, 512),
    "field-basalt": ("Field+Textures.zip", "Rock_Basalt_Photoscan_A_Diffuse.jpg", None, 512),
}
ROOT = Path(__file__).resolve().parents[2]


def read_member(archive, filename, edge, mode):
    member, = [file for file in archive.infolist() if Path(file.filename).name == filename]
    with archive.open(member) as stream, Image.open(stream) as image:
        source_size = image.size
        if max(source_size) > 4096:
            raise ValueError(f"Selected member exceeds the 4K decode limit: {filename}")
        if mode == "L" and image.mode.startswith("I;16"):
            # Convert 16-bit mask samples to normalised 8-bit before the usual resize.
            image = image.convert("I").point(lambda value: value / 257)
        else:
            image.draft(mode, (edge, edge))
        result = ImageOps.contain(image.convert(mode), (edge, edge), Image.Resampling.LANCZOS)
    return result, source_size, member.file_size


def convert(source, name, output):
    archive, color, opacity, edge = RECIPES[name]
    with ZipFile(source / archive) as package:
        texture, size, input_bytes = read_member(package, color, edge, "RGB")
        if opacity:
            mask, _, mask_bytes = read_member(package, opacity, edge, "L")
            if mask.size != texture.size:
                raise ValueError(f"Mismatched color/mask dimensions for {name}")
            texture.putalpha(mask)
            input_bytes += mask_bytes
    path = output / f"{name}.webp"
    texture.save(path, quality=86, alpha_quality=100, method=4)
    print(f"{name}: {size[0]}x{size[1]} {input_bytes} B -> {texture.width}x{texture.height} "
          f"{path.stat().st_size} B {hashlib.sha256(path.read_bytes()).hexdigest()}", flush=True)
    return path


def preview(paths, output):
    cell = 144
    columns = min(len(paths), 4)
    rows = (len(paths) + columns - 1) // columns
    sheet = Image.new("RGBA", (columns * cell, rows * (cell + 18)), "#c3cbce")
    labels = ImageDraw.Draw(sheet)
    for index, path in enumerate(paths):
        left = (index % columns) * cell
        top = (index // columns) * (cell + 18)
        with Image.open(path) as image:
            thumbnail = ImageOps.contain(image.convert("RGBA"), (cell - 8, cell - 8))
        sheet.alpha_composite(thumbnail, (left + (cell - thumbnail.width) // 2, top + (cell - thumbnail.height) // 2))
        labels.text((left + 6, top + cell), path.stem, fill="#182a31")
    sheet.convert("RGB").save(output, quality=88)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("recipes", choices=RECIPES, nargs="+")
    parser.add_argument("--preview", type=Path)
    options = parser.parse_args()
    root = ROOT / "local/research/asset-intake"
    if not options.output.resolve().is_relative_to(root):
        parser.error("output must be under local/research/asset-intake")
    if options.preview and not options.preview.resolve().is_relative_to(ROOT / "local/screenshots/asset-intake"):
        parser.error("--preview must write under local/screenshots/asset-intake")
    options.output.mkdir(parents=True, exist_ok=True)
    paths = [convert(options.source, recipe, options.output) for recipe in options.recipes]
    if options.preview:
        preview(paths, options.preview)


if __name__ == "__main__":
    main()
