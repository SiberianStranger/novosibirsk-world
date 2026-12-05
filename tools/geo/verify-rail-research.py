"""Validate the offline rail research bundle and emit a reproducible coverage report."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import date, timedelta
from hashlib import file_digest
from itertools import pairwise
import json
from math import isclose, dist
from pathlib import Path
import re
import sqlite3
from statistics import median

from p2_import import project


def read(root, file):
    return json.loads((root / file).read_bytes())


def verify_graph(root, edition, coverage):
    graph = read(root, edition + "-topology.json")
    alignments = read(root, edition + "-corridor-alignments.json")
    terminal_paths = read(root, edition + "-terminal-connections.json")
    nodes, ways = graph["nodes"], graph["ways"]
    features, relations = graph["features"], graph["routeRelations"]
    assert graph["license"] == "ODbL-1.0" and graph["projection"] == "EPSG:32644"
    assert graph["origin"] == {"easting":622720,"northing":6099712}
    epoch = graph["dataEpoch"]
    adjacency = defaultdict(set)
    pairs_by_way = {}
    for identifier, (version, updated, tags, refs) in ways.items():
        assert version > 0 and updated <= epoch, identifier
        assert len(refs)>=2 and all(str(node) in nodes for node in refs), identifier
        assert tags.get("railway"), identifier
        if tags["railway"] == "rail":
            pair_set = {frozenset(edge) for edge in pairwise(refs)}
            pairs_by_way[identifier] = pair_set
            for a,b in pairwise(refs):
                adjacency[a].add(b)
                adjacency[b].add(a)
    for identifier, (lon,lat,x,z) in nodes.items():
        assert -180<=lon<=180 and -90<=lat<=90
        assert all(isclose(expected,actual,abs_tol=0.01) for expected,actual in zip(project(lon,lat),(x,z)))
    assert graph["railJunctions"] == {str(n):sorted(p) for n,p in adjacency.items() if len(p)>2}
    feature_types = Counter()
    relation_roles = Counter()
    for key, f in features.items():
        assert f["version"]>0 and f["updated"]<=epoch, key
        assert "node" not in f or str(f["node"]) in nodes, key
        assert "nodes" not in f or all(str(n) in nodes for n in f["nodes"]), key
        feature_types[f["tags"].get("railway", f["tags"].get("landuse", "other"))] += 1
    for key, route in relations.items():
        assert route["updated"] <= epoch and route["tags"]["route"]=="train", key
        for member in route["members"]:
            kind, ref, role = member["type"], str(member["ref"]), member["role"]
            table = {"node":nodes,"way":ways,"relation":relations}[kind]
            resolved = ref in table or f"{kind}/{ref}" in features
            relation_roles[(role,"resolved" if resolved else "outside-or-unmapped")] += 1
    for stop, entry in coverage["namedStopMatches"].items():
        for match in entry["matches"]:
            assert match["osm"] in features
            assert match["nearestRailNode"] in adjacency
            anchor = match["trackAnchor"]
            if anchor:
                assert 0<=anchor["fraction"]<=1
                assert frozenset(anchor["edgeNodes"]) in pairs_by_way[str(anchor["wayId"])]
    def validate_path(key, segment):
        item = segment["alignment"]
        if item is None:
            return
        assert item["nodeIds"] and all(str(n) in nodes for n in item["nodeIds"]), key
        expected = sum(dist(nodes[str(a)][2:],nodes[str(b)][2:]) for a,b in pairwise(item["nodeIds"]))
        assert isclose(expected,item["lengthM"],abs_tol=.01), key
        permitted = set().union(*(pairs_by_way[str(w)] for w in item["wayIds"]))
        for a,b in pairwise(item["nodeIds"]):
            assert frozenset((a,b)) in permitted and a in adjacency[b] and b in adjacency[a], key

    for key, segment in alignments.items():
        validate_path(key, segment)
    for corridor, segments in terminal_paths.items():
        assert segments and all(record["alignment"] for record in segments), corridor
        for record in segments:
            validate_path(corridor, record)
    for corridor in ("west", "city-through"):
        assert any(25770565 in record["alignment"]["wayIds"] for record in terminal_paths[corridor]), corridor
    total = sum(record["alignment"] is not None for record in alignments.values())
    assert total == coverage["adjacentCorridorAlignments"]["resolved"]
    return {
        "featureTypes":dict(sorted(feature_types.items())),
        "railWaysByService":Counter(w[2].get("service","unspecified") for w in ways.values() if w[2]["railway"]=="rail"),
        "routeMemberRoleResolution": [
            {"role":role,"state":state,"count":count} for (role,state),count in sorted(relation_roles.items())
        ],
        "unresolvedAdjacentPairs": [key for key,value in alignments.items() if value["alignment"] is None],
        "unresolvedStopAnchors": [
            name for name,record in coverage["namedStopMatches"].items()
            if not record["matches"] or record["matches"][0]["distanceM"]>100
        ],
    }


def verify_service(root):
    service = read(root,"service-evidence.json")
    labels = service["columns"]
    assert len(labels)==len(set(labels))
    rows = [dict(zip(labels,row,strict=True)) for row in service["runs"]]
    assert all(row["source"] in service["sources"] for row in rows)
    assert all(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", row[k])
               for row in rows for k in ("departure","arrival") if row[k])
    assert {row["train"] for row in rows if row["status"]=="launch timetable"} == {
        "7301","7302","7303","7305","7306","7307"}
    january = [row for row in rows if row["status"]=="winter graph"]
    clock_times = [row for row in january if row["departure"] and row["arrival"]]
    assert {row["train"] for row in clock_times if row["regularDays"]=="weekday"} == {"7309","7310","7311","7312"}
    assert any(record["train"]=="7301" and record["stop"]=="Ипподром" for record in service["winterStopEvents"])
    calendar = service["calendar"]
    exception, = calendar["exceptions"]
    assert exception["apply"]=="weekend" and exception["start"]=="2021-12-31" and exception["endInclusive"]=="2022-01-09"
    first = date(2022,1,1)
    january_weekdays = sum((day := first+timedelta(days=i)).weekday()<5 and day>date.fromisoformat(exception["endInclusive"])
                           for i in range(31))
    observations = read(root,"dated-observations.json")
    july = observations["articles"]["july-works"]["observations"]
    assert len(july)==51
    assert all("2021-07-30" <= day <= "2021-08-07"
               for record in july for day in record["calendar"]["dates"])
    assert next(row["calendar"]["dates"] for row in july if row["train"]=="6809") == [
        "2021-07-31","2021-08-01","2021-08-03","2021-08-04","2021-08-05","2021-08-07"
    ]
    return {
        "jan2022DayTypes":{"weekday":january_weekdays,"weekendOrHoliday":31-january_weekdays},
        "publishedWinterProgrammeDirectionalRuns":{
            day: 2 * pairs for day,pairs in calendar["winterServicePairs"].items()
        },
        "winterAnnouncementIdentifiedTrainNumbers":sorted({row["train"] for row in january}),
        "winterAnnouncementRowsWithBothEndpointTimes":len(clock_times),
        "janOrdinaryWeekdayRowsWithBothTimesAndKnownCalendar":sum(row["regularDays"]=="weekday" for row in clock_times),
        "janWeekendRowsWithBothTimesAndKnownCalendar":sum(row["regularDays"]=="weekend" for row in clock_times),
        "fullyRecoveredScheduledStopTimePatterns":0,
        "noticeObservations": {
            key:{"rows":len(value["observations"]),
                 "timeObservations":sum(len(o["stopTimeObservations"]) for o in value["observations"])}
            for key,value in observations["articles"].items()
        }
    }


def verify_stock_research(root, historical):
    stock = read(root,"rolling-stock-families.json")
    visual = read(root,stock["visualCatalog"])
    refs = {}
    for entry in visual["photos"] + visual["modelPreviews"]:
        assert entry["id"] not in refs and entry["viewed"] and entry["observation"]
        refs[entry["id"]] = entry
    assert visual["photosReviewed"] == len(visual["photos"])
    assert visual["modelPreviewsReviewed"] == len(visual["modelPreviews"])
    for family in stock["families"]:
        assert all(ref in refs for ref in family["visualReferences"]), family["id"]
        assert family["periodEvidence"]
    for model in visual["modelPreviews"]:
        assert model["license"].rstrip("/").endswith("/by/4.0"), model["id"]
    owner, = (model for model in visual["modelPreviews"]
              if model["acquisition"]["status"] == "owner-file-verified")
    assert re.fullmatch(r"[0-9a-f]{64}", owner["acquisition"]["sha256"])
    long_distance = read(root,"long-distance-candidates.json")
    bridge = long_distance["centralRailBridgeWay"]
    hub = long_distance["primaryHub"]["osmStationNode"]
    for service in long_distance["candidates"]:
        relation = historical["routeRelations"][str(service["osmRelation"])]
        assert relation["tags"]["ref"] == service["ref"]
        members = relation["members"]
        assert service["bridgeMember"] == any(item["type"] == "way" and item["ref"] == bridge for item in members)
        assert service["hubStopRoleVerified"] == any(item["type"] == "node" and item["ref"] == hub and
                                                     item["role"] == "stop" for item in members)
        assert service["calendar"] is None and service["scheduledDepartureLocal"] is None
    return {"photosReviewed":len(visual["photos"]), "modelPreviewsReviewed":len(visual["modelPreviews"]),
            "longDistanceRelationCandidates":len(long_distance["candidates"])}


def compare_private_db(path, root, coverage):
    comparison = read(root,"comparison-topology.json")
    origin = comparison["origin"]

    def normalize(name):
        return "".join(re.findall(r"[\w]+", re.sub(r"^(ст\.|о\.\s*п\.)\s*", "", name.lower()).replace("ё","е")))

    results = {}
    with sqlite3.connect(path.absolute().as_uri()+"?mode=ro", uri=True) as db:
        for i,edition in db.execute("SELECT id,edition FROM snapshot"):
            rows = db.execute("SELECT label,easting_cm,northing_cm FROM named_station WHERE family='rail_stop' AND snapshot_id=?",(i,)).fetchall()
            places = defaultdict(list)
            for label,e,n in rows:
                places[normalize(label)].append((e/100-origin["easting"],origin["northing"]-n/100))
            distances = []
            for name, row in coverage["comparison"]["namedStopMatches"].items():
                if not row["matches"] or normalize(name) not in places:
                    continue
                record = comparison["features"][row["matches"][0]["osm"]]
                if "node" not in record:
                    continue
                point = comparison["nodes"][str(record["node"])][2:]
                distances.append(min(dist(point,p) for p in places[normalize(name)]))
            results[str(edition)] = {"sourceCaptionAnchors":len(rows),"namesCompared":len(distances),
                                      "within50M":sum(value<=50 for value in distances),
                                      "medianOffsetM":round(median(distances),2) if distances else None}
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--private-2gis", type=Path)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    root = args.root
    index = read(root,"index.json")
    assert all((root/file).is_file() or (root/file).resolve() == args.report.resolve()
               for file in index["files"].values())
    assert (root/index["documentation"]).is_file()
    coverage = read(root,"geometry-coverage.json")
    report = {name:verify_graph(root,name,coverage[name]) for name in coverage}
    historic = read(root,"historical-topology.json")
    crossings = read(root,"crossings.json")
    for crossing in crossings["crossings"]:
        for expected in crossing["historicalWays"]:
            found = historic["ways"][str(expected["id"])]
            assert found[0] == expected["version"] and found[3] == expected["orderedNodeIds"]
    assert all(coverage["comparison"]["corridors"][key]["total"]==
               coverage["comparison"]["corridors"][key]["connectedLargest"]
               for key in ("west","east","south","kuzbass","zherebtsovo-via-inskaya","city-through"))
    report["trainProgramme"] = verify_service(root)
    report["stockResearch"] = verify_stock_research(root, historic)
    if args.private_2gis:
        report["privateComparatorSummary"] = compare_private_db(args.private_2gis, root, coverage)
    report["files"] = {}
    for file in sorted(root.glob("*.json")):
        if file.resolve() == args.report.resolve() or file.name=="index.json":
            continue
        with file.open("rb") as stream:
            report["files"][file.name] = file_digest(stream,"sha256").hexdigest()
    args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n", encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
