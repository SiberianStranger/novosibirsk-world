"""Build the immutable web/offline regional payload from the prepared OSM and GLO-30 products."""
import argparse
from collections import defaultdict
from functools import lru_cache
import gzip
import hashlib
import json
import math
from pathlib import Path
import struct

from shapely import difference, line_merge, make_valid, union_all
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from regional_mask import polygon_rings, polygons, write_json


def digest(payload):
    return hashlib.sha256(payload).hexdigest()


def checked(path, sha):
    payload = path.read_bytes()
    if digest(payload) != sha:
        raise ValueError(f"Corrupt input {path}")
    return payload


def parts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "LineString":
        yield geometry
    elif geometry.geom_type in ("MultiLineString", "GeometryCollection"):
        for child in geometry.geoms:
            yield from parts(child)


def height_sampler(root, patches):
    @lru_cache(maxsize=18)
    def nodes(key):
        patch = patches[key]
        return struct.unpack("<4225H", gzip.decompress(checked(root / patch["file"], patch["sha256"])))

    def sample(x, z):
        ix, iz = math.floor(x / 2048), math.floor(z / 2048)
        values = nodes((ix, iz))
        u, v = (x - ix * 2048) / 32, (z - iz * 2048) / 32
        a, b = min(63, math.floor(u)), min(63, math.floor(v))
        u, v = u - a, v - b
        i = b * 65 + a
        if u + v <= 1:
            h = values[i] + u * (values[i+1] - values[i]) + v * (values[i+65] - values[i])
        else:
            h = values[i+66] + (1-u)*(values[i+65]-values[i+66]) + (1-v)*(values[i+1]-values[i+66])
        return h * .01
    return sample


def bridge_profiles(geometry, refs, sample):
    segments = defaultdict(list)
    for ref in refs:
        tile = json.loads(checked(geometry/ref["url"], ref["sha256"]))
        for layer in ("roads", "paths"):
            for way in tile[layer]:
                if way.get("bridge"):
                    segments[way["osmId"]].append(way["points"])
    profiles = {}
    for id_, lines in segments.items():
        profiles[id_] = []
        for line in parts(line_merge(MultiLineString(lines))):
            ends = line.coords[0], line.coords[-1]
            profiles[id_].append((line, sample(*ends[0]), sample(*ends[1])))
    return profiles


def set_deck(way, profiles):
    line = LineString(way["points"])
    candidates = profiles[way["osmId"]]
    center = line.interpolate(.5, normalized=True)
    track, first, last = min(candidates, key=lambda item: item[0].distance(center))
    points = []
    for a, b in zip(way["points"], way["points"][1:]):
        n = max(1, math.ceil(math.dist(a, b)/20))
        points.extend([[round(a[0]+(b[0]-a[0])*i/n,2), round(a[1]+(b[1]-a[1])*i/n,2)] for i in range(n)])
    points.append(way["points"][-1])
    heights = []
    for point in points:
        t = track.project(Point(point), normalized=True)
        crest = min(4, track.length*.0125) * 4*t*(1-t)
        heights.append(round(first + (last-first)*t + crest, 2))
    way.update(points=points, deckHeightsM=heights)


def clip_legacy(tile, legacy, legacy_buildings):
    for layer in ("roads", "paths", "rail", "buildings", "surfaces", "points"):
        rows = []
        for row in tile[layer]:
            if layer == "buildings" and row["id"] in legacy_buildings:
                continue
            if layer == "points":
                if not legacy.covers(Point(row["position"])):
                    rows.append(row)
                continue
            line = "points" in row
            geom = LineString(row["points"]) if line else Polygon(row["rings"][0], row["rings"][1:])
            if not geom.is_valid:
                geom = make_valid(geom)
            if geom.disjoint(legacy):
                rows.append(row)
                continue
            cut = difference(geom, legacy, grid_size=.01)
            for number, piece in enumerate(parts(cut) if line else polygons(cut)):
                item = {**row, "id": row["id"] + "~" + str(number)}
                if line:
                    if piece.length < .02:
                        continue
                    item["points"] = [[round(x,2), round(z,2)] for x,z in piece.coords]
                else:
                    if piece.area < .25:
                        continue
                    item["rings"] = polygon_rings(piece)
                rows.append(item)
        tile[layer] = rows


def package(geometry, dem, old, output):
    source = json.loads((geometry/"manifest.json").read_bytes())
    terrain = json.loads((dem/"manifest.json").read_bytes())
    district = json.loads((old/"manifest.json").read_bytes())
    patches = {(r["ix"], r["iz"]):r for r in terrain["patches"]}
    if (terrain["sourceProduct"], terrain["nodeCount"], terrain["heightScaleM"], terrain["patchSizeM"]) != ("glo30",[65,65],.01,2048):
        raise ValueError("Unexpected terrain product")
    legacy = union_all([box(c["ix"]*256,c["iz"]*256,(c["ix"]+1)*256,(c["iz"]+1)*256) for c in district["cells"]])
    legacy_buildings = set()
    for url in sorted({r["url"] for r in district["cells"]}):
        record = json.loads((old/url).read_bytes())
        legacy_buildings.update(r["id"] for r in record.get("features",record)["buildings"])
    sample = height_sampler(dem, patches)
    profiles = bridge_profiles(geometry, source["tiles"], sample)
    for path in ("geometry", "terrain"):
        (output/path).mkdir(parents=True, exist_ok=True)
    result = {key:source[key] for key in ("id","schemaVersion","origin","crs","tileSize","bounds","anchors","source")}
    result.update(referenceHeightM=round(sample(*district["spawn"]["position"]),2), tiles=[])
    result["terrainSource"] = {key:terrain[key] for key in ("sourceProduct","sourceSurface","buildIdentity","verticalCrs","notice","liabilityNotice","licenseUrl")}
    result["sourceGeometrySha256"] = digest((geometry/"manifest.json").read_bytes())
    result["legacyManifestSha256"] = digest((old/"manifest.json").read_bytes())
    for row in source["tiles"]:
        tile = json.loads(checked(geometry/row["url"], row["sha256"]))
        b = tile["bounds"]
        if legacy.intersects(box(b["minX"], b["minZ"], b["maxX"], b["maxZ"])):
            clip_legacy(tile, legacy, legacy_buildings)
        for way in tile["roads"] + tile["paths"]:
            if way.get("bridge"):
                set_deck(way, profiles)
        encoded = json.dumps(tile, ensure_ascii=False, separators=(",",":"), allow_nan=False).encode()
        packed = gzip.compress(encoded, compresslevel=6, mtime=0)
        sha = digest(packed)
        geo_url = f"geometry/{row['id']}.{sha[:16]}.bin"
        (output/geo_url).write_bytes(packed)
        patch = patches[row["ix"],row["iz"]]
        if patch["validNodeCount"] != 4225:
            raise ValueError(f"Missing DEM nodes in {row['id']}")
        height_url = f"terrain/{row['id']}.{patch['sha256'][:16]}.bin"
        (output/height_url).write_bytes(checked(dem/patch["file"],patch["sha256"]))
        result["tiles"].append({key:row[key] for key in ("id","ix","iz")} | {
            "url":geo_url,"sha256":sha,"bytes":len(packed),"terrainUrl":height_url,"terrainSha256":patch["sha256"],"terrainBytes":patch["bytes"]})
    write_json(output/"manifest.next.json", result)
    (output/"manifest.next.json").replace(output/"manifest.json")
    print(json.dumps({"tiles":len(result["tiles"]), "bridgeWays":len(profiles),"referenceHeightM":result["referenceHeightM"],
        "manifestBytes":(output/"manifest.json").stat().st_size,
        "geometryBytes":sum(t["bytes"] for t in result["tiles"]), "terrainBytes":sum(t["terrainBytes"] for t in result["tiles"])}))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--geometry", type=Path, required=True)
    cli.add_argument("--terrain", type=Path, required=True)
    cli.add_argument("--legacy", type=Path, default=Path("apps/web/public/world/p2"))
    cli.add_argument("--output", type=Path, default=Path("apps/web/public/world/region"))
    args = cli.parse_args()
    package(args.geometry, args.terrain, args.legacy, args.output)
