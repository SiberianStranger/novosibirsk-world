"""Publish disjoint East/West geometry with stitched Copernicus height grids in spatial byte-range packs."""
from __future__ import annotations

import argparse
from collections import defaultdict
from functools import lru_cache
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import struct
import time

import numpy as np
from shapely import line_merge
from shapely.geometry import MultiLineString

from regional_delivery import parts, set_deck


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(data):
    return (json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf8")


def read_checked(path, sha):
    data = path.read_bytes()
    if digest(data) != sha:
        raise ValueError(f"Invalid source SHA-256: {path}")
    return data


class Geometry:
    def __init__(self, roots):
        self.refs = defaultdict(list)
        self.catalogs = []
        self.line_keys = set()
        for root in roots:
            catalog = json.loads((root/"catalog.json").read_bytes())
            self.catalogs.append(catalog)
            for ref in catalog["pages"]:
                page = json.loads(read_checked(root/ref["url"],ref["sha256"]))
                for row in page["tiles"]:
                    key=row["ix"],row["iz"]
                    if row["url"] != f"tiles/r{key[0]}_{key[1]}.json":
                        raise ValueError("Unexpected sector tile reference")
                    self.refs[key].append((root,row["sha256"]))
                    if row["featureCounts"]["roads"] or row["featureCounts"]["paths"]:
                        self.line_keys.add(key)

    def tile(self,key):
        geometries = [json.loads(read_checked(root/f"tiles/r{key[0]}_{key[1]}.json",sha)) for root,sha in self.refs[key]]
        first = geometries[0]
        for other in geometries[1:]:
            first["coverage"].extend(other["coverage"])
            for layer in ("roads","paths","rail","surfaces","points","buildings"):
                ids = {row["id"]:row for row in first[layer]}
                for row in other[layer]:
                    previous = ids.get(row["id"])
                    if previous == row:
                        continue
                    if previous and layer == "buildings" and previous["rings"] == row["rings"]:
                        continue
                    if previous:
                        row["id"] += "~west"
                    first[layer].append(row)
        return first


class Terrain:
    def __init__(self, roots, metro):
        self.refs = {}
        for root in roots:
            catalog = json.loads((root/"manifest.json").read_bytes())
            if catalog.get("heightScaleM") != .01 or catalog.get("verticalCrs") != "EPSG:3855":
                raise ValueError("Unexpected source terrain")
            for ref in catalog["packs"]:
                path = root/ref["index"]
                page = json.loads(read_checked(path,ref["indexSha256"]))
                pack_path=path.parent/page["file"]
                for row in page["tiles"]:
                    key = row["ix"],row["iz"]
                    if key in self.refs:
                        raise ValueError(f"Overlapping sector elevation address {key}")
                    self.refs[key] = (pack_path,row["offset"],row["bytes"],row["sha256"])
        manifest = json.loads((metro/"manifest.json").read_bytes())
        self.metro = {(r["ix"],r["iz"]):r for r in manifest["tiles"]}
        for key,row in self.metro.items():
            self.refs[key] = metro/row["terrainUrl"],0,row["terrainBytes"],row["terrainSha256"]

    @lru_cache(maxsize=42)
    def raw(self, key):
        path,offset,size,sha = self.refs[key]
        with path.open("rb") as f:
            f.seek(offset)
            data = f.read(size)
        if digest(data) != sha:
            raise ValueError(f"Invalid terrain source {key}")
        h = np.frombuffer(gzip.decompress(data),dtype="<u2")
        n = math.isqrt(h.size)
        if n not in (17,33,65) or n*n != h.size or 65535 in h:
            raise ValueError(f"Invalid heightfield for {key}")
        return h.reshape(n,n)

    def sample(self,x,z):
        ix,iz = math.floor(x/2048),math.floor(z/2048)
        key=(ix,iz)
        if key not in self.refs:
            # A line can terminate exactly on the open maximum boundary of a partial tile.
            choices = [(a,b) for a in (ix,ix-1) for b in (iz,iz-1) if (a,b) in self.refs and
                       a*2048 <= x <= (a+1)*2048 and b*2048 <= z <= (b+1)*2048]
            if not choices:
                raise ValueError(f"Missing bridge height grid for {(x,z)}")
            ix,iz = choices[0]
        h = self.raw((ix,iz)).astype(float,copy=False)
        cells=h.shape[0]-1
        gx=(x-ix*2048)*cells/2048; gz=(z-iz*2048)*cells/2048
        a=min(cells-1,math.floor(gx)); b=min(cells-1,math.floor(gz)); u,v=gx-a,gz-b
        if u+v <= 1:
            return float(h[b,a]+u*(h[b,a+1]-h[b,a])+v*(h[b+1,a]-h[b,a]))*.01
        return float(h[b+1,a+1]+(1-u)*(h[b+1,a]-h[b+1,a+1])+(1-v)*(h[b,a+1]-h[b+1,a+1]))*.01

    def border_metro(self,key):
        x,z=key
        return any((x+dx,z+dz) in self.metro for dx,dz in ((0,-1),(1,0),(0,1),(-1,0)))

    @lru_cache(maxsize=32)
    def grid(self,key):
        h=self.raw(key)
        if key in self.metro or not self.border_metro(key) or h.shape[0]==65:
            return h
        # Resample to the same two DEM triangles used by collision and the scene.
        scale=(h.shape[0]-1)/64
        gz,gx = np.indices((65,65))*scale
        a=np.minimum(gx.astype(int),h.shape[0]-2); b=np.minimum(gz.astype(int),h.shape[0]-2)
        u=gx-a; v=gz-b; f=h.astype(float)
        return np.rint(np.where(u+v<=1, f[b,a]+u*(f[b,a+1]-f[b,a])+v*(f[b+1,a]-f[b,a]),
                 f[b+1,a+1]+(1-u)*(f[b+1,a]-f[b+1,a+1])+(1-v)*(f[b,a+1]-f[b+1,a+1]))).astype("<u2")

    def corner(self,x,z):
        keys=[(x+dx,z+dz) for dx in (-1,0) for dz in (-1,0) if (x+dx,z+dz) in self.refs]
        a,b=min(keys,key=lambda k:(k not in self.metro,k))
        return self.raw((a,b))[0 if b==z else -1,0 if a==x else -1]

    def delivery(self,key):
        if key in self.metro:
            return b""
        x,z=key
        h=self.grid(key).copy()
        edges=[(x,z-1),(x+1,z),(x,z+1),(x-1,z)]
        # Both neighbors select the same edge owner. Metro boundary samples have priority.
        def edge(grid, n): return (grid[0,:],grid[:,-1],grid[-1,:],grid[:,0])[n]
        corners=[(x,z),(x+1,z),(x+1,z+1),(x,z+1)]
        for side,peer in enumerate(edges):
            donor=key if peer not in self.refs else min([key,peer],key=lambda k:(k not in self.metro,self.grid(k).shape[0],k))
            profile=edge(self.grid(donor),side if donor==key else (side+2)%4).copy()
            start,end=[(0,1),(1,2),(3,2),(0,3)][side]
            profile[0]=self.corner(*corners[start]); profile[-1]=self.corner(*corners[end])
            dest=edge(h,side)
            dest[:] = np.rint(np.interp(np.linspace(0,1,len(dest)),np.linspace(0,1,len(profile)),profile))
        return h.astype("<u2",copy=False).tobytes()


def save_atomically(path,data):
    temporary=path.with_suffix(path.suffix+".tmp")
    temporary.write_bytes(data)
    os.replace(temporary,path)


def bridge_profiles(geometry,terrain,groups,checkpoint):
    collected=defaultdict(list)
    for (px,pz),keys in sorted(groups.items()):
        path=checkpoint/f"bridges_{px}_{pz}.json"
        if path.exists():
            selected=json.loads(path.read_bytes())
        else:
            selected=[]
            for key in keys:
                if key not in geometry.line_keys:
                    continue
                tile=geometry.tile(key)
                selected.extend((way["osmId"],way["points"]) for way in tile["roads"]+tile["paths"] if way.get("bridge"))
            save_atomically(path,encode(selected))
        for id_,points in selected:
            collected[id_].append(points)
    profiles={}
    for id_,segments in collected.items():
        profiles[id_]=[(line,terrain.sample(*line.coords[0]),terrain.sample(*line.coords[-1]))
                        for line in parts(line_merge(MultiLineString(segments)))]
    return profiles


def main(geometry_roots,height_roots,metro,output,checkpoint_root):
    geometry=Geometry(geometry_roots)
    terrain=Terrain(height_roots,metro)
    if set(geometry.refs) - terrain.refs.keys():
        raise ValueError("Geometry without terrain")
    dir_=output/"pages";dir_.mkdir(parents=True,exist_ok=True)
    groups=defaultdict(list)
    for key in geometry.refs:
        groups[key[0]//8,key[1]//8].append(key)
    print(f"{len(geometry.refs)} extension addresses, {len(groups)} spatial packs; joining bridges",flush=True)
    inputs=[Path(__file__),metro/"manifest.json",*(r/"catalog.json" for r in geometry_roots),*(r/"manifest.json" for r in height_roots)]
    identity=digest(b"".join(bytes.fromhex(digest(p.read_bytes())) for p in inputs))
    checkpoint=checkpoint_root/identity
    checkpoint.mkdir(exist_ok=True,parents=True)
    profiles=bridge_profiles(geometry,terrain,groups,checkpoint)
    print(f"Prepared {len(profiles)} bridge profiles",flush=True)
    catalog={"schemaVersion":1,"tileSize":2048,"pageSpan":8,"crs":"EPSG:32644","origin":[622720,6099712],
             "sourceCatalogs":[digest((r/"catalog.json").read_bytes()) for r in geometry_roots],
             "terrainManifests":[digest((r/"manifest.json").read_bytes()) for r in height_roots],
             "source":geometry.catalogs[0]["source"],"bounds":geometry.catalogs[-1]["bounds"],
             "anchors":[a for c in geometry.catalogs for a in c["anchors"]],"pages":[]}
    sums=[0,0]; start=time.monotonic()
    for (px,pz),keys in sorted(groups.items()):
        base=f"p{px}_{pz}"
        finished=checkpoint/(base+".ready")
        if finished.exists():
            saved=json.loads(finished.read_bytes())
            if (dir_/saved["index"]).is_file() and (dir_/saved["pack"]).is_file():
                catalog["pages"].append(saved["row"])
                sums[0]+=saved["sizes"][0]; sums[1]+=saved["sizes"][1]
                continue
        page={"tiles":[]}; buffer=bytearray();mask=0
        for key in sorted(keys):
            tile=geometry.tile(key)
            for way in tile["roads"]+tile["paths"]:
                if way.get("bridge"):set_deck(way,profiles)
            height=terrain.delivery(key)
            packed=gzip.compress(struct.pack("<H",len(height))+height+encode(tile),compresslevel=5,mtime=0)
            slot=(key[1]%8)*8+key[0]%8
            page["tiles"].append([slot,len(buffer),len(packed),digest(packed)])
            mask|=1<<slot; buffer.extend(packed)
        pack_sha=digest(buffer)
        pack_name=f"{base}.{pack_sha[:16]}.bin"
        save_atomically(dir_/pack_name,buffer)
        page.update(packSha256=pack_sha,bytes=len(buffer))
        data=encode(page); sha=digest(data)
        index_name=f"{base}.{sha[:16]}.json"
        save_atomically(dir_/index_name,data)
        catalog["pages"].append([px,pz,f"{mask:016x}",sha])
        sums[0]+=len(buffer);sums[1]+=len(data)
        save_atomically(finished,encode({"row":catalog["pages"][-1],"index":index_name,"pack":pack_name,"sizes":[len(buffer),len(data)]}))
        if len(catalog["pages"])%100==0:
            print(f"{len(catalog['pages'])}/{len(groups)} pages in {time.monotonic()-start:.1f}s",flush=True)
    catalog["tileCount"]=len(geometry.refs);catalog["sharedMetro"]=len(geometry.refs.keys() & terrain.metro.keys())
    catalog["geometryAndTerrainBytes"]=sums[0];catalog["indexBytes"]=sums[1]
    (output/"catalog.next.json").write_bytes(encode(catalog));(output/"catalog.next.json").replace(output/"catalog.json")
    print(json.dumps({k:v for k,v in catalog.items() if k in ("tileCount","sharedMetro","geometryAndTerrainBytes","indexBytes")}),flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--geometry",type=Path,nargs=2,required=True);p.add_argument("--terrain",type=Path,nargs=2,required=True)
    p.add_argument("--metro",type=Path,default=Path("apps/web/public/world/region"))
    p.add_argument("--output",type=Path,default=Path("apps/web/public/world/oblast"))
    p.add_argument("--checkpoint",type=Path,default=Path("local/qa/oblast-package-checkpoint"))
    a=p.parse_args();main(a.geometry,a.terrain,a.metro,a.output,a.checkpoint)
