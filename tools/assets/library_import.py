"""Stage selected model and texture members and import them to standalone GLB."""

import argparse
import binascii
from hashlib import sha256 as hash_text
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
from zipfile import ZipFile

from library_inventory import glb_inventory, read_json, sha256, utc_now, write_json


IMPORTABLE = (".fbx", ".obj", ".blend", ".glb", ".gltf")
EXTRACTABLE = {"image", "material"}
MAX_STAGED_MEMBER = 220 * 1024 * 1024


def safe_path(root, member):
    name = PurePosixPath(member)
    if name.is_absolute() or ".." in name.parts or any(":" in part for part in name.parts):
        raise ValueError("Invalid archive member path")
    destination = root.joinpath(*name.parts).resolve()
    if not destination.is_relative_to(root):
        raise ValueError("Archive member would escape staging")
    return destination


def verify_crc(path, expected):
    crc = 0
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            crc = binascii.crc32(chunk, crc)
    return f"{crc:08X}" == expected.upper()


def extract(archive_path, entry, stage, seven_zip):
    target = safe_path(stage, entry["name"])
    crc = entry["crc32"]
    if target.is_file() and verify_crc(target, crc):
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(target.name + ".partial")
    if archive_path.suffix.lower() == ".zip":
        with ZipFile(archive_path) as archive:
            original = archive.getinfo(entry["name"])
            if original.file_size > MAX_STAGED_MEMBER:
                raise ValueError(f"Oversized member: {entry['name']}")
            with archive.open(original) as source, temp.open("wb") as output:
                shutil.copyfileobj(source, output, length=1024 * 1024)
    else:
        command = [str(seven_zip), "x", "-so", "-spd", "-sccUTF-8", "--", str(archive_path), entry["name"]]
        with temp.open("wb") as output:
            subprocess.run(command, check=True, stdout=output, stderr=subprocess.PIPE, timeout=150)
    if temp.stat().st_size > MAX_STAGED_MEMBER or not verify_crc(temp, crc):
        raise ValueError(f"Archive member failed validation: {entry['name']}")
    temp.replace(target)
    return target


def find_sources(asset, override):
    primary = override.get("file")
    member = override.get("member")
    sources = []
    for file in asset["files"]:
        if primary and file["name"] != primary:
            continue
        suffix = Path(file["name"]).suffix.lower()
        if suffix in IMPORTABLE and (suffix != ".glb" or file.get("model", {}).get("dependencies")):
            sources.append((IMPORTABLE.index(suffix), file, None))
        for item in file.get("members", []):
            suffix = Path(item["name"]).suffix.lower()
            if suffix in IMPORTABLE and item["role"] == "model" and (not member or item["name"] == member):
                sources.append((IMPORTABLE.index(suffix), file, item))
    return sorted(sources, key=lambda item: (item[0], item[1]["bytes"],
                                             item[2]["name"] if item[2] else item[1]["name"]))


def input_signature(asset, override, source, member):
    dependencies = [(file["name"], file["sha256"]) for file in asset["files"]
                    if file == source or file["role"] in {"archive", "image", "material"}]
    material = {"dependencies": dependencies, "member": member["name"] if member else None,
                "options": override, "converter": sha256(Path(__file__).with_name(
                    "library_assimp.mjs" if override.get("engine") == "assimp" else "library_blender.py"))}
    return hash_text(json.dumps(material, sort_keys=True).encode()).hexdigest()


def stage_inputs(root, stage, asset, source, member, override, seven_zip):
    for file in asset["files"]:
        original = root / file["path"]
        if file == source and member is None or file["role"] in {"image", "material"}:
            target = safe_path(stage, file["name"])
            if not target.is_file() or sha256(target) != file["sha256"]:
                shutil.copyfile(original, target)
        pattern = override.get("textures", r"(?:^|/)(?!.*(?:preview|wireframe|render)).+")
        for entry in file.get("members", []):
            if entry["role"] in EXTRACTABLE and re.search(pattern, entry["name"], flags=re.I):
                extract(original, entry, stage, seven_zip)
    return extract(root / source["path"], member, stage, seven_zip) if member else stage / source["name"]


def prepare_maps(stage, override):
    if not override.get("mapTextureSize"):
        return override
    from PIL import Image
    limit = override["mapTextureSize"]
    bindings = []
    for entry in override.get("maps", []):
        source = safe_path(stage, entry["path"])
        target = safe_path(stage, "resized-maps/" + entry["path"] + ".png")
        target.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(source) as image:
            image.thumbnail((limit, limit), Image.Resampling.LANCZOS, reducing_gap=3)
            image.save(target, format="PNG", compress_level=5)
        bindings.append({**entry, "path": target.relative_to(stage).as_posix()})
    return {**override, "maps": bindings}


def collect_static_split(temp, metadata, source_sha):
    from library_assemble import assemble
    folder = temp.with_suffix(".parts")
    records = []
    for path in sorted(folder.glob("part-*.glb")):
        triangles = glb_inventory(path)["triangles"]
        records.append({"input": path.name, "output": path.name, "before": triangles, "after": triangles})
    manifest = folder / "partitions.json"
    write_json(manifest, {"sourceSHA256": source_sha, "partitions": records})
    report = folder / "assembly.json"
    assemble(manifest, temp, report)
    data = read_json(metadata, {})
    data["staticSplit"] = {"parts": len(records), "receipt": report.name}
    write_json(metadata, data)


def import_one(root, blender, seven_zip, asset, source, member, override):
    signature = input_signature(asset, override, source, member)
    stage = root / "stage" / signature[:10]
    stage.mkdir(parents=True, exist_ok=True)
    target_dir = root / "imports" / asset["id"] / signature[:10]
    target_dir.mkdir(parents=True, exist_ok=True)
    result = target_dir / "import.glb"
    metadata = target_dir / "import.json"
    if not result.is_file() or not metadata.is_file():
        input_model = stage_inputs(root, stage, asset, source, member, override, seven_zip)
        options = prepare_maps(stage, override)
        if input_model.suffix.lower() == ".glb" and not glb_inventory(input_model)["dependencies"]:
            shutil.copyfile(input_model, result)
            write_json(metadata, {"source": input_model.name, "unchangedEmbeddedGLB": True})
        else:
            temp = target_dir / "import.partial.glb"
            if resume := options.get("resumeSplit"):
                previous = safe_path(root, resume)
                destination = temp.with_suffix(".parts")
                destination.mkdir(parents=True, exist_ok=True)
                for part in sorted(previous.glob("part-*.glb")):
                    if glb_inventory(part)["triangles"]:
                        shutil.copyfile(part, destination / part.name)
            if override.get("engine") == "assimp":
                script = Path(__file__).with_name("library_assimp.mjs")
                command = ["node", str(script), str(root / "tooling"), str(input_model),
                           str(stage), str(temp), str(metadata)]
            else:
                script = Path(__file__).with_name("library_blender.py")
                command = [str(blender), "--background", "--factory-startup", "--disable-autoexec", "--threads", "1",
                           "--python-exit-code", "2", "--python", str(script), "--",
                           str(input_model), str(stage), str(temp), str(metadata), json.dumps(options)]
            with (target_dir / "blender.log").open("w", encoding="utf-8") as log:
                subprocess.run(command, cwd=stage, stdout=log, stderr=log, timeout=150, check=True)
            if options.get("splitMeshPolygons"):
                collect_static_split(temp, metadata, source["sha256"])
            temp.replace(result)
        metrics = glb_inventory(result)
        if not metrics["triangles"]:
            raise ValueError("Import has no triangles")
        if metrics["dependencies"]:
            raise ValueError("Import still references files outside the GLB: " + ", ".join(metrics["dependencies"]))
    return {
        "asset": asset["id"], "file": source["name"], "sourceKey": signature[:10],
        "member": member["name"] if member else None, "path": result.relative_to(root).as_posix(),
        "report": metadata.relative_to(root).as_posix(),
    }


def run(args):
    root = args.library.resolve()
    catalogue = read_json(root / "catalogue.json", {})
    config = read_json(root / "processing-inputs.json", {})
    progress_path = root / "imports.json"
    progress = read_json(progress_path, {"schemaVersion": 1, "jobs": {}})
    imports = {(item["asset"], item["sourceKey"]): item for item in config.get("imports", [])}
    for asset in catalogue["assets"]:
        asset_id = asset["id"]
        if args.asset and asset_id not in args.asset:
            continue
        overrides = config.get("importPlan", {}).get(asset_id)
        if not overrides and (asset["kind"] != "model" or asset["variants"]):
            continue
        for override in overrides or [{}]:
            candidates = find_sources(asset, override)
            key = asset_id + "/" + "/".join(value for value in (
                override.get("member") or override.get("file") or "default", override.get("engine"),
                str(override["splitMeshPolygons"]) if "splitMeshPolygons" in override else None) if value)
            if args.skip_failed and progress["jobs"].get(key, {}).get("status") in {"failed", "started"}:
                continue
            if not candidates:
                progress["jobs"][key] = {"status": "unsupported", "date": utc_now(),
                                         "reason": "No local input in the configured interchange formats."}
                continue
            _, source, member = candidates[0]
            progress["jobs"][key] = {"status": "started", "date": utc_now(), "source": source["name"]}
            write_json(progress_path, progress)
            try:
                item = import_one(root, args.blender, args.seven_zip, asset, source, member, override)
                imports[(asset_id, item["sourceKey"])] = item
                progress["jobs"][key].update(status="done", **item)
                print(f'{asset_id}: {item["path"]}', flush=True)
            except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
                reason = (f"Converter exited with code {error.returncode}" if isinstance(error, subprocess.CalledProcessError)
                          else str(error))
                log = root / "imports" / asset_id / input_signature(asset, override, source, member)[:10] / "blender.log"
                progress["jobs"][key].update(status="failed", reason=reason, log=log.relative_to(root).as_posix())
                print(f"{asset_id}: {reason}", flush=True)
            config["imports"] = list(imports.values())
            write_json(root / "processing-inputs.json", config)
            write_json(progress_path, progress)
    write_json(progress_path, progress)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path)
    parser.add_argument("--blender", type=Path, required=True)
    parser.add_argument("--seven-zip", type=Path, default=Path(r"C:\Program Files\7-Zip\7z.exe"))
    parser.add_argument("--asset", action="append")
    parser.add_argument("--skip-failed", action="store_true")
    run(parser.parse_args())
