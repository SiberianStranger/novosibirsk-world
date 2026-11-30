"""Count local building-part centres against the eastern map, with no geometry exports."""

from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3

import numpy as np
from pyproj import Transformer
from shapely import contains_xy, prepare, union_all
from shapely.geometry import Polygon

from p2_import import ORIGIN
from regional_mask import write_json


def shape(polygons):
    result = union_all([Polygon(rings[0], rings[1:]) for rings in polygons])
    prepare(result)
    return result


def inventory(path, mask_path, scope_path):
    mask = json.loads(mask_path.read_bytes())
    scope = json.loads(scope_path.read_bytes())
    assert mask["origin"] == ORIGIN and mask["crs"] == "EPSG:32644"
    combined = shape(mask["playable"])
    addition = shape(next(zone["polygons"] for zone in mask["zones"] if zone["id"] == "east-addition"))
    to_projected = Transformer.from_crs("EPSG:4326", "EPSG:32644", always_xy=True)
    by_zone, positive_height = Counter(), Counter()
    centres = 0
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        layers = db.execute("SELECT table_name,data_type,srs_id,min_x,min_y,max_x,max_y FROM gpkg_contents").fetchall()
        if len(layers) != 1 or layers[0][:3] != ("building_parts", "features", 32644):
            raise ValueError("Expected the local June 2GIS EPSG:32644 building parts layer")
        columns = [row[1] for row in db.execute("PRAGMA table_info(building_parts)")]
        source = db.execute("SELECT center_lon,center_lat,height_m FROM building_parts WHERE center_lon IS NOT NULL AND center_lat IS NOT NULL")
        while rows := source.fetchmany(8192):
            longitude, latitude, heights = np.asarray(rows, dtype=float).T
            east, north = to_projected.transform(longitude, latitude)
            x, z = east - ORIGIN["easting"], ORIGIN["northing"] - north
            inside = contains_xy(combined, x, z)
            inside_addition = contains_xy(addition, x, z)
            valid_height = np.isfinite(heights) & (heights > 0)
            centres += len(rows)
            for key, mask_values in (("combined", inside), ("eastAddition", inside_addition),
                                     ("retainedMetro", inside & ~inside_addition), ("outside", ~inside)):
                by_zone[key] += int(np.count_nonzero(mask_values))
                positive_height[key] += int(np.count_nonzero(mask_values & valid_height))

        anchors = {}
        for row in scope["anchors"]:
            x, z = row["position"]
            e, n = ORIGIN["easting"] + x, ORIGIN["northing"] - z
            count, measured = db.execute("""
                SELECT count(*),coalesce(sum(p.height_m>0),0)
                FROM rtree_building_parts_geom r
                JOIN building_parts p ON p.fid=r.id
                WHERE r.maxx>=? AND r.minx<=? AND r.maxy>=? AND r.miny<=?
            """, (e - 1024, e + 1024, n - 1024, n + 1024)).fetchone()
            anchors[row["id"]] = {"footprintBboxTouches2KmWindow": count, "positiveNominalHeight": measured}
        total = db.execute("SELECT count(*) FROM building_parts").fetchone()[0]
    return {"sourceFile": path.name, "sourceSha256": digest, "sourceBytes": path.stat().st_size,
            "layers": layers, "columns": columns, "totalBuildingParts": total, "locatedCentres": centres,
            "centresInsideMask": by_zone, "centresWithPositiveNominalHeight": positive_height,
            "anchorWindows": anchors, "use": "Local research for footprint and height coverage; no 2GIS features exported"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gpkg", type=Path, required=True)
    parser.add_argument("--mask", type=Path, required=True)
    parser.add_argument("--scope", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = inventory(args.gpkg, args.mask, args.scope)
    write_json(args.output, result)
    print(json.dumps(result, ensure_ascii=False, indent=2))
