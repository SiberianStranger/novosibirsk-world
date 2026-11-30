"""Prepare the eastern oblast footprint and the added cells beyond the metro map."""

from __future__ import annotations

import argparse
from collections import deque
import hashlib
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
from pyproj import Transformer
from shapely import difference, intersection, prepare, union_all
from shapely.geometry import Point, Polygon, box

from p2_import import ORIGIN, ROOT, box_record, project
from regional_mask import polygons, relation_polygon, tile_bounds, tile_coverage, tile_id, tile_indexes, write_json

CRS = "EPSG:32644"


def metro_geometry(mask, manifest):
    if mask["crs"] != CRS or mask["origin"] != ORIGIN or mask["axes"] != ["east", "south"]:
        raise ValueError("Metro mask uses an incompatible coordinate system")
    if manifest["crs"] != CRS or manifest["origin"] != ORIGIN or manifest["tileSize"] != 2048:
        raise ValueError("Metro manifest uses an incompatible coordinate system or tile grid")
    if manifest["id"] != "novosibirsk-region" or len(manifest["tiles"]) != 1300:
        raise ValueError("Expected the verified 1,300-tile metro dataset")
    return union_all([Polygon(rings[0], rings[1:]) for rings in mask["playable"]])


def western_meridian(path, relation_id):
    root = ET.parse(path).getroot()
    relation = next(item for item in root.findall("relation") if item.get("id") == str(relation_id))
    outer = {item.get("ref") for item in relation.findall("member")
             if item.get("type") == "way" and item.get("role", "") in {"outer", ""}}
    nodes = {node.get("ref") for way in root.findall("way") if way.get("id") in outer for node in way.findall("nd")}
    return min(float(node.get("lon")) for node in root.findall("node") if node.get("id") in nodes)


def sector_geometry(plan, province_path, kargat_path, metro):
    west = western_meridian(kargat_path, plan["kargatRelation"])
    if west != plan["westLongitude"]:
        raise ValueError(f"Kargat municipality establishes a different west longitude: {west}")
    # A longitude meridian is curved in UTM. Sample it before intersecting in the game grid.
    meridian = [project(west, 52 + index / 100) for index in range(651)]
    east_half = Polygon([*meridian, project(87, 58.5), project(87, 52)])
    province = relation_polygon(province_path, plan["oblastRelation"])
    sector = intersection(province, east_half, grid_size=0.01)
    footprint = union_all((metro, sector), grid_size=0.01)
    added = difference(sector, metro, grid_size=0.01)
    if len(list(polygons(footprint))) != 1:
        raise ValueError("Combined eastern map is disconnected")
    if added.is_empty or abs(footprint.area - metro.area - added.area) > 20_000:
        raise ValueError("The new geometry does not reconcile with inherited coverage")
    return sector, footprint, added


def added_tiles(geometry, size, metro_keys):
    prepare(geometry)
    result = {}
    for key in tile_indexes(geometry.bounds, size):
        bounds = box(*tile_bounds(*key, size))
        if not geometry.intersects(bounds):
            continue
        clipped = bounds if geometry.covers(bounds) else intersection(geometry, bounds, grid_size=0.01)
        shape = union_all(list(polygons(clipped)))
        if not shape.is_empty and shape.area > 0.01:
            result[key] = (shape, [])

    unvisited = set(result) | metro_keys
    waiting = deque([unvisited.pop()])
    while waiting:
        ix, iz = waiting.popleft()
        for neighbor in ((ix-1, iz), (ix+1, iz), (ix, iz-1), (ix, iz+1)):
            if neighbor in unvisited:
                unvisited.remove(neighbor)
                waiting.append(neighbor)
    if unvisited:
        raise ValueError(f"Disconnected regional tile grid: {len(unvisited)} cells")
    return result


def geographic_bounds(footprint):
    transformer = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)
    positions = np.asarray([point for polygon in polygons(footprint) for point in polygon.exterior.coords])
    lon, lat = transformer.transform(positions[:, 0] + ORIGIN["easting"], ORIGIN["northing"] - positions[:, 1])
    return [round(float(value), 7) for value in (min(lon), min(lat), max(lon), max(lat))]


def inspect_scope(plan, sector, total, added, metro, tiles, metro_keys):
    anchors = []
    for item in plan["anchors"]:
        position = list(project(*item["lonLat"]))
        point = Point(position)
        if not total.covers(point):
            raise ValueError(f"The region is missing {item['id']}")
        key = tuple(math.floor(axis / plan["tileSize"]) for axis in position)
        inherited = metro.covers(point)
        if inherited and key not in metro_keys or not inherited and key not in tiles:
            raise ValueError(f"No geometric tile for {item['id']}")
        anchors.append({**item, "position": position, "tileId": tile_id(*key), "sourceLayer": "metro" if inherited else "east"})
    tile_keys = set(tiles)
    return {
        "schemaVersion": 1,
        "id": plan["id"],
        "westLongitude": plan["westLongitude"],
        "tileSize": plan["tileSize"],
        "totalAreaKm2": round(total.area / 1e6, 3),
        "oblastSectorAreaKm2": round(sector.area / 1e6, 3),
        "inheritedAreaKm2": round(metro.area / 1e6, 3),
        "addedAreaKm2": round(added.area / 1e6, 3),
        "bounds": box_record(total.bounds),
        "boundsWGS84": geographic_bounds(total),
        "addedTiles": len(tile_keys),
        "inheritedTiles": len(metro_keys),
        "sharedEdgeTileAddresses": len(tile_keys & metro_keys),
        "totalTileAddresses": len(tile_keys | metro_keys),
        "anchors": anchors,
    }


def write_review(output, report, sector, total, added, tiles, metro_keys):
    output.mkdir(parents=True)
    write_json(output / "coverage.json", report)
    write_json(output / "coverage-polygons.json", {
        "crs": CRS, "origin": ORIGIN, "axes": ["east", "south"],
        "zones": [{"id": "oblast-east", "polygons": tile_coverage(sector)},
                  {"id": "east-addition", "polygons": tile_coverage(added)}],
        "playable": tile_coverage(total),
    })
    write_json(output / "tile-addresses.json", {
        "crs": CRS, "origin": ORIGIN, "tileSize": report["tileSize"],
        "addresses": sorted(set(tiles) | metro_keys),
    })


def pinned_bytes(path, sha256):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != sha256:
        raise ValueError(f"Local file differs from its recorded SHA-256: {path}")
    return raw


def prepare_scope(plan_path, boundary_dir, metro_mask, metro_manifest):
    plan = json.loads(plan_path.read_bytes())
    inherited_manifest = json.loads(pinned_bytes(metro_manifest, plan["metroManifestSha256"]))
    metro = metro_geometry(json.loads(pinned_bytes(metro_mask, plan["metroMaskSha256"])), inherited_manifest)
    metro_keys = {(item["ix"], item["iz"]) for item in inherited_manifest["tiles"]}
    by_name = {item["file"]: item for item in plan["boundaries"]}
    province = boundary_dir / f"relation-{plan['oblastRelation']}.osm"
    kargat = boundary_dir / f"relation-{plan['kargatRelation']}.osm"
    for boundary in (province, kargat):
        pinned_bytes(boundary, by_name[boundary.name]["sha256"])
    sector, total, added = sector_geometry(plan, province, kargat, metro)
    tiles = added_tiles(added, plan["tileSize"], metro_keys)
    report = inspect_scope(plan, sector, total, added, metro, tiles, metro_keys)
    return plan, sector, total, added, metro, tiles, report


def add_scope_arguments(parser):
    parser.add_argument("--plan", type=Path, default=ROOT / "data/derived/eastern-plan.json")
    parser.add_argument("--boundary-dir", type=Path, required=True)
    parser.add_argument("--metro-mask", type=Path, required=True)
    parser.add_argument("--metro-manifest", type=Path, required=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    add_scope_arguments(parser)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    _, sector, total, added, _, tiles, report = prepare_scope(args.plan, args.boundary_dir, args.metro_mask, args.metro_manifest)
    previous = json.loads(args.metro_manifest.read_bytes())
    metro_keys = {(item["ix"], item["iz"]) for item in previous["tiles"]}
    write_review(args.output, report, sector, total, added, tiles, metro_keys)
    print(json.dumps(report, ensure_ascii=False, indent=2))
