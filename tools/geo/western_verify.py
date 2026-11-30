"""Validate western tiles, the east seam, and the full oblast union inventory."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path

from eastern_verify import check_anchors, check_tile, read, verified_bytes
from p2_import import ORIGIN, ring_area
from regional_verify import LAYERS


def verify(world, east_path, reviewed, legacy_path):
    catalog = read(world / "catalog.json")
    coverage = read(world / catalog["coverageReport"])
    report = read(world / "build-report.json")
    legacy = read(legacy_path)
    east_raw = east_path.read_bytes()
    assert hashlib.sha256(east_raw).hexdigest() == catalog["east"]["sha256"]
    east = json.loads(east_raw)
    assert catalog["schemaVersion"] == 1 and catalog["id"] == "novosibirsk-western-sector"
    assert catalog["origin"] == east["origin"] == legacy["origin"] == ORIGIN
    assert catalog["tileSize"] == east["tileSize"] == 2048 and len(legacy["cells"]) == 259
    assert catalog["crs"] == east["crs"] == legacy["crs"] == "EPSG:32644"
    assert catalog["legacy"] == east["legacy"] and catalog["metro"] == east["metro"]
    assert coverage == read(reviewed) and catalog["anchors"] == coverage["anchors"]
    assert coverage["officialOblastMissingAreaM2"] == 0 and coverage["coveredOblastPercent"] == 100

    east_profile = {(ix, iz): rate for ix, iz, rate in read(east_path.parent / east["terrainProfile"])["addresses"]}
    profile = read(world / catalog["terrainProfile"])
    grid = {(ix, iz): rate for ix, iz, rate in profile["addresses"]}
    assert len(east_profile) == coverage["inheritedTileAddresses"] == 18222
    assert profile["origin"] == ORIGIN and profile["crs"] == catalog["crs"] and profile["tileSize"] == catalog["tileSize"]
    assert len(grid) == len(profile["addresses"]) == coverage["combinedTileAddresses"]
    assert {str(rate): amount for rate, amount in Counter(grid.values()).items()} == report["combinedTerrainSpacingCounts"]
    assert set(report["westernTerrainSpacingCounts"]) <= {"32", "64", "128"}
    anchors = defaultdict(list)
    for item in catalog["anchors"]:
        anchors[item["tileId"]].append(item)

    wanted_water = {item["osmId"]: item["id"] for item in catalog["waterChecks"]}
    water_counts, water_area = Counter(), Counter()
    tile_files, page_files, addresses = set(), set(), set()
    side_points, transition_points = defaultdict(lambda: defaultdict(set)), defaultdict(set)
    all_features = Counter()
    span = catalog["indexPageSpan"]
    area = tile_bytes = index_bytes = 0
    for entry in catalog["pages"]:
        px, pz = entry["px"], entry["pz"]
        assert entry["id"] == f"p{px}_{pz}" and entry["url"] == f"index/p{px}_{pz}.json"
        assert entry["url"] not in page_files
        page_files.add(entry["url"])
        source = verified_bytes(world / entry["url"], entry)
        index_bytes += len(source)
        page = json.loads(source)
        assert page["schemaVersion"] == 1 and page["id"] == entry["id"]
        assert 1 <= len(page["tiles"]) == entry["tiles"] <= span**2
        for row in page["tiles"]:
            address = row["ix"], row["iz"]
            assert address not in addresses and (address[0] // span, address[1] // span) == (px, pz)
            addresses.add(address)
            assert grid[address] == row["terrainSampleSpacingM"]
            assert row["id"] == f"r{address[0]}_{address[1]}" and row["url"] == f"tiles/{row['id']}.json"
            assert row["url"] not in tile_files and row["bytes"] <= 5_000_000
            tile_files.add(row["url"])
            raw = verified_bytes(world / row["url"], row)
            tile_bytes += len(raw)
            tile = json.loads(raw)
            compatible_row = {**row, "sharedMetroAddress": row["sharedInheritedAddress"]}
            check_tile(compatible_row, tile, east_profile, side_points, transition_points, all_features)
            if local_anchors := anchors.pop(row["id"], []):
                check_anchors(tile, local_anchors)
            area += sum(abs(ring_area(rings[0])) - sum(abs(ring_area(hole)) for hole in rings[1:]) for rings in tile["coverage"])
            for item in tile["surfaces"]:
                if item["osmId"] in wanted_water and item["kind"] == "water":
                    key = wanted_water[item["osmId"]]
                    water_counts[key] += 1
                    shell, *holes = item["rings"]
                    water_area[key] += abs(ring_area(shell)) - sum(abs(ring_area(hole)) for hole in holes)

    assert not anchors and all(water_counts.get(key, 0) for key in wanted_water.values())
    assert tile_files == {item.relative_to(world).as_posix() for item in (world / "tiles").glob("*.json")}
    assert page_files == {item.relative_to(world).as_posix() for item in (world / "index").glob("*.json")}
    assert len(addresses) == coverage["addedTilePayloads"] and len(addresses & east_profile.keys()) == coverage["sharedEdgeTileAddresses"]
    assert addresses | east_profile.keys() == grid.keys()
    assert all(grid[key] == value if key not in addresses else grid[key] <= value for key, value in east_profile.items())
    assert abs(area - coverage["addedAreaKm2"] * 1e6) <= 1800
    assert tile_bytes == report["tileBytes"] and len(page_files) == report["indexPages"]
    assert all(all_features[layer] == report["featureReferences"][layer] for layer in LAYERS)

    seams = Counter()
    for (ix, iz, jx, jz), rows in side_points.items():
        for layer, *_ in rows.get((ix, iz), set()) & rows.get((jx, jz), set()):
            seams[layer] += 1
    assert all(seams[layer] > 0 for layer in ("roads", "paths", "rail"))
    transitions = Counter()
    east_span = east["indexPageSpan"]
    shared_pages = {(ix // east_span, iz // east_span) for ix, iz in transition_points}
    for entry in east["pages"]:
        if (entry["px"], entry["pz"]) not in shared_pages:
            continue
        page = json.loads(verified_bytes(east_path.parent / entry["url"], entry))
        for row in page["tiles"]:
            if signature := transition_points.get((row["ix"], row["iz"])):
                tile = json.loads(verified_bytes(east_path.parent / row["url"], row))
                for layer in ("roads", "paths", "rail"):
                    for way in tile[layer]:
                        for endpoint in (way["points"][0], way["points"][-1]):
                            if (layer, way["osmId"], *endpoint) in signature:
                                transitions[layer] += 1
    assert transitions["roads"] > 0 and transitions["rail"] > 0
    total_bytes = tile_bytes + index_bytes + sum((world / filename).stat().st_size for filename in
                                                ("catalog.json", "coverage.json", "terrain-profile.json"))
    assert total_bytes == report["pagesBudget"]["westGeometryBytes"]
    print(json.dumps({"westernTiles": len(addresses), "combinedAddresses": len(grid), "pages": len(page_files),
                      "westernMatchedSeams": seams, "matchedEastTransitions": transitions, "settlementAnchors": len(catalog["anchors"]),
                      "features": all_features, "waterTileReferences": water_counts,
                      "mappedLakeAreaKm2": {name: round(size / 1e6, 3) for name, size in water_area.items()},
                      "combinedOfficialCoveragePercent": coverage["coveredOblastPercent"], "westernTileAreaKm2": round(area / 1e6, 3),
                      "pagesBudget": report["pagesBudget"]}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", type=Path, required=True)
    parser.add_argument("--east", type=Path, required=True)
    parser.add_argument("--reviewed-scope", type=Path, required=True)
    parser.add_argument("--legacy", type=Path, default=Path("apps/web/public/world/p2/manifest.json"))
    args = parser.parse_args()
    verify(args.world, args.east, args.reviewed_scope, args.legacy)
