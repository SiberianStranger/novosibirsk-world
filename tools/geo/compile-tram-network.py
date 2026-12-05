"""Build the tram graph and scheduled circuits from the pinned OSM attic extract."""

import argparse
from collections import defaultdict
from hashlib import sha256
from heapq import heappop, heappush
from itertools import pairwise
from math import atan2, cos, dist, sin
import json
from pathlib import Path

from p2_import import project

ROOT = Path(__file__).resolve().parents[2]
CUTOFF = "2022-01-31T16:59:59Z"
RELATIONS = {
    "2": (9081920, 7514382),
    "8": (1715554, 1715555),
    "10": (9082027, 9082027),
    "11": (9082112, 9082113),
    "14": (9082106, 9082107),
    "15": (1722738, 1722737),
    "18": (1722435, 1722434),
}

# Anchors are dated rail nodes. A terminal may have separate official boarding
# points and a shared turn-around anchor within its mapped loop.
ROUTES = {
    "2": ("Чистая Слобода", "Метро «Площадь Маркса»", [3488499452, 4030289701], [4030289701, 3488499452]),
    "3": ("Молкомбинат", "Метро «Площадь Маркса»", [1400814079, 4030289701], [4030289701, 1400814079]),
    "8": ("Чистая Слобода", "Улица Титова", [3488499452, 1402596108, 4030289701],
          [4030289701, 1402596102, 3488499452]),
    "10": ("Бугринская роща", "Хлебозавод", [1402037655, 566133205], [566133205, 1402037655]),
    "11": ("Золотая Горка", "Сосновый бор", [321570048, 321571352], [321571352, 321570048]),
    "14": ("Площадь Калинина", "Сад Мичуринцев", [321571640, 320717337], [320717337, 321571640]),
    "15": ("Юго-Западный жилмассив", "Бугринская роща", [1406258912, 4030289701, 1402037655],
           [1402037655, 4030289701, 1406258912]),
    "16": ("Метро «Площадь Маркса»", "Юго-Западный жилмассив", [4030289701, 1406258912],
           [1406258912, 4030289701]),
    "18": ("Юго-Западный жилмассив", "Чемской посёлок", [1406258912, 1401341691],
           [1401341691, 1406258912]),
}

# Later edits provide route hints only. These way IDs all exist in the dated
# extract and below are used with their dated node lists and geometry.
ROUTE_HINTS = {
    "3": (
        [126340830, 46331073, 46331075, 46331078, 126405835, 126405832, 126405829, 126405845,
         126482082, 126482079, 126482077, 652926846, 126548344, 307295687],
        [307295682, 307295683, 652926847, 126548336, 126482078, 126482080, 126405844,
         126482084, 126405831, 126405834, 46331077, 127161811],
    ),
    "8": ([126548356, 126592096, 126592086, 126592091],
          [307295685, 127158892, 126592081, 126592095, 126548338, 126548330]),
    "16": ([307295682, 307295683, 363538168, 126548328, 126548337, 126548334, 126548357, 126548331],
           [127158894, 126548355, 126548329, 126548351, 126405827, 363538167, 126548344, 307295687]),
}

EASTERN_COMMON = [
    ("Учительская улица",), ("Улица Олеко Дундича",), ("Библиотека", "Библиотека имени Островского"),
    ("Поликлиника", "Сквер авиаконструктора Антонова"), ("Дом одежды",), ("Гипроуголь",),
    ("Магазин «Детский мир»", "ДК имени Чкалова"), ("Волочаевская улица",),
]
EASTERN_STOPS = {
    "11": [("Улица Седова",), ("Улица Ползунова",), ("Сад Дзержинского",), *EASTERN_COMMON,
           ("Улица Новая Заря",)],
    "14": [("Университет путей сообщения",), ("Горбольница",), ("Универмаг Калининский",),
           ('Стадион «Сибирь»', 'Стадион "Сибирь"'), ("ДК имени Горького", "ДК им. Горького"),
           ("Улица 25 лет Октября",), *EASTERN_COMMON, ("Река Каменка",), ("Техническая улица",),
           ("Кинотеатр «Родина»", "Кинотеатр Родина"), ("Почтовая улица", "Почтовая"),
           ("Гусинобродское шоссе",), ("Автодром", "Карбышева"), ("Улица Толбухина", "ул. Толбухина"),
           ("Волочаевский жилмассив",), ("Куприна",)],
}


def heading(a, b):
    return atan2(b[0] - a[0], b[1] - a[1])


def turn(points, a, b, c):
    angle = heading(points[b], points[c]) - heading(points[a], points[b])
    return abs(atan2(sin(angle), cos(angle)))


def path(graph, points, initial, target, preferred, avoid, departure=None):
    costs = {initial: 0}
    came_from = {}
    todo = [(0, initial)]
    while todo:
        cost, state = heappop(todo)
        prev, current = state
        if cost != costs[state]:
            continue
        if current == target and (departure is None or turn(points, prev, current, departure) < 1.45):
            trail = []
            while state in came_from:
                parent, way = came_from[state]
                trail.append((state[1], way))
                state = parent
            return cost, list(reversed(trail))
        for next_node, way, size in graph[current]:
            if next_node == prev:
                continue
            angle = turn(points, prev, current, next_node)
            if angle > 2.1:
                continue
            nxt = (current, next_node)
            penalty = (1 if way in preferred else 3.75) * (1.8 if way in avoid else 1)
            total = cost + size * penalty + 8 * (1 - cos(angle))
            if total < costs.get(nxt, float("inf")):
                costs[nxt] = total
                came_from[nxt] = (state, way)
                heappush(todo, (total, nxt))
    return None


def traverse(graph, points, incoming, waypoints, preferred, avoid, departure=None):
    nodes, used, cost = [waypoints[0]], [], 0
    previous = incoming
    for i, node in enumerate(waypoints[1:], 2):
        exit_node = departure if i == len(waypoints) else None
        part = path(graph, points, (previous, nodes[-1]), node, preferred, avoid, exit_node)
        if part is None:
            return None
        price, trail = part
        cost += price
        for end, way in trail:
            used.append(way)
            nodes.append(end)
        previous = nodes[-2]
    return cost, nodes, used


def circuit(graph, points, outward, returning, use, back):
    options = []
    incoming = (n for n, edges in graph.items() if any(edge[0] == outward[0] for edge in edges))
    for inbound in incoming:
        a = traverse(graph, points, inbound, outward, use, back - use)
        if a is None:
            continue
        b = traverse(graph, points, a[1][-2], returning, back, use - back, a[1][1])
        if b is None:
            continue
        closing = turn(points, b[1][-2], a[1][0], a[1][1])
        reverse_edges = len(set(pairwise(a[1])) & {(j, i) for i, j in pairwise(b[1])})
        if closing < 1.45:
            options.append((a[0] + b[0] + reverse_edges * 12 + closing * 100, a, b))
    if not options:
        raise ValueError(f"No connected terminal circuit for {outward} / {returning}")
    return min(options)[1:]


def make_stops(nodes, raw_nodes, candidates, a, b):
    stops = [{"id": str(nodes[0]), "label": a, "segment": 0, "evidence": "terminal-anchor"}]
    def key(text):
        return text.replace('Жилмассив ', '').replace('"', '').replace('«', '').replace('»', '').casefold()
    for index, node_id in enumerate(nodes[1:-1], 1):
        if node_id not in candidates:
            continue
        label = raw_nodes[node_id].get("tags", {}).get("name")
        if not label or key(label) in {key(stops[-1]["label"]), key(a), key(b)}:
            continue
        if label == "Автовокзал":
            label = "Мостовая"
        stops.append({"id": str(node_id), "label": label, "segment": index, "evidence": "historical-stop"})
    stops.append({"id": str(nodes[-1]), "label": b, "segment": len(nodes) - 1, "evidence": "terminal-anchor"})
    return stops


def project_stop(coords, point):
    nearest = (float("inf"), 0, 0)
    for i, (a, b) in enumerate(pairwise(coords)):
        dx, dz = b[0] - a[0], b[1] - a[1]
        size_sq = dx * dx + dz * dz
        if not size_sq:
            continue
        fraction = min(1, max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / size_sq))
        closest = (a[0] + fraction * dx, a[1] + fraction * dz)
        nearest = min(nearest, (dist(point, closest), i, fraction))
    return nearest


def eastern_stops(route, nodes, points, historical, platforms):
    coords = [points[n] for n in nodes]
    placements = [historical[0], historical[-1]]
    completed = {}
    available = {stop["label"]: stop for stop in historical[1:-1]}
    for label, *aliases in EASTERN_STOPS[route]:
        matched = {label.casefold(), *(alias.casefold() for alias in aliases)}
        preserved = next((item for name, item in available.items() if name.casefold() in matched), None)
        if preserved:
            completed[label] = preserved
            continue
        near = [(project_stop(coords, stop["position"]), stop) for stop in platforms if stop["name"].casefold() in matched]
        if not near:
            raise ValueError(f"Missing platform candidate for {route} · {label}")
        (distance, segment, fraction), stop = min(near, key=lambda item: item[0])
        tolerance = 42 if route == "14" and label == "Гусинобродское шоссе" else 22
        if distance > tolerance:
            raise ValueError(f"Platform too far from solution for {route} · {label}: {distance:.2f} m")
        completed[label] = {"id": stop["id"], "label": label, "segment": segment, "fraction": round(fraction, 6),
                            "evidence": "geometry-conflict" if distance > 22 else "projected-platform",
                            "offsetM": round(distance, 2)}
    placements.extend(completed.values())
    return sorted(placements, key=lambda i: (i["segment"], i.get("fraction", 0)))


def relation_loop(relation, tracks, terminal):
    ways = [tracks[member["ref"]] for member in relation["members"] if member["type"] == "way"]
    nodes = list(ways[0]["nodes"])
    edges = [ways[0]["id"]] * (len(nodes) - 1)
    for way in ways[1:]:
        part = way["nodes"]
        if part[-1] == nodes[-1]:
            part = part[::-1]
        if part[0] != nodes[-1]:
            raise ValueError(f"Unconnected ring member {way['id']}")
        nodes.extend(part[1:])
        edges.extend([way["id"]] * (len(part) - 1))
    assert nodes[0] == nodes[-1]
    split = nodes.index(terminal)
    return (0, nodes[:split + 1], edges[:split]), (0, nodes[split:], edges[split:])


def compile_network(snapshot, platform_catalog):
    elements = json.loads(snapshot)["elements"]
    assert all(e["timestamp"] <= CUTOFF for e in elements)
    nodes = {e["id"]: e for e in elements if e["type"] == "node"}
    points = {i: project(e["lon"], e["lat"]) for i, e in nodes.items()}
    tracks = {e["id"]: e for e in elements if e["type"] == "way" and e.get("tags", {}).get("railway") == "tram"}
    relations = {e["id"]: e for e in elements if e["type"] == "relation"}
    graph = defaultdict(list)
    for way, item in tracks.items():
        if item["tags"].get("service") in {"yard", "siding", "spur"}:
            continue
        # The operator documents both route 14 directions on this curve. OSM's
        # generic restriction on the combined rail/secondary_link is for cars.
        tags = item["tags"]
        one_way = tags.get("oneway:tram", "no" if way == 406372487 else tags.get("oneway"))
        for n, m in pairwise(item["nodes"]):
            size = dist(points[n], points[m])
            if not size:
                continue
            if one_way != "-1":
                graph[n].append((m, way, size))
            if one_way != "yes":
                graph[m].append((n, way, size))
    candidates = {node for node, raw in nodes.items() if raw.get("tags", {}).get("railway") == "tram_stop"}
    candidates.update(member["ref"] for relation in relations.values() for member in relation["members"]
                      if member["type"] == "node" and "stop" in member["role"])
    platforms = [stop for stop in json.loads(platform_catalog)["stops"] if "tram" in stop["modes"]]

    routes = []
    for route, (a, b, outward, returning) in ROUTES.items():
        source_relations = RELATIONS.get(route, ())
        preferred = [{m["ref"] for m in relations[r]["members"] if m["type"] == "way"}
                     for r in source_relations] if source_relations else [set(), set()]
        for target, hints in zip(preferred, ROUTE_HINTS.get(route, ())):
            target.update(hints)
        patterns = []
        service = relation_loop(relations[9082027], tracks, outward[-1]) if route == "10" else (
            circuit(graph, points, outward, returning, *preferred)
        )
        for direction, (_, ids, used) in enumerate(service):
            start, end = (a, b) if direction == 0 else (b, a)
            stops = make_stops(ids, nodes, candidates, start, end)
            if route in EASTERN_STOPS:
                stops = eastern_stops(route, ids, points, stops, platforms)
            patterns.append({"nodes": ids, "ways": used, "stops": stops})
        routes.append({"id": route, "bank": "right" if route in ("11", "14") else "left",
                       "relationIds": source_relations, "patterns": patterns})
    used_nodes = sorted({n for w in tracks.values() for n in w["nodes"]})
    return {
        "date": CUTOFF,
        "sourceSha256": sha256(snapshot).hexdigest(),
        "platformCatalogSha256": sha256(platform_catalog).hexdigest(),
        "nodes": {n: points[n] for n in used_nodes},
        "ways": [{"id": i, "version": w["version"], "nodes": w["nodes"],
                  "service": w["tags"].get("service"), "bridge": w["tags"].get("bridge"),
                  "layer": w["tags"].get("layer"), "oneway": w["tags"].get("oneway")}
                 for i, w in tracks.items()],
        "routes": routes,
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("snapshot", type=Path)
    args.add_argument("--output", type=Path, default=ROOT / "data/catalogs/tram-network-2022-01-31.json")
    opts = args.parse_args()
    platforms = ROOT / "apps/web/public/world/transit/network.json"
    catalog = compile_network(opts.snapshot.read_bytes(), platforms.read_bytes())
    for route in catalog["routes"]:
        print(route["id"], [(len(p["nodes"]), len(p["stops"])) for p in route["patterns"]])
    opts.output.write_text(json.dumps(catalog, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
