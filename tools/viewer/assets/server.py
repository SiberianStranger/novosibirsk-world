"""Serve the private asset catalogue and store comments on loopback."""

import argparse
import base64
from contextlib import closing
from datetime import datetime, timezone
import hashlib
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import threading
from urllib.parse import unquote, urlsplit
from uuid import UUID
import webbrowser


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
LIBRARY_NAME = "asset-library-20261205"
STATIC = {"index.html", "app.js", "viewer.js", "style.css"}
IMPORT_MAP = re.search(rb'<script type="importmap">(.+?)</script>', (HERE / "index.html").read_bytes(), re.S)[1]
IMPORT_MAP_HASH = base64.b64encode(hashlib.sha256(IMPORT_MAP.replace(b"\r\n", b"\n")).digest()).decode("ascii")
TYPES = {
    ".js": "text/javascript", ".wasm": "application/wasm",
    ".glb": "model/gltf-binary", ".gltf": "model/gltf+json",
    ".fbx": "application/octet-stream", ".obj": "text/plain",
    ".webp": "image/webp", ".avif": "image/avif",
    ".tif": "image/tiff", ".tiff": "image/tiff",
}
MAX_BODY = 16 * 1024 * 1024
MAX_COMMENT = 10000
ASSET_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,159}\Z")


class RequestError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def library_path(value):
    if not isinstance(value, str) or not value or "\\" in value or ":" in value or "\x00" in value:
        return None
    if any(part in ("", ".", "..") for part in value.split("/")):
        return None
    return PurePosixPath(value)


def contained_file(root, relative):
    if not (path := library_path(relative)):
        return None
    target = (root / path).resolve()
    if target.is_relative_to(root) and target.is_file():
        return target
    return None


def catalogue_paths(asset):
    """Only paths explicitly named as files or resources can be served."""
    for item in (*asset.get("variants", []), *asset.get("files", []), *asset.get("dependencies", [])):
        for key in ("path", "previewPath", "mtlPath"):
            yield item.get(key)
        textures = item.get("textures")
        resources = item.get("resources") or []
        if isinstance(textures, list):
            resources = [*resources, *textures]
        for resource in resources:
            yield resource.get("path") if isinstance(resource, dict) else resource
    for key in ("thumbnail", "previewPath"):
        yield asset.get(key)


class Catalogue:
    def __init__(self, root):
        self.root = root.resolve()
        self.file = self.root / "catalogue.json"
        self.lock = threading.Lock()
        self.signature = None
        self.data = {}
        self.paths = frozenset()
        self.ids = frozenset()

    def snapshot(self):
        with self.lock:
            try:
                stat = self.file.stat()
                signature = (stat.st_mtime_ns, stat.st_size, stat.st_ino)
                if signature != self.signature:
                    with self.file.open(encoding="utf-8-sig") as source:
                        data = json.load(source)
                    if data.get("schemaVersion") != 1 or not isinstance(data.get("assets"), list):
                        raise ValueError("Unsupported catalogue format")
                    ids = [asset["id"] for asset in data["assets"]]
                    if any(not isinstance(value, str) or not ASSET_ID.fullmatch(value) for value in ids):
                        raise ValueError("Invalid asset ID")
                    if len(set(ids)) != len(ids):
                        raise ValueError("Duplicate asset ID")
                    paths = frozenset(
                        path for asset in data["assets"] for path in catalogue_paths(asset)
                        if library_path(path) and path != "catalogue.json"
                    )
                    self.data, self.paths, self.ids = data, paths, frozenset(ids)
                    self.signature = signature
            except FileNotFoundError as error:
                raise RequestError(503, "Catalogue file is missing") from error
            except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
                raise RequestError(503, "Catalogue file could not be read") from error
            return self.data, self.paths, self.ids


def valid_comment(record, set_timestamp=False):
    if not isinstance(record, dict):
        raise RequestError(400, "Invalid comment record")
    comment_id, asset_id, body = (record.get(key) for key in ("id", "assetId", "body"))
    try:
        if not isinstance(comment_id, str) or str(UUID(comment_id)) != comment_id:
            raise ValueError
    except ValueError as error:
        raise RequestError(400, "Invalid comment ID") from error
    if not isinstance(asset_id, str) or not ASSET_ID.fullmatch(asset_id):
        raise RequestError(400, "Invalid asset ID")
    if not isinstance(body, str) or not body.strip() or len(body) > MAX_COMMENT or "\x00" in body:
        raise RequestError(400, "Invalid comment text")
    try:
        body.encode("utf-8")
        if set_timestamp:
            created = datetime.now(timezone.utc)
        else:
            stamp = record["createdAt"]
            if not isinstance(stamp, str):
                raise ValueError
            created = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            if created.tzinfo is None:
                raise ValueError
            created = created.astimezone(timezone.utc)
    except (ValueError, OverflowError, TypeError, KeyError) as error:
        raise RequestError(400, "Invalid comment text or time") from error
    return {"id": comment_id, "assetId": asset_id, "body": body.strip(),
            "createdAt": created.isoformat(timespec="milliseconds")}


class Comments:
    def __init__(self, file):
        self.file = file
        file.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("""
                CREATE TABLE IF NOT EXISTS comments (
                    id TEXT PRIMARY KEY,
                    assetId TEXT NOT NULL,
                    body TEXT NOT NULL,
                    createdAt TEXT NOT NULL
                )
            """)
            db.execute("CREATE INDEX IF NOT EXISTS comment_asset ON comments(assetId, createdAt)")

    def connect(self):
        db = sqlite3.connect(self.file, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    def get(self, asset_id=None):
        with closing(self.connect()) as db:
            if asset_id is None:
                rows = db.execute("SELECT * FROM comments ORDER BY createdAt, id")
            else:
                rows = db.execute("SELECT * FROM comments WHERE assetId = ? ORDER BY createdAt, id",
                                  (asset_id,))
            return [dict(row) for row in rows]

    def counts(self):
        with closing(self.connect()) as db:
            return dict(db.execute("SELECT assetId, count(*) FROM comments GROUP BY assetId"))

    def save(self, items, check_timestamp=True):
        inserted = 0
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            for item in items:
                current = db.execute("SELECT * FROM comments WHERE id = ?", (item["id"],)).fetchone()
                if current:
                    keys = item if check_timestamp else ("id", "assetId", "body")
                    if any(current[key] != item[key] for key in keys):
                        raise RequestError(409, "A comment ID has different contents")
                    continue
                db.execute("INSERT INTO comments VALUES (:id, :assetId, :body, :createdAt)", item)
                inserted += 1
        return inserted


class Server(ThreadingHTTPServer):
    def __init__(self, port, root, state, three):
        self.catalogue = Catalogue(root)
        self.comments = Comments(state / "comments.sqlite3")
        self.three = three.resolve()
        super().__init__(("127.0.0.1", port), Handler)
        self.host = f"127.0.0.1:{self.server_port}"
        self.origin = f"http://{self.host}"


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", (
            f"default-src 'self'; script-src 'self' 'sha256-{IMPORT_MAP_HASH}' 'wasm-unsafe-eval'; "
            "style-src 'self'; img-src 'self' data: blob:; "
            "connect-src 'self' data: blob:; worker-src 'self' blob:; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
        ))
        super().end_headers()

    def send_json(self, value, status=200, filename=None):
        payload = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def send_file(self, file):
        if not file:
            raise RequestError(404, "File is unavailable")
        with file.open("rb") as source:
            length = os.fstat(source.fileno()).st_size
            self.send_response(200)
            content_type = TYPES.get(file.suffix.lower(), mimetypes.guess_type(file.name)[0])
            self.send_header("Content-Type", content_type or "application/octet-stream")
            self.send_header("Content-Length", str(length))
            self.end_headers()
            if self.command != "HEAD":
                shutil.copyfileobj(source, self.wfile)

    def path_for_request(self):
        if self.headers.get("Host") != self.server.host:
            raise RequestError(403, "Use the printed loopback address")
        url = urlsplit(self.path)
        return unquote(url.path, errors="strict")

    def get(self, path):
        if path == "/" or path[1:] in STATIC:
            return self.send_file(HERE / ("index.html" if path == "/" else path[1:]))
        if path.startswith("/three/"):
            relative = path.removeprefix("/three/")
            if relative.startswith(("build/", "examples/jsm/")):
                return self.send_file(contained_file(self.server.three, relative))
        if path == "/api/catalogue":
            return self.send_json(self.server.catalogue.snapshot()[0])
        if path == "/api/comments":
            return self.send_json(self.server.comments.counts())
        if path == "/api/comments/export":
            return self.send_json({"schemaVersion": 1, "comments": self.server.comments.get()},
                                  filename="asset-comments.json")
        if path.startswith("/api/comments/"):
            asset_id = path.removeprefix("/api/comments/")
            if ASSET_ID.fullmatch(asset_id):
                return self.send_json(self.server.comments.get(asset_id))
        if path.startswith("/library/"):
            relative = path.removeprefix("/library/")
            _, paths, _ = self.server.catalogue.snapshot()
            if relative in paths:
                suffix = PurePosixPath(relative).suffix.lower()
                active = suffix in {".html", ".htm", ".svg", ".js", ".mjs", ".css", ".xml", ".xhtml"}
                if not active:
                    return self.send_file(contained_file(self.server.catalogue.root, relative))
        raise RequestError(404, "Route is unavailable")

    def read_json(self):
        if self.headers.get("Origin") != self.server.origin:
            raise RequestError(403, "Comment writes require a local same-origin page")
        if self.headers.get_content_type() != "application/json":
            raise RequestError(415, "JSON request required")
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError as error:
            raise RequestError(400, "Invalid request size") from error
        if not 0 < length <= MAX_BODY:
            raise RequestError(413, "Request is too large or empty")
        try:
            return json.loads(self.rfile.read(length))
        except (ValueError, RecursionError) as error:
            raise RequestError(400, "Invalid JSON") from error

    def post(self, path):
        if path == "/api/comments":
            item = valid_comment(self.read_json(), set_timestamp=True)
            if item["assetId"] not in self.server.catalogue.snapshot()[2]:
                raise RequestError(404, "Asset is missing from catalogue")
            inserted = self.server.comments.save([item], check_timestamp=False)
            return self.send_json({"inserted": inserted}, 201 if inserted else 200)
        if path == "/api/comments/import":
            backup = self.read_json()
            if not isinstance(backup, dict) or backup.get("schemaVersion") != 1 or not isinstance(
                backup.get("comments"), list
            ):
                raise RequestError(400, "Invalid comment backup")
            items = [valid_comment(item) for item in backup["comments"]]
            inserted = self.server.comments.save(items)
            return self.send_json({"inserted": inserted, "existing": len(items) - inserted})
        raise RequestError(404, "Route is unavailable")

    def handle_request(self, handler):
        try:
            handler(self.path_for_request())
        except RequestError as error:
            self.send_json({"error": str(error)}, error.status)
        except (ConnectionError, TimeoutError):
            pass
        except (ValueError, UnicodeError):
            self.send_json({"error": "Invalid request"}, 400)
        except (OSError, sqlite3.Error) as error:
            self.log_error("%s", error)
            self.send_json({"error": HTTPStatus.INTERNAL_SERVER_ERROR.phrase}, 500)

    def do_GET(self):
        self.handle_request(self.get)

    do_HEAD = do_GET

    def do_POST(self):
        self.handle_request(self.post)


def main():
    siblings = REPO.parent / "NovosibirskWorld"
    defaults = [REPO / "local" / LIBRARY_NAME, siblings / "local" / LIBRARY_NAME]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path,
                        default=next((path for path in defaults if (path / "catalogue.json").is_file()),
                                     defaults[0]))
    parser.add_argument("--state", type=Path, help="Comment database folder, default: a sibling of the library")
    parser.add_argument("--three", type=Path, help="Path to the installed Three.js package")
    parser.add_argument("--port", type=int, default=8775, help="Loopback port or 0 for an available port")
    parser.add_argument("--open", action=argparse.BooleanOptionalAction, default=False,
                        help="Open a browser tab")
    args = parser.parse_args()
    library = args.library.resolve()
    state = (args.state or library.with_name(f"{library.name}-comments")).resolve()
    if state.is_relative_to(library):
        parser.error("--state must be separate from the library")
    candidates = [root / "node_modules" / "three" for root in (REPO, siblings)]
    three = args.three or next((path for path in candidates if (path / "build/three.module.js").is_file()),
                              candidates[0])
    if not (three / "build/three.module.js").is_file():
        parser.error("Three.js was not found. Run npm ci at the repository root or supply --three.")
    try:
        with Server(args.port, library, state, three) as server:
            print(f"Local URL: {server.origin}/", flush=True)
            print(f"Library: {library}\nComments: {server.comments.file}", flush=True)
            if args.open:
                webbrowser.open(f"{server.origin}/")
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    except OSError as error:
        parser.exit(1, f"Could not start the local server: {error}\n")


if __name__ == "__main__":
    main()
