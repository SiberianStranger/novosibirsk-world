"""Extract the offline DGDat service tables into a private, identified inventory."""

import argparse
from collections import Counter, defaultdict
import importlib
import json
from math import dist
import mmap
from pathlib import Path
import re
import struct

geo = importlib.import_module("regional-transport")
ORIGIN = {"easting": 622720, "northing": 6099712}
XOR = bytes(value ^ 0xC5 for value in range(256))
MODE = {1: "bus", 2: "trolleybus", 3: "tram", 4: "shuttle_bus", 5: "metro",
        6: "suburban_train", 9: "river_transport", 10: "cable_car", 11: "light_rail"}
GEOMETRY_LAYERS = {
    19: "transport railroad", 20: "transport tram", 21: "transport water",
    22: "transport kanat", 23: "2QCVWL", 24: "bus_ostp", 25: "tram_ostp",
    26: "water_ostp", 27: "kanat_ostp", 28: "Railroad stops",
    29: "Subway platform green", 30: "Subway platform red",
}


def unsigned(data, offset):
    lead = data[offset]
    width = 1 if lead < 128 else 2 if lead < 192 else 3 if lead < 224 else 4 if lead < 240 else 5
    end = offset + width
    if end > len(data):
        raise ValueError(f"Truncated variable integer at {offset}")
    value = int.from_bytes(data[offset:end], "big")
    return value & ((1 << (7 * width)) - 1), end


def directory(data, offset, limit=None):
    length, cursor = unsigned(data, offset)
    end = cursor + length
    payload = end
    entries = {}
    while cursor < end:
        length, cursor = unsigned(data, cursor)
        name = data[cursor:cursor + length].decode("ascii")
        size, cursor = unsigned(data, cursor + length)
        if not re.fullmatch(r"[a-z_0-9]+", name) or name in entries:
            raise ValueError(f"Invalid directory key {name!r} at {offset}")
        entries[name] = payload, size
        payload += size
    if cursor != end or payload > len(data) or (limit is not None and payload != limit):
        raise ValueError(f"Invalid directory span at {offset}")
    return entries


def find_tables(data):
    marker = data.find(b"\x0bad_warnings")
    candidates = []
    for offset in range(marker - 5, marker):
        try:
            length, start = unsigned(data, offset)
            if start == marker and length:
                entries = directory(data, offset)
                if {"ctr_route", "ctr_route_trip", "ctr_rt_stop", "ctr_station"} <= entries.keys():
                    candidates.append(entries)
        except (ValueError, IndexError):
            continue
    if len(candidates) != 1:
        raise ValueError("Expected a unique database table directory")
    return candidates[0]


def decode_name(body):
    length, offset = unsigned(body, 0)
    if offset + length > len(body):
        raise ValueError("Truncated name")
    value = body[offset:offset + length]
    if re.fullmatch(rb"[0-9 /-]+", value):
        return value.decode("ascii")
    punctuation = {0x2e: ".", 0x2d: "-", 0x28: "(", 0x29: ")", 0x2f: "/",
                   0x23: "№", 0x50: "Ё", 0x51: "ё"}
    output = []
    for byte in value:
        if byte in punctuation:
            output.append(punctuation[byte])
        elif 0x10 <= byte <= 0x4F and byte != 0x20:
            output.append(bytes((byte + 0xB0,)).decode("cp1251"))
        else:
            output.append(chr(byte))
    return re.sub(r"(^| ) (?=[а-яё])", r"\1Р", "".join(output))


def column(data, tables, table, field, encoding="integer"):
    start, size = tables[table]
    fields = directory(data, start, start + size)
    start, size = fields[field]
    parts = directory(data, start, start + size)
    start, size = parts["data"]
    encoded = data[start:start + size]
    index, index_size = parts["dir"]
    pairs = dict((offset, row) for row, offset in struct.iter_unpack("<II", data[index:index + index_size]))
    expected = pairs[size] - 1
    if encoding.endswith("text"):
        encoded = encoded.translate(XOR)
    output = []
    cursor = 0
    while cursor < size:
        if cursor in pairs and len(output) != pairs[cursor] - 1:
            raise ValueError(f"Unexpected row at {table}.{field} byte {cursor}")
        count = 1
        if encoding.startswith("run"):
            count, cursor = unsigned(encoded, cursor)
        value, cursor = unsigned(encoded, cursor)
        if encoding.endswith("text"):
            end = cursor + value
            if end > size:
                raise ValueError(f"Truncated strings in {table}.{field}")
            body = encoded[cursor:end]
            value = (decode_name(body), body.hex()) if value else ("", "")
            cursor = end
        if not count or len(output) + count > expected:
            raise ValueError(f"Invalid row count in {table}.{field}")
        output.extend([value] * count)
    if len(output) != expected or cursor != size:
        raise ValueError(f"Truncated column {table}.{field}")
    return output


def joined_geometry(source, data, size, catalogue_offset):
    layout = geo.catalogue(source, catalogue_offset, size)
    if layout is None:
        raise ValueError("Invalid map catalogue")
    _, _, geometry, geometry_size, sublayers = layout
    _, lengths = geo.directory_lengths(data[catalogue_offset:catalogue_offset + 100])
    section_size = lengths[3]
    candidates = []
    for padding in range(-8, 9):
        table = geometry - section_size + padding
        total = 0
        sizes = []
        for (length,) in struct.iter_unpack("<I", data[table:table + 4 * len(sublayers)]):
            if length % 4:
                break
            total += length + 4
            sizes.append(length)
            if total >= section_size:
                if total == section_size:
                    candidates.append((table, sizes))
                break
    if len(candidates) != 1:
        raise ValueError(f"Expected one part-to-original index, found {len(candidates)}")
    table, sizes = candidates[0]
    coordinates = {"stops": {}, "segments": defaultdict(list)}
    east_origin, north_origin = geo.point_origin(source, geometry + geometry_size - 8, size)
    layers = {row[2]: row for row in sublayers}
    table += 4 * len(sizes)
    for index, length in enumerate(sizes):
        if index in GEOMETRY_LAYERS:
            name = GEOMETRY_LAYERS[index]
            _, _, _, kind, family, leaf, leaf_size = layers[name]
            records = list(geo.features(source, (geometry, geometry_size), leaf, leaf_size, kind))
            identifiers = struct.iter_unpack("<I", data[table:table + length])
            for (identifier,), (offset, _, vertices, _, _, _, _) in zip(identifiers, records, strict=True):
                points = [[round((east_origin + east) / 100 - ORIGIN["easting"], 2),
                           round(ORIGIN["northing"] - (north_origin + north) / 100, 2)]
                          for east, north in vertices]
                identifier += 1
                if kind == "point":
                    if identifier in coordinates["stops"]:
                        raise ValueError(f"Duplicate stop object {identifier}")
                    coordinates["stops"][identifier] = (family, points[0], offset)
                else:
                    coordinates["segments"][identifier].append({"position": points, "sourceOffset": offset})
        table += length
    return coordinates


def leg_chain(identifiers, segments, start, end):
    """Traverse the undirected endpoint graph and use every source fragment once."""
    edges = [tuple(map(tuple, part["position"])) for key in identifiers for part in segments[key]]
    incident = defaultdict(list)
    for index, edge in enumerate(edges):
        incident[edge[0]].append(index)
        incident[edge[-1]].append(index)
    if not edges:
        return None
    if tuple(start) not in incident or tuple(end) not in incident:
        return None
    vertices = [(tuple(start), None)]
    chain = []
    used = set()
    while vertices:
        current, entered_by = vertices[-1]
        if incident[current]:
            edge_id = incident[current].pop()
            if edge_id in used:
                continue
            used.add(edge_id)
            edge = edges[edge_id]
            if edge[0] != current:
                edge = edge[::-1]
            vertices.append((edge[-1], edge))
        else:
            vertices.pop()
            if entered_by:
                chain.append(entered_by)
    chain.reverse()
    if len(chain) != len(edges) or chain[-1][-1] != tuple(end):
        return None
    if any(left[-1] != right[0] for left, right in zip(chain, chain[1:])):
        return None
    return [chain[0][0], *(point for edge in chain for point in edge[1:])]


def extract(path):
    with path.open("rb") as source:
        digest, size, candidates = geo.digest_and_directories(source)
        if len(candidates) != 1:
            raise ValueError("Expected a unique spatial catalogue")
        with mmap.mmap(source.fileno(), 0, access=mmap.ACCESS_READ) as data:
            tables = find_tables(data)
            coordinates = joined_geometry(source, data, size, candidates[0])

            def read(table, **fields):
                names = list(fields)
                columns = [column(data, tables, table, name, encoding) for name, encoding in fields.items()]
                return [dict(zip(names, row, strict=True)) for row in zip(*columns, strict=True)]

            route_rows = read("ctr_route", uid_pk="integer", name="run_text", type="run_integer")
            trips = read("ctr_route_trip", uid_pk="integer", route="run_integer", type="run_integer")
            visits = read("ctr_rt_stop", rt_trip="run_integer", st_stop="integer", distance="integer")
            station_rows = read("ctr_station", uid_pk="integer", name="text")
            stop_rows = read("ctr_st_stop", uid_pk="integer", station="run_integer", oid="integer", layer="run_integer")
            segments = read("ctr_segment", rt_stop="run_integer", oid="integer", layer="run_integer")
    if any(row["layer"] != 1 for row in stop_rows) or any(row["layer"] != 2 for row in segments):
        raise ValueError("Unexpected transport geometry layer")
    by_visit = defaultdict(list)
    for row in segments:
        if not 1 <= row["rt_stop"] <= len(visits):
            raise ValueError("Segment references a missing stop visit")
        by_visit[row["rt_stop"]].append(row["oid"])
    by_trip = defaultdict(list)
    for index, row in enumerate(visits, 1):
        if not 1 <= row["rt_trip"] <= len(trips) or not 1 <= row["st_stop"] <= len(stop_rows):
            raise ValueError("Invalid trip stop relationship")
        by_trip[row["rt_trip"]].append({
            "stopId": stop_rows[row["st_stop"] - 1]["uid_pk"],
            "distanceToNextCm": row["distance"],
            "segmentIds": by_visit[index],
        })
    stops = []
    for row in stop_rows:
        if not 1 <= row["station"] <= len(station_rows):
            raise ValueError("Stop references a missing station")
        station = station_rows[row["station"] - 1]
        family, point, offset = coordinates["stops"][row["oid"]]
        stops.append({"id": row["uid_pk"], "stationId": station["uid_pk"], "name": station["name"][0],
                      "nameRecordHex": station["name"][1],
                      "kind": family, "position": point, "sourceOffset": offset, "mapId": row["oid"]})
    by_route = defaultdict(list)
    for index, row in enumerate(trips, 1):
        if not 1 <= row["route"] <= len(route_rows) or not by_trip[index]:
            raise ValueError("Invalid route trip relationship")
        by_route[row["route"]].append({"id": row["uid_pk"], "type": row["type"], "stops": by_trip[index]})
    routes = [{"id": row["uid_pk"], "ref": row["name"][0], "nameRecordHex": row["name"][1], "mode": MODE[row["type"]],
               "trips": by_route[index]} for index, row in enumerate(route_rows, 1)]
    used_segments = {row["oid"] for row in segments}
    stops_by_id = {stop["id"]: stop for stop in stops}
    complete = Counter()
    unresolved = Counter()
    leg_count = 0
    for route in routes:
        for trip in route["trips"]:
            all_legs = True
            for current, following in zip(trip["stops"], trip["stops"][1:]):
                start = stops_by_id[current["stopId"]]["position"]
                end = stops_by_id[following["stopId"]]["position"]
                leg = leg_chain(current["segmentIds"], coordinates["segments"], start, end)
                current["pathToNext"] = leg
                if leg is None:
                    all_legs = False
                    unresolved[route["mode"]] += 1
                else:
                    leg_count += 1
                    current["pathLengthM"] = round(sum(dist(a, b) for a, b in zip(leg, leg[1:])), 2)
            if all_legs:
                complete[route["mode"]] += 1
    return {
        "schemaVersion": 1, "crs": "EPSG:32644", "origin": ORIGIN,
        "source": {"edition": path.parent.name, "file": path.name, "sha256": digest,
                   "tableOffsets": {key: value[0] for key, value in tables.items() if key.startswith("ctr_")}},
        "counts": {"routesByMode": dict(Counter(row["mode"] for row in routes)), "trips": len(trips),
                   "stopVisits": len(visits), "stations": len(station_rows), "stops": len(stops),
                   "segmentVisits": len(segments),
                   "pathLegs": leg_count, "unresolvedLegsByMode": dict(unresolved),
                   "completeTripsByMode": dict(complete),
                   "missingSegmentGeometry": len(used_segments - coordinates["segments"].keys())},
        "stops": stops, "routes": routes,
        "segmentGeometry": {k: v for k, v in coordinates["segments"].items() if k in used_segments},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = extract(args.source)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(result["counts"], sort_keys=True))


if __name__ == "__main__":
    main()
