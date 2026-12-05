"""Index saved panorama views and collect licensed files into a local archive."""

from __future__ import annotations

import argparse
import base64
from collections import deque
from contextlib import closing, contextmanager, nullcontext
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import io
from html import unescape
from html.parser import HTMLParser
import json
import logging
from logging.handlers import RotatingFileHandler
import math
import os
from pathlib import Path
import queue
import re
import shutil
import sqlite3
import subprocess
import threading
import time
import webbrowser
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


if __package__:
    from .satellite_survey import (
        PAGE_STATUS, ProviderUnavailable, SurveyChrome, check_provider,
        css_intersection, viewport_image,
    )
else:
    from satellite_survey import (
        PAGE_STATUS, ProviderUnavailable, SurveyChrome, check_provider,
        css_intersection, viewport_image,
    )


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = ROOT / "local/screenshots/panorama-archive"
BROWSER_SCRIPT = Path(__file__).with_name("panorama-browser.cjs")
BROWSER_PROFILE = ROOT / "local/qa/panorama-archive-chrome"
MIB = 1024 * 1024
CHUNK = 64 * 1024
MAX_IMAGE_BYTES = 32 * MIB
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "SiberianKinoPanoramaArchive/1.0 (https://github.com/SiberianStranger/novosibirsk-world)"
PANO_ID = re.compile(r"\d{1,20}(?:_\d{1,20}){2,5}\Z")
LICENSE = re.compile(r"CC (?:BY(?:-SA)? [1-4]\.\d|0)|CC0|Public domain", re.IGNORECASE)


class Paused(Exception):
    pass


class ArchiveLimit(Exception):
    pass


@dataclass(frozen=True)
class Area:
    lat: float
    lon: float
    radius_m: int

    def __post_init__(self):
        if not (-90 <= self.lat <= 90 and -180 <= self.lon <= 180 and 1 <= self.radius_m <= 50_000):
            raise ValueError("Проверьте широту, долготу и радиус от 1 до 50 000 м.")

    def distance(self, lat, lon):
        north, east = math.radians(lat - self.lat), math.radians(lon - self.lon)
        a = math.sin(north / 2) ** 2 + math.cos(math.radians(self.lat)) * math.cos(math.radians(lat)) * math.sin(east / 2) ** 2
        return 12_742_000 * math.asin(math.sqrt(min(1, a)))


def stop_if_requested(stop):
    if stop.is_set():
        raise Paused()


def number(value):
    result = float(value.replace(",", ".") if isinstance(value, str) else value)
    if not math.isfinite(result):
        raise ValueError("Coordinates and angles must be finite.")
    return result


def pair(value):
    if isinstance(value, (list, tuple)) and len(value) == 2:
        try:
            return [number(v) for v in value]
        except (ValueError, TypeError):
            pass
    return None


def readable_url(value):
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        raise ValueError("Source and license links must be HTTP(S) links.")
    return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


def browser_address(value):
    value = value.strip()
    if value.startswith(("yandex.ru/", "www.yandex.ru/", "yandex.com/", "www.yandex.com/")):
        value = "https://" + value
    parts = urlsplit(value)
    if (parts.scheme not in ("https", "http") or not parts.hostname or parts.username or parts.password
            or any(character.isspace() for character in value)):
        raise ValueError("Вставьте полный адрес страницы просмотра из Chrome.")
    return value


def yandex_reference(value):
    url = urlsplit(value)
    if url.hostname not in ("yandex.ru", "www.yandex.ru", "yandex.com", "www.yandex.com") or not url.path.startswith("/maps/"):
        return None
    query = parse_qs(url.query)
    fields = ("id", "point", "direction", "span", "full")
    panorama = {key: query[f"panorama[{key}]"][0] for key in fields if f"panorama[{key}]" in query}
    shared_point = re.fullmatch(r"/maps/-/[A-Za-z0-9_-]{4,80}/?", url.path)
    if not ({"id", "point"} & panorama.keys()) and not shared_point:
        raise ValueError("Откройте конкретную панораму на Яндекс Картах и скопируйте её адрес.")
    public_keys = {"l", "ll", "z", *(f"panorama[{key}]" for key in fields)}
    public_query = url.query
    if query.keys() - public_keys:
        public_query = urlencode([(key, val) for key, val in parse_qsl(url.query) if key in public_keys])
    source = urlunsplit(("https", url.hostname, url.path, public_query, ""))
    return source, panorama


def yandex_link_record(reference):
    source, panorama = reference

    def angle_pair(key):
        return pair(panorama.get(key, "").split(","))

    point = angle_pair("point")
    if point is None or not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
        raise ValueError("В ссылке нет координат точки панорамы. В Яндекс Картах выберите «Поделиться» и скопируйте ссылку на точку.")
    lon, lat = point
    pano_id = panorama.get("id")
    direction, span = angle_pair("direction"), angle_pair("span")
    identity = json.dumps([pano_id, point, direction, span])
    return {"id": "link-yandex:" + hashlib.sha256(identity.encode()).hexdigest(),
            "provider": "Yandex Maps", "provider_pano_id": pano_id, "kind": "panorama-link",
            "title": "Яндекс Карты · панорама", "lat": lat, "lon": lon,
            "coordinate_basis": "Yandex URL panorama[point] (longitude, latitude)",
            "direction_deg": direction, "field_of_view_deg": span, "source_url": source}


PANORAMA_PREPARE = """(() => {
    if (!document.querySelector('.panorama-player-view') || document.getElementById('survey-pano-capture')) return;
    const style = document.createElement('style');
    style.id = 'survey-pano-capture';
    style.textContent = `
      .panorama-player-view__top-block, .panorama-player-view__top-controls,
      .panorama-player-view__controls, .panorama-player-view__right-controls,
      .panorama-player-view__route-back-control, .search-form-view__wrapper,
      .sidebar-toggle-button, .map-controls, .map-controls-view {
        visibility: hidden !important;
      }`;
    document.head.append(style);
})()"""


PANORAMA_STATE = """(() => {
    const rect = node => {
        if (getComputedStyle(node).visibility !== 'visible') return null;
        const r = node.getBoundingClientRect();
        return r.width && r.height ? [r.x, r.y, r.width, r.height] : null;
    };
    const scene = [...document.querySelectorAll(
        '.panorama-player-view .panorama-player canvas, .panorama-player-view__player-container canvas')]
        .map(rect).find(r => r && r[2] >= 320 && r[3] >= 240);
    const credits = [...document.querySelectorAll('.panorama-player-view__logo, ' +
        '.map-copyrights._type_copyrights-only .map-copyrights-block-view')]
        .map(node => ({rect:rect(node), text:node.innerText.trim()})).filter(mark => mark.rect);
    return {url: location.href, viewport:[innerWidth,innerHeight], bounds:scene || null, credits,
            ready: document.readyState !== 'loading'};
})()"""


def capture_yandex_viewport(browser, requested_url=None):
    if not browser.page:
        raise ValueError("Панорама ещё не открылась.")
    with browser.page_tools() as page:
        check_provider(page.evaluate(PAGE_STATUS))
        page.evaluate(PANORAMA_PREPARE)
        view = page.evaluate(PANORAMA_STATE)
        reference = yandex_reference(view["url"])
        if not reference or not view["ready"] or not view["bounds"]:
            raise ValueError("Область панорамы пока не загрузилась. Проверьте, что ссылка открывает точку съёмки.")
        row = yandex_link_record(reference)
        if requested_url:
            expected = yandex_reference(requested_url)[1]
            expected_id = expected.get("id")
            if expected_id and row["provider_pano_id"] != expected_id:
                raise ValueError("Открылась другая панорама. Проверьте адрес в Chrome.")
            if not expected_id and "point" in expected:
                lon, lat = pair(expected["point"].split(",")) or (None, None)
                if lon is None or abs(lon - row["lon"]) > .0001 or abs(lat - row["lat"]) > .0001:
                    raise ValueError("Открылась панорама в другой точке. Проверьте адрес.")
            row["requested_source_url"] = requested_url
        image = page.screenshot(MAX_IMAGE_BYTES)
        if page.evaluate(PANORAMA_STATE) != view:
            raise ValueError("Панорама изменилась во время съёмки. Повторите проверку кадра.")
    from PIL import Image

    crop = css_intersection(view["bounds"], view["viewport"])
    image, (view_width, view_height), measured, credits = viewport_image(
        image, view["viewport"], crop, view["credits"])
    with Image.open(io.BytesIO(image)) as png:
        width, height = png.size
    row.update(
        id="yandex-viewport:" + hashlib.sha256(image).hexdigest() + ":" + row["id"].removeprefix("link-yandex:"),
        kind="panorama-viewport", projection="perspective", width=width, height=height,
        viewport=view["viewport"], view_bounds_css_px=measured, view_window_px=[0, 0, view_width, view_height],
        author="Yandex Maps and visible providers", attribution_text=credits,
        captured_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )
    return row, image


def load_yandex_preview(url, stop, report):
    with closing(SurveyChrome("panorama-viewport", "panorama-archive")) as browser:
        report("Загружаю панораму Яндекса…")
        try:
            browser.launch_url(url, stop, 1100, 720, headless=True)
        except (OSError, ValueError):
            stop_if_requested(stop)
            raise
        deadline = time.monotonic() + 20
        last_error = "Панорама не загрузилась за 20 секунд."
        while not stop.wait(0.8) and time.monotonic() < deadline:
            try:
                return capture_yandex_viewport(browser, url)
            except ProviderUnavailable:
                raise
            except (OSError, ValueError) as error:
                last_error = str(error)
        stop_if_requested(stop)
        raise ValueError(last_error)


def save_yandex_viewport(output, maximum_mib, row, image, stop):
    if not 1 <= maximum_mib <= 102_400:
        raise ValueError("Укажите лимит от 1 до 102 400 МиБ.")
    with closing(Archive(output, maximum_mib * MIB)) as archive:
        result = archive.save(row, lambda: io.BytesIO(image), stop)
        archive.export()
    return result


@contextmanager
def panorama_log(output):
    output.mkdir(parents=True, exist_ok=True)
    logger = logging.Logger("panorama-archive", logging.INFO)
    handler = RotatingFileHandler(output / "archive.log", maxBytes=MIB, backupCount=2, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    logger.addHandler(handler)
    try:
        yield logger
    finally:
        handler.close()


def image_suffix(header):
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    return None


class CaptureParser(HTMLParser):
    """Read JSON blocks from an already saved page without executing its scripts."""

    def __init__(self):
        super().__init__()
        self.in_json = False
        self.documents = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.in_json = dict(attrs).get("type") == "application/json"

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_json = False

    def handle_data(self, data):
        if self.in_json:
            try:
                document = json.loads(data)
            except ValueError:
                return
            if isinstance(document, dict):
                self.documents.append(document)


def bounded_read(path, limit):
    with path.open("rb") as source:
        data = source.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"Input exceeds {limit // MIB} MiB.")
    return data


def inspect_capture(path):
    page = bounded_read(path, 8 * MIB)
    parser = CaptureParser()
    parser.feed(page.decode("utf-8-sig"))
    sha = hashlib.sha256(page).hexdigest()
    companions = path.with_name(path.stem + "_files")
    sidecars = {"files": 0, "bytes": 0, "raster_candidates": 0}
    if companions.is_dir():
        for attachment in companions.iterdir():
            if not attachment.is_file() or attachment.is_symlink():
                continue
            if sidecars["files"] >= 10_000:
                raise ValueError("Capture sidecar folder contains more than 10,000 files.")
            sidecars["files"] += 1
            sidecars["bytes"] += attachment.stat().st_size
            with attachment.open("rb") as source:
                sidecars["raster_candidates"] += image_suffix(source.read(12)) is not None
    rows = []
    for document in parser.documents:
        query = document.get("config", {}).get("query", {}).get("panorama", {})
        pano_id = query.get("id") if isinstance(query, dict) else None
        pano_id = pano_id if isinstance(pano_id, str) and PANO_ID.fullmatch(pano_id) else None
        stack = document.get("stack", [])
        for entry in stack if isinstance(stack, list) else []:
            current = entry.get("currentPanorama") if isinstance(entry, dict) else None
            if not isinstance(current, dict) or not (point := pair(current.get("point"))):
                continue
            lon, lat = point
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                continue
            url_params = {"l": "stv", "ll": f"{lon:.7f},{lat:.7f}", "panorama[point]": f"{lon:.7f},{lat:.7f}"}
            direction = pair(current.get("direction"))
            if direction:
                url_params["panorama[direction]"] = ",".join(map(str, direction))
            span = pair(current.get("span"))
            if span:
                url_params["panorama[span]"] = ",".join(map(str, span))
            if pano_id:
                url_params["panorama[id]"] = pano_id
            versions = current.get("historicalPanoramas")
            rows.append({"id": "saved-yandex:" + sha + f":{len(rows)}", "provider": "Yandex Maps",
                         "kind": "saved-view-metadata", "title": "Yandex Maps saved panorama view",
                         "lat": lat, "lon": lon, "direction_deg": direction,
                         "field_of_view_deg": span, "aerial": current.get("isAir") is True,
                         "historical_entries": len(versions) if isinstance(versions, (dict, list)) else None,
                         "provider_pano_id": pano_id, "capture_html_sha256": sha, "capture_sidecars": sidecars,
                         "source_url": "https://yandex.ru/maps/65/novosibirsk/?" + urlencode(url_params)})
    return rows


class Archive:
    def __init__(self, root, maximum_bytes):
        self.root, self.maximum_bytes = root, maximum_bytes
        root.mkdir(parents=True, exist_ok=True)
        self.images = root / "images"
        self.images.mkdir(exist_ok=True)
        self.db = sqlite3.connect(root / "index.sqlite3", timeout=2)
        self.db.execute("CREATE TABLE IF NOT EXISTS observations (id TEXT PRIMARY KEY, metadata TEXT NOT NULL)")

    def close(self):
        self.db.close()

    def contains(self, identity):
        raw = self.db.execute("SELECT metadata FROM observations WHERE id = ?", (identity,)).fetchone()
        if raw is None:
            return False
        row = json.loads(raw[0])
        if "image" not in row:
            return True
        file = self.images / Path(row["image"]).name
        return file.is_file() and file.stat().st_size == row["bytes"]

    def total_bytes(self):
        return sum(path.stat().st_size for path in self.images.iterdir() if path.is_file() and path.suffix != ".part")

    def save(self, row, opener, stop):
        identity = row["id"]
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if self.contains(identity):
                return "already archived"
            stop_if_requested(stop)
            if opener is not None:
                scratch = self.images / ".panorama-archive-incoming.part"
                scratch.unlink(missing_ok=True)
                if (available := self.maximum_bytes - self.total_bytes()) <= 0:
                    raise ArchiveLimit("Image storage limit reached. Raise the limit or choose a new archive.")
                disk_budget = shutil.disk_usage(self.root).free - 64 * MIB
                if disk_budget <= 0:
                    raise ArchiveLimit("Less than 64 MiB remains free on the archive drive.")
                limit = min(available, disk_budget, MAX_IMAGE_BYTES)
                if row.get("source_bytes", 0) > limit:
                    raise ArchiveLimit("Image exceeds the remaining storage or per-file limit.")
                digest = hashlib.sha256()
                try:
                    with opener() as source, scratch.open("wb") as destination:
                        header = source.read(12)
                        suffix = image_suffix(header)
                        if suffix is None:
                            raise ValueError("Input is not a supported JPEG, PNG, or WebP image.")
                        written = 0
                        block = header
                        while block:
                            stop_if_requested(stop)
                            written += len(block)
                            if written > limit:
                                raise ArchiveLimit("Image exceeds the remaining storage or per-file limit.")
                            digest.update(block)
                            destination.write(block)
                            block = source.read(CHUNK)
                    if "source_bytes" in row and row["source_bytes"] != written:
                        raise ValueError("The image byte count changed. Check the source and resume.")
                    sha = digest.hexdigest()
                    target = self.images / (sha + suffix)
                    scratch.replace(target)
                    row.update(image=f"images/{target.name}", sha256=sha, bytes=written)
                finally:
                    scratch.unlink(missing_ok=True)
            self.db.execute("INSERT OR REPLACE INTO observations VALUES (?, ?)", (identity, json.dumps(row, ensure_ascii=False)))
        return "archived" if opener is not None else "indexed metadata"

    def count(self):
        return self.db.execute("SELECT COUNT(*) FROM observations").fetchone()[0]

    def export(self):
        target = self.root / "manifest.jsonl"
        scratch = self.root / "manifest.jsonl.part"
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            with scratch.open("w", encoding="utf-8", newline="\n") as stream:
                for (metadata,) in self.db.execute("SELECT metadata FROM observations ORDER BY id"):
                    stream.write(metadata + "\n")
            scratch.replace(target)


def local_jobs(path):
    data = json.loads(bounded_read(path, 4 * MIB))
    if not isinstance(data, list):
        raise ValueError("Local manifest must be a JSON list of observations.")
    for entry in data:
        relative = Path(entry["file"])
        folder = path.parent.resolve()
        file = (folder / relative).resolve()
        if relative.is_absolute() or not file.is_relative_to(folder):
            raise ValueError("Image paths must stay in the local manifest folder.")
        lat, lon = number(entry["lat"]), number(entry["lon"])
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("A manifest item has invalid coordinates.")
        rights = str(entry["license"]).strip()
        if not rights:
            raise ValueError("Provide the license or owner permission for each local file.")
        allowed = ("author", "date", "direction_deg", "kind", "title")
        row = {key: entry[key] for key in allowed if key in entry}
        info = file.stat()
        row.update(lat=lat, lon=lon, provider="Local manifest", license=rights, source_bytes=info.st_size,
                   source_url=readable_url(entry["source_url"]) if entry.get("source_url") else None)
        basis = [row, relative.as_posix(), info.st_size, info.st_mtime_ns]
        row["id"] = "local:" + hashlib.sha256(json.dumps(basis, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        yield row, lambda f=file: f.open("rb")


def browser_command(url, mode):
    node = shutil.which("node")
    if not node:
        raise ValueError("Для съёмки установите Node.js и Chrome.")
    return [node, str(BROWSER_SCRIPT), url, str(BROWSER_PROFILE), mode]


class Viewer:
    def __init__(self, url):
        self.url = url

    def __enter__(self):
        self.process = subprocess.Popen(browser_command(self.url, "capture"), stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return self

    def __exit__(self, *exc):
        self.process.stdin.close()
        try:
            self.process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            self.process.wait(timeout=8)
        finally:
            self.process.stdout.close()

    def read(self, url, capture=False):
        self.process.stdin.write(json.dumps({"url": url, "capture": capture}) + "\n")
        self.process.stdin.flush()
        while True:
            line = self.process.stdout.readline(4 * MIB)
            try:
                result = json.loads(line)
            except ValueError:
                detail = line.strip()
                if detail.startswith(("Playwright is missing", "Не удалось запустить")):
                    raise ValueError(detail) from None
                raise ValueError("Chrome не ответил. Проверьте лимит памяти и закройте отдельное окно Chrome.") from None
            if result.get("label") == "panorama" and "action" in result:
                action = result["action"]
                if action in ("started", "running"):
                    continue
                if action in ("refused", "stopped_at_reserve"):
                    raise ValueError("Запуск Chrome остановлен по лимиту памяти.")
                if action == "busy":
                    raise ValueError("Дождитесь завершения другой ресурсоёмкой задачи и повторите запуск.")
                raise ValueError("Задача Chrome остановлена. Проверьте журнал памяти.")
            if result.get("error"):
                raise ValueError(result["error"])
            return result


def browser_pose(view):
    required = ("panoramaId", "date", "license", "attribution")
    if any(not isinstance(view.get(field), str) or not view[field].strip() for field in required):
        raise ValueError("На странице не указаны идентификатор, дата, лицензия или автор кадра.")
    if view.get("projection") != "perspective":
        raise ValueError("Для кадра нужна перспективная проекция.")
    lat, lon = number(view.get("lat")), number(view.get("lon"))
    bearing, pitch = number(view.get("heading")), number(view.get("pitch"))
    horizontal = number(view.get("horizontalFov"))
    vertical = number(view.get("verticalFov"))
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and 0 <= bearing < 360 and -90 <= pitch <= 90
            and 0 < horizontal < 180 and 0 < vertical < 180):
        raise ValueError("Проверьте координаты, направление и углы обзора на странице.")
    return lat, lon, bearing, pitch, horizontal, vertical


def horizontal_coverage(intervals):
    ranges = []
    for heading, fov in intervals:
        start = (heading - fov / 2) % 360
        end = start + fov
        ranges.append((start, min(end, 360)))
        if end > 360:
            ranges.append((0, end - 360))
    covered, previous = 0, 0
    for start, end in sorted(ranges):
        covered += max(0, end - max(start, previous))
        previous = max(previous, end)
    return round(covered, 3)


def browser_archive(source, archive, area, limit, stop, report):
    nodes = deque([source])
    visited, links_seen = set(), {source}
    scanned = total_frames = incomplete = 0
    links_truncated = False
    origin = urlsplit(source).netloc
    with Viewer(source) as viewer:
        while nodes and scanned < limit:
            stop_if_requested(stop)
            node_url = nodes.popleft()
            node = viewer.read(node_url)
            lat, lon, *_ = browser_pose(node)
            identity = (node["panoramaId"], node["date"])
            if identity in visited:
                continue
            visited.add(identity)
            if (distance := area.distance(lat, lon)) > area.radius_m:
                report(f"Точка за пределами радиуса · {distance:.0f} м")
                continue
            scanned += 1
            links_truncated |= len(node["neighbors"]) > 24
            for link in node["neighbors"][:24]:
                if link not in links_seen and len(links_seen) < limit * 24 + 1:
                    links_seen.add(link)
                    nodes.append(link)
            coverage, directions = [], set()
            for index, frame_url in enumerate(dict.fromkeys([node["url"], *node["frames"]][:24]), 1):
                stop_if_requested(stop)
                frame = node if frame_url == node["url"] else viewer.read(frame_url)
                pose = browser_pose(frame)
                if (frame["panoramaId"], frame["date"], *pose[:2]) != (*identity, lat, lon):
                    raise ValueError("Ссылка на направление открыла другую точку.")
                _, _, heading, pitch, hfov, vfov = pose
                direction = (heading, pitch, hfov, vfov)
                if direction in directions:
                    continue
                directions.add(direction)
                key = json.dumps([origin, *identity, *direction], ensure_ascii=False)
                row = {"id": "browser:" + hashlib.sha256(key.encode()).hexdigest(),
                       "provider": origin, "provider_pano_id": identity[0],
                       "kind": "directional browser frame", "projection": "perspective",
                       "lat": lat, "lon": lon, "date": identity[1], "direction_deg": [heading, pitch],
                       "field_of_view_deg": [hfov, vfov], "distance_m": round(distance, 2),
                       "source_url": frame["url"], "license": frame["license"], "author": frame["attribution"],
                       "viewport": [1100, 720]}
                already = archive.contains(row["id"])
                if not already:
                    if archive.total_bytes() >= archive.maximum_bytes:
                        raise ArchiveLimit("Достигнут лимит папки с кадрами.")
                    ready = viewer.read(frame["url"], capture=True)
                    if (ready["panoramaId"], ready["date"], browser_pose(ready)) != (*identity, pose):
                        raise ValueError("Положение камеры изменилось до сохранения кадра.")
                    encoded = ready.get("image")
                    if not encoded:
                        raise ValueError("Chrome не вернул изображение.")
                    row["view_bounds_css_px"] = ready.get("bounds")
                    row["captured_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
                    image = base64.b64decode(encoded, validate=True)
                    archive.save(row, lambda: io.BytesIO(image), stop)
                total_frames += 1
                if abs(pitch) < 0.01:
                    coverage.append((heading, hfov))
                report(f"{scanned}/{limit} · кадр {index} · {heading:g}° · " +
                       ("уже в архиве" if already else "сохранён"))
            degrees = horizontal_coverage(coverage)
            incomplete += degrees < 359.99
            report(f"Точка {scanned} · охват по горизонту {degrees:g}° из 360°")
    if not total_frames:
        return "Нет кадров"
    if incomplete:
        return "Частично · остались пропуски по направлениям"
    if nodes or links_truncated:
        return "Предел точек · обход можно продолжить с большим лимитом"
    return "Готово"


def commons_url(url):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc not in {"commons.wikimedia.org", "upload.wikimedia.org"}:
        raise ValueError("Unexpected Wikimedia network endpoint.")
    if parts.path != "/w/api.php" and not parts.path.startswith("/wikipedia/commons/"):
        raise ValueError("Unexpected Wikimedia request path.")
    return url


class CommonsRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, commons_url(newurl))


class Commons:
    def __init__(self, stop):
        self.stop = stop
        self.opener = build_opener(CommonsRedirect())
        self.next_request = 0.0

    def open(self, url):
        self.stop.wait(max(0, self.next_request - time.monotonic()))
        stop_if_requested(self.stop)
        self.next_request = time.monotonic() + 1.0
        try:
            return self.opener.open(Request(commons_url(url), headers={"User-Agent": USER_AGENT}), timeout=12)
        except HTTPError as error:
            raise ValueError(f"Wikimedia HTTP {error.code}. Resume after service access recovers.") from None
        except URLError:
            raise ValueError("Wikimedia could not be reached. Check the connection and resume.") from None

    def query(self, **params):
        params.update(action="query", format="json", formatversion=2, maxlag=5)
        with self.open(COMMONS_API + "?" + urlencode(params)) as response:
            body = response.read(4 * MIB + 1)
        if len(body) > 4 * MIB:
            raise ValueError("Wikimedia metadata exceeded the input limit.")
        result = json.loads(body)
        if result.get("error"):
            raise ValueError("Wikimedia could not complete the search. Resume after service access recovers.")
        return result

    def jobs(self, area, limit, progress, title=None):
        if area.radius_m > 10_000:
            raise ValueError("Wikimedia radius must be 10,000 metres or less.")
        found = self.query(list="geosearch", gscoord=f"{area.lat}|{area.lon}", gsradius=area.radius_m,
                           gslimit=limit, gsnamespace=6, gsprimary="all").get("query", {}).get("geosearch", [])
        progress(f"В Wikimedia найдено файлов поблизости · {len(found)} из {limit}.")
        if title:
            found = [item for item in found if item["title"] == title]
            if not found:
                raise ValueError("The requested Commons title was absent from the current search results.")
        for start in range(0, len(found), 16):
            candidates = {int(p["pageid"]): p for p in found[start:start + 16]}
            reply = self.query(pageids="|".join(map(str, candidates)), prop="imageinfo",
                               iiprop="url|mime|size|sha1|extmetadata",
                               iiextmetadatafilter="Artist|Credit|LicenseShortName|LicenseUrl|DateTimeOriginal|Categories")
            for page in reply.get("query", {}).get("pages", []):
                for info in page.get("imageinfo", [])[:1]:
                    mime = info.get("mime")
                    if mime not in {"image/jpeg", "image/png", "image/webp"} or info.get("size", 0) > MAX_IMAGE_BYTES:
                        continue
                    def meta(key):
                        text = info.get("extmetadata", {}).get(key, {}).get("value", "")
                        return " ".join(unescape(re.sub(r"<[^>]*>", " ", text)).split())
                    license_name, artist = meta("LicenseShortName"), meta("Artist")
                    if not LICENSE.fullmatch(license_name) or (license_name.lower().startswith("cc by") and not artist):
                        continue
                    categories = meta("Categories").lower()
                    sphere = any(label in categories for label in ("equirectangular", "photospheres", "360° panoramas"))
                    if not sphere and info["width"] < 2.4 * info["height"]:
                        continue
                    located = candidates[page["pageid"]]
                    row = {"id": f"commons:{page['pageid']}:{info['sha1']}", "provider": "Wikimedia Commons",
                           "kind": "labeled spherical panorama" if sphere else "wide-format candidate",
                           "title": page["title"], "lat": located["lat"], "lon": located["lon"],
                           "coordinate_basis": "Commons GeoData location", "source_url": readable_url(info["descriptionurl"]),
                           "license": license_name,
                           "license_url": readable_url("https:" + url if url.startswith("//") else url) if (url := meta("LicenseUrl")) else None,
                           "author": artist, "credit": meta("Credit"), "date": meta("DateTimeOriginal"),
                           "width": info["width"], "height": info["height"], "source_bytes": info["size"]}
                    yield row, lambda image=info["url"]: self.open(image)


def archive_job(mode, source, output, area, maximum_mib, limit, stop, progress):
    if mode not in MODES.values():
        raise ValueError("Choose a supported archive source.")
    if not 1 <= maximum_mib <= 102_400 or not 1 <= limit <= 500:
        raise ValueError("Укажите лимит от 1 до 102 400 МиБ и от 1 до 500 точек.")
    reference = None
    if mode == MODES["browser"]:
        source = browser_address(source)
        reference = yandex_reference(source)
    output.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("panorama-archive")
    handler = RotatingFileHandler(output / "archive.log", maxBytes=MIB, backupCount=2, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

    def report(message):
        message = " ".join(message.splitlines())
        logger.info(message)
        progress(message)

    try:
        with closing(Archive(output, maximum_mib * MIB)) as archive:
            report(f"{mode} · радиус {area.radius_m} м · {area.lat:.6f}, {area.lon:.6f}")
            if mode == MODES["browser"] and reference is None:
                try:
                    state = browser_archive(source, archive, area, limit, stop, report)
                except Paused:
                    state = "Приостановлено"
                except ArchiveLimit as error:
                    state = f"Лимит · {error}"
                finally:
                    archive.export()
                report(f"{state} · {archive.total_bytes() / MIB:.2f} МиБ изображений в архиве")
                return state
            if reference:
                try:
                    row, image = load_yandex_preview(reference[0], stop, report)
                    archive.save(row, lambda: io.BytesIO(image), stop)
                except Paused:
                    state = "Приостановлено"
                except ProviderUnavailable as error:
                    state = "Источник недоступен"
                    report(str(error))
                except ArchiveLimit as error:
                    state = f"Лимит · {error}"
                else:
                    state = "Готово"
                archive.export()
                report(f"{state} · {archive.total_bytes() / MIB:.2f} МиБ изображений в архиве")
                return state
            if mode == MODES["capture"]:
                results = inspect_capture(source)
                report(f"Записей в HTML · {len(results)}. Сохраняются координаты и ссылка.")
                jobs = ((row, None) for row in results)
            elif mode == MODES["local"]:
                jobs = local_jobs(source)
            else:
                jobs = Commons(stop).jobs(area, limit, report, source)
            selected = 0
            images = 0
            try:
                for row, opener in jobs:
                    stop_if_requested(stop)
                    distance = area.distance(row["lat"], row["lon"])
                    if distance > area.radius_m:
                        report(f"За пределами радиуса · {row.get('title', row['id'])} · {distance:.0f} м")
                        continue
                    if selected >= limit:
                        report(f"Достигнут предел записей · {limit}.")
                        break
                    selected += 1
                    row["distance_m"] = round(distance, 2)
                    result = archive.save(row, opener, stop)
                    images += opener is not None
                    action = {"archived": "сохранено", "already archived": "уже в архиве",
                              "indexed metadata": "метаданные сохранены"}[result]
                    report(f"{selected}/{limit} · {action} · {row.get('title', row['id'])} · {distance:.0f} м")
            except Paused:
                state = "Приостановлено"
            except ArchiveLimit as error:
                state = f"Лимит · {error}"
            else:
                state = "Готово" if images else "Только метаданные" if selected else "Нет кадров"
            finally:
                archive.export()
            report(f"{state} · {archive.count()} записей в архиве · {archive.total_bytes() / MIB:.2f} МиБ изображений")
            return state
    except (ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
        report(f"Ошибка · {error}")
        raise
    finally:
        logger.removeHandler(handler)
        handler.close()


MODES = {"browser": "Панорама по ссылке", "commons": "Wikimedia Commons",
         "capture": "Сведения из HTML", "local": "Импорт по списку"}


def default_capture():
    downloads = Path.home() / "Downloads"
    return next(downloads.glob("Карта Новосибирска с улицами и номерами домов*Карты.html"), None)


def graphical_app():
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    window = tk.Tk()
    window.title("Архив панорам")
    window.geometry("745x500")
    window.minsize(680, 470)
    frame = ttk.Frame(window, padding=16)
    frame.grid(sticky="nsew")
    window.rowconfigure(0, weight=1)
    window.columnconfigure(0, weight=1)
    frame.columnconfigure(1, weight=1)
    frame.rowconfigure(11, weight=1)
    capture = default_capture()
    selected = tk.StringVar(value=MODES["browser"])
    path = tk.StringVar()
    browser_url = ""
    output = tk.StringVar(value=str(DEFAULT_OUTPUT))
    lat, lon = tk.StringVar(value="55.0301"), tk.StringVar(value="82.9208")
    radius, budget, limit = tk.StringVar(value="1500"), tk.StringVar(value="512"), tk.StringVar(value="5")
    status = tk.StringVar()
    events = queue.SimpleQueue()
    stop = threading.Event()
    worker = None
    closing_window = False

    def browse_file():
        filter_type = ("Сохранённая страница", "*.html *.htm") if selected.get() == MODES["capture"] else ("Список файлов", "*.json")
        if filename := filedialog.askopenfilename(filetypes=[filter_type], parent=window):
            path.set(filename)

    def browse_output():
        if directory := filedialog.askdirectory(parent=window):
            output.set(directory)

    def choose_mode(_event=None):
        nonlocal browser_url
        current = selected.get()
        if path.get().strip().startswith(("https://", "http://", "yandex.", "www.yandex.")):
            browser_url = path.get()
        source_entry.configure(state="normal" if current != MODES["commons"] else "disabled")
        source_button.configure(
            text="Вставить" if current == MODES["browser"] else "Выбрать…",
            command=paste_address if current == MODES["browser"] else browse_file,
            state="disabled" if current == MODES["commons"] else "normal",
        )
        start_button.configure(text="Показать кадр" if current == MODES["browser"] else "Начать")
        if current == MODES["browser"]:
            geometry.grid_remove()
        else:
            geometry.grid()
        path.set(browser_url if current == MODES["browser"] else str(capture) if current == MODES["capture"] and capture else "")
        status.set({
            MODES["browser"]: "Вставьте ссылку на открытую панораму Яндекса и нажмите «Показать кадр».",
            MODES["commons"]: "Файлы с открытой лицензией в заданном радиусе.",
            MODES["capture"]: "Из HTML сохраняются координаты и ссылки. Для снимка выберите «Панорама по ссылке».",
            MODES["local"]: "Выберите список файлов с данными об авторах и лицензиях.",
        }[current])

    ttk.Label(frame, text="Архив панорам", font=("Segoe UI", 18, "bold")).grid(row=0, columnspan=3, sticky="w", pady=(0, 8))
    ttk.Label(frame, text="Источник").grid(row=1, column=0, sticky="w", padx=(0, 12))
    source_mode = ttk.Combobox(frame, values=list(MODES.values()), state="readonly", textvariable=selected)
    source_mode.grid(row=1, column=1, sticky="ew", pady=3)
    source_mode.bind("<<ComboboxSelected>>", choose_mode)

    def file_row(row, label, variable, browse):
        ttk.Label(frame, text=label).grid(row=row, column=0, sticky="w", padx=(0, 12))
        entry = ttk.Entry(frame, textvariable=variable)
        entry.grid(row=row, column=1, sticky="ew", pady=3)
        button = ttk.Button(frame, text="Выбрать…", command=browse)
        button.grid(row=row, column=2, padx=(8, 0))
        return entry, button

    def paste_address():
        try:
            value = window.clipboard_get()
        except tk.TclError:
            status.set("В буфере обмена нет текста.")
            return
        path.set(value.strip())
        source_entry.focus_set()
        source_entry.icursor("end")
        try:
            address = browser_address(path.get())
            reference = yandex_reference(address)
        except ValueError as error:
            status.set(str(error))
        else:
            status.set(
                "Нажмите «Показать кадр»." if reference else "Нажмите «Начать съёмку»."
            )
            start_button.configure(text="Показать кадр" if reference else "Начать съёмку")

    def paste_shortcut(event):
        # Windows virtual key 86 is the physical V key across keyboard layouts.
        if selected.get() == MODES["browser"] and (
            event.keysym.lower() in {"v", "cyrillic_em"} or (os.name == "nt" and event.keycode == 86)
        ):
            paste_address()
            return "break"

    def source_menu(event):
        if selected.get() != MODES["browser"]:
            return
        source_entry.focus_set()
        menu.tk_popup(event.x_root, event.y_root)

    source_entry, source_button = file_row(2, "Адрес или файл", path, browse_file)
    source_entry.bind("<Control-KeyPress>", paste_shortcut)
    def paste_event(_event):
        if selected.get() == MODES["browser"]:
            paste_address()
            return "break"

    source_entry.bind("<<Paste>>", paste_event)
    menu = tk.Menu(source_entry, tearoff=False)
    menu.add_command(label="Вставить", command=paste_address)
    source_entry.bind("<Button-3>", source_menu)
    file_row(3, "Папка архива", output, browse_output)
    geometry = ttk.Frame(frame)
    geometry.grid(row=4, columnspan=3, sticky="ew", pady=8)
    for column, (label, variable, width) in enumerate((
        ("Широта", lat, 12), ("Долгота", lon, 12), ("Радиус, м", radius, 8),
        ("Объём, МиБ", budget, 8), ("Число точек", limit, 8),
    )):
        ttk.Label(geometry, text=label).grid(row=0, column=column, sticky="w", padx=(0, 13))
        ttk.Entry(geometry, width=width, textvariable=variable).grid(row=1, column=column, sticky="w", padx=(0, 13))
    bar = ttk.Progressbar(frame, mode="determinate", maximum=100)
    bar.grid(row=7, columnspan=3, sticky="ew", pady=(12, 4))
    ttk.Label(frame, textvariable=status, wraplength=690).grid(row=8, columnspan=3, sticky="w", pady=(0, 8))
    log = tk.Text(frame, height=8, wrap="word", state="disabled", font=("Consolas", 10))
    log.grid(row=11, columnspan=2, sticky="nsew")
    scrollbar = ttk.Scrollbar(frame, orient="vertical", command=log.yview)
    scrollbar.grid(row=11, column=2, sticky="ns")
    log.configure(yscrollcommand=scrollbar.set)

    def run_task(task, initial="Запуск…", logged_output=None):
        nonlocal worker
        if worker is not None:
            return
        stop.clear()
        start_button.configure(state="disabled")
        pause_button.configure(state="normal")
        source_mode.configure(state="disabled")
        status.set(initial)
        bar.configure(value=0)

        def run():
            try:
                with (panorama_log(logged_output) if logged_output else nullcontext()) as logger:
                    def report(message):
                        if logger:
                            logger.info(message)
                        events.put(("message", message))

                    try:
                        task(report)
                    except Paused:
                        report("Съёмка на паузе.")
                    except ProviderUnavailable as error:
                        report(f"{error} Кадр не сохранён.")
                    except (ArchiveLimit, ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
                        report(f"Ошибка. {error}")
            except OSError as error:
                events.put(("message", f"Не удалось открыть папку архива. {error}"))
            finally:
                events.put(("done", None))

        worker = threading.Thread(target=run, name="panorama-archive")
        worker.start()

    def show_preview(directory, maximum_mib, row, body):
        from PIL import Image, ImageTk

        preview = tk.Toplevel(window)
        preview.title("Предпросмотр панорамы")
        preview.transient(window)
        with Image.open(io.BytesIO(body)) as image:
            image.thumbnail((min(900, window.winfo_screenwidth() - 60),
                             min(600, window.winfo_screenheight() - 140)))
            photo = ImageTk.PhotoImage(image, master=preview)
        thumbnail = ttk.Label(preview, image=photo)
        thumbnail.image = photo
        thumbnail.pack(padx=10, pady=10)
        ttk.Label(preview, text=f"Яндекс Карты · {row['lat']:.7f}, {row['lon']:.7f} · {row['width']} × {row['height']}").pack()

        def save():
            def store(report):
                result = save_yandex_viewport(directory, maximum_mib, row, body, stop)
                report("Кадр уже в архиве." if result == "already archived" else "Кадр панорамы сохранён.")
            preview.destroy()
            run_task(store, "Сохраняю кадр…", directory)

        ttk.Button(preview, text="Сохранить кадр", command=save).pack(pady=10)
        preview.grab_set()

    def launch():
        try:
            maximum_mib = int(budget.get())
            if not 1 <= maximum_mib <= 102_400:
                raise ValueError("Укажите лимит от 1 до 102 400 МиБ.")
            mode = selected.get()
            if not output.get().strip():
                raise ValueError("Выберите папку архива.")
            directory = Path(output.get()).expanduser().resolve()
            source = None
            if mode == MODES["browser"]:
                source = browser_address(path.get())
                if reference := yandex_reference(source):
                    def capture_frame(report):
                        row, image = load_yandex_preview(reference[0], stop, report)
                        stop_if_requested(stop)
                        events.put(("preview", (directory, maximum_mib, row, image)))

                    run_task(capture_frame, "Открываю панораму…", directory)
                    return
            elif mode != MODES["commons"]:
                source = Path(path.get()).expanduser()
                if not source.is_file():
                    raise ValueError("Выберите существующий файл.")
            area = Area(number(lat.get()), number(lon.get()), int(radius.get()))
            candidates = int(limit.get())
        except (ValueError, OSError) as error:
            messagebox.showerror("Архив панорам", str(error), parent=window)
            if selected.get() == MODES["browser"]:
                source_entry.focus_set()
            return

        run_task(lambda report: archive_job(mode, source, directory, area, maximum_mib, candidates, stop, report))

    def request_pause():
        stop.set()
        pause_button.configure(state="disabled")
        status.set("Остановка после текущего кадра…")

    def close_window():
        nonlocal closing_window
        if worker and worker.is_alive():
            closing_window = True
            request_pause()
        else:
            shutdown()

    def shutdown():
        window.after_cancel(poll_event)
        window.destroy()

    def read_events():
        nonlocal worker, poll_event
        while not events.empty():
            event, text = events.get()
            if event == "done":
                worker = None
                if closing_window:
                    shutdown()
                    return
                start_button.configure(state="normal")
                source_mode.configure(state="readonly")
                pause_button.configure(state="disabled")
                continue
            if event == "preview":
                if not closing_window:
                    try:
                        show_preview(*text)
                        status.set("Проверьте кадр и сохраните его.")
                    except (tk.TclError, OSError, ValueError) as error:
                        status.set(f"Ошибка · {error}")
                continue
            status.set(text)
            if match := re.match(r"(\d+)/(\d+) ·", text):
                bar.configure(value=100 * int(match[1]) / int(match[2]))
            elif text.startswith("Готово ·"):
                bar.configure(value=100)
            log.configure(state="normal")
            log.insert("end", text + "\n")
            if int(log.index("end-1c").split(".")[0]) > 700:
                log.delete("1.0", "100.0")
            log.see("end")
            log.configure(state="disabled")
        poll_event = window.after(120, read_events)

    def open_archive():
        directory = Path(output.get()).expanduser().resolve()
        if directory.is_dir():
            if os.name == "nt":
                os.startfile(directory)
            else:
                webbrowser.open(directory.as_uri())

    controls = ttk.Frame(frame)
    controls.grid(row=12, columnspan=3, sticky="w", pady=(10, 0))
    start_button = ttk.Button(controls, text="Показать кадр", command=launch)
    pause_button = ttk.Button(controls, text="Пауза", command=request_pause, state="disabled")
    start_button.pack(side="left", padx=(0, 8))
    pause_button.pack(side="left", padx=(0, 8))
    ttk.Button(controls, text="Папка архива", command=open_archive).pack(side="left")
    choose_mode()
    source_entry.focus_set()
    window.protocol("WM_DELETE_WINDOW", close_window)
    poll_event = window.after(120, read_events)
    window.mainloop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=MODES, help="Run headless. Without --mode, open the desktop app.")
    parser.add_argument("--input", type=Path, help="Saved HTML page or local manifest JSON.")
    parser.add_argument("--url", help="Starting page of a rights-cleared browser viewer.")
    parser.add_argument("--browser-setup", action="store_true", help="Open the isolated profile for manual sign-in.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--lat", type=float, default=55.0301)
    parser.add_argument("--lon", type=float, default=82.9208)
    parser.add_argument("--radius", type=int, default=1500)
    parser.add_argument("--max-mib", type=int, default=512)
    parser.add_argument("--limit", type=int, default=5)
    parser.add_argument("--commons-title", help="Collect one exact Wikimedia file title returned by the geographic search.")
    args = parser.parse_args()
    if not args.mode:
        graphical_app()
        return
    if args.mode == "browser" and not args.url:
        parser.error("--mode browser requires --url.")
    if args.browser_setup:
        if args.mode != "browser":
            parser.error("--browser-setup requires --mode browser.")
        try:
            address = browser_address(args.url)
            reference = yandex_reference(address)
        except ValueError as error:
            parser.error(str(error))
        return subprocess.call(browser_command(reference[0] if reference else address,
                                               "reference" if reference else "setup"))
    if args.mode == "capture" and args.input is None:
        args.input = default_capture()
    if args.mode in ("capture", "local") and not args.input:
        parser.error("Choose a saved capture or local manifest using --input.")
    if args.commons_title and args.mode != "commons":
        parser.error("--commons-title requires --mode commons.")
    source = args.url if args.mode == "browser" else args.commons_title if args.mode == "commons" else args.input
    try:
        state = archive_job(MODES[args.mode], source, args.output, Area(args.lat, args.lon, args.radius),
                            args.max_mib, args.limit, threading.Event(), print)
    except KeyboardInterrupt:
        print("Paused. Finished records remain in the index.")
        return 130
    except (ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
        print(error)
        return 1
    return 0 if state == "Готово" else 2


if __name__ == "__main__":
    raise SystemExit(main())
