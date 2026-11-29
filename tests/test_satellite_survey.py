"""Regression checks for projected footprints and resumable imagery collection."""

import base64
from contextlib import closing
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Event
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/geo"))
import satellite_survey as survey
from satellite_zone_map import drawn_polygon


def fixture_png(width, height):
    output = io.BytesIO()
    with Image.new("RGB", (width, height), "#687386") as image:
        image.save(output, "PNG")
    return output.getvalue()


def sample_plan():
    return survey.Plan(survey.box_polygon("82.9199,55.0290,82.9208,55.0300"), 320, 240, 15)


class OfflineProvider:
    def identity(self, frame):
        return "fixture:" + frame.token

    def capture(self, frame, _stop):
        return fixture_png(frame.width, frame.height), survey.frame_metadata(frame.pixel_bounds)


class SatelliteSurveyTests(unittest.TestCase):
    def test_ellipsoidal_projection_and_candidate_grid(self):
        source = (82.9208, 55.0301)
        x, y = survey.forward(*source)
        left, _, _, top = survey.projected_bounds((x, y, x, y))
        self.assertAlmostEqual(left, 9230701.232171, places=3)
        self.assertAlmostEqual(top, 7332668.785014, places=3)
        self.assertAlmostEqual(survey.inverse(x, y)[0], source[0], places=9)
        self.assertAlmostEqual(survey.inverse(x, y)[1], source[1], places=9)
        mask = survey.box_polygon("82.9199,55.0290,82.9208,55.0300")
        base = survey.Plan(mask, 320, 240, 15)
        duplicate = survey.Plan(mask + mask, 320, 240, 15)
        self.assertGreater(base.count, 2)
        self.assertEqual(list(base), list(duplicate))
        self.assertEqual(len(set(frame.token for frame in base)), base.count)

    def test_paused_batches_resume_and_deduplicate_the_original(self):
        target = ROOT / "local/screenshots"
        target.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix="survey-test-", dir=target) as temporary:
            provider, plan, stop = OfflineProvider(), sample_plan(), Event()
            with closing(survey.SurveyArchive(Path(temporary), survey.MIB)) as archive:
                once = survey.survey_batch(provider, archive, plan, 2, stop, lambda *_: stop.set())
                self.assertEqual(once, 1)
                stop.clear()
            with closing(survey.SurveyArchive(Path(temporary), survey.MIB)) as archive:
                count = survey.survey_batch(provider, archive, plan, 1, stop, lambda *_: None)
                self.assertEqual(count, 1)
                output = json.loads(archive.export().read_bytes())
                plots = output["features"]
                self.assertEqual(len(plots), 2)
                self.assertEqual(len(list(archive.images.glob("*.png"))), 1)
                self.assertNotEqual(plots[0]["geometry"], plots[1]["geometry"])
                self.assertEqual(plots[0]["properties"]["sha256"], plots[1]["properties"]["sha256"])
                self.assertEqual(archive.db.execute("PRAGMA quick_check").fetchone(), ("ok",))

    def test_wms_uses_authorized_origin_and_lon_lat_bounds(self):
        frame = next(iter(sample_plan()))
        provider = survey.LicensedWms("https://survey.example/wms?TIME=2024-07-01&request=GetCapabilities", "air_photo", "Test license", "EPSG:4326")
        query = parse_qs(urlsplit(survey.wms_url(provider.endpoint, provider.layer, frame, provider.crs)).query)
        self.assertEqual(query["SRS"], ["EPSG:4326"])
        self.assertEqual(query["TIME"], ["2024-07-01"])
        self.assertEqual(query["REQUEST"], ["GetMap"])
        self.assertNotIn("request", query)
        self.assertEqual(query["VERSION"], ["1.1.1"])
        args = list(map(float, query["BBOX"][0].split(",")))
        self.assertTrue(82 < args[0] < args[2] < 83 and 54 < args[1] < args[3] < 56)
        with patch.object(provider.opener, "open", return_value=io.BytesIO(fixture_png(320, 240))):
            _, metadata = provider.capture(frame, Event())
        self.assertEqual(metadata["source_origin"], "https://survey.example")
        self.assertEqual(metadata["coordinate_crs"], "EPSG:4326")
        self.assertNotIn("TIME", json.dumps(metadata))

    def test_only_the_requested_satellite_view_is_captured(self):
        frame = next(iter(sample_plan()))
        chrome = survey.SurveyChrome()
        chrome.page = "fixture"
        png = fixture_png(640, 480)
        state = {"center": ",".join(map(str, frame.center)), "layer": "sat", "zoom": "20", "ready": True,
                 "rect": [0, 0, 640, 480], "viewport": [640, 480]}

        class FixtureDevTools:
            def __init__(self, _url):
                pass

            def request(self, name, **_params):
                if name == "Runtime.evaluate":
                    return {"result": {"value": state.copy()}}
                if name != "Page.captureScreenshot":
                    raise RuntimeError(name)
                return {"data": base64.b64encode(png).decode()}

            def close(self):
                pass

        with patch.object(chrome, "local_url", return_value="fixture"), patch.object(survey, "DevTools", FixtureDevTools):
            body, metadata = chrome.capture(frame)
            self.assertEqual(body, png)
            self.assertEqual(metadata["map_window_px"], [0, 0, 640, 480])
            self.assertEqual(metadata["provider"], "Yandex Maps")
            state["layer"] = "sat,skl"
            with self.assertRaisesRegex(ValueError, "Select Satellite"):
                chrome.capture(frame)

    def test_bank_preset_and_direct_polygon_drawing(self):
        bank = survey.read_polygons(survey.REGIONS, survey.DEFAULT_REGION)
        self.assertEqual(survey.Plan(bank, 880, 500, 15).count, 18)
        points = [survey.forward(*point) for point in bank[0][0][:3]]
        polygon = drawn_polygon(points)
        self.assertEqual(polygon[0][0][0], polygon[0][0][-1])
        self.assertTrue(survey.Plan(polygon).count)
        with self.assertRaisesRegex(ValueError, "cross"):
            drawn_polygon([(100, 100), (200, 200), (100, 200), (200, 100)])

    def test_aggregate_cap_counts_temporary_files_and_retirement_protects_other_zones(self):
        target = ROOT / "local/screenshots"
        target.mkdir(parents=True, exist_ok=True)
        polygons = survey.read_polygons(survey.REGIONS, survey.DEFAULT_REGION)
        with TemporaryDirectory(prefix="survey-zone-test-", dir=target) as temporary:
            workspace = Path(temporary)
            a = survey.save_zone(workspace, "First block", polygons)
            b = survey.save_zone(workspace, "Second block", polygons)
            self.assertIn("First block", survey.zone_names(workspace))
            self.assertEqual(survey.zone_polygons(workspace, "First block"), polygons)
            frame = next(iter(sample_plan()))
            body = fixture_png(frame.width, frame.height)
            metadata = survey.frame_metadata(frame.pixel_bounds)
            with closing(survey.SurveyArchive(a, survey.MIB)) as archive, closing(survey.SurveyArchive(b)) as other:
                temp = a / "preview-temp.part"
                temp.write_bytes(bytes(768 * 1024))
                with self.assertRaisesRegex(ValueError, "aggregate zone limit"):
                    archive.store("frame A", body, metadata)
                temp.unlink()
                _, image_a = archive.store("frame A", body, metadata)
                _, image_b = other.store("frame B", body, metadata)
                extra = a / "frames" / "owned-extraction.png"
                extra.write_bytes(body)
                report = json.loads(archive.retire().read_bytes())
                self.assertEqual(report["status"], "retired")
                self.assertEqual(report["original_bytes"], len(body))
                self.assertTrue((a / "camera-footprints.geojson").is_file())
                self.assertTrue(extra.is_file())
                self.assertTrue(image_b.is_file())
                self.assertFalse(image_a.exists())
                with self.assertRaisesRegex(ValueError, "retired"):
                    archive.store("frame C", body, metadata)


if __name__ == "__main__":
    unittest.main()
