"""Build the small public street scene around Krasnyi Prospekt exit 6."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen

import p2_import as geo


SOURCE_URL = "https://api.openstreetmap.org/api/0.6/map?bbox=82.9158,55.0388,82.9208,55.0422"
SOURCE = geo.ROOT / "local/research/p3/krasnyi-prospekt-2026-11-28.osm"
OUTPUT = geo.ROOT / "apps/web/public/world/p3/metro-krasnyi-6.json"
CENTER = (-128, -1280)
HALF = 128
EXIT_ID = "775791497"
OUTSIDE_ID = "8536831359"
APPROACH_ID = "919173345"


def fetch(path):
    request = Request(SOURCE_URL, headers={
        "User-Agent": "SiberianKino-P3-GIS/1.0 (OSM transit verification)",
        "Accept-Encoding": "gzip",
    })
    with urlopen(request, timeout=18) as response:
        reader = gzip.GzipFile(fileobj=response) if response.headers.get("Content-Encoding") == "gzip" else response
        content = reader.read(1500001)
    if len(content) > 1500000 or not content.rstrip().endswith(b"</osm>"):
        raise ValueError("The bounded OSM response is over 1.5 MB or incomplete")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    if args.fetch and not args.source.exists():
        fetch(args.source)
    nodes, tagged, ways, relations, counts, latest = geo.read_osm(args.source)
    if tagged.get(EXIT_ID, {}).get("railway") != "subway_entrance" or tagged[EXIT_ID].get("ref") != "6":
        raise ValueError("OSM exit 6 was absent from the input")
    if APPROACH_ID not in ways or ways[APPROACH_ID][0] != [EXIT_ID, OUTSIDE_ID]:
        raise ValueError("Mapped exterior pedestrian approach changed")

    def shift(point):
        return tuple(round(value - center, 2) for value, center in zip(point, CENTER))

    def unshift(point):
        return tuple(round(value + center, 2) for value, center in zip(point, CENTER))

    # The existing geometry importer clips around its coordinate origin.
    previous_limit = geo.LIMIT
    geo.LIMIT = HALF
    try:
        features, omitted = geo.osm_geometry({key: shift(p) for key, p in nodes.items()}, ways, relations)
    finally:
        geo.LIMIT = previous_limit
    for layer, rows in features.items():
        for row in rows:
            if layer in {"roads","paths"}:
                row["points"] = [unshift(point) for point in row["points"]]
            elif "rings" in row:
                row["rings"] = [[unshift(point) for point in ring] for ring in row["rings"]]
    local_bounds = (CENTER[0] - HALF, CENTER[1] - HALF, CENTER[0] + HALF, CENTER[1] + HALF)
    for key, t in tagged.items():
        x, z = nodes[key]
        if t.get("natural") == "tree" and local_bounds[0] <= x < local_bounds[2] and local_bounds[1] <= z < local_bounds[3]:
            features["points"].append({"id": f"node/{key}", "kind": "tree", "position": nodes[key]})

    exit_position = nodes[EXIT_ID]
    outside = nodes[OUTSIDE_ID]
    if any(
        row["baseHeight"] < 1.7 and geo.polygon_contains(outside, row["rings"][0])
        and not any(geo.polygon_contains(outside, hole) for hole in row["rings"][1:])
        for row in features["buildings"]
    ):
        raise ValueError("Exterior sidewalk spawn overlaps a building")
    exit_record = {
        "id": "metro-krasnyi-6",
        "label": "Красный проспект, выход № 6",
        "position": exit_position,
        "approachPosition": outside,
        "entranceOsmId": f"node/{EXIT_ID}",
        "footwayOsmId": f"way/{APPROACH_ID}",
    }
    p1_landmarks = json.loads(geo.P1.read_bytes())["landmarks"]
    world = {
        "schemaVersion": 1,
        "id": "metro-krasnyi-6",
        "crs": "EPSG:32644",
        "origin": geo.ORIGIN,
        "bounds": geo.box_record(local_bounds),
        "spawn": {"position": outside, "headingDeg": 173},
        "ground": {"height": 0, "heightSource": "flat-p3-placeholder"},
        "source": {
            "name": "OpenStreetMap contributors",
            "url": SOURCE_URL,
            "sha256": hashlib.sha256(args.source.read_bytes()).hexdigest(),
            "license": "ODbL-1.0",
            "copyright": "https://www.openstreetmap.org/copyright",
            "latestElementTimestamp": latest,
            "seasonVerification": "unverified",
            "counts": counts,
            "omitted": omitted,
        },
        "landmarks": {**p1_landmarks, "metro": exit_record},
        "localLandmarkKeys": ["metro"],
        "exits": [exit_record],
        **features,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    geo.write_json(args.output, world)
    print(json.dumps({"sha256": hashlib.sha256(args.output.read_bytes()).hexdigest(),
                      "sourceSha256": world["source"]["sha256"], "input": counts,
                      "features": {layer: len(rows) for layer, rows in features.items()},
                      "omitted": omitted, "exit": exit_record}, ensure_ascii=False))


if __name__ == "__main__":
    main()
