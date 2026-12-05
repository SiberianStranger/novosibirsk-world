"""Reduce embedded pictures in a large GLB without loading its whole container."""

import argparse
from io import BytesIO
import json
from pathlib import Path
import struct
from tempfile import TemporaryFile

from PIL import Image

from library_inventory import glb_inventory, read_json, sha256, utc_now, write_json


CHUNK = 1024 * 1024
FILE_HEADER = struct.Struct("<4sII")
CHUNK_HEADER = struct.Struct("<II")
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def copy_range(source, output, size):
    while size:
        data = source.read(min(size, CHUNK))
        if not data:
            raise ValueError("Truncated buffer view")
        output.write(data)
        size -= len(data)


def write_padding(output, count, fill=b"\0"):
    output.write(fill * (-count % 4))


def role_limits(document, cap):
    limits = {}
    texture_sources = [texture.get("source") for texture in document.get("textures", [])]

    def walk(value):
        if not isinstance(value, dict):
            return
        for name, child in value.items():
            if name.endswith("Texture") and isinstance(child, dict) and isinstance(child.get("index"), int):
                index = texture_sources[child["index"]]
                high_value = name in {"baseColorTexture", "emissiveTexture"}
                target = cap if high_value else min(cap, 1024 if name.endswith("normalTexture") else 512)
                limits[index] = max(target, limits.get(index, 0))
            else:
                walk(child)
    for material in document.get("materials", []):
        walk(material)
    return limits


def compress(data, mime, limit):
    with Image.open(BytesIO(data)) as image:
        width, height = image.size
        original = {"width": width, "height": height, "bytes": len(data)}
        if max(width, height) <= limit:
            return data, original, original
        fmt = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}[mime]
        if fmt == "JPEG":
            image.draft("RGB", (limit, limit))
        image.thumbnail((limit, limit), Image.Resampling.LANCZOS, reducing_gap=3)
        if fmt == "PNG" and image.mode not in {"L", "LA", "RGB", "RGBA"}:
            image = image.convert("RGBA" if "transparency" in image.info else "RGB")
        output = BytesIO()
        options = ({"quality": 86, "subsampling": 0} if fmt == "JPEG" else
                   {"quality": 85, "alpha_quality": 100} if fmt == "WEBP" else {"compress_level": 7})
        image.save(output, format=fmt, **options)
        result = output.getvalue()
        return result, original, {"width": image.width, "height": image.height, "bytes": len(result)}


def pack(source, output, cap):
    with source.open("rb") as file, TemporaryFile(dir=output.parent) as data:
        magic, version, length = FILE_HEADER.unpack(file.read(FILE_HEADER.size))
        size, chunk_type = CHUNK_HEADER.unpack(file.read(CHUNK_HEADER.size))
        if magic != b"glTF" or version != 2 or length != source.stat().st_size or chunk_type != JSON_CHUNK:
            raise ValueError("Expected GLB 2.0")
        document = json.loads(file.read(size))
        bin_size, chunk_type = CHUNK_HEADER.unpack(file.read(CHUNK_HEADER.size))
        if chunk_type != BIN_CHUNK or len(document["buffers"]) != 1 or file.tell() + bin_size != length:
            raise ValueError("Expected one embedded GLB binary buffer")
        if "EXT_meshopt_compression" in document.get("extensionsUsed", []):
            raise ValueError("Meshopt buffer bindings require a compression-aware repack")
        origin = file.tell()
        limits = role_limits(document, cap)
        images = {image["bufferView"]: (i, image) for i, image in enumerate(document.get("images", []))
                  if "bufferView" in image}
        stats = []
        for index, view in enumerate(document["bufferViews"]):
            file.seek(origin + view.get("byteOffset", 0))
            if view.get("buffer") != 0 or file.tell() + view["byteLength"] > length:
                raise ValueError("Invalid binary GLB view")
            view["byteOffset"] = data.tell()
            image_index, image = images.get(index, (None, None))
            if image and image["mimeType"] in {"image/png", "image/jpeg", "image/webp"}:
                source_bytes = file.read(view["byteLength"])
                packed, before, after = compress(source_bytes, image["mimeType"], limits.get(image_index, cap))
                view["byteLength"] = len(packed)
                data.write(packed)
                stats.append({"name": image.get("name", f"image-{image_index}"), "original": before, "result": after})
            else:
                copy_range(file, data, view["byteLength"])
            write_padding(data, view["byteLength"])
        written = data.tell()
        document["buffers"][0]["byteLength"] = written
        serialized = json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        padding = -len(serialized) % 4
        total = FILE_HEADER.size + CHUNK_HEADER.size * 2 + len(serialized) + padding + written
        with output.open("wb") as target:
            target.write(FILE_HEADER.pack(b"glTF", 2, total))
            target.write(CHUNK_HEADER.pack(len(serialized) + padding, JSON_CHUNK))
            target.write(serialized)
            write_padding(target, len(serialized), b" ")
            target.write(CHUNK_HEADER.pack(written, BIN_CHUNK))
            data.seek(0)
            copy_range(data, target, written)
    return stats


def run(args):
    root = args.library.resolve()
    catalogue = read_json(root / "catalogue.json", {})
    config_path = root / "processing-inputs.json"
    config = read_json(config_path, {})
    imports = {(item["asset"], item["sourceKey"]): item for item in config.get("imports", [])}
    for asset in catalogue["assets"]:
        if args.asset and asset["id"] not in args.asset:
            continue
        for original in {item["sha256"]: item for item in asset["files"]}.values():
            if original["bytes"] < args.min_bytes or not original.get("model") or original["model"]["dependencies"]:
                continue
            key = "stream-" + original["sha256"][:8]
            directory = root / "imports" / asset["id"] / key
            directory.mkdir(parents=True, exist_ok=True)
            original_file = root / original["path"]
            result = directory / "import.glb"
            report = directory / "import.json"
            try:
                if not result.is_file() or not report.is_file():
                    temporary = directory / "import.partial.glb"
                    textures = pack(original_file, temporary, args.texture_size)
                    after = glb_inventory(temporary)
                    for key_name in ("triangles", "vertices", "materials", "textures", "skins", "animations"):
                        if after[key_name] != original["model"][key_name]:
                            raise ValueError(f"Packed GLB changed {key_name}")
                    temporary.replace(result)
                    write_json(report, {"status": "done", "date": utc_now(),
                                        "sourceBytes": original["bytes"], "resultBytes": result.stat().st_size,
                                        "sha256": sha256(result), "textureMetrics": textures})
                imports[(asset["id"], key)] = {
                    "asset": asset["id"], "file": original["name"], "sourceKey": key,
                    "path": result.relative_to(root).as_posix(), "report": report.relative_to(root).as_posix(),
                }
                config["imports"] = list(imports.values())
                write_json(config_path, config)
                print(f'{asset["id"]}: {original["bytes"]} -> {result.stat().st_size}', flush=True)
            except (OSError, ValueError, struct.error) as error:
                write_json(report, {"status": "failed", "date": utc_now(), "reason": str(error)})
                print(f'{asset["id"]}: {error}', flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path)
    parser.add_argument("--asset", action="append")
    parser.add_argument("--min-bytes", type=int, default=65 * CHUNK)
    parser.add_argument("--texture-size", type=int, default=1536)
    run(parser.parse_args())
