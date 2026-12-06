"""Export the Jan 2022 OSM railway layer to the game transport format."""

import argparse
import gzip
import hashlib
import heapq
import json
import math
import struct
from functools import lru_cache
from pathlib import Path


def terrain_sampler(world):
    region = world / "region"
    manifest = json.loads((region / "manifest.json").read_bytes())
    region_tiles = {(t["ix"], t["iz"]): t["terrainUrl"] for t in manifest["tiles"]}
    oblast = world / "oblast"
    catalog = json.loads((oblast / "catalog.json").read_bytes())
    pages = {(x, z): (int(mask, 16), sha) for x, z, mask, sha in catalog["pages"]}
    reference = manifest["referenceHeightM"]
    central = json.loads((world / "p2" / "manifest.json").read_bytes())
    central_boxes = [cell["bounds"] for cell in central["cells"]]

    @lru_cache(maxsize=32)
    def terrain_weight(x, z):
        closest = min(math.hypot(max(b["minX"] - x, x - b["maxX"], 0),
                                 max(b["minZ"] - z, z - b["maxZ"], 0)) for b in central_boxes)
        t = min(1, closest / 512)
        return t * t * (3 - 2 * t)

    @lru_cache(maxsize=16)
    def heights(ix, iz):
        if path := region_tiles.get((ix, iz)):
            raw = (region / path).read_bytes()
            raw = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
        else:
            px, pz = ix // 8, iz // 8
            slot = (iz % 8) * 8 + ix % 8
            page = pages.get((px, pz))
            if not page or not page[0] & (1 << slot):
                return None
            stem = f"p{px}_{pz}."
            index = json.loads((oblast / "pages" / (stem + page[1][:16] + ".json")).read_bytes())
            _, offset, length, _ = next(row for row in index["tiles"] if row[0] == slot)
            with (oblast / "pages" / (stem + index["packSha256"][:16] + ".bin")).open("rb") as fd:
                fd.seek(offset)
                tile = gzip.decompress(fd.read(length))
            size, = struct.unpack_from("<H", tile)
            raw = tile[2:2 + size]
        n = math.isqrt(len(raw) // 2)
        return (n, struct.unpack(f"<{n * n}H", raw)) if n in {17, 33, 65} else None

    def sample(x, z):
        ix, iz = math.floor(x / 2048), math.floor(z / 2048)
        tile = heights(ix, iz)
        if not tile:
            return None
        n, h = tile
        gx, gz = (x / 2048 - ix) * (n - 1), (z / 2048 - iz) * (n - 1)
        i, j = min(n - 2, int(gx)), min(n - 2, int(gz))
        u, v = gx - i, gz - j
        a = j * n + i
        local = ix >= -9 and ix <= 4 and iz >= -8 and iz <= 5
        def weighted(index):
            weight = terrain_weight((ix + index % n / (n - 1)) * 2048,
                                    (iz + index // n / (n - 1)) * 2048) if local else 1
            return (h[index] - reference * 100) * weight
        value = (weighted(a) * (1 - u - v) + weighted(a + 1) * u + weighted(a + n) * v if u + v <= 1
                 else weighted(a + n + 1) * (u + v - 1) + weighted(a + n) * (1 - u) + weighted(a + 1) * (1 - v))
        return round(value)

    return sample


def fit_profiles(ways, nodes, sample):
    """Fit a continuous grade envelope in the game datum across shared OSM nodes."""
    vertex_by_node, links, targets, layouts = {}, [], [], {}
    observed = 0

    def vertex(x, z, node, rise):
        nonlocal observed
        height = sample(x, z)
        observed += height is not None
        if node is not None and node in vertex_by_node:
            i = vertex_by_node[node]
            previous, offset = targets[i]
            if abs(rise) > abs(offset):
                targets[i] = previous, rise
            return i
        point = len(links)
        links.append([])
        targets.append((height, rise))
        if node is not None:
            vertex_by_node[node] = point
        return point

    for way, gauge, _, _, structure, layer, ids in ways:
        walk, s = [], 0.0
        offset = max(1, layer) * 580 if structure == "bridge" else min(-1, layer) * 620 if structure == "tunnel" else layer * 450
        for a, b in zip(ids, ids[1:]):
            x, z = nodes[str(a)][2:]
            bx, bz = nodes[str(b)][2:]
            length = math.hypot(bx - x, bz - z)
            count = max(1, math.ceil(length / 16))
            for i in range(count):
                t = i / count
                walk.append((s + length * t, vertex(x + (bx - x) * t, z + (bz - z) * t, a if i == 0 else None, offset)))
            s += length
        walk.append((s, vertex(*nodes[str(ids[-1])][2:], ids[-1], offset)))
        layouts[way] = walk
        for (a, first), (b, last) in zip(walk, walk[1:]):
            toll = (b - a) * (6 if gauge < 1200 else 3.5)
            links[first].append((last, toll))
            links[last].append((first, toll))

    def envelope(sign):
        estimate = [math.inf if observed is None else sign * (observed + rise) for observed, rise in targets]
        work = [(value, i) for i, value in enumerate(estimate) if math.isfinite(value)]
        heapq.heapify(work)
        while work:
            height, index = heapq.heappop(work)
            if height != estimate[index]:
                continue
            for next_index, toll in links[index]:
                candidate = height + toll
                if candidate < estimate[next_index]:
                    estimate[next_index] = candidate
                    heapq.heappush(work, (candidate, next_index))
        return estimate

    low, negative_high = envelope(1), envelope(-1)
    fitted = [round((a - b) / 2) if math.isfinite(a) and math.isfinite(b) else None for a, b in zip(low, negative_high)]
    profiles = {str(way): [value for s, node in walk for value in (round(s * 100), fitted[node])]
                for way, walk in layouts.items()}
    evidence = {"gradeLimitPercent": 3.5, "narrowGaugeLimitPercent": 6, "terrainObservations": observed,
                "samples": sum(len(walk) for walk in layouts.values()), "terrainSource": "Published game Copernicus DSM"}
    return profiles, evidence


def export(source, raw_directory, world_directory, platform_evidence, crossing_evidence):
    topology = json.loads(source.read_bytes())
    nodes = topology["nodes"]
    features = topology["features"]
    ways = []
    used_nodes = set()
    for way_id, (_, _, tags, node_ids) in topology["ways"].items():
        if tags.get("railway") not in {"rail", "narrow_gauge"}:
            continue
        used_nodes.update(node_ids)
        gauge = tags.get("gauge", "")
        gauge = int(gauge) if gauge.isdigit() else (750 if tags["railway"] == "narrow_gauge" else 1520)
        wire = {"contact_line": "contact", "rail": "third-rail", "no": "none"}.get(tags.get("electrified"), "unknown")
        voltage = tags.get("voltage", "")
        structure = "ground"
        for kind in ("bridge", "tunnel"):
            if tags.get(kind, "no") != "no":
                structure = kind
        layer = tags.get("layer", "0")
        ways.append([int(way_id), gauge, wire, int(voltage) if voltage.isdigit() else None, structure,
                     int(layer) if layer.lstrip("-").isdigit() else 0, node_ids])

    def points(feature):
        if "node" in feature:
            return [nodes[str(feature["node"])][2:]]
        if "nodes" in feature:
            return [nodes[str(node)][2:] for node in feature["nodes"] if str(node) in nodes]
        pieces = []
        for member in feature.get("members", []):
            path = features.get(f'{member["type"]}/{member["ref"]}')
            if member["role"] not in {"outer", ""}:
                continue
            if path and "nodes" in path:
                pieces.append(points(path))
            elif member.get("geometry"):
                from pyproj import Transformer
                project = Transformer.from_crs("EPSG:4326", topology["projection"], always_xy=True)
                converted = [project.transform(p["lon"], p["lat"]) for p in member["geometry"]]
                o = topology["origin"]
                pieces.append([[round(x - o["easting"], 2), round(o["northing"] - y, 2)] for x, y in converted])
        if pieces:
            ring = pieces.pop(0)
            while pieces:
                for i, piece in enumerate(pieces):
                    if piece and ring[-1] in (piece[0], piece[-1]):
                        if ring[-1] == piece[-1]:
                            piece = list(reversed(piece))
                        ring.extend(piece[1:])
                        pieces.pop(i)
                        break
                else:
                    break
            return ring
        return []

    platforms, stations, switches = [], [], []
    for key, feature in features.items():
        tags = feature["tags"]
        kind = tags.get("railway")
        if kind == "switch" and feature.get("node") in used_nodes:
            switches.append(feature["node"])
        if kind not in {"platform", "station", "halt"} or any(tags.get(mode) == "yes" for mode in ("subway", "tram")):
            continue
        # The January snapshot includes untyped underground metro footways
        # tagged as platforms. They belong to the metro system.
        if tags.get("train") != "yes" and (tags.get("tunnel") == "yes" or tags.get("layer", "").startswith("-")):
            continue
        geometry = points(feature)
        if not geometry:
            continue
        if kind == "platform":
            platforms.append([key, tags.get("name"), tags.get("ref"), tags.get("height"), tags.get("shelter"), geometry])
        else:
            stations.append([key, tags.get("name"), geometry[0]])

    if platform_evidence:
        from pyproj import Transformer
        o = topology["origin"]
        project = Transformer.from_crs("EPSG:4326", topology["projection"], always_xy=True)
        evidence = json.loads(platform_evidence.read_bytes())
        for entry in evidence["platforms"]:
            if any(platform[0] == entry["id"] for platform in platforms):
                continue
            xy = [project.transform(lon, lat) for lon, lat in entry["longitudeLatitude"]]
            shape = [[round(x - o["easting"], 2), round(o["northing"] - y, 2)] for x, y in xy]
            platforms.append([entry["id"], entry["name"], None, None, "no", shape,
                              entry["stationId"], entry["visualStyle"]])
            stations.append([entry["stationId"], entry["name"], entry["stationWorld"]])

    crossings = {}
    if crossing_evidence:
        rows = json.loads(crossing_evidence.read_bytes())
        for node_id, _, timestamp, kind, barrier in rows["crossings"]:
            if node_id in used_nodes and timestamp <= topology["dataEpoch"]:
                crossings[node_id] = [node_id, kind, barrier]
    if raw_directory:
        for file in sorted(raw_directory.glob("*.overpass.json")):
            payload = json.loads(file.read_bytes())
            for element in payload.get("elements", []):
                if element["type"] != "node" or element["id"] not in used_nodes:
                    continue
                tags = element.get("tags", {})
                kind = tags.get("railway")
                if kind in {"level_crossing", "crossing"}:
                    crossings[element["id"]] = [element["id"], kind, tags.get("crossing:barrier")]

    profiles, profile_evidence = {}, None
    if world_directory:
        profiles, profile_evidence = fit_profiles(ways, nodes, terrain_sampler(world_directory))

    return {
        "schemaVersion": 1, "epoch": topology["dataEpoch"], "projection": topology["projection"],
        "origin": topology["origin"], "attribution": topology["attribution"], "license": topology["license"],
        "topologySha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "nodes": {str(node): nodes[str(node)][2:] for node in sorted(used_nodes)},
        "ways": ways, "platforms": platforms, "stations": stations, "switches": sorted(set(switches)),
        "crossings": [crossings[node] for node in sorted(crossings)],
        "profiles": profiles,
        "profileEvidence": profile_evidence,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("topology", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--raw-directory", type=Path)
    parser.add_argument("--world-directory", type=Path)
    parser.add_argument("--platform-evidence", type=Path)
    parser.add_argument("--crossing-evidence", type=Path)
    args = parser.parse_args()
    data = export(args.topology, args.raw_directory, args.world_directory, args.platform_evidence, args.crossing_evidence)
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.destination.with_suffix(".tmp")
    body = (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    temporary.write_bytes(gzip.compress(body, mtime=0) if args.destination.suffix == ".gz" else body)
    temporary.replace(args.destination)
    print({key: len(data[key]) for key in ("nodes", "ways", "platforms", "stations", "switches", "crossings")})


if __name__ == "__main__":
    main()
