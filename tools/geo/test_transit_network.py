"""Regression checks for transport fragment ordering and runtime route geometry."""

import importlib
from pathlib import Path
import unittest
import json

dgdat = importlib.import_module("dgdat-transit")
network = importlib.import_module("build-transit-network")
PUBLIC_NETWORK = Path(__file__).resolve().parents[2] / "apps/web/public/world/transit/network.json"


class TransitNetworkTest(unittest.TestCase):
    def test_dgdat_fragments_are_unordered_and_may_be_reversed(self):
        fragments = {
            10: [{"position": [[2, 0], [1.5, 0], [1, 0]]}],
            20: [{"position": [[0, 0], [1, 0]]}],
            30: [{"position": [[3, 0], [2, 0]]}],
        }
        self.assertEqual(
            dgdat.leg_chain([10, 20, 30], fragments, [0, 0], [3, 0]),
            [(0, 0), (1, 0), (1.5, 0), (2, 0), (3, 0)],
        )
        self.assertIsNone(dgdat.leg_chain([20, 30], fragments, [0, 0], [3, 0]))

    def test_osm_does_not_bridge_a_missing_or_reversed_oneway(self):
        one = ("w", 1, "", {"highway": "primary", "oneway": "yes"}, None)
        two = ("w", 2, "", {"highway": "primary", "oneway": "yes"}, None)
        ways = {1: [(10, (0, 0)), (11, (0, 1))], 2: [(12, (0, 2)), (11, (0, 1))]}
        self.assertEqual(network.route_ways([one, two], ways, "bus"), [[ways[1]], [ways[2]]])

    def test_public_network_retains_attribution_and_stop_links(self):
        data = json.loads(PUBLIC_NETWORK.read_bytes())
        self.assertEqual(data["sources"][0]["license"], "ODbL-1.0")
        self.assertEqual(data["origin"], network.ORIGIN)
        stops = {stop["id"] for stop in data["stops"]}
        self.assertEqual(len(stops), len(data["stops"]))
        self.assertGreater(sum(route["mode"] == "bus" for route in data["routes"]), 100)
        for route in data["routes"]:
            self.assertGreaterEqual(len(route["stopIds"]), 2)
            self.assertTrue(stops.issuperset(route["stopIds"]))
            self.assertEqual(len(route["stopIds"]), len(route["roadStopPositions"]))
            self.assertEqual(route["path"][0], route["roadStopPositions"][0])
            self.assertEqual(route["path"][-1], route["roadStopPositions"][-1])


if __name__ == "__main__":
    unittest.main()
