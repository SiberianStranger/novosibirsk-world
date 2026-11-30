"""Fetch bounded elevation inputs and record their original transport identity."""

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree.ElementTree import parse


ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / "local" / "terrain"
TILES = [(54, 82), (54, 83), (55, 82), (55, 83), (53, 81), (53, 82), (53, 83), (54, 81)]
MIB = 1024 ** 2
BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com"
MASK_SIZES = {"wbm": MIB, "edm": 4 * MIB, "flm": 4 * MIB, "hem": 48 * MIB}
PRODUCTS = ("glo30", "fabdem", "geoid", "glo30-meta", *(f"glo30-{m}" for m in MASK_SIZES))
ATTRIBUTION = (
    "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and "
    "Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved"
)


def inputs(products):
    for lat, lon in TILES:
        tile = f"N{lat:02d}E{lon:03d}"
        suffix = f"N{lat:02d}_00_E{lon:03d}_00"
        cog = f"Copernicus_DSM_COG_10_{suffix}"
        base_url = f"{BUCKET}/{cog}_DEM"
        if "glo30" in products:
            name = f"{cog}_DEM.tif"
            yield "glo30", tile, name, f"{base_url}/{name}", 48 * MIB
        for mask, limit in MASK_SIZES.items():
            product = f"glo30-{mask}"
            if product in products:
                name = f"{cog}_{mask.upper()}.tif"
                yield product, tile, name, f"{base_url}/AUXFILES/{name}", limit
        if "glo30-meta" in products:
            name = f"Copernicus_DSM_10_{suffix}.xml"
            yield "glo30-meta", tile, name, f"{base_url}/{name}", MIB
        if "fabdem" in products:
            name = f"{tile}_FABDEM_V1-2.tif"
            url = (
                "https://huggingface.co/buckets/links-ads/fabdem/resolve/tiles/"
                f"N50E080-N60E090_FABDEM_V1-2/{name}"
            )
            yield "fabdem", tile, name, url, 48 * MIB
    if "geoid" in products:
        name = "us_nga_egm08_25.tif"
        yield "geoid", "global", name, f"https://cdn.proj.org/{name}", 96 * MIB


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def dump_json(path, value):
    temp = path.with_suffix(path.suffix + ".tmp")
    with temp.open("w", encoding="utf-8", newline="\n") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
    temp.replace(path)


def fetch(path, url, max_bytes):
    if shutil.disk_usage(path.parent).free < max_bytes + 256 * MIB:
        raise OSError(f"Insufficient staging space for {path.name}")
    temp = path.with_suffix(path.suffix + ".tmp")
    request = Request(url, headers={"User-Agent": "Siberian-Kino-terrain-research/1.0"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=30) as response, temp.open("wb") as stream:
                declared = int(response.headers["Content-Length"])
                if not 0 < declared <= max_bytes:
                    raise ValueError(f"Unexpected transport size {declared} for {path.name}")
                written = 0
                while chunk := response.read(MIB):
                    written += len(chunk)
                    if written > declared:
                        raise ValueError(f"Transport overflow for {path.name}")
                    stream.write(chunk)
                if written != declared:
                    raise OSError(f"Short transfer for {path.name}: {written} of {declared}")
                metadata = {"bytes": written, "etag": response.headers.get("ETag"),
                            "last_modified": response.headers.get("Last-Modified")}
            if path.suffix == ".xml":
                parse(temp)
            else:
                with temp.open("rb") as stream:
                    if stream.read(4) not in (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+"):
                        raise ValueError(f"Unexpected raster signature for {path.name}")
            metadata["sha256"] = digest(temp)
            temp.replace(path)
            return metadata
        except (OSError, URLError) as error:
            if attempt == 2 or (isinstance(error, HTTPError) and error.code in (401, 403, 404)):
                raise
            time.sleep(2 ** attempt)
        finally:
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("products", nargs="+", choices=PRODUCTS)
    args = parser.parse_args()
    raw = LOCAL / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    inventory = raw / "inventory.json"
    entries = json.loads(inventory.read_text(encoding="utf-8")) if inventory.exists() else {}
    for product, tile, name, url, max_bytes in inputs(args.products):
        path = raw / product / name
        path.parent.mkdir(exist_ok=True)
        key = f"{product}/{tile}"
        old = entries.get(key)
        if path.exists() and old and old["url"] == url and digest(path) == old["sha256"]:
            print(f"{key}: cached {old['bytes']} bytes", flush=True)
            continue
        metadata = fetch(path, url, max_bytes)
        entries[key] = {
            **metadata, "file": path.relative_to(raw).as_posix(), "url": url,
            "acquired_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        dump_json(inventory, entries)
        print(f"{key}: {metadata['bytes']} bytes sha256 {metadata['sha256']}", flush=True)


if __name__ == "__main__":
    main()
