"""Restore the original finger skin from the attributed source onto the fitted player LODs."""

from argparse import ArgumentParser
from hashlib import file_digest, sha256
import json
from pathlib import Path
import re
import struct

import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation


TYPES = {5121: "u1", 5123: "<u2", 5126: "<f4"}
WIDTHS = {"VEC3": 3, "VEC4": 4, "MAT4": 16}
FINGER = re.compile(r"[LR]_(?:Thumb|Index|Mid|Ring|Pinky)[123]")
SOURCE_HASH = "4432b8e785347fcb1b6040ebcdb01c342a8d7ea02a60e63e74448c580e0029b9"


def read_glb(path):
    raw = path.read_bytes()
    magic, version, size, json_size, kind = struct.unpack_from("<4sIII4s", raw)
    if (magic, version, size, kind) != (b"glTF", 2, len(raw), b"JSON"):
        raise ValueError(f"Unexpected GLB header in {path}")
    offset = 20 + json_size
    length, kind = struct.unpack_from("<I4s", raw, offset)
    if kind != b"BIN\0" or offset + 8 + length != len(raw):
        raise ValueError(f"Unexpected GLB buffer in {path}")
    return json.loads(raw[20:offset]), bytearray(raw[offset + 8:])


def accessor(doc, data, index):
    spec = doc["accessors"][index]
    view = doc["bufferViews"][spec["bufferView"]]
    dtype = np.dtype(TYPES[spec["componentType"]])
    width = WIDTHS[spec["type"]]
    return np.ndarray((spec["count"], width), dtype=dtype, buffer=data,
                      offset=view.get("byteOffset", 0) + spec.get("byteOffset", 0),
                      strides=(view.get("byteStride", dtype.itemsize * width), dtype.itemsize))


def write_glb(path, doc, data):
    data.extend(b"\0" * (-len(data) % 4))
    doc["buffers"][0]["byteLength"] = len(data)
    description = json.dumps(doc, separators=(",", ":")).encode()
    description += b" " * (-len(description) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(description) + len(data), len(description), b"JSON")
    path.write_bytes(header + description + struct.pack("<I4s", len(data), b"BIN\0") + data)


def restore(source, source_data, skin_attrs, source_labels, path, output):
    doc, data = read_glb(path)
    attrs = doc["meshes"][0]["primitives"][0]["attributes"]
    skin = doc["skins"][0]
    old_names = [doc["nodes"][index]["name"] for index in skin["joints"]]
    extra = [name for name in source_labels if FINGER.fullmatch(name) and name not in old_names]
    if len(old_names) != 30 or len(extra) != 26:
        raise ValueError(f"{path} must be one of the fitted 30-joint player LODs")

    source_skin = source["skins"][0]
    source_parents = {child: index for index, node in enumerate(source["nodes"]) for child in node.get("children", [])}
    source_indices = {node: index for index, node in enumerate(source_skin["joints"])}
    inverse_bind = accessor(source, source_data, source_skin["inverseBindMatrices"]).astype(np.float64)
    old_index = {name: index for index, name in enumerate(old_names)}
    full_index = old_index | {name: len(old_names) + index for index, name in enumerate(extra)}
    # Parent skin weights outside the match retain the existing fitted avatar's exact values.
    remaps = []
    for index in (old_index, full_index):
        mapping = []
        for source_node in source_skin["joints"]:
            while source_node in source_indices and source_labels[source_indices[source_node]] not in index:
                source_node = source_parents[source_node]
            name = source_labels[source_indices[source_node]] if source_node in source_indices else "Hip"
            mapping.append(index[name])
        remaps.append(np.array(mapping, dtype=np.uint8))
    old_map, full_map = remaps

    native_position, native_normal, native_joints, native_weights = [
        accessor(source, source_data, skin_attrs[key]) for key in ("POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0")
    ]
    restored_slots = full_map[native_joints]
    folded_slots = old_map[native_joints]
    hand_skin = np.any((restored_slots >= len(old_names)) & (native_weights > 0.00001), axis=1)
    tree = cKDTree(native_position[hand_skin])
    source_rows = np.flatnonzero(hand_skin)
    position = accessor(doc, data, attrs["POSITION"])
    normals = accessor(doc, data, attrs["NORMAL"])
    joints = accessor(doc, data, attrs["JOINTS_0"])
    weights = accessor(doc, data, attrs["WEIGHTS_0"])
    hand_slots = [old_index[f"{side}_{bone}"] for side in "LR" for bone in ("Hand", "Index1", "Thumb1")]
    game_rows = np.flatnonzero(np.any(np.isin(joints, hand_slots) & (weights > 0.00001), axis=1))
    restored = 0
    for row, matches in zip(game_rows, tree.query_ball_point(position[game_rows], 0.0001)):
        if not matches:
            continue
        current = np.bincount(joints[row], weights[row], minlength=len(old_names))
        ordered = sorted((source_rows[match] for match in matches),
                         key=lambda i: np.linalg.norm(normals[row] - native_normal[i]))
        for match in ordered:
            w = native_weights[match] / native_weights[match].sum()
            folded = np.bincount(folded_slots[match], w, minlength=len(old_names))
            if np.max(np.abs(folded - current)) > 0.00002:
                continue
            full = np.bincount(restored_slots[match], w, minlength=len(full_index))
            keep = np.argsort(-full, kind="stable")[:4]
            joints[row], weights[row] = keep, full[keep]
            restored += 1
            break
    unweighted = [name for name in extra if not np.any((joints == full_index[name]) & (weights > 0.00001))]
    if unweighted and path.name != "street-lod2.glb":
        raise ValueError(f"{path}: no vertices recovered for {', '.join(unweighted)}")

    name_to_node = dict(zip(old_names, skin["joints"]))
    new_bind = []
    for name in extra:
        index = source_labels.index(name)
        source_parent = source_indices[source_parents[source_skin["joints"][index]]]
        local = inverse_bind[source_parent].reshape(4, 4).T @ np.linalg.inv(inverse_bind[index].reshape(4, 4).T)
        parent = name_to_node[source_labels[source_parent]]
        node_id = len(doc["nodes"])
        doc["nodes"][parent].setdefault("children", []).append(node_id)
        doc["nodes"].append({"name": name, "translation": local[:3, 3].tolist(),
                             "rotation": Rotation.from_matrix(local[:3, :3]).as_quat().tolist()})
        name_to_node[name] = node_id
        skin["joints"].append(node_id)
        new_bind.append(inverse_bind[index])

    bind_index = skin["inverseBindMatrices"]
    bind = np.vstack([accessor(doc, data, bind_index), new_bind]).astype("<f4")
    del position, normals, joints, weights
    view = doc["accessors"][bind_index]["bufferView"]
    # Move the following embedded animation chunks by the exact matrix block growth.
    start = doc["bufferViews"][view]["byteOffset"]
    previous_size = doc["bufferViews"][view]["byteLength"]
    data[start:start + previous_size] = bind.tobytes()
    doc["bufferViews"][view]["byteLength"] = bind.nbytes
    doc["accessors"][bind_index]["count"] = len(bind)
    for spec in doc["bufferViews"]:
        if spec.get("byteOffset", 0) > start:
            spec["byteOffset"] += bind.nbytes - previous_size
    destination = output / path.name
    write_glb(destination, doc, data)
    print(f"{path.name}: {restored} reweighted vertices, {len(skin['joints'])} joints, SHA-256 {sha256(destination.read_bytes()).hexdigest()}")
    if unweighted:
        print(f"  Unweighted after distant mesh simplification: {', '.join(unweighted)}")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Original licensed Jungle Jim GLB")
    parser.add_argument("fitted", type=Path, help="Directory containing the 0.5.5 fitted street LODs")
    parser.add_argument("output", type=Path, help="Destination for the three adapted LODs")
    args = parser.parse_args()
    with args.source.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != SOURCE_HASH:
            parser.error("The source GLB must match the asset passport SHA-256")
    source, source_data = read_glb(args.source)
    labels = [re.sub(r"_0\d+$", "", source["nodes"][index]["name"].removeprefix("CC_Base_"))
              for index in source["skins"][0]["joints"]]
    skin = source["meshes"][3]["primitives"][0]["attributes"]
    args.output.mkdir(parents=True, exist_ok=True)
    for level in range(3):
        restore(source, source_data, skin, labels, args.fitted / f"street-lod{level}.glb", args.output)


if __name__ == "__main__":
    main()
