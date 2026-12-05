"""Build the TVZ coach meshes from the attributed Nikcore Sketchfab archive.

Usage: python tools/assets/build-rail-coach.py original.glb output.glb
The authored GLB is immutable. The output uses metres with railhead at y=0.
"""

import argparse
import hashlib
import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np


SOURCE_SHA = "3990874fc57136611b64faa1d1f71189325023c3dd5d1d01af4b8e7245fd3303"
BODY_WIDTH = 3.104
BODY_LENGTH = 24.950
BODY_X = 0.9504
BODY_Z = (-4.4861, 14.0095)
DOOR_Z = (-11.77, 11.63)
DOOR_HALF_WIDTH = 0.415
FLOOR_Y = 1.32
DOOR_HEAD_Y = 3.28


def read_source(source):
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != SOURCE_SHA:
        raise ValueError("Input is not the verified Nikcore original")
    json_length, = struct.unpack_from("<I", data, 12)
    document = json.loads(data[20:20 + json_length])
    binary = memoryview(data)[28 + json_length:]

    def read_accessor(key):
        spec = document["accessors"][key]
        view = document["bufferViews"][spec["bufferView"]]
        dtype = np.dtype({5123: "<u2", 5125: "<u4", 5126: "<f4"}[spec["componentType"]])
        width = {"SCALAR": 1, "VEC3": 3}[spec["type"]]
        return np.ndarray(
            (spec["count"], width), dtype=dtype, buffer=binary,
            offset=view.get("byteOffset", 0) + spec.get("byteOffset", 0),
            strides=(view.get("byteStride", width * dtype.itemsize), dtype.itemsize),
        )

    def read_node(key, parent):
        node = document["nodes"][key]
        matrix = np.array(node.get("matrix", np.eye(4).flatten())).reshape(4, 4).T
        world = parent @ matrix
        if "mesh" in node:
            for primitive in document["meshes"][node["mesh"]]["primitives"]:
                positions = read_accessor(primitive["attributes"]["POSITION"])
                positions = positions @ world[:3, :3].T + world[:3, 3]
                indices = read_accessor(primitive["indices"]).reshape(-1, 3)
                yield key, node["name"], positions[indices]
        for child in node.get("children", []):
            yield from read_node(child, world)

    for key in document["scenes"][document["scene"]]["nodes"]:
        yield from read_node(key, np.eye(4))


def clip(polygon, normal, threshold):
    result = []
    if not len(polygon):
        return result
    for start, end in zip(polygon, [*polygon[1:], polygon[0]]):
        a, b = float(start @ normal) - threshold, float(end @ normal) - threshold
        if a >= 0:
            result.append(start)
        if (a >= 0) != (b >= 0):
            result.append(start + (end - start) * (a / (a - b)))
    return result


def cut_door(polygon, z):
    kept = []
    inside = polygon
    planes = (
        (np.array([0, 0, 1]), z - DOOR_HALF_WIDTH),
        (np.array([0, 0, -1]), -z - DOOR_HALF_WIDTH),
        (np.array([0, 1, 0]), FLOOR_Y - 0.15),
        (np.array([0, -1, 0]), -DOOR_HEAD_Y),
    )
    for normal, distance in planes:
        cut = clip(inside, -normal, -distance)
        if len(cut) >= 3:
            kept.append(cut)
        inside = clip(inside, normal, distance)
        if len(inside) < 3:
            break
    return kept


def paint_shell(polygon):
    """Keep the diagonal red-to-silver edge on the cut, rather than grading triangles."""
    deck = np.array([0, 1, 0])
    skirt = clip(polygon, -deck, -1.75)
    crown = clip(polygon, deck, 3.60)
    middle = clip(clip(polygon, deck, 1.75), -deck, -3.60)
    yield "Graphite Skirt", skirt
    yield "Roof", crown
    fore = np.array([0, -0.49, 1])
    aft = np.array([0, 0.49, -1])
    yield "Traffic Red", clip(middle, fore, 7.72)
    yield "Traffic Red", clip(middle, aft, 10.54)
    yield "Silver Body", clip(clip(middle, -fore, -7.72), -aft, -10.54)


def coach_meshes(source):
    polygons = defaultdict(list)
    source_z = sum(BODY_Z) / 2
    for key, name, raw in read_source(source):
        triangles = raw.copy()
        if key in {5, 6}:
            triangles -= [0, .456215, -1.1405]
            triangles *= [1.045, .95 / .91243, .95 / .91243]
            polygons["axle", "Tyre" if key == 5 else "Bogie"].extend(triangles)
            continue
        if key in {8, 9, 10, 12, 13, 15, 16}:
            triangles -= [0, 0, -1.9008]
            triangles *= [1.045, 1.04, 2.50 / 1.5207]
            polygons["bogie", "Bogie"].extend(triangles)
            continue
        if 5 <= key <= 32 or 111 <= key <= 127 or key in {132, 133, 137, 139}:
            continue
        triangles[:, :, 0] *= BODY_WIDTH / (BODY_X * 2)
        triangles[:, :, 2] = (triangles[:, :, 2] - source_z) * BODY_LENGTH / (BODY_Z[1] - BODY_Z[0])
        triangles[:, :, 1] = np.interp(
            triangles[:, :, 1], [0, .99, 1.4034, 2.184, 3.0223, 3.3836, 3.9538, 4.2],
            [0, 1.05, FLOOR_Y, 2.16, 3.22, 3.70, 4.31, 4.47],
        )
        if key in {146, 147, 155, 156}:
            sign = -1 if key < 150 else 1
            triangles[:, :, 0] *= .70
            triangles[:, :, 1] -= 1.14
            triangles[:, :, 2] -= 12.75 * sign
            polygons["coupler-rear" if sign < 0 else "coupler-front", "Bogie"].extend(triangles)
            continue
        if "Monorail" in name:
            # Kit sections include crosswise caps and false floors. Keep the side
            # panels, window jambs and panes, and remove the obstructions.
            laterals = np.all(triangles[:, :, 0] > 1.13, axis=1) | np.all(triangles[:, :, 0] < -1.13, axis=1)
            triangles = triangles[laterals]
        if key in {57, 58, 64, 70, 73, 79, 93, 95, 98, 100, 106, 109}:
            # Spacer blocks close the kit assembly on each transverse seam.
            # Only the near and far side faces belong to the vehicle skin.
            laterals = np.all(triangles[:, :, 0] > 1.13, axis=1) | np.all(triangles[:, :, 0] < -1.13, axis=1)
            triangles = triangles[laterals]
        if key in {71, 96, 107}:
            laterals = np.all(triangles[:, :, 0] > 1.13, axis=1) | np.all(triangles[:, :, 0] < -1.13, axis=1)
            triangles = triangles[laterals | np.all(triangles[:, :, 1] <= FLOOR_Y, axis=1)]
        if "glass" in name.lower():
            polygons["glazing", "Glazing"].extend(triangles)
        elif 57 <= key <= 109 and key not in {102, 103}:
            for triangle in triangles:
                parts = [triangle]
                if np.all(np.abs(triangle[:, 0]) > 1.40):
                    for z in DOOR_Z:
                        if triangle[:, 2].max() >= z - DOOR_HALF_WIDTH and triangle[:, 2].min() <= z + DOOR_HALF_WIDTH:
                            parts = [fragment for part in parts for fragment in cut_door(part, z)]
                for part in parts:
                    for material, fragment in paint_shell(part):
                        if len(fragment) >= 3:
                            polygons["body", material].append(fragment)
        else:
            material = "Roof" if key in {102, 103} or 168 <= key <= 222 else "Bogie"
            mesh = "fittings" if 34 <= key <= 55 or key >= 168 else "body"
            if key in {135, 161}:
                material = "Gangway"
            elif key in {129, 163}:
                material = "Silver Body"
            polygons[mesh, material].extend(triangles)
    x_wall = BODY_WIDTH / 2 - .014
    lower, upper = 1.17, 1.63
    stations = [
        -BODY_LENGTH / 2,
        DOOR_Z[0] - DOOR_HALF_WIDTH, DOOR_Z[0] + DOOR_HALF_WIDTH,
        DOOR_Z[1] - DOOR_HALF_WIDTH, DOOR_Z[1] + DOOR_HALF_WIDTH,
        BODY_LENGTH / 2,
    ]
    for side in [-1, 1]:
        x = side * x_wall
        for start, end in zip(stations[::2], stations[1::2]):
            polygon = np.array([[x, lower, start], [x, upper, start], [x, upper, end], [x, lower, end]])
            polygons["body", "Graphite Skirt"].append(polygon if side < 0 else polygon[::-1])
    for z in [-BODY_LENGTH / 2, BODY_LENGTH / 2]:
        for x0, x1 in [(-BODY_WIDTH / 2, -.64), (.64, BODY_WIDTH / 2)]:
            for y0, y1, material in [(1.05, 1.75, "Graphite Skirt"), (1.75, 3.70, "Roof")]:
                polygon = np.array([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]])
                polygons["body", material].append(polygon if z > 0 else polygon[::-1])
    return polygons


MATERIALS = {
    "Silver Body": ([.55, .59, .63, 1], .30, .55),
    "Traffic Red": ([.59, .025, .028, 1], .16, .56),
    "Graphite Skirt": ([.075, .085, .095, 1], .28, .72),
    "Roof": ([.17, .18, .20, 1], .27, .75),
    "Gangway": ([.04, .045, .05, 1], .05, .78),
    "Bogie": ([.055, .061, .065, 1], .29, .68),
    "Tyre": ([.14, .16, .17, 1], .72, .53),
    "Glazing": ([.57, .72, .77, .31], .03, .17),
}


def export_glb(path, polygons):
    asset = {
        "version": "2.0", "generator": "Siberian Kino rail coach conversion",
        "extras": {
            "author": "Nikcore (@nikcore76)",
            "license": "CC BY 4.0, https://creativecommons.org/licenses/by/4.0/",
            "source": "https://sketchfab.com/3d-models/passenger-wagon-low-poly-model-31c0e3e63ae84771869c8ac7d89c9018",
            "sourceSha256": SOURCE_SHA,
            "changes": "Metric calibration, stripped duplicate caps, cut door apertures, repainted housing, separated suspension axles and couplers.",
        },
    }
    gltf = {"asset": asset, "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [],
            "materials": [], "buffers": [], "bufferViews": [], "accessors": []}
    buffer = bytearray()

    def add_accessor(values, name):
        ix = len(gltf["bufferViews"])
        blob = values.astype("<f4").tobytes()
        gltf["bufferViews"].append({"buffer": 0, "byteOffset": len(buffer), "byteLength": len(blob), "target": 34962})
        buffer.extend(blob)
        position = {"min": values.min(axis=0).tolist(), "max": values.max(axis=0).tolist()} if name == "POSITION" else {}
        gltf["accessors"].append({"bufferView": ix, "componentType": 5126, "count": len(values), "type": "VEC3", **position})
        return len(gltf["accessors"]) - 1

    for name, (color, metal, roughness) in MATERIALS.items():
        material = {"name": name, "doubleSided": True, "pbrMetallicRoughness": {
            "baseColorFactor": color, "metallicFactor": metal, "roughnessFactor": roughness,
        }}
        if color[3] < 1:
            material["alphaMode"] = "BLEND"
        gltf["materials"].append(material)

    for mesh in dict.fromkeys(key[0] for key in polygons):
        primitives = []
        for material in MATERIALS:
            triangles = [
                [polygon[0], polygon[corner - 1], polygon[corner]]
                for polygon in polygons[mesh, material] for corner in range(2, len(polygon))
            ]
            if not triangles:
                continue
            faces = np.array(triangles)
            normals = np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0])
            lens = np.linalg.norm(normals, axis=1)
            keep = lens > 1e-9
            faces = faces[keep]
            if not len(faces):
                continue
            normals = np.repeat(normals[keep] / lens[keep, None], 3, axis=0)
            primitives.append({"mode": 4, "material": list(MATERIALS).index(material), "attributes": {
                "POSITION": add_accessor(faces.reshape(-1, 3), "POSITION"), "NORMAL": add_accessor(normals, "NORMAL"),
            }})
        gltf["meshes"].append({"name": mesh, "primitives": primitives})
        gltf["nodes"].append({"name": mesh, "mesh": len(gltf["meshes"]) - 1})
        gltf["scenes"][0]["nodes"].append(len(gltf["nodes"]) - 1)
    gltf["buffers"].append({"byteLength": len(buffer)})
    encoded = json.dumps(gltf, separators=(",", ":")).encode("utf8")
    encoded += b" " * (-len(encoded) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(
        struct.pack("<4sII", b"glTF", 2, 28 + len(encoded) + len(buffer))
        + struct.pack("<I4s", len(encoded), b"JSON") + encoded
        + struct.pack("<I4s", len(buffer), b"BIN\0") + buffer
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    export_glb(args.output, coach_meshes(args.source))


if __name__ == "__main__":
    main()
