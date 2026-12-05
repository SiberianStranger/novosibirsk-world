"""Extract factual train, endpoint and time observations from two pinned operator notices."""
from __future__ import annotations

import argparse
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import re

from bs4 import BeautifulSoup


ARTICLES = {"july-works": 2021, "summer": 2022}
MONTHS = {"апреля": 4, "мая": 5, "июля": 7, "августа": 8}
CORRIDORS = {"Кузбасском": "kuzbass", "Южном": "south", "Западном": "west",
             "Восточном": "east", "Сокур через Инскую": "zherebtsovo-via-inskaya"}
EVENT = re.compile(
    r"(отправление|прибытие)\s+(?:(?:с[о]?|на)\s+)?(?:станции|станцию|о\.п\.|остановочной платформы|остановочную платформу)"
    r"\s+(?:отправление с о\.п\.\s+)?(.+?)\s+в\s+(\d{1,2}[:.]\d{2})",
    re.IGNORECASE,
)


def dates(label, year):
    tokens = list(re.finditer(r"(\d+)(?:\s+(апреля|мая|июля|августа))?", label))
    if not tokens:
        return None
    months = [item[2] for item in tokens]
    if not any(months):
        return None
    values = []
    last_month = None
    for i, match in enumerate(tokens):
        # In "31 July, 1 and 7 August", the unqualified 1 belongs to August.
        month = match[2] or next((later for later in months[i+1:] if later), last_month)
        last_month = month
        values.append(date(year, MONTHS[month], int(match[1])))
    if label.startswith("С ") and " по " in label and len(values) == 2:
        start, end = values
        return {"dates": [(start+timedelta(days=i)).isoformat() for i in range((end-start).days+1)]}
    if label.startswith("С "):
        return {"effectiveFrom": values[0].isoformat()}
    return {"dates": [v.isoformat() for v in values]}


def extract(path, year):
    soup = BeautifulSoup(path.read_bytes(), "html.parser")
    lines = soup.find("h1").parent.get_text("\n", strip=True).splitlines()
    line_class, current_calendar, rows = None, None, []
    for raw in lines:
        line = " ".join(raw.split())
        if line.startswith("На ") and "направлени" in line:
            line_class = next((key for phrase,key in CORRIDORS.items() if phrase in line), None)
            current_calendar = None
        elif (line.startswith("С ") or line[0].isdigit()) and line.endswith(":"):
            current_calendar = dates(line, year)
        elif (match := re.match(r"^[–-]\s*№\s*(\d{4})\s+(.+)", line)):
            text = match[2]
            route = re.split(r",|\sотправление|\sприбытие", text, maxsplit=1)[0]
            endpoints = re.split(r"\s+[–—-]\s+", route, maxsplit=1)
            events = [
                {"type": "departure" if found[1].lower()=="отправление" else "arrival",
                 "stop":found[2], "time":found[3].replace(".",":").zfill(5)}
                for found in EVENT.finditer(text)
            ]
            if len(endpoints) != 2:
                endpoints = None
            rows.append({"train":match[1], "corridor":line_class, "calendar":current_calendar,
                         "publishedEndpoints":endpoints, "stopTimeObservations":events,
                         "completeStopList":False, "temporaryWorks":year==2021,
                         "publishedTruncation":"отменен" in text,
                         "reviewEndpointMismatch": bool(endpoints and events and
                             events[-1]["type"]=="arrival" and endpoints[-1]!="Новосибирск" and
                             events[-1]["stop"]!=endpoints[-1])})
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    manifest = json.loads((args.sources/"operator-sources.json").read_bytes())
    articles = {}
    for article, year in ARTICLES.items():
        provenance = manifest[article]
        path = args.sources/provenance["file"]
        assert provenance["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()
        articles[article] = provenance | {"observations": extract(path, year)}
    output = {"schemaVersion":1, "timezone":"Asia/Novosibirsk",
              "scope":"July 2021 temporary works and April–May 2022 additions",
              "sourceClockTimesArePartial":True, "articles":articles}
    args.output.write_text(json.dumps(output,ensure_ascii=False,indent=2)+"\n", encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
