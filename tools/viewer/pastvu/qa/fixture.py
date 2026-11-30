"""Create an entirely synthetic archive for the Chromium viewer check."""
import json
import math
import random
import sqlite3
import struct
import sys
import zlib
from pathlib import Path

SCENES = [
    "Речной театр", "Цирк на площади", "Окна на тихой улице", "Станционная лестница",
    "Утро у пристани", "Зимний двор", "Автобусная остановка", "Дом на набережной",
    "Переулок у вокзала", "Выход на площадь", "Зал собраний", "Городской сад",
    "Павильон на вокзале", "Вид с крыши", "Над рекой", "Квартал у моста",
    "Уличный фонарь", "Дорога к станции", "Каменный фасад", "Вход в библиотеку",
    "После снегопада", "Городская мастерская", "Деревянный дом", "Веранда",
    "Испытание заголовка &lt;img id=qa-injected src=x onerror=alert(1)&gt;",
    "Подъём к остановке", "Схема квартала", "Портрет в саду", "Зимнее окно",
]


def write_png(name, width, height, pixels):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    rows = b"".join(b"\0" + pixels[y * width * 3:(y + 1) * width * 3] for y in range(height))
    name.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
                     + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def map_tile(name):
    pixels = bytearray()
    for y in range(256):
        for x in range(256):
            color = (230, 229, 210)
            if 154 < x < 229 and 31 < y < 104:
                color = (191, 210, 177)
            if x % 56 in range(5, 28) and y % 42 in range(3, 23):
                color = (214, 208, 190)
            if x % 56 < 5 or y % 42 < 4:
                color = (251, 250, 238)
            if abs(x - 25 - 13 * math.sin(y / 41)) < 12:
                color = (168, 204, 218)
            if abs((x - y) % 256 - 133) <= 4:
                color = (244, 221, 168)
            pixels.extend(color)
    write_png(name, 256, 256, pixels)


def png(name, seed):
    width, height = 480, 304
    rnd = random.Random(seed)
    pixels = bytearray(width * height * 3)
    tone = ((7, 2, -5), (1, 2, 1), (0, -2, -7))[seed]

    def rect(left, top, right, bottom, level):
        rgb = bytes(max(0, min(255, level + offset)) for offset in tone)
        stripe = rgb * (right - left)
        for y in range(top, bottom):
            start = (y * width + left) * 3
            pixels[start:start + len(stripe)] = stripe

    for y in range(height):
        rect(0, y, width, y + 1, 211 - y // 5 if y < 225 else 136 + (y - 225) // 6)
    left = 4 + seed * 5
    while left < width - 28:
        span = min(width - left, rnd.randint(48, 114))
        roof = rnd.randint(40, 136)
        walls = rnd.randint(95, 157)
        rect(left, roof, left + span, 227, walls)
        rect(left, roof, left + span, roof + 5, walls - 35)
        for x in range(left + 7, left + span - 10, 16):
            for y in range(roof + 15, 215, 22):
                rect(x, y, x + 7, y + 10, walls - rnd.randint(25, 49))
        left += span + rnd.randint(3, 9)
    if seed == 1:
        rect(148, 124, 318, 229, 143)
        for radius in range(76):
            rect(233 - radius, 49 + radius, 233 + radius, 50 + radius, 116 + radius // 3)
        rect(205, 179, 262, 229, 75)
    if seed == 2:
        rect(98, 231, 372, 269, 105)
        rect(113, 235, 339, 241, 160)
        for x in (123, 180, 238, 296):
            rect(x, 244, x + 24, 254, 64)
    rect(0, 228, width, 231, 105)
    for _ in range(8500):
        i = rnd.randrange(len(pixels))
        pixels[i] = max(0, min(255, pixels[i] + rnd.randint(-9, 9)))

    write_png(name, width, height, pixels)


def append_label(root, cid):
    label = {
        "cid": cid, "view_class": "interior", "indoor_outdoor": "indoor",
        "confidence": "high", "subjects_ru": "Геометрические фигуры, обозначающие зал.",
        "camera_position_note": "Условный ракурс с уровня пола.",
        "reference_use": "appearance", "notes_ru": "Иллюстрация для проверки интерфейса.",
        "heading_deg": 45, "heading_basis": "Сектор северо-восток.",
        "provenance": "Синтетическая разметка",
    }
    with (root / "labels/luna0.jsonl").open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(label, ensure_ascii=False) + "\n")


def card(root, connection, cid, i, distance, title):
    year = 1899 if i == 0 else 1928 + i * 2
    geo = (55.012 + (i % 6) * .004, 82.895 + (i // 6) * .011)
    if i in (0, 1):
        geo = (55.046, 82.916)
    elif i == 26:
        geo = (None, None)
    kind = 2 if i == 26 else 1
    photo = {
        "title": title, "year": year, "year2": year + 4, "dir": "ne",
        "author": "Тест архива", "source": "Синтетическая иллюстрация",
        "address": "Центральная улица, " + str(i + 1),
        "desc": "Условный городской вид для проверки каталога.",
    }
    if i in (0, 1):
        photo["desc"] += " Совпадающие координаты."
    path = f"images/{cid}.png"
    (root / path).write_bytes((root / f"fixture-{i % 3}.png").read_bytes())
    connection.execute("INSERT INTO asset VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                       (cid, kind, *geo, distance, "{}", "ok", json.dumps({"result": {"photo": photo}}),
                        path, "", "2026-01-01T00:00:00Z"))


def main(root, command):
    if command == "create":
        (root / "images").mkdir(parents=True)
        (root / "labels").mkdir()
        for seed in range(3):
            png(root / f"fixture-{seed}.png", seed)
        map_tile(root / "tile.png")
        with sqlite3.connect(root / "manifest.sqlite") as connection:
            connection.execute(
                "CREATE TABLE asset(cid INTEGER PRIMARY KEY, kind INTEGER, lat REAL, lon REAL,"
                "distance_m REAL, map_json TEXT, state TEXT, raw_photo BLOB, path TEXT,"
                "sha256 TEXT, downloaded_at TEXT)"
            )
            connection.execute("CREATE TABLE source(key TEXT PRIMARY KEY, raw BLOB)")
            outline = {"osm_type": "relation", "osm_id": 140294, "geojson": {
                "type": "Polygon",
                "coordinates": [[[82.89, 55.008], [82.961, 55.007], [82.95, 55.054],
                                 [82.881, 55.050], [82.89, 55.008]]],
            }}
            connection.execute("INSERT INTO source VALUES (?,?)", ("oblast", json.dumps([outline])))
            for i, title in enumerate(SCENES):
                card(root, connection, 700001 + i, i, 100 + i, title)
        append_label(root, 700001)
        append_label(root, 700011)
    else:
        with sqlite3.connect(root / "manifest.sqlite") as connection:
            for i in range(4):
                card(root, connection, 710000 + i, i, i + 1, "Новая карточка " + str(i + 1))
        append_label(root, 700002)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2])
