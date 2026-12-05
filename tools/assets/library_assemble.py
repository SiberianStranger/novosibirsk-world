"""Reassemble optimized static GLB parts by streaming their binary geometry."""

import argparse
from collections import defaultdict
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
from tempfile import TemporaryFile

import numpy as np

from library_inventory import glb_header, glb_inventory, read_json, write_json
from library_pack_large import BIN_CHUNK, CHUNK_HEADER, FILE_HEADER, JSON_CHUNK, copy_range, write_padding
from library_partition import material_textures, remap_primitive


def transform(node):
    if "matrix" in node:
        return np.reshape(node["matrix"], (4, 4), order="F")
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    matrix = np.array([
        [1 - 2*(y*y + z*z), 2*(x*y - z*w), 2*(x*z + y*w), 0],
        [2*(x*y + z*w), 1 - 2*(x*x + z*z), 2*(y*z - x*w), 0],
        [2*(x*z - y*w), 2*(y*z + x*w), 1 - 2*(x*x + y*y), 0],
        [0, 0, 0, 1],
    ], dtype=float)
    matrix[:3, :3] *= np.asarray(node.get("scale", [1, 1, 1]))
    matrix[:3, 3] = np.asarray(node.get("translation", [0, 0, 0]))
    return matrix


def bounds(document):
    low = np.full(3, np.inf)
    high = np.full(3, -np.inf)
    roots = document["scenes"][document.get("scene", 0)].get("nodes", [])
    pending = [(index, np.eye(4)) for index in roots]
    while pending:
        index, parent = pending.pop()
        node = document["nodes"][index]
        world = parent @ transform(node)
        pending.extend((child, world) for child in node.get("children", []))
        if "mesh" not in node:
            continue
        for primitive in document["meshes"][node["mesh"]]["primitives"]:
            position = document["accessors"][primitive["attributes"]["POSITION"]]
            if "min" not in position or "max" not in position:
                raise ValueError("Position accessor lacks bounds")
            corners = np.array(list(product(*zip(position["min"], position["max"]))))
            points = corners @ world[:3, :3].T + world[:3, 3]
            low = np.minimum(low, points.min(axis=0))
            high = np.maximum(high, points.max(axis=0))
    return low, high


def append_part(document, source, target, binary, image_views):
    source_views = document["bufferViews"]
    texture_view_ids = {image["bufferView"] for image in document.get("images", [])}
    offsets = defaultdict(int, {key: len(items) for key, items in target.items() if isinstance(items, list)})
    selected = {}
    with source.open("rb") as stream:
        stream.seek(FILE_HEADER.size)
        json_bytes, _ = CHUNK_HEADER.unpack(stream.read(CHUNK_HEADER.size))
        binary_start = FILE_HEADER.size + CHUNK_HEADER.size * 2 + json_bytes
        for index, view in enumerate(source_views):
            relative = view.get("byteOffset", 0)
            seek = binary_start + relative
            size = view["byteLength"]
            stream.seek(seek)
            digest = sha256(stream.read(size)).digest() if index in texture_view_ids else None
            if digest in image_views:
                selected[index] = image_views[digest]
                continue
            stream.seek(seek)
            selected[index] = len(target["bufferViews"])
            target["bufferViews"].append({**view, "byteOffset": binary.tell()})
            copy_range(stream, binary, size)
            write_padding(binary, size)
            if digest is not None:
                image_views[digest] = selected[index]
    for accessor in document["accessors"]:
        accessor["bufferView"] = selected[accessor["bufferView"]]
    for image in document.get("images", []):
        image["bufferView"] = selected[image["bufferView"]]
    for texture in document.get("textures", []):
        if "sampler" in texture:
            texture["sampler"] += offsets.get("samplers", 0)
        for resource in [texture, *texture.get("extensions", {}).values()]:
            if "source" in resource:
                resource["source"] += offsets.get("images", 0)
    for material in document.get("materials", []):
        for info in material_textures(material):
            info["index"] += offsets.get("textures", 0)
    accessor_lookup = {i: i + offsets["accessors"] for i in range(len(document["accessors"]))}
    for mesh in document["meshes"]:
        for primitive in mesh["primitives"]:
            remap_primitive(primitive, accessor_lookup)
            if "material" in primitive:
                primitive["material"] += offsets.get("materials", 0)
    for node in document["nodes"]:
        if "mesh" in node:
            node["mesh"] += offsets["meshes"]
        if "children" in node:
            node["children"] = [child + offsets["nodes"] for child in node["children"]]
    active_scene = document["scenes"][document.get("scene", 0)]
    target["scenes"][0]["nodes"].extend(index + offsets["nodes"] for index in active_scene["nodes"])
    for key in ("accessors", "images", "samplers", "textures", "materials", "meshes", "nodes"):
        target[key].extend(document.get(key, []))


def assemble(manifest_path, output, report):
    evidence = read_json(manifest_path, {})
    root = manifest_path.parent
    target = defaultdict(list, scene=0, scenes=[{"name": "Assembled model", "nodes": []}])
    image_views = {}
    extensions = set()
    required = set()
    low = np.full(3, np.inf)
    high = np.full(3, -np.inf)
    temporary = output.with_suffix(".partial")
    with TemporaryFile(dir=output.parent) as binary:
        for entry in evidence["partitions"]:
            original = glb_header(root / entry["input"])
            original_low, original_high = bounds(original)
            low = np.minimum(low, original_low)
            high = np.maximum(high, original_high)
            source = root / entry["output"]
            fragment = glb_header(source)
            if fragment.get("animations") or fragment.get("skins") or fragment.get("extensions"):
                raise ValueError("Assembly requires static parts with local material extensions")
            target.setdefault("asset", original["asset"])
            append_part(fragment, source, target, binary, image_views)
            extensions.update(fragment.get("extensionsUsed", []))
            required.update(fragment.get("extensionsRequired", []))
        final_low, final_high = bounds(target)
        delta = max(np.abs(final_low - low).max(), np.abs(final_high - high).max())
        if delta > (high - low).max() * 0.015:
            raise ValueError(f"Assembly bounds drift exceeds 1.5 percent: {delta:.5f}")
        offset = -(final_low + final_high) / 2
        offset[1] = -final_low[1]
        anchor = {"name": "Ground pivot", "translation": offset.tolist(), "children": target["scenes"][0]["nodes"]}
        target["scenes"][0]["nodes"] = [len(target["nodes"])]
        target["nodes"].append(anchor)
        final_low += offset
        final_high += offset
        size = binary.tell()
        target["buffers"] = [{"byteLength": size}]
        target["extensionsUsed"] = sorted(extensions)
        target["extensionsRequired"] = sorted(required)
        content = json.dumps(target, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        content_size = len(content) + (-len(content) % 4)
        length = FILE_HEADER.size + CHUNK_HEADER.size * 2 + content_size + size
        with temporary.open("wb") as stream:
            stream.write(FILE_HEADER.pack(b"glTF", 2, length))
            stream.write(CHUNK_HEADER.pack(content_size, JSON_CHUNK))
            stream.write(content)
            write_padding(stream, len(content), b" ")
            stream.write(CHUNK_HEADER.pack(size, BIN_CHUNK))
            binary.seek(0)
            copy_range(binary, stream, size)
    metrics = glb_inventory(temporary)
    if metrics["triangles"] != sum(item["after"] for item in evidence["partitions"]):
        raise ValueError("Assembly changed the optimized triangle count")
    temporary.replace(output)
    value = {
        "sourceTriangles": sum(item["before"] for item in evidence["partitions"]),
        "resultTriangles": metrics["triangles"], "bytes": output.stat().st_size,
        "originalBounds": {"min": low.tolist(), "max": high.tolist()},
        "resultBounds": {"min": final_low.tolist(), "max": final_high.tolist()},
        "groundPivotTranslation": offset.tolist(), "boundsDriftM": float(delta),
    }
    write_json(report, value)
    print(json.dumps(value))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    assemble(args.manifest, args.output, args.report)
