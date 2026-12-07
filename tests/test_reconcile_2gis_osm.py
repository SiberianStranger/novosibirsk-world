"""Unit and local read-only DB reconciliation tests for 2GIS vs OSM pipelines."""

from __future__ import annotations

import base64
import importlib
import json
from pathlib import Path
import sqlite3
import struct
import sys
import types
import unittest

try:
    from shapely.geometry import Polygon
    HAS_SHAPELY = True
except ModuleNotFoundError:
    Polygon = None  # type: ignore[assignment]
    HAS_SHAPELY = False

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/geo"))

if "osmium" not in sys.modules:
    try:
        import osmium  # noqa: F401
    except ModuleNotFoundError:
        sys.modules["osmium"] = types.SimpleNamespace(
            geom=types.SimpleNamespace(WKBFactory=lambda: None),
            io=types.SimpleNamespace(ThreadPool=lambda n: None),
            filter=types.SimpleNamespace(KeyFilter=lambda *a: None),
        )

p2_import = importlib.import_module("p2_import")
reconcile = importlib.import_module("reconcile_2gis_osm") if HAS_SHAPELY else None
regional_import = importlib.import_module("regional_import") if HAS_SHAPELY else None


def decode_nskvl1(b64: str) -> dict[str, tuple[str, str]]:
    raw = base64.b64decode(b64)
    assert raw[:6] == b"NSKVL1"
    cursor = 6

    def take():
        nonlocal cursor
        val = 0
        shift = 0
        while True:
            b = raw[cursor]
            cursor += 1
            val |= (b & 127) << shift
            if b < 128:
                return val
            shift += 7

    out = {}
    for kind in ("way", "relation"):
        n = take()
        prev = 0
        for _ in range(n):
            prev += take()
            code = raw[cursor]
            cursor += 1
            out[f"{kind}/{prev}"] = (reconcile.PROFILES[code & 15], reconcile.PROFILES[code >> 4])
    assert cursor == len(raw)
    return out


class ReconcileUnitTests(unittest.TestCase):
    @unittest.skipUnless(HAS_SHAPELY, "shapely required")
    def test_purpose_mapping_covers_cp1251_variants(self):
        self.assertEqual(reconcile.map_purpose("Жилой дом"), "home")
        self.assertEqual(reconcile.map_purpose("Магазин"), "retail")
        self.assertEqual(reconcile.map_purpose("(кола"), "school")
        self.assertEqual(reconcile.map_purpose("В№З"), "school")
        self.assertEqual(reconcile.map_purpose("Детский садЬ ясли"), "school")
        self.assertEqual(reconcile.map_purpose("(иномонтаж"), "industrial")
        self.assertEqual(reconcile.map_purpose("Гараж"), "dark")
        self.assertEqual(reconcile.map_purpose("Сооружение"), "unknown")

    @unittest.skipUnless(HAS_SHAPELY, "shapely required")
    def test_parse_gpkg_geom_round_trip(self):
        poly = Polygon([(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)])
        wkb = poly.wkb
        blob = b"GP\x00\x02" + struct.pack("<I4d", 32644, 0.0, 10.0, 0.0, 10.0) + wkb
        parsed = reconcile.parse_gpkg_geom(blob)
        self.assertAlmostEqual(parsed.area, 100.0)
        with self.assertRaises(ValueError):
            reconcile.parse_gpkg_geom(b"BAD\x00")

    @unittest.skipUnless(HAS_SHAPELY, "shapely required")
    def test_encode_visual_delta_round_trip(self):
        sample = {
            "way/52078698": ("home", "retail"),
            "way/100": ("office", "office"),
            "relation/3848544": ("retail", "retail"),
        }
        encoded = reconcile.encode_visual_delta_b64(sample)
        self.assertEqual(decode_nskvl1(encoded), sample)

    def test_importers_preserve_enriched_osm_tags_and_corroboration(self):
        ring = [(0.0, 0.0), (20.0, 0.0), (20.0, 12.0), (0.0, 12.0), (0.0, 0.0)]
        corroborated = {"height": 16.5, "levels": 5, "heightSource": "corroborated-storey-estimate", "seriesGroup": "1-468"}
        b_default = p2_import.building_record(
            "way/101", "apartments",
            {"roof:shape": "gabled", "building:colour": "#d8c6a8", "building:material": "panel", "start_date": "1974"},
            [ring], corroborated,
        )
        self.assertEqual(b_default["height"], 16.5)
        self.assertEqual(b_default["levels"], 5)
        self.assertEqual(b_default["heightSource"], "corroborated-storey-estimate")
        self.assertEqual(b_default["roofShape"], "gabled")
        self.assertEqual(b_default["buildingColour"], "#d8c6a8")
        self.assertEqual(b_default["buildingMaterial"], "panel")
        self.assertEqual(b_default["startDate"], "1974")
        self.assertEqual(b_default["seriesGroup"], "1-468")

        # Explicit OSM height must never be overridden by 2GIS corroboration
        b_explicit = p2_import.building_record("way/102", "apartments", {"height": "22.4"}, [ring], corroborated)
        self.assertEqual(b_explicit["height"], 22.4)
        self.assertEqual(b_explicit["heightSource"], "osm-height")

        # P2 osm_geometry preserves lit=yes, barrier=fence, natural=tree_row
        nodes = {
            "1": (0.0, 0.0), "2": (40.0, 0.0),
            "3": (5.0, 5.0), "4": (25.0, 5.0),
            "5": (5.0, 10.0), "6": (25.0, 10.0),
        }
        ways = {
            "10": (["1", "2"], {"highway": "residential", "lit": "yes", "name": "Test Street"}),
            "11": (["3", "4"], {"barrier": "fence"}),
            "12": (["5", "6"], {"natural": "tree_row"}),
        }
        geom, _ = p2_import.osm_geometry(nodes, ways, {}, (-100, -100, 100, 100))
        self.assertEqual(geom["roads"][0]["lit"], "yes")
        kinds = {p["kind"]: p for p in geom["points"]}
        self.assertIn("barrier", kinds)
        self.assertEqual(kinds["barrier"]["barrier"], "fence")
        self.assertIn("tree_row", kinds)

        if HAS_SHAPELY:
            # RegionalTiles preserves point kinds and line lit tag
            from shapely.geometry import LineString, box
            tile_poly = box(0, 0, 2048, 2048)
            with sqlite3.connect(":memory:") as store:
                rt = regional_import.RegionalTiles(store, {(0, 0): (tile_poly, None)}, tile_poly, 2048)
                rt.line("way/10", LineString([(10, 10), (50, 10)]), {"highway": "secondary", "lit": "yes"}, "roads", "secondary", 7.0, "class-estimate")
                rt.linear_point("way/11", LineString([(10, 20), (30, 20)]), {"barrier": "wall"}, "barrier")
                rt.linear_point("way/12", LineString([(10, 30), (30, 30)]), {"natural": "tree_row"}, "tree_row")
                road_row = json.loads(store.execute("SELECT payload FROM features WHERE layer='roads'").fetchone()[0])
                self.assertEqual(road_row["lit"], "yes")
                point_rows = [json.loads(r[0]) for r in store.execute("SELECT payload FROM features WHERE layer='points'").fetchall()]
                self.assertEqual({r["kind"] for r in point_rows}, {"barrier", "tree_row"})


@unittest.skipUnless(HAS_SHAPELY, "shapely required")
class LocalDatabaseReconciliationTests(unittest.TestCase):
    WORLD = Path(r"C:\!Claude\NovosibirskNext058\apps\web\public\world")
    GPKG = Path(r"C:\!Claude\2GIS-Novosibirsk\2GIS-Novosibirsk-buildings-2026-06.gpkg")
    HOUSING_DB = Path(r"C:\!Claude\NovosibirskBuildingData055\local\building-typology-complete.sqlite")
    DIR_DB = Path(r"C:\!Claude\NovosibirskBuildingData055\local\twogis-building-directory.sqlite")
    DGDAT = Path(r"C:\!Claude\2GIS-Novosibirsk\2026-06\Data_Novosibirsk.dgdat")

    def test_p2_height_corroboration_and_dgdat_retail_against_readonly_dbs(self):
        if not (self.WORLD.exists() and self.GPKG.exists() and self.DGDAT.exists() and self.DIR_DB.exists()):
            self.skipTest("Local read-only 2GIS/world archives not present")
        p2_buildings = reconcile.load_world_buildings(self.WORLD, layers=("p2",))
        summary, corroborated = reconcile.corroborate_heights(p2_buildings, self.GPKG)
        self.assertGreaterEqual(summary["defaultEstimateCorroborated"], 900)
        self.assertIsNotNone(summary["knownMedianAbsDeltaM"])
        self.assertLessEqual(summary["knownMedianAbsDeltaM"], 0.6)

        retail_flags, dir_profiles = reconcile.extract_dgdat_retail_flags(self.DGDAT, self.DIR_DB, p2_buildings)
        self.assertGreater(len(retail_flags), 800)
        self.assertGreater(sum(1 for v in retail_flags.values() if v["retailCount"] > 0), 700)
        self.assertGreater(len(dir_profiles), 1500)

        twogis_profiles, series_groups = reconcile.extract_housing_db_evidence(self.HOUSING_DB)
        self.assertGreater(len(twogis_profiles), 10000)
        self.assertGreater(len(series_groups), 400)


if __name__ == "__main__":
    unittest.main()
