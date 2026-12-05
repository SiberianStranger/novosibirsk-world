"""Make resumable, local GLB derivatives from an asset-library catalogue."""

import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess

from library_inventory import checked_copy, glb_inventory, read_json, sha256, utc_now, write_json


DEFAULT_BUDGET = (768, 4000, 1200, 0.004)
CATEGORY_BUDGETS = {
    "building": (1536, 16000, 4500, 0.005),
    "vehicle": (1024, 18000, 5000, 0.004),
    "character": (1536, 16000, 6000, 0.003),
    "vegetation": (1024, 7500, 2100, 0.003),
    "terrain": (1024, 6000, 1600, 0.006),
}
LABELS = {
    "normalized": "Normalized GLB",
    "optimized": "Optimized near GLB",
    "lod-far": "Far LOD GLB",
}


def relative(root, path):
    target = path.resolve()
    if not target.is_relative_to(root):
        raise ValueError(f"Library path escapes its root: {path.name}")
    return target.relative_to(root).as_posix()


def description_from_geometry(asset):
    if asset["description"]:
        return
    if asset["kind"] == "model" and asset["tags"]:
        groups = ", ".join(asset["tags"])
        asset["description"] = f"Probable category from filename: {groups}."
        asset["confidence"] = "low"


def derivative(asset, variant, root):
    item = dict(variant)
    path = Path(item["path"])
    item["path"] = relative(root, path)
    item["sha256"] = item.get("sha256") or sha256(path)
    item["bytes"] = path.stat().st_size
    item["format"] = path.suffix.lower().lstrip(".")
    if item["format"] == "glb":
        actual = glb_inventory(path)
        item.update({key: actual[key] for key in ("triangles", "vertices", "renderedTriangles", "renderedVertices",
                                                   "materials", "textures", "animations", "skins")})
    asset["variants"].append(item)


def reuse_variants(root, assets, inputs):
    cars = read_json(root / "zhiguli" / "manifest.json", [])
    by_sha = {file["sha256"]: asset for asset in assets for file in asset["files"]}
    for car in cars:
        asset = by_sha.get(car["source"]["sourceSHA256"])
        if not asset:
            continue
        for variant in car["variants"]:
            variant = dict(variant)
            variant["id"] = "optimized-car-" + variant["id"]
            path = Path(variant["path"])
            if path.is_file():
                digest = variant.get("sha256") or sha256(path)
                target = root / "variants" / asset["id"] / "game" / (digest[:16] + path.suffix)
                checked_copy(path, target, digest)
                variant["path"] = target
                derivative(asset, variant, root)
    by_id = {asset["id"]: asset for asset in assets}
    for item in inputs.get("reuse", []):
        file = Path(item["source"])
        if not file.is_file() or item["asset"] not in by_id:
            continue
        asset = by_id[item["asset"]]
        target = root / "variants" / asset["id"] / (item["id"] + file.suffix)
        checked_copy(file, target, sha256(file))
        derivative(asset, {**{key: value for key, value in item.items() if key not in {"source", "asset"}},
                           "path": target}, root)


def save_catalogue(root, catalogue, progress):
    import_jobs = read_json(root / "imports.json", {}).get("jobs", {})
    for asset in catalogue["assets"]:
        description_from_geometry(asset)
        variants = {variant["id"]: variant for variant in asset["variants"]}
        asset["variants"] = list(variants.values())
        ids = tuple(variants)
        if any(value.startswith(("optimized", "lod")) for value in ids):
            asset["status"] = "optimized"
        elif any(value.startswith("normalized") for value in ids):
            asset["status"] = "normalized"
        elif asset["kind"] == "texture" and variants:
            asset["status"] = "normalized"
        elif asset["kind"] == "model" and not any(item["format"] == "glb" for item in variants.values()):
            attempts = [job for key, job in import_jobs.items() if key.startswith(asset["id"] + "/")]
            if any(job["status"] == "unsupported" for job in attempts):
                asset["status"] = "unsupported"
            elif any(job["status"] == "failed" for job in attempts):
                asset["status"] = "failed"
            base = [line for line in asset["notes"] if not line.startswith("Local import:")]
            errors = sorted({job.get("reason", "Import interrupted") for job in attempts
                             if job["status"] != "done"})
            asset["notes"] = base + ["Local import: " + value.split("\n", 1)[0][:240] for value in errors]
    catalogue["generatedAt"] = utc_now()
    catalogue["inventory"]["statuses"] = dict(Counter(asset["status"] for asset in catalogue["assets"]))
    write_json(root / "processing.json", progress)
    write_json(root / "catalogue.json", catalogue)


def settings_for(asset, config):
    limits = next((CATEGORY_BUDGETS[tag] for tag in CATEGORY_BUDGETS if tag in asset["tags"]),
                  DEFAULT_BUDGET)
    texture, budget, far, error = limits
    return {
        "textureSize": texture, "triangleBudget": budget, "farBudget": far, "error": error,
        **config.get("settings", {}).get(asset["id"], {}),
    }


def normalize(root, asset, source, input_path, config, tooling, imported=None):
    variant_key = imported["sourceKey"] if imported else source["sha256"][:12]
    directory = root / "variants" / asset["id"] / variant_key
    directory.mkdir(parents=True, exist_ok=True)
    report_path = directory / "processing.json"
    variants = ["normalized.glb", "optimized.glb", "lod-far.glb"]
    settings = {
        **settings_for(asset, config),
        "lodOutput": str(directory / variants[1]), "farOutput": str(directory / variants[2]),
    }
    entry = {"settings": settings, "inputSHA256": sha256(input_path),
             "toolSHA256": sha256(Path(__file__).with_name("library_normalize.mjs"))}
    report = read_json(report_path, {})
    if report.get("entry") != entry or not all(Path(x["path"]).is_file() for x in report.get("variants", [])):
        command = ["node", str(Path(__file__).with_name("library_normalize.mjs")), str(tooling),
                   str(input_path), str(directory / variants[0]), str(report_path), json.dumps(settings)]
        with (directory / "conversion.log").open("w", encoding="utf-8") as log:
            subprocess.run(command, stdout=log, stderr=log, timeout=180, check=True)
        report = read_json(report_path, {})
        report["entry"] = entry
        write_json(report_path, report)
    for variant in report["variants"]:
        derivative(asset, {
            **variant, "id": variant["id"] + "-" + variant_key,
            "label": LABELS[variant["id"]] + (f' · {Path(imported["member"]).stem}' if
                                             imported and imported.get("member") else ""),
            "sourceSHA256": source["sha256"],
            "conversion": relative(root, report_path), "sourceMember": imported.get("member") if imported else None,
        }, root)
    if imported:
        material_report = read_json(root / imported["report"], {})
        for name in material_report.get("unresolvedImages", []):
            dependency = {"file": name, "role": "missing-external-texture", "model": source["name"]}
            if dependency not in asset["dependencies"]:
                asset["dependencies"].append(dependency)
        if missing := material_report.get("unresolvedImages", []):
            note = f'{source["name"]}: {len(missing)} external textures referenced by the source are absent.'
            if note not in asset["notes"]:
                asset["notes"].append(note)
        if static_split := material_report.get("staticSplit"):
            note = f'Static import reconstructed from {static_split["parts"]} exported scene sections.'
            if note not in asset["notes"]:
                asset["notes"].append(note)
    return [{"path": relative(root, Path(variant["path"])), "triangles": variant["triangles"],
             "bytes": variant["bytes"]} for variant in report["variants"]]


def run(args):
    root = args.library.resolve()
    catalogue = read_json(root / "catalogue.json", {})
    config = read_json(root / "processing-inputs.json", {})
    progress = read_json(root / "processing.json", {"schemaVersion": 1, "jobs": {}})
    reuse_variants(root, catalogue["assets"], config)
    save_catalogue(root, catalogue, progress)
    if args.catalogue_only:
        return
    jobs = []
    for asset in catalogue["assets"]:
        if args.asset and asset["id"] not in args.asset:
            continue
        for original in {item["sha256"]: item for item in asset["files"]}.values():
            if original["bytes"] > args.max_bytes:
                continue
            source = root / original["path"]
            if source.suffix.lower() == ".glb" and original.get("model") and not original["model"]["dependencies"]:
                if not args.imports_only:
                    jobs.append((asset, original, source, None))
    for item in config.get("imports", []):
        asset = next(asset for asset in catalogue["assets"] if asset["id"] == item["asset"])
        source = next(file for file in asset["files"] if file["name"] == item["file"])
        if args.asset and asset["id"] not in args.asset:
            continue
        imported = root / item["path"]
        if not args.no_imports and imported.is_file() and imported.stat().st_size <= args.max_bytes:
            jobs.append((asset, source, imported, item))
    jobs.sort(key=lambda job: job[2].stat().st_size)
    for asset, source, path, imported in jobs:
        key = asset["id"] + "/" + (imported["sourceKey"] if imported else source["sha256"])
        if args.skip_failed and progress["jobs"].get(key, {}).get("status") in {"failed", "started"}:
            continue
        progress["jobs"][key] = {"status": "started", "date": utc_now(), "source": source["name"]}
        save_catalogue(root, catalogue, progress)
        try:
            variants = normalize(root, asset, source, path, config, root / "tooling", imported)
            progress["jobs"][key].update(status="done", variants=variants)
            print(f'{asset["id"]}: {[(x["triangles"], x["bytes"]) for x in variants]}', flush=True)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            reason = (f"Converter exited with code {error.returncode}" if isinstance(error, subprocess.CalledProcessError)
                      else str(error))
            progress["jobs"][key].update(status="failed", error=reason)
            print(f'{asset["id"]}: {reason}', flush=True)
        save_catalogue(root, catalogue, progress)
    for asset in catalogue["assets"]:
        asset["notes"] = [line for line in asset["notes"] if not line.startswith("Conversion failed for:")]
        failures = [job for key, job in progress["jobs"].items() if key.startswith(asset["id"] + "/")
                    and job["status"] == "failed"]
        if failures:
            message = "Conversion failed for: " + ", ".join(job["source"] for job in failures)
            if message not in asset["notes"]:
                asset["notes"].append(message)
    save_catalogue(root, catalogue, progress)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path)
    parser.add_argument("--asset", action="append")
    parser.add_argument("--max-bytes", type=int, default=200 * 1024 * 1024)
    parser.add_argument("--skip-failed", action="store_true")
    parser.add_argument("--imports-only", action="store_true")
    parser.add_argument("--no-imports", action="store_true")
    parser.add_argument("--catalogue-only", action="store_true", help="Refresh the index of already available variants.")
    run(parser.parse_args())
