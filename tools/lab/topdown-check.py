"""Local P2 satellite overlays. Run under the small host-budget profile."""
from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "local/screenshots/owner-priorities"
OUTPUT = ROOT / "local/screenshots/topdown"
CELLS = ROOT / "apps/web/public/world/p2/cells"

# Pixel picks are on road centerlines or the ground-level granite apron.
# Fit on frame 07. Two granite corners and two road points train the fit.
FIT_07 = [
    ("Sovetskaya / Gorkogo", (-163.56, 245.51), (70, 812)),
    ("Serebrennikovskaya / Gorkogo", (341.36, 154.9), (962, 688)),
    ("Memorial apron north-west", (63.11, -133.7), (490, 161)),
    ("Memorial apron north-east", (79.87, -136.7), (520, 157)),
]
HOLD_07 = [
    ("Memorial apron south-east", (93.39, -96.96), (538, 226)),
    ("Serebrennikovskaya / Deputatskaya", (304.89, -53.98), (920, 309)),
    ("Krasny Prospekt east / Deputatskaya", (58.56, -9.36), (486, 376)),
]
HOLD_08 = [
    ("Memorial apron north-west", (63.11, -133.7), (721, 695)),
    ("Memorial apron north-east", (79.87, -136.7), (751, 690)),
    ("Memorial apron south-east", (93.39, -96.96), (772, 760)),
]
OUTLINE_FIT = [
    ("Sovetskaya / Gorkogo", (-163.56, 245.51), (310, 724)),
    ("Serebrennikovskaya / Gorkogo", (341.36, 154.9), (756, 651)),
    ("Serebrennikovskaya / Deputatskaya", (304.89, -53.98), (724, 475)),
    ("Krasny Prospekt east / Deputatskaya", (58.56, -9.36), (502, 493)),
]
OUTLINE_HOLD = [
    ("Krasny Prospekt west / Gorkogo", (76.21, 202.48), (512, 692)),
    ("Krasny Prospekt east / Gorkogo", (99.62, 198.07), (532, 688)),
    ("Krasny Prospekt east / Ordzhonikidze", (24.68, -214.7), (466, 330)),
]
# Each image uses the same raster orientation. Register panning/zoom to frame 03 by
# recurring ground features (benches, plaza seams, paths and crosswalks). Transfer
# values have lower confidence than the reference fit and are kept explicit.
FROM_03 = {
    "01": (1, 151, 20), "02": (.5, 468, 264), "03": (1, 0, 0),
    "04": (4, -816, -1519), "05": (2, 652, -104), "06": (2, 51, -1077),
    "07": (.5, 487, -89), "08": (.5, 719, 441),
    "09": (2, -1580, -346), "10": (1, -380, 146),
}
FEATURES = {
    "memorial": "way/1254292477", "opera": "way/25642973",
    "theatre park": "way/25642995", "paving": "relation/6656337",
    "left diagonal": "way/28534192", "right diagonal": "way/78389330",
    "north bench/divider": "way/350621308", "cross divider": "way/350621287",
    "south bench/divider": "way/350621292",
}

# Screen picks for objects below are never ground control. They are visual features
# that can be exported as approximate world coordinates through the inverse fit.
OBSERVATIONS = {
   "03": {
       "central flower bed": [(221,516),(330,500),(334,528),(225,544)],
       "north lawn array": [(352,196),(408,187),(432,398),(378,407)],
       "south lawn array": [(395,606),(467,595),(493,796),(422,808)],
       "north diagonal fragment": [(99,338),(202,354),(325,419)],
       "south diagonal fragment": [(159,751),(233,711),(364,646)],
       "north bench endpoints": [(224,490),(333,473)],
       "south bench endpoints": [(235,566),(339,550)],
       "open axis endpoints": [(125,547),(481,488)],
   },
   "04": {"central bed close up": [(65,541),(507,479),(525,602),(80,662)],
          "north bench row close up": [(107,453),(447,399)],
          "south bench row close up": [(148,743),(450,698)]},
}
COLORS = {"buildings": (228,112,87,190), "surfaces": (150,237,115,180),
          "roads": (108,193,255,210), "paths": (250,222,98,220), "points": (166,255,188,230)}

def solve(coefficients, values):
    rows = [list(row) + [value] for row, value in zip(coefficients, values)]
    for i in range(len(rows)):
        k = max(range(i,len(rows)), key=lambda j: abs(rows[j][i]))
        rows[i], rows[k] = rows[k], rows[i]
        divisor = rows[i][i]
        if abs(divisor) < 1e-12:
            raise ValueError("Degenerate ground controls")
        rows[i] = [v / divisor for v in rows[i]]
        for j in range(len(rows)):
            if j != i:
                factor = rows[j][i]
                rows[j] = [a - factor*b for a,b in zip(rows[j],rows[i])]
    return tuple(row[-1] for row in rows)

def fit(anchors):
    X = [(*world, 1) for _,world,_ in anchors]
    gram = [[sum(row[a]*row[b] for row in X) for b in range(3)] for a in range(3)]
    return tuple(solve(gram, [sum(row[i]*anchor[2][j] for row,anchor in zip(X,anchors))
                              for i in range(3)]) for j in range(2))

def project(matrix, p):
    x,z = p
    return tuple(a*x+b*z+c for a,b,c in matrix)

def unproject(matrix, p):
    (a,b,o),(c,d,t) = matrix
    u,v = p[0]-o,p[1]-t
    det = a*d-b*c
    return ((d*u-b*v)/det,(-c*u+a*v)/det)

def transfer(matrix, target):
    k,u,v = FROM_03[target]
    ref,ru,rv = FROM_03["07"]
    s = k/ref
    return tuple((s*a,s*b,s*(t-offset)+shift)
                 for (a,b,t),offset,shift in zip(matrix,(ru,rv),(u,v)))

def residuals(matrix, anchors):
    return [{"name": name, "world": world, "observedPx": pixel,
             "deltaPx": [round(a-b,2) for a,b in zip(project(matrix,world),pixel)],
             "errorM": round(math.dist(world,unproject(matrix,pixel)),2)}
            for name,world,pixel in anchors]

def load_world():
    world = {layer: {} for layer in COLORS}
    tiles = sorted(CELLS.glob("c*.json"))
    if len(tiles) != 16:
        raise ValueError(f"Expected 16 real P2 tiles, got {len(tiles)}")
    for file in tiles:
        tile = json.loads(file.read_text(encoding="utf8"))
        for layer,records in world.items():
            for row in tile[layer]:
                previous = records.setdefault(row["id"], row)
                if previous != row:
                    raise ValueError(f"Conflicting feature {layer}/{row['id']}")
    return world

def overlay(frame, matrix, world, shapes, image):
    from PIL import ImageDraw
    draw = ImageDraw.Draw(image, "RGBA")
    def polygon(loop, ink, width=2):
        coords = [project(matrix,p) for p in loop]
        draw.line(coords+[coords[0]], fill=ink, width=width)
    for layer,records in world.items():
        ink = COLORS[layer]
        for row in records.values():
            if "rings" in row:
                for ring in row["rings"]:
                    polygon(ring,ink)
            elif "points" in row:
                draw.line([project(matrix,p) for p in row["points"]],fill=ink,width=2)
            else:
                x,y=project(matrix,row["position"])
                draw.ellipse((x-2,y-2,x+2,y+2),fill=ink)
    for polygon_points in shapes:
        if len(polygon_points) >= 3:
            polygon(polygon_points,(255,75,202,230),3)
        else:
            draw.line([project(matrix,p) for p in polygon_points],fill=(255,75,202,230),width=3)
    for role, rows in (("fit", FIT_07), ("held", HOLD_07)) if frame == "07" else ():
        for name,world_pt,pixel in rows:
            px,py = pixel
            x,y=project(matrix,world_pt)
            color = (45,244,254,255) if role=="held" else (253,249,255,255)
            draw.line((x,y,px,py),fill=color,width=3)
            draw.ellipse((px-4,py-4,px+4,py+4),outline=color,width=2)
            draw.text((px+6,py+4),name,fill=color,stroke_width=1,stroke_fill=(30,30,30,255))
    draw.text((40,34),"P2 GIS | blue road, gold path, green surface, coral shell, magenta render",
              fill=(245,248,251,255),stroke_width=2,stroke_fill=(35,42,47,255))

def model_footprints(world):
    # Same support transforms as packages/render/landmarks.ts and square.ts.
    def orient(points, center, angle):
        c,s=math.cos(angle),math.sin(angle)
        return [(center[0]+c*x+s*z,center[1]-s*x+c*z) for x,z in points]
    footprint = orient([(-87.69,-26.4),(-79.6,-26.4),(-79.6,28.6),(-87.69,28.6)],(288.6633,-155.0322),0.154)
    monument = orient([(-4.6,-20.45),(4.6,-20.45),(4.6,19.05),(-4.6,19.05)],(78.2491,-115.3351),0.176)
    script = (ROOT/"packages/render/plaza-landscape.ts").read_text(encoding="utf8")
    readings = json.loads(re.search(r"/\* topdown-begin \*/\s*({.*?})\s*/\* topdown-end \*/",script,re.S)[1])
    land = []
    def mix(a,b,t):
        return [a[i]+(b[i]-a[i])*t for i in range(2)]
    for key, polygon in readings.items():
        if key.endswith("Array"):
            def at(u,v):
                return mix(mix(polygon[0],polygon[1],u),mix(polygon[3],polygon[2],u),v)
            for v0,v1 in [(0.006,.22),(.255,.515),(.553,.793),(.835,.987)]:
                for u0,u1 in [(.025,.165),(.315,.61),(.713,.965)]:
                    land.append([at(u0,v0),at(u1,v0),at(u1,v1),at(u0,v1)])
        elif "Diagonal" in key:
            a,b = polygon
            x,z = mix(a,b,.5)
            def distance(w):
                return min(segment_distance((x,z),p,q) for p,q in zip(w["points"],w["points"][1:]))
            if not any(distance(w) < w["width"]/2+1.4 for w in world["paths"].values()):
                land.append(polygon)
        else:
            land.append(polygon)
    return [footprint,monument,*land], readings

def segment_distance(p,a,b):
    x,z = p
    dx,dz = b[0]-a[0],b[1]-a[1]
    t = min(1,max(0,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz))) if dx or dz else 0
    return math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)

def landscape_deltas(observations, world, readings):
    results={}
    axes=observations["03"]["open axis endpoints"]
    results["axisEndpointToEntranceM"]=round(math.dist(axes[1],(202.2,-140.78)),2)
    results["axisSpanM"]=round(math.dist(*axes),2)
    for key,points in readings.items():
        if "Diagonal" in key:
            p=tuple((a+b)/2 for a,b in zip(*points))
            distance,way = min((min(segment_distance(p,a,b) for a,b in zip(w["points"],w["points"][1:])),w["id"])
                               for w in world["paths"].values())
            results[key]={"midpoint":p,"nearestOsmPath":way,"gapM":round(distance,2)}
    close=observations["04"]["central bed close up"]
    results["bedCloseupCornerDeltasM"]=[round(math.dist(a,b),2) for a,b in zip(readings["flowerBed"],close)]
    return results

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frame", action="append", choices=[*FROM_03,"outline"])
    parser.add_argument("--measure-only", action="store_true")
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    base = fit(FIT_07)
    outline = fit(OUTLINE_FIT)
    world = load_world()
    polygons,readings = model_footprints(world)
    observations = {n: {k: [[round(x,2) for x in unproject(transfer(base,n),p)] for p in pp]
                        for k,pp in items.items()} for n,items in OBSERVATIONS.items()}
    report = {"fit07":residuals(base,FIT_07), "holdout07":residuals(base,HOLD_07),
              "transferCheck08":residuals(transfer(base,"08"),HOLD_08),
              "holdoutOutline":residuals(outline,OUTLINE_HOLD),"transfersFrom03":FROM_03,"observations":observations,
              "landscapeDeltas":landscape_deltas(observations,world,readings)}
    (OUTPUT/"fit.json").write_text(json.dumps(report,indent=2),encoding="utf8")
    for row in report["holdout07"]:
        print(row["name"], row["errorM"], "m")
    if args.measure_only:
        return
    from PIL import Image
    for frame in args.frame or [*FROM_03,"outline"]:
        filename = "center-outline.png" if frame == "outline" else f"satellite-{frame}.png"
        with Image.open(SOURCE/filename) as original:
            image = original.convert("RGB")
            overlay(frame, outline if frame == "outline" else transfer(base,frame), world, polygons, image)
            image.save(OUTPUT/f"{frame}-overlay.jpg", quality=88, optimize=False)
            image.close()

if __name__ == "__main__":
    main()
