#!/usr/bin/env python3
"""Search locally archived PastVu card metadata and visual tags.

Examples:
  python tools/geo/pastvu_search.py --landmark theatre
  python tools/geo/pastvu_search.py --query "1-й Совкино" --limit 20
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "local/research/pastvu"
ALIASES = {
    "trading_house": ["торговый дом", "дом купца", "торговое товарищество", "торговый корпус"],
    "oblp": ["облпотребсоюз", "облпотребсоюза", "облпотребсоюзов", "областной союз потребительских обществ"],
    "bank": ["банк", "сибирский торговый банк", "государственный банк", "госбанк"],
    "theatre": ["театр", "театральный", "театр музыкальной комедии", "красный факел", "оперный театр"],
    "mayor": ["мэрия", "городская дума", "городское управление", "городской совет", "исполком"],
    "philharmonic": ["филармония", "государственная филармония", "концертный зал", "музыкальное общество"],
    "station": ["железнодорожный вокзал", "жд вокзал", "новосибирск-главный", "станция новосибирск", "вокзальное здание"],
    "station_area": ["вокзальная магистраль", "вокзальная площадь"],
    "circus": ["цирк", "городской цирк", "новосибирский цирк", "здание цирка", "новосибирский государственный цирк"],
}


def clean(value: object) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", " ", str(value or "")))).strip()


def contains_term(term: str, value: str) -> bool:
    # Match at a word start while allowing Russian inflection, but reject
    # interior fragments such as "цирк" inside "полуциркульных".
    return re.search(r"(?<![0-9a-zа-яё])" + re.escape(term.casefold()), value.casefold()) is not None


def evidence_excerpt(value: str, terms: list[str], width: int = 220) -> str:
    start = next((m.start() for term in terms
                  if (m := re.search(r"(?<![0-9a-zа-яё])" + re.escape(term.casefold()), value.casefold()))), 0)
    if len(value) <= width:
        return value
    left = max(0, start - width // 3)
    right = min(len(value), left + width)
    return ("…" if left else "") + value[left:right] + ("…" if right < len(value) else "")


def load_labels() -> dict[int, dict]:
    result: dict[int, dict] = {}
    for path in sorted((ARCHIVE / "labels").glob("luna*.jsonl")):
        with path.open(encoding="utf-8") as source:
            for line in source:
                if line.strip():
                    item = json.loads(line)
                    result[int(item["cid"])] = item
    return result


def search(terms: list[str]) -> list[dict]:
    labels = load_labels()
    db = sqlite3.connect(f"file:{(ARCHIVE / 'manifest.sqlite').as_posix()}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    found: list[dict] = []
    for row in db.execute("SELECT cid, path, distance_m, raw_photo FROM asset WHERE state='ok' ORDER BY cid"):
        try:
            photo = json.loads(bytes(row["raw_photo"]).decode("utf-8"))["result"]["photo"]
        except (TypeError, ValueError, KeyError, UnicodeDecodeError):
            continue
        label = labels.get(int(row["cid"]), {})
        fields = {
            "title": clean(photo.get("title")),
            "description": clean(photo.get("desc")),
            "source": clean(photo.get("source")),
            "address": clean(photo.get("address")),
            "visual_subject": clean(label.get("subjects_ru")),
            "visual_suitability": clean(label.get("reference_suitability") or label.get("notes_ru")),
        }
        hits = []
        score = 0
        for term in terms:
            matched = [name for name, value in fields.items() if contains_term(term, value)]
            if matched:
                hits.append({"term": term, "fields": matched})
                score += max({"title": 100, "visual_subject": 85, "description": 70,
                              "address": 50, "source": 35, "visual_suitability": 25}[f] for f in matched)
        if hits:
            evidence_fields = sorted({field for hit in hits for field in hit["fields"]})
            confidence = label.get("confidence") or ("high" if "title" in evidence_fields else "medium" if "description" in evidence_fields else "low")
            found.append({
                "cid": int(row["cid"]), "score": score, "title": fields["title"],
                "year": photo.get("y") or photo.get("year"), "address": fields["address"],
                "distance_m": row["distance_m"], "image": row["path"], "hits": hits,
                "confidence": confidence,
                "evidence": {field: fields[field] for field in evidence_fields},
                "visual_label": label or None,
            })
    db.close()
    return sorted(found, key=lambda item: (-item["score"], item["cid"]))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--landmark", choices=sorted(ALIASES))
    group.add_argument("--query", nargs="+", help="literal Russian or Latin search terms")
    parser.add_argument("--limit", type=int, default=20)
    args = parser.parse_args()
    terms = ALIASES[args.landmark] if args.landmark else args.query
    results = search(terms)
    print(f"terms={terms!r}; matching_cards={len(results)}; showing={min(args.limit, len(results))}")
    for item in results[:max(0, args.limit)]:
        evidence = "; ".join(f"{key}: {evidence_excerpt(value, terms)}" for key, value in item["evidence"].items())
        print(f"CID {item['cid']} | {item['year']} | confidence={item['confidence']} | {item['title']} | score={item['score']}")
        print(f"  evidence: {evidence}")
        if item["visual_label"]:
            print(f"  visual suitability: {item['visual_label'].get('reference_use')} | image={item['image']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
