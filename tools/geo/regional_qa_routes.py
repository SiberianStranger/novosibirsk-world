"""Derive repeatable regional streaming routes from the open OSM export (ODbL 1.0)."""
import argparse
from collections import defaultdict
import heapq
import json
import math
from pathlib import Path


def build(root, output):
    manifest = json.loads((root/"manifest.json").read_bytes())
    graph = defaultdict(list)
    for ref in manifest["tiles"]:
        if not (-11 <= ref["ix"] <= 7 and -3 <= ref["iz"] <= 12):
            continue
        tile = json.loads((root/ref["url"]).read_bytes())
        for road in tile["roads"]:
            if road.get("tunnel") or road["kind"].removesuffix("_link") not in {"primary","secondary","tertiary","trunk","motorway"}:
                continue
            direction = road.get("oneway", "yes" if road["kind"] == "motorway" else "no")
            for pa, pb in zip(road["points"], road["points"][1:]):
                a,b = tuple(pa), tuple(pb)
                d = math.dist(a,b)
                if not d:
                    continue
                if direction != "-1":
                    graph[a].append((b,d,road["osmId"]))
                if direction not in ("yes","1","true"):
                    graph[b].append((a,d,road["osmId"]))
    anchors = {a["id"]:a["position"] for a in manifest["anchors"]}
    start = min(graph, key=lambda p:math.dist(p, anchors["novosibirsk-center"]))
    dist = {start:0}
    prev = {}
    queue = [(0,start)]
    while queue:
        total,node = heapq.heappop(queue)
        if total != dist[node]:
            continue
        for other,cost,way in graph[node]:
            alt = total + cost
            if alt < dist.get(other, math.inf):
                prev[other] = node,way
                dist[other] = alt
                heapq.heappush(queue,(alt,other))
    result = {}
    for target in ("tolmachevo","akademgorodok"):
        end = min(dist, key=lambda p:math.dist(p,anchors[target]))
        current=end
        trace=[current]
        ids=set()
        while current != start:
            current,way = prev[current]
            ids.add(way)
            trace.append(current)
        result[target]={"lengthM":round(dist[end],2),"endpointGapM":round(math.dist(end,anchors[target]),2),
                        "ways":sorted(ids),"points":list(reversed(trace))}
        print(target,len(trace),dist[end],math.dist(end,anchors[target]))
    output.write_text(json.dumps(result,separators=(",",":"))+"\n",encoding="utf8")


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("geometry",type=Path)
    p.add_argument("output",type=Path)
    args=p.parse_args()
    build(args.geometry,args.output)
