"""Fetch the source URLs and dated OSM queries recorded in a rail research bundle."""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


USER_AGENT = "NovosibirskWorldRailResearch/0.5.8 (+https://github.com/SiberianStranger/novosibirsk-world)"


def request(url):
    with urlopen(Request(url, headers={"User-Agent":USER_AGENT}),timeout=92) as response:
        return response.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--operator", action="store_true", help="Refresh public operator pages outside the pinned archive")
    args = parser.parse_args()
    args.sources.mkdir(parents=True,exist_ok=True)
    ends = ["https://maps.vk.com/osm/tools/overpass/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
            "https://overpass-api.de/api/interpreter"]
    original = json.loads((args.bundle/"historical-topology.json").read_bytes())
    for name, source in original["sources"].items():
        destination = args.sources/name
        descriptor = destination.with_suffix(".source.json")
        if destination.exists() and descriptor.exists():
            present = json.loads(descriptor.read_bytes())
            if sha256(destination.read_bytes()).hexdigest()==present["sha256"] and present["query"]==source["query"]:
                print("cached",name)
                continue
        for endpoint in dict.fromkeys([source["url"],*ends]):
            url = endpoint+"?"+urlencode({"data":source["query"]})
            try:
                content = request(url)
                result = json.loads(content)
                if result.get("remark") or not isinstance(result.get("elements"),list):
                    raise ValueError(result.get("remark","unrecognized response"))
                if any(row.get("timestamp","")>original["dataEpoch"] for row in result["elements"]):
                    raise ValueError("response contains post-epoch objects")
            except (OSError,ValueError) as error:
                print("unavailable",name,endpoint,error)
                continue
            destination.write_bytes(content)
            stored = {k:v for k,v in source.items() if k!="databaseTimestamp"}
            stored |= {"url":endpoint,"sha256":sha256(content).hexdigest(),"elements":len(result["elements"])}
            descriptor.write_text(json.dumps(stored,indent=2)+"\n",encoding="utf8")
            print("saved",name,len(result["elements"]))
            break
        else:
            raise SystemExit(f"Could not recover pinned query for {name}")
    if args.operator:
        sources = json.loads((args.bundle/"operator-sources.json").read_bytes())
        for source in sources.values():
            content = request(source["url"])
            (args.sources/source["file"]).write_bytes(content)
            source["sha256"] = sha256(content).hexdigest()
            print("saved",source["file"])
        (args.sources/"operator-sources.json").write_text(json.dumps(sources,indent=2)+"\n",encoding="utf8")


if __name__ == "__main__":
    main()
