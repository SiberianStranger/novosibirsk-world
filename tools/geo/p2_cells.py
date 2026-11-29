"""Read the logical P2 cells from individual files and shared packages."""

import json


def read_cells(directory, manifest):
    packs = {}
    for row in manifest["cells"]:
        url = row["url"]
        if url.startswith("packs/"):
            if url not in packs:
                packs[url] = json.loads((directory / url).read_bytes())["cells"]
            yield packs[url][row["id"]]
        else:
            yield json.loads((directory / url).read_bytes())
