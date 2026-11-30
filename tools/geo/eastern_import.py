"""Build and index eastern-sector tiles without changing the metro packages."""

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

from p2_import import ORIGIN, ROOT

PAGE_LIMIT = 1_000_000_000


def spacing(counts):
    if counts["buildings"] >= 100:
        return 8
    if counts["buildings"] >= 16 or counts["roads"] >= 24 or counts["paths"] >= 28:
        return 32
    if counts["buildings"] or counts["roads"] or counts["paths"] or counts["rail"]:
        return 64
    return 128


def package_indexes(region, args, plan, scope, source, output):
    from regional_import import CRS, file_digest, write_tiles
    from regional_mask import write_json

    span = plan["indexPageSpan"]
    metro = json.loads(args.metro_manifest.read_bytes())
    terrain = {(row["ix"], row["iz"]): spacing(row["featureCounts"]) for row in metro["tiles"]}
    pages = defaultdict(list)
    tile_count = 0
    for row in write_tiles(region, output):
        address = row["ix"], row["iz"]
        interval = spacing(row["featureCounts"])
        row["sharedMetroAddress"] = address in terrain
        terrain[address] = min(terrain.get(address, 128), interval)
        row["terrainSampleSpacingM"] = terrain[address]
        index = address[0] // span, address[1] // span
        pages[index].append(row)
        tile_count += 1
        if tile_count % 2048 == 0:
            print(f"Published {tile_count}/{len(region.tiles)} tiles in staging", flush=True)
    if tile_count != scope["addedTiles"] or len(terrain) != scope["totalTileAddresses"]:
        raise ValueError("Tile inventory differs from the reviewed geographic mask")

    (output / "index").mkdir()
    index_rows = []
    tiles_bytes = 0
    max_tile_bytes = 0
    for (px, pz), rows in sorted(pages.items()):
        identifier = f"p{px}_{pz}"
        relative = f"index/{identifier}.json"
        page = {"schemaVersion": 1, "id": identifier, "tiles": rows}
        target = output / relative
        write_json(target, page)
        index_rows.append({"id": identifier, "px": px, "pz": pz, "url": relative,
                           "tiles": len(rows), "bytes": target.stat().st_size, "sha256": file_digest(target)})
        tiles_bytes += sum(row["bytes"] for row in rows)
        max_tile_bytes = max(max_tile_bytes, max(row["bytes"] for row in rows))

    terrain_counts = Counter(terrain.values())
    raw_terrain_budget = sum(count * ((plan["tileSize"] // interval) + 1)**2 * 2
                             for interval, count in terrain_counts.items())
    terrain_profile = {
        "schemaVersion": 1, "crs": CRS, "origin": ORIGIN, "tileSize": plan["tileSize"],
        "columns": ["ix", "iz", "sampleSpacingM"],
        "addresses": [[*key, value] for key, value in sorted(terrain.items())],
        "urbanTargetM": 10,
    }
    write_json(output / "terrain-profile.json", terrain_profile)

    catalog = {
        "schemaVersion": 1, "id": plan["id"], "crs": CRS, "origin": ORIGIN, "tileSize": plan["tileSize"],
        "indexPageSpan": span, "bounds": scope["bounds"], "legacy": {"manifest": "../p2/manifest.json", "cellSize": 256},
        "metro": {"manifest": "../region/manifest.json", "sha256": plan["metroManifestSha256"], "tiles": len(metro["tiles"])},
        "source": {"name": "OpenStreetMap contributors", "license": "ODbL-1.0",
                   "copyright": "https://www.openstreetmap.org/copyright", "inputs": [source, *plan["boundaries"]]},
        "coverageReport": "coverage.json", "terrainProfile": "terrain-profile.json", "anchors": scope["anchors"],
        "pages": index_rows,
    }
    write_json(output / "catalog.json", catalog)
    write_json(output / "coverage.json", scope)

    metro_geometry_size = args.metro_manifest.stat().st_size + sum(row["bytes"] for row in metro["tiles"])
    if metro.get("coverageReport"):
        metro_geometry_size += (args.metro_manifest.parent / metro["coverageReport"]).stat().st_size
    index_sizes = [row["bytes"] for row in index_rows]
    east_bytes = (tiles_bytes + sum(index_sizes) + (output / "catalog.json").stat().st_size +
                  (output / "terrain-profile.json").stat().st_size + (output / "coverage.json").stat().st_size)
    estimated_site = args.site_baseline_bytes + metro_geometry_size + east_bytes + raw_terrain_budget
    budget = {
        "pagesLimitBytes": PAGE_LIMIT,
        "baselineSiteBytes": args.site_baseline_bytes,
        "inheritedMetroGeometryBytes": metro_geometry_size,
        "eastGeometryDatasetBytes": east_bytes,
        "terrainProfileRawUInt16BytesEstimate": raw_terrain_budget,
        "siteBytesWithRawTerrainEstimate": estimated_site,
        "headroomWithRawTerrainEstimate": PAGE_LIMIT - estimated_site,
    }
    write_json(output / "build-report.json", {
        "featureReferences": dict(region.summary), "tileBytes": tiles_bytes,
        "largestTileBytes": max_tile_bytes, "indexPages": len(index_rows),
        "largestIndexPageBytes": max(index_sizes), "catalogBytes": (output / "catalog.json").stat().st_size,
        "terrainProfileCounts": dict(sorted(terrain_counts.items())), "pagesBudget": budget,
    })
    print(json.dumps({"tiles": tile_count, "pages": len(index_rows), **budget}, indent=2), flush=True)


def restrict_local_working_set():
    if sys.platform != "win32":
        return
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    current = kernel.GetCurrentProcess
    current.restype = wintypes.HANDLE
    set_size = kernel.SetProcessWorkingSetSizeEx
    set_size.argtypes = [wintypes.HANDLE, ctypes.c_size_t, ctypes.c_size_t, wintypes.DWORD]
    set_size.restype = wintypes.BOOL
    mib = 1024**2
    hard_maximum_and_soft_minimum = 0x4 | 0x2
    if set_size(current(), 2 * mib, 224 * mib, hard_maximum_and_soft_minimum):
        print("Windows worker resident memory capped at 224 MiB", flush=True)
    else:
        print(f"Windows worker limit unavailable ({ctypes.get_last_error()}); workstation guard remains active", flush=True)


def run(args):
    restrict_local_working_set()
    from eastern_mask import prepare_scope
    from regional_import import RegionalTiles, ensure_space, ingest, source_record

    ensure_space(args.staging)
    plan, _, _, added, _, tiles, report = prepare_scope(args.plan, args.boundary_dir, args.metro_mask, args.metro_manifest)
    reviewed = json.loads(args.reviewed_scope.read_bytes())
    if report != reviewed:
        raise ValueError("The computed scope differs from the reviewed mask")
    item = plan["source"]
    source = source_record(args.osm, item["url"], item["sha256"])
    print(f"Building {len(tiles)} added tiles for {report['addedAreaKm2']} km2", flush=True)
    with closing(sqlite3.connect(args.staging / "features.sqlite")) as store:
        region = RegionalTiles(store, tiles, added, plan["tileSize"])
        source["sourceTimestamp"] = ingest(args.osm, args.staging / "obl.nodes", region, None, plan["geographyFilterWGS84"])
        candidate = args.staging / "world"
        package_indexes(region, args, plan, report, source, candidate)
    candidate.rename(args.output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, default=ROOT / "data/derived/eastern-plan.json")
    parser.add_argument("--boundary-dir", type=Path, required=True)
    parser.add_argument("--metro-mask", type=Path, required=True)
    parser.add_argument("--metro-manifest", type=Path, required=True)
    parser.add_argument("--reviewed-scope", type=Path, required=True)
    parser.add_argument("--osm", type=Path, required=True)
    parser.add_argument("--site-baseline-bytes", type=int, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--staging", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.site_baseline_bytes < 0:
        parser.error("Site byte count must be nonnegative")
    if args.staging is not None:
        run(args)
    else:
        if args.output.exists():
            parser.error(f"Select a new output path: {args.output}")
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix="east-build-", dir=args.output.parent) as staging:
            child = subprocess.run([sys.executable, "-B", "-X", "utf8", __file__, *sys.argv[1:], "--staging", staging])
        raise SystemExit(child.returncode)
