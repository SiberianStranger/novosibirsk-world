"""Stage public Copernicus COGs for the western portion of the approved oblast mask."""

from datetime import datetime, timezone
import json

from acquire import ROOT, digest, dump_json, fetch
from east_inputs import INVENTORY as EAST_INVENTORY, input_path as east_input_path, source_location


WEST = ROOT / "local/west-terrain"
RAW = WEST / "raw"
INVENTORY = RAW / "inventory.json"
PLAN = ROOT / "data/terrain/west-source-plan.json"
COMBINED_ADDRESSES = WEST / "whole-addresses.json"
WESTERN_ADDRESSES = WEST / "western-addresses.json"
NET_ADDRESSES = WEST / "net-addresses.json"


def load_plan():
    plan = json.loads(PLAN.read_text(encoding="utf-8"))
    if digest(COMBINED_ADDRESSES) != plan["combinedAddressSha256"] or digest(WESTERN_ADDRESSES) != plan["westernAddressSha256"]:
        raise ValueError("Western geometry inputs differ from the source plan")
    total = sum(row["bytes"] for row in plan["files"])
    if total != plan["sourceBytesAll"] or total > plan["capBytes"]:
        raise ValueError("The full Copernicus intake exceeds or differs from the verified budget")
    return plan


def input_path(record):
    return RAW / record["file"] if record["storage"] == "west" else east_input_path(record)


def input_records():
    inventory = json.loads(INVENTORY.read_text(encoding="utf-8"))
    for row in load_plan()["files"]:
        record = inventory[row["key"]]
        path = input_path(record)
        if path.stat().st_size != row["bytes"] or digest(path) != record["sha256"]:
            raise ValueError(f"Input changed: {path}")
        yield path, record


def acquire():
    plan = load_plan()
    RAW.mkdir(parents=True, exist_ok=True)
    inventory = json.loads(INVENTORY.read_text(encoding="utf-8")) if INVENTORY.exists() else {}
    east = json.loads(EAST_INVENTORY.read_text(encoding="utf-8"))
    target_names = {source_location(row["key"])[0] for row in plan["files"]}
    other_bytes = sum(f.stat().st_size for f in RAW.glob("*.tif") if f.name not in target_names)
    if other_bytes + plan["sourceBytesAll"] > plan["capBytes"]:
        raise ValueError("The intake and previously staged files exceed the byte cap")
    for row in plan["files"]:
        key = row["key"]
        name, url = source_location(key)
        if row["url"] != url:
            raise ValueError(f"Unexpected provider URL for {key}")
        cached = inventory.get(key) or east.get(key)
        if cached and (path := input_path(cached)).exists():
            if path.stat().st_size != row["bytes"] or digest(path) != cached["sha256"]:
                raise ValueError(f"Cached source changed: {path}")
            record = cached
        else:
            metadata = fetch(RAW / name, url, row["bytes"])
            if metadata["bytes"] != row["bytes"] or metadata["etag"] != row["etag"]:
                raise ValueError(f"Provider object changed after preflight: {key}")
            record = {**metadata, "file": name, "storage": "west", "url": url,
                      "acquired_utc": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        inventory[key] = record
        dump_json(INVENTORY, inventory)
        print(f"{key}: {record['storage']} {record['bytes']} bytes {record['sha256']}", flush=True)


if __name__ == "__main__":
    acquire()
