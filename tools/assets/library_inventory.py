"""Build the private model catalogue from explicit download and legacy-intake evidence."""

import argparse
from collections import Counter, defaultdict
from contextlib import closing
import csv
from datetime import datetime, timezone
from hashlib import file_digest
import json
from pathlib import Path, PureWindowsPath
import re
import shutil
import sqlite3
import struct
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit, urlunsplit

from intake_catalog import FAMILIES, MARKETPLACE, archive_entries


MODEL_EXTENSIONS = {".glb", ".gltf", ".fbx", ".obj", ".blend", ".max", ".mb", ".skp"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".tga", ".tif", ".tiff", ".exr", ".dds"}
ARCHIVE_EXTENSIONS = {".zip", ".rar", ".7z"}
MARKET_HOSTS = {
    "cgtrader.com", "sketchfab.com", "open3dmodel.com", "polyhaven.com",
    "opengameart.org", "3dmodel-free.com", "free3d.com", "3ddd.ru", "3dsky.org", "3dwarehouse.sketchup.com",
}
ROYALTY_TERMS = "https://help.cgtrader.com/hc/en-us/articles/360015124437-Royalty-Free-License"
CATEGORY = {
    "building|architecture": r"building|house|garage|сталин|хрущ|school|hotel|mall|сталинка|storey|center|villiage",
    "vehicle|transport": r"vaz|лада|zhiguli|carrail|zil|bus(?![_ -]?stop)|maz",
    "street|prop": r"street|bench|stop|gate|fence|transformer|substation|trash|concrete|antenna|pallet",
    "interior|prop": r"chair|table|tabur|chaynik|egg|milk|can|brick",
    "vegetation": r"pyrrosia|fir|pine|calocedrus|euonymus|dandelion|moss|field",
    "character": r"horse|head|hair|cloth|shirt|top|guy",
    "terrain|material": r"stone|moss|field|rubble",
}


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.is_file() else default


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".next")
    temp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def asset_id(name):
    return re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-")


def sha256(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def safe_url(value, public_only=False):
    """Remove ephemeral access parameters and suppress credential-bearing links."""
    if not value:
        return None
    try:
        url = urlsplit(value)
    except ValueError:
        return None
    host = url.hostname
    if url.scheme not in {"http", "https"} or not host or url.username is not None:
        return None
    if public_only and not any(host == known or host.endswith("." + known) for known in MARKET_HOSTS):
        return None
    return urlunsplit((url.scheme, host, url.path, "", ""))


def read_download_records(chrome_root, names, scratch):
    """Inspect only download tables in a transient read-only copy of the DB."""
    found = defaultdict(list)
    notes = []
    for history in sorted(chrome_root.glob("*/History")):
        try:
            with TemporaryDirectory(prefix="chrome-downloads-", dir=scratch) as local:
                snapshot = Path(local) / "History"
                shutil.copyfile(history, snapshot)
                wal = history.with_name("History-wal")
                if wal.is_file():
                    shutil.copyfile(wal, snapshot.with_name("History-wal"))
                with closing(sqlite3.connect(snapshot.as_uri() + "?mode=ro", uri=True)) as connection:
                    keys = tuple(names)
                    placeholders = ",".join("?" for _ in keys)
                    connection.row_factory = sqlite3.Row
                    connection.create_function("asset_name", 1,
                                               lambda path: PureWindowsPath(path or "").name.casefold())
                    rows = connection.execute(
                        f"""SELECT id, target_path, current_path, start_time, state, interrupt_reason,
                             total_bytes, received_bytes, tab_url, tab_referrer_url, referrer
                             FROM downloads
                             WHERE asset_name(target_path) IN ({placeholders})
                                OR asset_name(current_path) IN ({placeholders})
                             ORDER BY start_time DESC""", keys + keys)
                    for row in rows:
                        key = PureWindowsPath(row["target_path"] or row["current_path"] or "").name.casefold()
                        chain = connection.execute(
                            "SELECT url FROM downloads_url_chains WHERE id=? ORDER BY chain_index",
                            (row["id"],),
                        )
                        windows_epoch = 11644473600
                        date = datetime.fromtimestamp(row["start_time"] / 1000000 - windows_epoch, timezone.utc)
                        found[key].append({
                            "kind": "chrome-download", "date": date.isoformat(timespec="seconds"),
                            "state": row["state"], "interruptReason": row["interrupt_reason"],
                            "receivedBytes": row["received_bytes"], "totalBytes": row["total_bytes"],
                            "pages": list(dict.fromkeys(url for name in ("tab_url", "tab_referrer_url", "referrer")
                                                        if (url := safe_url(row[name], public_only=True)))),
                            "urls": list(dict.fromkeys(url for item in chain if (url := safe_url(item[0])))),
                        })
        except (OSError, sqlite3.Error, ValueError) as error:
            notes.append(f"Download snapshot unavailable for {history.parent.name}: {type(error).__name__}")
    return found, notes


def zone_record(path):
    try:
        values = dict(line.strip().split("=", 1) for line in
                      Path(str(path) + ":Zone.Identifier").read_text(encoding="utf-8", errors="replace").splitlines()
                      if "=" in line)
    except OSError:
        return None
    page = safe_url(values.get("ReferrerUrl"), public_only=True)
    url = safe_url(values.get("HostUrl"))
    return {"kind": "zone-identifier", "pages": [page] if page else [],
            "urls": [url] if url else []} if page or url else None


def glb_header(path):
    with path.open("rb") as stream:
        magic, version, total, length, chunk = struct.unpack("<4sIIII", stream.read(20))
        if magic != b"glTF" or version != 2 or total != path.stat().st_size or chunk != 0x4E4F534A:
            raise ValueError("Invalid GLB 2 header")
        if length > 32 * 1024 * 1024 or length > total - 20:
            raise ValueError("Invalid GLB JSON chunk size")
        return json.loads(stream.read(length))


def glb_inventory(path):
    data = glb_header(path)
    triangles = vertices = primitives = 0
    mesh_counts = []
    for mesh in data.get("meshes", []):
        mesh_triangles = mesh_vertices = 0
        for primitive in mesh["primitives"]:
            primitives += 1
            positions = data["accessors"][primitive["attributes"]["POSITION"]]["count"]
            mesh_vertices += positions
            count = data["accessors"][primitive["indices"]]["count"] if "indices" in primitive else positions
            mesh_triangles += {4: count // 3, 5: max(0, count - 2), 6: max(0, count - 2)}.get(primitive.get("mode", 4), 0)
        triangles += mesh_triangles
        vertices += mesh_vertices
        mesh_counts.append((mesh_triangles, mesh_vertices))
    rendered_triangles = rendered_vertices = 0
    if scenes := data.get("scenes", []):
        nodes = list(scenes[data.get("scene", 0)].get("nodes", []))
        visited = set()
        for index in nodes:
            if index in visited:
                continue
            visited.add(index)
            node = data["nodes"][index]
            if "mesh" in node:
                attrs = node.get("extensions", {}).get("EXT_mesh_gpu_instancing", {}).get("attributes", {})
                instances = data["accessors"][next(iter(attrs.values()))]["count"] if attrs else 1
                count, points = mesh_counts[node["mesh"]]
                rendered_triangles += count * instances
                rendered_vertices += points * instances
            nodes.extend(node.get("children", []))
    assets = data.get("asset", {})
    return {
        "triangles": triangles, "vertices": vertices, "primitives": primitives,
        "renderedTriangles": rendered_triangles, "renderedVertices": rendered_vertices,
        "materials": len(data.get("materials", [])), "textures": len(data.get("images", [])),
        "embeddedTextures": [image.get("name", f"image-{i}") for i, image in enumerate(data.get("images", []))
                             if "bufferView" in image or image.get("uri", "").startswith("data:")],
        "dependencies": [item["uri"] for key in ("images", "buffers") for item in data.get(key, [])
                         if item.get("uri") and not item["uri"].startswith("data:")],
        "animations": len(data.get("animations", [])), "skins": len(data.get("skins", [])),
        "extras": assets.get("extras", {}), "copyright": assets.get("copyright"),
    }


def archive_role(path):
    ext = Path(path).suffix.lower()
    if ext in MODEL_EXTENSIONS:
        return "model"
    if ext in IMAGE_EXTENSIONS:
        return "image"
    if ext in {".mtl", ".mat"}:
        return "material"
    return "companion"


def checked_copy(source, target, digest):
    if target.is_file():
        if sha256(target) != digest:
            raise ValueError(f"Immutable copy has changed: {target.name}")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".partial")
    shutil.copyfile(source, temporary)
    if sha256(temporary) != digest:
        raise ValueError(f"Copy failed hash verification: {source.name}")
    temporary.replace(target)


def source_record(evidence, prior, verified):
    source = {"url": None, "downloadUrl": None, "author": None, "license": "unknown",
              "licenseUrl": None, "credit": None, "verified": False, "evidence": evidence,
              "distribution": "unknown"}
    pages = list(dict.fromkeys(page for item in evidence for page in item.get("pages", []) if page))
    downloads = list(dict.fromkeys(url for item in evidence for url in item.get("urls", []) if url))
    source["url"] = next((page for page in pages if any(segment in page for segment in
                                                       ("/3d-models/", "/free-3d-models/", "/3d-model/", "/model/"))),
                         pages[0] if pages else None)
    source["downloadUrl"] = downloads[-1] if downloads else None
    if prior:
        source.update({key: value for key, value in prior.items() if value})
    embedded = [item["data"] for item in evidence if item["kind"] == "glb-asset-extras"]
    unique = {(item.get("source"), item.get("author"), item.get("license")) for item in embedded}
    if len(unique) == 1:
        url, author, license_label = unique.pop()
        source["url"] = safe_url(url, public_only=True) or source["url"]
        if author:
            source["author"] = author.split(" (http", 1)[0]
            source["authorUrl"] = safe_url(author.partition(" (")[2].rstrip(")"))
        if license_label:
            source["title"] = embedded[0].get("title")
            license_name, _, license_url = license_label.partition(" (")
            source["license"] = license_name.strip()
            source["licenseUrl"] = safe_url(license_url.rstrip(")"))
            source["verified"] = True
            source["verification"] = "original-glb-attribution"
    elif unique:
        source["verification"] = "conflicting-original-attribution"
        source["conflicts"] = [{key: value for key, value in zip(("url", "author", "license"), attribution)}
                               for attribution in sorted(unique, key=repr)]
    if verified:
        source.update({key: value for key, value in verified.items() if key != "evidence"})
        evidence.extend(verified.get("evidence", []))
    label = source["license"].upper()
    if source["verified"]:
        if "ROYALTY FREE" in label:
            source["licenseUrl"] = ROYALTY_TERMS
            source["distribution"] = "incorporated-without-separate-retrieval"
        elif "SKETCHFAB" in label:
            source["distribution"] = "incorporated-without-separate-retrieval"
        elif label == "PERSONAL USE LICENSE":
            source["distribution"] = "personal-use"
        elif label.startswith("CC-BY") or label.startswith("CC0"):
            source["licenseUrl"] = (source["licenseUrl"] or "").replace("http://", "https://", 1) or None
            if "-ND" in label:
                source["distribution"] = "noncommercial-unmodified-only" if "-NC" in label else "unmodified-only"
            elif "-NC" in label and "-SA" in label:
                source["distribution"] = "noncommercial-share-alike-with-credit"
            elif "-NC" in label:
                source["distribution"] = "noncommercial-with-credit"
            elif "-SA" in label:
                source["distribution"] = "share-alike-with-credit"
            elif label.startswith("CC0"):
                source["distribution"] = "cc0"
            else:
                source["distribution"] = "with-credit"
    source["creditRequired"] = label.startswith("CC-BY") if source["verified"] else None
    return source


def legacy_rows(legacy):
    with legacy.open(encoding="utf-8-sig", newline="") as stream:
        return {row["file"].casefold(): row for row in csv.DictReader(stream, delimiter="\t")}


def prior_metadata(family, row):
    if row is None:
        return None
    item, author, _ = MARKETPLACE[family]
    url = re.search(r"https?://[^\s]+", row["rights"])
    return {"url": url.group() if url else None, "author": author,
            "recordedLicense": row["rights"], "marketplaceItem": item}


def build(args):
    root = args.output
    root.mkdir(parents=True, exist_ok=True)
    evidence = read_json(args.evidence, {})
    manual = evidence.get("families", {})
    family_for = {name.casefold(): family for family, names in manual.items() for name in names}
    legacy = legacy_rows(args.legacy)
    names = {key: row["file"] for key, row in legacy.items()}
    for ref, filename in evidence["screenshots"].items():
        for name in filename:
            names[name.casefold()] = name
    for family, filenames in manual.items():
        for name in filenames:
            names[name.casefold()] = name
    downloads, snapshot_notes = read_download_records(args.chrome, set(names), root)
    original_paths = {}
    for directory in args.source:
        original_paths.update({path.name.casefold(): path for path in directory.iterdir()
                               if path.is_file() and path.name.casefold() in names})
    cache_path = root / "inventory-cache.json"
    cache = read_json(cache_path, {})
    groups = defaultdict(list)
    sha_to_family = {}
    previous = {asset["id"]: asset for asset in read_json(root / "catalogue.json", {}).get("assets", [])}
    for key, name in names.items():
        row = legacy.get(key)
        family = family_for.get(key) or (row["family"] if row else asset_id(Path(name).stem))
        path = original_paths.get(key)
        if path is None:
            groups[family].append((name, row, None, downloads.get(key, [])))
            continue
        info = path.stat()
        stamp = [str(path), info.st_size, info.st_mtime_ns]
        saved = cache.get(key, {})
        digest = saved["sha256"] if saved.get("stamp") == stamp else sha256(path)
        if row and row.get("sha256") and row["sha256"] != digest:
            raise ValueError(f"Legacy hash changed: {name}")
        common = sha_to_family.setdefault(digest, family)
        reusable = next((entry[2] for entry in groups[common]
                         if entry[2] and entry[2]["sha256"] == digest), None)
        target = root / reusable["path"] if reusable else root / "originals" / digest[:2] / digest / path.name
        if saved.get("stamp") != stamp or not target.is_file() or target.stat().st_size != info.st_size:
            checked_copy(path, target, digest)
        file = {"name": name, "path": target.relative_to(root).as_posix(), "sha256": digest,
                "bytes": info.st_size, "role": archive_role(path.name)}
        if path.suffix.lower() in ARCHIVE_EXTENSIONS:
            file["role"] = "archive"
        records = list(downloads.get(key, []))
        if zone := zone_record(path):
            records.append(zone)
        try:
            if path.suffix.lower() in ARCHIVE_EXTENSIONS:
                format_name, entries = archive_entries(path, args.seven_zip)
                file["format"] = format_name
                file["members"] = [{"name": name.replace("\\", "/"), "crc32": crc, "role": archive_role(name)}
                                   for name, crc in entries]
                component_sources = evidence.get("componentSources", {}).get(name, {})
                for member in file["members"]:
                    if component := component_sources.get(member["name"]):
                        member["source"] = component
            if path.suffix.lower() == ".glb":
                file["model"] = glb_inventory(path)
                if attribution := file["model"].get("extras"):
                    if isinstance(attribution, dict) and attribution.get("source") and attribution.get("license"):
                        records.append({"kind": "glb-asset-extras", "file": name,
                                        "data": {key: attribution[key] for key in ("title", "source", "author", "license")
                                                 if key in attribution}})
        except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError, struct.error) as error:
            file["inspectionError"] = str(error)
        groups[common].append((name, row, file, records))
        cache[key] = {"stamp": stamp, "sha256": digest}
    assets = []
    for family, items in groups.items():
        records = []
        files = []
        aliases = [item[0] for item in items]
        old = next((row for _, row, _, _ in items if row), None)
        for name, _, file, file_records in items:
            if file:
                files.append(file)
            refs = [ref for ref, names in evidence["screenshots"].items()
                    if name.casefold() in {item.casefold() for item in names}]
            if refs:
                records.append({"kind": "owner-screenshots", "file": name, "references": refs})
            records.extend(file_records)
        attribution = next((record["data"] for record in records if record["kind"] == "glb-asset-extras"), {})
        verified = evidence.get("verifiedSources", {}).get(family)
        source = source_record(records, prior_metadata(old["family"], old) if old else None, verified)
        title = ((verified or {}).get("title") or attribution.get("title")
                 or evidence.get("titles", {}).get(family) or Path(aliases[0]).stem.replace("_", " "))
        source["title"] = title
        if source["author"] and not source["credit"]:
            source["credit"] = f'{title} by {source["author"]}'
            if source["license"] != "unknown":
                source["credit"] += f' · {source["license"]}'
        tags = set(evidence.get("tags", {}).get(family, []))
        for values, pattern in CATEGORY.items():
            if re.search(pattern, family, re.I):
                tags.update(values.split("|"))
        notes = []
        if old:
            notes.append(old["variants_and_use"])
        if absent := [name for name, _, file, _ in items if file is None]:
            notes.append("Missing original files: " + ", ".join(absent))
        if failed := [name for name in aliases if name.casefold() in evidence.get("failed", [])]:
            notes.append("Chrome reported failure: " + ", ".join(failed))
        if source["license"] == "unknown":
            notes.append("Distribution rights are unverified.")
        candidates = [file for file in files if file.get("model")]
        variants = [{
            "id": "original-" + file["sha256"][:12], "label": "Original GLB", "format": "glb",
            "path": file["path"], "bytes": file["bytes"], **{
                key: value for key, value in file["model"].items() if key not in {"extras", "copyright"}},
        } for file in {item["sha256"]: item for item in candidates}.values() if not file["model"]["dependencies"]]
        known_variants = {variant["id"] for variant in variants}
        variants.extend(variant for variant in previous.get(family, {}).get("variants", [])
                        if variant["id"] not in known_variants and not variant["id"].startswith("original-")
                        and (root / variant["path"]).is_file())
        status = "original" if files else ("failed" if failed else "missing")
        if any(v["id"].startswith(("optimized", "lod")) for v in variants):
            status = "optimized"
        elif any(v["id"].startswith("normalized") for v in variants):
            status = "normalized"
        kind = ("missing" if not files else "model" if any(
            file["role"] == "model" or any(member["role"] == "model" for member in file.get("members", []))
            for file in files) else "texture" if any(file["role"] == "image" or
                                                      any(member["role"] == "image" for member in file.get("members", []))
                                                      for file in files) else "archive")
        description = evidence.get("descriptions", {}).get(family) or (FAMILIES.get(family) or ("", "", ""))[1]
        if not description and attribution.get("title"):
            description = f'Source model: {attribution["title"]}.'
        dependencies = [{"file": file["name"], "role": file["role"], "path": file["path"]}
                        for file in files if file["role"] in {"image", "archive", "material"}]
        dependencies += [{"file": uri, "role": "external", "model": file["name"]}
                         for file in candidates for uri in file["model"]["dependencies"]]
        assets.append({
            "id": family, "title": title, "kind": kind, "status": status,
            "description": description, "confidence": "high" if attribution or description else "low",
            "tags": sorted(tags), "aliases": aliases, "files": files, "dependencies": dependencies,
            "source": source, "variants": variants, "notes": notes,
        })
    assets.sort(key=lambda asset: asset["id"])
    result = {"schemaVersion": 1, "generatedAt": utc_now(), "assets": assets,
              "inventory": {"requestedFiles": len(names), "locatedFiles": len(original_paths),
                            "uniqueSHA256": len(sha_to_family),
                            "downloadRecords": sum(map(len, downloads.values())),
                            "snapshotNotes": snapshot_notes,
                            "statuses": dict(Counter(a["status"] for a in assets))}}
    write_json(cache_path, cache)
    write_json(root / "catalogue.json", result)
    print(json.dumps(result["inventory"], ensure_ascii=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, action="append", required=True)
    parser.add_argument("--chrome", type=Path, required=True)
    parser.add_argument("--legacy", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seven-zip", default=r"C:\Program Files\7-Zip\7z.exe")
    build(parser.parse_args())
