"""Reconstruct municipal bus 34 from its official stop order and directed OSM roads."""

import argparse
from collections import defaultdict
from dataclasses import dataclass
import heapq
import importlib
import json
from math import dist
from pathlib import Path
import sqlite3

transit = importlib.import_module("build-transit-network")
REGISTER = "https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf#page=14"
ORDERS = {
    "outbound": [570742326, 1356954161, 611611874, 1183456983, 611611888, 696370863, 1279062900,
                 4362926795, 696370843, 1133685140, 1133685143, 611611995, 802035308, 611612112,
                 802035295, 675639051, 802035293, 802035329, 660745862, 660745860, 3260414250,
                 3270535982, 802035348, 802035288, 802035299, 802035333, 802035366, 802035354,
                 914677717, 3254139335, 14085877178, 1264765789, 914732474, 1756188475, 914677722],
    "inbound": [914677722, 1756188475, 914732474, 1264725710, 14085877177, 3254139330,
                914732471, 802035310, 802035319, 802035311, 802035321, 802035317, 802035314,
                3260414249, 660745859, 660745863, 802035297, 802035365, 600293568, 802035367,
                802035330, 802035371, 611611975, 696370852, 696370854, 696370842, 696370870,
                611611887, 696370812, 611611952, 696370860, 611611861, 1349034641, 1701205241],
}
ROADS = ("гарина", "ленина", "челюскинцев", "нарымская", "дуси ковальчук", "калинина",
         "богдана хмельницкого", "объединения", "курчатова", "рассветная", "краузе",
         "гребенщикова", "тюленина", "мясниковой", "лунинцев", "трубникова")
DRIVABLE = {"primary", "secondary", "tertiary", "unclassified", "residential", "service",
            "primary_link", "secondary_link", "tertiary_link", "trunk", "trunk_link"}
PLATFORM_WAYS = {("outbound", 696370843): 451505925}
OUTBOUND_UNMAPPED_BOARDING = ["node/1756188475"]
TYULENINA = 914677722


@dataclass(frozen=True)
class Edge:
    start: int
    finish: int
    way: int
    length: float
    penalty: float
    name: str


@dataclass(frozen=True)
class StopSnap:
    edge: Edge
    position: tuple[float, float]
    fraction: float
    cost: float


def road_graph(conn, bounds=(62050000, 62700000, 609870000, 611030000), roads=ROADS):
    points = {}
    exits = defaultdict(list)
    entries = defaultdict(list)
    rows = conn.execute("""
        SELECT o.id,o.tags FROM object o WHERE o.type='w'
          AND json_type(o.tags,'$.highway')='text' AND EXISTS (
            SELECT 1 FROM way_node w JOIN node n ON w.node_id=n.id
            WHERE w.way_id=o.id AND n.easting_cm BETWEEN ? AND ?
              AND n.northing_cm BETWEEN ? AND ?)
        ORDER BY o.id
    """, bounds)
    for identifier, encoded in rows:
        tags = json.loads(encoded)
        highway = tags.get("highway")
        access = tags.get("bus", tags.get("psv", tags.get("motor_vehicle", tags.get("access"))))
        if highway not in DRIVABLE or access in {"no", "private"}:
            continue
        name = tags.get("name", "")
        named_route = any(road in name.casefold() for road in roads)
        penalty = 1 if named_route else 3 if highway.endswith("_link") else 12 if highway == "service" else 7
        oneway = tags.get("oneway:bus", tags.get("oneway:psv", tags.get("oneway")))
        if oneway is None and tags.get("junction") in {"roundabout", "circular"}:
            oneway = "yes"
        vertices = conn.execute("""
            SELECT n.id,n.easting_cm,n.northing_cm FROM way_node w JOIN node n ON n.id=w.node_id
            WHERE w.way_id=? ORDER BY w.ordinal
        """, (identifier,)).fetchall()
        for node, east, north in vertices:
            points[node] = transit.point(east, north)
        for left, right in zip(vertices, vertices[1:]):
            a, b = left[0], right[0]
            distance = dist(points[a], points[b])
            if distance < 0.03:
                continue
            for start, finish in ((a, b), (b, a)):
                if (start == a and oneway == "-1" or start == b and oneway in {"yes", "true", "1"}):
                    continue
                edge = Edge(start, finish, identifier, distance, penalty, name)
                exits[start].append(edge)
                entries[finish].append(edge)
    restrictions = defaultdict(lambda: {"only": set(), "no": set()})
    for identifier, encoded in conn.execute("""
        SELECT id,tags FROM object WHERE type='r' AND json_extract(tags,'$.type')='restriction'
    """):
        tags = json.loads(encoded)
        if set(tags.get("except", "").split(";")) & {"bus", "psv"}:
            continue
        restriction = tags.get("restriction:bus", tags.get("restriction:psv", tags.get("restriction", "")))
        members = {role: (kind, ref) for kind, ref, role in conn.execute(
            "SELECT type,ref,role FROM member WHERE relation_id=? ORDER BY ordinal", (identifier,))}
        if {"from", "via", "to"} <= members.keys() and members["via"][0] == "n":
            family = "only" if restriction.startswith("only_") else "no"
            restrictions[members["from"][1], members["via"][1]][family].add(members["to"][1])
    return points, exits, entries, restrictions


def permitted(previous, next_edge, restrictions):
    if previous.start == next_edge.finish:
        return False
    rule = restrictions.get((previous.way, previous.finish))
    return not rule or (next_edge.way not in rule["no"] and (not rule["only"] or next_edge.way in rule["only"]))


def snaps(position, graph, way=None, right_side_only=False):
    points, exits, _, _ = graph
    options = []
    for start, edges in exits.items():
        a = points[start]
        if dist(a, position) > 180:
            continue
        for edge in edges:
            if way is not None and edge.way != way:
                continue
            if right_side_only and "тюленина" not in edge.name.casefold():
                continue
            b = points[edge.finish]
            dx, dz = b[0] - a[0], b[1] - a[1]
            sx, sz = position[0] - a[0], position[1] - a[1]
            fraction = min(1, max(0, (sx * dx + sz * dz) / edge.length ** 2))
            p = (a[0] + fraction * dx, a[1] + fraction * dz)
            gap = dist(position, p)
            if gap > 65:
                continue
            # East/south axes: positive cross product is on the right.
            side = (dx * sz - dz * sx) / edge.length
            if right_side_only and side < 0:
                continue
            wrong_side = 45 if side < -2 else 0
            name_cost = 0 if edge.penalty == 1 else min(edge.penalty * 4, 24)
            options.append(StopSnap(edge, tuple(round(v, 2) for v in p), fraction,
                                    gap * 3 + wrong_side + name_cost))
    return sorted(options, key=lambda stop: stop.cost)[:6]


def connections(start, finishes, graph):
    _, exits, _, restrictions = graph
    initial = start.edge
    targets = defaultdict(list)
    results = {}
    for index, stop in enumerate(finishes):
        targets[stop.edge.start].append((index, stop))
        if initial == stop.edge and start.fraction < stop.fraction:
            length = stop.fraction - start.fraction
            results[index] = (length * initial.length * initial.penalty, [initial])
    initial_cost = initial.length * (1 - start.fraction) * initial.penalty
    heap = [(initial_cost, 0, initial)]
    costs = {initial: initial_cost}
    parents = {initial: None}
    serial = 0
    ceiling = min(25000, max(1500, 15 * max(dist(start.position, stop.position) for stop in finishes)))
    while heap:
        cost, _, previous = heapq.heappop(heap)
        if cost > ceiling or (len(results) == len(finishes) and cost > max(value[0] for value in results.values())):
            break
        if cost != costs[previous]:
            continue
        for index, stop in targets[previous.finish]:
            if not permitted(previous, stop.edge, restrictions):
                continue
            total = cost + stop.edge.length * stop.fraction * stop.edge.penalty
            if index in results and results[index][0] <= total:
                continue
            path = [stop.edge]
            leg = previous
            while leg is not None:
                path.append(leg)
                leg = parents[leg]
            results[index] = total, path[::-1]
        for next_edge in exits[previous.finish]:
            if not permitted(previous, next_edge, restrictions):
                continue
            total = cost + next_edge.length * next_edge.penalty
            if total < costs.get(next_edge, ceiling):
                costs[next_edge] = total
                parents[next_edge] = previous
                serial += 1
                heapq.heappush(heap, (total, serial, next_edge))
    return results


def build_route(direction, order, stops, graph, *, platform_ways=PLATFORM_WAYS,
                right_side=(TYULENINA, 914732474), ref="34"):
    order = [f"node/{node}" if isinstance(node, int) else node for node in order]
    options = [snaps(stops[key]["position"], graph, platform_ways.get((direction, int(key.split("/")[-1]))),
                     right_side_only=int(key.split("/")[-1]) in right_side and
                     (int(key.split("/")[-1]) == TYULENINA or direction == "outbound"))
               for key in order]
    if any(not row for row in options):
        raise ValueError(f"No road stop candidates for {direction}")
    scores = {i: snap.cost for i, snap in enumerate(options[0])}
    traces = []
    for previous, current in zip(options, options[1:]):
        next_scores, traces_here = {}, {}
        for prior, score in scores.items():
            for index, (weight, edges) in connections(previous[prior], current, graph).items():
                total = score + weight + current[index].cost
                if total < next_scores.get(index, float("inf")):
                    next_scores[index] = total
                    traces_here[index] = (prior, edges)
        if not next_scores:
            raise ValueError(f"Disconnected route {ref} at {direction} stop {len(traces) + 2}")
        scores = next_scores
        traces.append(traces_here)
    index = min(scores, key=scores.get)
    chosen = [options[-1][index]]
    legs = []
    for i, trace in reversed(list(enumerate(traces))):
        index, leg = trace[index]
        legs.append(leg)
        chosen.append(options[i][index])
    chosen.reverse()
    legs.reverse()
    path = [chosen[0].position]
    leg_records = []
    points, _, _, _ = graph
    for leg, stop in zip(legs, chosen[1:]):
        geometry = [points[edge.finish] for edge in leg[:-1]] + [stop.position]
        length = sum(dist(left, right) for left, right in zip([path[-1]] + geometry, geometry))
        leg_records.append({"ways": list(dict.fromkeys(f"way/{edge.way}" for edge in leg)),
                            "streetNames": list(dict.fromkeys(edge.name for edge in leg if edge.name)),
                            "lengthM": round(length, 2), "lastPathIndex": len(path) + len(geometry) - 1})
        path.extend(geometry)
    keys = order
    return {
        "id": f"nsk-registry/54AV{ref.upper()}-0116/{direction}", "mode": "bus", "ref": ref,
        "from": stops[keys[0]]["name"], "to": stops[keys[-1]]["name"],
        "partial": False, "availability": "modelled",
        "stopIds": keys, "roadStopPositions": [stop.position for stop in chosen], "path": path,
        "provenance": {"registry": REGISTER, "registryId": "54АВ34/0116",
                       "geometry": "Directed public OpenStreetMap reconstruction", "legs": leg_records,
                       "unmappedBoardingStopIds": OUTBOUND_UNMAPPED_BOARDING if direction == "outbound" else []},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--osm-db", required=True, type=Path)
    parser.add_argument("--network", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    network = json.loads(args.network.read_bytes())
    stops = {row["id"]: row for row in network["stops"]}
    # The outward OSM platform has no name. Use its registered stop name.
    if not stops["node/1264765789"]["name"]:
        stops["node/1264765789"]["name"] = "Гребенщикова"
    with sqlite3.connect(args.osm_db.resolve().as_uri() + "?mode=ro", uri=True) as conn:
        graph = road_graph(conn)
        routes = [build_route(direction, order, stops, graph) for direction, order in ORDERS.items()]
    network["routes"] = [row for row in network["routes"] if not row["id"].startswith("nsk-registry/54AV34-0116/")] + routes
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(network, ensure_ascii=False, separators=(",", ":")) + "\n",
                           encoding="utf-8", newline="\n")
    for route in routes:
        print(route["id"], len(route["stopIds"]), round(sum(row["lengthM"] for row in route["provenance"]["legs"])))


if __name__ == "__main__":
    main()
