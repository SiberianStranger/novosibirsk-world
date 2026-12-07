"""Inventory the actual shipped building geometry and publish compact OSM use codes."""
import argparse
from collections import Counter, defaultdict
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import struct

ROOT = Path(__file__).resolve().parents[2]
POLICY = ROOT / "data/catalogs/building-use-policy.json"
PROFILES = ("unknown", "home", "dormitory", "office", "school", "retail", "lodging", "shift", "industrial", "dark")
USAGES = ("unknown", "residential", "nonresidential", "mixed")
DARK_KINDS = {
    "garage", "garages", "storage_tank", "tank", "shed", "greenhouse",
    "roof", "carport", "silo", "substation", "bunker", "barn", "cellar",
    "construction", "ruins",
}
RETAIL_ELIGIBLE_UPPER = {"home", "dormitory", "office", "lodging", "unknown"}
OSM_ID = re.compile(r"^(way|relation)/(\d+)")


def read(path):
    return json.loads(path.read_bytes())


def canonical(identifier):
    match = OSM_ID.match(identifier)
    return f"{match[1]}/{match[2]}" if match else identifier


def payloads(world):
    p2 = world / "p2"
    for url in sorted({item["url"] for item in read(p2 / "manifest.json")["cells"]}):
        pack = read(p2 / url)
        cells = pack.get("cells", {pack.get("id"): pack})
        records = pack.get("features", {}).get("buildings")
        for cell in cells.values():
            rows = cell["buildings"]
            yield "p2", rows if records is None else (records[i] for i in rows)
    region = world / "region"
    for tile in read(region / "manifest.json")["tiles"]:
        yield "region", json.loads(gzip.decompress((region / tile["url"]).read_bytes()))["buildings"]
    oblast = world / "oblast"
    for x, z, _, index_hash in read(oblast / "catalog.json")["pages"]:
        basename = f"p{x}_{z}"
        index = read(oblast / "pages" / f"{basename}.{index_hash[:16]}.json")
        with (oblast / "pages" / f"{basename}.{index['packSha256'][:16]}.bin").open("rb") as pack:
            for _, offset, size, _ in index["tiles"]:
                pack.seek(offset)
                member = gzip.decompress(pack.read(size))
                height_bytes = struct.unpack_from("<H", member)[0]
                yield "oblast", json.loads(member[2 + height_bytes:])["buildings"]
    for path in sorted((world / "p3").glob("metro-*.json")):
        pocket = read(path)
        if "buildings" in pocket:
            yield "metro-pocket", pocket["buildings"]


def varint(n, out):
    while n >= 128:
        out.append((n & 127) | 128)
        n >>= 7
    out.append(n)


def open_evidence(path):
    """Read only attributed public-source observations; never export private directory fields."""
    uri = path.resolve().as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as db:
        housing = {identifier for identifier, in db.execute(
            """
            SELECT DISTINCT e.building_id FROM field_evidence AS e
            JOIN building AS b ON e.building_id=b.id
            WHERE e.source_id='repair' AND e.field='yearCommissioned' AND b.is_part=0
            AND e.link_confidence='exact-address' AND cast(e.value AS integer) BETWEEN 1600 AND 2021
            AND NOT EXISTS (SELECT 1 FROM resolved_field AS r
                WHERE r.building_id=e.building_id AND r.field=e.field AND r.status='conflicting')
            """
        )}
        explicit = {identifier: json.loads(value) for identifier, value in db.execute(
            """
            SELECT building_id, min(value) FROM field_evidence
            WHERE source_id='osm' AND field='use' GROUP BY building_id HAVING count(DISTINCT value)=1
            """
        )}
        for identifier, in db.execute(
            "SELECT DISTINCT building_id FROM field_evidence WHERE source_id='osm' AND field='flats' "
            "AND cast(value AS integer)>0"
        ):
            explicit.setdefault(identifier, "apartments")
    return housing, explicit


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--world", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--housing-db", type=Path, help="Regenerate public-source visual leads from the local typology DB")
    cli.add_argument("--reconcile-json", type=Path, help="Optional local 2GIS reconciliation JSON from reconcile_2gis_osm.py")
    cli.add_argument("--emit-delta", type=Path, help="Optional output path for NSKVL1 base64 runtime delta string")
    a = cli.parse_args()
    policy = read(POLICY)
    profiles = {kind: key for key, kinds in policy["profiles"].items() for kind in kinds}
    counts = Counter()
    raw_ids = set()
    by_layer = defaultdict(set)
    entries = {}
    conflicts = set()
    for layer, rows in payloads(a.world):
        for row in rows:
            identifier = canonical(row["id"])
            raw_ids.add(row["id"])
            by_layer[layer].add(identifier)
            counts["tileBuildingReferences"] += 1
            # The player-facing urban inventory uses P2 first, regional overlay second,
            # then the outlying extension. Pocket-only features have their own identity.
            entry = (row["kind"], bool(row.get("part")))
            if identifier in entries and entries[identifier] != entry:
                conflicts.add(identifier)
            entries.setdefault(identifier, entry)

    leads_path = a.out / "building-use-visual-leads.json"
    if a.housing_db:
        housing, explicit = open_evidence(a.housing_db)
        leads = {}
        for identifier, (kind, part) in entries.items():
            if part or identifier in conflicts or identifier in policy["known"] or kind in profiles:
                continue
            if profile := profiles.get(explicit.get(identifier)):
                leads[identifier] = [profile, "osm"]
            elif identifier in housing:
                leads[identifier] = ["home", "repair"]
        a.out.mkdir(parents=True, exist_ok=True)
        leads_path.write_text(json.dumps(leads, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf8")
    else:
        leads = read(leads_path) if leads_path.exists() else {}
    reconcile = read(a.reconcile_json) if a.reconcile_json else {}
    dir_profiles = reconcile.get("directoryProfiles", {})
    retail_flags = reconcile.get("retailFlags", {})

    records = {"way": [], "relation": []}
    synthetic = {}
    runtime_overrides = {}
    usages, visual, ground_visual, kinds = Counter(), Counter(), Counter(), Counter()
    corroborated_counts = Counter()
    for identifier, (kind, part) in entries.items():
        known = policy["known"].get(identifier)
        if known:
            use, upper, ground, evidence = known
        elif part or identifier in conflicts:
            use = "unknown"
            upper = ground = "unknown"
        else:
            use = "unknown"
            base_upper = profiles.get(kind) or leads.get(identifier, ["unknown"])[0]
            upper = base_upper
            if upper == "unknown":
                if dir_prof := dir_profiles.get(identifier):
                    upper = dir_prof
                    corroborated_counts["directoryUpper"] += 1
                elif (flags := retail_flags.get(identifier)) and kind not in DARK_KINDS and flags.get("retailCount", 0) > 0:
                    upper = "office" if flags.get("officeCount", 0) > flags.get("retailCount", 0) else "retail"
                    corroborated_counts["retailUpper"] += 1
            ground = upper
            flags = retail_flags.get(identifier)
            if (
                flags
                and flags.get("retailCount", 0) > 0
                and kind not in DARK_KINDS
                and kind not in ("house", "detached")
                and upper in RETAIL_ELIGIBLE_UPPER
            ):
                ground = "retail"
                corroborated_counts["groundRetail"] += 1
            if (upper, ground) != (base_upper, base_upper):
                runtime_overrides[identifier] = (upper, ground)
        usages[use] += 1
        visual[upper] += 1
        ground_visual[ground] += 1
        kinds[kind] += 1
        code = USAGES.index(use) | (PROFILES.index(upper) << 2) | (PROFILES.index(ground) << 6)
        if m := OSM_ID.fullmatch(identifier):
            records[m[1]].append((int(m[2]), code))
        else:
            synthetic[identifier] = code

    if a.emit_delta:
        import importlib
        rec_mod = importlib.import_module("reconcile_2gis_osm")
        a.emit_delta.parent.mkdir(parents=True, exist_ok=True)
        a.emit_delta.write_text(rec_mod.encode_visual_delta_b64(runtime_overrides), encoding="utf-8")

    # IDs are sorted and delta-coded. Class lives in bits 0-1, upper and ground
    # art profiles occupy the two following nibbles.
    data = bytearray(b"NSKBU1")
    for key in ("way", "relation"):
        varint(len(records[key]), data)
        previous = 0
        for osm_id, code in sorted(records[key]):
            varint(osm_id - previous, data)
            varint(code, data)
            previous = osm_id
    varint(len(synthetic), data)
    for identifier, code in sorted(synthetic.items()):
        label = identifier.encode("utf8")
        varint(len(label), data)
        data.extend(label)
        varint(code, data)
    packed = gzip.compress(data, compresslevel=9, mtime=0)
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "building-use-index.bin.gz").write_bytes(packed)
    report = {
        "schemaVersion": 1,
        "epoch": policy["epoch"],
        "sources": {**policy["sources"], **({"twogis": "local/2GIS-derived-numeric-profiles"} if reconcile else {})},
        "addedVisualEvidence": dict(Counter(source for _, source in leads.values())),
        "corroboratedVisualEvidence": dict(corroborated_counts),
        "worldManifestHashes": {f: sha256((a.world / f).read_bytes()).hexdigest() for f in
                                ("p2/manifest.json", "region/manifest.json", "oblast/catalog.json")},
        "binary": {"file": "building-use-index.bin.gz", "sha256": sha256(packed).hexdigest(), "bytes": len(packed)},
        "objects": len(entries),
        "distinctRawGeometryIds": len(raw_ids),
        "distinctObjectsByLayer": {key: len(ids) for key, ids in by_layer.items()},
        "tileBuildingReferences": counts["tileBuildingReferences"],
        "duplicateIdKindConflicts": len(conflicts),
        "historicalUsage": dict(usages),
        "estimatedOrHistoricalVisualProfile": dict(visual),
        "estimatedOrHistoricalGroundProfile": dict(ground_visual),
        "mixedVisualStorefrontCount": sum(1 for u, g in runtime_overrides.values() if u == "home" and g == "retail"),
        "osmKind": dict(kinds),
        "evidenceOverridesOutsideInventory": sorted(set(policy["known"]) - entries.keys()),
    }
    (a.out / "building-use-coverage.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    print(json.dumps({k: report[k] for k in ("objects", "distinctRawGeometryIds", "distinctObjectsByLayer",
                                             "duplicateIdKindConflicts", "historicalUsage", "binary")}, indent=2))


if __name__ == "__main__":
    main()
