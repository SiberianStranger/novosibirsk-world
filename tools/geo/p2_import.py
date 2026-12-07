"""Generate the central district cells and a directed QA road graph from pinned OSM XML."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
from heapq import heappop, heappush
from itertools import count, pairwise
import json
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET

from p2_delivery import RUNTIME_ROADS, compact_pack, surface_roads


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "local/research/p2/expanded-center-2026-11-29.osm"
P1 = ROOT / "apps/web/public/world/lenin-square.json"
OUTPUT = ROOT / "apps/web/public/world/p2"
SOURCE_URL = "https://api.openstreetmap.org/api/0.6/map?bbox=82.9065,55.0214,82.9330,55.0438"
SOURCE_SHA = "5286014c0b713525efc22f6fc2e6f429ca4dfa2b1642bc19487f228ad6b91f4c"
EXTENSION_SOURCES = (
    ("extension-west.osm", "82.8890,55.0208,82.9110,55.0468", "9308ca498a1cb446d4ea5695a56f299c2312e09d8238a8f995cc03a8a4ec83fa"),
    ("extension-north.osm", "82.9055,55.0417,82.9345,55.0473", "74e56512454078a5cf30247eaabc02575e710a97ddc187a6bc33c8d21eebff03"),
    ("extension-east.osm", "82.9308,55.0208,82.9440,55.0473", "e8167d1739bc1a5e5812f91c9cb3e2bdf70be9099efd03d063b67d46c154a88c"),
    ("extension-river-approach.osm", "82.9140,55.0106,82.9490,55.0270", "dceb390ab2fdee04fcbd06f4a147d46dbadb94b6d4e79c1e0501195e4e2b15a5"),
    ("extension-river-bank.osm", "82.8970,54.9990,82.9520,55.0175", "a66c462eb988f87640aaa436ae44b2fa9b52f0f4bbe37106de0f3fd226cee6dd"),
    ("extension-north-gagarin.osm", "82.8970,55.0430,82.9365,55.0574", "95e114909f9b28fa2d462a3d3a941ea377f8b9882e288f151c046f500072941d"),
    ("extension-north-kalinina.osm", "82.8940,55.0548,82.9350,55.0683", "1896f2429d723610f701d50e3d881f1ca9e1993b0addfb9fb54ed9fedb52d068"),
    ("extension-ob-right-bank.osm", "82.8970,55.0093,82.9248,55.0236", "7652078836837b8ded2841dd71014dd30198df83a8e403d9eac68ab790c1c060"),
)
RELATION_SOURCES = (("extension-ob-water.osm", "https://api.openstreetmap.org/api/0.6/relation/7660/full",
                     "a811d97f9190e27f9bbf197a717b3d0d97f737b1ebc55734446a1379c26392f7"),)
ORIGIN = {"easting": 622720, "northing": 6099712}
SIZE = 256
BOUNDS = (-1792, -4096, 1792, 3072)
CENTRAL_BOUNDS = (-1792, -1792, 1280, 768)
PRIOR_BOUNDS = (-768, -1536, 768, 768)
LEGACY_CIRCUIT_BOUNDS = (-512, -512, 512, 512)
# These ways previously left and re-entered the playable envelope. Keep their
# published piece IDs by joining at a shared mapped vertex outside that envelope.
LEGACY_WAY_SPLITS = {
    "1068724742": "3779616307",
    "1095313376": "10030989028",
    "330248239": "3372032196",
    "562483801": "5422457325",
    "109200593": "12109631608",
    "110206995": "4073278424",
    "124087669": "1382007164",
    "313208969": "3191169749",
    "403787423": "4060987858",
    "1130692499": "10537418152",
    "94932946": "2242100717",
    "1550874967": "14105916981",
    "52784519": "3977414018",
    "120123491": "1347628809",
    "361185221": "3656943238",
    "102476834": "1183458328",
}
APPROACHES = (
    ("station", "Новосибирск-Главный", "Main railway station", "25643412", "571343901", "1037502286"),
    ("circus", "Новосибирский государственный цирк", "Novosibirsk State Circus", "25643426", "4986508634", "4455184213"),
    ("market", "Центральный рынок", "Central Market", "relation/3848544", "2928858468", "2928858411"),
    ("aura", "Аура", "Aura", "79524744", "1509413369", "1185689642"),
    ("river-station", "Речной вокзал", "Rechnoy Vokzal metro", "29187178", "903993588", "3178739753"),
    ("embankment", "Михайловская набережная", "Mikhailovskaya Embankment", "surface:relation/15811809", "9774762261", None),
)
NORTH_APPROACHES = (
    ("gagarinskaya", "Гагаринская", "Gagarinskaya exit 4", "node/368183730", "1495646346", "3998716683"),
    ("kalinina", "Площадь Калинина", "Kalinina Square", "road:way/309970150", "672744856", "3153230064"),
)
BANK_APPROACHES = (
    ("nevsky-cathedral", "Собор Александра Невского", "Alexander Nevsky Cathedral", "29412252", "1081976022", None),
    ("gorodskoye-nachalo", "Парк «Городское начало»", "Gorodskoye Nachalo Park", "surface:way/309692903", "3150258979", None),
)
ROAD_WIDTH = {
    "primary": 9.6, "secondary": 7, "tertiary": 6, "unclassified": 5.5,
    "residential": 5, "living_street": 4, "service": 3.6,
    "primary_link": 4.5, "secondary_link": 4, "tertiary_link": 4,
}
PATH_WIDTH = {"pedestrian": 4, "footway": 2.2, "path": 1.6, "steps": 2, "cycleway": 2.4}
CORNER_IDS = ("279698317", "277645451", "277750596", "277932732")
PARKING_WAY = "25657567"


def write_json(path, data):
    with path.open("w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))
        file.write("\n")


def tags(element):
    return {tag.get("k"): tag.get("v") for tag in element.findall("tag")}


def project(lon, lat):
    # EPSG:32644, WGS 84, sixth-order Transverse Mercator around 81 E.
    a = 6378137.0
    e2 = 0.0066943799901413165
    ep2 = e2 / (1 - e2)
    phi = math.radians(lat)
    s, c = math.sin(phi), math.cos(phi)
    nu = a / math.sqrt(1 - e2 * s * s)
    t, cc, aa = math.tan(phi) ** 2, ep2 * c * c, c * math.radians(lon - 81)
    m = a * (
        (1 - e2 / 4 - 3 * e2**2 / 64 - 5 * e2**3 / 256) * phi
        - (3 * e2 / 8 + 3 * e2**2 / 32 + 45 * e2**3 / 1024) * math.sin(2 * phi)
        + (15 * e2**2 / 256 + 45 * e2**3 / 1024) * math.sin(4 * phi)
        - 35 * e2**3 / 3072 * math.sin(6 * phi)
    )
    e = 500000 + 0.9996 * nu * (
        aa + (1 - t + cc) * aa**3 / 6 + (5 - 18 * t + t*t + 72 * cc - 58 * ep2) * aa**5 / 120
    )
    n = 0.9996 * (
        m + nu * math.tan(phi) * (
            aa*aa / 2 + (5 - t + 9 * cc + 4 * cc*cc) * aa**4 / 24
            + (61 - 58*t + t*t + 600*cc - 330*ep2) * aa**6 / 720
        )
    )
    return round(e - ORIGIN["easting"], 2), round(ORIGIN["northing"] - n, 2)


def read_osm(source, tables=None):
    nodes, tagged_nodes, ways, relations = tables if tables is not None else ({}, {}, {}, {})
    rows = Counter()
    latest = ""
    iterator = ET.iterparse(source, events=("start", "end"))
    _, root = next(iterator)
    if root.tag != "osm" or "openstreetmap.org/copyright" not in root.get("attribution", ""):
        raise ValueError("Expected an attributed OpenStreetMap API snapshot")
    def add(table, identifier, row):
        if table.setdefault(identifier, row) != row:
            raise ValueError(f"OSM input disagreement for {identifier} in {source.name}")
    for action, el in iterator:
        if action != "end" or el.tag not in {"bounds", "node", "way", "relation"}:
            continue
        rows[el.tag] += 1
        latest = max(latest, el.get("timestamp", ""))
        identifier = el.get("id")
        if el.tag == "node":
            point = project(float(el.get("lon")), float(el.get("lat")))
            add(nodes, identifier, point)
            if len(el):
                add(tagged_nodes, identifier, tags(el))
        elif el.tag == "way":
            add(ways, identifier, ([nd.get("ref") for nd in el.findall("nd")], tags(el)))
        elif el.tag == "relation":
            relation_tags = tags(el)
            if relation_tags.get("type") in {"multipolygon", "restriction"}:
                add(relations, identifier, (
                    [(m.get("type"), m.get("ref"), m.get("role")) for m in el.findall("member")],
                    relation_tags,
                ))
        root.clear()
    return nodes, tagged_nodes, ways, relations, dict(rows), latest


def read_snapshot_set(source):
    tables = ({}, {}, {}, {})
    latest = ""
    inputs = []
    source_set = [(source, SOURCE_URL, SOURCE_SHA)]
    for name, bbox_text, expected in EXTENSION_SOURCES:
        source_set.append((source.parent / name, f"https://api.openstreetmap.org/api/0.6/map?bbox={bbox_text}", expected))
    for name, url, expected in RELATION_SOURCES:
        source_set.append((source.parent / name, url, expected))
    for path, url, expected in source_set:
        with path.open("rb") as file:
            sha = hashlib.file_digest(file, "sha256").hexdigest()
        if sha != expected:
            raise ValueError(f"Expected {path.name} SHA-256 {expected}, got {sha}")
        *_, counts, timestamp = read_osm(path, tables)
        latest = max(latest, timestamp)
        inputs.append({"file": path.name, "url": url, "sha256": sha, "counts": counts})
    source_sha = hashlib.sha256("\n".join(item["sha256"] for item in inputs).encode("ascii")).hexdigest()
    return *tables, inputs, source_sha, latest


def bbox(points):
    return min(x[0] for x in points), min(x[1] for x in points), max(x[0] for x in points), max(x[1] for x in points)


def box_record(bounds):
    return dict(zip(("minX", "minZ", "maxX", "maxZ"), bounds))


def overlap(a, b):
    return a[0] <= b[2] and a[2] >= b[0] and a[1] <= b[3] and a[3] >= b[1]


def bounded(p, bounds, margin=0):
    min_x, min_z, max_x, max_z = bounds
    return min_x + margin <= p[0] <= max_x - margin and min_z + margin <= p[1] <= max_z - margin


def cell_at(p):
    return math.floor(p[0] / SIZE), math.floor(p[1] / SIZE)


def cell_id(pair):
    return f"c{pair[0]}_{pair[1]}"


def cell_indexes(bounds):
    min_x, min_z, max_x, max_z = bounds
    return ((ix, iz) for ix in range(min_x // SIZE, max_x // SIZE)
            for iz in range(min_z // SIZE, max_z // SIZE))


def cell_file(ix, iz):
    if iz < CENTRAL_BOUNDS[1] // SIZE:
        return f"packs/north-{'kalinina' if iz < -12 else 'gagarin'}.json"
    if iz >= 3 or ix >= 5:
        return f"packs/river-{'bank' if iz >= 7 else 'approach'}.json"
    if bounded(((ix + 0.5) * SIZE, (iz + 0.5) * SIZE), PRIOR_BOUNDS):
        return f"cells/{cell_id((ix, iz))}.json"
    if ix < PRIOR_BOUNDS[0] // SIZE:
        return f"packs/west-{'north' if iz < -2 else 'south'}.json"
    return f"packs/{'east' if ix >= PRIOR_BOUNDS[2] // SIZE else 'north'}.json"


def playable_cells():
    regions = (
        CENTRAL_BOUNDS, (1280, 256, 1792, 768),
        (256, 768, 1792, 3072), (-256, 768, 256, 1536),
        (-1024, -4096, 768, -1792),
        # Fabrichnaya Street, the port and the western side of Gorodskoye Nachalo park.
        (-1280, 768, -256, 1024), (-1024, 1024, -256, 1280),
        (-768, 1280, -256, 1536), (-256, 1536, 256, 1792), (0, 1792, 256, 2048),
    )
    return tuple(sorted({cell for region in regions for cell in cell_indexes(region)}))


def polygon_contains(p, ring):
    x, z = p
    inside = False
    for a, b in pairwise(ring):
        if (a[1] > z) != (b[1] > z) and x < (b[0]-a[0]) * (z-a[1]) / (b[1]-a[1]) + a[0]:
            inside = not inside
    return inside


def ring_area(ring):
    return sum(ax*bz-bx*az for (ax, az), (bx, bz) in pairwise(ring)) / 2


def orient(ring, outside=True):
    return ring if (ring_area(ring) > 0) == outside else list(reversed(ring))


def assemble_rings(members, ways, nodes):
    pending = [ways[identifier][0][:] for identifier in members if identifier in ways and len(ways[identifier][0]) >= 2]
    if len(pending) != len(members):
        return None
    rings = []
    while pending:
        path = pending.pop(0)
        while path[0] != path[-1]:
            match = next((i for i, item in enumerate(pending) if path[-1] in (item[0], item[-1])), None)
            if match is None:
                break
            item = pending.pop(match)
            path.extend((item if path[-1] == item[0] else item[::-1])[1:])
        if path[0] != path[-1] or len(path) < 4 or any(node not in nodes for node in path):
            return None
        ring = [nodes[i] for i in path]
        if abs(ring_area(ring)) > 0.25:
            rings.append(ring)
    return rings


def number(value):
    if value and re.fullmatch(r"\s*\d+(?:\.\d+)?\s*m?\s*", value):
        return float(value.strip().removesuffix("m").strip())
    return None


def ground(t):
    return (
        t.get("location") != "underground" and t.get("tunnel", "no") == "no"
        and "indoor" not in t and not t.get("layer", "").startswith("-")
    )


def building_type(t):
    return t.get("building:part") or (t.get("building") if t.get("building") != "no" else None)


def surface_type(t):
    if t.get("historic") == "memorial":
        return "memorial"
    if t.get("leisure") in {"park", "garden"}:
        return "park"
    if t.get("natural") in {"wood", "tree_row"} or t.get("landuse") == "forest":
        return "wood"
    if t.get("landuse") in {"grass", "meadow", "village_green"} or t.get("landcover") == "grass":
        return "grass"
    if t.get("natural") == "water" or "water" in t:
        return "water"
    if t.get("highway") in {"pedestrian", "footway"} or t.get("area:highway") in {"pedestrian", "footway"}:
        return "paving" if t.get("area") == "yes" or "area:highway" in t or t.get("type") == "multipolygon" else None
    if t.get("amenity") == "parking" and t.get("parking") != "underground":
        return "parking"
    if t.get("landuse") == "flowerbed":
        return "flowerbed"
    return None


def record(identifier, kind, t):
    result = {"id": identifier, "kind": kind}
    result.update({key: t[key] for key in ("name", "surface", "access", "oneway", "service", "parking", "footway") if key in t})
    if re.fullmatch(r"-?\d+", t.get("layer", "")):
        result["layer"] = int(t["layer"])
    return result


def building_record(identifier, kind, t, rings, corroborated=None):
    result = record(identifier, kind, t)
    height = number(t.get("height"))
    levels = number(t.get("building:levels"))
    source = "osm-height"
    if not height:
        if levels:
            source = "osm-levels-estimate"
            height = levels * 3.2
        elif corroborated and corroborated.get("height"):
            source = corroborated.get("heightSource", "corroborated-storey-estimate")
            height = float(corroborated["height"])
            if levels is None and corroborated.get("levels"):
                levels = corroborated["levels"]
        else:
            source = "default-estimate"
            height = 3.4 if kind in {"garage", "garages", "service", "shed"} else 8
    base = number(t.get("min_height"))
    if base is None:
        base = (number(t.get("building:min_level")) or 0) * 3.2
    result.update(rings=rings, height=round(height, 2), levels=levels, baseHeight=round(min(base, height-0.1), 2), heightSource=source)
    if t.get("building:part") not in (None, "no"):
        result["part"] = True
    for osm_key, out_key in (
        ("roof:shape", "roofShape"),
        ("building:colour", "buildingColour"),
        ("building:material", "buildingMaterial"),
        ("start_date", "startDate"),
    ):
        if osm_key in t:
            result[out_key] = t[osm_key]
    series = t.get("building:series") or (corroborated or {}).get("seriesGroup")
    if series:
        result["seriesGroup"] = series
    return result


def line_width(kind, t):
    explicit = number(t.get("width"))
    lanes = number(t.get("lanes"))
    return (
        explicit or (lanes*3.2 if lanes and kind in ROAD_WIDTH else ROAD_WIDTH.get(kind, PATH_WIDTH.get(kind))),
        "osm-width" if explicit else "osm-lanes-estimate" if lanes and kind in ROAD_WIDTH else "class-estimate",
    )


def segment_inside_world(a, b, bounds):
    dx, dz = b[0]-a[0], b[1]-a[1]
    min_x, min_z, max_x, max_z = bounds
    lo, hi = 0.0, 1.0
    for p, q in ((-dx, a[0]-min_x), (dx, max_x-a[0]), (-dz, a[1]-min_z), (dz, max_z-a[1])):
        if p == 0:
            if q < 0:
                return None
        elif p < 0:
            lo = max(lo, q/p)
        else:
            hi = min(hi, q/p)
    if lo >= hi:
        return None
    return tuple((round(a[0]+dx*t, 2), round(a[1]+dz*t, 2)) for t in (lo, hi))


def clip_line(points, bounds):
    parts = []
    for a, b in pairwise(points):
        clipped = segment_inside_world(a, b, bounds)
        if clipped is None or clipped[0] == clipped[1]:
            continue
        a, b = clipped
        if parts and parts[-1][-1] == a:
            parts[-1].append(b)
        else:
            parts.append([a, b])
    return parts


def clip_ring(ring, bounds):
    result = ring[:-1]
    for axis, limit, keep_greater in ((0,bounds[0],True),(0,bounds[2],False),
                                      (1,bounds[1],True),(1,bounds[3],False)):
        source, result = result, []
        if not source:
            break

        def inside(point):
            return point[axis] >= limit if keep_greater else point[axis] <= limit

        for a,b in pairwise([source[-1],*source]):
            if inside(a) != inside(b):
                ratio=(limit-a[axis])/(b[axis]-a[axis])
                result.append(tuple(round(value,2) for value in along(a,b,ratio)))
            if inside(b):
                result.append(b)
    return [*result,result[0]] if len(result)>=3 else []


def osm_geometry(nodes, ways, relations, bounds, way_splits=None, corroborated=None):
    result = {key: [] for key in ("buildings", "surfaces", "roads", "paths", "points")}
    omitted = Counter()
    claimed = set()
    corroborated = corroborated or {}

    def line_midpoint(part):
        if len(part) == 2:
            return (round((part[0][0] + part[1][0]) / 2, 2), round((part[0][1] + part[1][1]) / 2, 2))
        return tuple(part[len(part) // 2])

    def append_polygon(identifier, t, outer, holes):
        river = t.get("water") == "river"
        if river:
            outer = clip_ring(outer,bounds)
            holes = [clipped for hole in holes if (clipped:=clip_ring(hole,bounds))]
        if len(outer) < 4 or abs(ring_area(outer)) < 0.25 or not overlap(bbox(outer), bounds):
            return
        kind = building_type(t)
        rings = [orient(outer), *(orient(hole, False) for hole in holes)]
        if kind:
            base_id = identifier.split(":", 1)[0]
            result["buildings"].append(building_record(identifier, kind, t, rings, corroborated.get(identifier) or corroborated.get(base_id)))
        elif surface_type(t):
            row={**record(identifier, surface_type(t), t), "rings": rings}
            if river:
                row["water"]="river"
            result["surfaces"].append(row)

    for identifier, (members, t) in relations.items():
        kind = building_type(t) or surface_type(t)
        if t.get("type") != "multipolygon" or not kind or not ground(t):
            continue
        outer = [ref for typ, ref, role in members if typ == "way" and role in {"outer", ""}]
        inner = [ref for typ, ref, role in members if typ == "way" and role == "inner"]
        shells, holes = assemble_rings(outer, ways, nodes), assemble_rings(inner, ways, nodes)
        if not shells or holes is None:
            omitted["incomplete_multipolygons"] += 1
            continue
        for i, shell in enumerate(shells):
            suffix = f":{i+1}" if len(shells) > 1 else ""
            append_polygon(f"relation/{identifier}{suffix}", t, shell, [hole for hole in holes if polygon_contains(hole[0], shell)])
        for member in outer:
            mt = ways[member][1]
            if (building_type(mt) if building_type(t) else surface_type(mt)) == kind:
                claimed.add(member)

    for identifier, (refs, t) in ways.items():
        if not ground(t) or len(refs) < 2:
            continue
        is_barrier_line = t.get("barrier") in {"fence", "wall", "retaining_wall", "hedge"}
        is_tree_row = t.get("natural") == "tree_row" and refs[0] != refs[-1]
        if not (building_type(t) or surface_type(t) or t.get("highway") in ROAD_WIDTH or t.get("highway") in PATH_WIDTH or is_barrier_line or is_tree_row):
            continue
        if any(ref not in nodes for ref in refs):
            omitted["incomplete_render_ways"] += 1
            continue
        points = [nodes[ref] for ref in refs]
        feature_id = f"way/{identifier}"
        emitted_poly = False
        if refs[0] == refs[-1] and identifier not in claimed and (building_type(t) or surface_type(t)):
            append_polygon(feature_id, t, points, [])
            emitted_poly = True
        kind = t.get("highway")
        if t.get("area") != "yes" and (kind in ROAD_WIDTH or kind in PATH_WIDTH):
            split = (way_splits or {}).get(identifier)
            if split:
                offset = refs.index(split)
                parts = [*clip_line(points[:offset + 1], bounds), *clip_line(points[offset:], bounds)]
            else:
                parts = clip_line(points, bounds)
            for i, part in enumerate(parts):
                suffix = f":{i+1}" if len(parts)>1 else ""
                width, width_source = line_width(kind, t)
                row = record(feature_id+suffix, kind, t)
                row.update(osmId=feature_id, points=part, width=round(width, 2), widthSource=width_source)
                row.update({key: t[key] for key in ("lanes", "lanes:forward", "lanes:backward", "maxspeed", "junction", "lit") if key in t})
                if "bridge" in t and t["bridge"] != "no":
                    row["bridge"] = True
                result["roads" if kind in ROAD_WIDTH else "paths"].append(row)
        elif not emitted_poly and (is_barrier_line or is_tree_row):
            parts = clip_line(points, bounds)
            for i, part in enumerate(parts):
                suffix = f":{i+1}" if len(parts) > 1 else ""
                if is_tree_row:
                    result["points"].append({"id": feature_id + suffix, "kind": "tree_row", "position": line_midpoint(part), "points": part})
                else:
                    result["points"].append({"id": feature_id + suffix, "kind": "barrier", "barrier": t["barrier"], "position": line_midpoint(part), "points": part})
    return result, dict(omitted)


def memberships(feature, key, cells):
    if key == "points":
        index = cell_at(feature["position"])
        return [index] if index in cells else []
    if key in {"roads", "paths"}:
        bounds = bbox(feature["points"])
        width = feature["width"]/2
        bounds = bounds[0]-width, bounds[1]-width, bounds[2]+width, bounds[3]+width
    else:
        bounds = bbox(feature["rings"][0])
    return [index for index, cell in cells.items() if overlap(bounds, cell["bounds"])]


def along(p, q, t):
    return tuple(p[i] + (q[i]-p[i])*t for i in range(2))


def traversed_cells(points):
    previous = None
    for a, b in pairwise(points):
        cuts = {0.0, 1.0}
        for axis in range(2):
            if a[axis] != b[axis]:
                low = math.floor(min(a[axis], b[axis]) / SIZE)
                high = math.ceil(max(a[axis], b[axis]) / SIZE)
                for edge in range(low + 1, high):
                    seam = edge * SIZE
                    t = (seam-a[axis]) / (b[axis]-a[axis])
                    if 0 < t < 1:
                        cuts.add(t)
        for start, end in pairwise(sorted(cuts)):
            current = cell_at(along(a,b,(start+end)/2))
            point = tuple(round(v, 2) for v in along(a,b,start))
            if previous != current:
                yield previous, current, point
            previous = current


def get_directions(t):
    value = t.get("oneway", "yes" if t.get("junction") == "roundabout" else "no")
    return {-1} if value == "-1" else {1} if value in {"yes", "1", "true"} else {-1, 1} if value in {"no", "0", "false"} else set()


def add_portals(cells, features):
    total = 0
    for key in ("roads", "paths"):
        for item in features[key]:
            last = Counter()
            allowed = get_directions(item) if key == "roads" else {-1, 1}
            for old, new, point in traversed_cells(item["points"]):
                if old not in cells or new not in cells:
                    continue
                transitions = [old, new]
                if sum(abs(x-y) for x,y in zip(old,new)) > 1:
                    middle = next((side for side in ((old[0],new[1]),(new[0],old[1])) if side in cells),None)
                    if middle is None:
                        continue
                    transitions.insert(1,middle)
                for left,right in pairwise(transitions):
                    common = "-".join(sorted((cell_id(left), cell_id(right))))
                    last[common] += 1
                    portal_id = f"{item['id']}@{common}:{last[common]}"
                    common_data = {"id":portal_id, "kind":key[:-1], "position":point, "wayId":item["osmId"]}
                    cells[left]["portals"].append({**common_data, "peer":cell_id(right), "allowsExit":1 in allowed})
                    cells[right]["portals"].append({**common_data, "peer":cell_id(left), "allowsExit":-1 in allowed})
                    total += 1
    return total


def vehicular(t):
    access = next((t[key] for key in ("motorcar", "motor_vehicle", "vehicle", "access") if key in t), "yes")
    return (
        access in {"yes", "permissive", "designated"} and ground(t) and "highway" in t
        and t["highway"] in ROAD_WIDTH and t.get("area") != "yes"
        and t.get("service") not in {"parking_aisle","driveway","drive-through"}
        and t.get("service") != "emergency_access"
    )


def road_graph(nodes, tagged_nodes, ways, relations, bounds, coverage=None):
    connections = defaultdict(list)
    edges = {}
    restrictions = defaultdict(list)
    complex_restrictions = []
    closed_gates = {
        node for node,t in tagged_nodes.items()
        if t.get("barrier") in {"gate","lift_gate","swing_gate","bollard","bus_trap"}
        and next((t[key] for key in ("motorcar","motor_vehicle","vehicle","access") if key in t), None)
            not in {"yes","permissive","designated"}
    }
    for identifier, (members, t) in relations.items():
        if t.get("type") != "restriction":
            continue
        value = t.get("restriction:motorcar", t.get("restriction:motor_vehicle", t.get("restriction")))
        if not value or "motorcar" in t.get("except", "") or "motor_vehicle" in t.get("except", ""):
            continue
        via = [(kind, ref) for kind,ref,role in members if role=="via"]
        from_ids = [ref for kind,ref,role in members if kind=="way" and role=="from"]
        to_ids = [ref for kind,ref,role in members if kind=="way" and role=="to"]
        if len(via)==1 and via[0][0]=="node":
            for source in from_ids:
                restrictions[(via[0][1],source)].append((value, set(to_ids)))
        elif via and all(kind=="way" for kind,_ in via):
            complex_restrictions.append((identifier,value,from_ids,[ref for _,ref in via],to_ids))
    for identifier, (refs, t) in ways.items():
        if not vehicular(t):
            continue
        width, source = line_width(t["highway"], t)
        directions = sorted(get_directions(t))
        for offset,(src,dst) in enumerate(pairwise(refs)):
            if src not in nodes or dst not in nodes or not bounded(nodes[src],bounds,1) or not bounded(nodes[dst],bounds,1):
                continue
            if coverage is not None and (cell_at(nodes[src]) not in coverage or cell_at(nodes[dst]) not in coverage or
                    any(cell not in coverage for _,cell,_ in traversed_cells((nodes[src],nodes[dst])))):
                continue
            if src in closed_gates or dst in closed_gates:
                continue
            length = math.dist(nodes[src],nodes[dst])
            if length<0.05:
                continue
            for direction in directions:
                a,b = (src,dst) if direction==1 else (dst,src)
                identifier_edge = f"{identifier}/{offset}/{direction}"
                full_width = len(directions) == 1
                lateral_offset = max(0, width/2-1.6) if full_width else min(width/4,1.6)
                p,q = nodes[a],nodes[b]
                dx,dz = (q[0]-p[0])/length,(q[1]-p[1])/length
                lane = [(round(x-dz*lateral_offset,2), round(z+dx*lateral_offset,2)) for x,z in (p,q)]
                row={"id":identifier_edge, "from":a,"to":b,"wayId":f"way/{identifier}", "name":t.get("name"),
                     "length":round(length,2),"width":round(width,2),"widthSource":source,
                     "direction":direction,"oneway":full_width,"points":[p,q],"rightLanePoints":lane}
                if (limit := number(t.get("maxspeed"))) is not None:
                    row["postedSpeedKph"] = limit
                connections[a].append((b, identifier, identifier_edge, length))
                edges[identifier_edge]=row
    signal_nodes={node:nodes[node] for node,t in tagged_nodes.items() if t.get("highway")=="traffic_signals" and bounded(nodes[node],bounds)}
    return connections, edges, restrictions, complex_restrictions, signal_nodes


def turn_allowed(restrictions, node, previous_way, next_way, reverse):
    for kind, destinations in restrictions.get((node, previous_way), ()):
        if kind.startswith("only_") and next_way not in destinations:
            return False
        if kind.startswith("no_") and next_way in destinations:
            if kind != "no_u_turn" or reverse or next_way != previous_way:
                return False
    return True


def drive_leg(graph, restrictions, source, target, incoming=None, finish_edge=None):
    queue = []
    id_sequence = count()
    start = (source, incoming[0], incoming[1]) if incoming else (source,None,None)
    heappush(queue,(0,next(id_sequence),start))
    distances = {start:0}
    came_from = {}
    while queue:
        distance, _, state=heappop(queue)
        if distance != distances[state]:
            continue
        node, previous_way, previous_node=state
        closes_loop = not finish_edge or (
            previous_node != finish_edge["to"]
            and turn_allowed(restrictions, node, previous_way, finish_edge["wayId"].split("/")[-1], False)
        )
        if node==target and closes_loop:
            path=[]
            while state!=start:
                state, edge=came_from[state]
                path.append(edge)
            return path[::-1], (previous_way,previous_node)
        for next_node,way,edge,length in graph.get(node,()):
            if previous_node==next_node or not turn_allowed(restrictions,node,previous_way,way,previous_node==next_node):
                continue
            # Retain named public roads for predictable QA instead of tracing courtyards.
            state_next=(next_node,way,node)
            candidate=distance+length
            if candidate<distances.get(state_next,math.inf):
                distances[state_next]=candidate
                came_from[state_next]=(state,edge)
                heappush(queue,(candidate,next(id_sequence),state_next))
    raise ValueError(f"No public-road path from {source} to {target} inside P2")


def intersecting_way_restriction(route, restrictions):
    names=[edge["wayId"].split("/")[-1] for edge in route]
    condensed=[name for i,name in enumerate(names) if not i or names[i-1]!=name]
    matched=[]
    for identifier, kind, sources, via, destinations in restrictions:
        for i in range(len(condensed)-len(via)-1):
            if condensed[i] not in sources or condensed[i+1:i+1+len(via)]!=via:
                continue
            inside_destinations=condensed[i+1+len(via)] in destinations
            if (kind.startswith("no_") and inside_destinations) or (kind.startswith("only_") and not inside_destinations):
                matched.append(identifier)
    return matched


def driving_routes(graph, edges, restrictions, complex_restrictions):
    routes={}
    for name,anchors in (("around",CORNER_IDS),("return",(CORNER_IDS[0],*reversed(CORNER_IDS[1:])))):
        all_edges=[]
        incoming=None
        for a,b in pairwise((*anchors,anchors[0])):
            finish_edge=edges[all_edges[0]] if b==anchors[0] else None
            leg,incoming=drive_leg(graph,restrictions,a,b,incoming,finish_edge)
            all_edges.extend(leg)
        road=[edges[e] for e in all_edges]
        if road[-1]["to"]!=road[0]["from"] or not turn_allowed(
            restrictions, road[-1]["to"], road[-1]["wayId"].split("/")[-1], road[0]["wayId"].split("/")[-1],
            road[-1]["from"]==road[0]["to"],
        ):
            raise ValueError(f"Closing turn rejected for {name}")
        if conflict:=intersecting_way_restriction([*road,*road],complex_restrictions):
            raise ValueError(f"{name} violates complex restrictions {conflict}")
        path=[road[0]["points"][0],*(edge["points"][1] for edge in road)]
        cell_trace=[cell_id(cell) for _,cell,_ in traversed_cells(path)]
        if len(set(cell_trace))<4:
            raise ValueError(f"{name} only traverses {len(set(cell_trace))} P2 cells")
        streets=[edge["name"] for edge in road if edge["name"]]
        sequence=[street for i,street in enumerate(streets) if i==0 or street!=streets[i-1]]
        routes[name]={"orderedEdgeIds":all_edges,"anchorNodeIds":anchors,"centerline":path,"streetSequence":sequence,
                      "cells":cell_trace,"distanceM":round(sum(e["length"] for e in road),2)}
    if routes["around"]["orderedEdgeIds"] == routes["return"]["orderedEdgeIds"]:
        raise ValueError("The two road loops must follow different lane directions")
    return routes


def point_segment_distance(p, a, b):
    dx,dz=b[0]-a[0],b[1]-a[1]
    extent=dx*dx+dz*dz
    gain=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/extent)) if extent else 0
    return math.dist(p,(a[0]+dx*gain,a[1]+dz*gain))


def destination_route(graph, edges, restrictions, complex_restrictions, approaches=APPROACHES):
    waypoint_nodes = (CORNER_IDS[0], *(approach[-1] for approach in approaches if approach[-1]))
    ordered = []
    incoming = None
    for start, finish in pairwise(waypoint_nodes):
        leg, incoming = drive_leg(graph, restrictions, start, finish, incoming)
        ordered.extend(leg)
    edge_rows = [edges[identifier] for identifier in ordered]
    if conflict := intersecting_way_restriction(edge_rows, complex_restrictions):
        raise ValueError(f"Destination route violates via-way restrictions {conflict}")
    line = [edge_rows[0]["points"][0], *(row["points"][1] for row in edge_rows)]
    return {"waypointNodeIds": waypoint_nodes, "orderedEdgeIds": ordered, "centerline": line,
            "cells": [cell_id(cell) for _,cell,_ in traversed_cells(line)],
            "distanceM": round(sum(edge["length"] for edge in edge_rows),2)}


def destination_records(nodes):
    for key,ru,en,source,foot,road in (*APPROACHES,*NORTH_APPROACHES,*BANK_APPROACHES):
        row={"id":key,"ru":ru,"en":en,"position":nodes[foot],"footNodeId":f"node/{foot}"}
        if source.startswith("surface:"):
            row["surfaceId"]=source.removeprefix("surface:")
        elif source.startswith("road:"):
            row["streetId"]=source.removeprefix("road:")
        elif source.startswith("node/"):
            row["entranceId"]=source
        else:
            row["buildingId"]=source if "/" in source else f"way/{source}"
        if road:
            row["roadNodeId"]=road
        yield row


def parking_pose(features, spawn):
    site=next(row for row in features["surfaces"] if row["id"]==f"way/{PARKING_WAY}")
    if site.get("access")!="yes":
        raise ValueError("Starter parking is no longer explicitly public in OSM")
    ring = site["rings"][0]
    west,south,east,north=bbox(ring)
    through = [row for row in features["roads"] if row["kind"] not in {"service","living_street"} and overlap(
        bbox(row["points"]), (west-20,south-20,east+20,north+20),
    )]
    walls = [row["rings"][0] for row in features["buildings"] if overlap(bbox(row["rings"][0]),(west-5,south-5,east+5,north+5))]
    candidates=[]
    for x in range(math.ceil(west),math.floor(east)+1):
        for z in range(math.ceil(south),math.floor(north)+1):
            p=(x,z)
            if not polygon_contains(p,ring) or any(polygon_contains(p,wall) for wall in walls):
                continue
            setback=min(point_segment_distance(p,a,b) for a,b in pairwise(ring))
            road_clearance=min(
                (point_segment_distance(p,a,b)-road["width"]/2 for road in through for a,b in pairwise(road["points"])),
                default=50,
            )
            wall_clearance=min((point_segment_distance(p,a,b) for wall in walls for a,b in pairwise(wall)),default=50)
            if min(setback,road_clearance,wall_clearance)>=2.45:
                candidates.append((math.dist(p,spawn),p,setback,road_clearance,wall_clearance))
    if not candidates:
        raise ValueError("No dwelling-safe model footprint fits inside the parking polygon")
    distance,position,setback,road_clearance,wall_clearance=min(candidates)
    a,b = max(pairwise(ring),key=lambda pair:math.dist(*pair))
    bearing=math.degrees(math.atan2(b[0]-a[0],a[1]-b[1]))%360
    return {"id":"starter-car","position":position,"headingDeg":round(bearing,1),"surfaceId":site["id"],
            "walkFromSpawnM":round(distance,2),"parkingEdgeDistanceM":round(setback,2),
            "roadEdgeDistanceM":round(road_clearance,2),"buildingEdgeDistanceAtLeastM":round(wall_clearance,2),
            "drivewayVerified":False,"provenance":"mapped parking polygon with estimated stall pose"}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,default=SOURCE)
    parser.add_argument("--output",type=Path,default=OUTPUT)
    parser.add_argument("--corroborated",type=Path,default=None,help="Optional corroborated height/series lookup JSON")
    args=parser.parse_args()
    p1=json.loads(P1.read_bytes())
    if p1["crs"]!="EPSG:32644" or p1["origin"]!=ORIGIN:
        raise ValueError("P1 origin changed")
    corroborated=json.loads(args.corroborated.read_bytes()) if args.corroborated else None
    nodes,tagged_nodes,ways,relations,inputs,source_sha,latest=read_snapshot_set(args.source)
    features,omitted=osm_geometry(nodes,ways,relations,BOUNDS,LEGACY_WAY_SPLITS,corroborated)
    cells={}
    for ix,iz in playable_cells():
        cells[ix,iz]={"bounds":(ix*SIZE,iz*SIZE,(ix+1)*SIZE,(iz+1)*SIZE),"portals":[],
                      **{name:[] for name in features}}
    for identifier,t in tagged_nodes.items():
        if cell_at(nodes[identifier]) not in cells:
            continue
        pos=nodes[identifier]
        if t.get("natural")=="tree":
            features["points"].append({"id":f"node/{identifier}","kind":"tree","position":pos})
        elif t.get("highway")=="crossing":
            row={"id":f"node/{identifier}","kind":"crossing","position":pos}
            if "crossing" in t:
                row["crossing"]=t["crossing"]
            features["points"].append(row)
        elif "entrance" in t and t["entrance"]!="no":
            features["points"].append({"id":f"node/{identifier}","kind":"entrance","entrance":t["entrance"],"position":pos})
        elif t.get("amenity")=="bench":
            features["points"].append({"id":f"node/{identifier}","kind":"bench","position":pos})
        elif t.get("barrier") in {"gate","lift_gate","swing_gate","wicket_gate","bollard","block","chain"}:
            row={"id":f"node/{identifier}","kind":"barrier","barrier":t["barrier"],"position":pos}
            if "access" in t:
                row["access"]=t["access"]
            features["points"].append(row)
    expanded_graph,edges,restrictions,expanded_restrictions,signals=road_graph(nodes,tagged_nodes,ways,relations,BOUNDS,cells)
    graph,circuit_edges,circuit_restrictions,complex_restrictions,_=road_graph(
        nodes,tagged_nodes,ways,relations,LEGACY_CIRCUIT_BOUNDS,
    )
    routes=driving_routes(graph,circuit_edges,circuit_restrictions,complex_restrictions)
    connectors=destination_route(expanded_graph,edges,restrictions,expanded_restrictions)
    north_route=destination_route(expanded_graph,edges,restrictions,expanded_restrictions,NORTH_APPROACHES)
    del graph,circuit_edges,circuit_restrictions,complex_restrictions,expanded_graph,expanded_restrictions
    parking=parking_pose(features,p1["spawn"]["position"])
    for key, rows in features.items():
        included = []
        for row in rows:
            members=memberships(row,key,cells)
            for index in members:
                cells[index][key].append(row)
            if members:
                included.append(row)
        features[key]=included
    pairs=add_portals(cells,features)
    if not bounded(p1["landmarks"]["monument"]["position"],BOUNDS,250):
        raise ValueError("The 250 m memorial radius is not fully covered")

    cell_manifest=[]
    outputs={}
    for (ix,iz),cell in cells.items():
        identifier=cell_id((ix,iz))
        neighbors=[cell_id(pt) for pt in ((ix-1,iz),(ix+1,iz),(ix,iz-1),(ix,iz+1)) if pt in cells]
        url=cell_file(ix,iz)
        counts={key:len(cell[key]) for key in features}
        cell_manifest.append({"id":identifier,"ix":ix,"iz":iz,"bounds":box_record(cell["bounds"]),
                              "url":url,"neighbors":neighbors,"featureCounts":counts,"portalCount":len(cell["portals"])})
        payload={"schemaVersion":1,"id":identifier,**cell,"bounds":box_record(cell["bounds"])}
        if url.startswith("packs/"):
            outputs.setdefault(url,{"schemaVersion":1,"cells":{}})["cells"][identifier]=payload
        else:
            outputs[url]=payload

    landmark_tree={
        "core": [{"key":key, **value, "partial":False} for key,value in p1["landmarks"].items()],
        "surroundings": [],
    }
    for key in ("buildings","surfaces"):
        for row in features[key]:
            if "name" not in row or row["id"] in {"way/25642973","way/1254292477"}:
                continue
            bor=bbox(row["rings"][0])
            partial=any(not bounded(p,BOUNDS) for p in row["rings"][0])
            landmark_tree["surroundings"].append({"id":row["id"],"label":row["name"],"kind":row["kind"],
                                                   "partial":partial,"bounds":box_record(bor)})
    named_restrictions=[{"via":via,"from":f"way/{origin}","kind":kind,"to":[f"way/{id}" for id in sorted(destinations)]}
                        for (via,origin),rules in restrictions.items() if via in nodes and bounded(nodes[via],BOUNDS)
                        for kind,destinations in rules]
    outputs["driving.json"]={"schemaVersion":1,"trafficSide":"right","widthsAreEstimates":True,"edges":list(edges.values()),
                             "nodes":{node:nodes[node] for node in sorted(set(e["from"] for e in edges.values()) | set(e["to"] for e in edges.values()))},
                             "restrictions":named_restrictions,"signals":signals,"routes":routes,"starterCar":parking,
                             "destinationRoute":connectors,"northRoute":north_route}
    outputs[RUNTIME_ROADS]=surface_roads(outputs["driving.json"],source_sha)
    manifest={
        "schemaVersion":1,"id":"lenin-square-p2","crs":"EPSG:32644","origin":ORIGIN,
        "bounds":box_record(BOUNDS),"cellSize":SIZE,"spawn":p1["spawn"],"landmarks":p1["landmarks"],
        "cellCoverage":"connected-mask",
        "ground":{"height":0,"heightSource":"flat-p2-placeholder"},
        "source":{"name":"OpenStreetMap contributors","url":SOURCE_URL,"sha256":source_sha,
                  "latestElementTimestamp":latest,"license":"ODbL-1.0","copyright":"https://www.openstreetmap.org/copyright",
                  "seasonVerification":"unverified","inputs":inputs,
                  "counts":dict(zip(("node","tagged_node","way","supported_relation"), map(len,(nodes,tagged_nodes,ways,relations))))},
        "landmarkTree":landmark_tree,"cells":cell_manifest,"driving":"driving.json","starterCar":parking,
        "runtimeRoads":RUNTIME_ROADS,
        "destinations":list(destination_records(nodes)),
        "qaRoutes":{name:{"distanceM":r["distanceM"],"cells":r["cells"],"anchorNodeIds":r["anchorNodeIds"],
                          "streetSequence":r["streetSequence"]} for name,r in routes.items()},
        "featureCounts":{k:len(v) for k,v in features.items()},"omitted":omitted,"portalPairs":pairs,
    }
    outputs["manifest.json"]=manifest
    (args.output/"cells").mkdir(parents=True,exist_ok=True)
    (args.output/"packs").mkdir(parents=True,exist_ok=True)
    for path,data in outputs.items():
        if path.startswith("packs/"):
            data=compact_pack(data["cells"],source_sha)
        write_json(args.output/path,data)
    print(json.dumps({"files":len(outputs),"features":manifest["featureCounts"],"portals":pairs,
                      "routes":manifest["qaRoutes"],"starterCar":parking},ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
