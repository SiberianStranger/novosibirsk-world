"""Create a reference-complete spatial OSM window in bounded, restartable passes."""
from array import array
import argparse
import hashlib
import json
from pathlib import Path

import osmium


def read_ids(path):
    data=array("q");data.frombytes(path.read_bytes()); return set(data)


def write_ids(path,ids):
    tmp=path.with_suffix(".tmp")
    tmp.write_bytes(array("q",sorted(ids)).tobytes());tmp.replace(path)


def bounded_id_groups(ids):
    # libosmium IdSetDense<T,22> allocates chunks of 2^22 bits. A global ID
    # span can be enormous even for a rural crop. Each filter gets at most 32 chunks.
    group=[];previous=None;chunks=0
    for id_ in sorted(ids):
        key=id_>>22
        if key!=previous:
            if chunks==32:
                yield group
                group=[];chunks=0
            previous=key;chunks+=1
        group.append(id_)
    if group:yield group


def subset(src,target,bounds,ways_to_keep):
    work=target.parent/(target.stem+".ids");work.mkdir(exist_ok=True,parents=True)
    fingerprint=hashlib.sha256(json.dumps([list(bounds),ways_to_keep,src.stat().st_size]).encode()).hexdigest()
    prefix=work/fingerprint[:16]
    def saved(name):return prefix.with_name(prefix.name+"-"+name)
    pool=osmium.io.ThreadPool(1)
    def items(kind):return osmium.FileProcessor(src,entities=kind,thread_pool=pool)
    nodes_path,ways_path=saved("nodes"),saved("ways")
    if not nodes_path.exists():
        ids=set()
        for node in items(osmium.osm.NODE):
            p=node.location
            if p.valid() and bounds[0]<=p.lon<=bounds[2] and bounds[1]<=p.lat<=bounds[3]:ids.add(node.id)
        write_ids(nodes_path,ids);del ids
    inside=read_ids(nodes_path)
    print("ROI nodes",len(inside),flush=True)
    if not ways_path.exists():
        ways=set(ways_to_keep)
        for i,group in enumerate(bounded_id_groups(inside)):
            chunk=saved(f"ways-part-{i}")
            if chunk.is_file():
                ways.update(read_ids(chunk));continue
            tracker=osmium.IdTracker()
            for id_ in group:tracker.add_node(id_)
            found={way.id for way in items(osmium.osm.WAY).with_filter(tracker.contains_filter())}
            write_ids(chunk,found)
            ways.update(found)
            del tracker
        write_ids(ways_path,ways)
    ways=read_ids(ways_path)
    print("ROI ways",len(ways),flush=True)
    relations_path,needed_ways=saved("relations"),saved("allways")
    if not relations_path.exists() or not needed_ways.exists():
        rels={}
        for relation in items(osmium.osm.RELATION):
            if relation.tags.get("type") in ("multipolygon","boundary"):
                rels[relation.id]=[(m.type,m.ref) for m in relation.members]
        selected={rid for rid,members in rels.items() if any(kind=="w" and ref in ways for kind,ref in members)}
        frontier=list(selected)
        while frontier:
            for kind,ref in rels.get(frontier.pop(),()):
                if kind=="w":ways.add(ref)
                if kind=="r" and ref not in selected:selected.add(ref);frontier.append(ref)
        write_ids(needed_ways,ways);write_ids(relations_path,selected)
    ways=read_ids(needed_ways);rels=read_ids(relations_path)
    needed_nodes=saved("allnodes")
    if not needed_nodes.exists():
        nodes=set(inside)
        for group in bounded_id_groups(ways):
            for way in items(osmium.osm.WAY).with_filter(osmium.filter.IdFilter(group)):
                nodes.update(n.ref for n in way.nodes)
        for group in bounded_id_groups(rels):
            for relation in items(osmium.osm.RELATION).with_filter(osmium.filter.IdFilter(group)):
                nodes.update(m.ref for m in relation.members if m.type=="n")
        write_ids(needed_nodes,nodes)
    nodes=read_ids(needed_nodes)
    print("Complete selection",len(nodes),len(ways),len(rels),flush=True)
    # Native Reader/Writer use a single small thread pool. Python-set admission avoids
    # allocating a native ID tracker over the much larger global OSM identifier space.
    temp=target.with_name("writing-"+target.name)
    if temp.exists():temp.unlink()
    with osmium.SimpleWriter(temp,bufsz=1024*1024,thread_pool=pool) as writer:
        for kind,ids in ((osmium.osm.NODE,nodes),(osmium.osm.WAY,ways),(osmium.osm.RELATION,rels)):
            for group in bounded_id_groups(ids):
                for obj in items(kind).with_filter(osmium.filter.IdFilter(group)):writer.add(obj)
    temp.replace(target)
    print("Wrote",target,target.stat().st_size,flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("pbf",type=Path);p.add_argument("output",type=Path);p.add_argument("--bounds",nargs=4,type=float,required=True)
    p.add_argument("--ways",nargs="+",type=int,required=True)
    a=p.parse_args();subset(a.pbf,a.output,a.bounds,a.ways)
