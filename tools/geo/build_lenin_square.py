"""Build the P1 Lenin Square world from an OpenStreetMap XML map extract."""
import argparse
import hashlib
import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from pyproj import Transformer
from shapely import make_valid
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import polygonize, unary_union


ROOT = Path(__file__).resolve().parents[2]
ORIGIN_E, ORIGIN_N = 622720, 6099712
BOUNDS = (-115, -370, 440, 155)
CROP = box(*BOUNDS)
PROJECT = Transformer.from_crs(4326, 32644, always_xy=True)
MAP_URL = "https://api.openstreetmap.org/api/0.6/map?bbox=82.918,55.027,82.928,55.034"
OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright"
ODBL = "https://opendatacommons.org/licenses/odbl/1-0/"
ROAD_WIDTHS = {
    "primary": 9.6, "secondary": 7, "tertiary": 6, "unclassified": 5.5,
    "residential": 5, "living_street": 4, "service": 3.6,
    "primary_link": 4.5, "secondary_link": 4, "tertiary_link": 4,
}
PATH_WIDTHS = {
    "pedestrian": 4, "footway": 2.2, "path": 1.6, "steps": 2,
    "cycleway": 2.4, "track": 2.6,
}
MONUMENT, NOVAT, NOVAT_ENTRY, METRO_ENTRY = "1254292477", "25642973", "654020102", "280797705"
SPAWN_WAY = "570435290"


def tags(element):
    return {tag.attrib["k"]: tag.attrib["v"] for tag in element.findall("tag")}


def number(value):
    if value is not None and re.fullmatch(r"\s*\d+(\.\d+)?\s*(m)?\s*", value):
        return float(value.strip().removesuffix("m").strip())
    return None


def position(lon, lat):
    easting, northing = PROJECT.transform(float(lon), float(lat))
    return easting - ORIGIN_E, ORIGIN_N - northing


def rounded(points):
    return [[round(x, 2), round(z, 2)] for x, z in points]


def components(geometry, kind):
    if geometry.is_empty:
        return []
    if geometry.geom_type == kind:
        return [geometry]
    return [
        part
        for collection in getattr(geometry, "geoms", ())
        for part in components(collection, kind)
    ]


def surface_kind(t):
    if t.get("historic") == "memorial":
        return "memorial"
    if t.get("leisure") == "park":
        return "park"
    if t.get("natural") == "wood" or t.get("landuse") == "forest":
        return "wood"
    if t.get("landuse") in {"grass", "meadow", "village_green"} or t.get("landcover") == "grass":
        return "grass"
    if "water" in t or t.get("natural") == "water":
        return "water"
    if t.get("highway") in {"pedestrian", "footway"} or t.get("area:highway") in {"pedestrian", "footway"}:
        return "paving"
    if t.get("amenity") == "parking" and t.get("parking") != "underground":
        return "parking"
    if t.get("landuse") == "flowerbed":
        return "flowerbed"
    return None


def ground_level(t):
    return (
        t.get("location") != "underground" and t.get("tunnel", "no") == "no"
        and t.get("indoor") is None and not t.get("layer", "").startswith("-")
    )


def metadata(identifier, kind, t):
    result = {"id": identifier, "kind": kind}
    if "name" in t:
        result["name"] = t["name"]
    if "surface" in t:
        result["surface"] = t["surface"]
    return result


def polygon_rows(identifier, t, geometry, building):
    kind = t.get("building:part", t.get("building")) if building else surface_kind(t)
    rows = []
    parts = components(make_valid(geometry).intersection(CROP), "Polygon")
    for i, polygon in enumerate(parts):
        if polygon.area < 0.5:
            continue
        polygon = orient(polygon, sign=1)
        name = identifier if len(parts) == 1 else f"{identifier}:{i + 1}"
        result = metadata(name, kind, t)
        result["rings"] = [rounded(polygon.exterior.coords)] + [
            rounded(hole.coords) for hole in polygon.interiors
        ]
        if building:
            levels = number(t.get("building:levels"))
            height = number(t.get("height"))
            height_source = "osm-height"
            if height is None or height <= 0:
                height_source = "osm-levels-estimate" if levels else "default-estimate"
                height = levels * 3.2 if levels else (3.4 if kind in {"garage", "garages", "service", "shed"} else 8)
            base_height = number(t.get("min_height"))
            if base_height is None:
                base_height = (number(t.get("building:min_level")) or 0) * 3.2
            result.update(
                height=round(height, 2), levels=levels,
                baseHeight=round(min(base_height, height - 0.1), 2), heightSource=height_source,
            )
            if "building:part" in t:
                result["part"] = True
        rows.append(result)
    return rows


def line_rows(identifier, t, points, width_default):
    kind = t["highway"]
    lanes = number(t.get("lanes"))
    explicit_width = number(t.get("width"))
    width = explicit_width or (lanes * 3.2 if lanes and kind in ROAD_WIDTHS else width_default)
    lines = components(LineString(points).intersection(CROP), "LineString")
    rows = []
    for i, line in enumerate(lines):
        if line.length < 0.4:
            continue
        name = identifier if len(lines) == 1 else f"{identifier}:{i + 1}"
        result = metadata(name, kind, t)
        result.update(
            points=rounded(line.coords), width=round(width, 2),
            widthSource="osm-width" if explicit_width else (
                "osm-lanes-estimate" if lanes and kind in ROAD_WIDTHS else "class-estimate"
            ),
        )
        if "layer" in t:
            result["layer"] = int(t["layer"]) if t["layer"].lstrip("-").isdigit() else 0
        if "footway" in t:
            result["footway"] = t["footway"]
        if "access" in t:
            result["access"] = t["access"]
        if "oneway" in t:
            result["oneway"] = t["oneway"]
        rows.append(result)
    return rows


def relation_polygon(element, ways):
    rings = {"outer": [], "inner": []}
    member_ids = set()
    for member in element.findall("member"):
        ref = member.get("ref")
        role = member.get("role") or "outer"
        if member.get("type") != "way" or role not in rings:
            continue
        if ref not in ways or not ways[ref]:
            return None, set()
        rings[role].append(LineString(ways[ref]))
        if role == "outer":
            member_ids.add(ref)
    shells = list(polygonize(rings["outer"]))
    holes = list(polygonize(rings["inner"]))
    if not shells:
        return None, set()
    return unary_union(shells).difference(unary_union(holes)), member_ids


def load_world(path):
    xml_bytes = path.read_bytes()
    osm = ET.fromstring(xml_bytes)
    if osm.tag != "osm" or "openstreetmap.org/copyright" not in osm.get("attribution", ""):
        raise ValueError("Expected an attributed OpenStreetMap map API extract")
    extent = osm.find("bounds")
    if extent is None:
        raise ValueError("The extract must declare its locality bounds")
    sampled = Polygon([
        position(extent.get(x), extent.get(y))
        for x, y in (("minlon", "minlat"), ("maxlon", "minlat"), ("maxlon", "maxlat"), ("minlon", "maxlat"))
    ])
    if not sampled.covers(CROP):
        raise ValueError("P1 rectangle lies outside the mapped sample")
    nodes = {el.get("id"): position(el.get("lon"), el.get("lat")) for el in osm.findall("node")}
    way_elements = {el.get("id"): el for el in osm.findall("way")}
    ways = {}
    for identifier, el in way_elements.items():
        refs = [node.get("ref") for node in el.findall("nd")]
        ways[identifier] = [nodes[ref] for ref in refs] if all(ref in nodes for ref in refs) else []

    buildings, surfaces, roads, paths = [], [], [], []
    consumed_building_members, consumed_surface_members = set(), set()
    for relation in osm.findall("relation"):
        t = tags(relation)
        building = t.get("building") not in {None, "no"} or "building:part" in t
        ground = surface_kind(t)
        if t.get("type") != "multipolygon" or not ground_level(t) or not (building or ground):
            continue
        geometry, members = relation_polygon(relation, ways)
        if geometry is None:
            continue
        rows = polygon_rows(f"relation/{relation.get('id')}", t, geometry, building)
        if rows:
            (buildings if building else surfaces).extend(rows)
            if building:
                consumed_building_members.update(members)
            else:
                consumed_surface_members.update(
                    ref for ref in members if surface_kind(tags(way_elements[ref])) == ground
                )

    for identifier, points in ways.items():
        if len(points) < 2:
            continue
        t = tags(way_elements[identifier])
        if not ground_level(t):
            continue
        polygon = len(points) > 3 and points[0] == points[-1]
        building = t.get("building") not in {None, "no"} or "building:part" in t
        ground = surface_kind(t)
        item_id = f"way/{identifier}"
        if polygon and building and identifier not in consumed_building_members:
            buildings.extend(polygon_rows(item_id, t, Polygon(points), building=True))
        if polygon and ground and identifier not in consumed_surface_members and not building:
            if t.get("highway") not in PATH_WIDTHS or t.get("area") == "yes" or "area:highway" in t:
                surfaces.extend(polygon_rows(item_id, t, Polygon(points), building=False))
        kind = t.get("highway")
        if t.get("area") == "yes":
            continue
        if kind in ROAD_WIDTHS:
            roads.extend(line_rows(item_id, t, points, ROAD_WIDTHS[kind]))
        elif kind in PATH_WIDTHS:
            paths.extend(line_rows(item_id, t, points, PATH_WIDTHS[kind]))

    monument = Polygon(ways[MONUMENT])
    spawn = Point(ways[SPAWN_WAY][-1])
    theater_entry = Point(nodes[NOVAT_ENTRY])
    metro_entry = Point(nodes[METRO_ENTRY])
    theater_goal = Point(theater_entry.x - 3.5, theater_entry.y)
    # The memorial has a large footprint. Collision-aware goals use its near edge.
    monument_goal = Point(60, -135)
    for point in (spawn, theater_goal, metro_entry, monument_goal):
        if not CROP.contains(point):
            raise ValueError(f"An anchor is outside the P1 bounds: {point}")
        for building in buildings:
            if Polygon(building["rings"][0], building["rings"][1:]).covers(point):
                raise ValueError(f"An anchor overlaps a building: {point} / {building['id']}")
        if monument.covers(point):
            raise ValueError(f"An anchor overlaps the memorial: {point}")

    points = []
    for el in osm.findall("node"):
        t = tags(el)
        xy = nodes[el.get("id")]
        if CROP.covers(Point(xy)) and t.get("natural") == "tree":
            points.append({"id": f"node/{el.get('id')}", "kind": "tree", "position": rounded([xy])[0]})

    def anchor(point):
        return rounded([point.coords[0]])[0]

    assert abs(math.dist(anchor(spawn), anchor(metro_entry)) - 56.56) < 0.05
    return {
        "schemaVersion": 1,
        "id": "lenin-square",
        "crs": "EPSG:32644",
        "origin": {"easting": ORIGIN_E, "northing": ORIGIN_N},
        "bounds": dict(zip(("minX", "minZ", "maxX", "maxZ"), BOUNDS)),
        "ground": {"height": 0, "heightSource": "flat-p1-placeholder"},
        "source": {
            "name": "OpenStreetMap contributors", "url": MAP_URL, "sha256": hashlib.sha256(xml_bytes).hexdigest(),
            "copyright": OSM_COPYRIGHT, "license": "ODbL-1.0", "licenseUrl": ODBL,
            "latestElementTimestamp": max(el.get("timestamp", "") for el in osm),
            "seasonVerification": "unverified",
        },
        "spawn": {
            "position": anchor(spawn), "headingDeg": 107, "osmId": f"way/{SPAWN_WAY}",
        },
        "landmarks": {
            "monument": {
                "position": anchor(monument.centroid), "approachPosition": anchor(monument_goal),
                "label": "Памятник В. И. Ленину", "osmId": f"way/{MONUMENT}",
            },
            "novat": {
                "position": anchor(theater_goal), "anchorPosition": anchor(theater_entry),
                "label": "Оперный театр", "osmId": f"way/{NOVAT}", "entranceOsmId": f"node/{NOVAT_ENTRY}",
            },
            "metro": {
                "position": anchor(metro_entry), "label": "Площадь Ленина, вход № 2",
                "osmId": f"node/{METRO_ENTRY}",
            },
        },
        "surfaces": surfaces,
        "roads": roads,
        "paths": paths,
        "buildings": buildings,
        "points": points,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="OpenStreetMap XML for the Lenin Square extract")
    parser.add_argument("--output", type=Path, default=ROOT / "apps/web/public/world/lenin-square.json")
    args = parser.parse_args()
    result = load_world(args.source)
    # Keep every record on a separate line without making coordinate arrays tall.
    arrays = {"buildings", "surfaces", "roads", "paths", "points"}
    members = []
    for key, value in result.items():
        property_name = json.dumps(key)
        if key in arrays:
            records = ",\n".join(f"    {json.dumps(row, ensure_ascii=False, separators=(',', ':'))}" for row in value)
            members.append(f"  {property_name}: [\n{records}\n  ]")
        else:
            members.append(f"  {property_name}: {json.dumps(value, ensure_ascii=False)}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("{\n" + ",\n".join(members) + "\n}\n", encoding="utf-8", newline="\n")
    print(json.dumps({key: len(result[key]) for key in sorted(arrays)}))


if __name__ == "__main__":
    main()
