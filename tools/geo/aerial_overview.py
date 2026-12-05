"""Build paged 512 m overview terrain from the public regional and oblast assets."""

from array import array
from hashlib import sha256
from pathlib import Path
from struct import pack, unpack_from
import gzip
import json
import math
import sys


STEP = 512
PAGE_CELLS = 64
TILE_CELLS = 4
BUILDING_STEP = 256
PAGE_BUILDINGS = 512
HYDRO_STEP = 32
HYDRO_NODES = 64
HYDRO_BYTES = HYDRO_NODES**2 // 4
HYDRO_PADDING = 6144
LAND = {"farmland": 2, "grass": 2, "meadow": 2, "wood": 3, "park": 3,
        "residential": 4, "commercial": 4, "industrial": 4, "rail-yard": 4,
        "wetland": 5, "water": 6}


def digest(data):
    return sha256(data).hexdigest()


def checked(path, expected):
    data = path.read_bytes()
    if digest(data) != expected:
        raise ValueError(f"Source checksum mismatch: {path}")
    return data


def inside(x, z, ring):
    hit = False
    a, b = ring[-1]
    for c, d in ring:
        if (b > z) != (d > z) and x < (c - a) * (z - b) / (d - b) + a:
            hit = not hit
        a, b = c, d
    return hit


def inside_polygon(x, z, rings):
    return inside(x, z, rings[0]) and not any(inside(x, z, r) for r in rings[1:])


def legacy_water(p2, manifest):
    water = {}
    for url in sorted({row["url"] for row in manifest["cells"]}):
        packet = json.loads((p2 / url).read_bytes())
        if "features" in packet:
            records = packet["features"]["surfaces"]
        elif "cells" in packet:
            records = [s for cell in packet["cells"].values() for s in cell["surfaces"]]
        else:
            records = packet["surfaces"]
        for surface in records:
            if surface["kind"] == "water":
                water[surface["id"]] = surface
    return list(water.values())


def water_bounds(water):
    rows = []
    for surface in water:
        x, z = zip(*surface["rings"][0])
        rows.append((min(x), min(z), max(x), max(z), surface["rings"]))
    return rows


def wet_at(x, z, shapes):
    return any(x0 <= x <= x1 and z0 <= z <= z1 and inside_polygon(x, z, rings)
               for x0, z0, x1, z1, rings in shapes)


def build(world, output):
    region_root = world / "region"
    oblast_root = world / "oblast"
    sources = [region_root / "manifest.json", oblast_root / "catalog.json", world / "p2/manifest.json"]
    source_bytes = [path.read_bytes() for path in sources]
    region, oblast, legacy = map(json.loads, source_bytes)
    legacy_size = legacy["cellSize"]
    legacy_cells = {tuple(map(int, row["id"][1:].split("_"))) for row in legacy["cells"]}
    inherited_water = water_bounds(legacy_water(world / "p2", legacy))
    legacy_box = legacy["bounds"]
    b = oblast["bounds"]
    x0, z0 = (math.floor(b[key] / (PAGE_CELLS * STEP)) * PAGE_CELLS for key in ("minX", "minZ"))
    x1, z1 = (math.ceil(b[key] / (PAGE_CELLS * STEP)) * PAGE_CELLS for key in ("maxX", "maxZ"))
    width = x1 - x0 + 1
    heights = array("H", [65535]) * (width * (z1 - z0 + 1))
    land = bytearray((width - 1) * (z1 - z0))
    silhouettes = {}
    hydro_pages = {}

    def in_legacy(x, z):
        return (math.floor(x / legacy_size), math.floor(z / legacy_size)) in legacy_cells

    def insert_hydro(ix, iz, data, x, z):
        bounds = legacy_box
        if (x + 2048 < bounds["minX"] - HYDRO_PADDING or x > bounds["maxX"] + HYDRO_PADDING
                or z + 2048 < bounds["minZ"] - HYDRO_PADDING or z > bounds["maxZ"] + HYDRO_PADDING):
            return
        regional_water = water_bounds(s for s in data["surfaces"] if s["kind"] == "water")
        mask = bytearray(HYDRO_BYTES)
        for j in range(HYDRO_NODES):
            for i in range(HYDRO_NODES):
                cx, cz = x+(i+.5)*HYDRO_STEP, z+(j+.5)*HYDRO_STEP
                if in_legacy(cx, cz):
                    kind = 2 if wet_at(cx, cz, inherited_water) else 1
                elif any(inside_polygon(cx, cz, polygon) for polygon in data["coverage"]):
                    kind = 2 if wet_at(cx, cz, regional_water) else 1
                else:
                    continue
                index = j*HYDRO_NODES+i
                mask[index//4] |= kind << (2*(index%4))
        if any(mask):
            hydro_pages.setdefault((ix//16, iz//16), {})[(iz%16)*16+ix%16] = mask

    def insert(ix, iz, data, dem, base=False):
        col, row = ix * TILE_CELLS - x0, iz * TILE_CELLS - z0
        x, z = ix * 2048, iz * 2048
        if dem:
            nodes = math.isqrt(len(dem) // 2)
            spacing = (nodes - 1) // TILE_CELLS
            for j in range(TILE_CELLS + 1):
                for i in range(TILE_CELLS + 1):
                    raw = unpack_from("<H", dem, 2 * spacing * (j * nodes + i))[0]
                    if raw == 65535:
                        raise ValueError("Incomplete source DEM")
                    at = (row + j) * width + col + i
                    if base or heights[at] == 65535:
                        heights[at] = raw
        colors = [[0] * TILE_CELLS for _ in range(TILE_CELLS)]
        for j in range(TILE_CELLS):
            for i in range(TILE_CELLS):
                px, pz = x + (i + .5) * STEP, z + (j + .5) * STEP
                if base and in_legacy(px, pz):
                    colors[j][i] = 6 if wet_at(px, pz, inherited_water) else 1
                elif any(inside_polygon(px, pz, polygon) for polygon in data["coverage"]):
                    colors[j][i] = 1
        if base:
            insert_hydro(ix, iz, data, x, z)
        for s in data["surfaces"]:
            kind = LAND.get(s["kind"], 0)
            if not kind:
                continue
            rings = s["rings"]
            sx, sz = zip(*rings[0])
            min_i = max(0, math.ceil((min(sx) - x) / STEP - .5))
            max_i = min(TILE_CELLS - 1, math.floor((max(sx) - x) / STEP - .5))
            min_j = max(0, math.ceil((min(sz) - z) / STEP - .5))
            max_j = min(TILE_CELLS - 1, math.floor((max(sz) - z) / STEP - .5))
            for j in range(min_j, max_j + 1):
                for i in range(min_i, max_i + 1):
                    if 0 < colors[j][i] < kind and inside_polygon(x + (i + .5) * STEP, z + (j + .5) * STEP, rings):
                        colors[j][i] = kind
        for j, cells in enumerate(colors):
            for i, kind in enumerate(cells):
                if kind:
                    at = (row + j) * (width - 1) + col + i
                    land[at] = kind
        for house in data["buildings"]:
            if house["kind"] == "construction" or house.get("part") or house["height"] < 3:
                continue
            bx, bz = zip(*house["rings"][0])
            px, pz = round((min(bx) + max(bx)) / 2), round((min(bz) + max(bz)) / 2)
            if not x <= px < x + 2048 or not z <= pz < z + 2048:
                continue
            w, d, h = (max(3, min(255, round(v))) for v in (max(bx) - min(bx), max(bz) - min(bz), house["height"]))
            cell = px // BUILDING_STEP, pz // BUILDING_STEP
            importance = w * d * h
            current = silhouettes.get(cell)
            if current and current[0] >= importance:
                continue
            color = 1 if house["kind"] in {"industrial", "warehouse", "commercial"} else 0
            silhouettes[cell] = importance, px, pz, w, d, h, color

    for px, pz, _, index_hash in oblast["pages"]:
        name = f"p{px}_{pz}"
        index = json.loads(checked(oblast_root / "pages" / f"{name}.{index_hash[:16]}.json", index_hash))
        pack_hash = index["packSha256"]
        packed_data = checked(oblast_root / "pages" / f"{name}.{pack_hash[:16]}.bin", pack_hash)
        for slot, offset, size, part_hash in index["tiles"]:
            part = packed_data[offset:offset + size]
            if digest(part) != part_hash:
                raise ValueError(f"Source member checksum mismatch: {name}/{slot}")
            value = gzip.decompress(part)
            length = unpack_from("<H", value)[0]
            insert(px * 8 + slot % 8, pz * 8 + slot // 8, json.loads(value[2 + length:]), value[2:2 + length])

    for ref in region["tiles"]:
        data = gzip.decompress(checked(region_root / ref["url"], ref["sha256"]))
        dem = gzip.decompress(checked(region_root / ref["terrainUrl"], ref["terrainSha256"]))
        insert(ref["ix"], ref["iz"], json.loads(data), dem, True)

    output.mkdir(parents=True, exist_ok=True)
    by_page = {}
    for silhouette in silhouettes.values():
        _, px, pz, *_ = silhouette
        key = px // (PAGE_CELLS * STEP), pz // (PAGE_CELLS * STEP)
        by_page.setdefault(key, []).append(silhouette)
    result = []
    buildings = 0
    for z in range(z0, z1, PAGE_CELLS):
        for x in range(x0, x1, PAGE_CELLS):
            px, pz = x // PAGE_CELLS, z // PAGE_CELLS
            col, row = x - x0, z - z0
            cells = b"".join(land[(row + j) * (width - 1) + col:(row + j) * (width - 1) + col + PAGE_CELLS]
                             for j in range(PAGE_CELLS))
            if not any(cells):
                continue
            nodes = array("H")
            for j in range(PAGE_CELLS + 1):
                start = (row + j) * width + col
                nodes.extend(heights[start:start + PAGE_CELLS + 1])
            for j in range(PAGE_CELLS):
                for i in range(PAGE_CELLS):
                    corner = j * (PAGE_CELLS + 1) + i
                    if cells[j * PAGE_CELLS + i] and any(nodes[corner + d] == 65535 for d in (0, 1, 65, 66)):
                        raise ValueError(f"Missing occupied cell height at {px}/{pz}/{i}/{j}")
            if sys.byteorder != "little":
                nodes.byteswap()
            rows = sorted(by_page.get((px, pz), []), key=lambda row: -row[0])[:PAGE_BUILDINGS]
            shapes = b"".join(pack("<HHBBBB", sx - x * STEP, sz - z * STEP, w, d, h, color)
                              for _, sx, sz, w, d, h, color in rows)
            hydro = hydro_pages.get((px, pz), {})
            payload = (nodes.tobytes() + cells + pack("<H", len(rows)) + shapes + pack("<H", len(hydro))
                       + b"".join(bytes([slot]) + mask for slot, mask in sorted(hydro.items())))
            buildings += len(rows)
            sha = digest(payload)
            (output / f"q{px}_{pz}.{sha[:16]}.bin").write_bytes(payload)
            result.append([px, pz, sha])
    metadata = {"schemaVersion": 3, "step": STEP, "cells": PAGE_CELLS, "pages": result,
                "sourceSHA256": {path.parent.name: digest(data) for path, data in zip(sources, source_bytes)}}
    (output / "index.json").write_text(json.dumps(metadata, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"Aerial overview: {len(result)} pages, {buildings:,} building silhouettes, "
          f"{sum(map(len, hydro_pages.values()))} hydro tiles, "
          f"{sum(p.stat().st_size for p in output.iterdir()):,} bytes")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2] / "apps/web/public/world"
    build(root, Path(sys.argv[1]) if len(sys.argv) == 2 else root / "aerial")
