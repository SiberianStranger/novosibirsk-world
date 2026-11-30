"""Extract tagged landform lines from an existing OSM PBF without a full node store."""

import argparse
from collections import Counter
from pathlib import Path

import osmium

from acquire import digest, dump_json
from sparse_profile import LAND_FORMS


class TaggedWays(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.ways = {}

    def way(self, way):
        kind = way.tags.get("natural")
        if kind in LAND_FORMS:
            self.ways[way.id] = (kind, [node.ref for node in way.nodes])


class SelectedNodes(osmium.SimpleHandler):
    def __init__(self, ids):
        super().__init__()
        self.ids = ids
        self.positions = {}
        self.settlements = []

    def node(self, node):
        place = node.tags.get("place")
        if (place in {"city", "town", "village"} or node.id in self.ids) and node.location.valid():
            position = {"lon": node.location.lon, "lat": node.location.lat}
            if node.id in self.ids:
                self.positions[node.id] = position
            if place in {"city", "town", "village"}:
                self.settlements.append({"osmId": f"node/{node.id}", "place": place, **position})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    ways = TaggedWays()
    ways.apply_file(str(args.source))
    nodes = SelectedNodes({node for _, refs in ways.ways.values() for node in refs})
    nodes.apply_file(str(args.source))
    elements, unmatched = [], 0
    for identifier, (kind, refs) in ways.ways.items():
        geometry = [nodes.positions.get(ref) for ref in refs]
        if any(node is None for node in geometry):
            unmatched += 1
            continue
        elements.append({"type": "way", "id": identifier, "tags": {"natural": kind}, "geometry": geometry})
    report = {"sourceSha256": digest(args.source), "license": "ODbL-1.0", "source": "OpenStreetMap contributors",
              "unmatchedBoundaryWays": unmatched, "elements": elements, "settlements": nodes.settlements}
    dump_json(args.output, report)
    print(f"{len(elements)} landform ways, {unmatched} with missing boundary nodes, {dict(Counter(r['tags']['natural'] for r in elements))}", flush=True)


if __name__ == "__main__":
    main()
