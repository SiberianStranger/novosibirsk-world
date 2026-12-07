"""Stream attributed OSM extracts into independent, on-demand regional world tiles."""

from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import json
import math
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlparse

import numpy as np
import osmium
from pyproj import Transformer
from shapely import from_wkb, intersection, make_valid, normalize, prepare, transform
from shapely.geometry import Point, box

from p2_import import ORIGIN, PATH_WIDTH, ROAD_WIDTH, box_record, building_record, building_type, ground, line_width, record, surface_type
from regional_mask import PLAN, coverage_report, partition, polygon_rings, polygons, prepare as prepare_mask, tile_bounds, tile_coverage, tile_id, tile_indexes, write_json

LAYERS = ("buildings", "surfaces", "roads", "paths", "points", "rail")
RADIAL_ROADS = {"motorway": 12.8, "trunk": 10.5, "motorway_link": 5.6, "trunk_link": 5.0,
                "road": 5.0, "track": 3.2}
EXTRA_PATHS = {"bridleway": 2.2}
AREA_KEYS = ("building", "building:part", "landuse", "landcover", "natural", "water", "waterway", "leisure",
             "area:highway", "highway", "amenity", "aeroway", "historic")
FILTER_KEYS = (*AREA_KEYS, "railway", "public_transport", "place", "barrier", "entrance")
BARRIER_LINE_KINDS = {"fence", "wall", "retaining_wall", "hedge"}
BARRIER_NODE_KINDS = {"gate", "lift_gate", "swing_gate", "wicket_gate", "bollard", "block", "chain"}
EXTRA_SURFACES = {
    "farmland": "farmland", "farmyard": "farmyard", "orchard": "orchard", "allotments": "allotments",
    "industrial": "industrial", "commercial": "commercial", "residential": "residential",
    "railway": "rail-yard", "recreation_ground": "grass", "cemetery": "cemetery",
    "scrub": "scrub", "heath": "heath", "sand": "sand", "beach": "beach", "wetland": "wetland",
}
CRS = "EPSG:32644"
GEOGRAPHIC_FILTER = (81.12, 53.65, 83.44, 55.45)
TRANSFORMER = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
OSM_GEOMETRY = osmium.geom.WKBFactory()
MAX_TILE_BYTES = 5_000_000
MIN_FREE_BYTES = 2_000_000_000


def xy(lon, lat):
    easting, northing = TRANSFORMER.transform(lon, lat)
    return np.around(easting - ORIGIN["easting"], 2), np.around(ORIGIN["northing"] - northing, 2)


def overlaps(first, second):
    return first[0] <= second[2] and first[2] >= second[0] and first[1] <= second[3] and first[3] >= second[1]


def area_kind(tags):
    kind = surface_type(tags)
    if kind:
        return kind
    if tags.get("waterway") == "riverbank":
        return "water"
    if tags.get("landuse") == "reservoir":
        return "water"
    if tags.get("aeroway") in {"apron", "runway", "taxiway", "helipad"}:
        return "paving"
    return EXTRA_SURFACES.get(tags.get("landuse")) or EXTRA_SURFACES.get(tags.get("natural"))


def line_parts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "LineString":
        yield [[round(x, 2), round(z, 2)] for x, z in geometry.coords]
    elif geometry.geom_type in {"MultiLineString", "GeometryCollection"}:
        for line in geometry.geoms:
            yield from line_parts(line)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


class RegionalTiles:
    def __init__(self, store, tiles, footprint, size, corroborated=None):
        self.store, self.tiles, self.footprint, self.size = store, tiles, footprint, size
        self.corroborated = corroborated or {}
        self.bounds = footprint.bounds
        self.summary = Counter()
        prepare(footprint)
        self.boxes = {key: box(*tile_bounds(*key, size)) for key in tiles}
        self.store.executescript("""
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;
            PRAGMA cache_size=-24000;
            PRAGMA temp_store=FILE;
            CREATE TABLE features(
                ix INTEGER, iz INTEGER, layer TEXT, id TEXT, payload TEXT,
                PRIMARY KEY(ix, iz, layer, id)
            ) WITHOUT ROWID;
        """)

    def add(self, key, layer, row):
        payload = encoded(row)
        fields = (*key, layer, row["id"], payload)
        inserted = self.store.execute("INSERT OR IGNORE INTO features VALUES(?,?,?,?,?)", fields).rowcount
        if inserted:
            self.summary[layer] += 1
        else:
            previous = self.store.execute("SELECT payload FROM features WHERE ix=? AND iz=? AND layer=? AND id=?", fields[:4]).fetchone()
            if previous != (payload,):
                self.summary["overlap_variants"] += 1
                if self.summary["overlap_variants"] <= 12:
                    print(f"Overlapping source variant at {key} {layer} {row['id']}", flush=True)

    def candidates(self, geometry, margin=0):
        if not overlaps(self.bounds, geometry.bounds):
            return
        west, south, east, north = geometry.bounds
        limits = (west - margin, south - margin, east + margin, north + margin)
        for key in tile_indexes(limits, self.size):
            if key in self.tiles and self.boxes[key].intersects(geometry):
                yield key

    def area(self, source_id, geometry, tags):
        building = building_type(tags)
        kind = building or area_kind(tags)
        if not kind or not self.footprint.intersects(geometry):
            return
        if not geometry.is_valid:
            geometry = make_valid(geometry)
        if building:
            # Keep whole building records so a wall or courtyard is consistent across a tile edge.
            pieces = list(polygons(normalize(geometry)))
            for index, polygon in enumerate(pieces):
                if polygon.area < 0.25:
                    continue
                identifier = source_id if len(pieces) == 1 else f"{source_id}:{index + 1}"
                row = building_record(identifier, kind, tags, polygon_rings(polygon), self.corroborated.get(source_id))
                row["osmId"] = source_id
                for key in self.candidates(polygon):
                    self.add(key, "buildings", row)
            return
        for key in self.candidates(geometry):
            clipped = intersection(geometry, self.tiles[key][0], grid_size=0.01)
            pieces = list(polygons(normalize(clipped)))
            for index, polygon in enumerate(pieces):
                if polygon.area < 0.25:
                    continue
                identifier = f"{source_id}@{tile_id(*key)}:{index + 1}"
                row = {**record(identifier, kind, tags), "osmId": source_id, "rings": polygon_rings(polygon)}
                if kind == "water":
                    row["water"] = tags.get("water", "river" if tags.get("waterway") == "riverbank" else "water")
                self.add(key, "surfaces", row)

    def line(self, source_id, geometry, tags, layer, kind, width, width_source):
        if not self.footprint.intersects(geometry):
            return
        for key in self.candidates(geometry):
            clipped = intersection(geometry, self.tiles[key][0], grid_size=0.01)
            for index, points in enumerate(line_parts(clipped)):
                if len(points) < 2 or points[0] == points[-1] and len(points) < 4:
                    continue
                if not geometry.is_closed and (tags.get("oneway") or kind in {"motorway", "motorway_link"}):
                    if geometry.project(Point(points[-1])) < geometry.project(Point(points[0])):
                        points.reverse()
                identifier = f"{source_id}@{tile_id(*key)}:{index + 1}"
                row = record(identifier, kind, tags)
                row.update(osmId=source_id, points=points, width=round(width, 2), widthSource=width_source)
                row.update({key: tags[key] for key in ("lanes", "lanes:forward", "lanes:backward", "maxspeed", "junction", "ref", "lit") if key in tags})
                if tags.get("bridge", "no") != "no":
                    row["bridge"] = True
                if tags.get("tunnel", "no") != "no":
                    row["tunnel"] = True
                self.add(key, layer, row)

    def linear_point(self, source_id, geometry, tags, kind):
        if not self.footprint.intersects(geometry):
            return
        for key in self.candidates(geometry):
            clipped = intersection(geometry, self.tiles[key][0], grid_size=0.01)
            for index, points in enumerate(line_parts(clipped)):
                if len(points) < 2:
                    continue
                mid = [round((points[0][0] + points[1][0]) / 2, 2), round((points[0][1] + points[1][1]) / 2, 2)] if len(points) == 2 else points[len(points) // 2]
                identifier = f"{source_id}@{tile_id(*key)}:{index + 1}"
                row = {"id": identifier, "osmId": source_id, "kind": kind, "position": mid, "points": points}
                if kind == "barrier" and "barrier" in tags:
                    row["barrier"] = tags["barrier"]
                self.add(key, "points", row)

    def point(self, source_id, location, tags):
        if tags.get("natural") == "tree":
            kind = "tree"
        elif tags.get("public_transport") in {"platform", "stop_position", "station"} or tags.get("highway") == "bus_stop" or tags.get("railway") in {"station", "halt", "tram_stop", "subway_entrance"}:
            kind = "transport-stop"
        elif tags.get("place") in {"city", "town", "village", "suburb", "quarter", "neighbourhood"} and tags.get("name"):
            kind = "place"
        elif tags.get("historic") in {"memorial", "monument"}:
            kind = "memorial"
        elif tags.get("highway") == "crossing":
            kind = "crossing"
        elif "entrance" in tags and tags["entrance"] != "no":
            kind = "entrance"
        elif tags.get("amenity") == "bench":
            kind = "bench"
        elif tags.get("barrier") in BARRIER_NODE_KINDS:
            kind = "barrier"
        else:
            return
        position = tuple(float(value) for value in xy(location.lon, location.lat))
        key = tuple(math.floor(value / self.size) for value in position)
        if key not in self.tiles or not self.tiles[key][0].covers(Point(position)):
            return
        row = {**record(source_id, kind, tags), "position": position}
        row.update({key: tags[key] for key in ("public_transport", "railway", "bus", "tram", "subway", "ref", "name:en", "crossing", "entrance", "barrier") if key in tags})
        self.add(key, "points", row)


def classify_way(tags):
    kind = tags.get("highway")
    if tags.get("area") == "yes" or tags.get("location") == "underground" or tags.get("indoor"):
        return None
    if kind in ROAD_WIDTH or kind in RADIAL_ROADS:
        layer, fallback = "roads", RADIAL_ROADS
    elif kind in PATH_WIDTH or kind in EXTRA_PATHS:
        layer, fallback = "paths", EXTRA_PATHS
    elif tags.get("railway") in {"rail", "light_rail", "subway", "tram", "narrow_gauge", "funicular"}:
        return "rail", tags["railway"], 2.2, "class-estimate"
    else:
        return None
    width, width_source = line_width(kind, tags)
    return layer, kind, width or fallback[kind], width_source


def geometry_location(wkb):
    geometry = from_wkb(bytes.fromhex(wkb))
    if geometry.is_empty or not overlaps(GEOGRAPHIC_FILTER, geometry.bounds):
        return None
    return transform(geometry, xy, interleaved=False)


def file_digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def source_record(path, url, sha256):
    if urlparse(url).scheme != "https" or file_digest(path) != sha256:
        raise ValueError(f"Missing or invalid pinned source: {path.name}")
    return {"file": path.name, "url": url, "sha256": sha256, "bytes": path.stat().st_size}


def ingest(path, location_path, region, explicit_relation, *, location_index=None):
    thread_pool = osmium.io.ThreadPool(1)
    processor = (osmium.FileProcessor(path, thread_pool=thread_pool)
                 .with_locations(location_index or f"sparse_file_array,{location_path}")
                 .with_areas(osmium.filter.KeyFilter(*AREA_KEYS))
                 .with_filter(osmium.filter.KeyFilter(*FILTER_KEYS)))
    timestamp = processor.header.get("osmosis_replication_timestamp")
    print(f"Importing {path.name} from {timestamp or 'an undated extract header'}", flush=True)
    for obj in processor:
        kind = obj.type_str()
        if kind == "n":
            if obj.location.valid():
                lon, lat = obj.location.lon, obj.location.lat
                if overlaps(GEOGRAPHIC_FILTER, (lon, lat, lon, lat)):
                    region.point(f"node/{obj.id}", obj.location, dict(obj.tags))
        elif kind == "w":
            tags = dict(obj.tags)
            match = classify_way(tags)
            linear_kind = (
                "tree_row" if tags.get("natural") == "tree_row"
                else "barrier" if tags.get("barrier") in BARRIER_LINE_KINDS
                else None
            )
            if match:
                try:
                    geometry = geometry_location(OSM_GEOMETRY.create_linestring(obj))
                except (osmium.InvalidLocationError, RuntimeError, ValueError):
                    region.summary["incomplete_line_source"] += 1
                    continue
                if geometry is not None:
                    region.line(f"way/{obj.id}", geometry, tags, *match)
            elif linear_kind and ground(tags) and not (building_type(tags) or area_kind(tags)):
                try:
                    geometry = geometry_location(OSM_GEOMETRY.create_linestring(obj))
                except (osmium.InvalidLocationError, RuntimeError, ValueError):
                    region.summary["incomplete_line_source"] += 1
                    continue
                if geometry is not None:
                    region.linear_point(f"way/{obj.id}", geometry, tags, linear_kind)
        elif kind == "a":
            if not obj.from_way() and obj.orig_id() == explicit_relation:
                continue
            tags = dict(obj.tags)
            if not ground(tags) or not (building_type(tags) or area_kind(tags)):
                continue
            try:
                geometry = geometry_location(OSM_GEOMETRY.create_multipolygon(obj))
            except (osmium.InvalidLocationError, RuntimeError, ValueError):
                region.summary["incomplete_area_source"] += 1
                continue
            if geometry is not None:
                source_type = "way" if obj.from_way() else "relation"
                region.area(f"{source_type}/{obj.orig_id()}", geometry, tags)
    region.store.commit()
    return timestamp


def ensure_space(path):
    if shutil.disk_usage(path).free < MIN_FREE_BYTES:
        raise OSError("Regional import requires 2 GB of free working space")


def deliver(region, report, inputs, output):
    (output / "tiles").mkdir(parents=True)
    index = []
    for key, (coverage, _) in region.tiles.items():
        if len(index) % 128 == 0:
            ensure_space(output)
        identifier = tile_id(*key)
        bounds = box_record(tile_bounds(*key, region.size))
        tile = {"schemaVersion": 1, "id": identifier, "bounds": bounds, "coverage": tile_coverage(coverage)}
        tile.update({layer: [] for layer in LAYERS})
        for layer, payload in region.store.execute("SELECT layer,payload FROM features WHERE ix=? AND iz=? ORDER BY layer,id", key):
            tile[layer].append(json.loads(payload))
        relative = f"tiles/{identifier}.json"
        target = output / relative
        write_json(target, tile)
        size = target.stat().st_size
        if size > MAX_TILE_BYTES:
            raise ValueError(f"{identifier} exceeds the regional tile limit: {size} bytes")
        index.append({"id": identifier, "ix": key[0], "iz": key[1], "bounds": bounds, "url": relative, "bytes": size,
                      "sha256": file_digest(target), "featureCounts": {layer: len(tile[layer]) for layer in LAYERS}})
    manifest = {
        "schemaVersion": 1, "id": "novosibirsk-region", "crs": CRS, "origin": ORIGIN, "tileSize": region.size,
        "bounds": box_record(region.bounds), "legacy": {"manifest": "../p2/manifest.json", "cellSize": 256},
        "source": {"name": "OpenStreetMap contributors", "license": "ODbL-1.0", "copyright": "https://www.openstreetmap.org/copyright", "inputs": inputs},
        "coverageReport": "coverage.json", "anchors": report["anchorChecks"], "tiles": index,
    }
    report["featureReferences"] = dict(region.summary)
    report["totalTileBytes"] = sum(item["bytes"] for item in index)
    report["largestTileBytes"] = max(item["bytes"] for item in index)
    write_json(output / "coverage.json", report)
    write_json(output / "manifest.json", manifest)


def write_mask_review(output, report, zones, footprint):
    output.mkdir(parents=True)
    write_json(output / "coverage.json", report)
    write_json(output / "coverage-polygons.json", {
        "crs": CRS, "origin": ORIGIN, "axes": ["east", "south"],
        "zones": [{"id": key, "polygons": tile_coverage(shape)} for key, shape in zones.items()],
        "playable": tile_coverage(footprint),
    })


def run(source_dir, sources_path, plan_path, output, mask_only, staging=None, review=None, corroborated_path=None):
    pinned = json.loads(sources_path.read_bytes())
    input_paths, inputs = [], []
    for item in pinned:
        path = source_dir / item["file"]
        if mask_only and path.suffix == ".pbf":
            continue
        inputs.append(source_record(path, item["url"], item["sha256"]))
        input_paths.append(path)
    plan_stub = json.loads(plan_path.read_bytes())
    city = source_dir / f"relation-{plan_stub['municipalRelation']}.osm"
    reservoir = source_dir / f"relation-{plan_stub['reservoirRelation']}.osm"
    bypass_path = source_dir / f"relation-{plan_stub['northBypassRelation']}.osm"
    expected = {path for path in input_paths if path.suffix == ".osm"}
    if {city, reservoir, bypass_path} != expected:
        raise ValueError("Pinned relation inputs do not match the coverage plan")
    plan, zones, water, footprint, bypass = prepare_mask(plan_path, city, reservoir, bypass_path)
    tiles = partition(plan, zones, footprint)
    report = coverage_report(plan, zones, water, footprint, tiles)
    report["northBypass"] = bypass
    print(f"Coverage: {report['areaKm2']} km2, {len(tiles)} tiles, {len(report['anchorChecks'])} named anchors", flush=True)
    if review is not None:
        write_mask_review(review, report, zones, footprint)
    if mask_only:
        write_mask_review(output, report, zones, footprint)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return
    corroborated = json.loads(corroborated_path.read_bytes()) if corroborated_path else None
    with closing(sqlite3.connect(staging / "features.sqlite")) as store:
        region = RegionalTiles(store, tiles, footprint, plan["tileSize"], corroborated=corroborated)
        region.area(f"relation/{plan['reservoirRelation']}", water, {"natural": "water", "water": "reservoir", "name": "Новосибирское водохранилище"})
        for path, entry in zip(input_paths, inputs):
            if path.suffix == ".pbf":
                ensure_space(staging)
                entry["sourceTimestamp"] = ingest(path, staging / f"{path.stem}.nodes", region, plan["reservoirRelation"])
        candidate = staging / "world"
        deliver(region, report, inputs, candidate)
    candidate.rename(output)
    print(f"Wrote {len(tiles)} independent tiles ({report['totalTileBytes']:,} bytes) to {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--plan", type=Path, default=PLAN)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--mask-only", action="store_true")
    parser.add_argument("--review", type=Path, help="Save the reviewed mask before importing the geometry")
    parser.add_argument("--corroborated", type=Path, default=None, help="Optional corroborated height/series lookup JSON")
    parser.add_argument("--staging", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.mask_only or args.staging is not None:
        run(args.source_dir, args.sources, args.plan, args.output, args.mask_only, args.staging, args.review, args.corroborated)
    else:
        if args.output.exists():
            parser.error(f"Select a new output path: {args.output}")
        args.output.parent.mkdir(parents=True, exist_ok=True)
        ensure_space(args.output.parent)
        # A named libosmium location index may retain its Windows handle until process exit.
        with TemporaryDirectory(prefix="region-build-", dir=args.output.parent) as staging:
            result = subprocess.run([sys.executable, "-B", "-X", "utf8", __file__, *sys.argv[1:], "--staging", staging])
        raise SystemExit(result.returncode)
