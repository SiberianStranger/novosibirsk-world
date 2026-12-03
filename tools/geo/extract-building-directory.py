"""Read private 2GIS address, purpose and elevation attributes with source row references."""

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import importlib
import json
import mmap
from pathlib import Path
import sqlite3
import struct
from tempfile import TemporaryDirectory

codec = importlib.import_module("dgdat-transit")


def column(data, tables, table, field, encoding):
    start, size = tables[table]
    offset, length = codec.directory(data, start, start + size)[field]
    parts = codec.directory(data, offset, offset + length)
    start, size = parts["data"]
    index, index_size = parts["dir"]
    marks = {at: row - 1 for row, at in struct.iter_unpack("<II", data[index:index + index_size])}
    encoded = data[start:start + size]
    if encoding == "text":
        encoded = encoded.translate(codec.XOR)
    if encoding == "fixed":
        if size != marks[size] * 4:
            raise ValueError(f"Invalid fixed width for {table}.{field}")
        yield from (item for (item,) in struct.iter_unpack("<i", encoded))
        return
    cursor = emitted = 0
    while cursor < size:
        if cursor in marks and marks[cursor] != emitted:
            raise ValueError(f"Wrong row position for {table}.{field}")
        count = 1
        if encoding == "run":
            count, cursor = codec.unsigned(encoded, cursor)
        value, cursor = codec.unsigned(encoded, cursor)
        if encoding == "text":
            end = cursor + value
            item = encoded[cursor:end]
            value = (codec.decode_name(item), item.hex()) if item else (None, None)
            cursor = end
        for _ in range(count):
            yield value
        emitted += count
    if cursor != size or emitted != marks[size]:
        raise ValueError(f"Wrong column length for {table}.{field}")


def relation(data, tables, table):
    start, size = tables[table]
    start, size = codec.directory(data, start, start + size)["data"]
    end = start + size
    while start < end:
        key, start = codec.unsigned(data, start)
        length, start = codec.unsigned(data, start)
        value, following = codec.unsigned(data, start)
        if following != start + length or following > end:
            raise ValueError(f"Invalid relation payload in {table}")
        yield key, value
        start = following


def export(source, db):
    with source.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        tables = codec.find_tables(data)
        section = data.find(b"references\x00")
        _, _, geometry, size, _ = codec.geo.catalogue(f, section, len(data))
        origin_e, origin_n = codec.geo.point_origin(f, geometry + size - 8, len(data))

        def fields(table, **values):
            return zip(*(column(data, tables, table, key, encoding) for key, encoding in values.items()), strict=True)

        db.executescript("""
            CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT);
            CREATE TABLE street(id INTEGER PRIMARY KEY,city_row INTEGER,name TEXT,name_hex TEXT);
            CREATE TABLE purpose(id INTEGER PRIMARY KEY,name TEXT,name_hex TEXT);
            CREATE TABLE building_record(id INTEGER PRIMARY KEY,name_row INTEGER,purpose_row INTEGER);
            CREATE TABLE address(id INTEGER PRIMARY KEY,stable_id INTEGER,street_row INTEGER,map_oid INTEGER,
                easting_cm INTEGER,northing_cm INTEGER,map_z_raw INTEGER,house_text TEXT,house_hex TEXT);
            CREATE TABLE map_address(map_oid INTEGER,address_row INTEGER,PRIMARY KEY(map_oid,address_row));
            CREATE TABLE map_building(map_oid INTEGER PRIMARY KEY,building_row INTEGER);
            CREATE TABLE elevation(map_oid INTEGER PRIMARY KEY,elev_min_raw INTEGER,elev_add_raw INTEGER);
        """)
        with source.open("rb") as stream:
            source_sha = hashlib.file_digest(stream, "sha256").hexdigest()
        db.executemany("INSERT INTO meta VALUES(?,?)", (
            ("sha256", source_sha), ("edition", source.parent.name), ("crs", "EPSG:32644"),
            ("coordinateUnits", "centimetres"), ("textFormat", "decoded legacy label, raw record hex retained"),
            ("verticalUnits", "raw values; no height datum or storey inference"),
            ("tableOffsets", json.dumps({k: v[0] for k, v in tables.items()
                                         if k in {"address_elem", "street", "building_address", "building",
                                                  "bld_purpose", "map_to_building", "bld_info"}})),
        ))
        db.executemany("INSERT INTO street VALUES(?,?,?,?)",
                       ((i, city, *name) for i, (city, name) in enumerate(
                           fields("street", city="run", name="text"), 1)))
        db.executemany("INSERT INTO purpose VALUES(?,?,?)",
                       ((i, *name) for i, name in enumerate(column(data, tables, "bld_purpose", "name", "text"), 1)))
        db.executemany("INSERT INTO building_record VALUES(?,?,?)",
                       ((i, *row) for i, row in enumerate(fields("building", name="integer", purpose="integer"), 1)))
        db.executemany("INSERT INTO address VALUES(?,?,?,?,?,?,?,?,?)",
                       ((i, uid, street, oid, east + origin_e, north + origin_n, z, *house)
                        for i, (uid, street, oid, east, north, z, house) in enumerate(
                            fields("address_elem", uid_pk="integer", street="run", map_oid="integer",
                                   map_x="fixed", map_y="fixed", map_z="fixed", building="text"), 1)))
        db.executemany("INSERT OR IGNORE INTO map_address VALUES(?,?)",
                       fields("building_address", map_oid="run", address="integer"))
        db.executemany("INSERT INTO elevation VALUES(?,?,?)",
                       fields("bld_info", map_oid="integer", elev_min="run", elev_add="run"))
        db.executemany("INSERT INTO map_building VALUES(?,?)", relation(data, tables, "map_to_building"))
        db.executescript("""
            CREATE INDEX address_street ON address(street_row);
            CREATE INDEX address_xy ON address(easting_cm,northing_cm);
            CREATE VIEW address_purpose AS
              SELECT a.id AS address_row,a.stable_id,a.house_text,a.easting_cm,a.northing_cm,s.name AS street,
                a.map_oid,m.building_row,p.id AS purpose_id,p.name AS purpose_label
              FROM address a JOIN street s ON s.id=a.street_row
              LEFT JOIN map_building m ON m.map_oid=a.map_oid
              LEFT JOIN building_record b ON m.building_row=b.id
              LEFT JOIN purpose p ON p.id=b.purpose_row;
        """)
        db.commit()
        return {table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                for table in ("address", "street", "purpose", "building_record", "map_address", "map_building", "elevation")}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", required=True, type=Path)
    p.add_argument("--output", required=True, type=Path)
    a = p.parse_args()
    a.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="building-directory-", dir=a.output.parent) as work:
        staging = Path(work) / "directory.sqlite"
        with closing(sqlite3.connect(staging)) as db:
            db.execute("PRAGMA cache_size=-5000")
            counts = export(a.source, db)
            if db.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise ValueError("Private building directory failed integrity check")
        staging.replace(a.output)
    print(json.dumps(counts, sort_keys=True))


if __name__ == "__main__":
    main()
