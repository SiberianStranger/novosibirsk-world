"""Exercise strict address joins and building evidence resolution."""

import importlib
import sqlite3
import unittest

catalogue = importlib.import_module("build-building-typology")


class BuildingTypologyTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(catalogue.SCHEMA)
        self.db.executemany("INSERT INTO source VALUES(?,?,NULL,NULL)",
                            (("osm", "https://www.openstreetmap.org/"), ("repair", "https://example.com/")))
        self.db.executemany("INSERT INTO building VALUES(?,1,0,NULL,NULL,NULL,NULL)",
                            (("way/11",), ("way/22",)))

    def put_record(self, source, identifier):
        return catalogue.record(self.db, source, identifier, None, "test", "city", "street", "10")

    def test_address_types_and_qualifiers_remain_distinct(self):
        self.assertEqual(catalogue.street_key("Лазурная ул."), catalogue.street_key("ул. Лазурная"))
        self.assertNotEqual(catalogue.street_key("улица Лазурная"), catalogue.street_key("переулок Лазурный"))
        self.assertEqual(catalogue.house_key("10 корп. 2"), None)
        self.assertEqual(catalogue.house_key("10", "2"), "10к2")
        self.assertNotEqual(catalogue.house_key("10/2"), catalogue.house_key("10", "2"))

    def test_project_codes_come_from_project_text(self):
        self.assertEqual(catalogue.project_code("1-464-А, панельный"), "1-464-А")
        self.assertEqual(catalogue.project_code("1-46"), "1-46")
        self.assertEqual(catalogue.project_code("30.1"), "30.1")
        self.assertIsNone(catalogue.project_code("1967 год, 5 этажей"))
        self.assertEqual(catalogue.normalize("lifts", 0), 0)

    def test_unresolved_address_candidates_do_not_become_assignments(self):
        row = self.put_record("repair", 41)
        catalogue.link_unique(self.db, row, {"way/11", "way/22"}, "exact-address")
        catalogue.add_field(self.db, row, "yearCommissioned", "1976")
        self.assertEqual(self.db.execute("SELECT count(*) FROM match_candidate").fetchone(), (2,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM resolved_field").fetchone(), (0,))

    def test_year_provenance_and_conflicting_values_stay_separate(self):
        items = [self.put_record("repair", 41), self.put_record("repair", 42)]
        for row in items:
            catalogue.link_unique(self.db, row, {"way/11"}, "exact-address")
        catalogue.add_field(self.db, items[0], "yearBuilt", "1975")
        catalogue.add_field(self.db, items[0], "yearCommissioned", "1976")
        catalogue.add_field(self.db, items[1], "yearCommissioned", "1977")
        self.assertEqual(self.db.execute("SELECT field,value,status FROM resolved_field ORDER BY field").fetchall(),
                         [("yearBuilt", "1975", "recorded"), ("yearCommissioned", None, "conflicting")])
        self.assertEqual(self.db.execute("SELECT count(*) FROM field_evidence").fetchone(), (3,))


if __name__ == "__main__":
    unittest.main()
