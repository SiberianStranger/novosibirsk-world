"""Bake a compact summer fir from one branch cutout in fir_tree.glb."""

import argparse
from hashlib import file_digest, sha256
from io import BytesIO
import json
import math
from pathlib import Path
import random
import struct

from PIL import Image, ImageDraw, ImageEnhance, ImageOps


HEIGHT = 8
ATLAS_SIZE = (384, 256)
BRANCH = (4, 4, 319, 251)
BARK = (329, 4, 379, 251)
SOURCE_SHA = "3cbd4d63d4a0342c547179b186e9b2738ed50a0f762e1ef84db8d51217cc8b3e"
PUBLIC_SOURCE_SHA = "188a145afdc66369d6ef95ca1850f6b36d4510c56a79988af4663b20f1a67bcb"
ROOT = Path(__file__).resolve().parents[2]


def source_texture(source):
    with source.open("rb") as stream:
        header = struct.unpack("<4sIIII", stream.read(20))
        if header[:2] != (b"glTF", 2) or header[4] != 0x4E4F534A:
            raise ValueError("Expected GLB 2.0 with a JSON chunk")
        doc = json.loads(stream.read(header[3]))
        binary_start = stream.tell() + 8
        image = doc["images"][0]
        view = doc["bufferViews"][image["bufferView"]]
        stream.seek(binary_start + view.get("byteOffset", 0))
        data = stream.read(view["byteLength"])
    return Image.open(BytesIO(data)).convert("RGBA")


def build_atlas(source, crop, angle, flip):
    cutout = source.crop(crop).rotate(angle, Image.Resampling.BICUBIC, expand=True)
    if flip:
        cutout = ImageOps.mirror(cutout)
    bounds = cutout.getchannel("A").point(lambda value: 255 if value >= 128 else 0).getbbox()
    if not bounds:
        raise ValueError("The selected branch has no opaque pixels")
    cutout = cutout.crop(bounds)
    cutout = ImageOps.contain(cutout, (BRANCH[2] - BRANCH[0], BRANCH[3] - BRANCH[1]), Image.Resampling.LANCZOS)
    cutout = ImageEnhance.Brightness(cutout).enhance(1.18)
    atlas = Image.new("RGBA", ATLAS_SIZE)
    x = BRANCH[0] + (BRANCH[2] - BRANCH[0] - cutout.width) // 2
    y = BRANCH[1] + (BRANCH[3] - BRANCH[1] - cutout.height) // 2
    atlas.paste(cutout, (x, y))

    rng = random.Random(283)
    ridges = [rng.randrange(-16, 14) for _ in range(64)]
    bark = Image.new("RGB", (64, 256))
    for y in range(256):
        for x in range(64):
            ridge = ridges[(x + round(1.6 * math.sin(y / 22 + x / 11))) % 64]
            shade = ridge + int(4 * math.cos(y / 13 + x * 0.8)) + rng.randrange(-6, 7)
            bark.putpixel((x, y), (78 + shade, 62 + shade, 48 + shade))
    atlas.paste(bark, (320, 0))
    return atlas.resize((288, 192), Image.Resampling.LANCZOS)


class Mesh:
    def __init__(self):
        self.positions = []
        self.normals = []
        self.uvs = []
        self.indices = []

    def faces(self, positions, normals, uvs, indices):
        offset = len(self.positions)
        self.positions.extend(positions)
        self.normals.extend(normals)
        self.uvs.extend(uvs)
        self.indices.extend(offset + index for index in indices)


def uv(area, u, v):
    left, top, right, bottom = area
    return ((left + (right - left) * u) / ATLAS_SIZE[0], (top + (bottom - top) * v) / ATLAS_SIZE[1])


def crown_card(mesh, y, radius, width, angle, slope, bend, segments):
    dx, dz = math.cos(angle), math.sin(angle)
    positions = []
    normals = []
    uvs = []
    indices = []
    for step in range(segments + 1):
        t = step / segments
        height = y + radius * (slope * t + bend * t * t)
        center = radius * t
        half = width * (1 - 0.13 * t)
        # Keep normals largely upright so cutouts read as layers of foliage instead of sheets.
        normal_y = 0.88
        normal_side = math.sqrt(1 - normal_y * normal_y)
        for edge, side in enumerate((-1, 1)):
            tilt = half * side * 0.62
            positions.append((center * dx - half * side * dz, height + tilt, center * dz + half * side * dx))
            normals.append((dz * normal_side, normal_y, -dx * normal_side))
            uvs.append(uv(BRANCH, t, edge))
        if step:
            i = (step - 1) * 2
            indices.extend((i, i + 1, i + 2, i + 1, i + 3, i + 2))
    mesh.faces(positions, normals, uvs, indices)


def trunk(mesh, sides):
    rings = [(0, 0.145), (0.32, 0.101), (2.15, 0.081), (4.6, 0.061), (6.55, 0.033), (HEIGHT, 0.002)]
    positions = []
    normals = []
    uvs = []
    indices = []
    for ring, (height, radius) in enumerate(rings):
        for side in range(sides + 1):
            angle = math.tau * side / sides
            dx, dz = math.cos(angle), math.sin(angle)
            positions.append((dx * radius, height, dz * radius))
            normals.append((dx, 0, dz))
            uvs.append(uv(BARK, side / sides, 1 - height / HEIGHT))
            if side and ring:
                i = (ring - 1) * (sides + 1) + side - 1
                j = i + sides + 1
                indices.extend((i, j, i + 1, i + 1, j, j + 1))
    mesh.faces(positions, normals, uvs, indices)


def geometry(level):
    mesh = Mesh()
    trunk(mesh, (8, 6, 4)[level])
    rng = random.Random(509)
    tiers = (
        (1.46, 1.29), (2.06, 1.55), (2.68, 1.44), (3.35, 1.30), (3.98, 1.14),
        (4.57, 1.02), (5.15, 0.90), (5.70, 0.76), (6.22, 0.61), (6.75, 0.45), (7.22, 0.32), (7.58, 0.22),
    )
    for index, (y, radius) in enumerate(tiers):
        count = (6, 5, 3)[level] if index < 9 else (5, 4, 2)[level]
        for branch in range(count):
            phase = math.tau * branch / count + index * 1.10 + rng.uniform(-0.16, 0.16)
            width = radius * rng.uniform(0.28, 0.37)
            reach = radius * rng.uniform(0.85, 1.13)
            crown_card(mesh, y + rng.uniform(-0.14, 0.14), reach, width, phase,
                       0.18 if index >= 9 else -0.32, 0.39 if index >= 9 else 0.52, 2 if level == 0 else 1)
    return mesh


def write_glb(output, meshes):
    binary = bytearray()
    views = []
    accessors = []

    def accessor(values, component, kind, target, bounds=False):
        while len(binary) % 4:
            binary.append(0)
        length = len(binary)
        for value in values:
            if kind == "SCALAR":
                binary.extend(struct.pack("<H", value))
            else:
                binary.extend(struct.pack("<" + "f" * len(value), *value))
        views.append(dict(buffer=0, byteOffset=length, byteLength=len(binary) - length, target=target))
        info = dict(bufferView=len(views) - 1, componentType=component, count=len(values), type=kind)
        if bounds:
            coordinates = list(zip(*values))
            info.update(min=[min(axis) for axis in coordinates], max=[max(axis) for axis in coordinates])
        accessors.append(info)
        return len(accessors) - 1

    gltf_meshes = []
    for mesh in meshes:
        attributes = {
            "POSITION": accessor(mesh.positions, 5126, "VEC3", 34962, True),
            "NORMAL": accessor(mesh.normals, 5126, "VEC3", 34962),
            "TEXCOORD_0": accessor(mesh.uvs, 5126, "VEC2", 34962),
        }
        gltf_meshes.append({"primitives": [{
            "attributes": attributes,
            "indices": accessor(mesh.indices, 5123, "SCALAR", 34963),
            "material": 0,
        }]})
    while len(binary) % 4:
        binary.append(0)
    info = {
        "asset": {"version": "2.0", "generator": "Siberian Kino fir conversion"},
        "scene": 0,
        "scenes": [{"nodes": [0, 1, 2]}],
        "nodes": [{"name": name, "mesh": i} for i, name in enumerate(("near", "mid", "far"))],
        "meshes": gltf_meshes,
        "buffers": [{"byteLength": len(binary)}],
        "bufferViews": views,
        "accessors": accessors,
        "images": [{"uri": "fir-atlas.png"}],
        "textures": [{"source": 0, "sampler": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "materials": [{
            "name": "Fir branch and bark",
            "alphaMode": "MASK", "alphaCutoff": 0.40, "doubleSided": True,
            "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 1},
        }],
    }
    chunk = json.dumps(info, separators=(",", ":")).encode()
    chunk += b" " * (-len(chunk) % 4)
    with output.open("wb") as stream:
        stream.write(struct.pack("<4sIIII", b"glTF", 2, 28 + len(chunk) + len(binary), len(chunk), 0x4E4F534A))
        stream.write(chunk)
        stream.write(struct.pack("<II", len(binary), 0x004E4942))
        stream.write(binary)


def source_preview(source, output):
    tile = Image.new("RGBA", (640, 320), "#c5cbd0")
    thumb = source.resize((320, 320))
    tile.alpha_composite(thumb)
    tile.paste(thumb.getchannel("A").convert("RGB"), (320, 0))
    ImageDraw.Draw(tile).line((320, 0, 320, 320), fill="white")
    tile.convert("RGB").save(output)


def render_preview(meshes, atlas, output):
    size = 250
    tile = Image.new("RGB", (size * len(meshes), size * 2), "#b4cad5")
    draw = ImageDraw.Draw(tile)
    for row, tilt in enumerate((0.09, 0.49)):
        rise, run = math.sin(tilt), math.cos(tilt)
        angle = 0.41 + row * 0.63
        cosine, sine = math.cos(angle), math.sin(angle)
        for column, mesh in enumerate(meshes):
            frame = Image.new("RGB", (size, size), "#b4cad5")
            ImageDraw.Draw(frame).rectangle((0, 225, size, size), fill="#9fae8d")
            depth = [-math.inf] * (size * size)
            scale = 25.5
            projected = []
            for x, y, z in mesh.positions:
                right = x * cosine - z * sine
                near = x * sine + z * cosine
                projected.append((size / 2 + right * scale, 226 - (y * run - near * rise) * scale,
                                  y * rise + near * run))
            pixels = frame.load()
            texture = atlas.load()
            for i in range(0, len(mesh.indices), 3):
                a, b, c = mesh.indices[i:i + 3]
                (ax, ay, az), (bx, by, bz), (cx, cy, cz) = [projected[v] for v in (a, b, c)]
                divisor = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
                if abs(divisor) < 0.0001:
                    continue
                (au, av), (bu, bv), (cu, cv) = [mesh.uvs[v] for v in (a, b, c)]
                nx, ny, nz = mesh.normals[a]
                lit = max(0.0, nx * -0.38 + ny * 0.84 + nz * 0.38)
                for sy in range(max(0, math.floor(min(ay, by, cy))), min(size, math.ceil(max(ay, by, cy)))):
                    for sx in range(max(0, math.floor(min(ax, bx, cx))), min(size, math.ceil(max(ax, bx, cx)))):
                        wa = ((by - cy) * (sx + 0.5 - cx) + (cx - bx) * (sy + 0.5 - cy)) / divisor
                        wb = ((cy - ay) * (sx + 0.5 - cx) + (ax - cx) * (sy + 0.5 - cy)) / divisor
                        wc = 1 - wa - wb
                        if min(wa, wb, wc) < 0:
                            continue
                        distance = wa * az + wb * bz + wc * cz
                        offset = sy * size + sx
                        if distance <= depth[offset]:
                            continue
                        tx = int((wa * au + wb * bu + wc * cu) * atlas.width)
                        ty = int((wa * av + wb * bv + wc * cv) * atlas.height)
                        r, g, b, alpha = texture[tx, ty]
                        if alpha < 102:
                            continue
                        depth[offset] = distance
                        pixels[sx, sy] = tuple(int(channel * (0.72 + 0.28 * lit)) for channel in (r, g, b))
            tile.paste(frame, (column * size, row * size))
            draw.text((column * size + 9, row * size + 7), ("Near", "Mid", "Far")[column], fill="#243745")
    tile.save(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--inspect", action="store_true", help="Write a small source texture and mask reference")
    parser.add_argument("--cc0", action="store_true", help="Read Yughues's branch TGA rather than the private GLB")
    parser.add_argument("--crop", type=int, nargs=4, metavar=("LEFT", "TOP", "RIGHT", "BOTTOM"))
    parser.add_argument("--angle", type=float, default=0)
    parser.add_argument("--flip", action="store_true")
    parser.add_argument("--preview", type=Path)
    args = parser.parse_args()
    screenshots = ROOT / "local/screenshots/asset-intake"
    research = ROOT / "local/research/asset-intake"
    if args.preview and not args.preview.resolve().is_relative_to(screenshots):
        parser.error("--preview must write under local/screenshots/asset-intake")
    if args.inspect and not args.output.resolve().is_relative_to(screenshots):
        parser.error("--inspect must write under local/screenshots/asset-intake")
    with args.source.open("rb") as stream:
        digest = file_digest(stream, "sha256").hexdigest()
    if args.cc0:
        if not args.inspect and digest != PUBLIC_SOURCE_SHA:
            raise SystemExit("Expected Yughues's pack 02, source #28/diffuse.tga")
        with Image.open(args.source) as image:
            source = image.convert("RGBA")
    else:
        if digest != SOURCE_SHA:
            raise SystemExit("Source file hash differs from the recorded input")
        if not args.inspect and not args.output.resolve().is_relative_to(research):
            parser.error("the CGTrader derivative must be baked under local/research/asset-intake")
        source = source_texture(args.source)
    args.output.mkdir(parents=True, exist_ok=True)
    if args.inspect:
        source_preview(source, args.output / "fir-source-atlas.jpg")
        return
    if args.crop is None:
        parser.error("--crop is required for a bake")
    atlas = build_atlas(source, args.crop, args.angle, args.flip)
    atlas.save(args.output / "fir-atlas.png", optimize=True)
    meshes = [geometry(level) for level in range(3)]
    write_glb(args.output / "fir.glb", meshes)
    if args.preview:
        render_preview(meshes, Image.open(args.output / "fir-atlas.png").convert("RGBA"), args.preview)
    for name in ("fir.glb", "fir-atlas.png"):
        path = args.output / name
        print(name, path.stat().st_size, sha256(path.read_bytes()).hexdigest())
    print("Triangles near/mid/far:", *(len(mesh.indices) // 3 for mesh in meshes))


if __name__ == "__main__":
    main()
