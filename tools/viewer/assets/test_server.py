"""Exercise the loopback API against temporary catalogues and SQLite databases."""

import json
from pathlib import Path
import tempfile
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from server import Server


class CatalogueApiTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "library"
        self.state = self.root.with_name("state")
        self.root.mkdir()
        self.asset = {
            "id": "test-model",
            "title": "Test asset",
            "variants": [{"id": "original", "format": "obj", "path": "модель.obj", "textures": 1}],
            "files": [{"path": "model.bin"}, {"path": "ref.html"}, {"path": "material.webp"}],
        }
        self.original_bytes = b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"
        (self.root / "модель.obj").write_bytes(self.original_bytes)
        (self.root / "model.bin").write_bytes(b"registered resource")
        self.image_header = b"RIFF\x04\x00\x00\x00WEBP"
        (self.root / "material.webp").write_bytes(self.image_header)
        (self.root / "private.json").write_text("off list", encoding="utf-8")
        (self.root / "ref.html").write_text("<script>alert(1)</script>", encoding="utf-8")
        self.write_catalogue([self.asset])
        self.start()
        self.addCleanup(self.stop)

    def start(self):
        self.server = Server(0, self.root, self.state, self.root)
        self.worker = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.worker.start()

    def stop(self):
        if self.server is None:
            return
        self.server.shutdown()
        self.worker.join()
        self.server.server_close()
        self.server = None

    def write_catalogue(self, assets):
        updated = self.root / "catalogue.next"
        updated.write_text(json.dumps({"schemaVersion": 1, "assets": assets}, ensure_ascii=False),
                           encoding="utf-8")
        updated.replace(self.root / "catalogue.json")

    def call(self, path, body=None, status=200, origin=None, raw=False, host=None):
        headers = {}
        if body is not None:
            headers = {"Origin": origin or self.server.origin, "Content-Type": "application/json"}
            body = json.dumps(body).encode()
        if host:
            headers["Host"] = host
        request = Request(self.server.origin + path, body, headers)
        try:
            response = urlopen(request, timeout=5)
        except HTTPError as error:
            response = error
        with response:
            self.assertEqual(response.status, status)
            value = response.read()
            return value if raw else json.loads(value)

    def new_comment(self, body="Проверить колёса и кузов.", asset=None):
        return {"id": str(uuid4()), "assetId": asset or self.asset["id"], "body": body}

    def test_registered_assets_and_unicode_paths(self):
        self.assertEqual(self.call("/api/catalogue")["assets"][0], self.asset)
        self.assertEqual(self.call("/library/%D0%BC%D0%BE%D0%B4%D0%B5%D0%BB%D1%8C.obj", raw=True),
                         self.original_bytes)
        self.assertEqual(self.call("/library/model.bin", raw=True), b"registered resource")
        with urlopen(self.server.origin + "/library/material.webp", timeout=5) as response:
            self.assertEqual(response.headers["Content-Type"], "image/webp")
            self.assertEqual(response.read(), self.image_header)
        for path in ("private.json", "%2e%2e/catalogue.json", "ref.html", "comments.sqlite3"):
            self.call("/library/" + path, status=404)
        self.call("/api/catalogue", status=403, host="example.test")

    def test_comment_persistence_after_regeneration_and_restart(self):
        record = self.new_comment()
        self.call("/api/comments", record, status=201)
        self.assertEqual(self.call("/api/comments", record), {"inserted": 0})
        self.write_catalogue([{**self.asset, "title": "Regenerated metadata"}])
        self.assertEqual(self.call("/api/catalogue")["assets"][0]["title"], "Regenerated metadata")
        self.stop()
        self.start()
        item, = self.call("/api/comments/" + self.asset["id"])
        for key, value in record.items():
            self.assertEqual(item[key], value)
        self.assertEqual(self.call("/api/comments"), {self.asset["id"]: 1})
        self.assertEqual((self.root / "модель.obj").read_bytes(), self.original_bytes)

    def test_import_preserves_orphan_ids_and_rejects_collisions_atomically(self):
        self.call("/api/comments", self.new_comment(), status=201)
        backup = self.call("/api/comments/export")
        older = {**self.new_comment(asset="removed-model"), "createdAt": "2026-11-01T12:30:00Z"}
        reimport = dict(backup, comments=[*backup["comments"], older])
        self.assertEqual(self.call("/api/comments/import", reimport), {"inserted": 1, "existing": 1})
        self.assertEqual(self.call("/api/comments/import", reimport), {"inserted": 0, "existing": 2})
        updated = self.call("/api/comments/export")
        new = dict(older, id=str(uuid4()))
        conflict = dict(backup["comments"][0], body="Changed text")
        self.call("/api/comments/import", dict(backup, comments=[new, conflict]), status=409)
        self.assertEqual(self.call("/api/comments/export"), updated)

    def test_only_local_page_can_write_comments(self):
        self.call("/api/comments", self.new_comment(), status=403, origin="https://example.test")
        self.call("/api/comments", self.new_comment(asset="missing"), status=404)
        self.call("/api/comments", self.new_comment(body="    "), status=400)
        self.call("/api/comments", self.new_comment(body="\ud800"), status=400)
        self.assertEqual(self.call("/api/comments"), {})


if __name__ == "__main__":
    unittest.main()
