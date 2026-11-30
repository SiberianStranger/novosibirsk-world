"""Compile the reviewed western complement into the existing regional tile format."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory

from eastern_import import PAGE_LIMIT, restrict_local_working_set
from p2_import import ORIGIN, ROOT


def western_spacing(counts):
    if counts["buildings"] >= 100 or counts["roads"] >= 30 or counts["paths"] >= 20:
        return 32
    if counts["buildings"] or counts["roads"] >= 8 or counts["paths"] >= 5:
        return 64
    return 128


def package(region, plan, east, inherited, source, scope, output):
    from regional_import import CRS, file_digest, write_tiles
    from regional_mask import write_json

    span = plan["indexPageSpan"]
    combined_profile = dict(inherited)
    west_profiles = Counter()
    pages = defaultdict(list)
    count = 0
    for row in write_tiles(region, output):
        key = row["ix"], row["iz"]
        interval = western_spacing(row["featureCounts"])
        west_profiles[interval] += 1
        row["sharedInheritedAddress"] = key in inherited
        combined_profile[key] = min(inherited.get(key, 128), interval)
        row["terrainSampleSpacingM"] = combined_profile[key]
        pages[key[0] // span, key[1] // span].append(row)
        count += 1
        if count % 2048 == 0:
            print(f"Wrote {count}/{len(region.tiles)} western tile files", flush=True)
    if count != scope["addedTilePayloads"] or len(combined_profile) != scope["combinedTileAddresses"]:
        raise ValueError("Western package differs from the reviewed address index")

    (output / "index").mkdir()
    index = []
    tile_bytes = largest_tile = 0
    for (px, pz), rows in sorted(pages.items()):
        identifier = f"p{px}_{pz}"
        relative = f"index/{identifier}.json"
        target = output / relative
        write_json(target, {"schemaVersion": 1, "id": identifier, "tiles": rows})
        index.append({"id": identifier, "px": px, "pz": pz, "url": relative,
                      "tiles": len(rows), "bytes": target.stat().st_size, "sha256": file_digest(target)})
        tile_bytes += sum(row["bytes"] for row in rows)
        largest_tile = max(largest_tile, max(row["bytes"] for row in rows))

    profile = {"schemaVersion": 1, "crs": CRS, "origin": ORIGIN, "tileSize": plan["tileSize"],
               "columns": ["ix", "iz", "sampleSpacingM"],
               "addresses": [[*key, rate] for key, rate in sorted(combined_profile.items())]}
    write_json(output / "terrain-profile.json", profile)
    catalog = {
        "schemaVersion": 1, "id": plan["id"], "crs": CRS, "origin": ORIGIN, "tileSize": plan["tileSize"],
        "indexPageSpan": span, "bounds": scope["combinedBounds"], "legacy": east["legacy"], "metro": east["metro"],
        "east": {"catalog": "../east/catalog.json", "sha256": plan["eastCatalogSha256"],
                 "tileAddresses": scope["inheritedTileAddresses"]},
        "source": {"name": "OpenStreetMap contributors", "license": "ODbL-1.0",
                   "copyright": "https://www.openstreetmap.org/copyright", "inputs": [source]},
        "coverageReport": "coverage.json", "terrainProfile": "terrain-profile.json",
        "anchors": scope["anchors"], "waterChecks": plan["waterChecks"], "pages": index,
    }
    write_json(output / "catalog.json", catalog)
    write_json(output / "coverage.json", scope)

    total_profile = Counter(combined_profile.values())
    raw_terrain = sum(quantity * ((plan["tileSize"] // rate) + 1)**2 * 2 for rate, quantity in total_profile.items())
    added_terrain = sum(quantity * ((plan["tileSize"] // rate) + 1)**2 * 2 for rate, quantity in west_profiles.items())
    public_bytes = tile_bytes + sum(item["bytes"] for item in index) + sum((output / name).stat().st_size for name in
                                                                          ("catalog.json", "coverage.json", "terrain-profile.json"))
    known_site = sum(plan[field] for field in ("siteBaselineBytes", "metroGeometryBytes", "eastGeometryBytes")) + public_bytes
    budget = {
        "pagesLimitBytes": PAGE_LIMIT, "baselineSiteBytes": plan["siteBaselineBytes"],
        "metroGeometryBytes": plan["metroGeometryBytes"], "eastGeometryBytes": plan["eastGeometryBytes"],
        "westGeometryBytes": public_bytes, "newWestRawTerrainBytesEstimate": added_terrain,
        "combinedRawTerrainBytesEstimate": raw_terrain, "siteIncludingRawTerrainEstimate": known_site + raw_terrain,
        "headroomWithRawTerrainEstimate": PAGE_LIMIT - known_site - raw_terrain,
    }
    write_json(output / "build-report.json", {
        "featureReferences": dict(region.summary), "tileBytes": tile_bytes, "largestTileBytes": largest_tile,
        "catalogBytes": (output / "catalog.json").stat().st_size, "indexPages": len(index),
        "largestIndexPageBytes": max(item["bytes"] for item in index),
        "westernTerrainSpacingCounts": dict(sorted(west_profiles.items())),
        "combinedTerrainSpacingCounts": dict(sorted(total_profile.items())), "pagesBudget": budget,
    })
    print(json.dumps({"tiles": count, "indexPages": len(index), **budget}, indent=2), flush=True)


def run(args):
    restrict_local_working_set()
    from regional_import import RegionalTiles, ensure_space, ingest, source_record
    from western_mask import prepare_scope

    ensure_space(args.staging)
    plan, east, inherited, west, _, _, tiles, scope = prepare_scope(args)
    if scope != json.loads(args.reviewed_scope.read_bytes()):
        raise ValueError("Western build would differ from the reviewed mask")
    source = source_record(args.osm, plan["source"]["url"], plan["source"]["sha256"])
    west_lon, south_lat, east_lon, north_lat = scope["westernBoundsWGS84"]
    geo_filter = west_lon - 0.15, south_lat - 0.15, east_lon + 0.15, north_lat + 0.15
    print(f"Building {len(tiles)} western tiles over {scope['addedAreaKm2']} km2", flush=True)
    with closing(sqlite3.connect(args.staging / "features.sqlite")) as store:
        region = RegionalTiles(store, tiles, west, plan["tileSize"])
        source["sourceTimestamp"] = ingest(args.osm, args.staging / "obl.nodes", region, None, geo_filter)
        candidate = args.staging / "world"
        package(region, plan, east, inherited, source, scope, candidate)
    candidate.rename(args.output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, default=ROOT / "data/derived/western-plan.json")
    parser.add_argument("--boundary", type=Path, required=True)
    parser.add_argument("--east-mask", type=Path, required=True)
    parser.add_argument("--east-catalog", type=Path, required=True)
    parser.add_argument("--east-profile", type=Path, required=True)
    parser.add_argument("--reviewed-scope", type=Path, required=True)
    parser.add_argument("--osm", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--staging", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.staging is not None:
        run(args)
    else:
        if args.output.exists():
            parser.error(f"Select a new output path: {args.output}")
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix="west-build-", dir=args.output.parent) as staging:
            child = subprocess.run([sys.executable, "-B", "-X", "utf8", __file__, *sys.argv[1:], "--staging", staging])
        raise SystemExit(child.returncode)
