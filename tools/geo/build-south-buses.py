"""Build the eight pre-February 2022 southern bus directions from mapped street evidence."""

import argparse
import importlib
import json
from math import dist
from pathlib import Path
import sqlite3

from rasterio.warp import transform

transit = importlib.import_module("build-transit-network")
registry = importlib.import_module("build-north-bus")
CROSSTOWN_ORDER = {
    "outbound": ["south-2022/node/995127855", 582920646, 582920641, 582920673, 582920659, 582920697,
                 5396294966, 4282113697, 582920619, 582920610, 582920612,
                 813907877, 813907867, 813907859, 814761603, 3106317045],
    "inbound": [616951615, 813907910, 814761604, 814761605, 813907877, 582920611, 582920609,
                582920622, 4282196389, 4851124429, 582920711, 582920666, 582920669, 582920678,
                582920644, 582987704, "south-2022/node/654179831"],
}
CROSSTOWN_STREETS = ("жемчужная", "морской", "лаврентьева", "николаева", "инженерная", "кутателадзе",
                     "строителей", "российская", "демакова", "арбузова", "иванова", "тимакова",
                     "зелёная горка", "зеленая горка", "экваторная")
HISTORICAL = {
    "8": (1694925, 1694926),
    "52": (1695111, 1695112),
}
INBOUND_MORSKOY = "south-2022/node/582920641"
INBOUND_MORSKOY_MAPPED = "south-2022/node/582920678"
RECHNOY_ROAD_POSITION = "south-2022/node/1382891878"


def load_archive(path):
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.get("remark"):
        raise RuntimeError(raw["remark"])
    objects = {(row["type"], row["id"]): row for row in raw["elements"]}
    nodes = [row for row in raw["elements"] if row["type"] == "node"]
    east, north = transform("EPSG:4326", "EPSG:32644",
                            [n["lon"] for n in nodes], [n["lat"] for n in nodes])
    points = {n["id"]: (round(x - 622720, 2), round(6099712 - y, 2))
              for n, x, y in zip(nodes, east, north)}
    ways = {identifier: [(n, points[n]) for n in row["nodes"]]
            for (kind, identifier), row in objects.items() if kind == "way"}
    return objects, points, ways


def archive_route(identifier, archive, stops):
    objects, points, ways = archive
    rows = objects["relation", identifier]["members"]
    members = [(row["type"][0], row["ref"], row["role"], objects[row["type"], row["ref"]].get("tags", {}),
                points.get(row["ref"])) for row in rows]
    runs = transit.route_ways(members, ways, "bus")
    if len(runs) != 1 or len(runs[0]) != 1:
        raise ValueError(f"Historic relation {identifier} is not a continuous directed way chain")
    local = {}
    for key, position in transit.visits_for(members, local, "bus"):
        stop = local[key]
        if not stop["name"]:
            continue
        # Time-specific platforms get separate IDs because the general atlas holds modern positions.
        output_key = "south-2022/" + key
        stops[output_key] = {**stop, "modes": ["bus"], "id": output_key}
        yield output_key, position


def archive_geometry(identifier, archive):
    objects, _, ways = archive
    rows = objects["relation", identifier]["members"]
    members = [(row["type"][0], row["ref"], row["role"],
                objects[row["type"], row["ref"]].get("tags", {}), None) for row in rows]
    return [position for _, position in transit.route_ways(members, ways, "bus")[0][0]]


def splice(prefix, suffix, prefix_window, suffix_window):
    # Geometry is matched at a shared mapped vertex and flowing heading.
    choices = []
    for i in prefix_window:
        if i == 0:
            continue
        for j in suffix_window:
            if j + 1 == len(suffix) or dist(prefix[i], suffix[j]) > .11:
                continue
            a, b, c, d = prefix[i - 1], prefix[i], suffix[j], suffix[j + 1]
            dot = (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])
            if dot <= -.2 * dist(a, b) * dist(c, d):
                continue
            choices.append((dist(prefix[i], suffix[j]), i, j))
    if not choices:
        raise ValueError("No common directed vertex at bus route splice")
    _, i, j = min(choices, key=lambda item: (round(item[0], 1), -item[1]))
    return [*prefix[:i + 1], *suffix[j + 1:]]


def ordered_visits(geometry, accepted):
    segments = list(transit.measure(geometry))
    output = []
    lower = 0
    for key, p in accepted:
        result = transit.project(p, segments, lower)
        if result is None or result[0] > 16:
            continue
        _, offset, point = result
        if output and offset - lower < 11:
            continue
        output.append((key, tuple(round(value, 2) for value in point), offset))
        lower = offset
    if len(output) < 3:
        raise ValueError("A southern route must link at least three platforms")
    return output


def trim(geometry, visits):
    start, end = visits[0][2], visits[-1][2]
    return [visits[0][1], *(right for at, _, right, size in transit.measure(geometry)
                           if start + .04 < at + size < end - .04), visits[-1][1]]


def make_route(ref, direction, geometry, candidates, stops, sources):
    visits = ordered_visits(geometry, candidates)
    endpoint_ids = [candidates[0][0], candidates[-1][0]]
    if [visits[0][0], visits[-1][0]] != endpoint_ids:
        raise ValueError(f"Lost a route terminal for {ref} {direction}: {endpoint_ids} vs {[visits[0][0], visits[-1][0]]}")
    return {
        "id": f"nsk-registry/54AV{ref.upper()}-0116/{direction}", "mode": "bus", "ref": ref,
        "from": stops[visits[0][0]]["name"], "to": stops[visits[-1][0]]["name"],
        "partial": False, "path": trim(geometry, visits), "stopIds": [key for key, _, _ in visits],
        "roadStopPositions": [point for _, point, _ in visits], "provenance": {"sources": sources},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--osm-db", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--base", type=Path, default=Path("apps/web/public/world/transit/network.json"))
    parser.add_argument("--output", type=Path, default=Path("packages/simulation/south-bus-network.json"))
    args = parser.parse_args()
    base = json.loads(args.base.read_text(encoding="utf-8"))
    archive = load_archive(args.archive)
    stops = {row["id"]: row for row in base["stops"]}
    routes = {int(row["id"].split("/")[-1]): row for row in base["routes"] if row["id"].startswith("relation/")}
    old_paths = {identifier: archive_geometry(identifier, archive) for pair in HISTORICAL.values() for identifier in pair}
    old_visits = {identifier: list(archive_route(identifier, archive, stops)) for identifier in old_paths}
    result = []
    for index, direction in enumerate(("outbound", "inbound")):
        eight = HISTORICAL["8"][index]
        rec = routes[eight]
        city = [tuple(v) for v in rec["path"]]
        city_stops = list(zip(rec["stopIds"], rec["roadStopPositions"]))
        short = old_paths[eight]
        history_stops = old_visits[eight]
        if index:
            boarding = old_paths[1695112]
            short = splice(boarding, short, range(1, 13), range(0, 20))
        if index == 0:
            geometry = splice(city, short, range(65, 210), range(0, 85))
            visits = [*city_stops[:7], *history_stops[1:]]
        else:
            geometry = splice(short, city, range(len(short) - 95, len(short)), range(len(city) - 205, len(city) - 55))
            river = next(i for i, (key, _) in enumerate(city_stops) if key == "node/1382891879")
            # The relation reuses the outbound side at Morskoy. The dated
            # route 52 platform lies on the inbound curb of the same road.
            inbound = [(INBOUND_MORSKOY, stops[INBOUND_MORSKOY]["position"]) if key == INBOUND_MORSKOY_MAPPED else (key, point)
                       for key, point in history_stops[:-1] if key != RECHNOY_ROAD_POSITION]
            visits = [*inbound, *city_stops[river:]]
        route_eight = make_route("8", direction, geometry, visits, stops,
                                 [f"OSM 2022-01-31 relation/{eight}", "Municipal report 2021-01-12", "Mapped central extension from published city transit"])
        if index:
            route_eight["provenance"]["platformSubstitutions"] = [{"mapped": INBOUND_MORSKOY_MAPPED, "served": INBOUND_MORSKOY,
                "evidence": "OSM 2022-01-31 relation/1695112 platform on the inbound curb"}]
            rechnoy_platform = next(key for key in route_eight["stopIds"] if key.endswith("node/1382891879"))
            route_eight["provenance"]["pairedRoadStops"] = [{"road": RECHNOY_ROAD_POSITION, "platform": rechnoy_platform,
                "evidence": "OSM 2022-01-31 relation/1694926 stop_exit_only and platform_exit_only"}]
        result.append(route_eight)
        rec = routes[(13751842, 13751855)[index]]
        district = [tuple(v) for v in rec["path"]]
        district_stops = list(zip(rec["stopIds"], rec["roadStopPositions"]))
        if index == 0:
            geometry = splice(district, short, range(len(district) - 45, len(district)), range(len(short) - 60, len(short)))
            visits = [*district_stops, history_stops[-1]]
        else:
            geometry = splice(short, district, range(1, 55), range(0, 50))
            visits = [history_stops[0], *district_stops]
        result.append(make_route("38", direction, geometry, visits, stops,
                                 ["Municipal corridor 2021-07-15", f"OSM relation/{rec['id'].split('/')[-1]}", f"Historic terminal relation/{eight}"]))
        fifty_two = HISTORICAL["52"][index]
        result.append(make_route("52", direction, old_paths[fifty_two], old_visits[fifty_two], stops,
                                 [f"OSM 2022-01-31 relation/{fifty_two}", "Municipal notice 2021-06-28"]))
    with sqlite3.connect(args.osm_db.resolve().as_uri() + "?mode=ro", uri=True) as conn:
        graph = registry.road_graph(conn, (63320000, 63670000, 607700000, 608580000), CROSSTOWN_STREETS)
        for direction, order in CROSSTOWN_ORDER.items():
            route = registry.build_route(direction, order, stops, graph, platform_ways={}, right_side=(), ref="52к")
            if direction == "outbound":
                geometry = splice(old_paths[1695112], route["path"], range(3, 45), range(0, 45))
                candidates = list(zip(route["stopIds"], route["roadStopPositions"]))
                candidates[0] = old_visits[1695112][0]
                restored = make_route("52к", direction, geometry, candidates, stops, [])
                route.update({key: restored[key] for key in ("path", "roadStopPositions", "stopIds")})
            else:
                # The registry board is on the north curb of the mapped turning bay.
                berth = (11720.27, 15256.65)
                route["path"].insert(0, berth)
                route["roadStopPositions"][0] = berth
            route["provenance"].update(registry="https://nskgortrans.ru/post/667", registryId="54АВ52к/0116",
                sources=["2021-08-11 connector order", "Municipal register table 37 stop order", "OSM directed regional road network"])
            result.append(route)
    used = set(key for route in result for key in route["stopIds"])
    output = {**{key: base[key] for key in ("schemaVersion", "crs", "origin")},
              "routes": result, "stops": [value for key, value in stops.items() if key in used]}
    args.output.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    for route in result:
        print(route["id"], round(sum(dist(a, b) for a, b in zip(route["path"], route["path"][1:]))), len(route["stopIds"]))


if __name__ == "__main__":
    main()
