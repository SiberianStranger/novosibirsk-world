"""Check every regional tile, colocated seams, named coverage and legacy world anchoring."""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path

from p2_import import ORIGIN, box_record, point_segment_distance

LAYERS = ("buildings", "surfaces", "roads", "paths", "points", "rail")


def read(path):
    return json.loads(path.read_bytes())


def contains(bounds, point):
    x, z = point
    return bounds["minX"] <= x <= bounds["maxX"] and bounds["minZ"] <= z <= bounds["maxZ"]


def point_ok(point):
    return len(point) == 2 and all(isinstance(value, (int, float)) and math.isfinite(value) for value in point)


def verify(world, legacy_path):
    manifest = read(world / "manifest.json")
    size = manifest["tileSize"]
    assert manifest["schemaVersion"] == 1 and manifest["crs"] == "EPSG:32644" and manifest["origin"] == ORIGIN
    assert size == 2048 and manifest["legacy"] == {"manifest": "../p2/manifest.json", "cellSize": 256}
    coverage = read(world / manifest["coverageReport"])
    tiles = {item["id"]: item for item in manifest["tiles"]}
    assert len(tiles) == len(manifest["tiles"]) == coverage["tileCount"]
    assert set(tiles) == {file.stem for file in (world / "tiles").glob("*.json")}
    grid = {(item["ix"], item["iz"]): item["id"] for item in tiles.values()}
    assert len(grid) == len(tiles)
    linked_sides, total = {}, Counter()
    bypass_ways = set(coverage["northBypass"]["sourceWayIds"])
    delivered_bypass = set()
    located_anchors = {anchor["tileId"]: anchor for anchor in manifest["anchors"] if "osmId" in anchor}
    for identifier, row in tiles.items():
        ix, iz = row["ix"], row["iz"]
        assert identifier == f"r{ix}_{iz}" and row["url"] == f"tiles/{identifier}.json"
        assert row["bounds"] == box_record((ix*size, iz*size, (ix+1)*size, (iz+1)*size))
        raw = (world / row["url"]).read_bytes()
        assert len(raw) == row["bytes"] <= 5_000_000 and hashlib.sha256(raw).hexdigest() == row["sha256"], identifier
        tile = json.loads(raw)
        assert tile["id"] == identifier and tile["schemaVersion"] == 1 and tile["bounds"] == row["bounds"]
        area = tile["coverage"]
        assert area and all(rings and all(len(ring) >= 4 and ring[0] == ring[-1] and
                    all(contains(row["bounds"], point) and point_ok(point) for point in ring) for ring in rings) for rings in area), identifier
        assert set(row["featureCounts"]) == set(LAYERS)
        for layer in LAYERS:
            values = tile[layer]
            assert len({item["id"] for item in values}) == len(values) == row["featureCounts"][layer], (identifier, layer)
            total[layer] += len(values)
            for item in values:
                if layer in {"roads", "paths", "rail"}:
                    assert item["width"] > 0 and len(item["points"]) >= 2
                    assert all(point_ok(point) and contains(row["bounds"], point) for point in item["points"])
                    source = item["osmId"]
                    if layer == "roads" and source in bypass_ways:
                        delivered_bypass.add(source)
                    for endpoint in (item["points"][0], item["points"][-1]):
                        for edge, relative in (("minX", (ix-1, iz, ix, iz)), ("maxX", (ix, iz, ix+1, iz)),
                                               ("minZ", (ix, iz-1, ix, iz)), ("maxZ", (ix, iz, ix, iz+1))):
                            axis = 0 if edge.endswith("X") else 1
                            if endpoint[axis] == row["bounds"][edge]:
                                linked_sides.setdefault(relative, {}).setdefault(identifier, set()).add((layer, source, *endpoint))
                elif layer in {"buildings", "surfaces"}:
                    assert item["rings"] and all(len(ring) >= 4 and ring[0] == ring[-1] and all(point_ok(point) for point in ring) for ring in item["rings"])
                    if layer == "buildings":
                        assert item["height"] > item["baseHeight"] >= 0 and item["heightSource"]
                else:
                    assert contains(row["bounds"], item["position"]) and point_ok(item["position"])
        if anchor := located_anchors.get(identifier):
            candidates = [way for way in tile["roads"] if way["osmId"] == anchor["osmId"]]
            assert candidates and min(point_segment_distance(anchor["position"], a, b) for way in candidates
                                      for a, b in zip(way["points"], way["points"][1:])) < 0.1, anchor["id"]
    seam_count = Counter()
    for (ix, iz, jx, jz), side in linked_sides.items():
        if (ix, iz) not in grid or (jx, jz) not in grid:
            continue
        left = side.get(grid[ix, iz], set())
        right = side.get(grid[jx, jz], set())
        for layer, *_ in left & right:
            seam_count[layer] += 1
    assert seam_count["roads"] and seam_count["paths"] and total["buildings"] and total["rail"]
    assert bypass_ways == delivered_bypass, f"Missing northern bypass ways: {bypass_ways-delivered_bypass}"
    assert coverage["totalTileBytes"] == sum(tile["bytes"] for tile in tiles.values())
    assert coverage["largestTileBytes"] == max(tile["bytes"] for tile in tiles.values())
    assert all(coverage["featureReferences"][key] == total[key] for key in LAYERS)
    assert manifest["anchors"] == coverage["anchorChecks"]
    for anchor in manifest["anchors"]:
        key = anchor["tileId"]
        assert key in tiles and contains(tiles[key]["bounds"], anchor["position"])
    legacy = read(legacy_path)
    assert legacy["origin"] == manifest["origin"] and legacy["crs"] == manifest["crs"] and legacy["cellSize"] == 256
    assert len(legacy["cells"]) == 259, "Unexpected 0.4.1 legacy cell inventory"
    assert any(contains(row["bounds"], legacy["spawn"]["position"]) for row in tiles.values())
    print(json.dumps({"tiles": len(tiles), "legacyCells": len(legacy["cells"]), "featureReferences": dict(total),
                      "matchedSeamCrossings": dict(seam_count), "namedAnchors": len(manifest["anchors"]),
                      "northBypassWays": len(delivered_bypass),
                      "areaKm2": coverage["areaKm2"], "bytes": coverage["totalTileBytes"],
                      "largestTileBytes": coverage["largestTileBytes"]}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", type=Path, required=True)
    parser.add_argument("--legacy", type=Path, default=Path("apps/web/public/world/p2/manifest.json"))
    args = parser.parse_args()
    verify(args.world, args.legacy)
