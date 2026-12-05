"""Verify that the private catalogue resolves to its recorded files and GLB metrics."""

import argparse
from collections import Counter
import json
from pathlib import Path

from library_inventory import glb_inventory, read_json, sha256, utc_now, write_json


def verify(library, evidence_path):
    root = library.resolve()
    catalogue = read_json(root / "catalogue.json", {})
    evidence = read_json(evidence_path, {})
    errors = []
    ids = set()
    aliases = set()
    hashes = {}
    variant_count = 0

    def verify_file(item, label):
        path = (root / item["path"]).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            errors.append(f"{label}: file missing from library")
            return None
        if path.stat().st_size != item["bytes"]:
            errors.append(f"{label}: file size changed")
        if expected := item.get("sha256"):
            if path not in hashes:
                hashes[path] = sha256(path)
            if hashes[path] != expected:
                errors.append(f"{label}: SHA-256 changed")
        return path

    for asset in catalogue.get("assets", []):
        asset_id = asset["id"]
        if asset_id in ids:
            errors.append(f"{asset_id}: repeated asset ID")
        ids.add(asset_id)
        aliases.update(name.casefold() for name in asset["aliases"])
        for original in asset["files"]:
            verify_file(original, f'{asset_id}/{original["name"]}')
        variants = set()
        for variant in asset["variants"]:
            variant_count += 1
            name = variant["id"]
            label = f"{asset_id}/{name}"
            if name in variants:
                errors.append(f"{label}: repeated variant ID")
            variants.add(name)
            path = verify_file(variant, label)
            if path and variant["format"] == "glb":
                try:
                    actual = glb_inventory(path)
                    for key in ("triangles", "vertices", "renderedTriangles", "renderedVertices",
                                "primitives", "textures", "materials", "skins", "animations"):
                        if variant.get(key) is not None and variant[key] != actual[key]:
                            errors.append(f"{label}: {key} {variant[key]} differs from {actual[key]}")
                    if not actual["triangles"]:
                        errors.append(f"{label}: GLB has no triangles")
                    if actual["dependencies"]:
                        errors.append(f"{label}: GLB has unexpected external dependencies")
                except (OSError, ValueError, KeyError) as error:
                    errors.append(f"{label}: {error}")
        if asset["source"]["verified"] and not asset["source"].get("license"):
            errors.append(f"{asset_id}: verified source has no license")
    requested = {name.casefold() for names in evidence.get("screenshots", {}).values() for name in names}
    errors.extend(f"Screenshot asset missing: {name}" for name in sorted(requested - aliases))
    summary = {
        "date": utc_now(), "assets": len(ids), "variants": variant_count, "sha256Checked": len(hashes),
        "screenshots": len(evidence.get("screenshots", {})), "screenshotFiles": len(requested),
        "licenses": dict(Counter(asset["source"]["license"] for asset in catalogue.get("assets", []))),
        "statuses": dict(Counter(asset["status"] for asset in catalogue.get("assets", []))),
        "errors": errors,
    }
    write_json(root / "verification.json", summary)
    print(json.dumps(summary, ensure_ascii=True))
    return not errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    raise SystemExit(0 if verify(args.library, args.evidence or args.library / "intake-evidence.json") else 1)
