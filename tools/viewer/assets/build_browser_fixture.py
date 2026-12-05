"""Generate the three-record browser fixture from cleared game derivatives and original pixels."""

from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO
import json
from pathlib import Path
import struct
import sys

from PIL import Image


ROOT = Path(__file__).resolve().parents[3]


def chart(first, second):
    image = Image.new("RGB", (48, 48))
    for y in range(image.height):
        for x in range(image.width):
            index = (x // 12 + y // 12) % 2
            image.putpixel((x, y), (first, second)[index])
    return image


def cube(image, path):
    faces = (
        ((-.5, 0, .5), (.5, 0, .5), (.5, 1, .5), (-.5, 1, .5)),
        ((.5, 0, -.5), (-.5, 0, -.5), (-.5, 1, -.5), (.5, 1, -.5)),
        ((.5, 0, .5), (.5, 0, -.5), (.5, 1, -.5), (.5, 1, .5)),
        ((-.5, 0, -.5), (-.5, 0, .5), (-.5, 1, .5), (-.5, 1, -.5)),
        ((-.5, 1, .5), (.5, 1, .5), (.5, 1, -.5), (-.5, 1, -.5)),
        ((-.5, 0, -.5), (.5, 0, -.5), (.5, 0, .5), (-.5, 0, .5)),
    )
    positions = [coordinate for face in faces for point in face for coordinate in point]
    uvs = [0, 1, 1, 1, 1, 0, 0, 0] * 6
    indices = [index + vertex * 4 for vertex in range(6) for index in (0, 1, 2, 0, 2, 3)]
    png = BytesIO()
    image.save(png, "PNG")
    chunks = [struct.pack(f"<{len(positions)}f", *positions), struct.pack(f"<{len(uvs)}f", *uvs),
              struct.pack(f"<{len(indices)}H", *indices), png.getvalue()]
    views, binary = [], bytearray()
    for chunk in chunks:
        views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(chunk)})
        binary.extend(chunk)
        binary.extend(bytes(-len(binary) % 4))
    document = {
        "asset": {"version": "2.0", "generator": "Siberian Kino browser test fixture"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1},
                                    "indices": 2, "material": 0}]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
                                               "roughnessFactor": .75, "metallicFactor": 0}}],
        "textures": [{"source": 0}], "images": [{"bufferView": 3, "mimeType": "image/png", "name": "Colour chart"}],
        "bufferViews": views, "buffers": [{"byteLength": len(binary)}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 24, "type": "VEC3",
             "min": [-.5, 0, -.5], "max": [.5, 1, .5]},
            {"bufferView": 1, "componentType": 5126, "count": 24, "type": "VEC2"},
            {"bufferView": 2, "componentType": 5123, "count": 36, "type": "SCALAR"},
        ],
    }
    encoded = json.dumps(document, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    path.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(encoded) + len(binary), len(encoded), b"JSON")
                     + encoded + struct.pack("<I4s", len(binary), b"BIN\0") + binary)


def build(library):
    library.mkdir(parents=True, exist_ok=True)
    texture = chart((234, 167, 61), (42, 106, 118))
    cube(texture, library / "normal.glb")
    cube(chart((34, 104, 126), (235, 223, 161)), library / "original.glb")
    texture.save(library / "chart.webp", lossless=True)
    assets = [{
        "id": "browser-textured-cube", "title": "Textured cube fixture",
        "kind": "model", "status": "normalized", "tags": ["fixture", "material"],
        "description": "Original procedural geometry and checkerboard pixels for the browser test.",
        "confidence": "high", "source": {"author": "Siberian Kino", "license": "CC0", "verified": True},
        "variants": [
            {"id": "original-cube", "path": "original.glb", "format": "glb", "triangles": 12, "textures": 1},
            {"id": "normalized-cube", "path": "normal.glb", "format": "glb", "triangles": 12, "textures": 1},
            {"id": "material-fixture", "path": "chart.webp", "format": "webp"},
        ],
    }]
    spec = spec_from_file_location("game_catalogue", ROOT / "tools/assets/zhiguli/catalogue.py")
    game_catalogue = module_from_spec(spec)
    spec.loader.exec_module(game_catalogue)
    cars = ROOT / "apps/web/public/scenery/cars"
    variants_path = library / "models"
    variants_path.mkdir(exist_ok=True)
    for model, title, author, url in (
        ("vaz-2101", "VAZ-2101 1970–1980", "zhe_kan",
         "https://sketchfab.com/3d-models/vaz-2101-1970-1980-0118711b3925493a9ed2f07beb79b0f0"),
        ("vaz-2114", "VAZ 2114", "87-Motors",
         "https://sketchfab.com/3d-models/vaz-2114-0e1a47a4c3504d92b1ffd4691e68d760"),
    ):
        record = game_catalogue.assemble(cars / f"{model}.glb", variants_path)
        for variant in record["variants"]:
            variant["id"] = "optimized-car-" + variant["id"]
            variant["path"] = Path(variant["path"]).relative_to(library).as_posix()
        assets.append({
            "id": model, "title": title, "kind": "model", "status": "optimized", "tags": ["car"],
            "source": {"author": author, "url": url, "license": "CC BY 4.0", "verified": True,
                       "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
                       "credit": f"{title} by {author}. VAZ 2114 uses a wheel by zhe_kan. Adapted by Siberian Kino."},
            "variants": record["variants"],
        })
    for asset in assets:
        for variant in asset["variants"]:
            variant["bytes"] = (library / variant["path"]).stat().st_size
    (library / "catalogue.json").write_text(json.dumps({"schemaVersion": 1, "assets": assets}), encoding="utf-8")


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve())
