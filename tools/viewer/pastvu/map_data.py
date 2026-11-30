"""Bounded geographic responses for the PastVu viewer."""
from __future__ import annotations

import json
import math
import sqlite3

MAX_LAT = 85.05112878
MAX_ZOOM = 19
CLUSTER_PX = 56
MAX_MARKERS = 480
Box = tuple[float, float, float, float]


def bounds(text: str) -> Box:
    west, south, east, north = (float(part) for part in text.split(","))
    if not (-180 <= west <= east <= 180 and -MAX_LAT <= south <= north <= MAX_LAT):
        raise ValueError("Invalid map bounds")
    return west, south, east, north


def has_point(card: dict) -> bool:
    lat, lon = card["lat"], card["lon"]
    return (isinstance(lat, (int, float)) and isinstance(lon, (int, float))
            and -MAX_LAT <= lat <= MAX_LAT and -180 <= lon <= 180)


def contains(box: Box, card: dict) -> bool:
    west, south, east, north = box
    return has_point(card) and west <= card["lon"] <= east and south <= card["lat"] <= north


def extent(cards: list[dict]) -> Box:
    latitudes = [card["lat"] for card in cards]
    longitudes = [card["lon"] for card in cards]
    return min(longitudes), min(latitudes), max(longitudes), max(latitudes)


def marker(card: dict) -> dict:
    return {"cid": card["cid"], "lat": card["lat"], "lon": card["lon"],
            "title": card["title"], "type": card["type"], "count": 1}


def features(cards: list[dict], box: Box, zoom: int, focus: int | None) -> dict:
    located = [card for card in cards if has_point(card)]
    canvas = 256 * 2**zoom
    points = []
    markers = []
    for card in located:
        if not contains(box, card):
            continue
        if card["cid"] == focus:
            markers.append(marker(card))
            continue
        lat, lon = card["lat"], card["lon"]
        x = (lon + 180) / 360 * canvas
        y = (0.5 - math.asinh(math.tan(math.radians(lat))) / (2 * math.pi)) * canvas
        points.append((x, y, card))

    visible = len(points) + len(markers)
    cell = CLUSTER_PX
    while True:
        groups = {}
        for x, y, card in points:
            groups.setdefault((math.floor(x / cell), math.floor(y / cell)), []).append(card)
        if len(groups) + len(markers) <= MAX_MARKERS:
            break
        cell *= 2

    for (column, row), group in groups.items():
        if len(group) == 1:
            markers.append(marker(group[0]))
            continue
        markers.append({
            "key": f"{zoom}/{cell}/{column}/{row}",
            "lat": sum(card["lat"] for card in group) / len(group),
            "lon": sum(card["lon"] for card in group) / len(group),
            "count": len(group),
            "bounds": extent(group),
        })
    return {"located": len(located), "unlocated": len(cards) - len(located), "visible": visible,
            "bounds": extent(located) if located else None, "markers": markers}


def segment_distance_squared(point, first, last):
    dx, dy = last[0] - first[0], last[1] - first[1]
    px, py = point[0] - first[0], point[1] - first[1]
    scale = dx * dx + dy * dy
    if scale:
        t = max(0, min(1, (px * dx + py * dy) / scale))
        px, py = px - dx * t, py - dy * t
    return px * px + py * py


def simplify(ring: list, tolerance: float = .007) -> list:
    """Keep outline vertices farther than the display tolerance from a chord."""
    last = len(ring) - 1
    keep = {0, last}
    stack = [(0, last)]
    while stack:
        left, right = stack.pop()
        farthest = tolerance * tolerance
        split = None
        for index in range(left + 1, right):
            distance = segment_distance_squared(ring[index], ring[left], ring[right])
            if distance > farthest:
                farthest, split = distance, index
        if split is not None:
            keep.add(split)
            stack.extend(((left, split), (split, right)))
    result = [ring[index] for index in sorted(keep)]
    return result if len(result) >= 4 else ring


def offline_outline(db: sqlite3.Connection) -> dict | None:
    # Fixed source key only. Serve the simplified geometry, with no raw response
    # attributes or access to other source rows.
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='source'").fetchone():
        return None
    row = db.execute("SELECT raw FROM source WHERE key='oblast'").fetchone()
    if row is None:
        return None
    try:
        feature = json.loads(row[0])[0]
        if feature.get("osm_type") != "relation" or feature.get("osm_id") != 140294:
            return None
        geometry = feature["geojson"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            coordinates = [simplify(ring) for ring in polygons]
        elif geometry["type"] == "MultiPolygon":
            coordinates = [[simplify(ring) for ring in polygon] for polygon in polygons]
        else:
            return None
        return {"type": "Feature", "properties": {}, "geometry": {"type": geometry["type"],
                                                                  "coordinates": coordinates}}
    except (IndexError, KeyError, TypeError, ValueError):
        return None
