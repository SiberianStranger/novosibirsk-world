"""Plan, index, and resume a zoom-20 satellite reference survey."""

from __future__ import annotations

import argparse
import base64
from contextlib import closing, nullcontext
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import io
import json
import logging
from logging.handlers import RotatingFileHandler
import math
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from tempfile import NamedTemporaryFile, TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DEFAULT_OUTPUT = ROOT / "local/screenshots/satellite-survey"
REGIONS = HERE / "satellite-survey-regions.geojson"
BASEMAP = HERE / "satellite-survey-basemap.geojson"
DEFAULT_REGION = "state-bank-block"
DEFAULT_ZONE = "State Bank and Business House"
ZONE_CAP = 10_000_000_000
LOG_BYTES = 64 * 1024
Y_CAP = 84.0
ZOOM = 20
YANDEX_LAYERS = {"satellite": "Спутник", "map": "Карта"}
WORLD_PIXELS = 2 ** (8 + ZOOM)
R = 6_378_137.0
ECCENTRICITY = math.sqrt(0.0066943799901413165)
PIXEL = 2 * math.pi * R / WORLD_PIXELS
MID = WORLD_PIXELS / 2
MIB = 1024 * 1024
MAX_FRAME = 10 * MIB
MAX_PIXELS = 5_000_000
APP_USER_AGENT = "SiberianKinoSatelliteSurvey/1.0 (https://github.com/SiberianStranger/novosibirsk-world)"


def forward(lon, lat):
    if not (-180 <= lon <= 180 and -Y_CAP <= lat <= Y_CAP):
        raise ValueError("Longitude must be within ±180° and latitude within ±84°.")
    phi = math.radians(lat)
    y = R * (math.asinh(math.tan(phi)) - ECCENTRICITY * math.atanh(ECCENTRICITY * math.sin(phi)))
    return MID + R * math.radians(lon) / PIXEL, MID - y / PIXEL


def inverse(x, y):
    north = (MID - y) * PIXEL / R
    phi = math.atan(math.sinh(north))
    for _ in range(7):
        phi = math.atan(math.sinh(north + ECCENTRICITY * math.atanh(ECCENTRICITY * math.sin(phi))))
    return math.degrees((x - MID) * PIXEL / R), math.degrees(phi)


def projected_bounds(box):
    left, top, right, bottom = box
    return ((left - MID) * PIXEL, (MID - bottom) * PIXEL,
            (right - MID) * PIXEL, (MID - top) * PIXEL)


def box_polygon(text):
    try:
        west, south, east, north = map(float, text.split(","))
    except ValueError as error:
        raise ValueError("Enter a bounding box as west,south,east,north.") from error
    if not (west < east and south < north and east - west <= 5 and north - south <= 5):
        raise ValueError("The bounds must be ordered and span at most 5° on either axis.")
    return [[[(west, south), (east, south), (east, north), (west, north), (west, south)]]]


def read_polygons(path, region=None):
    with path.open("rb") as source:
        raw = source.read(2 * MIB + 1)
    if len(raw) > 2 * MIB:
        raise ValueError("The GeoJSON file exceeds 2 MiB.")
    view = json.loads(raw)
    features = view["features"] if view.get("type") == "FeatureCollection" else [view]
    result = []
    for feature in features:
        if region and feature.get("properties", {}).get("region") != region:
            continue
        geometry = feature["geometry"] if feature.get("type") == "Feature" else feature
        if geometry["type"] == "MultiPolygon":
            result.extend(geometry["coordinates"])
        elif geometry["type"] == "Polygon":
            result.append(geometry["coordinates"])
        else:
            raise ValueError("Use Polygon or MultiPolygon GeoJSON, with WGS84 longitude first.")
    if not result:
        raise ValueError("The selected area has no polygons.")
    return result


def directory_bytes(root):
    total = 0
    for folder, directories, files in os.walk(root, followlinks=False):
        directory = Path(folder)
        directories[:] = [name for name in directories if (directory / name).resolve() == directory.resolve() / name]
        for name in files:
            try:
                total += (directory / name).lstat().st_size
            except FileNotFoundError:
                continue
    return total


def zone_directory(workspace, name):
    if not isinstance(name, str) or name != name.strip() or not 1 <= len(name) <= 80 or not name.isprintable():
        raise ValueError("Enter a zone name of 1–80 printable characters.")
    base = workspace.resolve() / "zones"
    slug = re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-")[:36] or "zone"
    key = slug + "-" + hashlib.sha256(name.encode()).hexdigest()[:10]
    directory = base / key
    if base.resolve() != base or directory.resolve() != directory:
        raise ValueError("Choose a workspace without linked zone directories.")
    return directory


def zone_names(workspace):
    names = [DEFAULT_ZONE]
    base = workspace.resolve() / "zones"
    if base.resolve() != base:
        return names
    for definition in sorted(base.glob("*/zone.geojson")):
        if definition.resolve() != definition or definition.stat().st_size > 2 * MIB:
            continue
        try:
            name = json.loads(definition.read_bytes())["name"]
            if zone_directory(workspace, name) == definition.parent and name not in names:
                names.append(name)
        except (ValueError, KeyError, OSError, TypeError):
            continue
    return names


def save_zone(workspace, name, polygons):
    Plan(polygons)
    if name == DEFAULT_ZONE and json.loads(json.dumps(polygons)) != read_polygons(REGIONS, DEFAULT_REGION):
        raise ValueError("Choose a different name for an area that differs from the State Bank preset.")
    directory = zone_directory(workspace, name)
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / "zone.geojson"
    data = (json.dumps({"type": "FeatureCollection", "name": name,
                        "features": [{"type": "Feature", "properties": {}, "geometry": {
                            "type": "MultiPolygon", "coordinates": polygons,
                        }}]}, ensure_ascii=False) + "\n").encode()
    if target.exists():
        if read_polygons(target) != json.loads(data)["features"][0]["geometry"]["coordinates"]:
            raise ValueError("This zone name already describes a different area. Give the new area a different name.")
        return directory
    if len(data) > 2 * MIB or directory_bytes(directory) + len(data) > ZONE_CAP:
        raise ValueError("The zone definition exceeds its storage allowance.")
    with target.open("xb") as output:
        output.write(data)
    return directory


def expand_zone(workspace, name, addition):
    directory = zone_directory(workspace, name)
    target = directory / "zone.geojson"
    if name == DEFAULT_ZONE or not target.is_file() or target.resolve() != target:
        raise ValueError("Укажите ранее сохранённую пользовательскую зону.")
    with closing(SurveyArchive(directory)) as archive, archive.db:
        archive.db.execute("BEGIN IMMEDIATE")
        archive.ensure_writable()
        polygons = read_polygons(target)
        for polygon in json.loads(json.dumps(addition)):
            if polygon not in polygons:
                polygons.append(polygon)
        Plan(polygons)
        features = [{"type": "Feature", "properties": {},
                     "geometry": {"type": "Polygon", "coordinates": polygon}} for polygon in polygons]
        data = (json.dumps({"type": "FeatureCollection", "name": name, "features": features},
                           ensure_ascii=False) + "\n").encode()
        if len(data) > 2 * MIB or archive.usage() + len(data) > archive.limit:
            raise ValueError("Новые границы не помещаются в лимит зоны.")
        pending = None
        try:
            with NamedTemporaryFile(dir=directory, prefix=".zone-", suffix=".part", delete=False) as output:
                pending = Path(output.name)
                output.write(data)
            pending.replace(target)
        finally:
            if pending:
                pending.unlink(missing_ok=True)
    return directory


def zone_polygons(workspace, name):
    source = zone_directory(workspace, name) / "zone.geojson"
    if source.is_file():
        if source.resolve() != source:
            raise ValueError("The zone definition must be a local file in its archive folder.")
        return read_polygons(source)
    if name == DEFAULT_ZONE:
        return read_polygons(REGIONS, DEFAULT_REGION)
    raise ValueError(f"No saved zone named {name!r}.")


@dataclass(frozen=True)
class Frame:
    ix: int
    iy: int
    width: int
    height: int
    pitch_x: int
    pitch_y: int

    @property
    def token(self):
        return f"z20-{self.width}x{self.height}-{self.pitch_x}x{self.pitch_y}-{self.ix}-{self.iy}"

    @property
    def center(self):
        return inverse(self.ix * self.pitch_x, self.iy * self.pitch_y)

    @property
    def pixel_bounds(self):
        x, y = self.ix * self.pitch_x, self.iy * self.pitch_y
        return x - self.width / 2, y - self.height / 2, x + self.width / 2, y + self.height / 2

    @property
    def yandex_url(self):
        return self.yandex_url_for("satellite")

    def yandex_url_for(self, layer, center=None):
        lon, lat = center or self.center
        path = "sputnik/" if layer == "satellite" else ""
        return "https://yandex.ru/maps/65/novosibirsk/" + path + "?" + urlencode({
            "l": {"satellite": "sat", "map": "map"}[layer], "ll": f"{lon:.9f},{lat:.9f}", "z": str(ZOOM),
        })

    def yandex_identity(self, layer, *, cropped=False):
        # Keep existing satellite checkpoints readable.
        prefix = {"satellite": "yandex", "map": "yandex-map"}[layer]
        if cropped:
            prefix += "-crop"
        return f"{prefix}:{self.token}"


def frame_metadata(box):
    left, top, right, bottom = box
    return {"zoom": ZOOM, "coordinate_crs": "EPSG:3395", "bbox": projected_bounds(box),
            "footprint": {"type": "Polygon", "coordinates": [[inverse(x, y) for x, y in (
                (left, bottom), (right, bottom), (right, top), (left, top), (left, bottom)
            )]]}}


def intersect_x(a, b, y):
    return a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])


class Plan:
    def __init__(self, polygons, width=1024, height=640, overlap=15):
        if not (320 <= width <= 1920 and 240 <= height <= 1080 and 0 <= overlap <= 60):
            raise ValueError("Use a viewport between 320×240 and 1920×1080 and overlap between 0% and 60%.")
        self.width, self.height = width, height
        self.pitch_x = max(1, round(width * (1 - overlap / 100)))
        self.pitch_y = max(1, round(height * (1 - overlap / 100)))
        lines = []
        all_points = []
        for polygon in polygons:
            edges = []
            for ring in polygon:
                if len(ring) < 4 or ring[0] != ring[-1]:
                    raise ValueError("Each GeoJSON ring must have at least three vertices and be closed.")
                points = [forward(float(lon), float(lat)) for lon, lat, *_ in ring]
                all_points.extend(points)
                edges.extend((a, b) if a[1] <= b[1] else (b, a) for a, b in zip(points, points[1:]))
            if edges:
                lines.append(edges)
        if not lines or len(all_points) > 20_000:
            raise ValueError("Use an area with 1–20,000 vertices.")
        xs, ys = zip(*all_points)
        if max(xs) - min(xs) > WORLD_PIXELS * 5 / 360 or max(ys) - min(ys) > WORLD_PIXELS / 22:
            raise ValueError("The survey extent is too broad for a single zoom-20 plan.")
        self.bands = []
        first = math.ceil((min(ys) - height / 2) / self.pitch_y)
        last = math.floor((max(ys) + height / 2) / self.pitch_y)
        if last - first > 15_000:
            raise ValueError("Use a smaller area or a larger viewport.")
        for iy in range(first, last + 1):
            y = iy * self.pitch_y
            top, bottom = y - height / 2, y + height / 2
            spans = []
            for edges in lines:
                crossings = []
                for a, b in edges:
                    if a[1] <= y < b[1]:
                        crossings.append(intersect_x(a, b, y))
                    if a[1] > bottom or b[1] < top:
                        continue
                    if a[1] == b[1]:
                        x1, x2 = a[0], b[0]
                    else:
                        x1 = intersect_x(a, b, max(a[1], top))
                        x2 = intersect_x(a, b, min(b[1], bottom))
                    spans.append((min(x1, x2), max(x1, x2)))
                crossings.sort()
                spans.extend(zip(crossings[::2], crossings[1::2]))
            merged = []
            for x1, x2 in sorted(spans):
                start = math.ceil((x1 - width / 2) / self.pitch_x)
                end = math.floor((x2 + width / 2) / self.pitch_x)
                if start > end:
                    continue
                if merged and start <= merged[-1][1] + 1:
                    merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
                else:
                    merged.append((start, end))
            self.bands.extend((iy, start, end) for start, end in merged)
        self.count = sum(end - start + 1 for _, start, end in self.bands)

    def __iter__(self):
        for iy, start, end in self.bands:
            for ix in range(start, end + 1):
                yield Frame(ix, iy, self.width, self.height, self.pitch_x, self.pitch_y)


def original_image(body):
    from PIL import Image

    if len(body) > MAX_FRAME:
        raise ValueError("The frame exceeds the 10 MiB file limit.")
    with Image.open(io.BytesIO(body)) as image:
        if image.format not in {"PNG", "JPEG"} or image.width * image.height > MAX_PIXELS:
            raise ValueError("Use an original PNG or JPEG no larger than five megapixels.")
        size, ext = image.size, ".png" if image.format == "PNG" else ".jpg"
        image.verify()
    return size, ext


class SurveyArchive:
    def __init__(self, root, maximum_bytes=ZONE_CAP):
        if not 256 * 1024 <= maximum_bytes <= ZONE_CAP:
            raise ValueError(f"Use a zone limit between 262,144 and {ZONE_CAP:,} bytes.")
        self.root, self.limit = root.resolve(), maximum_bytes
        self.images = self.root / "frames"
        if self.images.resolve() != self.root / "frames":
            raise ValueError("The frame directory must belong to the selected zone.")
        if directory_bytes(self.root) + 32 * 1024 > self.limit and not (root / "survey.sqlite3").exists():
            raise ValueError("The zone has insufficient space for its archive index.")
        self.images.mkdir(parents=True, exist_ok=True)
        self.database_path = self.root / "survey.sqlite3"
        if self.database_path.resolve() != self.database_path:
            raise ValueError("The archive index must belong to the selected zone.")
        self.db = sqlite3.connect(self.database_path, timeout=2)
        self.db.execute("PRAGMA journal_mode=DELETE")
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS frames (identity TEXT PRIMARY KEY, metadata TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS assets (sha TEXT PRIMARY KEY, name TEXT NOT NULL, bytes INTEGER NOT NULL);
        """)

    def close(self):
        self.db.close()

    def recorded(self, identity):
        row = self.db.execute("SELECT metadata FROM frames WHERE identity = ?", (identity,)).fetchone()
        return json.loads(row[0]) if row else None

    def yandex_coverage(self, plan, *, cropped=False):
        first, second = ("yandex-crop:", "yandex-map-crop:") if cropped else ("yandex:", "yandex-map:")
        identities = {identity for identity, in self.db.execute(
            "SELECT identity FROM frames WHERE identity LIKE ? OR identity LIKE ?", (first + "%", second + "%")
        )}
        done = dict.fromkeys(YANDEX_LAYERS, 0)
        for frame in plan:
            for layer in done:
                done[layer] += frame.yandex_identity(layer, cropped=cropped) in identities
        return done

    def usage(self):
        return directory_bytes(self.root)

    def ensure_writable(self):
        if (self.root / "retirement.json").exists():
            raise ValueError("This zone has been retired. Save a new zone to collect images again.")

    def footprint_allowance(self):
        return self.db.execute("SELECT COALESCE(SUM(length(CAST(metadata AS BLOB)) + 160), 0) + 128 FROM frames").fetchone()[0]

    def store(self, identity, body, metadata):
        size, extension = original_image(body)
        sha = hashlib.sha256(body).hexdigest()
        name = sha + extension
        path = self.images / name
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self.ensure_writable()
            if previous := self.recorded(identity):
                return "already recorded", self.root / previous["image"]
            known = self.db.execute("SELECT name FROM assets WHERE sha = ?", (sha,)).fetchone()
            record = {**metadata, "id": identity, "image": "frames/" + name, "width": size[0], "height": size[1],
                      "sha256": sha, "bytes": len(body), "recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
            serialized = json.dumps(record, ensure_ascii=False)
            record_bytes = len(serialized.encode())
            if record_bytes > 16 * 1024:
                raise ValueError("Frame metadata exceeds 16 KiB.")
            reserve = self.database_path.stat().st_size * 2 + self.footprint_allowance() + LOG_BYTES * 3 + 64 * 1024 + record_bytes * 3
            extra = 0 if path.exists() else len(body)
            if self.usage() + reserve + extra > self.limit:
                raise ValueError("The aggregate zone limit was reached, including space for the index, logs, temporary files and footprint export.")
            if path.resolve() != self.images.resolve() / name:
                raise ValueError("A frame path resolves outside the selected zone.")
            if not path.exists():
                if shutil.disk_usage(self.root).free < len(body) + 64 * MIB:
                    raise ValueError("The drive needs 64 MiB of free space beyond the next frame.")
                pending = self.images / ".satellite-survey-incoming.part"
                if pending.resolve() != pending:
                    raise ValueError("Temporary frames must stay within the selected zone.")
                try:
                    pending.write_bytes(body)
                    pending.replace(path)
                finally:
                    pending.unlink(missing_ok=True)
            self.db.execute("INSERT OR IGNORE INTO assets VALUES (?, ?, ?)", (sha, name, len(body)))
            self.db.execute("INSERT INTO frames VALUES (?, ?)", (identity, serialized))
        return "reused identical image" if known else "saved", path

    def write_footprints(self):
        target = self.root / "camera-footprints.geojson"
        pending = self.root / "camera-footprints.geojson.part"
        if pending.resolve() != pending or target.resolve() != target:
            raise ValueError("The export must stay within the zone.")
        if self.usage() + self.footprint_allowance() > self.limit:
            raise ValueError("The footprint export would exceed the aggregate zone limit.")
        with pending.open("w", encoding="utf-8", newline="\n") as file:
            file.write('{"type":"FeatureCollection","features":[\n')
            for index, (metadata,) in enumerate(self.db.execute("SELECT metadata FROM frames ORDER BY identity")):
                row = json.loads(metadata)
                shape = row.pop("footprint")
                if row["id"].startswith("yandex:"):
                    row.setdefault("capture_layer", "satellite")
                    row.setdefault("position_id", row["id"].split(":", 1)[1])
                if index:
                    file.write(",\n")
                json.dump({"type": "Feature", "geometry": shape, "properties": row}, file, ensure_ascii=False)
            file.write("\n]}\n")
        pending.replace(target)
        return target

    def export(self):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            return self.write_footprints()

    def retire(self):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            target = self.root / "retirement.json"
            pending = target.with_suffix(".json.part")
            if target.resolve() != target or pending.resolve() != pending:
                raise ValueError("The retirement report must stay within this zone.")
            if target.is_file() and json.loads(target.read_bytes()).get("status") == "retired":
                return target
            scratch = self.images / ".satellite-survey-incoming.part"
            if scratch.resolve() != scratch:
                raise ValueError("Temporary frames must stay in the selected zone.")
            scratch.unlink(missing_ok=True)
            self.write_footprints()
            originals = self.db.execute("SELECT name, bytes FROM assets").fetchall()
            for name, _ in originals:
                if not re.fullmatch(r"[a-f0-9]{64}\.(png|jpg)", name) or (self.images / name).resolve() != self.images / name:
                    raise ValueError("A managed image path did not resolve safely within this zone.")
            if self.usage() + 4096 > self.limit:
                raise ValueError("The retirement report exceeds the aggregate zone allowance.")
            report = {"status": "retiring", "recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      "footprints": "camera-footprints.geojson", "frames": self.db.execute("SELECT COUNT(*) FROM frames").fetchone()[0],
                      "original_files": len(originals), "original_bytes": sum(size for _, size in originals)}

            def save_report():
                pending.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
                pending.replace(target)

            save_report()
            for name, _ in originals:
                (self.images / name).unlink(missing_ok=True)
            report["status"] = "retired"
            report["retained_bytes_excluding_report"] = self.usage() - target.stat().st_size
            save_report()
        return target


def log_for(root):
    root.mkdir(parents=True, exist_ok=True)
    target = root / "survey.log"
    if target.resolve() != target or target.with_suffix(".log.1").resolve() != target.with_suffix(".log.1"):
        raise ValueError("The log files must stay within the selected zone.")
    handler = RotatingFileHandler(target, maxBytes=LOG_BYTES, backupCount=1, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    logger = logging.Logger("satellite-survey", logging.INFO)
    logger.addHandler(handler)
    return logger, handler


def chrome_executable():
    for variable in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        if value := os.environ.get(variable):
            candidate = Path(value) / "Google/Chrome/Application/chrome.exe"
            if candidate.is_file():
                return candidate
    if found := shutil.which("chrome"):
        return Path(found)
    raise ValueError("Google Chrome не найден в стандартных папках установки.")


def chrome_startup_error(output, returncode, label="satellite-browser"):
    records = []
    for line in output.splitlines():
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(record, dict) and record.get("label") == label:
            records.append(record)
    record = records[-1] if records else {}
    action = record.get("action")
    if action == "busy":
        return "Chrome пока не открыт. Дождитесь завершения другой защищённой задачи и повторите."
    if action == "refused":
        required_ram = record.get("required_available_mib")
        required_commit = record.get("required_commit_free_mib")
        requirements = (
            f" Для запуска нужно {required_ram} МиБ свободной ОЗУ и {required_commit} МиБ резерва."
            if required_ram and required_commit else ""
        )
        return (f"Chrome пока не открыт из-за нехватки памяти.{requirements} "
                f"Сейчас доступно {record['available_mib']} МиБ ОЗУ и {record['commit_free_mib']} МиБ резерва.")
    if action == "stopped_at_reserve":
        return "Отдельное окно Chrome остановлено из-за нехватки памяти. Откройте кадр снова."
    if action == "owner_exited":
        return "Chrome остановлен после завершения процесса, который его открыл."
    if returncode is None:
        return "Chrome не подключился за 25 секунд."
    return f"Chrome завершился до подключения. Код завершения {returncode}."


class DevTools:
    def __init__(self, url):
        from websocket import WebSocketException, create_connection
        try:
            self.connection = create_connection(url, timeout=8, suppress_origin=True)
        except (OSError, ValueError, WebSocketException):
            raise ValueError("Chrome's dedicated survey connection could not be opened.") from None
        self.counter = 0

    def request(self, method, **params):
        from websocket import WebSocketException
        self.counter += 1
        try:
            self.connection.send(json.dumps({"id": self.counter, "method": method, "params": params}))
            while True:
                message = json.loads(self.connection.recv())
                if message.get("id") == self.counter:
                    if "error" in message:
                        raise ValueError(f"Chrome could not complete {method}.")
                    return message.get("result", {})
        except (OSError, ValueError, TypeError, WebSocketException):
            raise ValueError(f"The dedicated Chrome window did not complete {method}.") from None

    def close(self):
        self.connection.close()

    def evaluate(self, expression):
        result = self.request("Runtime.evaluate", expression=expression, returnByValue=True)
        if "exceptionDetails" in result:
            raise ValueError("Chrome не смог прочитать область съёмки.")
        return result.get("result", {}).get("value")

    def screenshot(self, maximum=MAX_FRAME):
        encoded = self.request("Page.captureScreenshot", format="png", fromSurface=True,
                               captureBeyondViewport=False)["data"]
        if len(encoded) > (maximum * 4 + 2) // 3 + 4:
            raise ValueError("PNG превышает допустимый размер кадра.")
        return base64.b64decode(encoded, validate=True)


class ProviderUnavailable(ValueError):
    """The live provider rejected the page request or requires interaction."""


PAGE_STATUS = """(() => {
  const nav = performance.getEntriesByType('navigation')[0];
  const text = document.body?.innerText.trim().slice(0, 180).toLowerCase() || '';
  return {http: nav?.responseStatus || null, limited: text === 'limited',
    challenge: location.pathname.includes('captcha') ||
      !!document.querySelector('form[action*="captcha"], input[name="rep"]')};
})()"""


def check_provider(status):
    http = status.get("http")
    if status.get("challenge"):
        raise ProviderUnavailable("Яндекс запросил проверку доступа. Съёмка приостановлена.")
    if status.get("limited") or http in (401, 403, 429, 451):
        details = ", ".join(filter(None, (
            "limited" if status.get("limited") else None, f"HTTP {http}" if http else None)))
        raise ProviderUnavailable(f"Яндекс ограничил доступ к кадру ({details}).")


MAP_PREPARE = """(() => {
  if (!['yandex.ru','www.yandex.ru','yandex.com','www.yandex.com'].includes(location.hostname)
      || !location.pathname.startsWith('/maps')) return false;
  const toggle = document.querySelector('.sidebar-toggle-button');
  const sidebar = document.querySelector('.sidebar-view._shown');
  if (toggle && sidebar && toggle.getBoundingClientRect().width &&
      !toggle.dataset.surveyCollapsed) {
    toggle.dataset.surveyCollapsed = 'true';
    toggle.click();
    return true;
  }
  if (!document.getElementById('survey-map-capture')) {
    const style = document.createElement('style');
    style.id = 'survey-map-capture';
    style.textContent = `
      .search-form-view__wrapper, .sidebar-toggle-button, .map-controls,
      .map-controls-view, .top-right-menu, .map-copyrights__scale-line {
        visibility: hidden !important;
      }`;
    document.head.append(style);
  }
  return false;
})()"""


# Catalog and logo selectors come from saved Yandex pages. Read the renderer
# rectangle before the outer map container, whose insets change with the sidebar.
MAP_STATE = """(() => {
  const u = new URL(location.href);
  if (!['yandex.ru','www.yandex.ru','yandex.com','www.yandex.com'].includes(u.hostname)
      || !u.pathname.startsWith('/maps')) return null;
  const map = document.querySelector('.map-container ymaps[class$="--map"], .map-container ymaps[class$="-map"]')
    || document.querySelector('.map-container__map') || document.querySelector('.map-container');
  const rect = node => {
    const r = node.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  };
  const sidebar = document.querySelector('.sidebar-view._shown');
  const credits = [...document.querySelectorAll('.map-copyrights-block-view:not(._type_links), ' +
      '.map-copyrights__logo-layout, .copyrights-block-view__copyrights-text, .copyrights__logo-layout')]
    .filter(node => getComputedStyle(node).visibility === 'visible' && node.offsetWidth && node.offsetHeight)
    .map(node => ({rect:rect(node), text:node.innerText.trim()}));
  return { url:u.href, center:u.searchParams.get('ll'), zoom:u.searchParams.get('z'), layer:u.searchParams.get('l'),
    rect:map && rect(map), viewport:[innerWidth,innerHeight], credits,
    opaque_sidebar:sidebar ? rect(sidebar) : null,
    ready: document.readyState !== 'loading' && map?.getAttribute('aria-busy') !== 'true' &&
      !!map?.querySelector('canvas, img') };
})()"""


class FrameOutsideMap(ValueError):
    def __init__(self, camera):
        super().__init__("Запланированный участок выходит за видимую область карты.")
        self.camera = camera


def css_intersection(rect, viewport):
    x, y, width, height = rect
    left, top = max(x, 0), max(y, 0)
    return left, top, max(left, min(x + width, viewport[0])), max(top, min(y + height, viewport[1]))


def viewport_image(body, viewport, crop, credits):
    """Retain the captured view and the visible source marks beneath it."""
    from PIL import Image, ImageStat

    original_image(body)
    with Image.open(io.BytesIO(body)) as raw:
        scale_x, scale_y = raw.width / viewport[0], raw.height / viewport[1]

        def pixels(rect):
            return tuple(round(value * scale) for value, scale in zip(
                rect, (scale_x, scale_y, scale_x, scale_y)))

        window = pixels(crop)
        picture = raw.crop(window).convert("RGB")
        sample = picture.convert("L")
        sample.thumbnail((64, 64))
        if ImageStat.Stat(sample).stddev[0] < 3:
            raise ValueError("В видимой области пока нет изображения.")
        marks = {}
        for credit in credits:
            box = pixels(css_intersection(credit["rect"], viewport))
            if box[2] > box[0] and box[3] > box[1]:
                marks[box] = credit["text"]
        if not marks:
            raise ValueError("Подпись источника ещё не появилась в кадре.")
        strips = [(raw.crop(box).convert("RGB"), text) for box, text in marks.items()]
        width = max(picture.width, *(strip.width for strip, _ in strips))
        image = Image.new("RGB", (width, picture.height + sum(strip.height for strip, _ in strips)), "white")
        image.paste(picture, (0, 0))
        offset = picture.height
        for strip, _ in strips:
            image.paste(strip, (0, offset))
            offset += strip.height
        encoded = io.BytesIO()
        image.save(encoded, "PNG")
    result = encoded.getvalue()
    original_image(result)
    measured = [value / scale for value, scale in zip(window, (scale_x, scale_y, scale_x, scale_y))]
    return result, (picture.width, picture.height), measured, list(filter(None, marks.values()))


def yandex_view_layer(view):
    path = urlsplit(view.get("url", "")).path.strip("/").split("/")
    explicit = view.get("layer")
    if explicit in {"sat", "map"}:
        layer = {"sat": "satellite", "map": "map"}[explicit]
        if "sputnik" in path and layer != "satellite":
            return None
        return layer
    if explicit:
        return None
    if "sputnik" in path:
        return "satellite"
    if not set(path).intersection({"hybrid", "gibrid", "panorama"}):
        return "map"
    return None


class SurveyChrome:
    """Own a temporary, supervised Chrome profile, with access limited to the rendered map page."""

    def __init__(self, label="satellite-browser", profile_group="satellite-survey"):
        self.label, self.profile_group = label, profile_group
        self.profile = None
        self.process = None
        self.page = None
        self.session = None

    def local_url(self, target_id=None):
        if not self.profile:
            raise ValueError("Сначала откройте кадр в отдельном окне Chrome.")
        if target_id is not None and self.process and (code := self.process.poll()) is not None:
            report = Path(self.profile.name) / "startup.log"
            detail = report.read_text(encoding="utf-8", errors="replace") if report.is_file() else ""
            raise ValueError(chrome_startup_error(detail, code, self.label))
        fields = (Path(self.profile.name) / "DevToolsActivePort").read_text(encoding="ascii").splitlines()
        if len(fields) < 2:
            raise ValueError("Chrome ещё не закончил запуск.")
        port, browser = fields[:2]
        if not port.isdecimal() or not browser.startswith("/devtools/browser/"):
            raise ValueError("Chrome вернул неверный адрес подключения.")
        return f"ws://127.0.0.1:{port}" + (browser if target_id is None else "/devtools/page/" + target_id)

    def launch(self, frame, stop, layer="satellite", center=None):
        self.launch_url(frame.yandex_url_for(layer, center), stop, frame.width + 460, frame.height + 100, headless=True)

    def page_tools(self):
        url = self.local_url(self.page)
        return nullcontext(self.session) if self.session else closing(DevTools(url))

    def launch_url(self, url, stop, width, height, *, headless=False):
        if os.name != "nt":
            raise ValueError("Отдельное окно Chrome для Яндекс Карт доступно в Windows.")
        if self.process and self.process.poll() is not None:
            self.close()
        if not self.profile:
            chrome = chrome_executable()
            directory = ROOT / "local/research" / self.profile_group / "profiles"
            directory.mkdir(parents=True, exist_ok=True)
            self.profile = TemporaryDirectory(prefix="chrome-", dir=directory)
            report = Path(self.profile.name) / "startup.log"
            try:
                with report.open("wb") as output:
                    self.process = subprocess.Popen([
                        sys.executable, "-I", "-S", "-X", "utf8", str(ROOT / "tools/lab/host_budget.py"),
                        "run", self.label, "--", str(chrome), "--headless" if headless else "--new-window", "--no-first-run",
                        "--no-default-browser-check", "--remote-debugging-port=0",
                        "--remote-debugging-address=127.0.0.1", f"--user-data-dir={self.profile.name}",
                        f"--window-size={width},{height}", "about:blank",
                    ], cwd=ROOT, stdout=output, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
                deadline = time.monotonic() + 25
                while True:
                    code = self.process.poll()
                    if code is not None or time.monotonic() >= deadline:
                        detail = report.read_text(encoding="utf-8", errors="replace")
                        raise ValueError(chrome_startup_error(detail, code, self.label))
                    try:
                        self.local_url()
                        break
                    except (OSError, ValueError):
                        if stop.wait(0.2):
                            raise ValueError("Запуск Chrome остановлен.")
            except (OSError, ValueError, subprocess.SubprocessError):
                self.cancel_startup()
                raise
        with closing(DevTools(self.local_url())) as browser:
            targets = browser.request("Target.getTargets").get("targetInfos", [])
            current = next((item["targetId"] for item in targets if item["type"] == "page"
                            and (item["targetId"] == self.page or item["url"] == "about:blank")), None)
            if not current:
                current = browser.request("Target.createTarget", url="about:blank", background=headless)["targetId"]
            if self.session and self.page != current:
                self.session.close()
                self.session = None
            self.page = current
            if not self.session:
                self.session = DevTools(self.local_url(current))
            # The viewport override belongs to this DevTools session. Closing
            # the connection after navigation restores the smaller native window.
            if headless:
                self.session.request("Emulation.setDeviceMetricsOverride", width=width, height=height,
                                     deviceScaleFactor=1, mobile=False)
            response = self.session.request("Page.navigate", url=url)
            if error := response.get("errorText"):
                raise ValueError(f"Chrome не открыл указанный адрес ({error}).")
            if not headless:
                browser.request("Target.activateTarget", targetId=current)

    def cancel_startup(self):
        if self.process and self.process.poll() is None:
            # Only the private supervisor from this attempt, whose job owns the child tree.
            self.process.terminate()
            self.process.wait(timeout=5)
        self.close()

    def capture(self, frame, layer="satellite"):
        if not self.page:
            raise ValueError("Сначала откройте этот кадр в Chrome.")
        with self.page_tools() as page:
            check_provider(page.evaluate(PAGE_STATUS))
            if page.evaluate(MAP_PREPARE):
                raise ValueError("Карта перестраивается после сворачивания панели.")
            view = page.evaluate(MAP_STATE)
            if not view or not view.get("ready") or not view.get("rect") or not view.get("center"):
                raise ValueError("Карта пока загружается.")
            if float(view["zoom"] or 0) != ZOOM or yandex_view_layer(view) != layer:
                raise ValueError(f"Яндекс не открыл слой «{YANDEX_LAYERS[layer]}» в масштабе {ZOOM}.")
            camera = list(map(float, view["center"].split(",")))
            x, y = forward(*camera)
            ox, oy, width, height = view["rect"]
            anchor_x, anchor_y = ox + width / 2, oy + height / 2
            crop = tuple(value + anchor - center for value, anchor, center in zip(
                frame.pixel_bounds, (anchor_x, anchor_y, anchor_x, anchor_y), (x, y, x, y)))
            visible = css_intersection(view["rect"], view["viewport"])
            if sidebar := view.get("opaque_sidebar"):
                visible = (max(visible[0], sidebar[0] + sidebar[2]), *visible[1:])
            if crop[0] < visible[0] or crop[1] < visible[1] or crop[2] > visible[2] or crop[3] > visible[3]:
                raise FrameOutsideMap(camera)
            screenshot = page.screenshot()
            if page.evaluate(MAP_STATE) != view:
                raise ValueError("Карта изменилась во время съёмки.")
        body, (pw, ph), crop, credits = viewport_image(screenshot, view["viewport"], crop, view["credits"])
        box = tuple(value - anchor + center for value, anchor, center in zip(
            crop, (anchor_x, anchor_y, anchor_x, anchor_y), (x, y, x, y)))
        west, south, east, north = projected_bounds(box)
        step_x, step_y = (east - west) / pw, (north - south) / ph
        center = inverse((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
        metadata = {**frame_metadata(box), "provider": "Yandex Maps",
                    "source_url": view["url"],
                    "capture_layer": layer, "position_id": frame.token,
                    "center_lonlat": center, "planned_center_lonlat": frame.center,
                    "camera_center_lonlat": camera,
                    "planned_bbox": projected_bounds(frame.pixel_bounds),
                    "captured_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "map_window_px": [0, 0, pw, ph],
                    "map_window_css_px": view["rect"],
                    "crop_in_browser_css_px": crop,
                    "viewport_css_px": view["viewport"],
                    "gdal_geotransform": [west, step_x, 0, north, 0, -step_y],
                    "approx_ground_m_per_css_px": PIXEL * math.cos(math.radians(center[1])) /
                    math.sqrt(1 - ECCENTRICITY ** 2 * math.sin(math.radians(center[1])) ** 2),
                    "camera_basis": "approximate: post-layout URL center, map renderer rectangle, and integer pixel crop",
                    "attribution": "Yandex Maps and visible imagery providers",
                    "attribution_text": credits, "usage": "Local reference"}
        return body, metadata

    def close(self):
        if self.session:
            self.session.close()
            self.session = None
        if self.process and self.process.poll() is None:
            try:
                with closing(DevTools(self.local_url())) as browser:
                    browser.request("Browser.close")
            except (ValueError, OSError):
                pass
            try:
                self.process.wait(5)
            except subprocess.TimeoutExpired:
                # The private supervisor owns this browser tree through a Windows Job Object.
                self.process.terminate()
                self.process.wait(5)
        if self.profile:
            self.profile.cleanup()
        self.profile, self.process, self.page = None, None, None


    def ready_capture(self, frame, layer, stop, on_retry):
        center = None
        last_error = "Кадр карты не успел загрузиться."
        for attempt in range(2):
            if stop.is_set():
                return None
            if attempt:
                on_retry(last_error)
            try:
                self.launch(frame, stop, layer, center)
            except (OSError, ValueError):
                if stop.is_set():
                    return None
                raise
            if stop.wait(1.0):
                return None
            deadline = time.monotonic() + 12
            while not stop.is_set() and time.monotonic() < deadline:
                try:
                    return self.capture(frame, layer)
                except ProviderUnavailable:
                    raise
                except FrameOutsideMap as error:
                    target = forward(*frame.center)
                    camera = forward(*error.camera)
                    requested = forward(*(center or frame.center))
                    center = inverse(*(aim + want - got for aim, want, got in zip(requested, target, camera)))
                    last_error = str(error)
                    break
                except (ValueError, OSError) as error:
                    last_error = str(error)
                stop.wait(0.8)
        if not stop.is_set():
            raise ValueError(last_error)
        return None


def wms_endpoint(endpoint):
    url = urlsplit(endpoint.strip())
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.fragment:
        raise ValueError("Use the provider's authorized HTTPS WMS endpoint.")
    return url


def wms_bounds(frame, crs):
    if crs == "EPSG:3395":
        return projected_bounds(frame.pixel_bounds)
    left, top, right, bottom = frame.pixel_bounds
    west, south = inverse(left, bottom)
    east, north = inverse(right, top)
    if crs == "EPSG:4326":
        return west, south, east, north
    if crs == "EPSG:3857":
        return (R * math.radians(west), R * math.asinh(math.tan(math.radians(south))),
                R * math.radians(east), R * math.asinh(math.tan(math.radians(north))))
    raise ValueError("Choose a WMS CRS supported by the satellite layer.")


def wms_url(endpoint, layer, frame, crs):
    url = wms_endpoint(endpoint)
    bbox = ",".join(f"{value:.9f}" for value in wms_bounds(frame, crs))
    parameters = {"SERVICE": "WMS", "VERSION": "1.1.1", "REQUEST": "GetMap", "LAYERS": layer, "STYLES": "",
                  "FORMAT": "image/png", "SRS": crs, "BBOX": bbox, "WIDTH": frame.width, "HEIGHT": frame.height}
    extra = [(key, value) for key, value in parse_qsl(url.query, keep_blank_values=True) if key.upper() not in parameters]
    return urlunsplit((url.scheme, url.netloc, url.path, urlencode([*extra, *parameters.items()]), ""))


class WmsRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(req.full_url).netloc != wms_endpoint(newurl).netloc:
            raise ValueError("The WMS service redirected to a different origin.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class LicensedWms:
    def __init__(self, endpoint, layer, attribution, crs="EPSG:3395"):
        url = wms_endpoint(endpoint)
        if not layer.strip() or not attribution.strip():
            raise ValueError("Enter a satellite layer name and the provider's attribution.")
        self.endpoint, self.layer, self.attribution, self.crs = endpoint.strip(), layer.strip(), attribution.strip(), crs
        self.origin = f"{url.scheme}://{url.netloc}"
        self.source_key = hashlib.sha256((self.endpoint + "\n" + self.layer + "\n" + crs).encode()).hexdigest()[:16]
        self.opener = build_opener(WmsRedirect())

    def identity(self, frame):
        return f"wms:{self.source_key}:{frame.token}"

    def capture(self, frame, stop):
        try:
            request = Request(wms_url(self.endpoint, self.layer, frame, self.crs), headers={"User-Agent": APP_USER_AGENT})
            data = bytearray()
            with self.opener.open(request, timeout=12) as image:
                while block := image.read(64 * 1024):
                    if stop.is_set():
                        return None
                    data.extend(block)
                    if len(data) > MAX_FRAME:
                        raise ValueError("The WMS response exceeded the 10 MiB per-frame limit.")
        except HTTPError as error:
            raise ValueError(f"The WMS service returned HTTP {error.code}.") from None
        except (URLError, TimeoutError, OSError):
            raise ValueError("The WMS service could not be reached.") from None
        body = bytes(data)
        try:
            size, _ = original_image(body)
        except (OSError, ValueError):
            raise ValueError("The WMS service did not return a supported image. Verify the layer and its CRS support.") from None
        if size != (frame.width, frame.height):
            raise ValueError("The WMS provider returned an image with different dimensions.")
        return body, {**frame_metadata(frame.pixel_bounds), "provider": "Licensed WMS",
                      "source_origin": self.origin, "layer": self.layer, "attribution": self.attribution,
                      "coordinate_crs": self.crs, "bbox": wms_bounds(frame, self.crs),
                      "camera_basis": "WMS GetMap BBOX in " + self.crs, "center_lonlat": frame.center}


def survey_batch(provider, archive, plan, limit, stop, report):
    if not 1 <= limit <= 1_000_000:
        raise ValueError("Use a batch size of 1–1,000,000 new frames.")
    archive.ensure_writable()
    saved = 0
    for frame in plan:
        if stop.is_set() or saved >= limit:
            break
        identity = provider.identity(frame)
        if archive.recorded(identity):
            continue
        if archive.usage() >= archive.limit:
            raise ValueError("The aggregate zone limit was reached.")
        result = provider.capture(frame, stop)
        if not result or stop.is_set():
            break
        state, path = archive.store(identity, *result)
        saved += 1
        report(saved, state, frame, path)
        if saved < limit:
            stop.wait(1.25)
    return saved


def survey_yandex_batch(browser, archive, plan, stop, progress, retry):
    """Save both layers to a single resumable zone archive."""
    archive.ensure_writable()
    completed = archive.yandex_coverage(plan, cropped=True)
    progress(completed.copy(), None)
    for frame in plan:
        for layer in YANDEX_LAYERS:
            if stop.is_set():
                return completed
            identity = frame.yandex_identity(layer, cropped=True)
            if archive.recorded(identity):
                continue
            if archive.usage() >= archive.limit:
                raise ValueError("Общий лимит зоны достигнут.")
            result = browser.ready_capture(frame, layer, stop, lambda message: retry(layer, message))
            if result is None or stop.is_set():
                return completed
            _, path = archive.store(identity, *result)
            completed[layer] += 1
            progress(completed.copy(), (path, archive.recorded(identity)))
            stop.wait(1.25)
    return completed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    operations = parser.add_mutually_exclusive_group()
    operations.add_argument("--estimate", action="store_true", help="Print a plan estimate without opening Chrome.")
    operations.add_argument("--list-zones", action="store_true")
    operations.add_argument("--expand-zone", metavar="NAME", help="Add --bbox or --geojson to an existing zone.")
    operations.add_argument("--define-zone", metavar="NAME", help="Save a named area from --bbox or --geojson.")
    operations.add_argument("--export-zone", metavar="NAME")
    operations.add_argument("--retire-zone", metavar="NAME", help="Export footprints and explicitly remove this zone's original images.")
    parser.add_argument("--workspace", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--zone", help="Select a saved zone for estimation or the desktop app.")
    parser.add_argument("--bbox", help="west,south,east,north")
    parser.add_argument("--geojson", type=Path)
    parser.add_argument("--region", default=DEFAULT_REGION)
    parser.add_argument("--width", type=int, default=880)
    parser.add_argument("--height", type=int, default=500)
    parser.add_argument("--overlap", type=int, default=15)
    args = parser.parse_args()
    try:
        workspace = args.workspace.resolve()
        if args.list_zones:
            print("\n".join(zone_names(workspace)))
            return
        if args.define_zone or args.expand_zone or args.estimate:
            if args.bbox:
                polygons = box_polygon(args.bbox)
            elif args.geojson:
                polygons = read_polygons(args.geojson)
            elif args.zone:
                polygons = zone_polygons(workspace, args.zone)
            elif args.define_zone or args.expand_zone:
                raise ValueError("Define or expand a zone with --bbox or --geojson.")
            else:
                polygons = read_polygons(REGIONS, None if args.region == "all" else args.region)
            if args.expand_zone:
                print(expand_zone(workspace, args.expand_zone, polygons))
                return
            if args.define_zone:
                print(save_zone(workspace, args.define_zone, polygons))
                return
            plan = Plan(polygons, args.width, args.height, args.overlap)
            print(f"{plan.count:,} zoom-{ZOOM} positions per layer, {2 * plan.count:,} frames for both layers."
                  f" At 0.5–2 MiB each: {plan.count / 1024:,.2f}–{plan.count / 256:,.2f} GiB."
                  f" Aggregate zone cap: {ZONE_CAP:,} bytes.")
            return
        if name := (args.export_zone or args.retire_zone):
            directory = zone_directory(workspace, name)
            if not (directory / "zone.geojson").is_file() or not (directory / "survey.sqlite3").is_file():
                raise ValueError("No recorded archive for the selected zone.")
            with closing(SurveyArchive(directory)) as archive:
                print(archive.retire() if args.retire_zone else archive.export())
            return
    except (ValueError, OSError, KeyError, sqlite3.Error) as error:
        parser.exit(1, f"{error}\n")
    from satellite_survey_gui import gui
    gui(workspace, args.zone or DEFAULT_ZONE, (args.width, args.height, args.overlap))


if __name__ == "__main__":
    main()
