"""Build the two licensed game cars. See docs/research/zhiguli.md for reproduction."""
from pathlib import Path
import hashlib, json, struct, sys
import numpy as np
from scipy.spatial.transform import Rotation
from fast_simplification import simplify
from saloon import saloon
from distant import shell
from panels import bonnet, split_normals, radiator, door_skin, soft_door_normals, clear_window_apertures, door_handles

SOURCES = {
    '2101': ('vaz-2101_1970-1980.glb', 'ac6cfca940efe68917cae2654869ba8ef1a3ce484c93a60f345f5a2cd8e2d1d8'),
    '2114': ('vaz_2114.glb', 'f064828683d61f8904bd8cf7ef5ea28fdc6e19f226eefbdd015565ff1c21c7a8'),
}

def read_glb(path, source_normals=None):
    with path.open('rb') as stream:
        length = struct.unpack('<5I', stream.read(20))[3]
        data = json.loads(stream.read(length))
        stream.read(8)
        blob = stream.read()

    def attr(i):
        a = data['accessors'][i]
        view = data['bufferViews'][a['bufferView']]
        dtype = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1'}[a['componentType']]
        width = {'SCALAR': 1, 'VEC3': 3}[a['type']]
        assert view.get('byteStride', np.dtype(dtype).itemsize * width) == np.dtype(dtype).itemsize * width
        return np.frombuffer(blob, dtype, count=a['count'] * width,
                             offset=view.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, width)

    def walk(i, parent):
        node = data['nodes'][i]
        matrix = np.eye(4)
        matrix[:3, :3] = Rotation.from_quat(node.get('rotation', [0, 0, 0, 1])).as_matrix() @ np.diag(node.get('scale', [1]*3))
        matrix[:3, 3] = node.get('translation', [0]*3)
        matrix = parent @ (np.array(node['matrix']).reshape(4, 4).T if 'matrix' in node else matrix)
        if 'mesh' in node:
            for primitive in data['meshes'][node['mesh']]['primitives']:
                if primitive.get('mode', 4) != 4:
                    continue
                xyz = attr(primitive['attributes']['POSITION']) @ matrix[:3, :3].T + matrix[:3, 3]
                faces = attr(primitive['indices']).reshape(-1, 3)
                if np.linalg.det(matrix[:3, :3]) < 0:
                    faces = faces[:, ::-1]
                if source_normals is not None:
                    n = attr(primitive['attributes']['NORMAL']) @ np.linalg.inv(matrix[:3, :3])
                    source_normals[i] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1.e-12)
                yield i, primitive['material'], xyz, faces
        for child in node.get('children', []):
            yield from walk(child, matrix)

    return data['asset']['extras'], [part for i in data['scenes'][0]['nodes'] for part in walk(i, np.eye(4))]


def classify(model, i, m):
    # Per-node decisions are pinned to the hashes above. Preserve the thin glazing, lamps and grille.
    if model == '2101':
        if i in (41, 42, 45, 46, 48, 50, 51, 72, 73, 79, 81, 85, 87, 93, 94):
            return
        if i in (91, 96, 97):
            return 'wheel', {91:'steel', 96:'rim', 97:'rubber'}[i], .18
        if m == 0: return 'paint', 'white', .78
        if m == 19: return 'glass', 'glass', 1
        if i == 67: return 'brake', 'red', .5
        if i == 64: return 'trim', 'light', .48
        if m in (1, 4, 12): return 'trim', 'steel', .54 if i == 53 else .28
        return 'trim', 'fabric' if m in (2, 6, 8, 10) else 'black', .17
    if i in (138, 139, 140, 308, 309, 310): return 'trim', 'darksteel', .085
    if i == 241: return 'paint', 'white', .16
    if m in (56, 58): return 'glass', 'glass', 1
    if i in (60, 63, 84, 220, 223, 226, 230, 243, 245, 251, 257):
        return 'paint', 'white', .051 if i != 257 else .09
    if i in (115, 116, 321, 322): return 'brake', 'red', .17
    if i in (142, 145, 86, 228): return 'trim', 'amber', .12
    if i in (143, 146, 247): return 'trim', 'light', .16
    if i in (77, 306, 233, 252): return 'trim', 'steel', .07
    if i in (102, 104, 215, 217, 326, 328): return 'trim', 'fabric', .045
    if i in (61, 64, 76, 85, 90, 94, 106, 221, 224, 227, 231, 241, 249, 258, 259, 264,
             265, 268, 271, 275, 294, 305, 312):
        return 'trim', 'black', .026 if i not in (241, 275, 76, 305) else .095


def reduce(xyz, faces, ratio, max_cell=1.0):
    # Weld UV seams within a single material only. QEM can then collapse flat panels across UV islands.
    target = max(8, int(len(faces) * ratio))
    source = xyz[faces].reshape(-1, 3)
    # Some source parts have double walls and many tiny disconnected fasteners. Cluster
    # in physical units, selecting the finest grid which leaves a useful QEM budget.
    extent = np.ptp(source, axis=0).max()
    for cell in [0.00001, .002, .005, .01, .018, .028, .045, .07, .10, .15, .22]:
        _, remap = np.unique(np.rint(source / cell).astype(np.int32), axis=0, return_inverse=True)
        remap = remap.ravel()
        counts = np.bincount(remap)
        points = np.stack([np.bincount(remap, weights=coord) / counts for coord in source.T], axis=1)
        tris = remap.reshape(-1, 3).astype(np.int32)
        key = np.sort(tris, axis=1)
        good = (key[:, 0] != key[:, 1]) & (key[:, 1] != key[:, 2])
        tris = tris[good][np.unique(key[good], axis=0, return_index=True)[1]]
        if len(tris) <= target * 3 or cell >= extent / 6 or cell >= max_cell: break
    if target < len(tris):
        points, tris = simplify(points, tris, target_count=target, agg=8)
    return points, tris


def distant_wheel(segments):
    # A closed tyre and hub preserve a circular silhouette even at ten screen pixels.
    a = np.arange(segments) * (2*np.pi / segments)
    def ring(x, r):
        return np.column_stack((np.full(segments, x), np.cos(a)*r, np.sin(a)*r))
    i = np.arange(segments)
    j = (i+1) % segments
    def strip(a, b, color):
        return np.vstack([a, b]), np.vstack([np.stack([i, j, i+segments], 1),
                                             np.stack([j, j+segments, i+segments], 1)]), color
    def disc(a, color):
        return a, np.stack([np.zeros(segments-2, int), i[1:-1], i[2:]], 1), color
    outer = ring(.081, .292)
    inner = ring(-.081, .292)
    hub = ring(.081, .172)
    return [strip(inner, outer, 'rubber'), strip(outer, hub, 'rubber'),
            disc(hub, 'rim'), disc(inner[::-1], 'rubber')]


def samara(parts, normals, lod):
    """Select the stock hatchback components without cutting any body apertures."""
    import meshoptimizer as opt
    groups = {}
    scale = np.array([.94, 1., .942])
    for i, m, xyz, faces in parts:
        spec = classify('2114', i, m)
        if not spec or i in (249, 252) or lod and i in (76, 77, 305, 306):
            continue
        name, color, ratio = spec
        x = (xyz + [0, 0, .0175]) * scale
        n = normals[i] / scale
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1.e-12)
        skin = name in ('paint', 'glass', 'brake') or i in (61, 64, 90, 94, 221, 224, 231, 258, 142, 143, 145, 146)
        if i == 251:
            # The original crown and reinforcement meet at a folded edge.
            # Keep the complete stamping at both playable distances.
            _, keep, ids = np.unique(np.round(x, 6), axis=0, return_index=True, return_inverse=True)
            entry = (x[keep], ids.ravel()[faces], color)
        elif skin:
            # Retain the source position/normal pairs. Only indices may change.
            source_x, source_n = x, n
            weld = lod or i in (61, 64, 90, 94, 221, 224, 231, 258)
            packed = x if weld else np.column_stack((x, n))
            _, keep, ids = np.unique(np.round(packed, 6), axis=0, return_index=True, return_inverse=True)
            x, n = x[keep], n[keep]
            idx = np.ascontiguousarray(ids.ravel()[faces].ravel(), dtype=np.uint32)
            if name != 'glass' and (lod or i not in (142, 143, 145, 146)):
                dst = np.empty_like(idx)
                length = opt.simplify(dst, idx, np.ascontiguousarray(x, dtype=np.float32),
                                      target_index_count=int(len(idx) * (.08 if lod else .24)),
                                      target_error=.009 if lod else .002, options=4)
                idx = dst[:length]
            keep, ids = np.unique(idx, return_inverse=True)
            if weld:
                # Select the authored normal at each surviving corner that faces the
                # new triangle. This preserves creases even when UV seams are welded.
                tri = idx.reshape(-1, 3)
                a, b, c = x[tri].transpose(1, 0, 2)
                fn = np.repeat(np.cross(b-a, c-a), 3, axis=0)
                remap = np.unique(np.round(source_x, 6), axis=0, return_inverse=True)[1].ravel()
                order = np.argsort(remap, kind='stable')
                counts = np.bincount(remap)
                first = (np.cumsum(counts) - counts)[idx]
                best = np.full(len(idx), -np.inf)
                selected = np.empty(len(idx), dtype=np.int32)
                for j in range(counts.max()):
                    mask = np.flatnonzero(counts[idx] > j)
                    candidate = order[first[mask] + j]
                    score = (source_n[candidate] * fn[mask]).sum(1)
                    take = score > best[mask]
                    selected[mask[take]] = candidate[take]
                    best[mask[take]] = score[take]
                keep, ids = np.unique(selected, return_inverse=True)
                x, n = source_x, source_n
            entry = (x[keep], ids.reshape(-1, 3), color, n[keep])
        else:
            pts, tris = reduce(x, faces, ratio * (.45 if lod else 1), .018 if lod else .009)
            if i in (259, 271, 294):
                pts[:, 1] = np.minimum(pts[:, 1], (.915 if i == 294 else 1.337) - .121 * pts[:, 0]**2)
            entry = (pts, tris, color)
        groups.setdefault(name, []).append(entry)
    groups['trim'].extend(radiator())
    return groups


def build(model, parts, lod, sedan=False):
    if lod == 2:
        return shell('21099' if sedan else model, distant_wheel(10))
    result = {}
    for i, m, xyz, faces in parts:
        spec = classify(model, i, m)
        if not spec: continue
        name, color, ratio = spec
        if lod > 0 and i in ({22, 24, 56, 62, 75, 76, 77, 102, 103} if model == '2101'
                              else {76, 77, 249, 252, 275, 305, 306}): continue
        if sedan and i in (138,139,140,308,309,310): continue
        if model == '2114' and i == 251: continue
        if name == 'wheel':
            # Take one outer +X wheel, with cap and stamped rim. Mirror by rotating its axle.
            centre = xyz[faces].mean(1)
            faces = faces[(centre[:, 0] > 0) & (centre[:, 2] > 0)]
            xyz = (xyz - [.708, .298, 1.162]) * [.98, .98, .98]
        elif model == '2101':
            xyz = (xyz + [0, 0, .0985]) * [.955, 1.03, .962]
        else:
            xyz = (xyz + [0, 0, .0175]) * [.94, 1.0, .942]
        if name == 'wheel' and lod > 0:
            result['wheel'] = distant_wheel(14)
            continue
        # Exterior seams and sheet returns are much thinner than their projected size.
        # Never cluster them using the screen-space budget intended for concealed trim.
        cell = 1.0
        if name == 'wheel': ratio = {91:.2, 96:.22, 97:1}[i]
        elif model == '2101' and (name in ('paint','glass') or i in (12,13,33,36)):
            ratio = 1
        elif model == '2114' and name == 'paint':
            cell = .002 if not lod else .005
            ratio = (.095 if not lod else .04) if i != 257 else (.16 if not lod else .075)
            if i == 241: ratio = .25 if not lod else .135
        elif name == 'glass': ratio = 1
        elif model == '2114' and i in (142,143,145,146,115,321):
            ratio, cell = (.34 if not lod else .17), .002
        elif model == '2114' and i in (259,264,265,294,271):
            ratio, cell = (.042 if not lod else .017), (.028 if not lod else .045)
        else: ratio *= 1 if not lod else .33
        if model == '2101' and i == 58:
            ratio, cell = (.50 if not lod else .19), .005
        if ratio == 1:
            x, t = xyz, faces.astype(np.int32)
        else:
            x, t = reduce(xyz, faces, ratio, cell)
        if model == '2101' and i in (12, 33, 36, 39):
            # The source's inner and outer stampings share a lip. Separate the liner
            # from the visible paint without moving the door or altering its perimeter.
            x = x.copy()
            x[:,0] *= .988
        if model == '2114' and i in (106,312):
            x = x.copy()
            x[:,0] *= .98
            x[:,2] += .019
        if model == '2114' and i in (115,321):
            x = x.copy()
            x[:,0] *= 1.008
            x[:,2] -= .004
        if model == '2101' and i in (12,13,58):
            x = x.copy()
            x[:,1] = np.minimum(x[:,1], 1.356 - .121*x[:,0]**2)
        if model == '2114' and i in (60,63,220,223):
            x,t = door_skin(x,t)
        if model == '2114' and i in (259,271,294):
            # Keep the headliner and dash on the cabin side of the glass.
            x = x.copy()
            x[:,1] = np.minimum(x[:,1], 1.337 - .116*x[:,0]**2)
            if i == 294:
                x[:,1] = np.minimum(x[:,1], .915 - .07*x[:,0]**2)
        if (model == '2101' and i in (12,13,39,58)) or (model == '2114' and i in
                (60,61,63,64,90,94,220,221,223,224,230,231,257,258,259,271)):
            t = clear_window_apertures(x,t,model == '2101')
        if not len(t): continue
        result.setdefault(name, []).append((x, t, color, i) if sedan else (x, t, color))
    if sedan:
        result.pop("wheel", None)
        result = saloon(result)
    if model == '2114':
        result['paint'].append(bonnet(sedan, lod))
        result['trim'].extend(door_handles())
        if not sedan: result['trim'].extend(radiator())
    return result


COLORS = dict(darksteel='494d51', white='ffffff', glass='7596a4', rubber='222327', steel='b4b9b7', rim='bcb9ae',
              black='262932', fabric='554e46', amber='f79d35', light='edefdc', red='b72420')


def write_glb(file, credits, levels):
    data = dict(asset=dict(version='2.0', generator='Siberian Kino / zhiguli', extras=credits),
                scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], buffers=[], bufferViews=[], accessors=[])
    blob = bytearray()
    def add(array, dtype, component, shape, normalized=False):
        blob.extend(bytes(-len(blob) % 4))
        raw = array.astype(dtype).tobytes()
        a = dict(bufferView=len(data['bufferViews']), componentType=component, count=len(array), type=shape)
        if normalized: a['normalized'] = True
        if component == 5126:
            a.update(min=array.astype(dtype).min(0).tolist(), max=array.astype(dtype).max(0).tolist())
        data['bufferViews'].append(dict(buffer=0, byteOffset=len(blob), byteLength=len(raw)))
        blob.extend(raw)
        data['accessors'].append(a)
        return len(data['accessors'])-1
    for lod, groups in enumerate(levels):
        for name, parts in groups.items():
            xyz, rgb, faces, normals, offset = [], [], [], [], 0
            for x, t, color, *authored in parts:
                if authored:
                    n = authored[0]
                else:
                    x, t, n = split_normals(x, t)
                    if name == 'paint' and lod < 2 and file.stem == 'vaz-21099':
                        soft_door_normals(x, n)
                xyz.append(x)
                normals.append(n)
                # glTF vertex colours are linear, in contrast to CSS paint values.
                linear = (np.array(list(bytes.fromhex(COLORS[color]))) / 255) ** 2.2
                rgb.append(np.tile(np.rint(linear * 255), (len(x), 1)))
                faces.append(t + offset)
                offset += len(x)
            assert offset < 65536
            attr = dict(POSITION=add(np.vstack(xyz), '<f4', 5126, 'VEC3'),
                        NORMAL=add(np.vstack(normals), '<f4', 5126, 'VEC3'),
                        COLOR_0=add(np.column_stack((np.vstack(rgb), np.full(offset, 255))), 'u1', 5121, 'VEC4', True))
            p = dict(attributes=attr, indices=add(np.vstack(faces).ravel(), '<u2', 5123, 'SCALAR'), material=len(data['materials']))
            mat = dict(name=name, doubleSided=True, pbrMetallicRoughness=dict(metallicFactor=.1, roughnessFactor=.56))
            if name == 'glass':
                mat.update(alphaMode='BLEND')
                mat['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, .36]
            data['materials'].append(mat)
            data['meshes'].append(dict(primitives=[p]))
            data['scenes'][0]['nodes'].append(len(data['nodes']))
            data['nodes'].append(dict(mesh=len(data['meshes'])-1, name=f'{name}{lod}'))
            print(file.stem, lod, name, len(np.vstack(faces)))
    blob.extend(bytes(-len(blob) % 4))
    data['buffers'].append(dict(byteLength=len(blob)))
    raw = json.dumps(data, separators=(',', ':')).encode()
    raw += b' ' * (-len(raw) % 4)
    file.write_bytes(struct.pack('<4sIII4s', b'glTF', 2, 28+len(raw)+len(blob), len(raw), b'JSON') +
                     raw + struct.pack('<I4s', len(blob), b'BIN\0') + blob)


if __name__ == '__main__':
    Path(sys.argv[2]).mkdir(parents=True, exist_ok=True)
    for model, (name, sha) in SOURCES.items():
        source = Path(sys.argv[1]) / name
        if hashlib.sha256(source.read_bytes()).hexdigest() != sha:
            raise ValueError(f'Unexpected source for {model}')
        normals = {} if model == '2114' else None
        credits, parts = read_glb(source, normals)
        credits['sourceSHA256'] = sha
        credits['modifications'] = ('Rescaled and simplified components, reconstructed crease normals, '
                                    'isolated glass and lamps, vertex colours and hand-profiled far shell')
        if model == '2114':
            credits['modifications'] += ', source door frames, mouldings, handles and complete bonnet; authored normals retained on exterior panels; added radiator strips'
        levels = [samara(parts, normals, lod) if normals is not None and lod < 2 else build(model, parts, lod) for lod in range(3)]
        if model == '2101':
            wheels = [level['wheel'] for level in levels]
            wheel_credit = credits.copy()
        else:
            for group, wheel in zip(levels, wheels): group['wheel'] = wheel
            credits['wheels'] = wheel_credit
        write_glb(Path(sys.argv[2]) / f'vaz-{model}.glb', credits, levels)
        if model == '2114':
            adjusted = [build(model, parts, lod, sedan=True) for lod in range(3)]
            for group, wheel in zip(adjusted, wheels): group['wheel'] = wheel
            credits['modifications'] = 'Rescaled and simplified components, reconstructed crease normals, isolated glass and lamps, vertex colours and hand-profiled far shell, reprofiled bonnet, doors, handles and grille, original saloon conversion inspired by the VAZ-21099, new boot, backlight, lamps and bumpers'
            write_glb(Path(sys.argv[2]) / 'vaz-21099.glb', credits, adjusted)
