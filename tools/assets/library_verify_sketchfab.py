"""Check model cards through Sketchfab's public model API and keep attribution evidence."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

from library_inventory import read_json, safe_url, utc_now, write_json


def license_code(card):
    url = card.get("url", "")
    if "creativecommons.org/publicdomain/zero/1.0" in url:
        return "CC0-1.0"
    match = re.search(r"creativecommons\.org/licenses/([a-z-]+)/(\d+\.\d+)", url)
    if match:
        return f"CC-{match[1].upper()}-{match[2]}"
    return card.get("label")


def check(task):
    asset_id, uid, original_label = task
    api = f"https://api.sketchfab.com/v3/models/{uid}"
    try:
        with urlopen(api, timeout=12) as response:
            data = json.load(response)
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        return asset_id, {"evidence": [{"kind": "primary-source-api-unavailable", "url": api,
                                      "date": utc_now(), "reason": str(error)}]}
    license_card = data.get("license") or {}
    label = license_code(license_card)
    author = data.get("user") or {}
    attribution = {
        "kind": "primary-source-api", "date": utc_now(), "url": api,
        "reportedLicense": label, "requirements": license_card.get("requirements"),
    }
    result = {"evidence": [attribution]}
    if original_label != "unknown" and label and label.casefold() != original_label.casefold():
        result["evidence"][0]["review"] = "Current licence differs from original GLB attribution."
        return asset_id, result
    if not label or not author.get("displayName"):
        return asset_id, result
    result.update({
        "url": safe_url(data.get("viewerUrl"), public_only=True),
        "title": data["name"], "author": author["displayName"],
        "authorUrl": safe_url(author.get("profileUrl"), public_only=True),
        "license": label, "licenseUrl": safe_url(license_card.get("url")),
        "verified": True, "verification": "primary-source-api",
        "publishedAt": data.get("publishedAt"),
        "credit": f'{data["name"]} by {author["displayName"]} · {label}',
    })
    return asset_id, {key: value for key, value in result.items() if value is not None}


def verify(library):
    catalogue = read_json(library / "catalogue.json", {})
    evidence_file = library / "intake-evidence.json"
    evidence = read_json(evidence_file, {})
    sources = evidence.setdefault("verifiedSources", {})
    tasks = []
    for asset in catalogue["assets"]:
        source = asset["source"]
        match = re.search(r"sketchfab\.com/3d-models/(?:.*-)?([0-9a-f]{32})$", source.get("url") or "")
        if match:
            tasks.append((asset["id"], match[1], source["license"]))
    with ThreadPoolExecutor(max_workers=4) as pool:
        for name, result in pool.map(check, tasks):
            sources[name] = result
    write_json(evidence_file, evidence)
    print("Sketchfab source records checked:", len(tasks))
    print("Card attributions corroborated:", sum(sources[name].get("verified", False) for name, _, _ in tasks))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path)
    verify(parser.parse_args().library)
