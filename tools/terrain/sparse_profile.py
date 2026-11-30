"""Assign source-grid spacings from bounded, mapped settlement and corridor evidence."""

import argparse
from collections import Counter
from contextlib import contextmanager
from math import ceil, floor, hypot
from pathlib import Path, PurePosixPath
import json
from zipfile import ZipFile

from acquire import digest, dump_json


PATCH = 2048
CORE_ZONES = {"novosibirsk", "airport-ob", "left-south", "south-corridor", "koltsovo"}
MAJOR_ROADS = {"motorway", "trunk", "primary", "motorway_link", "trunk_link", "primary_link"}
LAND_FORMS = {"cliff", "gully", "valley"}
WATER = {"water", "river", "riverbank", "lake", "reservoir"}
LOCAL_BUILDING_COUNT = 64
MIN_SHORE_AREA = 100_000


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def ring_area(ring):
    return abs(sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(ring, ring[1:] + ring[:1]))) / 2


def clip(ring, axis, value, side):
    if not ring:
        return ring
    result = []
    old = ring[-1]
    old_inside = (old[axis] - value) * side >= 0
    for point in ring:
        inside = (point[axis] - value) * side >= 0
        if inside != old_inside:
            amount = (value - old[axis]) / (point[axis] - old[axis])
            result.append((old[0] + amount * (point[0] - old[0]), old[1] + amount * (point[1] - old[1])))
        if inside:
            result.append(point)
        old, old_inside = point, inside
    return result


def core_tiles(path, addresses):
    selected = set()
    for zone in read_json(path)["zones"]:
        if zone["id"] not in CORE_ZONES:
            continue
        for polygon in zone["polygons"]:
            exterior = polygon[0]
            xs, zs = zip(*exterior)
            for ix in range(floor(min(xs) / PATCH), ceil(max(xs) / PATCH)):
                for iz in range(floor(min(zs) / PATCH), ceil(max(zs) / PATCH)):
                    cell = ix, iz
                    if cell not in addresses or cell in selected:
                        continue
                    ring = exterior
                    for axis, bound, side in ((0, ix * PATCH, 1), (0, (ix + 1) * PATCH, -1),
                                              (1, iz * PATCH, 1), (1, (iz + 1) * PATCH, -1)):
                        ring = clip(ring, axis, bound, side)
                    if ring_area(ring) > 1:
                        selected.add(cell)
    return selected


@contextmanager
def catalogue_source(path):
    if path.suffix.lower() != ".zip":
        yield read_json(path), lambda name: read_json(path.parent / name)
        return
    with ZipFile(path) as archive:
        name, = [m.filename for m in archive.infolist() if PurePosixPath(m.filename).name == "catalog.json"]
        base = PurePosixPath(name).parent

        def read(name):
            return json.loads(archive.read(str(base / name)))

        yield read("catalog.json"), read


def catalogue_tiles(catalogue, read):
    if "tiles" in catalogue:
        yield from catalogue["tiles"]
    else:
        for page in catalogue["pages"]:
            yield from read(page["url"])["tiles"]


def mapped_features(paths, addresses):
    builtup, town, villages, transport, structures, shoreline, landforms = (set() for _ in range(7))
    for catalogue in paths:
        with catalogue_source(catalogue) as (manifest, read):
            for row in catalogue_tiles(manifest, read):
                address = row["ix"], row["iz"]
                if address not in addresses:
                    continue
                counts = row.get("featureCounts", {})
                if counts.get("buildings", 0) >= LOCAL_BUILDING_COUNT:
                    builtup.add(address)
                if counts and not any(counts.get(k, 0) for k in ("points", "surfaces", "rail", "roads", "paths")):
                    continue
                data = read(row["url"])
                if not counts and len(data.get("buildings", [])) >= LOCAL_BUILDING_COUNT:
                    builtup.add(address)
                road = [r for r in data.get("roads", []) if r["kind"] in MAJOR_ROADS]
                rail = [r for r in data.get("rail", []) if r["kind"] in {"rail", "narrow_gauge"}]
                if road or rail:
                    transport.add(address)
                if any(r.get("bridge") or r.get("tunnel") or r.get("cutting") for r in road + rail):
                    structures.add(address)
                places = {p["kind"] for p in data.get("points", [])}
                if places & {"city", "town"}:
                    town.add(address)
                if "village" in places:
                    villages.add(address)
                surface = data.get("surfaces", [])
                water_area = sum(ring_area(s["rings"][0]) - sum(map(ring_area, s["rings"][1:]))
                                 for s in surface if s["kind"] in WATER and s.get("rings"))
                if MIN_SHORE_AREA <= water_area <= PATCH * PATCH - MIN_SHORE_AREA:
                    shoreline.add(address)
                if any(r["kind"] in LAND_FORMS for r in surface + data.get("paths", []) + data.get("points", [])):
                    landforms.add(address)
    return builtup, town, villages, transport, structures, shoreline, landforms


def supplemental_landforms(path, origin, addresses):
    if path is None:
        return set(), []
    from rasterio.warp import transform

    selected, features = set(), []
    for row in read_json(path)["elements"]:
        geometries = [row.get("geometry")] if row["type"] == "way" else [m.get("geometry") for m in row.get("members", [])]
        hits = set()
        for line in geometries:
            if not line or len(line) < 2 or any(point is None for point in line):
                continue
            east, north = transform("EPSG:4326", "EPSG:32644", [p["lon"] for p in line], [p["lat"] for p in line])
            points = [(e - origin["easting"], origin["northing"] - n) for e, n in zip(east, north)]
            for (x, z), (a, b) in zip(points, points[1:]):
                subdivisions = max(1, ceil(hypot(a - x, b - z) / 64))
                hits.update((floor((x + (a - x) * i / subdivisions) / PATCH),
                             floor((z + (b - z) * i / subdivisions) / PATCH)) for i in range(subdivisions + 1))
        hits &= addresses
        if hits:
            selected.update(hits)
            features.append({"osmId": f"{row['type']}/{row['id']}", "kind": row["tags"]["natural"],
                             "addresses": sorted(hits)})
    return selected, features


def supplemental_places(path, origin, addresses):
    if path is None:
        return set(), set()
    from rasterio.warp import transform

    points = read_json(path).get("settlements", [])
    if not points:
        return set(), set()
    east, north = transform("EPSG:4326", "EPSG:32644", [p["lon"] for p in points], [p["lat"] for p in points])
    towns, villages = set(), set()
    for p, e, n in zip(points, east, north):
        cell = (floor((e - origin["easting"]) / PATCH), floor((origin["northing"] - n) / PATCH))
        if cell in addresses:
            (villages if p["place"] == "village" else towns).add(cell)
    return towns, villages


def build(args):
    region = read_json(args.addresses)
    if region["tileSize"] != PATCH:
        raise ValueError("Unexpected geometry tile size")
    addresses = {tuple(row) for row in region["addresses"]}
    core = core_tiles(args.metro_mask, addresses)
    builtup, town, villages, transport, structures, shoreline, mapped = mapped_features(args.catalogue, addresses)
    supplemental, features = supplemental_landforms(args.landforms, region["origin"], addresses)
    new_towns, new_villages = supplemental_places(args.landforms, region["origin"], addresses)
    town |= new_towns
    villages |= new_villages
    detail = core | builtup | town | structures | mapped | supplemental | (transport & shoreline)
    nearby = {(ix + x, iz + z) for ix, iz in builtup | town for x in (-1, 0, 1) for z in (-1, 0, 1)} & addresses
    middle = (nearby | villages | transport | shoreline) - detail
    profile = [[ix, iz, 32 if (ix, iz) in detail else 64 if (ix, iz) in middle else 128] for ix, iz in sorted(addresses)]
    report = {
        "policy": "semantic-sparse-v1", "crs": region["crs"], "origin": region["origin"], "tileSize": PATCH,
        "sourceHashes": {p.name: digest(p) for p in (args.addresses, args.metro_mask, *args.catalogue)},
        "sourceCatalogues": [{"file": str(p), "sha256": digest(p)} for p in args.catalogue],
        "explicitLandformSourceSha256": digest(args.landforms) if args.landforms else None,
        "explicitLandforms": features, "requestedSpacingCounts": dict(Counter(r[2] for r in profile)),
        "evidenceTileCountsBeforePrecedence": {"metropolitanCore": len(core), "builtup": len(builtup),
            "mappedTown": len(town), "village": len(villages), "nearBuiltup": len(nearby),
            "majorTransport": len(transport), "routeStructure": len(structures), "majorShore": len(shoreline),
            "mappedLandform": len(mapped | supplemental), "transportAndShore": len(transport & shoreline)},
        "rawHeightBytes": sum(2 * (PATCH // row[2] + 1) ** 2 for row in profile), "addresses": profile,
    }
    dump_json(args.output, report)
    print({k: report[k] for k in ("requestedSpacingCounts", "evidenceTileCountsBeforePrecedence", "rawHeightBytes")}, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--addresses", required=True, type=Path)
    parser.add_argument("--metro-mask", required=True, type=Path)
    parser.add_argument("--catalogue", required=True, type=Path, action="append")
    parser.add_argument("--landforms", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    build(parser.parse_args())


if __name__ == "__main__":
    main()
