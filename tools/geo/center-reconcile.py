"""Report local cartographic comparisons without publishing source geometry."""

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import xml.etree.ElementTree as ET

from shapely import from_wkb, make_valid, union_all
from shapely.geometry import Polygon
from p2_cells import read_cells


TARGETS = [
    "way/25657749", "way/77790917", "relation/339464", "way/29160127",
    "way/25643039", "way/25657846", "way/29110443", "way/29110441",
]
MAP_LAYERS = {"UMLRHOUS", "UMLRULIC", "UMLRZVEN", "UMLROSTP", "UMLRMTRE", "Ветки метро"}


def compare_buildings(world, gpkg, targets=TARGETS):
    manifest = json.loads((world / "manifest.json").read_text(encoding="utf-8"))
    east, north = (manifest["origin"][axis] for axis in ("easting", "northing"))
    wanted = set(targets)
    buildings = {
        feature["id"]: feature
        for cell in read_cells(world, manifest)
        for feature in cell["buildings"]
        if feature["id"] in wanted
    }
    report = {"cells": len(manifest["cells"]), "buildings": {}}
    with gpkg.open("rb") as source:
        report["gpkgSha256"] = hashlib.file_digest(source, "sha256").hexdigest()
    with closing(sqlite3.connect(gpkg.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        report["layers"] = db.execute("SELECT table_name, data_type, srs_id FROM gpkg_contents").fetchall()
        if report["layers"] != [("building_parts", "features", 32644)]:
            raise ValueError("Expected a single building_parts layer in EPSG:32644")
        for identifier in targets:
            building = buildings[identifier]
            shell, *holes = [[(east + x, north - z) for x, z in ring] for ring in building["rings"]]
            footprint = make_valid(Polygon(shell, holes))
            xmin, ymin, xmax, ymax = footprint.bounds
            candidates = db.execute(
                """
                SELECT p.geom, p.height_m
                FROM rtree_building_parts_geom r JOIN building_parts p ON p.fid=r.id
                WHERE r.maxx>=? AND r.minx<=? AND r.maxy>=? AND r.miny<=?
                """,
                (xmin, xmax, ymin, ymax),
            )
            parts, heights = [], Counter()
            for blob, height in candidates:
                if blob[:3] != b"GP\0":
                    raise ValueError("Unexpected GeoPackage geometry header")
                envelope_size = (0, 4, 6, 6, 8)[(blob[3] >> 1) & 7] * 8
                part = make_valid(from_wkb(blob[8 + envelope_size:]))
                if part.area > 0 and footprint.intersection(part).area >= 0.5 * part.area:
                    parts.append(part)
                    if height is not None:
                        heights[height] += 1
            combined = union_all(parts)
            shared = footprint.intersection(combined).area
            report["buildings"][identifier] = {
                "osmAreaM2": round(footprint.area, 2),
                "matchedParts": len(parts),
                "footprintOverlapPercent": round(100 * shared / footprint.union(combined).area, 2),
                "osmCoveragePercent": round(100 * shared / footprint.area, 2),
                "centroidDifferenceM": round(footprint.centroid.distance(combined.centroid), 2) if parts else None,
                "heightFrequenciesM": dict(sorted(heights.items())),
            }
    return report


def map_catalog(dgdat):
    with dgdat.open("rb") as source:
        # Layout of the owner's Novosibirsk 255.78.0 June 2026 .dgdat.
        source.seek(288021262)
        block = source.read(64 * 1024)
    closed = b"</references>"
    if not block.startswith(b"<?xml") or closed not in block:
        raise ValueError("The June 255.78.0 map-layer catalogue was not found at its expected offset")
    end = block.index(closed) + len(closed)
    root = ET.fromstring(block[:end])
    return {
        layer.get("name"): [
            (child.get("name").removeprefix("sublayer: "), child.get("type"))
            for child in layer.findall("./sublayers/sublayer")
        ]
        for layer in root.findall("./layers/layer")
        if layer.get("name") in MAP_LAYERS
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gpkg", type=Path)
    parser.add_argument("--dgdat", type=Path)
    parser.add_argument("--world", type=Path, default=Path("apps/web/public/world/p2"))
    parser.add_argument("--target", action="append", help="Select a published footprint by its OSM feature ID.")
    args = parser.parse_args()
    report = compare_buildings(args.world, args.gpkg, args.target or TARGETS)
    if args.dgdat:
        report["mapCatalog"] = map_catalog(args.dgdat)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
