"""Build local elevation patches on the game's world grid and verify their identity and seams."""

import argparse
from collections import Counter
import gzip
import hashlib
from io import BytesIO
import json
from math import ceil, floor, isclose
from xml.etree.ElementTree import Element, SubElement, tostring

import numpy as np
import rasterio
from rasterio.crs import CRS
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform_bounds
from rasterio.windows import Window

from acquire import ATTRIBUTION, LOCAL, ROOT, TILES, digest, dump_json


REGION = json.loads((ROOT / "data/terrain/region.json").read_text(encoding="utf-8"))
EXTENSION_PATH = ROOT / "data/terrain/mask-extension.json"
RAW = LOCAL / "raw"
OUTPUT = LOCAL / "glo30-utm32"
E0, N0, H0 = REGION["originEastNorthHeightM"]
PATCH = REGION["patchSizeM"]
STEP = REGION["nodeSpacingM"]
SCALE = REGION["heightScaleM"]
NODATA = REGION["nodataUInt16"]
SIZE = PATCH // STEP + 1
MISSING = -9999.0
CRS_LL = CRS.from_epsg(4326)
CRS_UTM = CRS.from_string(REGION["horizontalCrs"])
NO_LIABILITY = "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30"


def add(parent, tag, value):
    SubElement(parent, tag).text = str(value)


def source_records(product):
    inventory = json.loads((RAW / "inventory.json").read_text(encoding="utf-8"))
    for lat, lon in TILES:
        key = f"{product}/N{lat:02d}E{lon:03d}"
        record = inventory[key]
        path = RAW / record["file"]
        if digest(path) != record["sha256"]:
            raise ValueError(f"Source checksum mismatch: {path}")
        yield path, record


def make_mosaic(product, path, records=None):
    sources = []
    for source, record in source_records(product) if records is None else records:
        with rasterio.open(source) as ds:
            if ds.count != 1 or ds.dtypes[0] != "float32" or ds.crs != CRS_LL:
                raise ValueError(f"Unexpected source raster format: {source}")
            sources.append({**record, "path": source, "width": ds.width, "height": ds.height,
                            "affine": ds.transform, "nodata": ds.nodata, "bounds": tuple(ds.bounds),
                            "areaOrPoint": ds.tags().get("AREA_OR_POINT"), "rasterWkt": ds.crs.to_wkt()})
    dx, dy = sources[0]["affine"].a, sources[0]["affine"].e
    west = min(s["bounds"][0] for s in sources)
    south = min(s["bounds"][1] for s in sources)
    east = max(s["bounds"][2] for s in sources)
    north = max(s["bounds"][3] for s in sources)
    width, height = round((east - west) / dx), round((south - north) / dy)
    vrt = Element("VRTDataset", rasterXSize=str(width), rasterYSize=str(height))
    add(vrt, "SRS", CRS_LL.to_wkt())
    add(vrt, "GeoTransform", f"{west},{dx},0,{north},0,{dy}")
    band = SubElement(vrt, "VRTRasterBand", dataType="Float32", band="1")
    add(band, "NoDataValue", MISSING)
    for source in sources:
        affine = source["affine"]
        col, row = (affine.c - west) / dx, (affine.f - north) / dy
        if not (isclose(affine.a, dx) and isclose(affine.e, dy) and affine.b == affine.d == 0
                and isclose(col, round(col), abs_tol=1e-5) and isclose(row, round(row), abs_tol=1e-5)):
            raise ValueError(f"Raster lattice mismatch in {source['file']}")
        node = SubElement(band, "ComplexSource")
        SubElement(node, "SourceFilename", relativeToVRT="0").text = source["path"].as_posix()
        add(node, "SourceBand", 1)
        w, h = str(source["width"]), str(source["height"])
        SubElement(node, "SrcRect", xOff="0", yOff="0", xSize=w, ySize=h)
        SubElement(node, "DstRect", xOff=str(round(col)), yOff=str(round(row)), xSize=w, ySize=h)
        if source["nodata"] is not None:
            add(node, "NODATA", source["nodata"])
    path.write_bytes(tostring(vrt, encoding="utf-8", xml_declaration=True))
    metadata = []
    for source in sources:
        affine = source["affine"]
        metadata.append({**{k: v for k, v in source.items() if k != "path"},
                         "affine": [affine.a, affine.b, affine.c, affine.d, affine.e, affine.f]})
    return metadata


def patch_plan(include_extension=True):
    patches = set()
    for bounds in REGION["intakeBoundsEPSG4326"].values():
        west, south, east, north = transform_bounds(CRS_LL, CRS_UTM, *bounds, densify_pts=101)
        west_ix, east_ix = floor((west - E0) / PATCH), ceil((east - E0) / PATCH)
        north_iz, south_iz = floor((N0 - north) / PATCH), ceil((N0 - south) / PATCH)
        patches.update((ix, iz) for iz in range(north_iz, south_iz) for ix in range(west_ix, east_ix))
    if include_extension and EXTENSION_PATH.exists():
        extension = json.loads(EXTENSION_PATH.read_text(encoding="utf-8"))
        if extension["originEastNorthM"] != [E0, N0] or extension["patchSizeM"] != PATCH:
            raise ValueError("Coverage-mask patch addresses use a different grid")
        patches.update((row["ix"], row["iz"]) for row in extension["patches"])
    return sorted(patches, key=lambda point: (point[1], point[0]))


def quantize(values):
    valid = np.isfinite(values) & (values != MISSING)
    codes = np.full(values.shape, NODATA, dtype="<u2")
    heights = np.rint((values[valid].astype(np.float64) - H0) / SCALE)
    if np.any((heights < 0) | (heights >= NODATA)):
        raise ValueError("Observed elevation cannot be represented by the configured encoding")
    codes[valid] = heights.astype("<u2")
    return codes


def build_identity(sources):
    identity = {"algorithm": "gdal-bilinear-v1", "region": REGION,
                "versions": [rasterio.__version__, rasterio.__gdal_version__, rasterio.__proj_version__, np.__version__],
                "inputs": {source["file"]: source["sha256"] for source in sources}}
    return hashlib.sha256(json.dumps(identity, sort_keys=True).encode("utf-8")).hexdigest()


def patch_record(path, ix, iz, codes, sha256, bytes_count):
    valid = codes != NODATA
    count = int(np.count_nonzero(valid))
    return {"ix": ix, "iz": iz, "file": path.relative_to(OUTPUT).as_posix(), "bytes": bytes_count,
            "sha256": sha256, "validNodeCount": count,
            "rangeM": [int(codes[valid].min()) * SCALE, int(codes[valid].max()) * SCALE] if count else None}


def cached_record(path, ix, iz):
    sha256 = path.name.split("_", 2)[2].split(".", 1)[0]
    file_bytes = path.stat().st_size
    row = {"file": path.relative_to(OUTPUT).as_posix(), "bytes": file_bytes, "sha256": sha256}
    try:
        codes = read_patch(row)
    except (ValueError, OSError, EOFError):
        return None
    return patch_record(path, ix, iz, codes, sha256, file_bytes)


def build(allow_rasterize):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    mosaic = OUTPUT / "source.vrt"
    sources = make_mosaic("glo30", mosaic)
    plan = patch_plan()
    base = patch_plan(include_extension=False)
    base_ix, base_iz = min(ix for ix, _ in base), min(iz for _, iz in base)
    # The GDAL warp uses 512 by 128 pixel blocks. Extending only by multiples
    # of those block dimensions keeps prior block boundaries at the same coordinates.
    x_align, z_align = 512 // (SIZE - 1), 128 // (SIZE - 1)
    ix0 = base_ix - x_align * ceil((base_ix - min(ix for ix, _ in plan)) / x_align)
    iz0 = base_iz - z_align * ceil((base_iz - min(iz for _, iz in plan)) / z_align)
    width = (max(ix for ix, _ in plan) - ix0) * (SIZE - 1) + SIZE
    height = (max(iz for _, iz in plan) - iz0) * (SIZE - 1) + SIZE
    affine = Affine(STEP, 0, E0 + ix0 * PATCH - STEP / 2, 0, -STEP, N0 - iz0 * PATCH + STEP / 2)
    identity = build_identity(sources)
    manifest = {"schema": 1, **REGION, "nodeCount": [SIZE, SIZE], "buildIdentity": identity,
                "encoding": "gzip of row-major little-endian uint16; columns east, rows south",
                "resampling": "bilinear pixel-center reprojection in a single shared UTM grid",
                "notice": ATTRIBUTION, "liabilityNotice": NO_LIABILITY,
                "licenseUrl": "https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf",
                "tools": {"rasterio": rasterio.__version__, "gdal": rasterio.__gdal_version__,
                          "proj": rasterio.__proj_version__, "numpy": np.__version__},
                "sources": sources, "patches": []}
    if EXTENSION_PATH.exists():
        manifest["coverageMaskExtension"] = json.loads(EXTENSION_PATH.read_text(encoding="utf-8"))
    patch_dir = OUTPUT / "patches" / identity
    patch_dir.mkdir(parents=True, exist_ok=True)
    existing = {}
    for path in patch_dir.glob("*.u16.gz"):
        ix, iz, _ = path.name.split("_", 2)
        address = int(ix), int(iz)
        existing[address] = path if address not in existing else None
    records = {}
    for ix, iz in plan:
        cached = existing.get((ix, iz))
        if cached and (record := cached_record(cached, ix, iz)) is not None:
            records[ix, iz] = record
    print(f"{len(records)} verified patches reused from the same inputs", flush=True)
    missing = [(ix, iz) for ix, iz in plan if (ix, iz) not in records]
    if missing:
        if not allow_rasterize:
            raise ValueError(f"{len(missing)} patches need rasterization before finalizing")
        with rasterio.open(mosaic) as src, WarpedVRT(
            src, crs=CRS_UTM, transform=affine, width=width, height=height,
            nodata=MISSING, resampling=Resampling.bilinear, tolerance=0.01, warp_mem_limit=4,
        ) as warped:
            for ix, iz in missing:
                window = Window((ix - ix0) * (SIZE - 1), (iz - iz0) * (SIZE - 1), SIZE, SIZE)
                codes = quantize(warped.read(1, window=window))
                compressed = gzip.compress(codes.tobytes(), compresslevel=6, mtime=0)
                sha256 = hashlib.sha256(compressed).hexdigest()
                path = patch_dir / f"{ix}_{iz}_{sha256}.u16.gz"
                staging = path.with_suffix(".tmp")
                staging.write_bytes(compressed)
                staging.replace(path)
                records[ix, iz] = patch_record(path, ix, iz, codes, sha256, len(compressed))
    manifest["patches"] = [records[address] for address in plan]
    return manifest


def read_patch(row):
    path = OUTPUT / row["file"]
    compressed = path.read_bytes()
    if len(compressed) != row["bytes"] or hashlib.sha256(compressed).hexdigest() != row["sha256"]:
        raise ValueError(f"Patch checksum mismatch: {path}")
    with gzip.GzipFile(fileobj=BytesIO(compressed), mode="rb") as stream:
        raw = stream.read(SIZE * SIZE * 2 + 1)
    if len(raw) != SIZE * SIZE * 2:
        raise ValueError(f"Patch size mismatch: {path}")
    return np.frombuffer(raw, dtype="<u2").reshape(SIZE, SIZE)


def verify(manifest_path):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    rows = {(row["ix"], row["iz"]): row for row in manifest["patches"]}
    plan = patch_plan()
    if len(rows) != len(manifest["patches"]) or set(rows) != set(plan):
        raise ValueError("Patch set differs from the source coverage plan")
    stats = Counter()
    south_edges = {}
    previous = None
    for ix, iz in plan:
        row = rows[ix, iz]
        tile = read_patch(row)
        valid = tile[tile != NODATA]
        valid_nodes = valid.size
        extent = [int(valid.min()) * SCALE, int(valid.max()) * SCALE] if valid_nodes else None
        if valid_nodes != row["validNodeCount"] or extent != row["rangeM"]:
            raise ValueError(f"Invalid coverage metadata in {ix},{iz}")
        stats["patches"] += 1
        stats["compressedBytes"] += row["bytes"]
        stats["validNodesCountingSharedEdges"] += valid_nodes
        stats["nodataNodesCountingSharedEdges"] += SIZE * SIZE - valid_nodes
        if previous and previous[0] == (ix - 1, iz):
            if not np.array_equal(tile[:, 0], previous[1]):
                raise ValueError(f"Patch seam mismatch {ix},{iz} vs west")
            stats["identicalSharedEdges"] += 1
        north = south_edges.get(ix)
        if north and north[0] == iz - 1:
            if not np.array_equal(tile[0, :], north[1]):
                raise ValueError(f"Patch seam mismatch {ix},{iz} vs north")
            stats["identicalSharedEdges"] += 1
        previous = (ix, iz), tile[:, -1].copy()
        south_edges[ix] = iz, tile[-1, :].copy()
    ranges = [row["rangeM"] for row in rows.values() if row["rangeM"]]
    return {**stats, "rangeM": [min(r[0] for r in ranges), max(r[1] for r in ranges)],
            "manifestSha256": digest(manifest_path)}


def sample_bilinear(src, x, y):
    """Sample the raster at matching pixel centers. Reject nodata instead of inventing a height."""
    px, py = (~src.transform) * (x, y)
    col, row = floor(px - 0.5), floor(py - 0.5)
    if not (0 <= col < src.width - 1 and 0 <= row < src.height - 1):
        return None
    data = src.read(1, window=Window(col, row, 2, 2), masked=True)
    if np.any(np.ma.getmaskarray(data)) or not np.all(np.isfinite(data)):
        return None
    wx, wy = px - 0.5 - col, py - 0.5 - row
    top = float(data[0, 0]) * (1 - wx) + float(data[0, 1]) * wx
    bottom = float(data[1, 0]) * (1 - wx) + float(data[1, 1]) * wx
    return top * (1 - wy) + bottom * wy


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("build", "finalize", "verify"))
    args = parser.parse_args()
    with rasterio.Env(GDAL_CACHEMAX=4 * 1024**2, GDAL_NUM_THREADS="1", PROJ_NETWORK="OFF"):
        final_manifest = OUTPUT / "manifest.json"
        if args.action in ("build", "finalize"):
            staged = OUTPUT / "manifest.staged.json"
            dump_json(staged, build(allow_rasterize=args.action == "build"))
            report = verify(staged)
            staged.replace(final_manifest)
        else:
            report = verify(final_manifest)
        dump_json(OUTPUT / "verification.json", report)
        print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
