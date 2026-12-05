"""Compare the low square view and the paired, moving Ob camera orbits."""

import argparse
from collections import defaultdict
from functools import lru_cache
import gzip
import json
import math
from pathlib import Path
from runpy import run_path
import struct

from PIL import Image


LAB = Path(__file__).resolve().parent
road = run_path(str(LAB / "surface-motion-metrics.py"))
geo = run_path(str(LAB.parent / "geo" / "aerial_overview.py"))
read_json = road["read_json"]
inside_polygon = geo["inside_polygon"]


def water_probes(world):
    region = read_json(world / "region/manifest.json")
    legacy = read_json(world / "p2/manifest.json")
    city = {(c["ix"], c["iz"]) for c in legacy["cells"]}
    wet = geo["water_bounds"](geo["legacy_water"](world / "p2", legacy))
    def has_legacy_water(x,z):
        return geo["wet_at"](x, z, wet)
    by_tile = {r["id"]: r for r in region["tiles"]}

    @lru_cache(maxsize=16)
    def tile(tile_id):
        ref = by_tile[tile_id]
        data = json.loads(gzip.decompress((world / "region" / ref["url"]).read_bytes()))
        dem = gzip.decompress((world / "region" / ref["terrainUrl"]).read_bytes())
        nodes = math.isqrt(len(dem)//2)
        return data, dem, nodes

    @lru_cache(maxsize=4096)
    def weight(x, z):
        distance = min(512, min(math.hypot(max(ix*256-x, x-(ix+1)*256, 0),
                                          max(iz*256-z, z-(iz+1)*256, 0)) for ix, iz in city))
        t = distance/512
        return t*t*(3-2*t)

    def terrain(base_x, base_z, x, z, dem, nodes, step):
        cx, cz = (x-base_x)/step, (z-base_z)/step
        c, r = min(nodes-2, int(cx)), min(nodes-2, int(cz))
        u, v = cx-c, cz-r
        def height(i, j):
            raw = struct.unpack_from("<H", dem, 2*(j*nodes+i))[0]
            return (raw*.01-region["referenceHeightM"])*weight(base_x+i*step, base_z+j*step)
        a, b, c1, d = height(c,r), height(c+1,r), height(c,r+1), height(c+1,r+1)
        return a+u*(b-a)+v*(c1-a) if u+v<=1 else d+(1-u)*(c1-d)+(1-v)*(b-d)

    probes = []
    for x in range(-2400, 2200, 64):
        for z in range(300, 4220, 64):
            ix, iz = x//2048, z//2048
            tile_id = f"r{ix}_{iz}"
            if tile_id not in by_tile:
                continue
            in_city = (x//256, z//256) in city
            data, dem, nodes = tile(tile_id)
            wet_rings = (s["rings"] for s in data["surfaces"] if s["kind"]=="water")
            neighbourhood = [(x,z),(x-24,z),(x+24,z),(x,z-24),(x,z+24)]
            is_wet = (all(has_legacy_water(a,b) for a,b in neighbourhood) if in_city else
                      any(all(inside_polygon(a,b,rings) for a,b in neighbourhood) for rings in wet_rings))
            if is_wet:
                step = 2048//(nodes-1)
                y = terrain(ix*2048, iz*2048, x, z, dem, nodes, step)
                probes.append((x,z,in_city,has_legacy_water(x,z),tile_id,y))
    return probes, terrain


def coarse_height(world, terrain):
    index = read_json(world / "aerial/index.json")
    pages = {(x,z):h for x,z,h in index["pages"]}

    @lru_cache(maxsize=12)
    def buffer(x, z):
        name = f"q{x}_{z}.{pages[x,z][:16]}.bin"
        return (world/"aerial"/name).read_bytes()

    def elevation(x, z):
        qx, qz = x//32768, z//32768
        return terrain(qx*32768,qz*32768,x,z,buffer(qx,qz),65,512)
    return elevation


def project(row, x, y, z):
    matrix = road["apply_matrix"]
    clip = matrix(row["cameraProjection"],matrix(row["cameraView"],[x,y,z,1]))
    if clip[3]<=0 or abs(clip[2])>clip[3]:
        return None
    u, v = (1+clip[0]/clip[3])/2, (1-clip[1]/clip[3])/2
    if not (.06<u<.94 and .12<v<.93) or abs(u-.5)<.22 and .2<v<.84:
        return None
    return int(row["width"]*u),int(row["height"]*v)


def ob_frames(reference, candidate, world, ref_world):
    points, terrain = water_probes(world)
    elevations = [coarse_height(ref_world,terrain), coarse_height(world,terrain)]
    old_water = [read_json(path/"aerial/index.json")["schemaVersion"] < 3 for path in [ref_world,world]]
    captures = [read_json(path/"surface-motion.json") for path in [reference,candidate]]
    counts = defaultdict(lambda: [0,0,0])
    for first,second in zip(*captures):
        assert first["name"]==second["name"]
        name = first["name"]
        if not (name.startswith("river-") and "bearing" in name):
            continue
        images = [Image.open(path/(name+".png")).convert("RGB") for path in [reference,candidate]]
        try:
            for x,z,city,p2water,tile_id,fine_y in points:
                pixels = []
                for i,(row,image) in enumerate(zip([first,second],images)):
                    y = fine_y if tile_id in row["regional"]["resident"] else elevations[i](x,z)
                    if city:
                        y = -.043 if old_water[i] else 0
                    elif p2water and old_water[i]:
                        y = max(-.043,y)
                    pixel = project(row,x,y,z)
                    if pixel is None:
                        break
                    r,g,b = image.getpixel(pixel)
                    pixels.append(int(b-r>=12 and g-r>=5))
                if len(pixels)==2:
                    row = counts[name]
                    row[0]+=1
                    row[1]+=pixels[0]
                    row[2]+=pixels[1]
        finally:
            for image in images:
                image.close()
    return dict(counts)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("reference",type=Path)
    cli.add_argument("candidate",type=Path)
    cli.add_argument("--world",type=Path,default=Path("apps/web/public/world"))
    cli.add_argument("--reference-world",type=Path,default=Path("docs/play/world"))
    args = cli.parse_args()
    kinds = {"primary","primary_link","secondary","secondary_link","tertiary","residential"}
    points = [(x,z) for x,z in road["road_samples"](args.world/"p2", lambda road: road["kind"] in kinds)
              if -140<x<250 and -270<z<200]
    # The fuselage occupies a smaller horizontal region in the low-angle
    # capture than in the steep, above-helicopter comparison.
    before,baseline = road["analyze"](args.reference,points,67,"square",.075)
    after,candidate = road["analyze"](args.candidate,points,67,"square",.075)
    common = [(a,b) for a,b in zip(baseline,candidate) if len(a)>=6 and len(b)>=6 and min(a)<70 and min(b)<70]
    assert len(common)>=100, "insufficient matched street sample points"
    summary = {"street":{"commonRoadSamples":len(common),
        "reference":road["stats"](before,[a for a,_ in common]),
        "candidate":road["stats"](after,[b for _,b in common])},
        "ob":ob_frames(args.reference,args.candidate,args.world,args.reference_world)}
    print(json.dumps(summary,indent=2))


if __name__=="__main__":
    main()
