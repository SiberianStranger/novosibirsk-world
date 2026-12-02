"""Read the two offline 2GIS map snapshots into a private transport inventory."""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sqlite3
import struct
import tempfile
import xml.etree.ElementTree as ET


SECTIONS = (b"references", b"tree", b"original_to_part", b"part_to_original", b"geometry")
SECTION_MARKER = b"references\x00"
PROJECTION_PREFIX = b'PROJCS["WGS_1984_UTM_Zone_44N",GEOGCS["GCS_WGS_1984"'
GEOMETRY_END_MARKER = b'UNIT["Meter",1]]'
TRANSFORM_SUFFIX = b'PARAMETER["Central_Meridian",81],PARAMETER["Scale_Factor",0.9996],'
LEAF = struct.Struct("<4iHIH")
TEXT_LEAF = struct.Struct("<4iIHIH")
POINT = struct.Struct("<2i")
LINE_HEADER = struct.Struct("<2H")
POI = struct.Struct("<2i2IH")
TEXT_HEADER = struct.Struct("<H3i")
TEXT_STYLE = struct.Struct("<BH")

LINE_FAMILIES = {
    "Internal road": "road_internal",
    "M52 selection": "road_selection",
    "OneWay road": "oneway_street",
    "OneWay internal road": "oneway_internal",
    "Street": "road_street",
    "Highway streets": "road_highway",
    "Federal streets": "road_federal",
    "mgst1": "road_major_1",
    "mgst2": "road_major_2",
    "bridge": "road_bridge",
    "tunnel": "road_tunnel",
    "transport railroad": "rail_line",
    "transport tram": "tram_line",
    "transport water": "water_line",
    "transport kanat": "cable_line",
    "2QCVWL": "transport_line_unclassified",
    "Subway line green": "metro_line_green",
    "Subway line red": "metro_line_red",
}
POINT_FAMILIES = {
    "bus_ostp": "road_transit_stop",
    "tram_ostp": "tram_stop",
    "water_ostp": "water_stop",
    "kanat_ostp": "cable_stop",
    "Railroad stops": "rail_stop",
    "Subway platform green": "metro_platform_green",
    "Subway platform red": "metro_platform_red",
    "Subway exit": "metro_exit_layer",
}
CAPTION_FAMILIES = {
    "Subway platform green text": "metro_caption_green",
    "Subway platform red text": "metro_caption_red",
    "railway platform caption": "rail_platform_caption",
    "Railroad station texts": "rail_station_caption",
    "street caption small": "street_caption_small",
    "street caption": "street_caption",
}
FAMILY_BY_TYPE = {
    "line": LINE_FAMILIES,
    "point": POINT_FAMILIES,
    "poi_with_text": POINT_FAMILIES,
    "text": CAPTION_FAMILIES,
}

SCHEMA = """
PRAGMA user_version = 1;
PRAGMA foreign_keys = ON;
CREATE TABLE snapshot (
    id INTEGER PRIMARY KEY,
    edition TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL UNIQUE,
    references_offset INTEGER NOT NULL,
    tree_offset INTEGER NOT NULL,
    geometry_offset INTEGER NOT NULL,
    easting_origin_cm INTEGER NOT NULL,
    northing_origin_cm INTEGER NOT NULL
);
CREATE TABLE sublayer (
    snapshot_id INTEGER NOT NULL REFERENCES snapshot(id),
    ordinal INTEGER NOT NULL,
    layer_name TEXT NOT NULL,
    name TEXT NOT NULL,
    encoded_type TEXT NOT NULL,
    family TEXT,
    index_offset INTEGER NOT NULL,
    leaf_bytes INTEGER NOT NULL,
    PRIMARY KEY(snapshot_id, ordinal)
) WITHOUT ROWID;
CREATE TABLE feature (
    id INTEGER PRIMARY KEY,
    snapshot_id INTEGER NOT NULL,
    sublayer_ordinal INTEGER NOT NULL,
    source_offset INTEGER NOT NULL,
    geometry_type TEXT NOT NULL CHECK(geometry_type IN ('LineString', 'Point')),
    easting_min_cm INTEGER NOT NULL,
    northing_min_cm INTEGER NOT NULL,
    easting_max_cm INTEGER NOT NULL,
    northing_max_cm INTEGER NOT NULL,
    vertex_count INTEGER NOT NULL,
    label TEXT,
    poi_aux_a INTEGER,
    poi_aux_b INTEGER,
    poi_icon INTEGER,
    FOREIGN KEY (snapshot_id, sublayer_ordinal) REFERENCES sublayer(snapshot_id, ordinal),
    UNIQUE(snapshot_id, source_offset)
);
CREATE TABLE vertex (
    feature_id INTEGER NOT NULL REFERENCES feature(id),
    ordinal INTEGER NOT NULL,
    easting_cm INTEGER NOT NULL,
    northing_cm INTEGER NOT NULL,
    PRIMARY KEY(feature_id, ordinal)
) WITHOUT ROWID;
CREATE INDEX feature_sublayer ON feature(snapshot_id, sublayer_ordinal);
CREATE VIEW named_station AS
    SELECT p.snapshot_id, p.id AS feature_id, ps.family AS family, p.source_offset,
           p.easting_min_cm AS easting_cm, p.northing_min_cm AS northing_cm,
           c.label, c.source_offset AS caption_offset
    FROM sublayer ps CROSS JOIN sublayer cs ON cs.snapshot_id = ps.snapshot_id AND cs.family = CASE ps.family
        WHEN 'rail_stop' THEN 'rail_station_caption'
        WHEN 'metro_platform_green' THEN 'metro_caption_green'
        WHEN 'metro_platform_red' THEN 'metro_caption_red'
    END
    CROSS JOIN feature p ON (p.snapshot_id, p.sublayer_ordinal) = (ps.snapshot_id, ps.ordinal)
    CROSS JOIN feature c ON (c.snapshot_id, c.sublayer_ordinal) = (cs.snapshot_id, cs.ordinal)
        AND p.easting_min_cm = c.easting_min_cm AND p.northing_min_cm = c.northing_min_cm
    WHERE p.vertex_count = 1 AND c.vertex_count = 1;
CREATE VIEW station_portal AS
    SELECT f.snapshot_id, f.id AS feature_id, f.source_offset,
           f.easting_min_cm AS easting_cm, f.northing_min_cm AS northing_cm,
           f.label, f.poi_aux_b AS drawing_class, CASE f.poi_aux_b
               WHEN 15090284 THEN 'metro_green'
               WHEN 15090286 THEN 'metro_red'
               WHEN 15090306 THEN 'rail'
           END AS inferred_mode
    FROM sublayer s CROSS JOIN feature f ON (f.snapshot_id, f.sublayer_ordinal) = (s.snapshot_id, s.ordinal)
    WHERE s.family = 'metro_exit_layer';
"""


def read_at(source, offset, size):
    source.seek(offset)
    data = source.read(size)
    if len(data) != size:
        raise ValueError(f"Truncated read at {offset}, wanted {size} bytes")
    return data


def digest_and_directories(source):
    """Find section directory candidates while streaming the source SHA-256."""
    digest = hashlib.sha256()
    positions = set()
    carry = b""
    offset = 0
    while chunk := source.read(1 << 20):
        digest.update(chunk)
        data = carry + chunk
        position = data.find(SECTION_MARKER)
        while position != -1:
            positions.add(offset - len(carry) + position)
            position = data.find(SECTION_MARKER, position + 1)
        carry = data[-(len(SECTION_MARKER) - 1):]
        offset += len(chunk)
    return digest.hexdigest(), offset, sorted(positions)


def directory_lengths(data):
    position = 0
    lengths = []
    for name in SECTIONS:
        prefix = name + b"\x00"
        if not data.startswith(prefix, position):
            return None
        position += len(prefix)
        lengths.append(struct.unpack_from("<I", data, position)[0])
        position += 4
    return position, lengths


def point_origin(source, geometry_end, size):
    data = read_at(source, geometry_end, min(1 << 20, size - geometry_end))
    marker = TRANSFORM_SUFFIX + GEOMETRY_END_MARKER
    position = data.find(marker)
    if position < 0 or PROJECTION_PREFIX not in data[max(0, position - 384):position]:
        raise ValueError("Expected EPSG:32644 map transform was absent")
    scale_x, scale_y, offset_x, offset_y = struct.unpack_from(
        "<4i", data, position + len(marker)
    )
    if (scale_x, scale_y) != (100, 100):
        raise ValueError(f"Unexpected map coordinate scale {scale_x}, {scale_y}")
    return -offset_x, -offset_y


def catalogue(source, directory, size):
    parsed = directory_lengths(read_at(source, directory, 100))
    if parsed is None:
        return None
    relative_end, lengths = parsed
    end = directory + relative_end
    references_size, tree_size, _, _, geometry_size = lengths
    geometry_guess = end + sum(lengths[:4])
    if not 0 < references_size <= (1 << 20) or geometry_guess + geometry_size >= size:
        return None
    references = read_at(source, end, references_size + 16)
    xml_start = references.index(b"<?xml")
    xml_end = references.index(b"</references>") + len(b"</references>")
    root = ET.fromstring(references[xml_start:xml_end])
    sublayers = [
        (layer.get("name"), sub.get("name").removeprefix("sublayer: "), sub.get("type"))
        for layer in root.findall("./layers/layer")
        for sub in layer.findall("./sublayers/sublayer")
    ]
    table = struct.Struct(f"<{2 * len(sublayers)}I")
    if not sublayers or table.size >= tree_size:
        return None
    for padding in range(8):
        tree_offset = end + xml_end + padding
        tree_sizes = table.unpack(read_at(source, tree_offset, table.size))
        if sum(tree_sizes) + table.size == tree_size:
            break
    else:
        raise ValueError("Spatial index sizes do not account for the tree section")
    sublayer_ranges = []
    index = tree_offset + table.size
    for ordinal, ((layer, name, kind), branch_bytes, leaf_bytes) in enumerate(
        zip(sublayers, tree_sizes[::2], tree_sizes[1::2], strict=True)
    ):
        family = FAMILY_BY_TYPE.get(kind, {}).get(name)
        sublayer_ranges.append((ordinal, layer, name, kind, family, index + branch_bytes, leaf_bytes))
        index += branch_bytes + leaf_bytes

    # A singleton at the start of the indexed road-stop layer aligns
    # the section framing differences between the January and June editions.
    stop_index = next(row[5] for row in sublayer_ranges if row[2] == "bus_ostp")
    candidates = []
    for delta in range(-8, 9):
        geometry = geometry_guess + delta
        if geometry <= index:
            continue
        left, bottom, right, top, count, relative, _ = LEAF.unpack(
            read_at(source, stop_index, LEAF.size)
        )
        if count == 1 and (left, bottom) == (right, top):
            if POINT.unpack(read_at(source, geometry + relative, POINT.size)) == (left, bottom):
                candidates.append(geometry)
    if len(candidates) != 1:
        raise ValueError(f"Expected one geometry alignment, found {candidates}")
    geometry = candidates[0]
    return end + xml_start, tree_offset, geometry, geometry_size, sublayer_ranges


def signed_delta(data, cursor):
    lead = data[cursor]
    width = 1 if lead < 128 else 2 if lead < 192 else 3 if lead < 224 else 4 if lead < 240 else 5
    if cursor + width > len(data):
        raise ValueError("Truncated coordinate delta")
    bits = 7 * width if width < 5 else 32
    value = int.from_bytes(data[cursor:cursor + width], "big") & ((1 << bits) - 1)
    if value >= 1 << (bits - 1):
        value -= 1 << bits
    return value, cursor + width


def line_vertices(data, cursor):
    count, footer = LINE_HEADER.unpack_from(data, cursor)
    if count < 2 or footer:
        raise ValueError(f"Unexpected line header vertex count {count}, footer {footer}")
    cursor += LINE_HEADER.size
    east, north = POINT.unpack_from(data, cursor)
    cursor += POINT.size
    vertices = [(east, north)]
    for _ in range(count - 1):
        dx, cursor = signed_delta(data, cursor)
        dy, cursor = signed_delta(data, cursor)
        east += dx
        north += dy
        vertices.append((east, north))
    return vertices, cursor


def caption_geometry(data, cursor):
    count, east, north, _ = TEXT_HEADER.unpack_from(data, cursor)
    if count < 1:
        raise ValueError("Invalid text anchor count")
    cursor += TEXT_HEADER.size
    vertices = [(east, north)]
    for _ in range(count - 1):
        dx, cursor = signed_delta(data, cursor)
        dy, cursor = signed_delta(data, cursor)
        _, cursor = signed_delta(data, cursor)
        east += dx
        north += dy
        vertices.append((east, north))
    style_marker, _ = TEXT_STYLE.unpack_from(data, cursor)
    if style_marker != 17:
        raise ValueError(f"Unexpected text style marker {style_marker}")
    cursor += TEXT_STYLE.size
    end = data.index(b"\x00", cursor)
    return vertices, data[cursor:end].decode("utf-8"), end + 1


def bounds(vertices):
    east, north = zip(*vertices)
    return min(east), min(north), max(east), max(north)


def features(source, sections, index, length, kind):
    geometry, geometry_size = sections
    structure = TEXT_LEAF if kind == "text" else LEAF
    if length % structure.size:
        raise ValueError(f"Unexpected {kind} leaf length {length} at {index}")
    leaves = structure.iter_unpack(read_at(source, index, length))
    if kind == "text":
        leaves = (row[:4] + row[5:] for row in leaves)
    leaf = next(leaves, None)
    while leaf is not None:
        left, bottom, right, top, count, relative, num_vertices = leaf
        start = geometry + relative
        following = next(leaves, None)
        if relative >= geometry_size or not (0 < count <= num_vertices):
            raise ValueError(f"Invalid leaf at geometry byte {start}")
        if kind == "line":
            max_bytes = count * 12 + (num_vertices - count) * 10
        elif kind == "point":
            max_bytes = count * POINT.size
        elif kind == "poi_with_text":
            max_bytes = count * 1024
        else:
            max_bytes = count * 1024 + num_vertices * 15
        if following is not None:
            end = geometry + following[5]
            if not start < end <= min(start + max_bytes, geometry + geometry_size):
                raise ValueError(f"Invalid next leaf offset {end} after {start}")
        else:
            end = min(start + max_bytes, geometry + geometry_size)
        data = read_at(source, start, end - start)
        cursor = 0
        total = 0
        union = None
        for _ in range(count):
            offset = start + cursor
            name = aux_a = aux_b = icon = None
            if kind == "line":
                vertices, cursor = line_vertices(data, cursor)
            elif kind == "point":
                vertices = [POINT.unpack_from(data, cursor)]
                cursor += POINT.size
            elif kind == "poi_with_text":
                east, north, aux_a, aux_b, icon = POI.unpack_from(data, cursor)
                cursor += POI.size
                stop = data.index(b"\x00", cursor)
                name = data[cursor:stop].decode("utf-8")
                cursor = stop + 1
                vertices = [(east, north)]
            elif kind == "text":
                vertices, name, cursor = caption_geometry(data, cursor)
            else:
                raise ValueError(f"Unsupported selected record type {kind}")
            box = bounds(vertices)
            union = box if union is None else (
                min(union[0], box[0]), min(union[1], box[1]),
                max(union[2], box[2]), max(union[3], box[3]),
            )
            total += len(vertices)
            yield offset, box, vertices, name, aux_a, aux_b, icon
        if total != num_vertices or (following is not None and cursor != len(data)):
            raise ValueError(f"Leaf counts or byte span disagree at {start}")
        if union != (left, bottom, right, top):
            raise ValueError(f"Leaf bounding box disagrees with its vertices at {start}: {union} != {leaf[:4]}")
        leaf = following


def import_snapshot(conn, path):
    with path.open("rb") as source:
        sha, size, candidates = digest_and_directories(source)
        layouts = [
            result for offset in candidates
            if (result := catalogue(source, offset, size)) is not None
        ]
        if len(layouts) != 1:
            raise ValueError(f"{path}: expected one validated map catalogue, found {len(layouts)}")
        references, tree, geometry, geometry_size, sublayers = layouts[0]
        base_e, base_n = point_origin(source, geometry + geometry_size - 8, size)
        edition = path.parent.name
        snapshot_id = conn.execute(
            "INSERT INTO snapshot VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (edition, path.name, size, sha, references, tree, geometry, base_e, base_n),
        ).lastrowid
        counts = Counter()
        for ordinal, layer, name, kind, family, index, length in sublayers:
            conn.execute(
                "INSERT INTO sublayer VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (snapshot_id, ordinal, layer, name, kind, family, index, length),
            )
            if family is None:
                continue
            for offset, box, vertices, label, aux_a, aux_b, icon in features(
                source, (geometry, geometry_size), index, length, kind
            ):
                x0, y0, x1, y1 = box
                feature_id = conn.execute(
                    "INSERT INTO feature VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (snapshot_id, ordinal, offset, "LineString" if len(vertices) > 1 else "Point",
                     x0 + base_e, y0 + base_n, x1 + base_e, y1 + base_n, len(vertices),
                     label, aux_a, aux_b, icon),
                ).lastrowid
                conn.executemany(
                    "INSERT INTO vertex VALUES (?, ?, ?, ?)",
                    ((feature_id, seq, east + base_e, north + base_n)
                     for seq, (east, north) in enumerate(vertices)),
                )
                counts[family] += 1
    return {"edition": edition, "sha256": sha, "bytes": size, "sublayers": len(sublayers), "features": counts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, action="append", required=True, help="DGDat input, repeat per edition")
    parser.add_argument("--output", type=Path, required=True, help="Private SQLite output path")
    args = parser.parse_args()
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".transport-", dir=output.parent) as directory:
        intermediate = Path(directory) / "transport.sqlite"
        conn = sqlite3.connect(intermediate)
        try:
            conn.executescript(SCHEMA)
            with conn:
                for path in args.source:
                    print(json.dumps(import_snapshot(conn, path), sort_keys=True), flush=True)
            if conn.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                raise ValueError("SQLite integrity check failed")
            if conn.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise ValueError("SQLite foreign key check failed")
        finally:
            conn.close()
        intermediate.replace(output)


if __name__ == "__main__":
    main()
