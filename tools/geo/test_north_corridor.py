"""Verify the checked-in north corridor passenger geometry and mapped road detail."""

import json
from math import dist
from pathlib import Path
import unittest

WORLD = Path(__file__).resolve().parents[2] / "apps/web/public/world/transit"


class NorthCorridorTest(unittest.TestCase):
    def test_route_34_is_complete_in_both_directions(self):
        data = json.loads((WORLD / "network.json").read_bytes())
        stops = {stop["id"]: stop for stop in data["stops"]}
        routes = [route for route in data["routes"] if route["id"].startswith("nsk-registry/54AV34-0116/")]
        self.assertEqual(len(routes), 2)
        for route, count, expected in zip(routes, (35, 34), (
            ("node/696370843", "node/675639051", "node/660745862", "node/3260414250"),
            ("node/3260414249", "node/660745863", "node/600293568"),
        ), strict=True):
            self.assertFalse(route["partial"])
            self.assertEqual(len(route["stopIds"]), count)
            self.assertEqual(len(route["roadStopPositions"]), count)
            self.assertEqual(sorted(route["stopIds"].index(stop) for stop in expected),
                             [route["stopIds"].index(stop) for stop in expected])
            path = route["path"]
            stops_on_path = [path[0]] + [
                path[leg["lastPathIndex"]] for leg in route["provenance"]["legs"]
            ]
            self.assertEqual(stops_on_path, route["roadStopPositions"])
            self.assertGreater(sum(dist(a, b) for a, b in zip(path, path[1:])), 18000)
            self.assertTrue(all("Площадь Ленина" not in stops[stop]["name"] for stop in route["stopIds"]))

    def test_corridor_contains_calinin_roundabout_and_northern_platforms(self):
        data = json.loads((WORLD / "north-corridor.json").read_bytes())
        roads = {road["osmId"]: road for road in data["roads"]}
        roundabout = []
        for way in (23337115, 97949090, 97949094, 97949095, 157849285, 157868757, 157868758, 309970150):
            road = roads[f"way/{way}"]
            roundabout.append(road["points"])
            tags = road["tags"]
            self.assertEqual((tags["junction"], tags["oneway"], tags["lanes"]), ("roundabout", "yes", "3"))
        self.assertEqual(sorted(line[0] for line in roundabout), sorted(line[-1] for line in roundabout))
        features = {point["id"]: point for point in data["points"]}
        for identifier in (660745862, 660745863, 3260414250, 3260414249, 675639051, 600293568):
            self.assertEqual(features[f"node/{identifier}"]["kind"], "transport-stop")
        self.assertEqual(features["node/11983647262"]["position"], [-567.84, -3364.23])
        self.assertTrue(any(row["osmId"] == "way/51916603" for row in data["buildings"]))
        self.assertTrue({"street-lamp", "crossing", "traffic-signal", "bench"} <=
                        {row["kind"] for row in features.values()})
        for layer in ("roads", "paths", "rail", "buildings", "surfaces", "points"):
            self.assertTrue(data[layer])


if __name__ == "__main__":
    unittest.main()
