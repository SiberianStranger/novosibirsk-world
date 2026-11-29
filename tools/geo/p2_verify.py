"""Check the shipped P2 cell, portal and driving contracts without launching a renderer."""

import argparse
from collections import defaultdict
from itertools import pairwise
import json
from pathlib import Path

from p2_import import (
    APPROACHES, BOUNDS, LEGACY_WAY_SPLITS, NORTH_APPROACHES, OUTPUT, P1, box_record,
    cell_at, cell_id, playable_cells, polygon_contains, point_segment_distance, project,
)
from p2_cells import read_cells


def read(path):
    return json.loads(path.read_bytes())


def contains(bounds, point):
    x,z=point
    return bounds["minX"] <= x <= bounds["maxX"] and bounds["minZ"] <= z <= bounds["maxZ"]


def verify(output=OUTPUT):
    # Previously measured from PROJ at longitude 82.9204, latitude 55.0302.
    east,south=project(82.9204,55.0302)
    assert abs(east-25.01)<=0.02 and abs(south+125.97)<=0.02
    world=read(output/"manifest.json")
    p1=read(P1)
    assert world["spawn"]==p1["spawn"] and world["landmarks"]==p1["landmarks"]
    assert world["origin"]==p1["origin"] and world["crs"]==p1["crs"]
    records={row["id"]:row for row in world["cells"]}
    assert world["bounds"]==box_record(BOUNDS)
    assert len(world["cells"])==len(records)==259
    assert set(records)=={cell_id(index) for index in playable_cells()}
    mx,mz=world["landmarks"]["monument"]["position"]
    assert all(contains(world["bounds"],p) for p in ((mx-250,mz),(mx+250,mz),(mx,mz-250),(mx,mz+250)))
    parallels=defaultdict(list)
    instances={}
    cells={cell["id"]:cell for cell in read_cells(output,world)}
    assert cells.keys()==records.keys()
    for identifier,row in records.items():
        cell=cells[identifier]
        assert cell["id"]==identifier and cell["bounds"]==row["bounds"]
        assert len(cell["portals"])==row["portalCount"]
        assert cell["buildings"] or cell["roads"] or cell["paths"] or cell["surfaces"],identifier
        for layer,total in row["featureCounts"].items():
            assert len(cell[layer])==total
            listed=set()
            for feature in cell[layer]:
                identity=(layer,feature["id"])
                assert identity not in listed, identity
                listed.add(identity)
                assert feature==instances.setdefault(identity,feature), identity
                if "rings" in feature:
                    assert all(len(ring)>=4 and ring[0]==ring[-1] for ring in feature["rings"])
        for portal in cell["portals"]:
            peer=portal["peer"]
            assert peer in row["neighbors"] and identifier in records[peer]["neighbors"]
            assert contains(row["bounds"],portal["position"])
            assert contains(records[peer]["bounds"],portal["position"])
            parallels[portal["id"]].append((identifier,portal))
    assert len(parallels)==world["portalPairs"]
    for portal_id,entries in parallels.items():
        assert len(entries)==2,portal_id
        (left,a),(right,b)=entries
        assert left==b["peer"] and right==a["peer"],portal_id
        assert (a["position"],a["kind"],a["wayId"])==(b["position"],b["kind"],b["wayId"]),portal_id
    assert any(a["position"][1]==-512 and a["kind"]=="path" for (_,a),_ in parallels.values())
    for identifier in LEGACY_WAY_SPLITS:
        assert any((layer,f"way/{identifier}:1") in instances and (layer,f"way/{identifier}:2") in instances
                   for layer in ("roads","paths"))

    drive=read(output/world["driving"])
    edges={edge["id"]:edge for edge in drive["edges"]}
    assert len(edges)==len(drive["edges"])
    assert drive["trafficSide"]=="right"
    pavement=read(output/world["runtimeRoads"])
    assert pavement["schemaVersion"]==1 and pavement["sourceSha256"]==world["source"]["sha256"]
    geometry={(*min(edge["points"]),*max(edge["points"]),edge["width"]) for edge in edges.values()}
    assert len(pavement["segments"])==len(geometry) and {tuple(segment) for segment in pavement["segments"]}==geometry
    for edge in edges.values():
        a,b=edge["points"]
        assert a==drive["nodes"][edge["from"]] and b==drive["nodes"][edge["to"]]
        if a!=edge["rightLanePoints"][0]:
            q=edge["rightLanePoints"][0]
            assert (b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0])>0
    krasny = [edges[f"264491952/{index}/1"] for index in range(16,26)]
    krasny.extend(edges[f"130618745/{index}/1"] for index in range(2))
    assert all(a["to"]==b["from"] for a,b in pairwise(krasny))
    assert cell_at(krasny[0]["points"][0])==(0,2) and cell_at(krasny[-1]["points"][-1])==(1,5)
    for identifier,peer,kind in (("way/264491952","c0_2","road"),("way/414666600","c0_2","path")):
        assert any(p["wayId"]==identifier and p["peer"]==peer and p["kind"]==kind for p in cells["c0_3"]["portals"])
    for identifier, first, last in (("94932991", "1101949704", "1101949530"), ("94933023", "253889559", "4989277617")):
        chain = [edge for edge in edges.values() if edge["wayId"]==f"way/{identifier}"]
        assert chain[0]["from"]==first and chain[-1]["to"]==last
        assert all(a["to"]==b["from"] for a,b in pairwise(chain))
    restrictions=defaultdict(list)
    for row in drive["restrictions"]:
        restrictions[row["via"],row["from"]].append(row)
    for name,route in drive["routes"].items():
        chain=[edges[i] for i in route["orderedEdgeIds"]]
        assert len(set(route["cells"]))>=4 and set(route["cells"]).issubset(records)
        assert route["centerline"][0]==route["centerline"][-1] and len(chain)+1==len(route["centerline"])
        for a,b in pairwise([*chain,chain[0]]):
            assert a["to"]==b["from"] and a["from"]!=b["to"]
            for rule in restrictions[a["to"],a["wayId"]]:
                if rule["kind"].startswith("only_"):
                    assert b["wayId"] in rule["to"],(name,rule)
                elif rule["kind"].startswith("no_") and rule["kind"]!="no_u_turn":
                    assert b["wayId"] not in rule["to"],(name,rule)
    assert drive["routes"]["around"]["orderedEdgeIds"]!=drive["routes"]["return"]["orderedEdgeIds"]
    parking=drive["starterCar"]
    assert parking==world["starterCar"]
    ring=instances["surfaces",parking["surfaceId"]]["rings"][0]
    assert polygon_contains(parking["position"],ring)
    assert min(point_segment_distance(parking["position"],a,b) for a,b in pairwise(ring))>=2.45
    p3=OUTPUT.parent/"p3"
    transit=read(p3/"transit.json")
    pocket_manifest=read(p3/"manifest.json")
    assert transit["origin"]==pocket_manifest["origin"]==world["origin"]
    pocket=next(item for item in pocket_manifest["streetPockets"] if item["id"]=="metro-krasnyi-6")
    exit6=transit["metro"]["stops"][1]
    assert exit6["streetSpawn"]==pocket["streetSpawn"] and exit6["position"]==pocket["streetExit"]
    arrival_cell=cells[cell_id(cell_at(exit6["streetSpawn"]))]
    assert any(row["id"]=="way/919173345" and row["points"]==[exit6["position"],exit6["streetSpawn"]]
               for row in arrival_cell["paths"])
    destinations=world["destinations"]
    by_id={place["id"]:place for place in destinations}
    for key,approaches in (("destinationRoute",APPROACHES),("northRoute",NORTH_APPROACHES)):
        approach=drive[key]
        assert approach["waypointNodeIds"][1:]==[by_id[item[0]]["roadNodeId"] for item in approaches if item[-1]]
        chain=[edges[identifier] for identifier in approach["orderedEdgeIds"]]
        assert len(approach["centerline"])==len(chain)+1
        assert set(approach["cells"]).issubset(records)
        passage=iter((chain[0]["from"],*(edge["to"] for edge in chain)))
        assert all(any(node==waypoint for node in passage) for waypoint in approach["waypointNodeIds"])
        for a,b in pairwise(chain):
            assert a["to"]==b["from"] and a["from"]!=b["to"]
            for rule in restrictions[a["to"],a["wayId"]]:
                if rule["kind"].startswith("only_"):
                    assert b["wayId"] in rule["to"],rule
                elif rule["kind"].startswith("no_") and rule["kind"]!="no_u_turn":
                    assert b["wayId"] not in rule["to"],rule
    for place in destinations:
        cell=cells[cell_id(cell_at(place["position"]))]
        if "surfaceId" in place:
            assert ("surfaces",place["surfaceId"]) in instances
        elif "streetId" in place:
            assert ("roads",place["streetId"]) in instances
        elif "buildingId" in place:
            assert ("buildings",place["buildingId"]) in instances
        else:
            assert place["entranceId"].startswith("node/")
        assert any(place["position"] in path["points"] for path in cell["paths"]),(place["id"],place["position"])
        assert not any(polygon_contains(place["position"],building["rings"][0]) and not any(
            polygon_contains(place["position"],hole) for hole in building["rings"][1:])
            for building in cell["buildings"] if building["baseHeight"]<1.7),place["id"]
    assert instances["surfaces","relation/7660"]["water"]=="river"
    print(f"Verified {len(records)} cells, {len(parallels)} portal pairs, {len(edges)} directed edges, legacy circuits, metro exit 6 and {len(destinations)} destination approaches.")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world",type=Path,default=OUTPUT)
    verify(parser.parse_args().world)
