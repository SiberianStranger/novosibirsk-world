"""Visible OpenStreetMap tiles for the native survey map."""

from email.utils import parsedate_to_datetime
from io import BytesIO
import math
from pathlib import Path
import re
import sqlite3
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image

from satellite_survey import APP_USER_AGENT, WORLD_PIXELS


TILE_SIZE = 256
MIN_MAP_ZOOM = 3
MAX_MAP_ZOOM = 19
CACHE_BYTES = 64 * 1024 * 1024
MAX_TILE = 512 * 1024


def map_point(lon, lat):
    """Project geographic coordinates to spherical Mercator at zoom 20."""
    return (WORLD_PIXELS * (lon + 180) / 360,
            WORLD_PIXELS * (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2)


def map_lonlat(x, y):
    return (x * 360 / WORLD_PIXELS - 180,
            math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / WORLD_PIXELS)))))


def visible_tiles(zoom, left, top, width, height):
    """Return only tiles intersecting the current canvas, nearest center first."""
    columns = range(max(0, math.floor(left / TILE_SIZE)),
                    min(2 ** zoom, math.ceil((left + width) / TILE_SIZE)))
    rows = range(max(0, math.floor(top / TILE_SIZE)),
                 min(2 ** zoom, math.ceil((top + height) / TILE_SIZE)))
    cx, cy = (left + width / 2) / TILE_SIZE, (top + height / 2) / TILE_SIZE
    return sorted(((zoom, x, y) for x in columns for y in rows),
                  key=lambda key: (key[1] + .5 - cx) ** 2 + (key[2] + .5 - cy) ** 2)


def expiry(headers, now):
    controls = headers.get("Cache-Control", "")
    if re.search(r"\bno-cache\b", controls, re.I):
        return now
    if match := re.search(r"\bmax-age=(\d+)\b", controls, re.I):
        try:
            age = int(headers.get("Age", "0"))
        except ValueError:
            age = 0
        return now + max(0, int(match.group(1)) - age)
    if date := headers.get("Expires"):
        try:
            when = parsedate_to_datetime(date)
            if when.tzinfo:
                return when.timestamp()
        except (ValueError, TypeError, OverflowError):
            pass
    return now + 7 * 24 * 3600


class TileCache:
    def __init__(self, path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, timeout=5)
        self.db.execute("""CREATE TABLE IF NOT EXISTS tiles (
            z INTEGER, x INTEGER, y INTEGER, png BLOB, valid REAL,
            etag TEXT, modified TEXT, accessed REAL, PRIMARY KEY (z, x, y))""")
        self.db.execute("CREATE INDEX IF NOT EXISTS tiles_accessed ON tiles(accessed)")
        self.size = self.db.execute("SELECT COALESCE(SUM(length(png)), 0) FROM tiles").fetchone()[0]

    def close(self):
        self.db.close()

    def load(self, key):
        now = time.time()
        previous = self.db.execute("SELECT png, valid, etag, modified FROM tiles WHERE z=? AND x=? AND y=?", key).fetchone()
        if previous and previous[1] > now:
            with self.db:
                self.db.execute("UPDATE tiles SET accessed=? WHERE z=? AND x=? AND y=?", (now, *key))
            return previous[0]
        headers = {"User-Agent": APP_USER_AGENT}
        if previous and previous[2]:
            headers["If-None-Match"] = previous[2]
        if previous and previous[3]:
            headers["If-Modified-Since"] = previous[3]
        z, x, y = key
        try:
            with urlopen(Request(f"https://tile.openstreetmap.org/{z}/{x}/{y}.png", headers=headers), timeout=6) as response:
                body = response.read(MAX_TILE + 1)
                response_headers = response.headers
            if len(body) > MAX_TILE:
                raise ValueError("Слишком большой ответ карты.")
            with Image.open(BytesIO(body)) as tile:
                if tile.size != (TILE_SIZE, TILE_SIZE) or tile.format != "PNG":
                    raise ValueError("Сервис карты вернул другой формат.")
                tile.verify()
        except HTTPError as error:
            if error.code != 304 or not previous:
                raise
            body, response_headers = previous[0], error.headers
        controls = response_headers.get("Cache-Control", "").lower()
        with self.db:
            if "no-store" in controls:
                if previous:
                    self.db.execute("DELETE FROM tiles WHERE z=? AND x=? AND y=?", key)
                    self.size -= len(previous[0])
            else:
                etag = response_headers.get("ETag") or (previous[2] if previous else None)
                modified = response_headers.get("Last-Modified") or (previous[3] if previous else None)
                self.db.execute("INSERT OR REPLACE INTO tiles VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                                (*key, body, expiry(response_headers, now), etag, modified, now))
                self.size += len(body) - (len(previous[0]) if previous else 0)
                while self.size > CACHE_BYTES:
                    oz, ox, oy, removed = self.db.execute(
                        "SELECT z, x, y, length(png) FROM tiles ORDER BY accessed LIMIT 1").fetchone()
                    self.db.execute("DELETE FROM tiles WHERE z=? AND x=? AND y=?", (oz, ox, oy))
                    self.size -= removed
        return body
