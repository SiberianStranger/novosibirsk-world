"""Build a local, attributed housing evidence catalogue linked to game footprints."""

import argparse
from base64 import b64decode
from collections import Counter, defaultdict
from contextlib import closing
import hashlib
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
import unicodedata
from uuid import UUID
from xml.etree.ElementTree import iterparse

CITY = "новосибирск"
STREET_TYPES = {
    "ул": "улица", "улица": "улица", "просп": "проспект", "проспект": "проспект",
    "пр-кт": "проспект", "пр-т": "проспект", "пер": "переулок", "переулок": "переулок",
    "ш": "шоссе", "шоссе": "шоссе", "мгстр": "магистраль", "магистраль": "магистраль",
    "пл": "площадь", "площадь": "площадь", "проезд": "проезд", "пр-д": "проезд",
    "б-р": "бульвар", "бульвар": "бульвар", "наб": "набережная", "набережная": "набережная",
}
NULLS = {"", "-", "нет", "нет данных", "отсутствует", "не указано", "не определено", "не имеется"}
YEAR_FIELDS = {"yearBuilt", "yearCommissioned"}
INTEGER_FIELDS = {"storeysMin", "storeysMax", "entrances", "sections", "lifts", "roofStoreys", "minStorey"}
FLOAT_FIELDS = {"basementAreaM2", "heightM", "minimumHeightM"}
SOURCE_URLS = {
    "repair": "https://www.fondgkh-nso.ru/category/general/reg-prog/reg-programma-na-2014-2043-gody/",
    "osm": "https://www.openstreetmap.org/copyright",
    "domavnsk": "https://domavnsk.ru/",
    "buildingclients": "https://buildingclients.ru/katalog/tipy-domov/serii",
    "twogis": "https://info.2gis.ru/novosibirsk/products/download",
    "gar": "https://its.1c.ru/download/gar",
    "openaddress": "https://openaddress.ru/houses",
}
PASSPORT_FIELDS = {
    "год постройки": "yearBuilt", "год ввода в эксплуатацию": "yearCommissioned",
    "тип дома": "buildingType", "наибольшее количество этажей, ед.": "storeysMax",
    "наименьшее количество этажей, ед.": "storeysMin", "количество подъездов, ед.": "entrances",
    "количество лифтов, ед.": "lifts", "серия, тип постройки здания": "projectRaw",
    "тип фундамента": "foundationType", "тип перекрытий": "floorStructure",
    "материал несущих стен": "bearingWallMaterial", "площадь подвала по полу, кв.м": "basementAreaM2",
    "кадастровый номер": "cadastralId", "код фиас": "garId", "код гар": "garId",
    "тип крыши": "roofType", "материал кровли": "roofMaterial",
}
OSM_FIELDS = {
    "building:material": "mapWallMaterial", "roof:shape": "roofShape", "roof:material": "roofMaterial",
    "roof:height": "roofHeightM", "start_date": "osmStartDate", "building:architecture": "architectureStyle",
    "building:use": "use", "building:flats": "flats",
}
SCHEMA = """
PRAGMA foreign_keys=ON;
CREATE TABLE source(id TEXT PRIMARY KEY, url TEXT NOT NULL, observed TEXT, sha256 TEXT);
CREATE TABLE building(id TEXT PRIMARY KEY, region_mask INTEGER, is_part INTEGER,
  map_street TEXT, map_place TEXT, house_number TEXT, house_name TEXT);
CREATE TABLE game_feature(id TEXT PRIMARY KEY, building_id TEXT NOT NULL REFERENCES building(id),
  tile_id TEXT NOT NULL, kind TEXT, representative_x REAL, representative_z REAL, footprint_m2 REAL);
CREATE TABLE record(id INTEGER PRIMARY KEY, source_id TEXT NOT NULL REFERENCES source(id), source_ref TEXT NOT NULL,
  source_page TEXT, snapshot_sha256 TEXT, address_raw TEXT, locality TEXT, street_key TEXT, house_key TEXT);
CREATE TABLE assertion(record_id INTEGER NOT NULL REFERENCES record(id), field TEXT NOT NULL,
  raw TEXT NOT NULL, value TEXT NOT NULL, confidence TEXT NOT NULL,
  PRIMARY KEY(record_id,field,raw));
CREATE TABLE link(record_id INTEGER NOT NULL REFERENCES record(id), building_id TEXT NOT NULL REFERENCES building(id),
  method TEXT NOT NULL, confidence TEXT NOT NULL, PRIMARY KEY(record_id,building_id));
CREATE TABLE match_candidate(record_id INTEGER NOT NULL REFERENCES record(id), building_id TEXT NOT NULL REFERENCES building(id),
  PRIMARY KEY(record_id,building_id));
CREATE TABLE private_footprint_match(building_id TEXT NOT NULL REFERENCES building(id), geometry_ref TEXT NOT NULL,
  intersection_over_union REAL NOT NULL, part_count INTEGER NOT NULL, source_sha256 TEXT,
  PRIMARY KEY(building_id,geometry_ref));
CREATE INDEX assertion_field ON assertion(field);
CREATE INDEX link_building ON link(building_id);
CREATE INDEX game_feature_building ON game_feature(building_id);
CREATE VIEW field_evidence AS
  SELECT l.building_id,a.field,a.value,a.raw,a.confidence AS field_confidence,l.confidence AS link_confidence,
    r.source_id,r.source_ref,r.source_page,r.snapshot_sha256,r.address_raw FROM assertion a
    JOIN link l ON a.record_id=l.record_id JOIN record r ON r.id=a.record_id;
CREATE VIEW resolved_field AS
  SELECT building_id,field,
    CASE WHEN count(DISTINCT value)=1 THEN min(value) END AS value,
    CASE WHEN count(DISTINCT value)=1 THEN 'recorded' ELSE 'conflicting' END AS status,
    count(DISTINCT value) AS alternatives
  FROM field_evidence GROUP BY building_id,field;
CREATE VIEW model_candidate AS
  SELECT g.id AS game_id,g.building_id,g.representative_x,g.representative_z,
         json_extract(f.value,'$') AS series_code
  FROM resolved_field f JOIN game_feature g USING (building_id)
  JOIN building b ON b.id=g.building_id
  WHERE f.field='seriesCode' AND f.status='recorded' AND b.is_part=0;
"""


def clean(value):
    return " ".join(unicodedata.normalize("NFKC", "" if value is None else str(value)).replace("\u00ad", "").split())


def word(value):
    return clean(value).casefold().replace("ё", "е").strip(" ,.;")


def locality_key(value):
    tokens = word(value).split()
    markers = {"г", "город", "с", "село", "поселок", "п", "рп", "рабочий", "деревня", "д"}
    return " ".join(token for token in tokens if token.strip(".") not in markers)


def street_key(value):
    tokens = word(value).split()
    if not tokens:
        return None
    for i in (0, len(tokens) - 1):
        prefix = STREET_TYPES.get(tokens[i].rstrip("."))
        if prefix:
            del tokens[i]
            return prefix + "|" + " ".join(tokens)
    return "|" + " ".join(tokens)


def house_key(value, block=None):
    house = word(value).replace(" ", "")
    if not re.fullmatch(r"[0-9]+[а-яa-z]?(?:[/\-][0-9а-яa-z]+|(?:корпус|строение|стр\.?|к\.?)[0-9а-яa-z]+)*", house):
        return None
    house = re.sub(r"корпус|к\.(?=\d)", "к", house)
    house = re.sub(r"строение|стр\.(?=\d)", "стр", house)
    if block:
        extra = word(block).replace(" ", "")
        if re.fullmatch(r"\d+[а-яa-z]?", extra):
            return house + "к" + extra
        return None
    return house


def unpack_address(address):
    cells = [clean(part) for part in address.split(",")]
    if len(cells) < 2:
        return None, None
    return street_key(cells[-2]), house_key(re.sub(r"^д(?:ом)?\.?\s+", "", cells[-1], flags=re.I))


def project_code(value):
    text = word(value).upper().replace("–", "-").replace("—", "-")
    text = re.sub(r"\s*-\s*", "-", text)
    code = text.split(",")[0].strip()
    if re.fullmatch(r"(?:[0-9]{1,3}|[А-ЯA-Z])-[0-9]{2,3}(?:[-/][0-9А-ЯA-Z]+)*|[СC][0-9]{2}|[0-9]{2}\.[0-9]+", code):
        return code
    return None


def normalize(field, raw):
    cleaned = clean(raw)
    if word(cleaned) in NULLS:
        return None
    if field in YEAR_FIELDS:
        return int(cleaned) if cleaned.isdigit() and 1600 <= int(cleaned) <= 2100 else None
    if field in INTEGER_FIELDS:
        return int(cleaned) if cleaned.isdigit() and int(cleaned) < 300 else None
    if field in FLOAT_FIELDS:
        try:
            value = float(cleaned.replace(" ", "").replace(",", "."))
            return value if 0 <= value < 500000 else None
        except ValueError:
            return None
    return cleaned


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def record(db, source, reference, origin, address, locality, street, house, snapshot=None):
    return db.execute("INSERT INTO record VALUES(NULL,?,?,?,?,?,?,?,?)",
                      (source, str(reference), origin, snapshot, address, locality, street, house)).lastrowid


def add_field(db, item, field, raw, confidence="reported"):
    raw = str(raw) if raw is not None else ""
    value = normalize(field, raw)
    if value is None:
        return
    db.execute("INSERT OR IGNORE INTO assertion VALUES(?,?,?,?,?)",
               (item, field, raw, json.dumps(value, ensure_ascii=False, allow_nan=False), confidence))
    if field == "projectRaw" and (series := project_code(raw)):
        add_field(db, item, "seriesCode", series, confidence)


def link_unique(db, row, matches, method):
    if len(matches) == 1:
        db.execute("INSERT INTO link VALUES(?,?,?,?)", (row, next(iter(matches)), method, "exact-address"))
    elif matches:
        db.executemany("INSERT INTO match_candidate VALUES(?,?)", ((row, oid) for oid in sorted(matches)))


def put_osm(db, index):
    address_index = defaultdict(set)
    with closing(sqlite3.connect(index.resolve().as_uri() + "?mode=ro", uri=True)) as src:
        city_bit, = src.execute("SELECT bit FROM region WHERE id='novosibirsk'").fetchone()
        for oid, mask, part, seen, street, place, number, name, levels, min_level, roof, height, min_height in src.execute(
                "SELECT * FROM building ORDER BY osm_id"):
            db.execute("INSERT INTO building VALUES(?,?,?,?,?,?,?)", (oid, mask, part, street, place, number, name))
            address = (street_key(street), house_key(number))
            if not part and all(address):
                if mask & city_bit:
                    address_index[(CITY, *address)].add(oid)
                elif place and locality_key(place) != CITY:
                    address_index[(locality_key(place), *address)].add(oid)
            fields = {"storeysMax": levels, "minStorey": min_level, "roofStoreys": roof,
                      "heightM": height, "minimumHeightM": min_height}
            if seen and any(value for value in fields.values()):
                row = record(db, "osm", oid, f"https://www.openstreetmap.org/{oid}", None, None, *address)
                db.execute("INSERT INTO link VALUES(?,?,?,?)", (row, oid, "same-OSM-source-object", "identity"))
                for field, value in fields.items():
                    add_field(db, row, field, value, "explicit-map-tag")
    return address_index


def put_repair(db, workbook, address_index):
    import openpyxl
    sheet = openpyxl.load_workbook(workbook, read_only=True, data_only=True)
    houses = defaultdict(lambda: defaultdict(set))
    for row_number, values in enumerate(sheet.active.values, 1):
        identifier, work, district, municipality, locality, street, house, block, year = values[:9]
        if row_number <= 6 or not isinstance(identifier, int) or not isinstance(work, int) or not locality or not house:
            continue
        key = (clean(locality), clean(street), clean(house), clean(block))
        houses[identifier][key].add(year)
    sheet.close()
    counts = Counter()
    for identifier, variants in sorted(houses.items()):
        linked_houses = set()
        counts["houseIds"] += 1
        counts["cityHouseIds"] += any(locality_key(k[0]) == CITY for k in variants)
        for address, years in sorted(variants.items()):
            locality, street, house, block = address
            address_key = (locality_key(locality), street_key(street), house_key(house, block))
            matches = address_index.get(address_key, set())
            if len(matches) == 1:
                linked_houses.update(matches)
            row = record(db, "repair", identifier, SOURCE_URLS["repair"], ", ".join(p for p in address if p), *address_key)
            link_unique(db, row, matches, "unique-locality-street-house")
            add_field(db, row, "buildingType", "Многоквартирный дом", "official-program")
            for year in sorted(years, key=str):
                add_field(db, row, "yearCommissioned", year, "official-program")
        if len(linked_houses) > 1:
            db.execute("INSERT OR IGNORE INTO match_candidate SELECT l.record_id,l.building_id FROM link l "
                       "JOIN record r ON r.id=l.record_id WHERE r.source_id='repair' AND r.source_ref=?", (str(identifier),))
            db.execute("DELETE FROM link WHERE record_id IN "
                       "(SELECT id FROM record WHERE source_id='repair' AND source_ref=?)", (str(identifier),))
            counts["houseIdsWithConflictingFootprints"] += 1
        elif linked_houses:
            counts["linkedHouseIds"] += 1
    return counts


def put_domavnsk(db, files, address_index):
    from bs4 import BeautifulSoup
    for path in files:
        page = BeautifulSoup(path.read_bytes(), "html.parser")
        content = page.select_one("#content")
        if not content:
            continue
        values = {}
        for key in content.select(".field-label"):
            parent = key.parent
            value = parent.select_one(".field-item")
            if value:
                values[word(key.get_text(" ", strip=True)).rstrip(":")] = clean(value.get_text(" ", strip=True))
        address = values.get("адрес дома")
        if not address:
            continue
        street, number = unpack_address(address)
        ref = path.stem.removeprefix("domavnsk-")
        item = record(db, "domavnsk", ref, f"https://domavnsk.ru/dom/{ref}", address, CITY, street, number, digest(path))
        link_unique(db, item, address_index.get((CITY, street, number), set()), "unique-locality-street-house")
        for key, field in PASSPORT_FIELDS.items():
            add_field(db, item, field, values.get(key))


def put_buildingclients(db, files, address_index):
    from bs4 import BeautifulSoup
    for path in files:
        page = BeautifulSoup(path.read_bytes(), "html.parser")
        code = path.stem.removeprefix("buildingclients-")
        sha = digest(path)
        for line in page.select("table tbody tr"):
            cells = line.find_all("td", recursive=False)
            house = line.select_one('a[href^="/katalog/doma/"]')
            if len(cells) != 6 or not house:
                continue
            address, year, storeys, material, _, _ = [c.get_text(" ", strip=True) for c in cells]
            street, number = unpack_address(address)
            item = record(db, "buildingclients", house["href"], f"{SOURCE_URLS['buildingclients']}/{code}",
                          address, CITY, street, number, sha)
            link_unique(db, item, address_index.get((CITY, street, number), set()), "unique-locality-street-house")
            for field, value in (("seriesGroup", code), ("yearBuilt", year), ("storeysMax", storeys),
                                 ("reportedMaterial", material)):
                add_field(db, item, field, value, "catalogue-group")


def put_geometry(db, world, comparison, directory=None):
    from shapely.geometry import Point, Polygon
    manifest = json.loads(world.read_bytes())
    if manifest["crs"] != "EPSG:32644" or manifest["origin"] != {"easting": 622720, "northing": 6099712}:
        raise ValueError("Expected the game world EPSG:32644 origin")
    ids = {row[0] for row in db.execute("SELECT id FROM building")}
    linked = {row[0] for row in db.execute("SELECT DISTINCT l.building_id FROM link l JOIN record r "
                                         "ON r.id=l.record_id WHERE r.source_id<>'osm'")}
    local_addresses = {oid: (street_key(street), house_key(house)) for oid, street, house in db.execute(
        "SELECT id,map_street,house_number FROM building WHERE is_part=0") if oid in linked}
    seen = set()
    directory_digest = directory.execute("SELECT value FROM meta WHERE key='sha256'").fetchone()[0] if directory else None
    if directory:
        db.execute("INSERT INTO source VALUES(?,?,?,?)", ("twogis", SOURCE_URLS["twogis"], "2026-06", directory_digest))
    for tile in manifest["tiles"]:
        path = world.parent / tile["url"]
        if digest(path) != tile["sha256"]:
            raise ValueError(f"Tile changed: {tile['id']}")
        features = json.loads(path.read_bytes())["buildings"]
        rows = []
        for b in features:
            osm_id = b.get("osmId", b["id"].split(":")[0])
            if osm_id not in ids:
                continue
            x = z = area = None
            if osm_id in linked and b["rings"]:
                polygon = Polygon(b["rings"][0], b["rings"][1:])
                if polygon.is_valid and not polygon.is_empty:
                    point = polygon.representative_point()
                    x, z, area = round(point.x, 2), round(point.y, 2), round(polygon.area, 2)
                    if directory and osm_id not in seen and osm_id in local_addresses:
                        street, house = local_addresses[osm_id]
                        if street and house:
                            west, south, east, north = polygon.bounds
                            # The open footprint and its exact address independently constrain the private match.
                            candidates = directory.execute("""
                                SELECT a.id,a.stable_id,a.house_text,a.easting_cm,a.northing_cm,s.name,p.name
                                FROM address a JOIN street s ON s.id=a.street_row
                                LEFT JOIN map_building m ON m.map_oid=a.map_oid
                                LEFT JOIN building_record b ON m.building_row=b.id
                                LEFT JOIN purpose p ON p.id=b.purpose_row
                                WHERE a.easting_cm BETWEEN ? AND ? AND a.northing_cm BETWEEN ? AND ?
                                ORDER BY a.id
                            """, ((622720 + west) * 100, (622720 + east) * 100,
                                  (6099712 - north) * 100, (6099712 - south) * 100))
                            matched = []
                            for source_row, stable_id, number, e, n, source_street, purpose in candidates:
                                normalized_street = street_key(source_street)
                                if not normalized_street or normalized_street.split("|", 1)[1] != street.split("|", 1)[1]:
                                    continue
                                if house_key(number) != house or not polygon.covers(Point(e / 100 - 622720, 6099712 - n / 100)):
                                    continue
                                matched.append((source_row, stable_id, number, source_street, purpose))
                            if len(matched) == 1:
                                source_row, stable_id, number, source_street, purpose = matched[0]
                                item = record(db, "twogis", stable_id, f"DGDat/address_elem/{source_row}",
                                              f"{source_street}, {number}", None, street, house, directory_digest)
                                db.execute("INSERT INTO link VALUES(?,?,?,?)",
                                           (item, osm_id, "contained-point-and-exact-address", "corroborated"))
                                add_field(db, item, "directoryUse", purpose, "private-map-purpose")
                        seen.add(osm_id)
            rows.append((b["id"], osm_id, tile["id"], b["kind"], x, z, area))
        db.executemany("INSERT OR IGNORE INTO game_feature VALUES(?,?,?,?,?,?,?)", rows)
    if comparison:
        evidence = json.loads(comparison.read_bytes())
        src_sha = evidence["source"]["twoGisGeoPackageSha256"]
        for b in evidence["records"]:
            match = b["twoGisGeometryComparison"]
            if match["accepted"] and b["osmId"] in ids:
                db.execute("INSERT OR IGNORE INTO private_footprint_match VALUES(?,?,?,?,?)",
                           (b["osmId"], b["openFeature"], match["intersectOverUnion"], match["partCount"], src_sha))


def put_osm_details(db, paths):
    import osmium
    allowed = {row[0] for row in db.execute("SELECT id FROM building")}
    for path in paths:
        sha = digest(path)
        processor = osmium.FileProcessor(path, osmium.osm.WAY | osmium.osm.RELATION, thread_pool=osmium.io.ThreadPool(1))
        processor.with_filter(osmium.filter.KeyFilter(*OSM_FIELDS.keys()))
        for obj in processor:
            identifier = f"{'way' if obj.type_str() == 'w' else 'relation'}/{obj.id}"
            if identifier not in allowed:
                continue
            row = record(db, "osm", identifier, f"https://www.openstreetmap.org/{identifier}",
                         None, None, None, None, sha)
            db.execute("INSERT INTO link VALUES(?,?,?,?)", (row, identifier, "same-OSM-source-object", "identity"))
            for tag, field in OSM_FIELDS.items():
                add_field(db, row, field, obj.tags.get(tag), "explicit-map-tag")


def xml_rows(path, local_name):
    iterator = iterparse(path, events=("start", "end"))
    _, root = next(iterator)
    for event, element in iterator:
        if event == "end" and element.tag.rsplit("}", 1)[-1] == local_name:
            yield element.attrib
            root.clear()


def gar_houses(directory, accepted_localities):
    objects = {row["OBJECTGUID"]: row for row in xml_rows(directory / "54_ADDROBJ.xml", "Object")}
    parents = {}
    for filename in ("54_ADDRMUN.xml", "54_ADDRADM.xml"):
        for row in xml_rows(directory / filename, "Relation"):
            parents.setdefault(row["OBJECTGUID"], row["PARENTOBJECTGUID"])
    localities = {}
    for identifier, obj in objects.items():
        if obj["LEVEL"] not in {"7", "8"}:
            continue
        ancestor = parents.get(identifier)
        for _ in range(14):
            if ancestor not in objects:
                break
            own = objects[ancestor]
            name = locality_key(own["NAME"])
            if own["LEVEL"] in {"4", "5", "6"} and name in accepted_localities:
                localities[identifier] = name
                break
            ancestor = parents.get(ancestor)
    for row in xml_rows(directory / "54_HOUSE.xml", "House"):
        parent = row["PARENTOBJECTGUID"]
        if parent not in localities:
            continue
        street = objects[parent]
        full_street = f"{street['TYPENAME']} {street['NAME']}"
        search = street_key(full_street)
        for entry in row["BUILDINGS"].splitlines():
            kind, _, raw = entry[24:].partition("\xa0")
            if kind != "2" or not (number := house_key(raw)):
                continue
            guid = str(UUID(bytes=b64decode(entry[:24], validate=True)))
            yield guid, (localities[parent], search, number), full_street, raw


def put_gar(db, directory, archive, address_index):
    from xml.etree.ElementTree import parse
    root = parse(directory / "54_ADDROBJ.xml").getroot()
    epoch = root.attrib["UpdateDate"][:10]
    sha = digest(archive)
    db.execute("INSERT INTO source VALUES(?,?,?,?)", ("gar", SOURCE_URLS["gar"], epoch, sha))
    localities = {key[0] for key in address_index}
    seen = set()
    for guid, key, street, number in gar_houses(directory, localities):
        matches = address_index.get(key, set())
        if not matches or (guid, key) in seen:
            continue
        seen.add((guid, key))
        item = record(db, "gar", guid, SOURCE_URLS["gar"], f"{key[0]}, {street}, {number}", *key, sha)
        link_unique(db, item, matches, "unique-GAR-locality-street-house")
        add_field(db, item, "garId", guid, "address-register")


def put_openaddress(db, files):
    from bs4 import BeautifulSoup
    labels = {
        "год постройки": "yearBuilt", "год ввода в эксплуатацию": "yearCommissioned",
        "этажность": "storeysMax", "количество подъездов": "entrances", "количество лифтов": "lifts",
        "материал стен": "bearingWallMaterial", "несущие стены": "bearingWallMaterial",
        "фундамент": "foundationType", "перекрытия": "floorStructure", "серия/тип/проект": "projectRaw",
        "материал кровли": "roofMaterial", "тип крыши": "roofType",
    }
    for path in files:
        guid = path.stem.removeprefix("openaddress-")
        verified = db.execute("""
            SELECT l.building_id,r.address_raw,r.locality,r.street_key,r.house_key FROM record r
            JOIN link l ON l.record_id=r.id WHERE r.source_id='gar' AND r.source_ref=?
            AND NOT EXISTS (
              SELECT 1 FROM record other JOIN link same ON same.record_id=other.id
              WHERE same.building_id=l.building_id AND other.source_id='gar' AND other.source_ref<>r.source_ref
            )
        """, (guid,)).fetchall()
        if len(verified) != 1:
            continue
        body = BeautifulSoup(path.read_bytes(), "html.parser")
        numbers = {button["data-copy"] for button in body.select("button[data-copy]")
                   if re.fullmatch(r"\d{2}:\d{2}:\d{5,8}:\d+", button["data-copy"])}
        evidence = []
        for html_row in body.select("div.row"):
            parts = html_row.find_all("div", recursive=False)
            if len(parts) != 2 or not (field := labels.get(word(parts[0].get_text(" ", strip=True)))):
                continue
            evidence.append((field, parts[1].get_text(" ", strip=True)))
        if not evidence and not numbers:
            continue
        osm_id, address, locality, street, number = verified[0]
        page = f"{SOURCE_URLS['openaddress']}/{guid}"
        item = record(db, "openaddress", guid, page, address, locality, street, number, digest(path))
        db.execute("INSERT INTO link VALUES(?,?,?,?)", (item, osm_id, "same-verified-GAR-GUID", "corroborated"))
        for field, value in evidence:
            add_field(db, item, field, value)
        for cadastral in sorted(numbers):
            add_field(db, item, "cadastralId", cadastral)


def report(db, program, city_bit=1):
    counts = {}
    for source, url in SOURCE_URLS.items():
        refs, records, linked, candidates = db.execute("""
            SELECT count(DISTINCT r.source_ref), count(*),
              sum(EXISTS (SELECT 1 FROM link l WHERE l.record_id=r.id)),
              sum(EXISTS (SELECT 1 FROM match_candidate c WHERE c.record_id=r.id))
            FROM record r WHERE r.source_id=?""", (source,)).fetchone()
        counts[source] = {"url": url, "records": records, "distinctReferences": refs,
                          "linkedRecords": linked or 0, "ambiguousRecords": candidates or 0}
    stats = {
        "schemaVersion": 1,
        "buildingObjects": db.execute("SELECT count(*) FROM building").fetchone()[0],
        "gameFootprintIds": db.execute("SELECT count(*) FROM game_feature").fetchone()[0],
        "objectsWithLocatedLinkedFootprints": db.execute(
            "SELECT count(DISTINCT building_id) FROM game_feature WHERE representative_x IS NOT NULL").fetchone()[0],
        "private2gisFootprintMatches": db.execute("SELECT count(*) FROM private_footprint_match").fetchone()[0],
        "regionalProgram": dict(program),
        "sources": counts,
        "fields": {field: {"recorded": known, "conflicting": conflict} for field, known, conflict in db.execute(
            "SELECT field,sum(status='recorded'),sum(status='conflicting') FROM resolved_field GROUP BY field")},
    }
    stats["gameCityBuildingObjects"] = db.execute("SELECT count(*) FROM building WHERE region_mask & ?", (city_bit,)).fetchone()[0]
    stats["garIdentitiesByScope"] = dict(db.execute("""
        SELECT CASE WHEN b.region_mask & ? THEN 'city' ELSE 'elsewhere_in_delivered_tiles' END,count(*)
        FROM resolved_field f JOIN building b ON f.building_id=b.id
        WHERE f.field='garId' AND f.status='recorded' GROUP BY 1
    """, (city_bit,)))
    series = stats["fields"].get("seriesCode", {"recorded": 0, "conflicting": 0})
    stats["seriesCodeCoverage"] = {
        "objectsWithExplicitUnconflictedCode": series["recorded"],
        "objectsWithRecordedConflictingCodes": series["conflicting"],
        "objectsWithoutExplicitCode": stats["buildingObjects"] - sum(series.values()),
    }
    stats["modelCandidateFeatureIds"] = db.execute("SELECT count(*) FROM model_candidate").fetchone()[0]
    return stats


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("osm-index", "world", "repair-workbook", "output", "report"):
        p.add_argument("--" + key, required=True, type=Path)
    p.add_argument("--source-pages", type=Path)
    p.add_argument("--osm-pbf", type=Path, action="append", default=[])
    p.add_argument("--private-building-overlap", type=Path)
    p.add_argument("--private-address-directory", type=Path)
    p.add_argument("--gar-xml", type=Path)
    p.add_argument("--gar-archive", type=Path)
    p.add_argument("--model-candidates", type=Path)
    p.add_argument("--observed", required=True)
    a = p.parse_args()
    a.output.parent.mkdir(parents=True, exist_ok=True)
    a.report.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="building-catalogue-", dir=a.output.parent) as work:
        temp = Path(work) / "catalogue.sqlite"
        with closing(sqlite3.connect(temp)) as db:
            db.execute("PRAGMA cache_size=-6000")
            db.executescript(SCHEMA)
            db.executemany("INSERT INTO source VALUES(?,?,?,?)", [
                (key, url, "2026-10-27" if key == "repair" else a.observed,
                 digest(a.repair_workbook) if key == "repair" else digest(a.osm_index) if key == "osm" else None)
                for key, url in SOURCE_URLS.items() if key not in {"twogis", "gar"}
            ])
            address_index = put_osm(db, a.osm_index)
            program = put_repair(db, a.repair_workbook, address_index)
            if a.osm_pbf:
                put_osm_details(db, a.osm_pbf)
            if a.source_pages:
                put_domavnsk(db, sorted(a.source_pages.glob("domavnsk-[0-9]*.html")), address_index)
                put_buildingclients(db, sorted(a.source_pages.glob("buildingclients-[0-9]*.html")), address_index)
            if a.gar_xml:
                if not a.gar_archive:
                    p.error("--gar-xml requires the original --gar-archive")
                put_gar(db, a.gar_xml, a.gar_archive, address_index)
                if a.source_pages:
                    put_openaddress(db, sorted(a.source_pages.glob("openaddress-????????-*-*-*-*.html")))
            if a.private_address_directory:
                with closing(sqlite3.connect(a.private_address_directory.resolve().as_uri() + "?mode=ro", uri=True)) as directory:
                    put_geometry(db, a.world, a.private_building_overlap, directory)
            else:
                put_geometry(db, a.world, a.private_building_overlap)
            db.commit()
            if db.execute("PRAGMA quick_check").fetchone() != ("ok",) or db.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("Building catalogue failed consistency checks")
            with closing(sqlite3.connect(a.osm_index.resolve().as_uri() + "?mode=ro", uri=True)) as osm:
                bit, = osm.execute("SELECT bit FROM region WHERE id='novosibirsk'").fetchone()
            stats = report(db, program, bit)
            if a.model_candidates:
                a.model_candidates.parent.mkdir(parents=True, exist_ok=True)
                rows = [{"gameId": i, "osmId": b, "coordinate": [x, z], "seriesCode": s}
                        for i, b, x, z, s in db.execute("SELECT * FROM model_candidate ORDER BY game_id")]
                a.model_candidates.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n",
                                              encoding="utf-8", newline="\n")
        temp.replace(a.output)
    a.report.write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(stats, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
