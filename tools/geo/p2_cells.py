"""Read the logical P2 cells from individual files and shared packages."""

import json
from collections import Counter


def read_cells(directory, manifest):
    packs = {}
    remaining=Counter(row["url"] for row in manifest["cells"])
    for row in manifest["cells"]:
        url = row["url"]
        if url.startswith("packs/"):
            if url not in packs:
                packs[url] = json.loads((directory / url).read_bytes())["cells"]
            yield packs[url][row["id"]]
            remaining[url]-=1
            if remaining[url]==0:
                del packs[url]
        else:
            yield json.loads((directory / url).read_bytes())
