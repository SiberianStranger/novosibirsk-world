"""Check the delivered province, shared terrain profiles, and connected mapped roads between named controls."""
import argparse
from array import array
from collections import defaultdict
import gzip
import hashlib
import heapq
import json
import math
from pathlib import Path
import struct

NAMES = ["kargat","chulym","toguchin","bolotnoye","kamen-na-obi","barabinsk","tatarsk"]
MAJOR = {"motorway","trunk","primary","secondary","tertiary"}
DRIVEABLE = MAJOR | {"unclassified","residential","living_street","road"}


def checked(data, sha):
    if hashlib.sha256(data).hexdigest()!=sha:
        raise ValueError("Invalid publication digest "+sha)
    return data


def key_for(p):
    # Decimetre join tolerance across source cut coordinates rounded to centimetres.
    return (round(p[0]*10)+6000000)<<23 | (round(p[1]*10)+3000000)


def unpack_xy(key):
    return ((key>>23)-6000000)*.1, ((key & ((1<<23)-1))-3000000)*.1


class RoadGraph:
    def __init__(self,anchors):
        self.nodes={}
        self.coords=array("q")
        self.head=array("i");self.next=array("i");self.to=array("i");self.cost=array("f");self.extra=array("B")
        self.anchors={}
        for anchor in anchors:
            if anchor["id"] in NAMES:self.anchors.setdefault(anchor["id"],anchor)
        self.controls={}

    def node(self,p):
        key=key_for(p); i=self.nodes.get(key)
        if i is None:
            i=len(self.head);self.head.append(-1);self.nodes[key]=i;self.coords.append(key)
        return i

    def link(self,a,b,length,extra):
        self.next.append(self.head[a]); self.to.append(b); self.cost.append(length); self.extra.append(extra); self.head[a]=len(self.to)-1

    def roads(self,tile):
        for way in tile["roads"]:
            kind=way["kind"].removesuffix("_link");extra=int(kind in ("track","service"))
            if kind not in DRIVEABLE and not extra or way.get("tunnel"):
                continue
            direction=way.get("oneway","yes" if way["kind"]=="motorway" else "no")
            a=way["points"][0]; i=self.node(a)
            for b in way["points"][1:]:
                j=self.node(b)
                if i!=j:
                    length=math.dist(a,b)
                    if direction!="-1":self.link(i,j,length,extra)
                    if direction not in ("yes","true","1"):self.link(j,i,length,extra)
                    if length>=12 and way["width"]>=5 and way["kind"].removesuffix("_link") in MAJOR:
                        self.consider_control(tile,way,a,b,length)
                i,a=j,b

    def consider_control(self,tile,way,a,b,length):
        for id_,anchor in self.anchors.items():
            if tile["id"]!=anchor["tileId"]:continue
            x,z=anchor["position"]
            u=max(4/length,min(1-4/length,((x-a[0])*(b[0]-a[0])+(z-a[1])*(b[1]-a[1]))/(length**2)))
            px=a[0]+(b[0]-a[0])*u; pz=a[1]+(b[1]-a[1])*u
            d=math.hypot(px-x,pz-z)
            if d>=self.controls.get(id_,{}).get("distanceToAnchorM",math.inf):continue
            def inside(ring):
                result=False
                for v,w in zip(ring,ring[1:]):
                    if (v[1]>pz)!=(w[1]>pz) and px<(w[0]-v[0])*(pz-v[1])/(w[1]-v[1])+v[0]:
                        result=not result
                return result
            def blocked(s):
                return inside(s["rings"][0]) and not any(inside(r) for r in s["rings"][1:])
            if any(blocked(s) for s in tile["buildings"] if s["baseHeight"]<1.7):continue
            if not way.get("bridge") and any(blocked(s) for s in tile["surfaces"] if s["kind"]=="water"):continue
            self.controls[id_]={"tileId":tile["id"],"position":[round(px,3),round(pz,3)],"yaw":math.atan2(b[0]-a[0],b[1]-a[1]),
                "way":way.get("osmId",way["id"]),"distanceToAnchorM":round(d,2),"node":self.node(a)}

    def distances(self,start,allow_extra=False):
        dist=array("d",[math.inf])*len(self.head);dist[start]=0.
        prev=array("i",[-1])*len(self.head);queue=[(0.,start)]
        while queue:
            d,node=heapq.heappop(queue)
            if d!=dist[node]:continue
            edge=self.head[node]
            while edge!=-1:
                if self.extra[edge] and not allow_extra:
                    edge=self.next[edge];continue
                peer=self.to[edge];alt=d+self.cost[edge]
                if alt<dist[peer]:
                    dist[peer]=alt;prev[peer]=node;heapq.heappush(queue,(alt,peer))
                edge=self.next[edge]
        return dist,prev

    def component_gap(self,global_dist,local_dist):
        points=[unpack_xy(self.coords[i]) for i,d in enumerate(local_dist) if math.isfinite(d)]
        def tree(group,axis=0):
            if not group:return None
            group.sort(key=lambda p:p[axis]);i=len(group)//2
            return (group[i],axis,tree(group[:i],1-axis),tree(group[i+1:],1-axis))
        root=tree(points)
        min_x=min(p[0] for p in points);max_x=max(p[0] for p in points)
        min_z=min(p[1] for p in points);max_z=max(p[1] for p in points)
        best=math.inf; pair=None
        def visit(node,p):
            nonlocal best,pair
            if node is None:return
            q,axis,lo,hi=node
            d=math.dist(p,q)
            if d<best:best=d;pair=[p,q]
            delta=p[axis]-q[axis]
            visit(lo if delta<0 else hi,p)
            if abs(delta)<best:visit(hi if delta<0 else lo,p)
        for i,d in enumerate(global_dist):
            if not math.isfinite(d):continue
            p=unpack_xy(self.coords[i])
            if min_x-best<=p[0]<=max_x+best and min_z-best<=p[1]<=max_z+best:visit(root,p)
        return round(best,2),pair

    def routes(self):
        assert set(self.controls)==set(NAMES),set(NAMES)-set(self.controls)
        origin=self.controls["kargat"]["node"]
        dist,prev=self.distances(origin)
        extra_dist=extra_prev=None
        result={}
        for id_,control in self.controls.items():
            target=control.pop("node")
            connected=math.isfinite(dist[target])
            info={"fromKargatM":round(dist[target],2) if connected else None,"roadConnection":"mapped streets" if connected else "local"}
            parents=prev
            if not connected:
                if extra_dist is None:extra_dist,extra_prev=self.distances(origin,True)
                if math.isfinite(extra_dist[target]):
                    connected=True;parents=extra_prev
                    info.update(fromKargatM=round(extra_dist[target],2),roadConnection="includes tracks or service roads")

            if not connected:
                reference=self.anchors[id_]["position"]
                gap,node=min((math.dist(reference,unpack_xy(self.coords[i])),i) for i,d in enumerate(extra_dist) if math.isfinite(d))
                info.update(nearestKargatComponentM=round(gap,2),nearestKargatPoint=unpack_xy(self.coords[node]))
                # Measure the locally traversable connected street network independently.
                local,parents=self.distances(target,True)
                if math.isfinite(local[origin]):
                    info["outboundToKargatM"]=round(local[origin],2)
                component_gap,ends=self.component_gap(extra_dist,local)
                info.update(closestComponentNodeGapM=component_gap,closestComponentNodes=ends)
                candidates=[i for i,d in enumerate(local) if 2500<=d<=5000]
                target=max(candidates,key=lambda i:local[i]) if candidates else max((i for i,d in enumerate(local) if math.isfinite(d)),key=lambda i:local[i])
                info.update(localRouteM=round(local[target],2),localReachableVertices=sum(map(math.isfinite,local)))
            track=[];n=target
            while n!=-1:
                track.append(unpack_xy(self.coords[n]));n=parents[n]
            points=[];last=None;total=0;cell=None
            for p in reversed(track):
                total+=math.dist(p,last) if last else 0
                here=tuple(math.floor(v/2048) for v in p)
                if not points or total>=500 or here!=cell:
                    points.append([round(p[0],1),round(p[1],1)]);total=0
                last=p;cell=here
            result[id_]={**control,**info,"connectedVertices":len(track),"samples":points}
        return result


def verify(world,fixtures,report):
    metro_root=world/"region"; oblast=world/"oblast"; catalog=json.loads((oblast/"catalog.json").read_bytes())
    metro=json.loads((metro_root/"manifest.json").read_bytes())
    graph=RoadGraph(metro["anchors"]+catalog["anchors"]); borders={};sizes=defaultdict(int);files=0;peak=0
    def heights(key,raw):
        n=math.isqrt(len(raw)//2)
        if n not in (17,33,65) or len(raw)!=2*n*n or key in borders:raise ValueError(f"Invalid grid {key}")
        h=array("H");h.frombytes(raw)
        if max(h)==65535:raise ValueError(f"Invalid elevation {key}")
        borders[key]=(h[::n],h[n-1::n],h[:n],h[-n:]);sizes[2048//(n-1)]+=1

    for row in metro["tiles"]:
        key=row["ix"],row["iz"]
        heights(key,gzip.decompress(checked((metro_root/row["terrainUrl"]).read_bytes(),row["terrainSha256"])))
        graph.roads(json.loads(gzip.decompress(checked((metro_root/row["url"]).read_bytes(),row["sha256"]))))
    for px,pz,mask,sha in catalog["pages"]:
        name=f"p{px}_{pz}."
        page=json.loads(checked((oblast/"pages"/(name+sha[:16]+".json")).read_bytes(),sha))
        pack=checked((oblast/"pages"/(name+page["packSha256"][:16]+".bin")).read_bytes(),page["packSha256"])
        assert len(pack)==page["bytes"]
        offset=0;visited=0
        for i,at,n,sha in page["tiles"]:
            if at!=offset or visited & 1<<i:raise ValueError("Invalid offset or duplicate member")
            offset+=n;visited|=1<<i; files+=1;peak=max(peak,n)
            raw=gzip.decompress(checked(pack[at:at+n],sha));hsize=struct.unpack_from("<H",raw)[0]
            key=px*8+i%8,pz*8+i//8
            if hsize:heights(key,raw[2:2+hsize])
            elif key not in borders:raise ValueError(f"Missing inherited height {key}")
            tile=json.loads(raw[2+hsize:])
            if tile["id"]!=f"r{key[0]}_{key[1]}":raise ValueError("Wrong member address")
            graph.roads(tile)
        assert offset==len(pack) and visited==int(mask,16)
    edges=0;max_cm=0.;mixed=0
    for (x,z),sides in borders.items():
        for peer,side,opposite in [((x+1,z),1,0),((x,z+1),3,2)]:
            if peer not in borders:continue
            a,b=sides[side],borders[peer][opposite]
            if len(a)>len(b):a,b=b,a
            ratio=(len(b)-1)//(len(a)-1);edges+=1;mixed+=int(ratio!=1)
            if a!=b[::ratio]:raise ValueError(f"Shared samples differ at {(x,z)} {peer}")
            for i in range(len(b)-1):
                lo=i//ratio;f=(i%ratio)/ratio
                max_cm=max(max_cm,abs(b[i]-(a[lo]*(1-f)+a[lo+1]*f)))
    if max_cm>1.001:raise ValueError(f"Mixed-LOD interpolated edge residual {max_cm} cm")
    routes=graph.routes()
    if "kamenApproach" in catalog and routes["kamen-na-obi"]["roadConnection"]!="mapped streets":
        raise ValueError("The published 01K-02 approach must connect Kamen to the oblast street network")
    fixtures.write_text(json.dumps(routes,separators=(",",":"))+"\n",encoding="utf8")
    evidence={"unionTiles":len(borders),"sectorMembers":files,"pages":len(catalog["pages"]),"gridSpacings":sizes,
       "checkedEdges":edges,"mixedEdges":mixed,"maxInterpolatedEdgeDifferenceCm":max_cm,
       "largestCompressedMember":peak,"mappedRoadVertices":len(graph.nodes),"directedSegments":len(graph.to),
       "routes":{k:{n:v for n,v in r.items() if n!="samples"} for k,r in routes.items()}}
    report.write_text(json.dumps(evidence,ensure_ascii=False,indent=2)+"\n",encoding="utf8");print(json.dumps(evidence),flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--world",type=Path,default=Path("apps/web/public/world"))
    p.add_argument("--fixtures",type=Path,default=Path("tests/fixtures/oblast-routes.json"))
    p.add_argument("--report",type=Path,default=Path("local/qa/oblast-verification.json"))
    a=p.parse_args();verify(a.world,a.fixtures,a.report)
