"""Project the cited OpenStreetMap boundaries into the game's local coordinate system."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from p2_import import ORIGIN, project


ROOT = Path(__file__).resolve().parents[2]
DISTRICTS = {
    364763: ("Центральный район", "Central District"),
    364776: ("Дзержинский район", "Dzerzhinsky District"),
    365341: ("Железнодорожный район", "Zheleznodorozhny District"),
    365385: ("Заельцовский район", "Zaeltsovsky District"),
    364762: ("Калининский район", "Kalininsky District"),
    365403: ("Кировский район", "Kirovsky District"),
    365401: ("Ленинский район", "Leninsky District"),
    364764: ("Октябрьский район", "Oktyabrsky District"),
    366541: ("Первомайский район", "Pervomaisky District"),
    366519: ("Советский район", "Sovetsky District"),
}
CITY = 366544
AKADEMGORODOK = 20981688
OKRUG = 1751445


def ring_metres(source: list) -> list[tuple[int, int]]:
    if len(source) < 4 or source[0] != source[-1]:
        raise ValueError("Expected a closed OpenStreetMap ring")
    points = []
    for lon, lat in source[:-1]:
        x, z = project(lon, lat)
        point = (round(x), round(z))
        if not points or point != points[-1]:
            points.append(point)
    if points[-1] == points[0]:
        points.pop()
    if len(set(points)) < 3:
        raise ValueError("Ring collapsed when projected into metres")
    return points


def packed_boundary(row: dict, names: tuple[str, str] | None = None) -> dict:
    geometry = row["geojson"]
    polygons = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        polygons = [polygons]
    elif geometry["type"] != "MultiPolygon":
        raise ValueError(f"Unexpected geometry for OSM relation {row['osm_id']}")
    projected = [[ring_metres(ring) for ring in polygon] for polygon in polygons]
    points = [point for polygon in projected for ring in polygon for point in ring]
    east, south = zip(*points)
    boundary = {
        "osmId": row["osm_id"],
        "bounds": [min(east), min(south), max(east), max(south)],
        "polygons": [[[value for point in ring for value in point] for ring in polygon]
                     for polygon in projected],
    }
    if names:
        if row["name"] != names[0]:
            raise ValueError(f"Unexpected district name for OSM relation {row['osm_id']}")
        boundary["name"] = dict(zip(("ru", "en"), names))
    return boundary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="JSON from the documented Nominatim lookup")
    parser.add_argument("--output", type=Path, default=ROOT / "apps/web/src/novosibirsk-districts.json")
    args = parser.parse_args()
    raw = args.source.read_bytes()
    rows = {item["osm_id"]: item for item in json.loads(raw) if item["osm_type"] == "relation"}
    if rows[CITY]["geojson"] != rows[OKRUG]["geojson"]:
        raise ValueError("The OSM city and urban okrug outlines diverged. Review the new source before replacing the dataset.")
    data = {
        "attribution": "© OpenStreetMap contributors, ODbL 1.0",
        "license": "https://www.openstreetmap.org/copyright",
        "sourceSha256": hashlib.sha256(raw).hexdigest(),
        "crs": "EPSG:32644",
        "origin": ORIGIN,
        "city": packed_boundary(rows[CITY]),
        "akademgorodok": packed_boundary(rows[AKADEMGORODOK]),
        "districts": [packed_boundary(rows[identifier], names) for identifier, names in DISTRICTS.items()],
    }
    with args.output.open("w", encoding="utf-8", newline="\n") as output:
        json.dump(data, output, ensure_ascii=False, separators=(",", ":"))
        output.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
