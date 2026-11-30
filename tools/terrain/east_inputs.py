"""Stage the bounded GLO-30 source set for the eastern world edition."""

from datetime import datetime, timezone
import json
import re

from acquire import BUCKET, LOCAL, ROOT, digest, dump_json, fetch


EAST = ROOT / "local/east-terrain"
PLAN = ROOT / "data/terrain/east-source-plan.json"
RAW = EAST / "raw"
METRO_RAW = LOCAL / "raw"
INVENTORY = RAW / "inventory.json"
ADDRESSES = EAST / "tile-addresses.json"


def source_location(key):
    match = re.fullmatch(r"N([0-9]{2})E([0-9]{3})", key)
    if not match:
        raise ValueError(f"Invalid degree cell: {key}")
    lat, lon = match.groups()
    stem = f"Copernicus_DSM_COG_10_N{lat}_00_E{lon}_00_DEM"
    return f"{stem}.tif", f"{BUCKET}/{stem}/{stem}.tif"


def load_plan():
    plan = json.loads(PLAN.read_text(encoding="utf-8"))
    if digest(ADDRESSES) != plan["geometryAddressSha256"]:
        raise ValueError("Geometry addresses differ from the source plan")
    if sum(row["bytes"] for row in plan["tiles"]) != plan["sourceBytes"]:
        raise ValueError("Source plan byte count is inconsistent")
    if plan["sourceBytes"] > plan["capBytes"]:
        raise ValueError("Source plan exceeds the byte cap")
    return plan


def input_path(record):
    base = METRO_RAW if record["storage"] == "metro" else RAW
    return base / record["file"]


def input_records():
    plan = load_plan()
    inventory = json.loads(INVENTORY.read_text(encoding="utf-8"))
    for row in plan["tiles"]:
        record = inventory[row["key"]]
        path = input_path(record)
        if path.stat().st_size != row["bytes"] or digest(path) != record["sha256"]:
            raise ValueError(f"Input changed: {path}")
        yield path, record


def acquire():
    plan = load_plan()
    RAW.mkdir(parents=True, exist_ok=True)
    inventory = json.loads(INVENTORY.read_text(encoding="utf-8")) if INVENTORY.exists() else {}
    old = json.loads((METRO_RAW / "inventory.json").read_text(encoding="utf-8"))
    intended = {source_location(row["key"])[0] for row in plan["tiles"]}
    other_bytes = sum(f.stat().st_size for f in RAW.glob("*.tif") if f.name not in intended)
    if plan["sourceBytes"] + other_bytes > plan["capBytes"]:
        raise ValueError("The source plan and existing rasters exceed the byte cap")
    for row in plan["tiles"]:
        key = row["key"]
        name, url = source_location(key)
        if url != row["url"]:
            raise ValueError(f"Unexpected provider URL for {key}")
        cached = inventory.get(key)
        if cached:
            path = input_path(cached)
            if path.exists() and path.stat().st_size == row["bytes"] and digest(path) == cached["sha256"]:
                print(f"{key}: verified {cached['storage']} cache", flush=True)
                continue
        prior = old.get(f"glo30/{key}")
        if prior and (METRO_RAW / prior["file"]).exists():
            path = METRO_RAW / prior["file"]
            if prior["bytes"] != row["bytes"] or prior["url"] != url or digest(path) != prior["sha256"]:
                raise ValueError(f"Existing metropolitan input differs from the plan: {key}")
            record = {**prior, "storage": "metro"}
        else:
            path = RAW / name
            metadata = fetch(path, url, row["bytes"])
            if metadata["bytes"] != row["bytes"] or metadata["etag"] != row["etag"]:
                raise ValueError(f"Provider object changed after preflight: {key}")
            record = {**metadata, "file": name, "storage": "east", "url": url,
                      "acquired_utc": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        inventory[key] = record
        dump_json(INVENTORY, inventory)
        print(f"{key}: {record['storage']} {record['bytes']} bytes {record['sha256']}", flush=True)


if __name__ == "__main__":
    acquire()
