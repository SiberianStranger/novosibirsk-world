"""Compare visible body depth to a licensed source in 16 matched views; no source is exported."""
import json
import sys
from pathlib import Path
import numpy as np
from numba import njit
from silhouettes import original, shipped


@njit
def draw(zbuffer, points, faces):
    for a, b, c in faces:
        x, y, z = points[a]
        u, v, w = points[b] - points[a]
        r, s, t = points[c] - points[a]
        det = u*s - r*v
        if abs(det) < 1.e-8:
            continue
        for j in range(max(0, int(min(y, y+v, y+s))), min(len(zbuffer), 1+int(max(y, y+v, y+s)))):
            for i in range(max(0, int(min(x, x+u, x+r))), min(zbuffer.shape[1], 1+int(max(x, x+u, x+r)))):
                m = ((i-x)*s - (j-y)*r)/det
                n = ((j-y)*u - (i-x)*v)/det
                if m >= 0 and n >= 0 and m+n <= 1:
                    zbuffer[j, i] = max(zbuffer[j, i], z + m*w + n*t)


def depth(parts, yaw, pitch):
    a, b = np.radians([yaw, pitch])
    camera = np.array([[np.cos(a), -np.sin(a)*np.sin(b), np.sin(a)*np.cos(b)],
                       [0, np.cos(b), np.sin(b)],
                       [-np.sin(a), -np.cos(a)*np.sin(b), np.cos(a)*np.cos(b)]])
    buf = np.full((640, 1024), -10.)
    for x, t in parts:
        draw(buf, (x - [0, .75, 0]) @ camera * [210, -210, 1] + [512, 320, 0], t)
    return buf


def compare(model):
    source = list(original(model))
    levels = shipped(model)
    rows = []
    for yaw in range(0, 360, 45):
        for pitch in (6, 29):
            ref = depth(source, yaw, pitch)
            mask = ref > -10
            for lod, parts in enumerate(levels):
                test = depth(parts, yaw, pitch)
                delta = (ref-test)[mask]
                rows.append(dict(yaw=yaw, pitch=pitch, lod=lod, pixels=len(delta),
                                 missing=int(np.sum(test[mask] == -10)),
                                 recessed20mm=int(np.sum(delta > .02)),
                                 forward20mm=int(np.sum(delta < -.02)),
                                 medianMM=float(np.median(np.abs(delta))*1000)))
    for lod in range(len(levels)):
        subset = [r for r in rows if r['lod'] == lod]
        total = sum(r['pixels'] for r in subset)
        print(model, lod, total, {k: round(sum(r[k] for r in subset)/total*100, 3)
              for k in ('missing', 'recessed20mm', 'forward20mm')})
    return rows


if __name__ == '__main__':
    Path(sys.argv[2]).write_text(json.dumps({m: compare(m) for m in ('2114', '21099')}, indent=2), encoding='utf8')
