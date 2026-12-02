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
from satellite_basemap import TileCache, map_lonlat, map_point, visible_tiles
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
    def test_basemap_displays_city_and_distant_view_in_web_mercator(self):
        bank = (82.9193, 55.0297)
        berdsk = (83.1002, 54.7582)
        for source in (bank, berdsk):
            with self.subTest(source=source):
                for actual, expected in zip(map_lonlat(*map_point(*source)), source):
                    self.assertAlmostEqual(actual, expected, places=8)
        views = []
        for source, zoom in [(bank, 18), (bank, 11), (berdsk, 13)]:
            x, y = (coordinate * 2 ** (zoom - 20) for coordinate in map_point(*source))
            tiles = visible_tiles(zoom, x - 300, y - 200, 600, 400)
            self.assertIn((zoom, int(x // 256), int(y // 256)), tiles)
            self.assertLessEqual(len(tiles), 12)
            views.append(tiles)
        self.assertFalse(set(views[0]) & set(views[1]))
        self.assertFalse(set(views[0]) & set(views[2]))

    def test_basemap_cache_reuses_tile_and_sends_app_identification(self):
        class TileResponse(io.BytesIO):
            headers = {"Cache-Control": "max-age=3600", "ETag": '"test"'}

        target = ROOT / "local/screenshots"
        target.mkdir(parents=True, exist_ok=True)
        body = fixture_png(256, 256)
        with TemporaryDirectory(prefix="survey-map-test-", dir=target) as temporary:
            path = Path(temporary) / "osm.sqlite3"
            with patch("satellite_basemap.urlopen", return_value=TileResponse(body)) as download:
                with closing(TileCache(path)) as cache:
                    self.assertEqual(cache.load((11, 1495, 646)), body)
                with closing(TileCache(path)) as cache:
                    self.assertEqual(cache.load((11, 1495, 646)), body)
                self.assertEqual(download.call_count, 1)
                request = download.call_args.args[0]
                self.assertEqual(request.get_header("User-agent"), survey.APP_USER_AGENT)
                self.assertTrue(request.full_url.startswith("https://tile.openstreetmap.org/11/"))

    def test_chrome_admission_and_startup_report_distinct_operator_actions(self):
        record = dict(label="satellite-browser", available_mib=1320, commit_free_mib=7950)
        busy = survey.chrome_startup_error(json.dumps({**record, "action": "busy"}), 75)
        memory = survey.chrome_startup_error(json.dumps({**record, "action": "refused"}), 75)
        self.assertIn("другой защищённой", busy)
        self.assertIn("1320 МиБ ОЗУ", memory)
        panorama_record = {**record, "label": "panorama-viewport", "action": "refused",
                           "required_available_mib": 1280, "required_commit_free_mib": 2560}
        panorama_memory = survey.chrome_startup_error(json.dumps(panorama_record), 75, "panorama-viewport")
        self.assertIn("1280 МиБ свободной ОЗУ и 2560 МиБ резерва", panorama_memory)
        self.assertIn("Откройте кадр снова", survey.chrome_startup_error(json.dumps({
            **panorama_record, "action": "stopped_at_reserve",
        }), 75, "panorama-viewport"))
        self.assertIn("код завершения 17", survey.chrome_startup_error("", 17).lower())
        self.assertIn("25 секунд", survey.chrome_startup_error("", None))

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
        center = ",".join(map(str, frame.center))
        state = {"center": center, "layer": None, "zoom": "20", "ready": True,
                 "url": f"https://yandex.ru/maps/65/novosibirsk/sputnik/?ll={center}&z=20",
                 "rect": [40, 8, 600, 472], "viewport": [640, 480]}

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
            self.assertEqual(metadata["map_window_px"], [40, 8, 600, 472])
            self.assertEqual(metadata["provider"], "Yandex Maps")
            self.assertEqual(metadata["capture_layer"], "satellite")
            self.assertEqual(metadata["source_url"], state["url"])
            left, step_x, _, top, _, step_y = metadata["gdal_geotransform"]
            west, south, east, north = metadata["bbox"]
            self.assertAlmostEqual(left + 40 * step_x, west)
            self.assertAlmostEqual(left + 640 * step_x, east)
            self.assertAlmostEqual(top + 8 * step_y, north)
            self.assertAlmostEqual(top + 480 * step_y, south)
            with self.assertRaisesRegex(ValueError, "Карта"):
                chrome.capture(frame, "map")
            state["url"] = f"https://yandex.ru/maps/65/novosibirsk/?ll={center}&z=20"
            _, map_metadata = chrome.capture(frame, "map")
            self.assertEqual(map_metadata["capture_layer"], "map")
            self.assertEqual(map_metadata["position_id"], metadata["position_id"])
            self.assertEqual(map_metadata["bbox"], metadata["bbox"])
            state["layer"] = "sat,skl"
            with self.assertRaisesRegex(ValueError, "Спутник"):
                chrome.capture(frame)

    def test_both_layers_resume_after_expanding_the_same_zone(self):
        original = survey.box_polygon("82.9199,55.0290,82.9208,55.0300")
        addition = survey.box_polygon("82.9206,55.0292,82.9212,55.0302")
        frame = next(iter(sample_plan()))
        metadata = {**survey.frame_metadata(frame.pixel_bounds), "position_id": frame.token}
        target = ROOT / "local/screenshots"
        target.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix="survey-expand-test-", dir=target) as temporary:
            workspace = Path(temporary)
            zone = survey.save_zone(workspace, "Example", original)
            body = fixture_png(frame.width, frame.height)
            with closing(survey.SurveyArchive(zone)) as archive:
                archive.store(frame.yandex_identity("satellite"), body, {**metadata, "capture_layer": "satellite"})
                self.assertEqual(archive.yandex_coverage(sample_plan()), {"satellite": 1, "map": 0})
            self.assertEqual(survey.expand_zone(workspace, "Example", addition), zone)
            plan = survey.Plan(survey.zone_polygons(workspace, "Example"), 320, 240, 15)
            self.assertGreater(plan.count, sample_plan().count)
            self.assertTrue(set(sample_plan()).issubset(plan))
            with closing(survey.SurveyArchive(zone)) as archive:
                self.assertEqual(archive.yandex_coverage(plan), {"satellite": 1, "map": 0})
                archive.store(frame.yandex_identity("map"), body, {**metadata, "capture_layer": "map"})
            with closing(survey.SurveyArchive(zone)) as archive:
                self.assertEqual(archive.yandex_coverage(plan), {"satellite": 1, "map": 1})
                features = json.loads(archive.export().read_bytes())["features"]
                self.assertEqual({f["properties"]["capture_layer"] for f in features}, {"satellite", "map"})

    def test_bank_preset_and_direct_polygon_drawing(self):
        bank = survey.read_polygons(survey.REGIONS, survey.DEFAULT_REGION)
        self.assertEqual(survey.Plan(bank, 880, 500, 15).count, 18)
        points = [survey.forward(*point) for point in bank[0][0][:3]]
        polygon = drawn_polygon(points)
        self.assertEqual(polygon[0][0][0], polygon[0][0][-1])
        self.assertTrue(survey.Plan(polygon).count)
        with self.assertRaisesRegex(ValueError, "пересекаются"):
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
