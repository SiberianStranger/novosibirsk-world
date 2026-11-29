"""Package the game geometry and the surface-only road data needed at startup."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
from shutil import copyfile

from p2_cells import LAYERS, decode_pack


RUNTIME_ROADS = 'driving-surface.json'


def compact_pack(cells, source):
    features = {layer: [] for layer in LAYERS}
    indexes = {layer: {} for layer in LAYERS}
    packed_cells = {}
    for identifier, original in cells.items():
        cell = dict(original)
        for layer in LAYERS:
            numbers = []
            for feature in original[layer]:
                index = indexes[layer].get(feature['id'])
                if index is None:
                    index = len(features[layer])
                    indexes[layer][feature['id']] = index
                    features[layer].append(feature)
                elif features[layer][index] != feature:
                    raise ValueError(f'Conflicting {layer} feature {feature["id"]} within a package')
                numbers.append(index)
            cell[layer] = numbers
        packed_cells[identifier] = cell
    return {'schemaVersion': 2, 'sourceSha256': source, 'features': features, 'cells': packed_cells}


def surface_roads(driving, source):
    segments = set()
    for edge in driving['edges']:
        a,b = sorted(map(tuple, edge['points']))
        segments.add((*a,*b,edge['width']))
    return {'schemaVersion': 1, 'sourceSha256': source, 'segments': sorted(segments)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--world', type=Path, required=True, help='Directory with an earlier P2 manifest and files')
    parser.add_argument('--output', type=Path, required=True, help='Separate destination directory')
    args = parser.parse_args()
    source, output = args.world.resolve(), args.output.resolve()
    if source == output or output.is_relative_to(source):
        parser.error('Choose a separate output directory outside the source directory.')

    def within(directory, relative):
        result = (directory / relative).resolve()
        if not result.is_relative_to(directory):
            raise ValueError(f'Package path escapes its directory: {relative}')
        return result

    def read(path):
        return json.loads(within(source, path).read_bytes())

    def write(path, value):
        target = within(output, path)
        target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('w',encoding='utf-8',newline='\n') as stream:
            json.dump(value,stream,ensure_ascii=False,separators=(',',':'))
            stream.write('\n')

    manifest = read('manifest.json')
    epoch = manifest['source']['sha256']
    urls = sorted({cell['url'] for cell in manifest['cells']})
    if manifest['driving'] != 'driving.json' or any(not re.fullmatch(r'(?:cells/c-?\d+_-?\d+|packs/[a-z0-9-]+)\.json',url) for url in urls):
        raise ValueError('Unsupported P2 package path')
    for url in urls:
        if url.startswith('packs/'):
            write(url,compact_pack(decode_pack(read(url)),epoch))
        else:
            target = within(output,url)
            target.parent.mkdir(parents=True,exist_ok=True)
            copyfile(within(source,url),target)
    copyfile(within(source,manifest['driving']),within(output,manifest['driving']))
    if (source/'attribution.md').is_file():
        copyfile(within(source,'attribution.md'),within(output,'attribution.md'))
    write(RUNTIME_ROADS,surface_roads(read(manifest['driving']),epoch))
    manifest['runtimeRoads']=RUNTIME_ROADS
    write('manifest.json',manifest)
    print(f'Packaged {len(manifest["cells"])} cells in {output}')


if __name__ == '__main__':
    main()
