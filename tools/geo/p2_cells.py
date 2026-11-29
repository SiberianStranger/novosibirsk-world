"""Read the logical P2 cells from individual files and shared packages."""

import json
from collections import Counter


LAYERS = ('buildings', 'surfaces', 'roads', 'paths', 'points')


def decode_pack(payload):
    if payload['schemaVersion'] == 1:
        return payload['cells']
    if payload['schemaVersion'] != 2:
        raise ValueError('Unsupported cell package format')
    features = payload['features']
    result = {}
    for identifier, packed in payload['cells'].items():
        result[identifier] = {**packed, **{layer: [features[layer][index] for index in packed[layer]] for layer in LAYERS}}
    return result


def read_cells(directory, manifest):
    packs = {}
    remaining=Counter(row["url"] for row in manifest["cells"])
    for row in manifest["cells"]:
        url = row["url"]
        if url.startswith("packs/"):
            if url not in packs:
                packs[url] = decode_pack(json.loads((directory / url).read_bytes()))
            yield packs[url][row["id"]]
            remaining[url]-=1
            if remaining[url]==0:
                del packs[url]
        else:
            yield json.loads((directory / url).read_bytes())
