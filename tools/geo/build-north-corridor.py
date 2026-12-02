"""Extract the north city corridor from the pinned OSM extract in one streaming pass."""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

import osmium
from pyproj import Transformer
from shapely import from_wkb, make_valid, normalize, prepare, transform
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from regional_import import (AREA_KEYS, OSM_GEOMETRY, ORIGIN, area_kind, classify_way, ground,
                             line_parts, polygon_rings, polygons, xy)
from p2_import import building_record, building_type, record

EXTRACT_URL = "https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/novosibirsk_oblast.osm.pbf"
MAP_KEYS = ("highway", "railway", "amenity", "natural", "landuse", "leisure", "crossing", "crossing:markings",
            "width", "lanes", "lanes:forward", "lanes:backward", "turn:lanes", "turn:lanes:forward",
            "turn:lanes:backward", "change:lanes", "oneway", "junction", "maxspeed", "sidewalk",
            "sidewalk:left", "sidewalk:right", "surface", "lit", "layer", "trolley_wire", "electrified",
            "power", "utility", "kerb", "kerb:height", "traffic_calming", "tactile_paving", "smoothness",
            "markings", "lane_markings", "barrier", "name", "footway", "cycleway", "bicycle", "crossing:island",
            "man_made", "building", "building:part", "name:en", "public_transport", "shelter", "bench", "shop",
            "ref", "addr:street", "addr:housenumber", "height", "material", "colour", "species", "leaf_type")
POINT_TYPES = {
    ("highway", "street_lamp"): "street-lamp", ("highway", "traffic_signals"): "traffic-signal",
    ("highway", "crossing"): "crossing", ("highway", "bus_stop"): "transport-stop",
    ("public_transport", "platform"): "transport-stop", ("natural", "tree"): "tree",
    ("power", "pole"): "utility-pole", ("power", "tower"): "utility-tower",
    ("man_made", "utility_pole"): "utility-pole", ("amenity", "bench"): "bench",
    ("amenity", "fuel"): "fuel", ("barrier", "bollard"): "bollard",
    ("railway", "tram_stop"): "transport-stop", ("railway", "subway_entrance"): "metro-entrance",
    ("historic", "memorial"): "memorial", ("historic", "monument"): "memorial",
    ("tourism", "artwork"): "artwork",
}
EXTRA_KEYS = tuple(sorted({key for key, _ in POINT_TYPES} | {"power", "trolley_wire", "barrier"}))
# Explicit adjoining urban block ensures the Lenin Square connection is included independently of bus 34.
CENTRAL_CONNECTION = LineString([(-1390, -664), (-1100, -570), (-760, -433), (-377, -271),
                                 (-28, -122), (4, -182), (-96, -770), (-236, -1453),
                                 (-357, -2090), (-529, -3074), (-546, -3335)])


def select_area(network, radius):
    routes = [LineString(row["path"]) for row in network["routes"]
              if row["id"].startswith("nsk-registry/54AV34-0116/")]
    if len(routes) != 2:
        raise ValueError("The public input must contain two reconstructed municipal bus 34 directions")
    full_north_route = unary_union(routes)
    # Keep street detail focused on the requested endpoint. The bus network itself runs to Tyulenina.
    detail_window = box(-2400, -8120, 4050, 550)
    return unary_union([full_north_route.intersection(detail_window), CENTRAL_CONNECTION]).buffer(radius)


def source_tags(tags):
    return {key: tags[key] for key in MAP_KEYS if key in tags}


def projected_geometry(encoded, geographic, area):
    geometry = from_wkb(bytes.fromhex(encoded))
    if geometry.is_empty or not geographic.intersects(box(*geometry.bounds)):
        return None
    result = transform(geometry, xy, interleaved=False)
    return result if area.intersects(result) else None


def geographic_window(area):
    easting, northing = ORIGIN["easting"], ORIGIN["northing"]
    utm_to_geo = Transformer.from_crs("EPSG:32644", "EPSG:4326", always_xy=True)
    x0, z0, x1, z1 = area.bounds
    corners = [utm_to_geo.transform(easting + x, northing - z) for x in (x0, x1) for z in (z0, z1)]
    lon, lat = zip(*corners)
    return min(lon) - .001, min(lat) - .001, max(lon) + .001, max(lat) + .001


def mapped_point(obj, tags, area, window):
    kind = next((kind for (key, value), kind in POINT_TYPES.items() if tags.get(key) == value), None)
    if not kind or not obj.location.valid():
        return None
    west, south, east, north = window
    if not west <= obj.lon <= east or not south <= obj.lat <= north:
        return None
    point = tuple(float(value) for value in xy(obj.lon, obj.lat))
    if area.covers(Point(point)):
        return {**record(f"node/{obj.id}", kind, tags), "position": point, "tags": source_tags(tags)}
    return None


def extract(pbf, network, radius, work):
    area = select_area(network, radius)
    window = geographic_window(area)
    geographic = box(*window)
    prepare(area)
    prepare(geographic)
    pool = osmium.io.ThreadPool(1)
    processor = (osmium.FileProcessor(pbf, thread_pool=pool)
                 .with_locations(f"sparse_file_array,{work / 'location.idx'}")
                 .with_areas(osmium.filter.KeyFilter(*AREA_KEYS))
                 .with_filter(osmium.filter.KeyFilter(*dict.fromkeys((*AREA_KEYS, *EXTRA_KEYS)))))
    timestamp = processor.header.get("osmosis_replication_timestamp")
    rows = {layer: [] for layer in ("roads", "paths", "rail", "surfaces", "buildings", "points", "utilities")}
    skipped = Counter()
    for obj in processor:
        source_type = obj.type_str()
        tags = dict(obj.tags)
        if source_type == "n":
            if point := mapped_point(obj, tags, area, window):
                rows["points"].append(point)
        elif source_type == "w":
            match = classify_way(tags)
            utility = tags.get("power") in {"line", "minor_line", "cable"} or tags.get("trolley_wire") == "yes"
            if not match and not utility:
                continue
            try:
                geometry = projected_geometry(OSM_GEOMETRY.create_linestring(obj), geographic, area)
            except (osmium.InvalidLocationError, RuntimeError):
                skipped["incompleteWays"] += 1
                continue
            if geometry is None:
                continue
            identifier = f"way/{obj.id}"
            # Preserve whole short links so shared nodes and direction remain available to consumers.
            for line in line_parts(geometry):
                if match:
                    layer, kind, width, width_source = match
                    row = {**record(identifier, kind, tags), "osmId": identifier, "points": line,
                           "width": round(width, 2), "widthSource": width_source, "tags": source_tags(tags)}
                    row.update({key: tags[key] for key in ("lanes", "lanes:forward", "lanes:backward",
                                                           "junction", "maxspeed") if key in tags})
                    rows[layer].append(row)
                if utility:
                    rows["utilities"].append({"id": identifier, "points": line, "tags": source_tags(tags)})
        elif source_type == "a":
            building = building_type(tags)
            surface = area_kind(tags)
            if not ground(tags) or not (building or surface):
                continue
            try:
                geometry = projected_geometry(OSM_GEOMETRY.create_multipolygon(obj), geographic, area)
            except (osmium.InvalidLocationError, RuntimeError):
                skipped["incompleteAreas"] += 1
                continue
            if geometry is None:
                continue
            if not geometry.is_valid:
                geometry = make_valid(geometry)
            if not building:
                geometry = geometry.intersection(area)
            identifier = f"{'way' if obj.from_way() else 'relation'}/{obj.orig_id()}"
            for index, polygon in enumerate(polygons(normalize(geometry)), 1):
                if polygon.area < .25:
                    continue
                item = f"{identifier}:{index}"
                rings = polygon_rings(polygon)
                row = building_record(item, building, tags, rings) if building else {
                    **record(item, surface, tags), "rings": rings,
                }
                row.update(osmId=identifier, tags=source_tags(tags))
                rows["buildings" if building else "surfaces"].append(row)
    with pbf.open("rb") as stream:
        source_sha = hashlib.file_digest(stream, "sha256").hexdigest()
    for features in rows.values():
        features.sort(key=lambda feature: feature["id"])
    return payload(area, radius, rows, skipped, timestamp, source_sha)


def payload(area, radius, rows, skipped, timestamp, source_sha):
    return {
        "schemaVersion": 1, "id": "north-city-corridor", "crs": "EPSG:32644", "origin": ORIGIN,
        "bounds": dict(zip(("minX", "minZ", "maxX", "maxZ"), area.bounds)), "bufferM": radius,
        "source": {"name": "OpenStreetMap contributors", "license": "ODbL-1.0", "url": EXTRACT_URL,
                   "copyright": "https://www.openstreetmap.org/copyright",
                   "replicationTimestamp": timestamp, "sha256": source_sha},
        "coverage": {"detailAreaKm2": round(area.area / 1_000_000, 3),
                     "counts": {key: len(value) for key, value in rows.items()},
                     "pointKinds": dict(Counter(row["kind"] for row in rows["points"])),
                     "skippedSourceRecords": dict(skipped)},
        **rows,
    }


def extract_tiles(directory, osm_db, network, radius, point_pbf=None):
    manifest = json.loads((directory / "manifest.json").read_bytes())
    area = select_area(network, radius)
    prepare(area)
    rows = {layer: [] for layer in ("roads", "paths", "rail", "surfaces", "buildings", "points", "utilities")}
    seen = set()
    with sqlite3.connect(osm_db.resolve().as_uri() + "?mode=ro", uri=True) as db:
        digest, timestamp = db.execute(
            "SELECT sha256,replication_timestamp FROM source WHERE filename='novosibirsk_oblast.osm.pbf'"
        ).fetchone()
        for entry in manifest["tiles"]:
            extent = entry["bounds"]
            if not area.intersects(box(extent["minX"], extent["minZ"], extent["maxX"], extent["maxZ"])):
                continue
            tile = json.loads((directory / entry["url"]).read_bytes())
            for layer, output in rows.items():
                for feature in tile.get(layer, []):
                    identifier = feature["id"]
                    if (layer, identifier) in seen:
                        continue
                    if "position" in feature:
                        geometry = Point(feature["position"])
                    elif "points" in feature:
                        geometry = LineString(feature["points"])
                    else:
                        shell, *holes = feature["rings"]
                        geometry = Polygon(shell, holes)
                    if not area.intersects(geometry):
                        continue
                    source = feature.get("osmId", identifier).split("/")
                    tags = {}
                    if len(source) == 2 and source[1].isdigit():
                        encoded = db.execute("SELECT tags FROM object WHERE type=? AND id=?",
                                             (source[0][0], int(source[1]))).fetchone()
                        tags = source_tags(json.loads(encoded[0])) if encoded else {}
                    output.append({**feature, "tags": tags})
                    if layer == "roads" and tags.get("trolley_wire") == "yes":
                        rows["utilities"].append({"id": identifier, "points": feature["points"], "tags": tags})
                    seen.add((layer, identifier))
    if point_pbf:
        with point_pbf.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError("Supplied point PBF does not match the public road snapshot")
        window = geographic_window(area)
        processor = osmium.FileProcessor(point_pbf, entities=osmium.osm.NODE, thread_pool=osmium.io.ThreadPool(1))
        processor.with_filter(osmium.filter.TagFilter(*POINT_TYPES.keys()))
        points = {row["id"]: row for row in rows["points"]}
        for obj in processor:
            if row := mapped_point(obj, dict(obj.tags), area, window):
                points[row["id"]] = {**points.get(row["id"], {}), **row}
        rows["points"] = list(points.values())
    for features in rows.values():
        features.sort(key=lambda feature: feature["id"])
    result = payload(area, radius, rows, {}, timestamp, digest)
    result["source"]["processedTiles"] = "regional world tiles and transport object tags"
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--pbf", type=Path)
    source.add_argument("--tiles", type=Path)
    parser.add_argument("--osm-db", type=Path)
    parser.add_argument("--point-pbf", type=Path, help="Recover mapped street furniture missing from tiled inputs")
    parser.add_argument("--network", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--buffer-m", default=95, type=float)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    network = json.loads(args.network.read_bytes())
    if args.tiles:
        if not args.osm_db:
            parser.error("--tiles requires --osm-db")
        result = extract_tiles(args.tiles, args.osm_db, network, args.buffer_m, args.point_pbf)
    else:
        with TemporaryDirectory(prefix="corridor-", dir=args.output.parent) as work:
            result = extract(args.pbf, network, args.buffer_m, Path(work))
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n",
                           encoding="utf-8", newline="\n")
    print(json.dumps(result["coverage"], ensure_ascii=False))


if __name__ == "__main__":
    main()
