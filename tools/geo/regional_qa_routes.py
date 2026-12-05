"""Derive repeatable regional streaming routes from the open OSM export (ODbL 1.0)."""
import argparse
from collections import defaultdict
import gzip
import heapq
import json
import math
from pathlib import Path


def road_routes(graph, start, restrictions):
    """Shortest directed paths from a mapped node."""
    initial = (start, "")
    dist = {initial: 0}
    closest = {start: initial}
    prev = {}
    queue = [(0, initial)]
    while queue:
        total, state = heapq.heappop(queue)
        if total != dist[state]:
            continue
        node, incoming = state
        for other, cost, way in graph[node]:
            rules = restrictions.get((node, incoming), ())
            if any((way not in outgoing) if only else (way in outgoing) for only, outgoing in rules):
                continue
            alt = total + cost
            next_state = (other, way)
            if alt < dist.get(next_state, math.inf):
                prev[next_state] = state
                dist[next_state] = alt
                if other not in closest or alt < dist[closest[other]]:
                    closest[other] = next_state
                heapq.heappush(queue, (alt, next_state))
    return dist, prev, closest


def trace(label, target, dist, prev, closest):
    end = min(closest, key=lambda p: math.dist(p, target))
    final = current = closest[end]
    points = [end]
    ids = set()
    while current in prev:
        ids.add(current[1])
        current = prev[current]
        points.append(current[0])
    gap = math.dist(end, target)
    print(label, len(points), dist[final], gap)
    return {"lengthM": round(dist[final], 2), "endpointGapM": round(gap, 2),
            "ways": sorted(ids), "points": list(reversed(points))}


def build(root, output, legacy=None):
    manifest = json.loads((root/"manifest.json").read_bytes())
    graph = defaultdict(list)
    cut_ends = defaultdict(set)
    restrictions = defaultdict(list)
    for ref in manifest["tiles"]:
        if not (-11 <= ref["ix"] <= 7 and -3 <= ref["iz"] <= 12):
            continue
        payload = (root/ref["url"]).read_bytes()
        tile = json.loads(gzip.decompress(payload) if payload.startswith(b"\x1f\x8b") else payload)
        for road in tile["roads"]:
            if road.get("tunnel") or road["kind"].removesuffix("_link") not in {"primary","secondary","tertiary","trunk","motorway"}:
                continue
            direction = road.get("oneway", "yes" if road["kind"] == "motorway" else "no")
            if legacy and "~" in road["id"]:
                cut_ends[road["osmId"]].update(map(tuple, [road["points"][0], road["points"][-1]]))
            for pa, pb in zip(road["points"], road["points"][1:]):
                a,b = tuple(pa), tuple(pb)
                d = math.dist(a,b)
                if not d:
                    continue
                if direction != "-1":
                    graph[a].append((b,d,road["osmId"]))
                if direction not in ("yes","1","true"):
                    graph[b].append((a,d,road["osmId"]))
    if legacy:
        district = json.loads(legacy.read_bytes())
        for rule in district["restrictions"]:
            via = district["nodes"].get(rule["via"])
            if via:
                restrictions[tuple(via), rule["from"]].append((rule["kind"].startswith("only_"), set(rule["to"])))
        for edge in district["edges"]:
            for pa, pb in zip(edge["points"], edge["points"][1:]):
                a, b = tuple(pa), tuple(pb)
                length = math.dist(a, b)
                if not length:
                    continue
                way = edge["wayId"].split(":")[0]
                dx, dz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
                portals = []
                for p in cut_ends.get(way, ()):
                    x, z = p[0] - a[0], p[1] - a[1]
                    along = x * dx + z * dz
                    if 0 < along < length and abs(x * dz - z * dx) <= .025:
                        portals.append((along, p))
                points = [a, *(p for _, p in sorted(portals)), b]
                for start, end in zip(points, points[1:]):
                    graph[start].append((end, math.dist(start, end), way))
    anchors = {a["id"]:a["position"] for a in manifest["anchors"]}
    start = min(graph, key=lambda p:math.dist(p, anchors["novosibirsk-center"]))
    route = road_routes(graph, start, restrictions)
    targets = ("akademgorodok",) if legacy else ("tolmachevo","akademgorodok")
    result = {target: trace(target, anchors[target], *route) for target in targets}
    if legacy:
        south = result["akademgorodok"]["points"][-1]
        route = road_routes(graph, south, restrictions)
        result["novosibirsk-center"] = trace("novosibirsk-center", anchors["novosibirsk-center"], *route)
        if any(row["lengthM"] < 20_000 or row["endpointGapM"] > 200 for row in result.values()):
            raise ValueError("Center–Akademgorodok graph has a disconnected approach")
    output.write_text(json.dumps(result,separators=(",",":"))+"\n",encoding="utf8")


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("geometry",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--akadem-with-legacy", type=Path, metavar="P2_DRIVING_JSON",
                   help="Build the two directed center–Akademgorodok traces from delivered packs and the P2 graph")
    args=p.parse_args()
    build(args.geometry,args.output,args.akadem_with_legacy)
