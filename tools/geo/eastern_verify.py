"""Verify the indexed eastern dataset, map seams and inherited checkpoints."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path

from p2_import import ORIGIN, box_record, polygon_contains
from regional_verify import LAYERS, contains, point_ok


def verified_bytes(path, row):
    raw = path.read_bytes()
    if row["bytes"] != len(raw) or row["sha256"] != hashlib.sha256(raw).hexdigest():
        raise ValueError(f"Byte count or hash mismatch in {path}")
    return raw


def read(path):
    return json.loads(path.read_bytes())


def check_anchors(tile, anchors):
    points = {item["id"]: item for item in tile["points"]}
    for anchor in anchors:
        record = points.get(anchor["osmId"])
        assert record and record["name"] == anchor["ru"], anchor["id"]
        assert all(abs(lhs - rhs) <= 0.05 for lhs, rhs in zip(record["position"], anchor["position"])), anchor["id"]
        assert any(polygon_contains(anchor["position"], rings[0]) and
                   not any(polygon_contains(anchor["position"], hole) for hole in rings[1:])
                   for rings in tile["coverage"]), anchor["id"]


def check_tile(row, tile, shared_addresses, east_sides, transition_points, total):
    ix, iz = row["ix"], row["iz"]
    size = 2048
    bounds = box_record((ix * size, iz * size, (ix + 1) * size, (iz + 1) * size))
    assert tile["schemaVersion"] == 1 and tile["id"] == row["id"] == f"r{ix}_{iz}"
    assert row["bounds"] == tile["bounds"] == bounds and row["url"] == f"tiles/{tile['id']}.json"
    assert set(row["featureCounts"]) == set(LAYERS)
    assert bool(tile["coverage"]) and len(tile["coverage"]) >= 1
    for poly in tile["coverage"]:
        assert poly and all(len(ring) >= 4 and ring[0] == ring[-1] and
                            all(point_ok(point) and contains(bounds, point) for point in ring) for ring in poly)
    assert row["sharedMetroAddress"] == ((ix, iz) in shared_addresses)
    for layer in LAYERS:
        records = tile[layer]
        assert len(records) == row["featureCounts"][layer] == len({record["id"] for record in records})
        total[layer] += len(records)
        if layer in ("roads", "paths", "rail"):
            boundaries = (("minX", 0, (ix - 1, iz, ix, iz)), ("maxX", 0, (ix, iz, ix + 1, iz)),
                          ("minZ", 1, (ix, iz - 1, ix, iz)), ("maxZ", 1, (ix, iz, ix, iz + 1)))
            for record in records:
                coords = record["points"]
                assert record["width"] > 0 and len(coords) >= 2 and all(point_ok(p) and contains(bounds, p) for p in coords)
                for endpoint in (coords[0], coords[-1]):
                    signature = (layer, record["osmId"], *endpoint)
                    for side, axis, edge in boundaries:
                        if endpoint[axis] == bounds[side]:
                            east_sides[edge][(ix, iz)].add(signature)
                    if (ix, iz) in shared_addresses:
                        transition_points[(ix, iz)].add(signature)
        elif layer in ("buildings", "surfaces"):
            for record in records:
                assert record["rings"] and all(len(ring) >= 4 and ring[0] == ring[-1] and
                                               all(point_ok(point) for point in ring) for ring in record["rings"])
                if layer == "buildings":
                    assert record["height"] > record["baseHeight"] >= 0 and record["heightSource"]
        else:
            assert all(point_ok(record["position"]) and contains(bounds, record["position"]) for record in records)


def verify(world, metro_path, legacy_path):
    catalog = read(world / "catalog.json")
    scope = read(world / "coverage.json")
    report = read(world / "build-report.json")
    metro_raw = metro_path.read_bytes()
    assert hashlib.sha256(metro_raw).hexdigest() == catalog["metro"]["sha256"]
    metro = json.loads(metro_raw)
    legacy = read(legacy_path)
    assert catalog["schemaVersion"] == 1 and catalog["id"] == "novosibirsk-eastern-sector"
    assert catalog["crs"] == metro["crs"] == legacy["crs"] == "EPSG:32644"
    assert catalog["origin"] == metro["origin"] == legacy["origin"] == ORIGIN
    assert catalog["tileSize"] == metro["tileSize"] == 2048 and legacy["cellSize"] == 256
    assert len(metro["tiles"]) == catalog["metro"]["tiles"] == scope["inheritedTiles"] == 1300 and len(legacy["cells"]) == 259

    metro_index = {(row["ix"], row["iz"]): row for row in metro["tiles"]}
    terrain = read(world / catalog["terrainProfile"])
    assert terrain["origin"] == ORIGIN and terrain["crs"] == catalog["crs"] and terrain["tileSize"] == 2048
    profiles = {(ix, iz): spacing for ix, iz, spacing in terrain["addresses"]}
    assert len(profiles) == len(terrain["addresses"]) == scope["totalTileAddresses"]
    assert set(profiles.values()) <= {8, 32, 64, 128}
    assert {str(key): count for key, count in Counter(profiles.values()).items()} == report["terrainProfileCounts"]
    assert catalog["anchors"] == scope["anchors"]
    anchors = defaultdict(list)
    for item in catalog["anchors"]:
        anchors[item["sourceLayer"], item["tileId"]].append(item)

    tile_urls, page_urls, east_keys, east_sides, transition_points = set(), set(), set(), defaultdict(lambda: defaultdict(set)), defaultdict(set)
    counts = Counter()
    tile_bytes = index_bytes = 0
    span = catalog["indexPageSpan"]
    for page_row in catalog["pages"]:
        px, pz = page_row["px"], page_row["pz"]
        assert page_row["id"] == f"p{px}_{pz}" and page_row["url"] == f"index/p{px}_{pz}.json"
        assert page_row["url"] not in page_urls
        page_urls.add(page_row["url"])
        page_raw = verified_bytes(world / page_row["url"], page_row)
        page = json.loads(page_raw)
        index_bytes += len(page_raw)
        assert page["id"] == page_row["id"] and page["schemaVersion"] == 1
        assert 1 <= len(page["tiles"]) == page_row["tiles"] <= span ** 2
        for row in page["tiles"]:
            address = row["ix"], row["iz"]
            assert address not in east_keys and (address[0] // span, address[1] // span) == (px, pz)
            east_keys.add(address)
            assert profiles[address] == row["terrainSampleSpacingM"]
            assert row["url"] not in tile_urls and row["id"] == f"r{address[0]}_{address[1]}"
            assert row["url"] == f"tiles/{row['id']}.json"
            tile_urls.add(row["url"])
            tile_raw = verified_bytes(world / row["url"], row)
            tile_bytes += len(tile_raw)
            tile = json.loads(tile_raw)
            check_tile(row, tile, metro_index, east_sides, transition_points, counts)
            if local_anchors := anchors.pop(("east", row["id"]), []):
                check_anchors(tile, local_anchors)

    assert tile_urls == {path.relative_to(world).as_posix() for path in (world / "tiles").glob("*.json")}
    assert page_urls == {path.relative_to(world).as_posix() for path in (world / "index").glob("*.json")}
    assert len(east_keys) == scope["addedTiles"] and len(east_keys & metro_index.keys()) == scope["sharedEdgeTileAddresses"]
    assert east_keys | metro_index.keys() == profiles.keys()
    seam_counts = Counter()
    for (ix, iz, jx, jz), signatures in east_sides.items():
        for layer, *_ in signatures.get((ix, iz), set()) & signatures.get((jx, jz), set()):
            seam_counts[layer] += 1
    assert seam_counts["roads"] > 0 and seam_counts["paths"] > 0 and seam_counts["rail"] > 0
    old_new_crossings = Counter()
    for address, row in metro_index.items():
        local_anchors = anchors.pop(("metro", row["id"]), [])
        if not local_anchors and address not in transition_points:
            continue
        tile = json.loads(verified_bytes(metro_path.parent / row["url"], row))
        check_anchors(tile, local_anchors)
        signatures = transition_points.get(address, set())
        for layer in ("roads", "paths", "rail"):
            for way in tile[layer]:
                for endpoint in (way["points"][0], way["points"][-1]):
                    if (layer, way["osmId"], *endpoint) in signatures:
                        old_new_crossings[layer] += 1
    assert not anchors and old_new_crossings["roads"] > 0
    assert tile_bytes == report["tileBytes"] and all(counts[key] == report["featureReferences"][key] for key in LAYERS)
    assert len(page_urls) == report["indexPages"]
    known_bytes = tile_bytes + index_bytes + sum((world / filename).stat().st_size for filename in
                                                ("catalog.json", "coverage.json", "terrain-profile.json"))
    assert known_bytes == report["pagesBudget"]["eastGeometryDatasetBytes"]
    print(json.dumps({"eastTiles": len(east_keys), "combinedAddresses": len(profiles), "tileIndexPages": len(page_urls),
                      "featureReferences": counts, "matchedEasternSeams": seam_counts, "matchedMetroTransitions": old_new_crossings,
                      "namedExactOsmAnchors": len(catalog["anchors"]), "dataBytes": known_bytes,
                      "pagesBudget": report["pagesBudget"]}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", type=Path, required=True)
    parser.add_argument("--metro", type=Path, required=True)
    parser.add_argument("--legacy", type=Path, default=Path("apps/web/public/world/p2/manifest.json"))
    args = parser.parse_args()
    verify(args.world, args.metro, args.legacy)
