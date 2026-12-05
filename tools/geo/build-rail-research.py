"""Build the rail research graph from historical OSM responses and an optional comparison PBF."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict, deque
from hashlib import file_digest, sha256
from heapq import heappop, heappush
from itertools import pairwise
import json
from math import dist, floor
from pathlib import Path
import re

from p2_import import ORIGIN, project


TRACK_TYPES = {"rail", "narrow_gauge", "light_rail", "construction", "abandoned", "disused", "tram", "subway"}
FEATURE_TYPES = {"station", "halt", "platform", "switch", "junction", "signal", "buffer_stop", "yard", "depot"}
REFERENCE = "https://www.openstreetmap.org/copyright"
HISTORICAL_EPOCH = "2022-01-31T16:59:59Z"
SCHEMA_VERSION = 1


def railway_feature(tags):
    return (
        tags.get("railway") in FEATURE_TYPES
        or tags.get("landuse") == "railway"
        or tags.get("train") == "yes" and tags.get("public_transport") in {"stop_position", "platform"}
    )


def read_json(path):
    return json.loads(path.read_bytes())


def write_json(path, value, *, compact=False):
    text = json.dumps(value, ensure_ascii=False, indent=None if compact else 2,
                      separators=(",", ":") if compact else None)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(text + "\n", encoding="utf8", newline="\n")
    temporary.replace(path)


def read_historical(directory):
    objects, source_files = {}, {}
    for path in sorted(directory.glob("*.overpass.json")):
        raw = path.read_bytes()
        result = json.loads(raw)
        source = read_json(path.with_suffix(".source.json"))
        if sha256(raw).hexdigest() != source["sha256"] or result.get("remark"):
            raise ValueError(f"Invalid source response {path}")
        if f'[date:"{HISTORICAL_EPOCH}"]' not in source["query"]:
            raise ValueError(f"Unexpected historical query epoch in {path}")
        source_files[path.name] = source | {"databaseTimestamp": result["osm3s"]["timestamp_osm_base"]}
        for obj in result["elements"]:
            key = obj["type"], obj["id"]
            if obj["timestamp"] > HISTORICAL_EPOCH:
                raise ValueError(f"Post-epoch object from {path}: {key}")
            if key in objects:
                previous = objects[key]
                for field in ("version", "timestamp", "tags", "lat", "lon", "nodes", "members", "geometry"):
                    if field in previous and field in obj and previous[field] != obj[field]:
                        raise ValueError(f"Inconsistent historical object {key} {field}")
            objects[key] = objects.get(key, {}) | obj
    if not source_files:
        raise ValueError("No historical responses found")
    return objects, source_files


def way_geometry(obj):
    return [[point["lon"], point["lat"]] for point in obj["geometry"]]


def read_pbf(path):
    import osmium

    with path.open("rb") as stream:
        digest = file_digest(stream, "sha256").hexdigest()
    objects = {}
    processor = (osmium.FileProcessor(path, thread_pool=osmium.io.ThreadPool(1))
                 .with_locations("flex_mem")
                 .with_filter(osmium.filter.KeyFilter("railway", "landuse", "train", "route")))
    epoch = processor.header.get("osmosis_replication_timestamp")
    for obj in processor:
        tags = dict(obj.tags)
        kind = obj.type_str()
        if kind != "r" and tags.get("railway") not in TRACK_TYPES and not railway_feature(tags):
            continue
        if kind == "r" and not railway_feature(tags):
            if tags.get("route") != "train" or not regional_relation(tags):
                continue
        label = {"n": "node", "w": "way", "r": "relation"}[kind]
        record = {"type": label, "id": obj.id, "version": obj.version,
                  "timestamp": obj.timestamp.isoformat().replace("+00:00", "Z"), "tags": tags}
        if kind == "n":
            record.update(lat=obj.location.lat, lon=obj.location.lon)
        elif kind == "w":
            if not all(node.location.valid() for node in obj.nodes):
                continue
            record.update(nodes=[node.ref for node in obj.nodes],
                          geometry=[{"lon": node.lon, "lat": node.lat} for node in obj.nodes])
        else:
            record["members"] = [{"type": {"n":"node","w":"way","r":"relation"}[m.type],
                                  "ref": m.ref, "role": m.role} for m in obj.members]
        objects[label, obj.id] = record
    return objects, {path.name: {"sha256": digest, "replicationTimestamp": epoch,
                                 "url": "https://download.openstreetmap.fr/extracts/russia/"
                                        "siberian_federal_district/novosibirsk_oblast.osm.pbf"}}


def regional_relation(tags):
    context = " ".join(tags.get(key, "") for key in ("name", "network", "operator", "from", "to"))
    ref = tags.get("ref", "")
    return ("Экспресс-пригород" in context
            or ref in {"Новосибирск - Ояш", "Новосибирск - Болотная"}
            or bool(re.fullmatch(r"(?:63|64|65|66|68|71|73|75)\d\d(?:[-/].*)?", ref)))


def build(objects, *, epoch, sources):
    nodes, ways, features, routes = {}, {}, {}, {}
    adjacency = defaultdict(set)

    def record_node(identifier, lon, lat):
        point = [lon, lat, *project(lon, lat)]
        if identifier in nodes and nodes[identifier] != point:
            raise ValueError(f"Conflicting coordinates for node {identifier}")
        nodes[identifier] = point

    for (kind, identifier), obj in sorted(objects.items()):
        tags = obj.get("tags", {})
        metadata = [obj["version"], obj["timestamp"], tags]
        if kind == "way" and tags.get("railway") in TRACK_TYPES:
            refs = obj["nodes"]
            if len(refs) < 2:
                raise ValueError(f"Track {identifier} has fewer than two nodes")
            for node, (lon, lat) in zip(refs, way_geometry(obj), strict=True):
                record_node(node, lon, lat)
            ways[identifier] = [*metadata, refs]
            if tags["railway"] == "rail":
                for left, right in pairwise(refs):
                    adjacency[left].add(right)
                    adjacency[right].add(left)
        if railway_feature(tags):
            key = f"{kind}/{identifier}"
            if kind == "node":
                record_node(identifier, obj["lon"], obj["lat"])
                evidence = {"node": identifier}
            elif kind == "way":
                for node, (lon, lat) in zip(obj["nodes"], way_geometry(obj), strict=True):
                    record_node(node, lon, lat)
                evidence = {"nodes": obj["nodes"]}
            else:
                evidence = {"members": obj["members"]}
            features[key] = {"version":obj["version"], "updated":obj["timestamp"], "tags":tags} | evidence
        if kind == "relation" and tags.get("route") == "train":
            routes[identifier] = {"version":obj["version"], "updated":obj["timestamp"], "tags":tags,
                                  "members":obj["members"], "suburbanCandidate":regional_relation(tags)}
    return {
        "schemaVersion": SCHEMA_VERSION, "dataEpoch": epoch, "license": "ODbL-1.0",
        "attribution": "© OpenStreetMap contributors", "copyright": REFERENCE,
        "origin": ORIGIN, "projection": "EPSG:32644", "sources": sources,
        "nodeColumns": ["longitude", "latitude", "worldX", "worldZ"],
        "wayColumns": ["version", "updated", "tags", "orderedNodeIds"],
        "nodes": nodes, "ways": ways, "features": features, "routeRelations": routes,
        "railJunctions": {node:sorted(neighbors) for node,neighbors in adjacency.items() if len(neighbors)>2},
    }, adjacency


def normalize(name):
    return "".join(re.findall(r"[\w]+", name.casefold().replace("ё", "е"))).replace("_", "")


def feature_point(record, nodes):
    if "node" in record:
        return nodes[record["node"]][2:]
    if "nodes" in record:
        points = [nodes[node][2:] for node in record["nodes"]]
        return [sum(coords)/len(points) for coords in zip(*points)]
    return None


def components(adjacency):
    groups, membership = [], {}
    for seed in adjacency:
        if seed in membership:
            continue
        group = len(groups)
        pending = deque([seed])
        membership[seed] = group
        size = 0
        while pending:
            node = pending.popleft()
            size += 1
            for other in adjacency[node]:
                if other not in membership:
                    membership[other] = group
                    pending.append(other)
        groups.append(size)
    return groups, membership


def catalog(graph, adjacency, corridors):
    sizes, membership = components(adjacency)
    largest = max(membership.values(), key=sizes.__getitem__)
    by_name = defaultdict(list)
    rail_nodes = tuple(adjacency)
    cells = defaultdict(list)
    grid = 250
    for way_id, (_, _, tags, refs) in graph["ways"].items():
        if tags["railway"] != "rail":
            continue
        for left, right in pairwise(refs):
            a, b = (graph["nodes"][node][2:] for node in (left, right))
            for x in range(floor(min(a[0], b[0])/grid), floor(max(a[0], b[0])/grid)+1):
                for z in range(floor(min(a[1], b[1])/grid), floor(max(a[1], b[1])/grid)+1):
                    cells[x,z].append((left,right,a,b,way_id))
    named = {key: item for key,item in graph["features"].items() if item["tags"].get("railway") in {"station","halt","platform"}
             and item["tags"].get("station") not in {"subway","light_rail"} and item["tags"].get("subway") != "yes"
             and item["tags"].get("tram") != "yes"}
    for key,item in named.items():
        for tag in ("name", "name:ru", "alt_name", "old_name"):
            if item["tags"].get(tag):
                for name in item["tags"][tag].split(";"):
                    by_name[normalize(re.sub(r"^о\.\s*п\.\s*", "", name))].append(key)

    stop_index = {}
    station_names = {name for sequence in corridors["sequences"].values() for name in sequence}
    for name in sorted(station_names):
        comparable = [name, *corridors["aliases"].get(name, [])]
        candidates = sorted({key for alias in comparable for key in by_name[normalize(alias)]})
        ranked = []
        for key in candidates:
            item = named[key]
            point = feature_point(item, graph["nodes"])
            if point is None:
                continue
            x,z = (floor(axis/grid) for axis in point)
            anchors = []
            for dx in (-1,0,1):
                for dz in (-1,0,1):
                    for left,right,a,b,way_id in cells[x+dx,z+dz]:
                        vx, vz = b[0]-a[0], b[1]-a[1]
                        length2 = vx*vx + vz*vz
                        if not length2:
                            continue
                        t = min(1, max(0, ((point[0]-a[0])*vx+(point[1]-a[1])*vz)/length2))
                        snapped = [a[0]+t*vx,a[1]+t*vz]
                        nearest = left if t<=0.5 else right
                        anchors.append((dist(point,snapped),nearest,way_id,left,right,t,snapped))
            if anchors:
                distance, nearest, way_id, left, right, t, snapped = min(anchors)
                anchor = {"wayId":way_id,"edgeNodes":[left,right],"fraction":round(t,8),
                          "worldXZ":[round(axis,2) for axis in snapped]}
            else:
                nearest = min(rail_nodes, key=lambda node: dist(graph["nodes"][node][2:], point))
                distance = dist(graph["nodes"][nearest][2:], point)
                anchor = None
            ranked.append((key, nearest, round(distance,2), membership[nearest] == largest, anchor))
        ranked.sort(key=lambda x: (not x[3], x[2], x[0]))
        stop_index[name] = {"matches": [
            {"osm":key,"nearestRailNode":nearest,"distanceM":distance,
             "onLargestComponent":connected,"trackAnchor":anchor}
            for key,nearest,distance,connected,anchor in ranked
        ]}
    return stop_index, sorted(sizes,reverse=True)


def corridor_segments(graph, stops, sequences, probes):
    # A mapped topology path expresses alignment only. Timetable stop events are independent.
    nodes = graph["nodes"]
    rail = defaultdict(list)
    freight = set()
    for way_id, (_, _, tags, refs) in graph["ways"].items():
        if tags["railway"] != "rail":
            continue
        penalty = 1 if not tags.get("service") else 3
        if tags.get("railway:traffic_mode") == "freight":
            penalty *= 8
            freight.add(way_id)
        for left, right in pairwise(refs):
            cost = dist(nodes[left][2:], nodes[right][2:]) * penalty
            rail[left].append((right, cost, way_id))
            rail[right].append((left, cost, way_id))

    def path(start, goal):
        previous, best = {}, {start: 0}
        queue = [(0, start)]
        while queue:
            total, node = heappop(queue)
            if total != best[node]:
                continue
            if node == goal:
                chain, visited = [], [goal]
                while node != start:
                    node, way_id = previous[node]
                    chain.append(way_id)
                    visited.append(node)
                way_chain = [way for i,way in enumerate(chain) if i==0 or way!=chain[i-1]]
                return {"wayIds":way_chain[::-1], "nodeIds":visited[::-1],
                        "freightTaggedWayIds":list(dict.fromkeys(w for w in way_chain[::-1] if w in freight)),
                        "lengthM": round(sum(dist(nodes[a][2:],nodes[b][2:]) for a,b in pairwise(visited)),2)}
            for next_node, cost, way_id in rail[node]:
                proposed = total+cost
                if proposed < best.get(next_node, float("inf")):
                    best[next_node] = proposed
                    previous[next_node] = node, way_id
                    heappush(queue, (proposed,next_node))
        return None

    def segment(left, right):
        a,b = (stops[name]["matches"] for name in (left,right))
        alignment = None
        if a and b and max(a[0]["distanceM"], b[0]["distanceM"])<=100:
            alignment = path(a[0]["nearestRailNode"],b[0]["nearestRailNode"])
        return {"from":left,"to":right,"alignment":alignment,
                "fromAnchor":a[0]["trackAnchor"] if a else None,
                "toAnchor":b[0]["trackAnchor"] if b else None}

    pairs = dict.fromkeys((left,right) for sequence in sequences.values() for left,right in pairwise(sequence))
    segments = {f"{left} → {right}":segment(left,right) for left,right in pairs}
    connections = {name:[segment(left,right) for left,right in pairwise(sequence)]
                   for name,sequence in probes.items()}
    return segments, connections


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--comparison-pbf", type=Path)
    args = parser.parse_args()
    pathlib_staging = args.sources
    args.output.mkdir(parents=True, exist_ok=True)
    corridors = read_json(args.output / "corridors.json")
    objects, sources = read_historical(args.sources)
    builds = [("historical", objects, HISTORICAL_EPOCH, sources)]
    if args.comparison_pbf:
        modern, source = read_pbf(args.comparison_pbf)
        builds.append(("comparison", modern, next(iter(source.values()))["replicationTimestamp"], source))
    assessments = {}
    for label, objects, epoch, sources in builds:
        graph, adjacency = build(objects, epoch=epoch, sources=sources)
        index, sizes = catalog(graph, adjacency, corridors)
        segments, controls = corridor_segments(graph, index, corridors["sequences"], corridors["connectivityProbes"])
        write_json(args.output/f"{label}-topology.json", graph, compact=True)
        write_json(args.output/f"{label}-corridor-alignments.json", segments, compact=True)
        write_json(args.output/f"{label}-terminal-connections.json", controls, compact=True)
        assessments[label] = {
            "graphObjects": {"nodes":len(graph["nodes"]), "ways":len(graph["ways"]),
                             "features":len(graph["features"]), "routes":len(graph["routeRelations"]),
                             "suburbanRelationCandidates":sum(r["suburbanCandidate"] for r in graph["routeRelations"].values()),
                             "railJunctions":len(graph["railJunctions"]),
                             "wayTypes":Counter(way[2]["railway"] for way in graph["ways"].values())},
            "mappedRailComponentSizes": sizes,
            "adjacentCorridorAlignments": {"resolved":sum(item["alignment"] is not None for item in segments.values()),
                                          "total":len(segments)},
            "terminalConnectionPaths": {name:all(item["alignment"] is not None for item in route)
                                        for name,route in controls.items()},
            "namedStopMatches": index,
            "corridors": {
                corridor: {"mapped":sum(bool(index[stop]["matches"]) for stop in stops),
                           "connectedLargest":sum(bool(index[stop]["matches"]) and
                                                  index[stop]["matches"][0]["onLargestComponent"] and
                                                  index[stop]["matches"][0]["distanceM"] <= 100
                                                  for stop in stops), "total":len(stops)}
                for corridor, stops in corridors["sequences"].items()
            },
        }
    write_json(args.output/"geometry-coverage.json", assessments)


if __name__ == "__main__":
    main()
