"""Build and verify compact adaptive elevation payloads for the eastern region."""

import argparse
from collections import Counter, defaultdict
from contextlib import ExitStack
from functools import lru_cache
import gzip
import hashlib
from io import BytesIO
import json
from math import isfinite
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.vrt import WarpedVRT
from rasterio.windows import Window

from acquire import ATTRIBUTION, digest, dump_json
from east_inputs import ADDRESSES, EAST, input_records, load_plan
from prepare import CRS_UTM, E0, MISSING, N0, NODATA, NO_LIABILITY, PATCH, SCALE, SIZE, STEP, make_mosaic, quantize


OUTPUT = EAST / "height-packs"
PACK_CELLS = 8
SPACINGS = (8, 32, 64, 128)
P95_LIMIT_M = 1.0
MAX_LIMIT_M = 3.0
LICENSE_URL = "https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf"


def load_addresses(path=ADDRESSES, count=None):
    data = json.loads(path.read_text(encoding="utf-8"))
    if data["crs"] != "EPSG:32644" or data["tileSize"] != PATCH or data["origin"] != {"easting": E0, "northing": N0}:
        raise ValueError("Eastern and metropolitan grid metadata differ")
    cells = {tuple(address) for address in data["addresses"]}
    wanted = load_plan()["addressCount"] if count is None else count
    if len(cells) != len(data["addresses"]) or len(cells) != wanted:
        raise ValueError("Eastern geometry address count is inconsistent")
    return cells


def read_profile(path, cells):
    if path is None:
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    rows = data["addresses"] if "addresses" in data else [[r["ix"], r["iz"], r["spacingM"]] for r in data["tiles"]]
    profile = {(ix, iz): spacing for ix, iz, spacing in rows}
    if len(profile) != len(rows) or profile.keys() - cells or set(profile.values()) - set(SPACINGS):
        raise ValueError("Spacing profile contains invalid addresses or spacings")
    return profile


@lru_cache(maxsize=8)
def mesh_indices(length, factor):
    pos = np.arange((length - 1) * factor + 1, dtype=np.float64) / factor
    low = np.floor(pos).astype(np.intp)
    high = np.minimum(low + 1, length - 1)
    return low, high, pos - low


def refine(values, factor):
    """Interpolate the north-west to south-east diagonal of each sample cell."""
    low, high, frac = mesh_indices(values.shape[0], factor)
    z, x = frac[:, None], frac[None, :]
    nw = values[np.ix_(low, low)]
    ne = values[np.ix_(low, high)]
    sw = values[np.ix_(high, low)]
    se = values[np.ix_(high, high)]
    return np.where(x >= z, nw + (ne - nw) * x + (se - ne) * z,
                    nw + (se - sw) * x + (sw - nw) * z)


def reduction_error(canonical, stride):
    # Signed arithmetic is needed before subtraction of the unsigned stored codes.
    heights = canonical.astype(np.float64)
    reduced = heights[::stride, ::stride]
    diff = np.abs(refine(reduced, stride) - heights) * SCALE
    return float(np.percentile(diff, 95)), float(diff.max())


def choose_spacing(canonical, requested):
    if requested == 8:
        dense = np.rint(refine(canonical.astype(np.float64), STEP // 8)).astype("<u2")
        return 8, dense, 0.0, 0.0
    for candidate in (128, 64):
        if candidate <= requested:
            stride = candidate // STEP
            p95, maximum = reduction_error(canonical, stride)
            if p95 <= P95_LIMIT_M and maximum <= MAX_LIMIT_M:
                return candidate, canonical[::stride, ::stride], p95, maximum
    return STEP, canonical, 0.0, 0.0


def fixed_spacing(canonical, requested):
    if requested <= STEP:
        return choose_spacing(canonical, requested)
    stride = requested // STEP
    p95, maximum = reduction_error(canonical, stride)
    return requested, canonical[::stride, ::stride], p95, maximum


def grouped(cells):
    groups = defaultdict(list)
    for ix, iz in sorted(cells, key=lambda p: (p[1], p[0])):
        groups[ix // PACK_CELLS, iz // PACK_CELLS].append((ix, iz))
    return dict(sorted(groups.items(), key=lambda pair: (pair[0][1], pair[0][0])))


def intact_group(index, addresses):
    if not index.exists():
        return None
    old = json.loads(index.read_text(encoding="utf-8"))
    binary = index.parent / old["file"]
    if ([(r["ix"], r["iz"]) for r in old["tiles"]] == addresses and binary.exists()
            and digest(binary) == old["sha256"]):
        return old
    return None


def pack_group(warped, origin, addresses, profile, output, name, default_name, select_spacing, canonical_index=None):
    ix0, iz0 = origin
    binary = output / f"{name}.bin"
    index = output / f"{name}.json"
    known = intact_group(index, addresses)
    if known is not None:
        return known
    fallback = intact_group(output / f"{default_name}.json", addresses) if name != default_name else None
    if fallback is not None:
        wanted = [profile.get(address, 128) for address in addresses]
        if all((r["spacingM"] == 8 if s == 8 else r["spacingM"] <= s) for r, s in zip(fallback["tiles"], wanted)):
            for r, s in zip(fallback["tiles"], wanted):
                r["requestedMaxSpacingM"] = s
            dump_json(index, fallback)
            return fallback
    tmp = binary.with_suffix(".tmp")
    rows = defaultdict(list)
    for ix, iz in addresses:
        rows[iz].append(ix)
    retained = intact_group(canonical_index, addresses) if canonical_index else None
    canonical_rows = {(r["ix"], r["iz"]): r for r in retained["tiles"] if r["spacingM"] <= STEP} if retained else {}
    index_data = {"file": binary.name, "tiles": [], "reusedCanonicalTiles": len(canonical_rows)}
    with ExitStack() as handles:
        stream = handles.enter_context(tmp.open("wb"))
        previous = handles.enter_context((canonical_index.parent / retained["file"]).open("rb")) if retained else None
        for iz, cols in rows.items():
            missing = [ix for ix in cols if (ix, iz) not in canonical_rows]
            if missing:
                first, last = min(missing), max(missing)
                window = Window((first - ix0) * (SIZE - 1), (iz - iz0) * (SIZE - 1),
                                (last - first) * (SIZE - 1) + SIZE, SIZE)
                strip = warped.read(1, window=window)
            for ix in cols:
                old = canonical_rows.get((ix, iz))
                if old:
                    previous.seek(old["offset"])
                    stride = STEP // old["spacingM"]
                    base = decode_member(previous, old)[::stride, ::stride]
                else:
                    col = (ix - first) * (SIZE - 1)
                    base = quantize(strip[:, col:col + SIZE])
                if np.any(base == NODATA):
                    raise ValueError(f"Missing source coverage in {ix},{iz}")
                requested = profile.get((ix, iz), 128)
                spacing, nodes, p95, maximum = select_spacing(base, requested)
                data = gzip.compress(nodes.tobytes(order="C"), compresslevel=5, mtime=0)
                index_data["tiles"].append({"ix": ix, "iz": iz, "spacingM": spacing,
                                            "requestedMaxSpacingM": requested,
                                            "offset": stream.tell(), "bytes": len(data), "rawBytes": nodes.nbytes,
                                            "sha256": hashlib.sha256(data).hexdigest(),
                                            "p95Vs32M": p95, "maxVs32M": maximum,
                                            "minM": int(nodes.min()) * SCALE, "maxM": int(nodes.max()) * SCALE})
                stream.write(data)
    tmp.replace(binary)
    index_data.update({"bytes": binary.stat().st_size, "sha256": digest(binary)})
    dump_json(index, index_data)
    return index_data


def build(profile_path, fixed=False, previous_root=None, address_path=ADDRESSES, cells=None, sources_input=None):
    cells = load_addresses() if cells is None else cells
    profile = read_profile(profile_path, cells)
    source = OUTPUT / "source.vrt"
    OUTPUT.mkdir(parents=True, exist_ok=True)
    sources = make_mosaic("glo30", source, input_records() if sources_input is None else sources_input)
    base_recipe = {"algorithm": "bilinear UTM32 then NW-SE triangulation v1", "geometryAddressSha256": digest(address_path),
                   "limitsM": [P95_LIMIT_M, MAX_LIMIT_M], "sources": [row["sha256"] for row in sources],
                   "tools": [rasterio.__version__, rasterio.__gdal_version__, rasterio.__proj_version__, np.__version__]}
    if fixed:
        if profile.keys() != cells:
            raise ValueError("A fixed profile requires every geometry address")
        base_recipe["tierPolicy"] = "fixed-evidence-spacings-v1"
        base_recipe.pop("limitsM")
    canonical = {}
    if previous_root:
        previous = json.loads((previous_root / "manifest.json").read_text(encoding="utf-8"))
        source_recipe = previous["recipe"]
        if source_recipe["geometryAddressSha256"] != base_recipe["geometryAddressSha256"] or source_recipe["sources"] != base_recipe["sources"]:
            raise ValueError("Canonical cache has a different address or source identity")
        for entry in previous["packs"]:
            index = previous_root / entry["index"]
            if digest(index) != entry["indexSha256"]:
                raise ValueError(f"Prior pack index checksum mismatch: {index}")
            coord = tuple(int(p) for p in index.stem.split("_")[1:3])
            canonical[coord] = index
    recipe = {**base_recipe, "profileSha256": digest(profile_path) if profile_path else None}
    key = hashlib.sha256(json.dumps(recipe, sort_keys=True).encode("utf-8")).hexdigest()
    cache = hashlib.sha256(json.dumps(base_recipe, sort_keys=True).encode("utf-8")).hexdigest()
    base = OUTPUT / cache
    base.mkdir(exist_ok=True)
    # Preserve the 512x128-pixel warp block phase used by the metropolitan build.
    min_ix, min_iz = min(ix for ix, _ in cells), min(iz for _, iz in cells)
    ix0, iz0 = min_ix - ((min_ix - 2) % 8), min_iz - ((min_iz - 1) % 2)
    width = (max(ix for ix, _ in cells) - ix0) * (SIZE - 1) + SIZE
    height = (max(iz for _, iz in cells) - iz0) * (SIZE - 1) + SIZE
    affine = Affine(STEP, 0, E0 + ix0 * PATCH - STEP / 2, 0, -STEP, N0 - iz0 * PATCH + STEP / 2)
    manifest = {"schema": 1, "buildIdentity": key, "recipe": recipe, "longitudeDatum": "EPSG:4326",
                "horizontalCrs": "EPSG:32644", "verticalCrs": "EPSG:3855", "originEastNorthHeightM": [E0, N0, 0],
                "axes": ["east", "up", "south"], "patchSizeM": PATCH, "heightScaleM": SCALE,
                "sourceModel": "Copernicus GLO-30 DSM", "encoding": "individually gzipped row-major little-endian uint16, east and south",
                "edgeRule": "Shared edge uses the greater (coarser) of adjacent active spacings; stitch finer mesh to that sample sequence.",
                "transport": "Byte ranges point to independent gzip members inside each 8x8 patch pack.",
                "sourceAttribution": ATTRIBUTION, "liabilityNotice": NO_LIABILITY, "sourceLicense": LICENSE_URL,
                "sources": sources, "packs": [], "requestedSpacingCounts": dict(Counter(profile.values())),
                "reusedCanonicalTiles": 0}
    groups = grouped(cells)
    with rasterio.open(source) as src, WarpedVRT(
        src, crs=CRS_UTM, transform=affine, width=width, height=height,
        nodata=MISSING, resampling=Resampling.bilinear, tolerance=0.01, warp_mem_limit=4,
    ) as warped:
        for number, ((gx, gz), addresses) in enumerate(groups.items(), start=1):
            default_name = f"pack_{gx}_{gz}"
            name = default_name
            overrides = [(ix, iz, profile[ix, iz]) for ix, iz in addresses if profile.get((ix, iz), 128) != 128]
            if overrides:
                name += "_" + hashlib.sha256(json.dumps(overrides).encode("utf-8")).hexdigest()[:16]
            info = pack_group(warped, (ix0, iz0), addresses, profile, base, name, default_name,
                              fixed_spacing if fixed else choose_spacing, canonical.get((gx, gz)))
            manifest["reusedCanonicalTiles"] += info.get("reusedCanonicalTiles", 0)
            manifest["packs"].append({"index": f"{cache}/{name}.json", "indexSha256": digest(base / f"{name}.json"),
                                      "tileCount": len(info["tiles"]), "bytes": info["bytes"]})
            if number == len(groups) or number % 20 == 0:
                print(f"{number}/{len(groups)} packs written", flush=True)
    staged = OUTPUT / "manifest.staged.json"
    dump_json(staged, manifest)
    result = verify(staged, cells)
    staged.replace(OUTPUT / "manifest.json")
    dump_json(OUTPUT / "verification.json", result)
    print(json.dumps(result), flush=True)


def index_record(entry):
    file = OUTPUT / entry["index"]
    if digest(file) != entry["indexSha256"]:
        raise ValueError(f"Pack index checksum mismatch: {file}")
    return file.parent, json.loads(file.read_text(encoding="utf-8"))


def decode_member(stream, row):
    count = PATCH // row["spacingM"] + 1
    if stream.tell() != row["offset"] or row["rawBytes"] != 2 * count ** 2:
        raise ValueError("Unexpected gzip member layout")
    compressed = stream.read(row["bytes"])
    if len(compressed) != row["bytes"] or hashlib.sha256(compressed).hexdigest() != row["sha256"]:
        raise ValueError("Gzip member checksum mismatch")
    with gzip.GzipFile(fileobj=BytesIO(compressed), mode="rb") as member:
        pixels = member.read(row["rawBytes"] + 1)
    if len(pixels) != row["rawBytes"]:
        raise ValueError("Gzip member raster size mismatch")
    return np.frombuffer(pixels, dtype="<u2").reshape(count, count)


def verify(manifest_path, cells):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    fixed = manifest["recipe"].get("tierPolicy") == "fixed-evidence-spacings-v1"
    steps = {}
    for entry in manifest["packs"]:
        _, pack = index_record(entry)
        for r in pack["tiles"]:
            address = r["ix"], r["iz"]
            if address in steps or r["spacingM"] not in SPACINGS:
                raise ValueError(f"Invalid grid address or spacing: {address}")
            steps[address] = r["spacingM"]
    if steps.keys() != cells:
        raise ValueError("The elevation address set differs from the east-sector geometry mask")

    pending = {}
    edges_by_spacing = Counter()
    by_spacing = {str(step): {"patches": 0, "compressedBytes": 0, "rawBytes": 0, "worstTileP95M": 0.0,
                              "maximumErrorM": 0.0} for step in SPACINGS}
    minimum, maximum = float("inf"), float("-inf")
    for entry in manifest["packs"]:
        folder, pack = index_record(entry)
        binary = folder / pack["file"]
        if binary.stat().st_size != entry["bytes"] or digest(binary) != pack["sha256"]:
            raise ValueError(f"Pack byte count or checksum differs: {binary}")
        with binary.open("rb") as stream:
            for row in pack["tiles"]:
                tile = decode_member(stream, row)
                ix, iz, spacing = row["ix"], row["iz"], row["spacingM"]
                address = ix, iz
                p95, error = row["p95Vs32M"], row["maxVs32M"]
                if np.any(tile == NODATA) or not 0 <= p95 <= error or not isfinite(error):
                    raise ValueError(f"Invalid encoded terrain at {address}")
                if fixed and spacing != row["requestedMaxSpacingM"]:
                    raise ValueError(f"Fixed policy spacing was changed at {address}")
                if not fixed and (spacing > row["requestedMaxSpacingM"] or p95 > P95_LIMIT_M or error > MAX_LIMIT_M):
                    raise ValueError(f"Invalid adaptive spacing or residual at {address}")
                stats = by_spacing[str(spacing)]
                stats["patches"] += 1
                stats["compressedBytes"] += row["bytes"]
                stats["rawBytes"] += tile.nbytes
                stats["worstTileP95M"] = max(stats["worstTileP95M"], row["p95Vs32M"])
                stats["maximumErrorM"] = max(stats["maximumErrorM"], row["maxVs32M"])
                minimum = min(minimum, int(tile.min()) * SCALE)
                maximum = max(maximum, int(tile.max()) * SCALE)
                for other, edge in (((ix - 1, iz), tile[:, 0]), ((ix + 1, iz), tile[:, -1]),
                                    ((ix, iz - 1), tile[0, :]), ((ix, iz + 1), tile[-1, :])):
                    if other not in steps:
                        continue
                    edge_key = tuple(sorted((address, other)))
                    coarse = max(spacing, steps[other])
                    samples = edge[::coarse // spacing].tobytes()
                    previous = pending.pop(edge_key, None)
                    if previous is None:
                        pending[edge_key] = samples
                    elif previous != samples:
                        raise ValueError(f"Shared edge sample mismatch: {edge_key}")
                    else:
                        edges_by_spacing[f"{min(spacing, steps[other])}/{coarse}"] += 1
            if stream.read(1):
                raise ValueError(f"Trailing bytes in {binary}")
    if pending:
        raise ValueError("One or more adjacent tile edges lacked the matching profile")
    return {"manifestSha256": digest(manifest_path), "patches": len(steps), "packs": len(manifest["packs"]),
            "verifiedSharedEdges": sum(edges_by_spacing.values()), "edgesBySpacingM": dict(edges_by_spacing),
            "heightRangeM": [minimum, maximum], "bySpacingM": by_spacing,
            "compressedBytes": sum(r["compressedBytes"] for r in by_spacing.values()),
            "rawBytes": sum(r["rawBytes"] for r in by_spacing.values()),
            "reusedCanonicalTiles": manifest.get("reusedCanonicalTiles", 0)}


def main():
    global OUTPUT
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("build", "verify"))
    parser.add_argument("--profile", type=Path, help="JSON of optional maximum spacing per masked tile")
    parser.add_argument("--fixed-policy", action="store_true", help="Keep the source-evidence spacing at every tile")
    parser.add_argument("--western", action="store_true", help="Use the separate net-new western address set and source bank")
    args = parser.parse_args()
    previous = OUTPUT if args.fixed_policy else None
    address_path, cells, input_rows = ADDRESSES, None, None
    fixed = args.fixed_policy or args.western
    if args.fixed_policy:
        OUTPUT = EAST / "coarse-height-packs"
    if args.western:
        import west_inputs

        address_path = west_inputs.NET_ADDRESSES
        cells = load_addresses(address_path, west_inputs.load_plan()["netNewTerrainTiles"])
        input_rows = west_inputs.input_records()
        previous = None
        OUTPUT = west_inputs.WEST / "coarse-height-packs"
    with rasterio.Env(GDAL_CACHEMAX=24 * 1024**2, GDAL_MAX_DATASET_POOL_SIZE="4", GDAL_NUM_THREADS="1", PROJ_NETWORK="OFF"):
        if args.action == "build":
            build(args.profile, fixed=fixed, previous_root=previous, address_path=address_path, cells=cells, sources_input=input_rows)
        else:
            result = verify(OUTPUT / "manifest.json", load_addresses() if cells is None else cells)
            dump_json(OUTPUT / "verification.json", result)
            print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
