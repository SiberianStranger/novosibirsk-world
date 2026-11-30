"""Add the measured 300 m-wide Altai road 01К-02 access to Kamen to an existing oblast publication."""
import argparse
from collections import defaultdict
import gzip
import heapq
import json
import math
from pathlib import Path
import sqlite3
import struct
import tempfile

import osmium
from pyproj import Transformer
from shapely import intersection, union_all
from shapely.geometry import LineString, Polygon, box

import regional_import as importer
from oblast_delivery import digest, encode, read_checked, save_atomically
from regional_delivery import height_sampler, set_deck
from regional_mask import tile_coverage


ROAD = "01К-02"
# Endpoints independently located by the directed road graph of the original publication.
ENDS = [(25799673, (-109208.8,115553.3)), (370298880, (-107166.2,134822.4))]
PBF_SHA = "373dbb2ace5f55d9acb26add589c2db1dfcd14165f09f6a1f50621223d25bb27"
SPAN = 2048


def highway(src, pool):
    ways = {}
    wanted = set()
    matches = osmium.filter.TagFilter(("ref",ROAD),("ref","01K-02"))
    for way in osmium.FileProcessor(src,entities=osmium.osm.WAY,thread_pool=pool).with_filter(matches):
        nodes=[n.ref for n in way.nodes]
        ways[way.id]=(nodes,way.tags.get("oneway","no"))
        wanted.update(nodes)
    coords={}
    for n in osmium.FileProcessor(src,entities=osmium.osm.NODE,thread_pool=pool).with_filter(osmium.filter.IdFilter(wanted)):
        x,z=importer.xy(n.location.lon,n.location.lat)
        coords[n.id]=(float(x),float(z))
    for k,(id_,end) in enumerate(ENDS):
        nodes,_=ways[id_]
        choices=[]
        for i,(a,b) in enumerate(zip(nodes,nodes[1:])):
            p,q=coords[a],coords[b];dx,dz=q[0]-p[0],q[1]-p[1]
            t=max(0,min(1,((end[0]-p[0])*dx+(end[1]-p[1])*dz)/(dx*dx+dz*dz or 1)))
            position=(p[0]+t*dx,p[1]+t*dz)
            choices.append((math.dist(position,end),i,position))
        gap,i,position=min(choices)
        if gap>.2:raise ValueError("Pinned road no longer matches published endpoint")
        nodes.insert(i+1,-1-k);coords[-1-k]=position
    graph=defaultdict(list)
    for id_,(nodes,direction) in ways.items():
        for a,b in zip(nodes,nodes[1:]):
            if a not in coords or b not in coords:continue
            length=math.dist(coords[a],coords[b])
            if direction!="-1":graph[a].append((b,length,id_))
            if direction not in ("yes","true","1"):graph[b].append((a,length,id_))
    dist={-1:0.};prev={};queue=[(0.,-1)]
    while queue:
        d,node=heapq.heappop(queue)
        if d!=dist[node]:continue
        if node==-2:break
        for peer,length,id_ in graph[node]:
            alt=d+length
            if alt<dist.get(peer,math.inf):
                dist[peer]=alt;prev[peer]=(node,id_);heapq.heappush(queue,(alt,peer))
    if -2 not in dist:raise ValueError("Source highway disconnected")
    points=[];ids=[];node=-2
    while node!=-1:
        points.append(coords[node]);node,id_=prev[node];ids.append(id_)
    points.append(coords[-1])
    return LineString(points[::-1]),list(dict.fromkeys(reversed(ids)))


def page_values(root,px,pz,sha):
    base=f"p{px}_{pz}."
    name=base+sha[:16]+".json"
    index=json.loads(read_checked(root/"pages"/name,sha))
    pack_name=base+index["packSha256"][:16]+".bin"
    blob=read_checked(root/"pages"/pack_name,index["packSha256"])
    members={}
    for slot,offset,n,member_sha in index["tiles"]:
        data=blob[offset:offset+n]
        if digest(data)!=member_sha:raise ValueError("Invalid existing member")
        members[slot]=data
    return members,(name,pack_name)


def spatial_source(src,bounds,work,way_ids):
    """Keep complete ways and multipolygon references around the measured road and its surroundings."""
    rect=(bounds[0]-.035,bounds[1]-.035,bounds[2]+.035,bounds[3]+.035)
    identity=digest(encode([PBF_SHA,rect,way_ids]))
    result=work/("source-window-"+identity[:16]+".osm.pbf")
    record=result.with_suffix(".sha256")
    if result.is_file() and record.is_file() and importer.file_digest(result)==record.read_text().strip():
        return result
    from oblast_osm_window import subset
    subset(src,result,rect,way_ids)
    save_atomically(record,importer.file_digest(result).encode())
    return result


def publish(src,world,dem,work):
    output=world/"oblast"; catalog_path=output/"catalog.json"
    original=catalog_path.read_bytes();catalog=json.loads(original)
    if "kamenApproach" in catalog:
        roots={(px,pz):sha for px,pz,_,sha in catalog["pages"]}
        for id_ in catalog["kamenApproach"]["addresses"]:
            ix,iz=map(int,id_[1:].split("_"));group=ix//8,iz//8
            decoded,_=page_values(output,*group,roots[group])
            if (iz%8)*8+ix%8 not in decoded:raise ValueError("Missing corridor member "+id_)
        print(json.dumps(catalog["kamenApproach"],ensure_ascii=False));return
    if importer.file_digest(src)!=PBF_SHA:raise ValueError("Unexpected Altai source PBF")
    line,way_ids=highway(src,osmium.io.ThreadPool(1))
    candidate=line.buffer(150)
    mx,mz,ex,ez=candidate.bounds
    metro=world/"region"; mr={(r["ix"],r["iz"]):r for r in json.loads((metro/"manifest.json").read_bytes())["tiles"]}
    pg={(x,z):row for row in catalog['pages'] for x,z in [row[:2]]}
    pages={};polys=[];keys=[]
    for x in range(math.floor(mx/SPAN),math.floor(ex/SPAN)+1):
        for z in range(math.floor(mz/SPAN),math.floor(ez/SPAN)+1):
            key=x,z
            if not candidate.intersects(box(x*SPAN,z*SPAN,(x+1)*SPAN,(z+1)*SPAN)):continue
            keys.append(key)
            if key in mr:
                r=mr[key];tile=json.loads(gzip.decompress(read_checked(metro/r["url"],r["sha256"])))
                polys.extend(Polygon(p[0],p[1:]) for p in tile["coverage"])
            group=x//8,z//8
            if group not in pages:
                pages[group]=page_values(output,*group,pg[group][3]) if group in pg else ({},())
            member=pages[group][0].get((z%8)*8+x%8)
            if member:
                raw=gzip.decompress(member);height_bytes=struct.unpack_from("<H",raw)[0]
                tile=json.loads(raw[2+height_bytes:])
                polys.extend(Polygon(p[0],p[1:]) for p in tile["coverage"])
    previous_mask=union_all(polys)
    extra=candidate.difference(previous_mask)
    tiles={}
    for x,z in keys:
        coverage=intersection(extra,box(x*SPAN,z*SPAN,(x+1)*SPAN,(z+1)*SPAN),grid_size=.01)
        if coverage.area>.01:tiles[x,z]=(coverage,[])
    allowed={(-55,59),(-55,60),(-55,61),(-55,62),(-54,56),(-54,57),(-54,62),(-54,63),
             (-54,64),(-54,65),(-53,64),(-53,65)}
    if not tiles or not tiles.keys()<=allowed or not 0<extra.area/1e6<=3.303:
        raise ValueError(f"Unexpected scope, line={line.length}, area={extra.area/1e6}, coverage={[ (k,round(v[0].area,2)) for k,v in tiles.items() ]}")
    terrain=json.loads((dem/"manifest.json").read_bytes())
    patches={(r["ix"],r["iz"]):r for r in terrain["patches"]}
    before=digest(original)
    work.mkdir(parents=True,exist_ok=True)
    tempfile.tempdir=str(work.resolve())
    with tempfile.TemporaryDirectory(dir=work,prefix="kamen-") as temp:
        tmp=Path(temp)
        with sqlite3.connect(tmp/"geometry.sqlite") as store:
            region=importer.RegionalTiles(store,tiles,extra,SPAN)
            lonlat=Transformer.from_crs("EPSG:32644","EPSG:4326",always_xy=True)
            bounds=lonlat.transform_bounds(mx+622720,6099712-ez,ex+622720,6099712-mz,densify_pts=21)
            importer.GEOGRAPHIC_FILTER=(bounds[0]-.001,bounds[1]-.001,bounds[2]+.001,bounds[3]+.001)
            selection=spatial_source(src,bounds,work,way_ids)
            importer.ingest(selection,None,region,-1,location_index="flex_mem")
            data={}
            for (x,z),(coverage,_) in tiles.items():
                tile={"schemaVersion":1,"id":f"r{x}_{z}","bounds":{"minX":x*SPAN,"minZ":z*SPAN,"maxX":(x+1)*SPAN,"maxZ":(z+1)*SPAN},
                      "coverage":tile_coverage(coverage),**{layer:[] for layer in importer.LAYERS}}
                for layer,raw in store.execute("SELECT layer,payload FROM features WHERE ix=? AND iz=? ORDER BY layer,id",(x,z)):
                    record=json.loads(raw)
                    if layer!="buildings":record["id"] += "~kamen"
                    tile[layer].append(record)
                data[x,z]=tile
        # Close the SQLite handle before Windows removes the local staging directory.
        store.close()
        sample=height_sampler(dem,patches)
        bridges=defaultdict(list)
        for tile in data.values():
            for way in tile["roads"]+tile["paths"]:
                if way.get("bridge"):bridges[way["osmId"]].append(way["points"])
        from shapely import line_merge
        from shapely.geometry import MultiLineString
        from regional_delivery import parts
        profiles={osm:[(track,sample(*track.coords[0]),sample(*track.coords[-1])) for track in parts(line_merge(MultiLineString(lines)))]
                  for osm,lines in bridges.items()}
        added=shared=0
        for (x,z),tile in data.items():
            for way in tile["roads"]+tile["paths"]:
                if way.get("bridge"):set_deck(way,profiles)
            members,_=pages[x//8,z//8];slot=(z%8)*8+x%8
            if slot in members:raise ValueError("Expected virgin exterior geometry for Kamen access")
            if (x,z) in mr:
                height=b"";shared+=1
            else:
                patch=patches[x,z]
                height=gzip.decompress(read_checked(dem/patch["file"],patch["sha256"]))
                if len(height)!=8450:raise ValueError("Expected full source 32 m grid")
            members[slot]=gzip.compress(struct.pack("<H",len(height))+height+encode(tile),compresslevel=5,mtime=0);added+=1
        obsolete=[];produced=[]
        for group in sorted({(x//8,z//8) for x,z in data}):
            px,pz=group;members,old_names=pages[group]
            pack=bytearray(); entries=[];mask=0
            for slot,member in sorted(members.items()):
                entries.append([slot,len(pack),len(member),digest(member)])
                mask|=1<<slot;pack.extend(member)
            base=f"p{px}_{pz}.";pack_hash=digest(pack)
            index=encode({"tiles":entries,"packSha256":pack_hash,"bytes":len(pack)})
            sha=digest(index);new_names=base+sha[:16]+".json",base+pack_hash[:16]+".bin"
            for name,raw in zip(new_names,[index,pack]):
                (tmp/name).write_bytes(raw);produced.append(name)
            obsolete.extend(n for n in old_names if n not in new_names)
            if old_names:
                catalog["indexBytes"]-=(output/"pages"/old_names[0]).stat().st_size
                catalog["geometryAndTerrainBytes"]-=(output/"pages"/old_names[1]).stat().st_size
            catalog["indexBytes"]+=len(index);catalog["geometryAndTerrainBytes"]+=len(pack)
            pg[group]=[px,pz,f"{mask:016x}",sha]
        catalog.update(pages=[pg[k] for k in sorted(pg)],tileCount=catalog["tileCount"]+added,sharedMetro=catalog["sharedMetro"]+shared)
        catalog["kamenApproach"]={"road":ROAD,"widthM":300,"inputFile":src.name,"sourceSha256":PBF_SHA,
            "priorCatalogSha256":before,"sourceWays":way_ids,"alignmentM":round(line.length,3),
            "priorUncoveredRoadM":round(line.difference(previous_mask).length,3),"additionalAreaKm2":round(extra.area/1e6,6),
            "addresses":sorted(tile["id"] for tile in data.values()),"newAddresses":added-shared,
            "featureReferences":dict(region.summary),"elevationSourceSha256":digest((dem/"manifest.json").read_bytes())}
        backup=work/("superseded-"+before[:16]);backup.mkdir(exist_ok=True)
        save_atomically(backup/"catalog.json",original)
        for name in produced:(tmp/name).replace(output/"pages"/name)
        save_atomically(catalog_path,encode(catalog))
        for name in obsolete:(output/"pages"/name).replace(backup/name)
    print(json.dumps(catalog["kamenApproach"],ensure_ascii=False),flush=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--altai",required=True,type=Path)
    cli.add_argument("--world",default=Path("apps/web/public/world"),type=Path)
    cli.add_argument("--terrain",default=Path("local/terrain/glo30-utm32"),type=Path)
    cli.add_argument("--work",default=Path("local/qa/kamen-publication"),type=Path)
    args=cli.parse_args();publish(args.altai,args.world,args.terrain,args.work)
