"""Audit overlaps between the private DGDat and the public OSM networks."""

import argparse
from collections import Counter, defaultdict
from math import dist, floor
import json
from pathlib import Path
import re

STOP_RADIUS_M = 30


def name_key(name):
    return re.sub(r"[^\w]", "", name.casefold().replace("ё", "е"))


def cell(position):
    return tuple(floor(value / STOP_RADIUS_M) for value in position)


def stop_overlaps(private, public):
    spatial = defaultdict(list)
    for stop in private:
        spatial[cell(stop["position"])].append(stop)
    matched = {}
    ambiguous = {}
    for stop in public:
        name = name_key(stop["name"])
        if not name or stop["kind"] in {"stop_position", "subway_entrance"}:
            continue
        position = stop["position"]
        x, z = cell(position)
        candidates = []
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for candidate in spatial[x + dx, z + dz]:
                    distance = dist(position, candidate["position"])
                    if distance <= STOP_RADIUS_M and name_key(candidate["name"]) == name:
                        candidates.append((round(distance, 2), candidate["id"]))
        candidates.sort()
        if len(candidates) == 1 or len(candidates) > 1 and candidates[1][0] - candidates[0][0] >= 5:
            matched[stop["id"]] = {"id": candidates[0][1], "distanceM": candidates[0][0]}
        elif candidates:
            ambiguous[stop["id"]] = [{"id": key, "distanceM": distance} for distance, key in candidates]
    return matched, ambiguous


def ordered_overlap(public, private):
    """Longest ordered common subsequence by vehicle stopping coordinates."""
    counts = [0] * (len(private) + 1)
    for position in public:
        diagonal = 0
        for index, candidate in enumerate(private, 1):
            previous = counts[index]
            if dist(position, candidate) <= STOP_RADIUS_M:
                counts[index] = diagonal + 1
            else:
                counts[index] = max(previous, counts[index - 1])
            diagonal = previous
    return counts[-1]


def route_overlaps(private, public):
    groups = defaultdict(list)
    for route in private:
        mode = "bus" if route["mode"] == "minibus" else route["mode"]
        groups[mode, name_key(route["ref"])].append(route)
    matched = {}
    ambiguous = {}
    for route in public:
        number = name_key(route["ref"])
        if not number:
            continue
        positions = route["roadStopPositions"]
        candidates = []
        for candidate in groups[route["mode"], number]:
            count = ordered_overlap(positions, candidate["roadStopPositions"])
            reverse_count = ordered_overlap(positions, candidate["roadStopPositions"][::-1])
            if count >= 3 and count >= len(positions) * 0.5 and count > reverse_count:
                candidates.append((count, candidate["id"]))
        candidates.sort(reverse=True)
        if len(candidates) == 1 or len(candidates) > 1 and candidates[0][0] - candidates[1][0] >= 2:
            matched[route["id"]] = {"id": candidates[0][1], "matchedOrderedStops": candidates[0][0]}
        elif candidates:
            ambiguous[route["id"]] = [{"id": key, "matchedOrderedStops": count} for count, key in candidates]
    return matched, ambiguous


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dgdat-network", type=Path, required=True)
    parser.add_argument("--osm-network", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    private = json.loads(args.dgdat_network.read_bytes())
    public = json.loads(args.osm_network.read_bytes())
    if (private["crs"], private["origin"]) != (public["crs"], public["origin"]):
        raise ValueError("Source coordinates must use the same CRS and origin")
    stops, ambiguous_stops = stop_overlaps(private["stops"], public["stops"])
    routes, ambiguous_routes = route_overlaps(private["routes"], public["routes"])
    counts = {"matchedStops": len(stops), "ambiguousStops": len(ambiguous_stops),
              "matchedDirections": len(routes), "ambiguousDirections": len(ambiguous_routes),
              "matchedDirectionsByMode": dict(Counter(route["mode"] for route in public["routes"]
                                                    if route["id"] in routes))}
    report = {"sources": private["sources"] + public["sources"], "counts": counts, "stops": stops,
              "directions": routes, "ambiguousStops": ambiguous_stops, "ambiguousDirections": ambiguous_routes}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(counts))


if __name__ == "__main__":
    main()
