"""Build the 2 km regional tile grid over the approved map footprint."""

from __future__ import annotations

from collections import deque
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

from shapely import intersection, make_valid, normalize, prepare as prepare_geometry, union_all
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient

from p2_import import ROOT, assemble_rings, box_record, project

PLAN = ROOT / "data/derived/region-plan.json"


def polygons(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        yield geometry
    elif geometry.geom_type in {"MultiPolygon", "GeometryCollection"}:
        for child in geometry.geoms:
            yield from polygons(child)


def polygon_rings(polygon):
    polygon = orient(polygon, sign=1)
    return [[[round(x, 2), round(z, 2)] for x, z in ring.coords]
            for ring in (polygon.exterior, *polygon.interiors)]


def read_relation(source, identifier):
    nodes, ways = {}, {}
    children = None
    iterator = ET.iterparse(source, events=("start", "end"))
    _, root = next(iterator)
    for event, element in iterator:
        if event != "end" or element.tag not in {"node", "way", "relation"}:
            continue
        key = element.attrib["id"]
        if element.tag == "node":
            nodes[key] = project(float(element.attrib["lon"]), float(element.attrib["lat"]))
        elif element.tag == "way":
            ways[key] = ([ref.attrib["ref"] for ref in element.findall("nd")], {})
        elif key == str(identifier):
            children = [(item.attrib["ref"], item.get("role", "")) for item in element.findall("member")
                        if item.get("type") == "way"]
        root.clear()
    if children is None:
        raise ValueError(f"Relation {identifier} not found in {source.name}")
    return nodes, ways, children


def relation_polygon(source, identifier):
    nodes, ways, children = read_relation(source, identifier)
    shells = assemble_rings([key for key, role in children if role in {"outer", ""}], ways, nodes)
    holes = assemble_rings([key for key, role in children if role == "inner"], ways, nodes)
    if not shells or holes is None:
        raise ValueError(f"Incomplete relation {identifier} in {source.name}")
    boundaries = [Polygon(shell) for shell in shells]
    inner_by_shell = {index: [] for index in range(len(shells))}
    for hole in holes:
        containing = [index for index, boundary in enumerate(boundaries) if boundary.covers(Point(hole[0]))]
        if not containing:
            raise ValueError(f"Unassigned inner ring in relation {identifier}")
        index = min(containing, key=lambda item: boundaries[item].area)
        inner_by_shell[index].append(hole)
    return union_all([polygon for index, shell in enumerate(shells)
                      for polygon in polygons(make_valid(Polygon(shell, inner_by_shell[index])))])


def tile_bounds(ix, iz, size):
    return ix * size, iz * size, (ix + 1) * size, (iz + 1) * size


def tile_id(ix, iz):
    return f"r{ix}_{iz}"


def tile_indexes(bounds, size):
    min_x, min_z, max_x, max_z = bounds
    for ix in range(math.floor(min_x / size), math.floor(max_x / size) + 1):
        for iz in range(math.floor(min_z / size), math.floor(max_z / size) + 1):
            yield ix, iz


def write_json(path, value):
    with path.open("w", encoding="utf-8", newline="\n") as output:
        json.dump(value, output, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
        output.write("\n")


def prepare(plan_path, municipality_path, reservoir_path, bypass_path):
    plan = json.loads(plan_path.read_bytes())
    city = relation_polygon(municipality_path, plan["municipalRelation"])
    water = relation_polygon(reservoir_path, plan["reservoirRelation"])
    # The coverage edge is a planning margin. Keep the measured water rings untouched.
    reservoir = water.simplify(2, preserve_topology=True).buffer(plan["reservoirCoastalBufferM"], quad_segs=8)
    reservoir = union_all((reservoir, water))
    named = {item["id"]: Polygon([project(*point) for point in item["ring"]]) for item in plan["zones"]}
    nodes, ways, members = read_relation(bypass_path, plan["northBypassRelation"])
    route_ids = sorted({key for key, _ in members})
    road = union_all([LineString([nodes[node] for node in ways[key][0]]) for key in route_ids])
    named["north-bypass"] = union_all((named["north-bypass"], road.buffer(plan["roadCorridorBufferM"], quad_segs=8)))
    zones = {"novosibirsk": city, **named, "reservoir": reservoir}
    footprint = union_all(list(zones.values()))
    if len(list(polygons(footprint))) != 1:
        raise ValueError("Regional footprint has disconnected parts")
    if not footprint.covers(road):
        raise ValueError("The mapped northern bypass is not fully covered")
    bypass = {"relation": plan["northBypassRelation"], "memberWays": len(route_ids),
              "sourceWayIds": [f"way/{key}" for key in route_ids],
              "projectedLineworkKm": round(road.length / 1000, 3), "wholeRelationCovered": True}
    return plan, zones, water, footprint, bypass


def partition(plan, zones, footprint):
    size = plan["tileSize"]
    tiles = {}
    prepare_geometry(footprint)
    for ix, iz in tile_indexes(footprint.bounds, size):
        tile_box = box(*tile_bounds(ix, iz, size))
        if not footprint.intersects(tile_box):
            continue
        geometry = union_all(list(polygons(intersection(footprint, tile_box, grid_size=0.01))))
        if geometry.is_empty or geometry.area <= 0.01:
            continue
        zone_ids = [name for name, polygon in zones.items() if polygon.intersects(geometry)]
        tiles[ix, iz] = (geometry, zone_ids)

    unseen = set(tiles)
    pending = deque([min(unseen)])
    unseen.remove(pending[0])
    while pending:
        ix, iz = pending.popleft()
        for neighbor in ((ix-1, iz), (ix+1, iz), (ix, iz-1), (ix, iz+1)):
            if neighbor in unseen:
                unseen.remove(neighbor)
                pending.append(neighbor)
    if unseen:
        raise ValueError(f"Disconnected tile grid: {len(unseen)} cells outside the main component")
    return tiles


def coverage_report(plan, zones, water, footprint, tiles):
    anchors = []
    for item in plan["anchorChecks"]:
        position = project(*item["lonLat"])
        point = Point(position)
        if not footprint.covers(point):
            raise ValueError(f"Coverage is missing {item['id']}: {item['lonLat']}")
        ix, iz = (math.floor(value / plan["tileSize"]) for value in position)
        anchors.append({**item, "position": position, "tileId": tile_id(ix, iz)})
    return {
        "schemaVersion": 1,
        "tileCount": len(tiles),
        "areaKm2": round(footprint.area / 1e6, 3),
        "bounds": box_record(footprint.bounds),
        "reservoirWaterKm2": round(water.area / 1e6, 3),
        "zones": [{"id": key, "areaKm2": round(shape.area / 1e6, 3),
                   "tileCount": sum(key in labels for _, labels in tiles.values())}
                  for key, shape in zones.items()],
        "anchorChecks": anchors,
    }


def tile_coverage(geometry):
    return [polygon_rings(polygon) for polygon in polygons(normalize(geometry))]
