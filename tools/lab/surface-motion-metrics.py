"""Measure temporal road coverage in normal Mi-2 flight captures."""

import argparse
import json
import math
from pathlib import Path
from statistics import median, quantiles

from PIL import Image


# Both mapped carriageways. Their saved coordinates and elevations are shared
# by the reference and candidate builds.
AVENUE = {
    "way/91833465", "way/1026597862", "way/173302579",
    "way/173152688", "way/1026597859", "way/173152691",
}
ALTITUDES = [80, 380, 650]


def read_json(path):
    return json.loads(path.read_bytes())


def road_samples(directory, select=lambda row: row.get("osmId", row["id"]) in AVENUE):
    rows = {}
    for path in sorted((directory / "cells").glob("*.json")):
        for road in read_json(path)["roads"]:
            if select(road):
                rows[road["id"]] = road
    points = set()
    for road in rows.values():
        width = road["width"]
        nodes = road["points"]
        for (ax, az), (bx, bz) in zip(nodes, nodes[1:]):
            dx, dz = bx-ax, bz-az
            length = math.hypot(dx, dz)
            for i in range(2, int(length)-2, 2):
                for lateral in [-.38, -.26, -.12, .12, .26, .38]:
                    x = round(ax+(i*dx-lateral*width*dz)/length, 2)
                    z = round(az+(i*dz+lateral*width*dx)/length, 2)
                    points.add((x, z))
    return sorted(points)


def project_legacy(x, z, camera, aircraft, width, height):
    # Captures recorded before the independent flight camera use this target.
    cx, cy, cz = camera
    tx, ty, tz = aircraft["x"], aircraft["y"]+2.25, aircraft["z"]
    fx, fy, fz = tx-cx, ty-cy, tz-cz
    length = math.sqrt(fx*fx+fy*fy+fz*fz)
    fx, fy, fz = fx/length, fy/length, fz/length
    horizontal = math.hypot(fx, fz)
    rx, rz = -fz/horizontal, fx/horizontal
    ux, uy, uz = -rz*fy, rz*fx-rx*fz, rx*fy
    x, y, z = x-cx, .052-cy, z-cz
    forward = x*fx+y*fy+z*fz
    if forward <= 0:
        return None
    pixels_per_metre = height/(2*math.tan(math.radians(56)/2)*forward)
    u = width/2+(x*rx+z*rz)*pixels_per_metre
    v = height/2-(x*ux+y*uy+z*uz)*pixels_per_metre
    return u, v


def apply_matrix(matrix, vector):
    return [sum(matrix[r + 4*c] * v for c, v in enumerate(vector)) for r in range(4)]


def project(x, z, row, width, height, body_width=.16):
    if row.get("cameraView") and row.get("cameraProjection"):
        eye = apply_matrix(row["cameraView"], [x, .052, z, 1])
        cx, cy, _, cw = apply_matrix(row["cameraProjection"], eye)
        if cw <= 0:
            return None
        uv = (width*(1 + cx/cw)/2, height*(1 - cy/cw)/2)
    else:
        uv = project_legacy(x, z, row["camera"], row["aircraft"], width, height)
    if uv is None:
        return None
    u, v = uv
    # Avoid the screen margins and the helicopter itself. Keep a sample only
    # if both builds show the road at that position over several frames.
    if not (30 <= u < width-30 and 100 <= v < height-90):
        return None
    if abs(u-width/2)<width*body_width and height*.27<v<height*.85:
        return None
    return int(u), int(v)


def analyze(folder, points, altitude, prefix="flight", body_width=.16):
    traces = [[] for _ in points]
    frames = [r for r in read_json(folder/"surface-motion.json") if r["name"].startswith(f"{prefix}-{altitude}-")]
    for row in frames:
        with Image.open(folder/(row["name"]+".png")) as image:
            image = image.convert("L")
            width, height = image.size
            for i, (x,z) in enumerate(points):
                pixel = project(x,z,row,width,height,body_width)
                if pixel:
                    traces[i].append(image.getpixel(pixel))
    return frames, traces


def stats(rows, traces):
    ranges = [max(trace)-min(trace) for trace in traces]
    return {
        "cameraMetres": round(math.dist(rows[0]["camera"],rows[-1]["camera"]),2),
        "frames": len(rows),
        "medianDrawCalls": median([row["calls"] for row in rows]),
        "medianTriangles": median([row["triangles"] for row in rows]),
        "p90LumaRange": quantiles(ranges,n=10,method="inclusive")[-1],
        "largeLumaChanges": sum(r >= 40 for r in ranges),
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("reference",type=Path)
    cli.add_argument("candidate",type=Path)
    cli.add_argument("--p2",type=Path,default=Path("apps/web/public/world/p2"))
    cli.add_argument("--check",action="store_true",help="Require a reduction of large pavement fluctuations")
    args=cli.parse_args()
    points=road_samples(args.p2)
    result={}
    for altitude in ALTITUDES:
        ref_frames, reference=analyze(args.reference,points,altitude)
        new_frames, candidate=analyze(args.candidate,points,altitude)
        common=[i for i,(u,v) in enumerate(zip(reference,candidate)) if len(u)>=6 and len(v)>=6 and min(u)<70 and min(v)<70]
        if len(common)<2:
            continue
        result[altitude]={"commonRoadSamples":len(common),
            "reference":stats(ref_frames,[reference[i] for i in common]),
            "candidate":stats(new_frames,[candidate[i] for i in common])}
    print(json.dumps(result,indent=2))
    if args.check:
        for altitude in ALTITUDES:
            row=result.get(altitude)
            if not row or row["commonRoadSamples"]<100:
                raise SystemExit(f"{altitude} m: insufficient shared road samples")
            if row["candidate"]["largeLumaChanges"]>row["reference"]["largeLumaChanges"]*.4:
                raise SystemExit(f"{altitude} m: large road luma changes did not fall by 60%")


if __name__=="__main__":
    main()
