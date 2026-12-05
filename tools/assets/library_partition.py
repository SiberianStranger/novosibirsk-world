"""Partition a static GLB by primitive storage size while retaining world transforms."""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryFile

from library_inventory import glb_header, glb_inventory, sha256, write_json
from library_pack_large import BIN_CHUNK, CHUNK_HEADER, FILE_HEADER, JSON_CHUNK, copy_range, write_padding


COMPONENT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMPONENT_COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def primitive_accessors(primitive):
    ids = set(primitive["attributes"].values())
    if "indices" in primitive:
        ids.add(primitive["indices"])
    for target in primitive.get("targets", []):
        ids.update(target.values())
    return ids


def selected_view(document, accessor):
    view = document["bufferViews"][accessor["bufferView"]].copy()
    element = COMPONENT_SIZE[accessor["componentType"]] * COMPONENT_COUNT[accessor["type"]]
    stride = view.get("byteStride", element)
    offset = accessor.get("byteOffset", 0)
    length = (accessor["count"] - 1) * stride + element
    if offset + length > view["byteLength"]:
        raise ValueError("Accessor exceeds its source buffer view")
    view["byteOffset"] = view.get("byteOffset", 0) + offset
    view["byteLength"] = length
    return view


def partition(document, maximum):
    accessors = document["accessors"]
    sizes = [selected_view(document, accessor)["byteLength"] for accessor in accessors]
    buckets = []
    group = []
    size = 0
    for mesh_id, mesh in enumerate(document["meshes"]):
        for primitive in mesh["primitives"]:
            cost = sum(sizes[i] for i in primitive_accessors(primitive))
            if group and size + cost > maximum:
                buckets.append(group)
                group = []
                size = 0
            group.append((mesh_id, primitive))
            size += cost
    if group:
        buckets.append(group)
    return buckets


def material_textures(material):
    for key, value in material.items():
        if isinstance(value, dict):
            if key.endswith("Texture") and "index" in value:
                yield value
            else:
                yield from material_textures(value)


def keep_materials(reduced, primitives):
    material_ids = sorted({primitive["material"] for primitive in primitives if "material" in primitive})
    material_lookup = {before: after for after, before in enumerate(material_ids)}
    for primitive in primitives:
        if "material" in primitive:
            primitive["material"] = material_lookup[primitive["material"]]
    reduced["materials"] = [reduced["materials"][index] for index in material_ids]
    bindings = [binding for material in reduced["materials"] for binding in material_textures(material)]
    texture_ids = sorted({binding["index"] for binding in bindings})
    texture_lookup = {before: after for after, before in enumerate(texture_ids)}
    for binding in bindings:
        binding["index"] = texture_lookup[binding["index"]]
    reduced["textures"] = [reduced["textures"][index] for index in texture_ids]
    image_sources = [resource for texture in reduced["textures"]
                     for resource in [texture, *texture.get("extensions", {}).values()] if "source" in resource]
    image_ids = sorted({resource["source"] for resource in image_sources})
    image_lookup = {before: after for after, before in enumerate(image_ids)}
    for resource in image_sources:
        resource["source"] = image_lookup[resource["source"]]
    reduced["images"] = [reduced["images"][index] for index in image_ids]


def remap_primitive(primitive, lookup):
    if "indices" in primitive:
        primitive["indices"] = lookup[primitive["indices"]]
    for attributes in [primitive["attributes"], *primitive.get("targets", [])]:
        for name, old_id in attributes.items():
            attributes[name] = lookup[old_id]


def subset(document, bucket):
    reduced = deepcopy(document)
    selected = {mesh_id: [] for mesh_id, _ in bucket}
    accessor_ids = sorted({i for _, primitive in bucket for i in primitive_accessors(primitive)})
    accessor_lookup = {old: new for new, old in enumerate(accessor_ids)}
    for mesh_id, primitive in bucket:
        reduced_primitive = deepcopy(primitive)
        remap_primitive(reduced_primitive, accessor_lookup)
        selected[mesh_id].append(reduced_primitive)
    mesh_lookup = {mesh_id: index for index, mesh_id in enumerate(selected)}
    reduced["meshes"] = [
        {**document["meshes"][mesh_id], "primitives": primitives} for mesh_id, primitives in selected.items()
    ]
    for index, node in enumerate(reduced["nodes"]):
        old_mesh = node.pop("mesh", None)
        node["extras"] = {**(node.get("extras") or {}), "libraryNode": index}
        if old_mesh in mesh_lookup:
            node["mesh"] = mesh_lookup[old_mesh]
    reduced["accessors"] = [reduced["accessors"][index] for index in accessor_ids]
    keep_materials(reduced, [primitive for mesh in reduced["meshes"] for primitive in mesh["primitives"]])
    source_views = reduced["bufferViews"]
    reduced["bufferViews"] = []
    for index, accessor in enumerate(reduced["accessors"]):
        reduced["bufferViews"].append(selected_view(document, accessor))
        accessor["bufferView"] = index
        accessor["byteOffset"] = 0
    for image in reduced["images"]:
        original = source_views[image["bufferView"]]
        image["bufferView"] = len(reduced["bufferViews"])
        reduced["bufferViews"].append(original.copy())
    return reduced


def write_subset(source, document, output):
    with source.open("rb") as input_stream, TemporaryFile(dir=output.parent) as binary:
        input_stream.seek(FILE_HEADER.size)
        json_size, _ = CHUNK_HEADER.unpack(input_stream.read(CHUNK_HEADER.size))
        bin_start = FILE_HEADER.size + CHUNK_HEADER.size * 2 + json_size
        for view in document["bufferViews"]:
            old_offset = view.get("byteOffset", 0)
            view["byteOffset"] = binary.tell()
            input_stream.seek(bin_start + old_offset)
            copy_range(input_stream, binary, view["byteLength"])
            write_padding(binary, view["byteLength"])
        size = binary.tell()
        document["buffers"][0]["byteLength"] = size
        payload = json.dumps(document, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        payload_size = len(payload) + (-len(payload) % 4)
        total = FILE_HEADER.size + CHUNK_HEADER.size * 2 + payload_size + size
        with output.open("wb") as stream:
            stream.write(FILE_HEADER.pack(b"glTF", 2, total))
            stream.write(CHUNK_HEADER.pack(payload_size, JSON_CHUNK))
            stream.write(payload)
            write_padding(stream, len(payload), b" ")
            stream.write(CHUNK_HEADER.pack(size, BIN_CHUNK))
            binary.seek(0)
            copy_range(binary, stream, size)


def convert(args):
    source = args.source.resolve()
    directory = args.output.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    document = glb_header(source)
    if document.get("animations") or document.get("skins") or len(document.get("buffers", [])) != 1:
        raise ValueError("Primitive partitioning requires a static GLB with one buffer")
    if any("sparse" in accessor for accessor in document["accessors"]):
        raise ValueError("Sparse accessors require a different partition strategy")
    if "EXT_meshopt_compression" in document.get("extensionsUsed", []):
        raise ValueError("Meshopt buffer bindings require a compression-aware partition")
    buckets = partition(document, args.partition_bytes)
    original_sha = sha256(source)
    reports = []
    for index, bucket in enumerate(buckets, 1):
        chunk = directory / f"part-{index:02d}.glb"
        output = directory / f"optimized-part-{index:02d}.glb"
        if not chunk.is_file():
            temporary = directory / f"part-{index:02d}.partial"
            write_subset(source, subset(document, bucket), temporary)
            temporary.replace(chunk)
        if not output.is_file():
            temporary = directory / f"optimized-part-{index:02d}.partial.glb"
            with output.with_suffix(".log").open("w", encoding="utf-8") as log:
                subprocess.run([str(args.gltfpack), "-i", str(chunk), "-o", str(temporary), "-si", str(args.ratio),
                                "-se", str(args.error), "-sv", "-slb", "-kn", "-km", "-ke", "-kv", "-noq"],
                               check=True, stdout=log, stderr=log, timeout=120)
            temporary.replace(output)
        before = glb_inventory(chunk)["triangles"]
        after = glb_inventory(output)["triangles"]
        reports.append({"input": chunk.name, "output": output.name, "before": before, "after": after,
                        "sha256": sha256(output)})
        print(f"part {index}/{len(buckets)}: {before} -> {after} triangles", flush=True)
        write_json(directory / "partitions.json", {"sourceSHA256": original_sha, "partitions": reports})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--gltfpack", type=Path, required=True)
    parser.add_argument("--partition-bytes", type=int, default=24 * 1024 * 1024)
    parser.add_argument("--ratio", type=float, default=0.12)
    parser.add_argument("--error", type=float, default=0.008)
    convert(parser.parse_args())
