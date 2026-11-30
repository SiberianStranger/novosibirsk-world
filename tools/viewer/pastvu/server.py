#!/usr/bin/env python3
"""Serve the local PastVu archive on IPv4 loopback using the standard library."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sqlite3
import sys
import threading
import time
import webbrowser
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import ProxyHandler, build_opener

import map_data

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "tools/geo"))
from pastvu_search import ALIASES, clean, contains_term

DEFAULT_ARCHIVE = ROOT / "local/research/pastvu"
PORT = 8765
PAGE_SIZE = 24
STATIC = {
    "/": ("index.html", "text/html"),
    "/viewer.css": ("viewer.css", "text/css"),
    "/viewer.js": ("viewer.js", "text/javascript"),
    "/map.js": ("map.js", "text/javascript"),
    "/vendor/leaflet.js": ("vendor/leaflet.js", "text/javascript"),
    "/vendor/leaflet.css": ("vendor/leaflet.css", "text/css"),
    "/vendor/images/layers.png": ("vendor/images/layers.png", "image/png"),
    "/vendor/images/layers-2x.png": ("vendor/images/layers-2x.png", "image/png"),
    "/vendor/images/marker-icon.png": ("vendor/images/marker-icon.png", "image/png"),
}
IMAGE_TYPES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
               "gif": "image/gif", "webp": "image/webp"}
CARD_COLUMNS = "cid, kind, lat, lon, distance_m, path, sha256, downloaded_at"
ROOM = {"interior": "indoor", "street_exterior": "outdoor", "aerial": "outdoor"}
VISIBLE_LABEL_FIELDS = (
    "view_class", "confidence", "subjects_ru", "camera_position_note", "notes_ru",
    "reference_use", "reference_suitability", "meta_notes_ru", "source_direction",
    "heading_deg", "heading_basis", "provenance",
)


@dataclass
class LabelFile:
    identity: tuple[int, int]
    stamp: tuple[int, int]
    offset: int
    tail: bytes
    records: dict[int, dict]


def read_labels(path: Path, previous: LabelFile | None) -> LabelFile:
    with path.open("rb") as stream:
        stat = os.fstat(stream.fileno())
        identity = (stat.st_dev, stat.st_ino)
        stamp = (stat.st_size, stat.st_mtime_ns)
        if previous and previous.identity == identity and previous.stamp == stamp:
            return previous

        offset = 0
        records = {}
        if previous and previous.identity == identity and stamp[0] > previous.stamp[0]:
            # An append can continue a line left incomplete during the last read.
            # The producers that replace or rewrite a snapshot restart the scan.
            stream.seek(previous.offset - len(previous.tail))
            if stream.read(len(previous.tail)) == previous.tail:
                offset = previous.offset
                records = previous.records.copy()
        stream.seek(offset)
        while offset < stamp[0]:
            line = stream.readline(stamp[0] - offset)
            if not line.endswith(b"\n"):
                break
            offset += len(line)
            try:
                item = json.loads(line)
                cid = int(item["cid"])
            except (KeyError, ValueError, TypeError):
                continue
            records[cid] = item
        stream.seek(max(0, offset - 256))
        tail = stream.read(min(offset, 256))
        return LabelFile(identity, stamp, offset, tail, records)


def json_object(raw) -> dict:
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def card_metadata(row: sqlite3.Row) -> dict:
    mapped = json_object(row["map_json"])
    photo = json_object(row["raw_photo"]).get("result", {})
    photo = photo.get("photo", {}) if isinstance(photo, dict) else {}
    photo = photo if isinstance(photo, dict) else {}
    user = photo.get("user")
    user = user if isinstance(user, dict) else {}
    year = photo.get("year") or photo.get("y") or mapped.get("year")
    end = photo.get("year2") or mapped.get("year2") or year
    year = year if type(year) is int else None
    end = max(year, end) if year and type(end) is int else year
    cid = row["cid"]
    regions = photo.get("regions")
    region_names = [clean(item.get("title_local") or item.get("title_en"))
                    for item in regions if isinstance(item, dict)] if isinstance(regions, list) else []
    return {
        "cid": cid,
        "title": clean(photo.get("title") or mapped.get("title")) or f"PastVu {cid}",
        "year": year,
        "year_end": end,
        "type": {1: "photo", 2: "drawing"}.get(row["kind"], "unknown"),
        "lat": row["lat"],
        "lon": row["lon"],
        "distance_m": row["distance_m"],
        "direction": clean(photo.get("dir") or mapped.get("dir")),
        "address": clean(photo.get("address")),
        "description": clean(photo.get("desc")),
        "author": clean(photo.get("author")),
        "source": clean(photo.get("source")),
        "license": clean(photo.get("license")),
        "contributor": clean(user.get("disp") or user.get("login")),
        "regions": [name for name in region_names if name],
        "downloaded_at": row["downloaded_at"],
        "original": f"https://pastvu.com/p/{cid}",
        "image": f"/image/{cid}" + (f"?v={row['sha256'][:16]}" if row["sha256"] else ""),
    }


def setting(label: dict | None) -> str:
    if not label:
        return "unknown"
    explicit = label.get("indoor_outdoor")
    return explicit if explicit in ("indoor", "outdoor") else ROOM.get(label.get("view_class"), "unknown")


def param(query: dict[str, list[str]], name: str, default: str = "") -> str:
    return query.get(name, [default])[0].strip()


class Archive:
    def __init__(self, root: Path):
        self.root = root.resolve(strict=True)
        manifest = (self.root / "manifest.sqlite").resolve(strict=True)
        if manifest.parent != self.root or not manifest.is_file():
            raise ValueError("manifest.sqlite must be a file inside the archive")
        self.identity = hashlib.sha256(os.fsencode(self.root)).hexdigest()
        self.db = sqlite3.connect(manifest.as_uri() + "?mode=ro", uri=True,
                                  timeout=1.5, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA query_only = ON")
        self.db.execute("PRAGMA cache_size = -4096")
        self.db.execute("SELECT cid FROM asset LIMIT 1").fetchone()
        self.lock = threading.RLock()
        self.data_version = None
        self.cards: dict[int, dict] = {}
        self.card_versions: dict[int, tuple] = {}
        self.label_files: dict[Path, LabelFile] = {}
        self.labels: dict[int, dict] = {}
        self.outline: dict | None = None
        self.outline_read = False
        self.revision = time.time_ns() // 1_000_000
        self.annotated = 0
        self.last_read = float("-inf")

    def refresh_cards(self) -> bool:
        version = self.db.execute("PRAGMA data_version").fetchone()[0]
        if self.data_version == version:
            return False

        with self.db:
            self.db.execute("BEGIN")
            ready = {row[0]: tuple(row)[1:] for row in self.db.execute(
                f"SELECT {CARD_COLUMNS} FROM asset WHERE state='ok' AND path IS NOT NULL"
            )}
            missing = [cid for cid in self.cards if cid not in ready]
            changed = [cid for cid, identity in ready.items() if self.card_versions.get(cid) != identity]
            fresh = {}
            for start in range(0, len(changed), 256):
                batch = changed[start:start + 256]
                slots = ",".join("?" for _ in batch)
                for row in self.db.execute(
                    f"SELECT {CARD_COLUMNS}, raw_photo, map_json FROM asset WHERE cid IN ({slots})", batch
                ):
                    fresh[row["cid"]] = card_metadata(row)
        for cid in missing:
            del self.cards[cid]
        self.cards.update(fresh)
        self.card_versions = ready
        self.data_version = version
        return bool(missing or changed)

    def refresh_labels(self) -> bool:
        labels_dir = self.root / "labels"
        if labels_dir.resolve().parent != self.root:
            return False
        files = {}
        for path in sorted(labels_dir.glob("luna*.jsonl")):
            previous = self.label_files.get(path)
            try:
                if path.is_symlink() or path.resolve().parent != labels_dir or not path.is_file():
                    continue
                files[path] = read_labels(path, previous)
            except OSError:
                if previous:
                    files[path] = previous
        if files.keys() == self.label_files.keys() and all(
            snapshot is self.label_files[path] for path, snapshot in files.items()
        ):
            return False
        labels = {}
        for snapshot in files.values():
            labels.update(snapshot.records)
        changed = labels != self.labels
        self.label_files = files
        self.labels = labels
        return changed

    def refresh(self) -> None:
        now = time.monotonic()
        if now - self.last_read < 1:
            return
        cards_changed = self.refresh_cards()
        labels_changed = self.refresh_labels()
        self.last_read = now
        if cards_changed or labels_changed:
            self.revision += 1
            self.annotated = sum(cid in self.labels for cid in self.cards)

    def status(self) -> dict:
        with self.lock:
            self.refresh()
            return {"revision": self.revision, "saved": len(self.cards), "annotated": self.annotated}

    def matching_cards(self, query: dict[str, list[str]]) -> list[dict]:
        q = param(query, "q")[:160]
        landmark = param(query, "landmark")
        year_from = int(param(query, "from", "0") or "0")
        year_to = int(param(query, "to", "3000") or "3000")
        if not 0 <= year_from <= year_to <= 3000 or (landmark and landmark not in ALIASES):
            raise ValueError("Invalid year range or landmark")

        room, state, confidence, geo, kind, view_class = (
            param(query, key) for key in ("scene", "annotated", "confidence", "geo", "type", "class")
        )
        terms = ALIASES.get(landmark, ())
        matched = []
        for card in self.cards.values():
            cid = card["cid"]
            label = self.labels.get(cid)
            annotation = label or {}
            if state == "yes" and label is None or state == "no" and label is not None:
                continue
            if (confidence and annotation.get("confidence", "unknown") != confidence
                    or view_class and annotation.get("view_class", "unknown") != view_class
                    or room and setting(label) != room or kind and card["type"] != kind):
                continue
            geotagged = map_data.has_point(card)
            if geo == "yes" and not geotagged or geo == "no" and geotagged:
                continue
            if year_from or year_to < 3000:
                if card["year"] is None or card["year_end"] < year_from or card["year"] > year_to:
                    continue
            if q or terms:
                haystack = "\n".join((card["title"], card["description"], card["address"], card["source"],
                                      card["author"], *card["regions"], f"CID {cid}",
                                      *(clean(annotation.get(field)) for field in
                                        ("subjects_ru", "notes_ru", "reference_suitability"))))
                if q and not contains_term(q, haystack) or terms and not any(
                    contains_term(term, haystack) for term in terms
                ):
                    continue
            matched.append(card)
        return matched

    def list_cards(self, query: dict[str, list[str]]) -> dict:
        page = max(1, int(param(query, "page", "1")))
        order = param(query, "sort", "near")
        box = param(query, "bbox")
        with self.lock:
            stats = self.status()
            matched = self.matching_cards(query)
            if box:
                area = map_data.bounds(box)
                matched = [card for card in matched if map_data.contains(area, card)]
            if order == "recent":
                matched.sort(key=lambda c: (c["downloaded_at"] or "", c["cid"]), reverse=True)
            elif order == "year":
                matched.sort(key=lambda c: (c["year"] is None, c["year"] or 0, c["cid"]))
            else:
                matched.sort(key=lambda c: (c["distance_m"] is None, c["distance_m"] or 0, c["cid"]))
            pages = max(1, (len(matched) + PAGE_SIZE - 1) // PAGE_SIZE)
            page = min(page, pages)
            start = (page - 1) * PAGE_SIZE
            cards = [self.preview(card) for card in matched[start:start + PAGE_SIZE]]
            return dict(stats, cards=cards, page=page, pages=pages, total=len(matched))

    def map_cards(self, query: dict[str, list[str]]) -> dict:
        box = map_data.bounds(param(query, "bbox"))
        zoom = int(param(query, "zoom"))
        focus = int(param(query, "focus")) if param(query, "focus") else None
        if not 0 <= zoom <= map_data.MAX_ZOOM:
            raise ValueError("Invalid map zoom")
        with self.lock:
            stats = self.status()
            matched = self.matching_cards(query)
            return dict(stats, total=len(matched), **map_data.features(matched, box, zoom, focus))

    def map_outline(self) -> dict:
        with self.lock:
            if not self.outline_read:
                self.outline = map_data.offline_outline(self.db)
                self.outline_read = True
            return {"outline": self.outline}

    def preview(self, card: dict) -> dict:
        label = self.labels.get(card["cid"])
        fields = ("cid", "title", "year", "year_end", "type", "address", "image", "distance_m")
        return dict({key: card[key] for key in fields}, scene=setting(label), annotated=label is not None,
                    view_class=label.get("view_class") if label else None,
                    confidence=label.get("confidence") if label else None)

    def detail(self, cid: int) -> dict | None:
        with self.lock:
            self.refresh()
            card = self.cards.get(cid)
            if card is None:
                return None
            label = self.labels.get(cid)
            annotation = {key: label[key] for key in VISIBLE_LABEL_FIELDS if key in label} if label else None
            return dict(card, scene=setting(label), annotation=annotation, mapped=map_data.has_point(card))

    def image(self, cid: int) -> tuple[Path, str] | None:
        with self.lock:
            row = self.db.execute("SELECT path FROM asset WHERE cid=? AND state='ok'", (cid,)).fetchone()
        rel = row["path"] if row else None
        match = re.fullmatch(rf"images/{cid}\.([a-z]+)", rel or "")
        if not match or (kind := IMAGE_TYPES.get(match[1])) is None:
            return None
        # Require this CID's image at the expected path, including after resolving
        # symlinks and Windows directory junctions.
        expected = self.root.joinpath(*rel.split("/"))
        try:
            resolved = expected.resolve(strict=True)
        except (OSError, RuntimeError):
            return None
        return (resolved, kind) if resolved == expected and resolved.is_file() else None


class Handler(BaseHTTPRequestHandler):
    def send_headers(self, status: int, kind: str, length: int, cache: str = "no-store") -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        # Leaflet cancels pending tiles with a transparent data-URI image.
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; style-src 'self'; "
                         "img-src 'self' data: https://tile.openstreetmap.org; "
                         "connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
        self.end_headers()

    def json(self, body: dict, status: int = HTTPStatus.OK) -> None:
        content = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_headers(status, "application/json; charset=utf-8", len(content))
        if self.command == "GET":
            self.wfile.write(content)

    def file(self, path: Path, kind: str, cache: str = "no-store") -> None:
        try:
            stream = path.open("rb")
        except OSError:
            self.json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return
        with stream:
            self.send_headers(HTTPStatus.OK, kind, os.fstat(stream.fileno()).st_size, cache)
            if self.command == "GET":
                shutil.copyfileobj(stream, self.wfile, length=65536)

    def do_GET(self) -> None:
        archive = self.server.archive
        host = f"127.0.0.1:{self.server.server_port}"
        if (self.headers.get("Host") != host or self.headers.get("Sec-Fetch-Site") == "cross-site"
                or self.headers.get("Origin") not in (None, f"http://{host}")):
            self.json({"error": "Local access only"}, HTTPStatus.FORBIDDEN)
            return
        try:
            url = urlsplit(self.path)
            if url.netloc or url.scheme or len(url.query) > 2048:
                self.json({"error": "Invalid request"}, HTTPStatus.BAD_REQUEST)
                return
            path = url.path
            if path in STATIC:
                name, mime = STATIC[path]
                kind = mime if mime.startswith("image/") else mime + "; charset=utf-8"
                self.file(HERE / name, kind)
                return
            if path == "/api/health":
                self.json({"service": "novosibirskworld-pastvu", "archive": archive.identity})
                return
            if path == "/api/status":
                self.json(archive.status())
                return
            if path == "/api/cards":
                self.json(archive.list_cards(parse_qs(url.query, max_num_fields=20)))
                return
            if path == "/api/map":
                self.json(archive.map_cards(parse_qs(url.query, max_num_fields=20)))
                return
            if path == "/api/map/outline":
                self.json(archive.map_outline())
                return
            if match := re.fullmatch(r"/(api/cards|image)/([1-9][0-9]{0,11})", path):
                resource, cid = match[1], int(match[2])
                if resource == "api/cards":
                    if (card := archive.detail(cid)) is not None:
                        self.json(card)
                        return
                elif (image := archive.image(cid)) is not None:
                    self.file(*image, cache="private, max-age=300")
                    return
            self.json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except ValueError:
            self.json({"error": "Invalid filter or page"}, HTTPStatus.BAD_REQUEST)
        except (sqlite3.OperationalError, OSError):
            self.json({"error": "Archive temporarily unavailable"}, HTTPStatus.SERVICE_UNAVAILABLE)

    do_HEAD = do_GET

    def log_message(self, format: str, *args) -> None:
        pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"

    def __init__(self, port: int, archive: Archive):
        self.archive = archive
        super().__init__(("127.0.0.1", port), Handler)


def reuse(url: str, archive: Archive) -> bool:
    opener = build_opener(ProxyHandler({}))
    try:
        with opener.open(url + "api/health", timeout=2) as reply:
            health = json.loads(reply.read(4096))
    except (URLError, OSError, ValueError):
        return False
    return health == {"service": "novosibirskworld-pastvu", "archive": archive.identity}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, default=DEFAULT_ARCHIVE)
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--open", action="store_true", help="open the browser and reuse a matching viewer")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    try:
        archive = Archive(args.archive)
    except (OSError, ValueError, sqlite3.Error) as error:
        print(f"PastVu archive unavailable: {error}", file=sys.stderr)
        return 1
    try:
        with Server(args.port, archive) as server:
            url = f"http://127.0.0.1:{server.server_port}/"
            print(f"PastVu viewer: {url}", flush=True)
            if args.open:
                threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        url = f"http://127.0.0.1:{args.port}/"
        if args.open and reuse(url, archive):
            webbrowser.open(url)
            return 0
        print(f"Cannot start the PastVu viewer on {url}: {error}", file=sys.stderr)
        return 1
    finally:
        archive.db.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
