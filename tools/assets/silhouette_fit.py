"""Compare orthographic character masks and depth against an authored fit profile."""

import argparse
from collections import Counter
import json
import math
from pathlib import Path
import statistics

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[2]
PREVIEWS = ROOT / "local/screenshots/body-fit"
CAMERAS = {"front", "back", "side", "3quarter"}
AUTHOR_FIELDS = {"character", "build", "age_reference", "sex_reference", "season", "layer", "examples"}


def numeric(value, label):
    if type(value) not in (float, int) or not math.isfinite(value):
        raise ValueError(f"{label}: expected a finite number")
    return value


def raster(base, name, mode, size):
    with Image.open(base / name) as image:
        if image.size != size:
            raise ValueError(f"{name}: unexpected canvas size")
        if mode == "depth":
            if image.format != "PNG" or image.mode not in ("I", "I;16", "I;16L", "I;16B"):
                raise ValueError(f"{name}: expected grayscale 16-bit PNG depth")
            return image.copy()
        if mode == "labels":
            if image.mode == "P":
                return Image.frombytes("L", size, image.tobytes())
            if image.mode != "L":
                raise ValueError(f"{name}: expected 8-bit label IDs")
            return image.copy()
        mono = image.convert("L")
        return mono.point(lambda code: 255 if code >= 128 else 0)


def band_rows(pixel_origin, px_per_cm, heights, size):
    low, high = (numeric(value, "height band") for value in heights)
    if not low < high:
        raise ValueError("height band must be increasing")
    first = math.ceil(pixel_origin - high * px_per_cm - 0.5)
    last = math.floor(pixel_origin - low * px_per_cm - 0.5)
    if first < 0 or last >= size or first > last:
        raise ValueError("height band lies outside the canvas or spans no pixels")
    return first, last


def limits_status(value, interval):
    low, high = (numeric(v, "bound") for v in interval)
    if low > high:
        raise ValueError("bounds must be increasing")
    return "unmeasured" if value is None else "pass" if low - 1e-9 <= value <= high + 1e-9 else "fail"


def edges(mask, rows, x_range):
    for y in rows:
        run = mask.crop((x_range[0], y, x_range[1], y + 1)).getbbox()
        yield (y, None if not run else (run[0] + x_range[0], run[2] + x_range[0]))


def outline(body, garment, view, zone):
    pixels_per_cm = view["px_per_m"] / 100
    origin_x, origin_y = view["origin_px"]
    first, last = band_rows(origin_y, pixels_per_cm, zone["height_cm"], body.height)
    # Explicit crop keeps arms, accessories and the opposite leg out of a torso strip.
    left, right = zone.get("x_cm", (-origin_x / pixels_per_cm, (body.width - origin_x) / pixels_per_cm))
    crop = (round(origin_x + left * pixels_per_cm), round(origin_x + right * pixels_per_cm))
    if not 0 <= crop[0] < crop[1] <= body.width:
        raise ValueError("outline crop lies outside the canvas")
    base = list(edges(body, range(first, last + 1), crop))
    current = list(edges(garment, range(first, last + 1), crop))
    side = zone["edge"]
    if side not in ("image_left", "image_right"):
        raise ValueError("outline edge must be image_left or image_right")
    index, direction = (0, -1) if side == "image_left" else (1, 1)
    ease = numeric(zone["ease_cm"], "outline ease")
    values, trace = [], []
    for (y, b), (_, g) in zip(base, current):
        if b is None or g is None:
            continue
        # If a measured edge touches a crop boundary, its extent is unknown.
        if b[index] == crop[index] or g[index] == crop[index]:
            continue
        delta = direction * (g[index] - b[index]) / pixels_per_cm - ease
        values.append((y, delta))
        trace.append((y, b[index], g[index], b[index] + direction * ease * pixels_per_cm))
    coverage = len(values) / len(base)
    severe = max(values, key=lambda p: abs(p[1])) if values else None
    row_step = numeric(zone.get("derivative_step_cm", 1), "derivative step")
    if row_step <= 0:
        raise ValueError("derivative step must be positive")
    step = max(1, round(row_step * pixels_per_cm))
    by_row = dict(values)
    jumps = []
    for y, value in values:
        if y - step in by_row and y + step in by_row:
            jump = (by_row[y + step] - 2 * value + by_row[y - step]) / (step / pixels_per_cm)
            jumps.append((y, jump))
    peak = max(jumps, key=lambda p: abs(p[1])) if jumps else None
    measurements = {}
    for key, match, interval in (("offset_cm", severe, zone["offset_cm"]), ("slope_jump", peak, zone["slope_jump"])):
        value = match[1] if match and coverage >= zone["min_coverage"] else None
        measurements[key] = dict(value=value, bounds=interval, status=limits_status(value, interval),
                                 height_cm=(origin_y - match[0] - 0.5) / pixels_per_cm if value is not None else None)
    profile = [{
        "height": (origin_y - y - 0.5) / pixels_per_cm,
        "body_x": (b - origin_x) / pixels_per_cm,
        "candidate_x": (g - origin_x) / pixels_per_cm,
        "target_x": (target - origin_x) / pixels_per_cm,
        "outward_residual": direction * (g - target) / pixels_per_cm,
    } for y, b, g, target in trace]
    return dict(coverage=coverage, measurements=measurements, profile_cm=profile), trace


def zone_depth(body, garment, view, zone, semantic, body_mask, garment_mask):
    px_per_cm = view["px_per_m"] / 100
    ox, oy = view["origin_px"]
    first, last = band_rows(oy, px_per_cm, zone["height_cm"], body.height)
    start, end = sorted(round(ox + numeric(x, "zone width") * px_per_cm) for x in zone["x_cm"])
    if not 0 <= start < end <= body.width:
        raise ValueError("depth ROI lies outside the canvas")
    unit = numeric(view["depth_cm_per_code"], "depth code unit")
    direction = view["outward_depth_sign"]
    if unit <= 0 or type(direction) is not int or direction not in (-1, 1):
        raise ValueError("invalid depth encoding")
    pixels = body.load(), garment.load(), body_mask.load(), garment_mask.load()
    labels = semantic.load() if semantic else None
    label = zone.get("semantic_id")
    if label is not None and labels is None:
        return None, 0, []
    values, coords, eligible = [], [], 0
    for y in range(first, last + 1):
        for x in range(start, end):
            if label is not None and labels[x, y] != label:
                continue
            eligible += 1
            a, b, ma, mb = (data[x, y] for data in pixels)
            if a and b and ma and mb:
                values.append(direction * (b - a) * unit)
                coords.append((x, y))
    coverage = len(values) / eligible if eligible else 0
    if not values or coverage < zone["min_coverage"]:
        return None, coverage, []
    q = numeric(zone.get("quantile", 0.8), "depth quantile")
    if not 0 <= q <= 1:
        raise ValueError("depth quantile must be in [0, 1]")
    threshold = sorted(values)[round(q * (len(values) - 1))]
    return threshold, coverage, [p for p, value in zip(coords, values) if value >= threshold]


def author_profile(report, contract):
    wanted, declared = contract["author_profile"], report["author_profile"]
    if not AUTHOR_FIELDS <= wanted.keys() or any(declared.get(key) != wanted[key] for key in wanted):
        raise ValueError("render metadata does not match the authored fit profile")


def occupancy(base, mask_name, semantic_name, depth, size):
    if mask_name:
        return raster(base, mask_name, "mask", size)
    source = raster(base, semantic_name, "labels", size) if semantic_name else depth
    return source.convert("L").point(lambda code: 255 if code else 0) if source is not None else None


def russian_man_export(metadata, folder, profile):
    """Read the project's CPU orthocamera export without opening the source mesh."""
    if metadata["units"] != "cm" or metadata["empty"] != 0:
        raise ValueError("expected depth in centimetres, with zero reserved for background")
    views = {}
    for label, angle in metadata["directionsDegrees"].items():
        if label not in ("front", "side", "back", "threequarter"):
            continue
        camera = "3quarter" if label == "threequarter" else label
        stages = {}
        for stage in ("before", "rejected", "candidate"):
            stem = f"{stage}-{label}"
            sources = {kind: f"{stem}.{kind}.png" for kind in ("mask", "depth")
                       if (folder / f"{stem}.{kind}.png").is_file()}
            if sources:
                stages[stage] = sources
        body = f"body-{label}"
        views[camera] = {
            "camera": camera, "angle_deg": angle, "pose": metadata["pose"],
            "lod": metadata.get("lod", 0), "px_per_m": 100 / metadata["stepCm"],
            "origin_px": [metadata["zeroX"], metadata["groundRow"]],
            "canvas_px": [metadata["width"], metadata["height"]],
            "depth_camera_plane_cm": metadata["cameraPlaneCm"],
            "depth_cm_per_code": metadata["depthScaleCm"], "outward_depth_sign": -1,
            "body_mask": f"{body}.mask.png" if (folder / f"{body}.mask.png").is_file() else None,
            "body_depth": f"{body}.depth.png" if (folder / f"{body}.depth.png").is_file() else None,
            "stages": stages,
        }
    return {"author_profile": profile, "views": views}


def evaluate(report, contract, stage, base, overlay=None):
    author_profile(report, contract)
    results = {}
    for name, spec in contract["views"].items():
        view = report["views"].get(name)
        if not view or not view.get("stages", {}).get(stage):
            results[name] = dict(status="unmeasured", reason="view or stage missing")
            continue
        if any(view.get(key) != spec[key] for key in spec["require"]):
            raise ValueError(f"{name}: camera, pose, LOD, scale or framing mismatch")
        if view["camera"] not in CAMERAS or numeric(view["px_per_m"], "px/m") <= 0:
            raise ValueError(f"{name}: invalid camera or render scale")
        size = tuple(view["canvas_px"])
        stage_view = view["stages"][stage]
        bd = raster(base, view["body_depth"], "depth", size) if view.get("body_depth") else None
        gd = raster(base, stage_view["depth"], "depth", size) if stage_view.get("depth") else None
        bm = occupancy(base, view.get("body_mask"), view.get("body_semantic"), bd, size)
        gm = occupancy(base, stage_view.get("mask"), stage_view.get("semantic"), gd, size)
        if bm is None or gm is None:
            results[name] = dict(status="unmeasured", reason="body or candidate mask missing")
            continue
        marks = Image.new("RGB", size, "#16232a")
        marks.paste("#3e5960", mask=bm)
        marks.paste("#708c83", mask=gm)
        draw = ImageDraw.Draw(marks)
        checks = {}
        for zone, setting in spec.get("outline", {}).items():
            result, trace = outline(bm, gm, view, setting)
            checks[zone] = result
            for y, b, g, target in trace:
                for x, color in ((b, "#7ed8f0"), (g, "#f3f2d9"), (target, "#9fe8a5")):
                    draw.point((round(x), y), fill=color)
            for metric, item in result["measurements"].items():
                if item["status"] == "fail":
                    y = round(view["origin_px"][1] - item["height_cm"] * view["px_per_m"] / 100 - 0.5)
                    match = next((point for point in trace if point[0] == y), None)
                    if match:
                        x = match[2]
                        draw.ellipse((x - 3, y - 3, x + 3, y + 3),
                                     outline="#ff655e" if item["value"] > 0 else "#f8cd57")
        raw_depth = {}
        depth_ready = bd is not None and gd is not None
        semantic = raster(base, view["semantic_mask"], "labels", size) if depth_ready and view.get("semantic_mask") else None
        for zone, setting in spec.get("depth", {}).items():
            value, coverage, coords = zone_depth(bd, gd, view, setting, semantic, bm, gm) if depth_ready else (None, 0, [])
            raw_depth[zone] = value
            residual = None if value is None else value - numeric(setting["ease_cm"], "depth ease")
            status = limits_status(residual, setting["offset_cm"])
            checks[zone] = dict(coverage=coverage, measurements={
                "depth_offset_cm": dict(value=residual, outward_cm=value, ease_cm=setting["ease_cm"],
                                        bounds=setting["offset_cm"], status=status)
            })
            if status == "fail":
                ink = "#ff655e" if residual > 0 else "#f8cd57"
                for point in coords:
                    draw.point(point, fill=ink)
                y = min(point[1] for point in coords)
                draw.text((min(marks.width - 106, max(point[0] for point in coords) + 4), y - 3),
                          f"{zone} {residual:+.2f} cm", fill=ink)
        for zone, setting in spec.get("contrast", {}).items():
            chest = [raw_depth.get(key) for key in setting["upper"]]
            belly = [raw_depth.get(key) for key in setting["lower"]]
            if not chest or not belly:
                raise ValueError(f"{zone}: contrast requires upper and lower probes")
            raw = None if None in chest + belly else statistics.median(chest) - statistics.median(belly)
            value = None if raw is None else raw - numeric(setting["ease_diff_cm"], "contrast ease")
            checks[zone] = dict(measurements={
                "contrast_cm": dict(value=value, outward_difference_cm=raw, bounds=setting["offset_cm"],
                                    status=limits_status(value, setting["offset_cm"]))
            })
        statuses = Counter(item["status"] for row in checks.values() for item in row["measurements"].values())
        status = "fail" if statuses["fail"] else "unmeasured" if statuses["unmeasured"] or not statuses else "pass"
        results[name] = dict(status=status, checks=checks)
        if overlay:
            if Path(name).name != name or Path(stage).name != stage:
                raise ValueError("view and stage names must be plain file labels")
            draw.text((5, 5), f"{name} | {stage} | {status}", fill="white")
            draw.text((5, size[1] - 15), "Body cyan / target green / candidate white", fill="white")
            marks.save(overlay / f"{stage}-{name}.png")
    statuses = {result["status"] for result in results.values()}
    return dict(status="fail" if "fail" in statuses else "unmeasured" if not statuses or "unmeasured" in statuses else "pass",
                stage=stage, views=results)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--contract", type=Path, required=True)
    parser.add_argument("--stage", required=True)
    parser.add_argument("--russian-man-export", action="store_true")
    parser.add_argument("--overlay", type=Path)
    args = parser.parse_args(argv)
    try:
        overlay = args.overlay.resolve() if args.overlay else None
        if overlay:
            if not overlay.is_relative_to(PREVIEWS):
                parser.error("overlay output must be under local/screenshots/body-fit")
            overlay.mkdir(parents=True, exist_ok=True)
        report = json.loads(args.report.read_text(encoding="utf-8"))
        contract = json.loads(args.contract.read_text(encoding="utf-8"))
        if args.russian_man_export:
            report = russian_man_export(report, args.report.parent, contract["author_profile"])
        result = evaluate(report, contract, args.stage, args.report.parent, overlay)
    except (OSError, ValueError, TypeError, KeyError) as error:
        parser.exit(2, f"Invalid silhouette input: {error}\n")
    print(json.dumps(result, indent=2))
    return {"pass": 0, "fail": 1, "unmeasured": 3}[result["status"]]


if __name__ == "__main__":
    raise SystemExit(main())
