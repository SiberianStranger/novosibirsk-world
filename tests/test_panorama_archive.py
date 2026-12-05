"""Bounded panorama route fixtures. Set NSK_TEST_PANORAMA_BROWSER=1 for Chrome."""

from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageDraw

from tools.geo import panorama_archive as archive


def fixture_state(url):
    parts = urlsplit(url)
    _, point = parts.path.rsplit("/", 1)
    heading = int(parse_qs(parts.query).get("heading", ["0"])[0])
    origin = f"{parts.scheme}://{parts.netloc}"
    frames = [f"{origin}/{point}?heading={angle}" for angle in (0, 90, 180, 270)]
    adjacent = {"a": ["b", "outside"], "b": ["a"], "outside": []}
    return {"panoramaId": point, "date": "2026-07-18", "license": "CC0", "attribution": "Test scene",
            "lat": {"a": 55.0301, "b": 55.0302, "outside": 55.2}[point], "lon": 82.9208,
            "heading": heading, "pitch": 0, "horizontalFov": 92, "verticalFov": 60, "projection": "perspective",
            "frames": frames, "neighbors": [f"{origin}/{p}?heading=0" for p in adjacent[point]], "url": url}


class PanoramaHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            state = fixture_state("http://" + self.headers["Host"] + self.path)
        except KeyError:
            self.send_error(404)
            return
        data = {"panorama-id": state["panoramaId"], "date": state["date"], "license": state["license"],
                "attribution": state["attribution"], "lat": state["lat"], "lon": state["lon"],
                "heading": state["heading"], "pitch": state["pitch"], "horizontal-fov": state["horizontalFov"],
                "vertical-fov": state["verticalFov"], "projection": state["projection"]}
        attributes = " ".join(f'data-{key}="{value}"' for key, value in data.items())
        links = "".join(f'<a data-panorama-{kind} href="{url}">{kind} {i}</a> '
                        for kind, key in (("frame", "frames"), ("neighbor", "neighbors"))
                        for i, url in enumerate(state[key]))
        hue = (state["heading"] + 23 * ord(state["panoramaId"][0])) % 360
        body = (f'<!doctype html><meta charset="UTF-8"><main data-panorama-view data-panorama-ready="true" {attributes} '
                f'style="background:hsl({hue} 65% 60%);padding:3em;height:600px">'
                f'<h1>Point {state["panoramaId"]}</h1><h2>{state["heading"]}° · Test scene · CC0</h2>'
                f' <nav>{links}</nav></main>').encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=UTF-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class MockViewer:
    def __init__(self, *args):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def read(self, url, capture=False):
        state = fixture_state(url)
        if capture:
            data = b"\xff\xd8\xffmock-frame" + url.encode()
            state["image"] = archive.base64.b64encode(data).decode()
        return state


class PanoramaTests(unittest.TestCase):
    def route(self, root, url):
        output = root / "archive"
        stop = threading.Event()
        messages = []
        area = archive.Area(55.0301, 82.9208, 100)
        archive_job = archive.archive_job
        args = (archive.MODES["browser"], url, output, area, 8)
        self.assertIn("Предел точек", archive_job(*args, 1, stop, messages.append))
        self.assertEqual("Готово", archive_job(*args, 4, stop, messages.append))
        rows = [json.loads(line) for line in (output / "manifest.jsonl").read_text(encoding="utf-8").splitlines()]
        self.assertEqual(8, len(rows))
        self.assertEqual(8, len({row["sha256"] for row in rows}))
        self.assertEqual({"a", "b"}, {row["provider_pano_id"] for row in rows})
        self.assertTrue(all((output / row["image"]).stat().st_size == row["bytes"] > 0 for row in rows))
        self.assertGreaterEqual(sum("360° из 360°" in message for message in messages), 3)
        self.assertTrue(any("за пределами" in message for message in messages))
        self.assertTrue(any("уже в архиве" in message for message in messages))
        return rows

    def test_encoded_yandex_url_saves_an_image_and_deduplicates_in_browser_mode(self):
        source = ("yandex.ru/maps/geo/novosibirsk/53118058/?l=stv%2Csta&ll=82.921%2C55.031"
                  "&panorama%5Bpoint%5D=82.920766%2C55.030078"
                  "&panorama%5Bdirection%5D=174.89%2C-12.55&panorama%5Bspan%5D=114.69%2C60"
                  "&panorama%5Bid%5D=1568306895_680774900_23_1660453433")
        output = archive.ROOT / "local"
        output.mkdir(exist_ok=True)
        row = archive.yandex_link_record(archive.yandex_reference(archive.browser_address(source)))
        row.update(kind="panorama-viewport", id="yandex-viewport:point-1")
        with Image.new("RGB", (320, 240), "teal") as png, io.BytesIO() as stream:
            png.save(stream, "PNG")
            body = stream.getvalue()
        with (tempfile.TemporaryDirectory(dir=output) as scratch,
              patch.object(archive, "load_yandex_preview", return_value=(row, body)) as preview):
            destination = Path(scratch)
            params = (archive.MODES["browser"], source, destination, archive.Area(55.0301, 82.9208, 1500),
                      8, 5, threading.Event(), lambda _: None)
            for _ in range(2):
                self.assertEqual(archive.archive_job(*params), "Готово")
            self.assertEqual(preview.call_count, 2)
            record = json.loads((destination / "manifest.jsonl").read_text(encoding="utf-8"))
            self.assertEqual([record["lon"], record["lat"]], [82.920766, 55.030078])
            self.assertEqual(record["direction_deg"], [174.89, -12.55])
            self.assertEqual(record["field_of_view_deg"], [114.69, 60])
            self.assertEqual(parse_qs(urlsplit(record["source_url"]).query)["l"], ["stv,sta"])
            self.assertEqual(record["kind"], "panorama-viewport")
            self.assertEqual((destination / record["image"]).read_bytes(), body)

    def test_limited_yandex_creates_no_metadata_only_row(self):
        source = "https://yandex.ru/maps/-/StubTest"
        output = archive.ROOT / "local"
        output.mkdir(exist_ok=True)
        with (tempfile.TemporaryDirectory(dir=output) as scratch,
              patch.object(archive, "load_yandex_preview",
                           side_effect=archive.ProviderUnavailable("Яндекс (limited, HTTP 429)"))):
            destination = Path(scratch)
            messages = []
            state = archive.archive_job(archive.MODES["browser"], source, destination,
                                        archive.Area(55.03, 82.92, 100), 8, 5, threading.Event(), messages.append)
            self.assertEqual(state, "Источник недоступен")
            self.assertTrue(any("HTTP 429" in message for message in messages))
            self.assertEqual((destination / "manifest.jsonl").read_bytes(), b"")
            self.assertEqual(list((destination / "images").iterdir()), [])

    def test_exact_yandex_fullscreen_link_preserves_panorama_id_and_camera(self):
        source = ("https://yandex.ru/maps/geo/novosibirsk/53118058/?l=stv%2Csta&ll=82.920766%2C55.030078"
                  "&panorama%5Bdirection%5D=95.228987%2C15.191386&panorama%5Bfull%5D=true"
                  "&panorama%5Bid%5D=1568378043_680794082_23_1594966336"
                  "&panorama%5Bpoint%5D=82.919858%2C55.031544"
                  "&panorama%5Bspan%5D=102.941614%2C49.845532&z=17.26")
        target, fields = archive.yandex_reference(source)
        self.assertEqual(target, source)
        self.assertEqual(fields["full"], "true")
        record = archive.yandex_link_record((target, fields))
        self.assertEqual(record["provider_pano_id"], "1568378043_680794082_23_1594966336")
        self.assertEqual((record["lon"], record["lat"]), (82.919858, 55.031544))
        self.assertEqual(record["direction_deg"], [95.228987, 15.191386])
        self.assertEqual(record["field_of_view_deg"], [102.941614, 49.845532])

    def test_yandex_viewport_crops_player_and_retains_attribution(self):
        source = ("https://yandex.ru/maps/geo/novosibirsk/53118058/?l=stv%2Csta"
                  "&panorama%5Bpoint%5D=82.920766%2C55.030078&panorama%5Bdirection%5D=174.89%2C-12.55")
        view = {"url": source, "ready": True, "viewport": [800, 500], "bounds": [0, 0, 800, 380],
                "credits": [{"rect": [660, 450, 112, 34], "text": "Yandex"}]}
        status = {"limited": False, "http": 200}
        buffer = io.BytesIO()
        with Image.new("RGB", (800, 500), "darkgreen") as png:
            painter = ImageDraw.Draw(png)
            painter.rectangle((160, 80, 340, 280), fill="lightblue")
            painter.rectangle((0, 380, 800, 500), fill="magenta")
            painter.rectangle((660, 450, 771, 483), fill="white")
            painter.text((680, 460), "Yandex", fill="black")
            png.save(buffer, "PNG")
        original = buffer.getvalue()

        browser = archive.SurveyChrome()
        browser.page = "fixture"
        with patch.object(browser, "page_tools") as tools:
            values = {archive.PANORAMA_STATE: view, archive.PAGE_STATUS: status, archive.PANORAMA_PREPARE: None}
            page = tools.return_value.__enter__.return_value
            page.evaluate.side_effect = values.__getitem__
            page.screenshot.return_value = original
            row, image = archive.capture_yandex_viewport(browser)
            target_with_id = source + "&panorama%5Bid%5D=1_2_3"
            with self.assertRaisesRegex(ValueError, "другая панорама"):
                archive.capture_yandex_viewport(browser, target_with_id)
            status.update(limited=True, http=429)
            with self.assertRaisesRegex(ValueError, "limited"):
                archive.capture_yandex_viewport(browser)
        with Image.open(io.BytesIO(image)) as rendered, Image.open(io.BytesIO(original)) as raw:
            self.assertEqual(rendered.size, (800, 414))
            self.assertNotIn((255, 0, 255), set(rendered.getdata()))
            self.assertEqual(rendered.crop((0, 380, 112, 414)).tobytes(),
                             raw.crop((660, 450, 772, 484)).tobytes())
        self.assertEqual(row["kind"], "panorama-viewport")
        self.assertEqual(row["projection"], "perspective")
        self.assertEqual(row["viewport"], [800, 500])
        self.assertEqual(row["view_bounds_css_px"], [0, 0, 800, 380])
        self.assertEqual(row["attribution_text"], ["Yandex"])
        self.assertIn("captured_at", row)
        with tempfile.TemporaryDirectory(dir=archive.ROOT / "local") as scratch:
            output = Path(scratch)
            archive.save_yandex_viewport(output, 8, row, image, threading.Event())
            second = archive.save_yandex_viewport(output, 8, row, image, threading.Event())
            self.assertEqual(second, "already archived")
            record = json.loads((output / "manifest.jsonl").read_text(encoding="utf-8"))
            self.assertEqual((output / record["image"]).read_bytes(), image)
            self.assertEqual((record["width"], record["height"]), (800, 414))

    def test_durable_route(self):
        (archive.ROOT / "local").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=archive.ROOT / "local") as scratch, patch.object(archive, "Viewer", MockViewer):
            self.route(Path(scratch), "http://127.0.0.1:8765/a?heading=0")

    def test_cap_and_stop(self):
        (archive.ROOT / "local").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=archive.ROOT / "local") as scratch, patch.object(archive, "Viewer", MockViewer):
            with closing(archive.Archive(Path(scratch), 1)) as output:
                stop = threading.Event()
                area = archive.Area(55.0301, 82.9208, 100)
                args = ("http://127.0.0.1:8765/a?heading=0", output, area, 5, stop, lambda _: None)
                with self.assertRaises(archive.ArchiveLimit):
                    archive.browser_archive(*args)
                stop.set()
                with self.assertRaises(archive.Paused):
                    archive.browser_archive(*args)
                self.assertEqual(0, output.total_bytes())

    @unittest.skipUnless(os.environ.get("NSK_TEST_PANORAMA_BROWSER") == "1", "opt-in guarded Chrome check")
    def test_loopback_chrome(self):
        (archive.ROOT / "local").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=archive.ROOT / "local") as scratch, ThreadingHTTPServer(
                ("127.0.0.1", 0), PanoramaHandler) as server:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                root = Path(scratch)
                with patch.object(archive, "BROWSER_PROFILE", root / "chrome"):
                    rows = self.route(root, f"http://127.0.0.1:{server.server_port}/a?heading=0")
                self.assertTrue(all(row["bytes"] > 2000 for row in rows))
                self.assertTrue(all((root / "archive" / row["image"]).read_bytes().endswith(b"\xff\xd9") for row in rows))
            finally:
                server.shutdown()
                worker.join()


if __name__ == "__main__":
    unittest.main()
