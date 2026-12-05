"""Compare projected panel silhouettes against the original selected exterior and local reference mesh.
Run beside build.py. Original downloads must stay on the local machine.
"""
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np

from build import classify, read_glb, SOURCES
from saloon import calibrated, component


def mask(parts, yaw, elevation):
    a, b = np.radians([yaw, elevation])
    camera = np.array([[np.cos(a), -np.sin(a)*np.sin(b)],
                       [0, np.cos(b)], [-np.sin(a), -np.cos(a)*np.sin(b)]])
    img = np.zeros((320, 720), dtype=np.uint8)
    for points, tris in parts:
        pts = np.rint(((points - [0,.77,0]) @ camera) * [150,-150] + [360,160]).astype(np.int32)
        for face in pts[tris]:
            cv2.fillConvexPoly(img, face, 1)
    return img > 0


def shipped(model):
    path = Path('apps/web/public/scenery/cars') / f'vaz-{model}.glb'
    _, parts = read_glb(path)
    raw = path.read_bytes()
    data = json.loads(raw[20:20+int.from_bytes(raw[12:16],'little')])
    result = [[] for _ in range(4 if model == '21099' else 3)]
    for node, _, x, t in parts:
        name = data['nodes'][node]['name']
        if name.startswith('wheel'): continue
        result[int(name[-1])].append((x,t))
    return result


def original(model):
    name, sha = SOURCES[model]
    path = Path(sys.argv[1])/name
    assert hashlib.sha256(path.read_bytes()).hexdigest() == sha
    _, source = read_glb(path)
    for i,m,x,t in source:
        spec = component(i,m) if model == '21099' else classify(model,i,m)
        if not spec or spec[0] == 'wheel': continue
        if model == '2101': x = (x+[0,0,.0985])*[.955,1.03,.962]
        elif model == '21099': x = calibrated(x)
        else: x = (x+[0,0,.0175])*[.94,1,.942]
        yield x,t


def compare(model, dest):
    sets = shipped(model)
    reference = list(original(model))
    report = []
    views = []
    for yaw, pitch in [(0,4),(40,14),(90,3),(139,12),(180,4)]:
        ref = mask(reference,yaw,pitch)
        row = []
        for lod, parts in enumerate(sets):
            test = mask(parts,yaw,pitch)
            iou = (test & ref).sum() / (test | ref).sum()
            report.append(dict(yaw=yaw,pitch=pitch,lod=lod,iou=float(iou)))
            image = np.full((*ref.shape,3),245,np.uint8)
            image[ref & test] = [90,79,61]
            image[ref & ~test] = [50,69,202]
            image[~ref & test] = [214,142,35]
            cv2.putText(image,f'{model}   LOD{lod}   {yaw} deg   {iou:.2%}',(14,28),cv2.FONT_HERSHEY_SIMPLEX,.72,(43,43,43),2)
            row.append(cv2.resize(image,(432,192),interpolation=cv2.INTER_AREA))
        views.append(np.hstack(row))
    cv2.imwrite(str(dest/f'{model}.png'),np.vstack(views))
    return report


if __name__ == '__main__':
    out = Path(sys.argv[2])
    out.mkdir(parents=True,exist_ok=True)
    report = {m: compare(m,out) for m in ['2101','2114','21099']}
    (out/'silhouettes.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    for m,rows in report.items():
        for lod in range(4 if m == '21099' else 3):
            a = [r['iou'] for r in rows if r['lod'] == lod]
            print(m,lod,round(min(a),4),round(max(a),4))
