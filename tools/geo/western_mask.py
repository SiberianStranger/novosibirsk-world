"""Measure the complementary portion of the official oblast footprint."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

from shapely import difference, union_all
from shapely.geometry import Point, Polygon

from eastern_mask import added_tiles, geographic_bounds, pinned_bytes
from p2_import import ORIGIN, ROOT, box_record, project
from regional_mask import polygons, relation_polygon, tile_coverage, tile_id, write_json

CRS = "EPSG:32644"
PLAN = ROOT / "data/derived/western-plan.json"


def read_inputs(args):
    plan = json.loads(args.plan.read_bytes())
    parent = json.loads(pinned_bytes(args.east_mask, plan["eastMaskSha256"]))
    catalog = json.loads(pinned_bytes(args.east_catalog, plan["eastCatalogSha256"]))
    profile = json.loads(pinned_bytes(args.east_profile, plan["eastProfileSha256"]))
    if any(data["crs"] != CRS or data["origin"] != ORIGIN for data in (parent, catalog, profile)):
        raise ValueError("Inherited sector geometry or metadata use a different coordinate system")
    if catalog["tileSize"] != profile["tileSize"] or catalog["tileSize"] != plan["tileSize"]:
        raise ValueError("Inherited sector geometry or metadata use a different grid")
    shades = {(ix, iz): value for ix, iz, value in profile["addresses"]}
    if len(shades) != len(profile["addresses"]) or len(shades) != 18222:
        raise ValueError("Expected the verified 18,222-address east and metro inventory")
    pinned_bytes(args.boundary, plan["provinceSha256"])
    inherited = union_all([Polygon(rings[0], rings[1:]) for rings in parent["playable"]], grid_size=0.01)
    province = relation_polygon(args.boundary, plan["oblastRelation"])
    return plan, catalog, shades, inherited, province


def prepare_scope(args):
    plan, east_catalog, profile, inherited, province = read_inputs(args)
    west = difference(province, inherited, grid_size=0.01)
    whole = union_all((inherited, west), grid_size=0.01)
    missing = difference(province, whole, grid_size=0.01).area
    extra = difference(whole, province, grid_size=0.01).area
    overlap = province.area + inherited.area - whole.area
    if missing > 100 or len(list(polygons(whole))) != 1:
        raise ValueError(f"Combined map does not cover the official oblast footprint. Area missing: {missing} m2")
    if abs(whole.area - inherited.area - west.area) > 100:
        raise ValueError("Western area is duplicated across inherited and added geometry")
    tiles = added_tiles(west, plan["tileSize"], set(profile))
    anchors = []
    for mark in plan["anchors"]:
        pos = list(project(*mark["lonLat"]))
        key = tuple(math.floor(value / plan["tileSize"]) for value in pos)
        if not west.covers(Point(pos)) or key not in tiles:
            raise ValueError(f"Western coverage is missing {mark['id']}")
        anchors.append({**mark, "position": pos, "tileId": tile_id(*key)})
    report = {
        "schemaVersion": 1, "id": plan["id"], "crs": CRS, "origin": ORIGIN, "tileSize": plan["tileSize"],
        "officialOblastAreaKm2": round(province.area / 1e6, 3),
        "inheritedAreaKm2": round(inherited.area / 1e6, 3),
        "inheritedInOblastAreaKm2": round(overlap / 1e6, 3),
        "addedAreaKm2": round(west.area / 1e6, 3),
        "combinedAreaKm2": round(whole.area / 1e6, 3),
        "retainedOutsideOblastAreaKm2": round(extra / 1e6, 3),
        "officialOblastMissingAreaM2": round(missing, 3),
        "coveredOblastPercent": round(100 * (1 - missing / province.area), 8),
        "combinedBounds": box_record(whole.bounds), "boundsWGS84": geographic_bounds(whole),
        "westernBoundsWGS84": geographic_bounds(west), "inheritedTileAddresses": len(profile),
        "addedTilePayloads": len(tiles), "sharedEdgeTileAddresses": len(set(tiles) & profile.keys()),
        "combinedTileAddresses": len(set(tiles) | profile.keys()), "anchors": anchors,
    }
    return plan, east_catalog, profile, west, province, whole, tiles, report


def add_scope_arguments(parser):
    parser.add_argument("--plan", type=Path, default=PLAN)
    parser.add_argument("--boundary", type=Path, required=True)
    parser.add_argument("--east-mask", type=Path, required=True)
    parser.add_argument("--east-catalog", type=Path, required=True)
    parser.add_argument("--east-profile", type=Path, required=True)


def write_review(output, profile, west, province, whole, tiles, report):
    output.mkdir(parents=True)
    write_json(output / "coverage.json", report)
    write_json(output / "coverage-polygons.json", {
        "crs": CRS, "origin": ORIGIN, "axes": ["east", "south"],
        "zones": [{"id": "oblast", "polygons": tile_coverage(province)},
                  {"id": "west-addition", "polygons": tile_coverage(west)}],
        "playable": tile_coverage(whole),
    })
    write_json(output / "tile-addresses.json", {
        "crs": CRS, "origin": ORIGIN, "tileSize": report["tileSize"],
        "addresses": sorted(set(tiles) | profile.keys()),
    })
    write_json(output / "western-addresses.json", {
        "crs": CRS, "origin": ORIGIN, "tileSize": report["tileSize"], "addresses": sorted(tiles),
    })


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    add_scope_arguments(parser)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    _, _, profile, west, province, whole, tiles, report = prepare_scope(args)
    write_review(args.output, profile, west, province, whole, tiles, report)
    print(json.dumps({key: value for key, value in report.items() if key != "anchors"} | {"anchors": len(report["anchors"])}, indent=2))
