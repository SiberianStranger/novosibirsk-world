"""Check the fixed eastern and net-new western height editions at their shared boundary."""

import argparse
from collections import Counter
from functools import lru_cache
import json

import numpy as np

from acquire import digest, dump_json
from east_inputs import EAST
from east_pack import decode_member
from west_inputs import COMBINED_ADDRESSES, WEST, load_plan


def load_tiles(root):
    file = root / "manifest.json"
    manifest = json.loads(file.read_text(encoding="utf-8"))
    checked = json.loads((root / "verification.json").read_text(encoding="utf-8"))
    if digest(file) != checked["manifestSha256"]:
        raise ValueError(f"Unverified terrain manifest: {file}")
    tiles = {}
    for ref in manifest["packs"]:
        index = root / ref["index"]
        if digest(index) != ref["indexSha256"]:
            raise ValueError(f"Invalid pack index: {index}")
        pack = json.loads(index.read_text(encoding="utf-8"))
        binary = index.parent / pack["file"]
        for row in pack["tiles"]:
            address = row["ix"], row["iz"]
            if address in tiles:
                raise ValueError(f"Repeated terrain address: {address}")
            keys = ("spacingM", "offset", "bytes", "rawBytes", "sha256")
            tiles[address] = binary, tuple(row[k] for k in keys)
    if len(tiles) != checked["patches"]:
        raise ValueError("Pack indices differ from the verified tile count")
    return file, manifest, checked, tiles


@lru_cache(maxsize=12)
def tile_samples(binary, fields):
    row = dict(zip(("spacingM", "offset", "bytes", "rawBytes", "sha256"), fields))
    with binary.open("rb") as stream:
        stream.seek(row["offset"])
        return decode_member(stream, row)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-diagnostics", action="store_true", help="Record raw source edge discrepancies for the delivery stitch")
    args = parser.parse_args()
    plan = load_plan()
    earth = json.loads(COMBINED_ADDRESSES.read_text(encoding="utf-8"))
    east_file, east, ea, east_tiles = load_tiles(EAST / "coarse-height-packs")
    west_file, west, we, west_tiles = load_tiles(WEST / "coarse-height-packs")
    for key in ("horizontalCrs", "verticalCrs", "originEastNorthHeightM", "patchSizeM", "heightScaleM", "axes"):
        if east[key] != west[key]:
            raise ValueError(f"Terrain editions have different grid metadata: {key}")
    if east_tiles.keys() & west_tiles.keys() or east_tiles.keys() | west_tiles.keys() != {tuple(a) for a in earth["addresses"]}:
        raise ValueError("The two height editions do not form the accepted oblast address set")

    edges = Counter()
    differences = []
    for (ix, iz), w in west_tiles.items():
        for address, side, opposite in (((ix - 1, iz), (slice(None), 0), (slice(None), -1)),
                                        ((ix + 1, iz), (slice(None), -1), (slice(None), 0)),
                                        ((ix, iz - 1), (0, slice(None)), (-1, slice(None))),
                                        ((ix, iz + 1), (-1, slice(None)), (0, slice(None)))):
            e = east_tiles.get(address)
            if e is None:
                continue
            ws, es = w[1][0], e[1][0]
            common = max(ws, es)
            a = tile_samples(*w)[side][::common // ws]
            b = tile_samples(*e)[opposite][::common // es]
            delta = a.astype(np.int32) - b.astype(np.int32)
            if np.any(delta):
                differences.append({"west": [ix, iz], "east": list(address), "sharedSpacingM": common,
                                    "differentNodes": int(np.count_nonzero(delta)),
                                    "maxDifferenceM": int(np.abs(delta).max()) * east["heightScaleM"]})
            edges[f"{min(ws, es)}/{common}"] += 1

    report = {"schema": 1, "combinedGeometryAddressSha256": plan["combinedAddressSha256"],
              "combinedTerrainTiles": len(east_tiles) + len(west_tiles), "duplicateTerrainAddresses": 0,
              "missingTerrainAddresses": 0, "eastManifest": str(east_file), "eastManifestSha256": ea["manifestSha256"],
              "westManifest": str(west_file), "westManifestSha256": we["manifestSha256"],
              "crossEditionSharedEdges": sum(edges.values()), "crossEdgesBySpacingM": dict(edges),
              "rawCrossEdgesWithDifference": len(differences),
              "maxRawCrossEdgeDifferenceM": max((row["maxDifferenceM"] for row in differences), default=0),
              "rawDifferentEdges": differences,
              "combinedVerifiedSharedEdges": ea["verifiedSharedEdges"] + we["verifiedSharedEdges"]
                                             + sum(edges.values()) - len(differences),
              "combinedCompressedPayloadBytes": ea["compressedBytes"] + we["compressedBytes"],
              "combinedRawHeightBytes": ea["rawBytes"] + we["rawBytes"]}
    dump_json(WEST / "combined-coverage-verification.json", report)
    print(json.dumps({k: v for k, v in report.items() if k != "rawDifferentEdges"}), flush=True)
    if differences and not args.source_diagnostics:
        raise ValueError(f"Delivery must reconcile {len(differences)} raw east-west edge profiles")


if __name__ == "__main__":
    main()
