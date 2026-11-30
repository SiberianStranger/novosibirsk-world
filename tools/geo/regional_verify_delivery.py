"""Independently verify every delivered geometry and DEM file and all 65 shared boundary nodes."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import struct


def verify(directory):
    index = json.loads((directory/"manifest.json").read_bytes())
    borders = {}
    checked = set()
    total = 0
    decks = 0
    for row in index["tiles"]:
        paths = [("url", "sha256", "bytes"), ("terrainUrl", "terrainSha256", "terrainBytes")]
        payloads = []
        for path, sha, size in paths:
            name = row[path]
            data = (directory/name).read_bytes()
            if (name in checked or len(data) != row[size] or hashlib.sha256(data).hexdigest() != row[sha] or
                    row[sha][:16] not in name):
                raise ValueError(f"Invalid regional payload {name}")
            checked.add(name)
            payloads.append(gzip.decompress(data))
            total += len(data)
        tile = json.loads(payloads[0])
        if tile["id"] != row["id"] or not tile["coverage"]:
            raise ValueError(f"Invalid geometry header {row['id']}")
        for way in tile["roads"] + tile["paths"]:
            if way.get("bridge"):
                if len(way["points"]) != len(way["deckHeightsM"]):
                    raise ValueError(f"Incomplete deck {way['id']}")
                decks += 1
        heights = struct.unpack("<4225H",payloads[1])
        if 65535 in heights:
            raise ValueError(f"Invalid terrain {row['id']}")
        borders[row["ix"],row["iz"]] = (heights[::65], heights[64::65], heights[:65], heights[-65:])
    edges = 0
    for (x,z), (_, east, _, south) in borders.items():
        for neighbor, left_edge, adjacent_index in [((x+1,z),east,0), ((x,z+1),south,2)]:
            if neighbor in borders:
                if left_edge != borders[neighbor][adjacent_index]:
                    raise ValueError(f"Terrain seam {(x,z)} {neighbor}")
                edges += 1
    if checked != {p.relative_to(directory).as_posix() for p in directory.glob("*/*.bin")}:
        raise ValueError("Unindexed payloads")
    print(json.dumps({"tiles":len(borders), "payloadFiles":len(checked), "payloadBytes":total,
        "checkedEdges":edges,"matchingNodePairs":edges*65,"deckRecords":decks}))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory",type=Path,default=Path("apps/web/public/world/region"),nargs="?")
    verify(p.parse_args().directory)
