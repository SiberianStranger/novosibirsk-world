"""Build game transit networks from a local 2GIS inventory or a pinned OSM database."""

import argparse
from collections import Counter, defaultdict
from contextlib import closing
import json
from math import dist, hypot
from pathlib import Path
import sqlite3

ORIGIN = {"easting": 622720, "northing": 6099712}
ROAD_MODES = {"bus", "minibus", "trolleybus"}
SURFACE_MODES = ROAD_MODES | {"tram"}
OSM_TYPES = {"n": "node", "w": "way", "r": "relation"}


def osm_id(kind, identifier):
    return f"{OSM_TYPES[kind]}/{identifier}"


def positions(conn, relation=None):
    where = "" if relation is None else (
        " JOIN member AS m ON m.type='w' AND m.ref=wn.way_id WHERE m.relation_id=?")
    args = () if relation is None else (relation,)
    query = ("SELECT DISTINCT wn.way_id, wn.ordinal, wn.node_id, n.easting_cm, n.northing_cm "
             "FROM way_node AS wn JOIN node n ON wn.node_id=n.id" + where +
             " ORDER BY wn.way_id, wn.ordinal")
    ways = defaultdict(list)
    for way, _, node, east, north in conn.execute(query, args):
        ways[way].append((node, point(east, north)))
    return ways


def point(east, north):
    return (round(east / 100 - ORIGIN["easting"], 2), round(ORIGIN["northing"] - north / 100, 2))


def platform_point(vertices):
    edges = [(left, right, dist(left, right)) for left, right in zip(vertices, vertices[1:])]
    half = sum(length for _, _, length in edges) / 2
    for left, right, length in edges:
        if length and half <= length:
            fraction = half / length
            return tuple(round(a + fraction * (b - a), 2) for a, b in zip(left, right))
        half -= length
    return vertices[0]


def stop_category(tags):
    if tags.get("public_transport") in {"stop_position", "platform"}:
        return tags["public_transport"]
    if tags.get("highway") in {"bus_stop", "platform"}:
        return "platform"
    if tags.get("railway") in {"platform", "tram_stop", "station", "halt", "stop", "subway_entrance"}:
        return tags["railway"]
    if tags.get("amenity") in {"bus_station", "ferry_terminal"}:
        return tags["amenity"]
    return None


def add_stop(stops, member, mode=None, point_role=None):
    kind, identifier, tags, position = member
    if position is None:
        return None
    key = osm_id(kind, identifier)
    if key not in stops:
        modes = {tag for tag in ("bus", "trolleybus", "tram", "train", "subway", "ferry")
                 if tags.get(tag) == "yes"}
        if tags.get("highway") == "bus_stop":
            modes.add("bus")
        if tags.get("railway") == "tram_stop":
            modes.add("tram")
        stops[key] = {
            "id": key, "name": tags.get("name", tags.get("name:ru", "")), "position": position,
            "kind": stop_category(tags) or point_role, "modes": modes,
            "shelter": {"yes": True, "no": False}.get(tags.get("shelter")),
        }
    if mode:
        stops[key]["modes"].add(mode)
    return key


def route_ways(members, ways, mode):
    runs = []
    active = []
    for kind, identifier, role, tags, _ in members:
        if kind != "w" or role not in {"", "forward", "backward"}:
            continue
        vertices = ways.get(identifier)
        if not vertices or len(vertices) < 2:
            if active:
                runs.append(active)
                active = []
            continue
        if mode in ROAD_MODES and "highway" not in tags:
            continue
        oneway = tags.get(f"oneway:{mode}", tags.get("oneway:psv", tags.get("oneway")))
        variants = []
        if role != "backward" and oneway != "-1":
            variants.append(vertices)
        if role != "forward" and oneway not in {"yes", "1", "true"}:
            if tags.get("junction") != "roundabout" or oneway == "no":
                variants.append(vertices[::-1])
        if not variants:
            continue
        next_paths = []
        for variant in variants:
            joined = next((path for path in active if path[-1][0] == variant[0][0]), None)
            if joined:
                next_paths.append(joined + variant[1:])
        if not next_paths:
            if active:
                runs.append(active)
            next_paths = variants
        active = next_paths
    if active:
        runs.append(active)
    return runs


def visits_for(members, stops, mode):
    visits = []
    pending = None
    for kind, identifier, role, tags, position in members:
        if role in {"stop", "stop_entry_only", "stop_exit_only"}:
            if pending:
                visits.append(pending)
            stop_id = add_stop(stops, (kind, identifier, tags, position), mode, "stop_position")
            pending = (stop_id, position) if stop_id else None
        if role in {"platform", "platform_entry_only", "platform_exit_only"}:
            stop_id = add_stop(stops, (kind, identifier, tags, position), mode, "platform")
            if not stop_id:
                continue
            if pending and dist(pending[1], position) <= 60:
                visits.append((stop_id, pending[1]))
                pending = None
            else:
                if pending:
                    visits.append(pending)
                    pending = None
                visits.append((stop_id, position))
    if pending:
        visits.append(pending)
    return visits


def measure(path):
    offset = 0
    for left, right in zip(path, path[1:]):
        length = dist(left, right)
        if length:
            yield offset, left, right, length
            offset += length


def project(position, segments, minimum):
    best = None
    for offset, left, right, length in segments:
        if offset + length < minimum:
            continue
        dx, dz = right[0] - left[0], right[1] - left[1]
        t = ((position[0] - left[0]) * dx + (position[1] - left[1]) * dz) / (length * length)
        t = min(1, max(0, t, (minimum - offset) / length))
        candidate = (left[0] + dx * t, left[1] + dz * t)
        error = hypot(position[0] - candidate[0], position[1] - candidate[1])
        if best is None or error < best[0]:
            best = (error, offset + length * t, candidate)
    return best if best and best[0] <= 40 else None


def route_candidate(path, visits):
    segments = list(measure(path))
    best = []
    current = []
    for stop, position in visits:
        previous = current[-1][1] + 1 if current else 0
        result = project(position, segments, previous)
        if result is None:
            if len(current) > len(best):
                best = current
            current = []
            result = project(position, segments, 0)
        if result:
            _, chainage, projected = result
            current.append((stop, chainage, tuple(round(p, 2) for p in projected)))
    if len(current) > len(best):
        best = current
    if len(best) < 2:
        return []
    start, end = best[0][1], best[-1][1]
    trimmed = [best[0][2]]
    trimmed.extend(right for offset, _, right, length in segments if start < offset + length < end)
    trimmed.append(best[-1][2])
    return best, trimmed


def from_osm(db):
    stops = {}
    routes = []
    rejected = []
    with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
        source = [{"file": name, "sha256": digest, "replicationTimestamp": timestamp}
                  for name, digest, timestamp in conn.execute("SELECT * FROM source ORDER BY filename")]
        objects = conn.execute("""
            SELECT o.type, o.id, o.tags, n.easting_cm, n.northing_cm
            FROM object o LEFT JOIN node n ON (o.type='n' AND n.id=o.id)
            WHERE o.type='n' OR (o.type='w' AND (
                json_extract(o.tags,'$.public_transport') = 'platform'
                OR json_extract(o.tags,'$.railway') = 'platform'
                OR json_extract(o.tags,'$.highway') IN ('bus_stop', 'platform')))
            ORDER BY o.type, o.id
        """)
        for kind, identifier, encoded, east, north in objects:
            tags = json.loads(encoded)
            if not stop_category(tags):
                continue
            if kind == "n":
                position = point(east, north)
            else:
                vertices = conn.execute("""
                    SELECT n.easting_cm,n.northing_cm FROM way_node w JOIN node n ON n.id=w.node_id
                    WHERE w.way_id=? ORDER BY w.ordinal
                """, (identifier,))
                geometry = [point(a, b) for a, b in vertices]
                position = platform_point(geometry) if geometry else None
            add_stop(stops, (kind, identifier, tags, position))
        relations = conn.execute("""
            SELECT id, version, tags FROM object WHERE type='r' AND json_extract(tags,'$.type')='route'
            ORDER BY id
        """).fetchall()
        for identifier, version, encoded in relations:
            tags = json.loads(encoded)
            mode = tags.get("route")
            if mode not in SURFACE_MODES:
                continue
            ways = positions(conn, identifier)
            members = []
            for kind, ref, role, encoded, east, north in conn.execute("""
                SELECT m.type,m.ref,m.role,o.tags,n.easting_cm,n.northing_cm
                FROM member m
                LEFT JOIN object o ON o.type=m.type AND o.id=m.ref
                LEFT JOIN node n ON m.type='n' AND n.id=m.ref AND o.id IS NOT NULL
                WHERE m.relation_id=? ORDER BY m.ordinal
            """, (identifier,)):
                member_tags = json.loads(encoded) if encoded else {}
                geometry = ways.get(ref)
                position = point(east, north) if east is not None else None
                if kind == "w" and geometry and role.startswith("platform"):
                    position = platform_point([vertex for _, vertex in geometry])
                members.append((kind, ref, role, member_tags, position))
            visits = visits_for(members, stops, mode)
            runs = route_ways(members, ways, mode)
            candidates = [route_candidate([p for _, p in path], visits) for run in runs for path in run]
            best = max((candidate for candidate in candidates if candidate),
                       key=lambda record: len(record[0]), default=None)
            route_id = osm_id("r", identifier)
            if best is None:
                rejected.append({"id": route_id, "mode": mode, "ref": tags.get("ref"), "mappedVisits": len(visits)})
                continue
            served, path = best
            original_visits = sum(role.startswith(("stop", "platform")) for _, _, role, _, _ in members)
            routes.append({
                "id": route_id, "mode": mode, "ref": tags.get("ref", ""), "from": tags.get("from", ""),
                "to": tags.get("to", ""), "stopIds": [stop for stop, _, _ in served],
                "roadStopPositions": [position for _, _, position in served], "path": path,
                "availability": "modelled", "partial": len(served) < len(visits) or len(runs) != 1,
                "provenance": {"id": route_id, "version": version, "mappedVisits": len(visits),
                               "roleMembers": original_visits},
            })
    for stop in stops.values():
        stop["modes"] = sorted(stop["modes"])
    return {"schemaVersion": 1, "crs": "EPSG:32644", "origin": ORIGIN,
            "sources": [{"name": "OpenStreetMap contributors", "license": "ODbL-1.0",
                         "copyright": "https://www.openstreetmap.org/copyright", "extracts": source}],
            "stops": list(stops.values()), "routes": routes,
            "audit": {"rejected": rejected, "inputVariants": len(routes) + len(rejected),
                      "routesByMode": dict(Counter(route["mode"] for route in routes)),
                      "partialByMode": dict(Counter(route["mode"] for route in routes if route["partial"]))}}


def from_dgdat(path):
    inventory = json.loads(path.read_bytes())
    stops = {stop["id"]: {k: stop[k] for k in ("id", "name", "kind", "position")}
             for stop in inventory["stops"]}
    for stop in stops.values():
        stop["id"] = f"2gis-stop/{stop['id']}"
        stop["modes"] = set()
        stop["shelter"] = None
    routes = []
    rejected = []
    for route in inventory["routes"]:
        mode = {"shuttle_bus": "minibus"}.get(route["mode"], route["mode"])
        for trip in route["trips"]:
            visits = trip["stops"]
            names = [stops[visit["stopId"]]["name"] for visit in visits]
            for visit in visits:
                stops[visit["stopId"]]["modes"].add(mode)
            if mode not in SURFACE_MODES:
                continue
            identifier = f"2gis-trip/{trip['id']}"
            if len(visits) < 2 or any(not visit.get("pathToNext") for visit in visits[:-1]):
                rejected.append({"id": identifier, "mode": mode, "ref": route["ref"], "mappedVisits": len(visits)})
                continue
            positions = [stops[visit["stopId"]]["position"] for visit in visits]
            geometry = [positions[0]]
            for visit in visits[:-1]:
                geometry.extend(visit["pathToNext"][1:])
            routes.append({
                "id": identifier, "mode": mode, "ref": route["ref"], "from": names[0], "to": names[-1],
                "stopIds": [stops[visit["stopId"]]["id"] for visit in visits],
                "roadStopPositions": positions, "path": geometry,
                "availability": "modelled", "partial": False,
                "provenance": {"routeId": route["id"], "tripId": trip["id"]},
            })
    for stop in stops.values():
        stop["modes"] = sorted(stop["modes"])
    return {"schemaVersion": 1, "crs": "EPSG:32644", "origin": ORIGIN,
            "sources": [{"name": "2GIS offline desktop data", **inventory["source"]}],
            "stops": list(stops.values()), "routes": routes,
            "audit": {"rejected": rejected, "inputVariants": len(routes) + len(rejected),
                      "routesByMode": dict(Counter(route["mode"] for route in routes))}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--osm-db", type=Path)
    source.add_argument("--dgdat-inventory", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    data = from_osm(args.osm_db) if args.osm_db else from_dgdat(args.dgdat_inventory)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({"stops": len(data["stops"]), "routes": len(data["routes"]),
                      "rejected": len(data["audit"]["rejected"]), **data["audit"]["routesByMode"]}))


if __name__ == "__main__":
    main()
