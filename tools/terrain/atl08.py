"""Retrieve a bounded ICESat-2 ATL08 excerpt and compare both DEMs against its terrain fit."""

import argparse
import json
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import urlopen

from acquire import LOCAL, ROOT, digest, dump_json


API = (
    "https://gis.earthdata.nasa.gov/portal/rest/services/C3565574177-NSIDC_CPRD/"
    "beta_atl08_100m_land_segment_icesat2_v7/FeatureServer/0"
)
FIELDS = (
    "objectid,source_filename,bm_strength,msw_flag,layer_flag,urban_flag,terrain_slope,"
    "h_te_best_fit,h_te_uncertainty,h_te_min,h_te_max,h_canopy,longitude,latitude"
)
WHERE = (
    "h_te_best_fit > 0 AND h_te_best_fit < 600 AND h_te_uncertainty >= 0 AND "
    "h_te_uncertainty < 1 AND bm_strength = 'strong' AND ABS(terrain_slope) < 0.15"
)
FILE = LOCAL / "raw/atl08/segments.json"
DOI = "https://doi.org/10.5067/ATLAS/ATL08.007"


def arcgis(path, params):
    with urlopen(f"{API}{path}?{urlencode({'f': 'json', **params})}", timeout=25) as response:
        raw = response.read(4 * 1024**2 + 1)
    if len(raw) > 4 * 1024**2:
        raise ValueError("ATL08 response exceeded 4 MiB")
    data = json.loads(raw)
    if "error" in data:
        raise ValueError(json.dumps(data["error"]))
    return data


def acquire():
    FILE.parent.mkdir(parents=True, exist_ok=True)
    region = json.loads((ROOT / "data/terrain/region.json").read_text(encoding="utf-8"))
    data = {"source": API, "citation": DOI, "filter": WHERE,
            "layer": arcgis("", {})["name"],
            "acquiredUtc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "zones": {}}
    for zone, bounds in region["intakeBoundsEPSG4326"].items():
        west, south, east, north = bounds
        geometry = json.dumps({"xmin": west, "ymin": south, "xmax": east, "ymax": north,
                               "spatialReference": {"wkid": 4326}})
        query = {"geometry": geometry, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                 "where": WHERE, "returnGeometry": "false"}
        total = arcgis("/query", {**query, "returnCountOnly": "true"})["count"]
        limit = min(total, 20000)
        rows = []
        while len(rows) < limit:
            last_id = rows[-1]["objectid"] if rows else 0
            page = arcgis("/query", {**query, "where": f"({WHERE}) AND objectid > {last_id}",
                                     "outFields": FIELDS, "orderByFields": "objectid ASC",
                                     "resultRecordCount": min(1000, limit - len(rows))})
            batch = [item["attributes"] for item in page["features"]]
            if not batch:
                break
            ids = [row["objectid"] for row in batch]
            if ids != sorted(set(ids)) or ids[0] <= last_id:
                raise ValueError(f"Unstable ATL08 ordering in {zone}")
            rows.extend(batch)
        if len(rows) != limit or len({row["objectid"] for row in rows}) != limit:
            raise ValueError(f"Incomplete ATL08 results in {zone}: {len(rows)} of {limit}")
        print(f"{zone}: retained {len(rows)} of {total} matching segments", flush=True)
        data["zones"][zone] = {"eligible": total, "segments": rows}
        dump_json(FILE, data)


def compare():
    from collections import Counter, defaultdict
    from itertools import groupby
    from math import floor
    import numpy as np
    import rasterio
    from rasterio.windows import Window
    from prepare import RAW, sample_bilinear, source_records

    def summarize(values):
        signed = np.array(values)
        absolute = np.abs(signed)
        return {"n": len(values), "meanSignedM": round(float(signed.mean()), 3),
                "medianSignedM": round(float(np.median(signed)), 3),
                "maeM": round(float(absolute.mean()), 3),
                "rmseM": round(float(np.sqrt(np.square(signed).mean())), 3),
                "p90AbsoluteM": round(float(np.percentile(absolute, 90)), 3)}

    def degree_cell(row):
        return floor(row["latitude"]), floor(row["longitude"])

    def block_order(raster, rows):
        inv = ~raster.transform
        height, width = raster.block_shapes[0]

        def block(row):
            x, y = inv * (row["longitude"], row["latitude"])
            return floor(y / height), floor(x / width)

        return sorted(range(len(rows)), key=lambda i: block(rows[i]))

    def sample_rows(raster, rows):
        values = [None] * len(rows)
        for i in block_order(raster, rows):
            row = rows[i]
            values[i] = sample_bilinear(raster, row["longitude"], row["latitude"])
        return values

    def dry_rows(mask, rows, excluded):
        rows = list(rows)
        accepted = []
        for i in block_order(mask, rows):
            row = rows[i]
            if row["h_te_min"] is None or row["h_te_max"] is None or row["h_te_max"] - row["h_te_min"] > 20:
                excluded["missingOrVariableTerrainFit"] += 1
                continue
            mx, my = (~mask.transform) * (row["longitude"], row["latitude"])
            col, pixel_row = floor(mx) - 2, floor(my) - 2
            if not 0 <= col <= mask.width - 5 or not 0 <= pixel_row <= mask.height - 5:
                excluded["sourceTileEdge"] += 1
                continue
            if np.any(mask.read(1, window=Window(col, pixel_row, 5, 5)) != 0):
                excluded["waterOrShore"] += 1
                continue
            accepted.append(row)
        return accepted

    data = json.loads(FILE.read_text(encoding="utf-8"))
    inventory = json.loads((RAW / "inventory.json").read_text(encoding="utf-8"))
    geoid_record = inventory["geoid/global"]
    geoid_file = RAW / geoid_record["file"]
    if digest(geoid_file) != geoid_record["sha256"]:
        raise ValueError("Geoid checksum mismatch")
    sources = {product: list(source_records(product)) for product in ("glo30", "fabdem", "glo30-wbm")}
    files = {product: {path.name: path for path, _ in records} for product, records in sources.items()}
    report = {"atl08Layer": data["layer"], "atl08Source": data["source"], "atl08Doi": DOI,
              "atl08Filter": data["filter"], "atl08Sha256": digest(FILE),
              "geoid": geoid_record, "residual": "DEM minus (ATL08 ellipsoidal height minus EGM2008 N)",
              "comparison": "Winter, track-correlated 100 m terrain fits. Unmapped water, ice and snow can remain.",
              "waterScreen": "Every cell in the nearest 5 by 5 Copernicus WBM window must be code 0. "
                             "Points too close to a source tile boundary for this kernel are excluded.",
              "waterMasks": [{"sha256": item["sha256"], "url": item["url"]}
                             for _, item in sources["glo30-wbm"]],
              "zones": {}}
    output = LOCAL / "atl08-benchmark.json"
    partial = LOCAL / "atl08-benchmark.partial.json"
    with rasterio.Env(GDAL_CACHEMAX=2 * 1024**2, GDAL_NUM_THREADS="1", PROJ_NETWORK="OFF"):
        for zone in list(data["zones"]):
            source = data["zones"].pop(zone)
            residuals = defaultdict(lambda: defaultdict(list))
            granules = Counter()
            excluded = Counter()
            geoid_values = []
            ordered = sorted(source["segments"], key=degree_cell)
            for (lat_key, lon_key), rows in groupby(ordered, key=degree_cell):
                cog = f"Copernicus_DSM_COG_10_N{lat_key:02d}_00_E{lon_key:03d}_00"
                with rasterio.open(files["glo30-wbm"][f"{cog}_WBM.tif"]) as mask:
                    retained = dry_rows(mask, rows, excluded)
                with rasterio.open(geoid_file) as geoid:
                    geoid_samples = sample_rows(geoid, retained)
                with rasterio.open(files["glo30"][f"{cog}_DEM.tif"]) as glo30:
                    copernicus_samples = sample_rows(glo30, retained)
                fab_file = files["fabdem"][f"N{lat_key:02d}E{lon_key:03d}_FABDEM_V1-2.tif"]
                with rasterio.open(fab_file) as fabdem:
                    fabdem_samples = sample_rows(fabdem, retained)
                for row, undulation, cop_height, fab_height in zip(
                    retained, geoid_samples, copernicus_samples, fabdem_samples,
                ):
                    if undulation is None or cop_height is None or fab_height is None:
                        excluded["missingRasterSample"] += 1
                        continue
                    reference = row["h_te_best_fit"] - undulation
                    granules[row["source_filename"]] += 1
                    geoid_values.append(undulation)
                    strata = ["paired"]
                    if row["msw_flag"] == "no_layers":
                        strata.append("ATL08 no layers flag")
                    if row["urban_flag"] == "urban":
                        strata.append("ATL08 urban flag")
                    if row["h_canopy"] is not None and 5 <= row["h_canopy"] <= 40:
                        strata.append("ATL08 canopy 5 to 40 m")
                    for key in strata:
                        residuals[key]["glo30"].append(cop_height - reference)
                        residuals[key]["fabdem"].append(fab_height - reference)
                        residuals[key]["glo30 minus fabdem"].append(cop_height - fab_height)
            report["zones"][zone] = {
                "eligible": source["eligible"], "retrieved": len(source["segments"]), "excluded": dict(excluded),
                "granuleCount": len(granules), "segmentsByGranule": dict(granules.most_common()),
                "geoidUndulationRangeM": [round(min(geoid_values), 4), round(max(geoid_values), 4)],
                "residuals": {key: {name: summarize(values) for name, values in by_name.items()}
                              for key, by_name in residuals.items()},
            }
            dump_json(partial, report)
            print(f"{zone}: {len(geoid_values)} paired terrain fits from {len(granules)} granules", flush=True)
    partial.replace(output)
    print(output, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("acquire", "compare"))
    args = parser.parse_args()
    if args.action == "acquire":
        acquire()
    else:
        compare()


if __name__ == "__main__":
    main()
