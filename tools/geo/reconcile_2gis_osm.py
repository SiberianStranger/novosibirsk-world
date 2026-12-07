"""Reconcile read-only local 2GIS heights, purposes, and retail branches against OSM footprints.

Strictly privacy-clean: outputs only aggregate statistics, opaque OSM-keyed
numeric profile codes, and storey-bin height estimates. Never writes raw 2GIS
geometries, organization names, or street addresses into Git.
"""

from __future__ import annotations

import argparse
import base64
from collections import Counter, defaultdict
from contextlib import closing
import importlib
import json
import mmap
from pathlib import Path
import re
import sqlite3
import struct
import time

from shapely import from_wkb, make_valid, prepare, union_all
from shapely.affinity import affine_transform
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

ORIGIN = {"easting": 622720.0, "northing": 6099712.0}
OSM_ID = re.compile(r"^(way|relation)/(\d+)")
PROFILES = ("unknown", "home", "dormitory", "office", "school", "retail", "lodging", "shift", "industrial", "dark")

# Mapping from 2GIS bld_purpose labels (including legacy cp1251 decode variants
# in twogis-building-directory.sqlite) to coarse visual lighting profiles.
PURPOSE_TO_PROFILE: dict[str, str] = {
    "Жилой дом": "home",
    "Частный дом": "home",
    "Малоэтажный жилой дом": "home",
    "Коттедж": "home",
    "Таунхаус": "home",
    "Апартаменты": "home",
    "Общежитие": "dormitory",
    "Детский дом": "dormitory",
    "Административное здание": "office",
    "Государственное учреждение": "office",
    "Бизнес-центр": "office",
    "Научное учреждение": "office",
    "Культурное учреждение": "office",
    "Религиозное сооружение": "office",
    "Спортивное сооружение": "office",
    "Культурно-развлекательный комплекс": "office",
    "Музей": "office",
    "Спортивная база": "office",
    "Школа": "school",
    "(кола": "school",
    "Школа-интернат": "school",
    "(кола-интернат": "school",
    "Детский сад, ясли": "school",
    "Детский садЬ ясли": "school",
    "Техникум, училище": "school",
    "ТехникумЬ училище": "school",
    "ВУЗ": "school",
    "В№З": "school",
    "ВNoЗ": "school",
    "Начальная школа-сад": "school",
    "Магазин": "retail",
    "Торговый центр": "retail",
    "Торговый павильон": "retail",
    "Супермаркет": "retail",
    "Гипермаркет": "retail",
    "Киоск": "retail",
    "Кафе, бар": "retail",
    "КафеЬ бар": "retail",
    "Ресторан": "retail",
    "Столовая": "retail",
    "Торгово-развлекательный комплекс": "retail",
    "Многофункциональный комплекс": "retail",
    "Автосалон": "retail",
    "Автоцентр": "retail",
    "АЗС": "retail",
    "АГЗС": "retail",
    "Бани, сауны": "retail",
    "БаниЬ сауны": "retail",
    "Прокат снаряжения": "retail",
    "Касса железнодорожной станции": "retail",
    "Гостиница": "lodging",
    "База отдыха": "lodging",
    "Оздоровительный лагерь": "lodging",
    "Санаторий, профилакторий": "lodging",
    "СанаторийЬ профилакторий": "lodging",
    "Медицинское учреждение": "shift",
    "Ветлечебница": "shift",
    "Вокзал": "shift",
    "Аэропорт": "shift",
    "Станция метро": "shift",
    "Пост ГИБДД": "shift",
    "Пост охраны": "shift",
    "Проходная, КПП": "shift",
    "ПроходнаяЬ КПП": "shift",
    "Производственный корпус": "industrial",
    "Склад": "industrial",
    "Автосервис": "industrial",
    "Шиномонтаж": "industrial",
    "(иномонтаж": "industrial",
    "Автомойка": "industrial",
    "Гараж": "dark",
    "Хозяйственный корпус": "dark",
    "Строящееся здание": "dark",
    "Строящийся жилой дом": "dark",
    "Строящийся коттедж": "dark",
    "Строящийся таунхаус": "dark",
    "Строящееся административное здание": "dark",
    "Планируемая застройка": "dark",
    "Теплица": "dark",
    "Навес": "dark",
    "Подземное сооружение": "dark",
    "Туалет": "dark",
    "Автостоянка": "dark",
    "Парковка": "dark",
    "Декоративное сооружение": "dark",
    "Памятник": "dark",
    "Вход в переход": "dark",
    "Пристань": "dark",
    "Сооружение": "unknown",
    "Объект": "unknown",
    "Ремонтируемое здание": "unknown",
}

# DGDat rub1 (1-based) category buckets:
# Customer-facing retail/food/pharmacy/beauty/service storefronts vs office/IT/finance.
RETAIL_RUB1 = {2, 4, 6, 7, 9, 10, 15, 17, 19, 20, 22, 23, 24, 26, 27}
OFFICE_RUB1 = {3, 5, 16, 18, 21, 25, 28}
SCHOOL_RUB1 = {14}
CULTURE_RUB1 = {8}

DARK_KINDS = {
    "garage", "garages", "storage_tank", "tank", "shed", "greenhouse",
    "roof", "carport", "silo", "substation", "bunker", "barn", "cellar",
    "construction", "ruins",
}


def canonical_id(identifier: str) -> str:
    match = OSM_ID.match(identifier)
    return f"{match[1]}/{match[2]}" if match else identifier


def map_purpose(purpose: str | None) -> str:
    if not purpose:
        return "unknown"
    return PURPOSE_TO_PROFILE.get(purpose.strip(), "unknown")


def parse_gpkg_geom(blob: bytes):
    if len(blob) < 8 or blob[:2] != b"GP":
        raise ValueError("Unexpected GeoPackage geometry header")
    envelope_size = (0, 4, 6, 6, 8)[(blob[3] >> 1) & 7] * 8
    geom = from_wkb(blob[8 + envelope_size:])
    return geom if geom.is_valid else make_valid(geom)


def load_world_buildings(world: Path, layers: tuple[str, ...] | None = None):
    """Load unique canonical non-part building footprints from shipped world packs."""
    buse = importlib.import_module("build-building-use")
    target_layers = set(layers) if layers else None
    buildings = {}
    for layer, rows in buse.payloads(world):
        if target_layers and layer not in target_layers:
            continue
        for row in rows:
            cid = canonical_id(row["id"])
            if cid not in buildings and not row.get("part") and row.get("rings"):
                buildings[cid] = {
                    "layer": layer,
                    "kind": row["kind"],
                    "heightSource": row.get("heightSource"),
                    "height": row.get("height"),
                    "levels": row.get("levels"),
                    "rings": row["rings"],
                }
    return buildings


def corroborate_heights(
    buildings: dict[str, dict],
    gpkg_path: Path,
    *,
    min_part_overlap: float = 0.5,
    min_coverage: float = 0.35,
):
    """Corroborate building heights against 2GIS building_parts via R-tree + IoU/containment."""
    stats = {lyr: Counter() for lyr in ("p2", "region", "oblast", "metro-pocket")}
    corroborated = {}
    deltas_known = []
    conflicts_gt2m = 0

    uri = gpkg_path.resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as gpkg:
        for cid, info in buildings.items():
            layer = info["layer"]
            hs = info["heightSource"] or "unknown"
            poly = Polygon(info["rings"][0], info["rings"][1:])
            if not poly.is_valid:
                poly = make_valid(poly)
            if poly.is_empty or poly.area < 1.0:
                stats[layer][f"{hs}:invalid"] += 1
                continue
            utm_poly = affine_transform(poly, [1.0, 0.0, 0.0, -1.0, ORIGIN["easting"], ORIGIN["northing"]])
            prepare(utm_poly)
            emin, nmin, emax, nmax = utm_poly.bounds
            candidates = gpkg.execute(
                "SELECT p.geom, p.height_m FROM rtree_building_parts_geom r "
                "JOIN building_parts p ON p.fid=r.id "
                "WHERE r.maxx>=? AND r.minx<=? AND r.maxy>=? AND r.miny<=?",
                (emin, emax, nmin, nmax),
            ).fetchall()
            if not candidates:
                stats[layer][f"{hs}:no_candidate"] += 1
                continue
            parts = []
            storey_areas = Counter()
            part_heights = []
            for blob, hm in candidates:
                if not hm or hm <= 0:
                    continue
                part = parse_gpkg_geom(blob)
                if part.is_empty or part.area <= 0:
                    continue
                inter = utm_poly.intersection(part).area
                if inter >= min_part_overlap * part.area or inter >= min_part_overlap * utm_poly.area:
                    parts.append(part)
                    storeys = max(1, round(hm / 3.3))
                    storey_areas[storeys] += inter
                    part_heights.append((hm, inter))
            if not parts:
                stats[layer][f"{hs}:below_part_overlap"] += 1
                continue
            combined = union_all(parts) if len(parts) > 1 else parts[0]
            shared = utm_poly.intersection(combined).area
            cov = shared / utm_poly.area if utm_poly.area > 0 else 0.0
            union_area = utm_poly.area + combined.area - shared
            iou = shared / union_area if union_area > 0 else 0.0
            if cov < min_coverage and iou < min_coverage:
                stats[layer][f"{hs}:below_coverage"] += 1
                continue

            dom_storeys = max(storey_areas.items(), key=lambda kv: kv[1])[0]
            dom_height = round(dom_storeys * 3.3, 2)
            max_height = round(max(hm for hm, _ in part_heights), 2)
            stats[layer][f"{hs}:matched"] += 1
            if hs in ("osm-height", "osm-levels-estimate") and info["height"]:
                delta = abs(dom_height - float(info["height"]))
                deltas_known.append(delta)
                if delta > 2.0:
                    conflicts_gt2m += 1
            if hs == "default-estimate":
                corroborated[cid] = {
                    "height": dom_height,
                    "maxHeight": max_height,
                    "levels": dom_storeys,
                    "heightSource": "corroborated-storey-estimate",
                    "partCount": len(parts),
                    "iou": round(iou, 3),
                    "coverage": round(cov, 3),
                }

    deltas_known.sort()
    n = len(deltas_known)
    summary = {
        "layers": {k: dict(v) for k, v in stats.items() if v},
        "defaultEstimateCorroborated": len(corroborated),
        "knownHeightChecked": n,
        "knownMedianAbsDeltaM": round(deltas_known[n // 2], 2) if n else None,
        "knownP95AbsDeltaM": round(deltas_known[int(n * 0.95)], 2) if n else None,
        "knownConflictsGt2M": conflicts_gt2m,
    }
    return summary, corroborated


def extract_dgdat_retail_flags(dgdat_path: Path, directory_db: Path, buildings: dict[str, dict]):
    """Extract privacy-clean numeric fil / storefront counts per canonical OSM building."""
    codec = importlib.import_module("dgdat-transit")
    ext = importlib.import_module("extract-building-directory")

    with dgdat_path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        tables = codec.find_tables(data)
        rub2_r1 = list(ext.column(data, tables, "rub2", "rub1", "run"))
        rub3_r2 = list(ext.column(data, tables, "rub3", "rub2", "run"))
        fil_org = list(ext.column(data, tables, "fil", "org", "run"))
        or_org = list(ext.column(data, tables, "org_rub", "org", "run"))
        or_rub = list(ext.column(data, tables, "org_rub", "rub", "integer"))
        fr_fil = list(ext.column(data, tables, "fil_rub", "fil", "run"))
        fr_rub = list(ext.column(data, tables, "fil_rub", "rub", "integer"))
        fa_addr = list(ext.column(data, tables, "fil_address", "address", "integer"))
        fa_fil = list(ext.column(data, tables, "fil_address", "fil", "run"))

    org_r1 = defaultdict(set)
    for o, r3 in zip(or_org, or_rub):
        org_r1[o].add(rub2_r1[rub3_r2[r3 - 1] - 1])
    fil_r1 = defaultdict(set)
    for f_id, r3 in zip(fr_fil, fr_rub):
        fil_r1[f_id].add(rub2_r1[rub3_r2[r3 - 1] - 1])

    addr_fil = Counter()
    addr_retail = Counter()
    addr_office = Counter()
    addr_school = Counter()
    addr_culture = Counter()
    for a_id, f_id in zip(fa_addr, fa_fil):
        addr_fil[a_id] += 1
        r1s = fil_r1.get(f_id) or org_r1.get(fil_org[f_id - 1], set())
        if r1s & RETAIL_RUB1:
            addr_retail[a_id] += 1
        if r1s & OFFICE_RUB1:
            addr_office[a_id] += 1
        if r1s & SCHOOL_RUB1:
            addr_school[a_id] += 1
        if r1s & CULTURE_RUB1:
            addr_culture[a_id] += 1

    dir_uri = directory_db.resolve().as_uri() + "?mode=ro"
    addr_xy = {}
    dir_purposes = []
    with closing(sqlite3.connect(dir_uri, uri=True)) as dir_con:
        for aid, e_cm, n_cm in dir_con.execute("SELECT id, easting_cm, northing_cm FROM address"):
            if aid in addr_fil:
                addr_xy[aid] = (e_cm / 100.0 - ORIGIN["easting"], ORIGIN["northing"] - n_cm / 100.0)
        for e_cm, n_cm, pname in dir_con.execute(
            "SELECT a.easting_cm, a.northing_cm, p.name "
            "FROM address a JOIN map_building m ON m.map_oid=a.map_oid "
            "JOIN building_record b ON b.id=m.building_row "
            "JOIN purpose p ON p.id=b.purpose_row"
        ):
            prof = map_purpose(pname)
            if prof != "unknown":
                dir_purposes.append((e_cm / 100.0 - ORIGIN["easting"], ORIGIN["northing"] - n_cm / 100.0, prof))

    cids, polys = [], []
    for cid, info in buildings.items():
        poly = Polygon(info["rings"][0], info["rings"][1:])
        if not poly.is_valid:
            poly = make_valid(poly)
        if not poly.is_empty:
            cids.append(cid)
            polys.append(poly)
    tree = STRtree(polys)

    # Spatial join 1: fil_address commercial/retail counts
    pt_aids = list(addr_xy.keys())
    pts = [Point(addr_xy[aid]) for aid in pt_aids]
    pi, bi = tree.query(pts, predicate="within")
    retail_flags: dict[str, dict[str, int]] = {}
    for p_idx, b_idx in zip(pi, bi):
        aid = pt_aids[p_idx]
        cid = cids[b_idx]
        rec = retail_flags.setdefault(cid, {"filCount": 0, "retailCount": 0, "officeCount": 0, "schoolCount": 0, "cultureCount": 0})
        rec["filCount"] += addr_fil[aid]
        rec["retailCount"] += addr_retail[aid]
        rec["officeCount"] += addr_office[aid]
        rec["schoolCount"] += addr_school[aid]
        rec["cultureCount"] += addr_culture[aid]

    # Spatial join 2: twogis-building-directory purpose profile per OSM footprint
    p_pts = [Point(x, z) for x, z, _ in dir_purposes]
    ppi, pbi = tree.query(p_pts, predicate="within")
    purpose_votes: dict[str, Counter] = defaultdict(Counter)
    for p_idx, b_idx in zip(ppi, pbi):
        purpose_votes[cids[b_idx]][dir_purposes[p_idx][2]] += 1
    directory_profiles = {
        cid: votes.most_common(1)[0][0]
        for cid, votes in purpose_votes.items()
    }
    return retail_flags, directory_profiles


def extract_housing_db_evidence(housing_db: Path):
    """Read twogis directoryUse and seriesGroup leads from building-typology-complete.sqlite."""
    uri = housing_db.resolve().as_uri() + "?mode=ro"
    twogis_profiles: dict[str, Counter] = defaultdict(Counter)
    series_groups: dict[str, str] = {}
    with closing(sqlite3.connect(uri, uri=True)) as db:
        for bid, val in db.execute(
            "SELECT building_id, json_extract(value, '$') FROM field_evidence "
            "WHERE source_id='twogis' AND field='directoryUse'"
        ):
            prof = map_purpose(val)
            if prof != "unknown":
                twogis_profiles[bid][prof] += 1
        for bid, val in db.execute(
            "SELECT building_id, json_extract(value, '$') FROM resolved_field "
            "WHERE field='seriesGroup' AND status='recorded'"
        ):
            series_groups[bid] = val
    resolved_twogis = {bid: cnts.most_common(1)[0][0] for bid, cnts in twogis_profiles.items()}
    return resolved_twogis, series_groups


def encode_visual_delta_b64(overrides: dict[str, tuple[str, str]]) -> str:
    """Encode sorted (osm_id, upper, ground) overrides into compact delta-varint base64."""
    def put_varint(n: int, out: bytearray):
        while n >= 128:
            out.append((n & 127) | 128)
            n >>= 7
        out.append(n)

    records = {"way": [], "relation": []}
    for cid, (upper, ground) in overrides.items():
        m = OSM_ID.fullmatch(cid)
        if not m:
            continue
        code = PROFILES.index(upper) | (PROFILES.index(ground) << 4)
        records[m[1]].append((int(m[2]), code))

    buf = bytearray(b"NSKVL1")
    for kind in ("way", "relation"):
        items = sorted(records[kind])
        put_varint(len(items), buf)
        prev = 0
        for oid, code in items:
            put_varint(oid - prev, buf)
            buf.append(code)
            prev = oid
    return base64.b64encode(bytes(buf)).decode("ascii")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--world", type=Path, required=True)
    cli.add_argument("--gpkg", type=Path, default=Path(r"C:\!Claude\2GIS-Novosibirsk\2GIS-Novosibirsk-buildings-2026-06.gpkg"))
    cli.add_argument("--housing-db", type=Path, default=Path(r"C:\!Claude\NovosibirskBuildingData055\local\building-typology-complete.sqlite"))
    cli.add_argument("--directory-db", type=Path, default=Path(r"C:\!Claude\NovosibirskBuildingData055\local\twogis-building-directory.sqlite"))
    cli.add_argument("--dgdat", type=Path, default=Path(r"C:\!Claude\2GIS-Novosibirsk\2026-06\Data_Novosibirsk.dgdat"))
    cli.add_argument("--skip-heights", action="store_true", help="Skip heavy GPKG height corroboration")
    cli.add_argument("--out-stats", type=Path, default=None)
    cli.add_argument("--out-corroboration", type=Path, default=None, help="Optional local-only output JSON (do NOT commit raw 2GIS paths)")
    args = cli.parse_args()

    t0 = time.time()
    all_buildings = load_world_buildings(args.world)
    p2_region = {k: v for k, v in all_buildings.items() if v["layer"] in ("p2", "region")}
    height_summary = None
    corroborated_heights = {}
    if not args.skip_heights and args.gpkg.exists():
        height_summary, corroborated_heights = corroborate_heights(p2_region, args.gpkg)

    retail_flags, dir_profiles = extract_dgdat_retail_flags(args.dgdat, args.directory_db, all_buildings)
    twogis_profiles, series_groups = extract_housing_db_evidence(args.housing_db)

    stats = {
        "schemaVersion": 1,
        "elapsedSec": round(time.time() - t0, 2),
        "worldBuildings": len(all_buildings),
        "heightCorroboration": height_summary,
        "directoryProfiles": {
            "housingDbTwogisLinks": len(twogis_profiles),
            "directorySpatialMatches": len(dir_profiles),
            "kindYesResolved": sum(1 for cid, info in all_buildings.items() if info["kind"] == "yes" and (cid in twogis_profiles or cid in dir_profiles)),
        },
        "retailStorefrontCorroboration": {
            "buildingsWithFil": len(retail_flags),
            "buildingsWithRetailFil": sum(1 for v in retail_flags.values() if v["retailCount"] > 0),
            "residentialWithRetailFil": sum(
                1 for cid, v in retail_flags.items()
                if v["retailCount"] > 0 and all_buildings[cid]["kind"] in ("apartments", "residential", "dormitory")
            ),
        },
        "seriesGroupCount": len(series_groups),
    }
    if args.out_stats:
        args.out_stats.parent.mkdir(parents=True, exist_ok=True)
        args.out_stats.write_text(json.dumps(stats, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.out_corroboration:
        args.out_corroboration.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "heights": corroborated_heights,
            "directoryProfiles": {**dir_profiles, **twogis_profiles},
            "retailFlags": retail_flags,
            "seriesGroups": series_groups,
        }
        args.out_corroboration.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(stats, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
