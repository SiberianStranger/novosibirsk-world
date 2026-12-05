"""Assemble the game components into standalone one-level GLBs for the local model library."""
import hashlib
import json
from pathlib import Path
import struct
import sys


def assemble(source, out):
    raw = source.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    data = json.loads(raw[20:20+size])
    binary = raw[28+size:]
    hatch = source.stem in {'vaz-2114', 'vaz-21099'}
    front, rear, axle = (.7, .685, 1.230) if hatch else (.6745, .6525, 1.212)
    result = []
    for lod in range(4 if source.stem == 'vaz-21099' else 3):
        scene = {'nodes': [], 'name': f'LOD{lod}'}
        doc = dict(asset=data['asset'], scenes=[scene], scene=0, nodes=[], meshes=[], materials=[],
                   accessors=[], bufferViews=[], buffers=[])
        blob = bytearray()
        vertices = triangles = 0
        low, high = [0., 0., 0.], [0., 0., 0.]
        def copy(index):
            accessor = data['accessors'][index].copy()
            view = data['bufferViews'][accessor['bufferView']].copy()
            start = view['byteOffset']
            blob.extend(bytes(-len(blob) % 4))
            view['byteOffset'] = len(blob)
            blob.extend(binary[start:start+view['byteLength']])
            accessor['bufferView'] = len(doc['bufferViews'])
            doc['bufferViews'].append(view)
            doc['accessors'].append(accessor)
            return len(doc['accessors'])-1
        for node in data['nodes']:
            if not node['name'].endswith(str(lod)): continue
            primitive = data['meshes'][node['mesh']]['primitives'][0]
            indices = copy(primitive['indices'])
            attrs = {key: copy(i) for key, i in primitive['attributes'].items()}
            mat = data['materials'][primitive['material']]
            if mat['name'] == 'paint':
                mat['pbrMetallicRoughness']['baseColorFactor'] = ([.18, .29, .38, 1] if hatch else [.78, .46, .075, 1])
            mesh = len(doc['meshes'])
            doc['materials'].append(mat)
            doc['meshes'].append({'primitives':[dict(indices=indices, attributes=attrs, material=mesh)]})
            points = doc['accessors'][attrs['POSITION']]
            wheel = mat['name'] == 'wheel'
            vertices += points['count'] * (4 if wheel else 1)
            triangles += doc['accessors'][indices]['count'] // 3 * (4 if wheel else 1)
            for side, end in ([(1, 1), (-1, 1), (1, -1), (-1, -1)] if wheel else [(0, 0)]):
                position = [side*(front if end > 0 else rear), .292 if wheel else 0, end*axle]
                scene['nodes'].append(len(doc['nodes']))
                name = node['name'] if not wheel else ('front' if end > 0 else 'rear') + ('Left' if side > 0 else 'Right')
                doc['nodes'].append(dict(name=name, mesh=mesh, translation=position,
                                         rotation=[0, 1, 0, 0] if side < 0 else [0, 0, 0, 1]))
                for j in range(3):
                    low[j] = min(low[j], position[j] + points['min'][j])
                    high[j] = max(high[j], position[j] + points['max'][j])
        blob.extend(bytes(-len(blob) % 4))
        doc['buffers'].append(dict(byteLength=len(blob)))
        raw = json.dumps(doc, separators=(',', ':')).encode()
        raw += b' ' * (-len(raw) % 4)
        file = out / f'{source.stem}-lod{lod}.glb'
        file.write_bytes(struct.pack('<4sIII4s', b'glTF', 2, 28+len(raw)+len(blob), len(raw), b'JSON') +
                         raw + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
        result.append(dict(id=f'game-lod{lod}', label=f'Siberian Kino LOD {lod}', format='glb',
                           path=file.as_posix(), bytes=file.stat().st_size, sha256=hashlib.sha256(file.read_bytes()).hexdigest(),
                           triangles=triangles, vertices=vertices, materials=len(doc['materials']), textures=0,
                           bounds=dict(min=low, max=high)))
    return dict(source=data['asset']['extras'], variants=result)


if __name__ == '__main__':
    target = Path(sys.argv[1])
    target.mkdir(parents=True, exist_ok=True)
    library = [assemble(path, target) for path in sorted(Path('apps/web/public/scenery/cars').glob('vaz-*.glb'))
               if path.stem in {'vaz-2101', 'vaz-2114', 'vaz-21099'}]
    (target / 'manifest.json').write_text(json.dumps(library, indent=2), encoding='utf8')
