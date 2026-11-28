"""Check a character measurement report against an explicit fit contract."""

import argparse
from bisect import bisect_right
from collections import Counter
import json
import math
from pathlib import Path


SECTION_PLANES = {
    "polo": ((10, 14, 16), ("left", "right")),
    "torso": ((89, 97, 108), ("both",)),
    "jeans": ((29, 44, 60, 66), ("left", "right")),
}
SECTION_METRICS = ("width", "depth", "convex_perimeter")


def number(value, label):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError(f"{label}: expected a finite number")
    return value


def legacy_sections(data, scale):
    """Normalise the current wardrobe export to gameplay centimetres."""
    if number(scale, "scale") <= 0:
        raise ValueError("scale must be positive")
    samples = {f"bind.lod{lod}": {} for lod in range(3)}
    for lod in range(3):
        for area, (positions, sides) in SECTION_PLANES.items():
            key = f"{area}{lod}"
            seen = set()
            for row in data.get(key, []):
                plane, side = row["sectionCm"], row["side"]
                if plane not in positions or side not in sides or (plane, side) in seen:
                    raise ValueError(f"{key}: invalid or repeated section {plane}/{side}")
                seen.add((plane, side))
                for surface in ("body", "garment"):
                    values = row[f"{surface}WidthDepthGirthCm"]
                    if len(values) != 3:
                        raise ValueError(f"{key}/{plane}/{side}: expected width, depth and perimeter")
                    for metric, value in zip(SECTION_METRICS, values):
                        if number(value, key) <= 0:
                            raise ValueError(f"{key}/{plane}/{side}: non-positive {metric}")
                        samples[f"bind.lod{lod}"][f"{surface}.{area}.{plane}.{side}.{metric}"] = value * scale
    return {"samples": samples}


def wardrobe_contract():
    """Review bounds for this character's polo and straight jeans, in game cm."""
    checks = []
    # Visual acceptance bands for the authored pattern at rest. LOD tolerances
    # catch thinning during simplification without treating body asymmetry as a defect.
    for area, (planes, sides) in SECTION_PLANES.items():
        for plane in planes:
            for side in sides:
                field = f"{area}.{plane}.{side}"
                for metric, limits in {
                    "width": (0.5, 10), "depth": (0.5, 8), "convex_perimeter": (3, 22)
                }.items():
                    garment = f"garment.{field}.{metric}"
                    body = f"body.{field}.{metric}"
                    for lod in range(3):
                        sample = f"bind.lod{lod}"
                        checks.append(rule(f"{sample}.{field}.{metric}.ease", [sample, garment],
                                           [sample, body], limits))
                        if lod:
                            drift = 3 if metric == "convex_perimeter" else 1.5
                            checks.append(rule(f"{sample}.{field}.{metric}.drift", [sample, garment],
                                               ["bind.lod0", garment], (-drift, drift)))
    return {"checks": checks}


def body_checks():
    """Optional landmark measurements for the authored body in game cm."""
    tolerances = {"height": 0.6, "shoulder_width": 0.8, "chest_perimeter": 1.5, "hip_perimeter": 1.5}
    for side in ("left", "right"):
        for metric, tolerance in {
            "leg_length": 0.6, "thigh_perimeter": 1.2, "knee_perimeter": 1.0, "calf_perimeter": 1.0,
        }.items():
            tolerances[f"{side}.{metric}"] = tolerance
    return [
        {**rule(f"body.lod{lod}.{metric}", [f"bind.lod{lod}", f"body.{metric}"],
                ["source", f"body.{metric}"], (-tolerance, tolerance)), "optional": True}
        for lod in range(3) for metric, tolerance in tolerances.items()
    ]


def rule(name, measure, reference, limits):
    return dict(name=name, measure=measure, reference=reference, min=limits[0], max=limits[1], unit="cm")


def attach_footwear(report, rows):
    """Add the wardrobe's independently measured sole and fit-foot rows."""
    samples = report["samples"]
    fit = samples.setdefault("fit", {})
    source = samples.setdefault("source", {})
    seen = set()

    def put_pair(sample, group, side, values):
        width, length = values
        for axis, value in (("width", width), ("length", length)):
            if number(value, group) <= 0:
                raise ValueError(f"{group}/{side}: non-positive {axis}")
            sample[f"{group}.{side}.{axis}"] = value

    for row in rows:
        side = row["side"]
        if side not in ("left", "right") or side in seen:
            raise ValueError(f"invalid or duplicate footwear side: {side!r}")
        seen.add(side)
        put_pair(source, "foot", side, row["sourceFootCm"])
        put_pair(fit, "foot", side, row["fitFootCm"])
        lods = set()
        for shoe in row["lods"]:
            lod = shoe["lod"]
            if type(lod) is not int or lod not in range(3) or lod in lods:
                raise ValueError(f"{side}: invalid or repeated footwear LOD {lod!r}")
            lods.add(lod)
            sample = samples.setdefault(f"bind.lod{lod}", {})
            put_pair(sample, "sole", side, shoe["externalSoleWidthLengthCm"])
            for end in ("Heel", "Toe"):
                sample[f"sole.{side}.{end.lower()}_margin"] = number(shoe[f"exterior{end}MarginCm"], end)
            sample[f"sole.{side}.length_consistency"] = (
                sample[f"sole.{side}.length"] - fit[f"foot.{side}.length"]
                - sample[f"sole.{side}.heel_margin"] - sample[f"sole.{side}.toe_margin"]
            )
            if "internalWidthLengthCm" in shoe:
                put_pair(sample, "shoe_internal", side, shoe["internalWidthLengthCm"])


def footwear_checks():
    checks = []
    for side in ("left", "right"):
        # Clarks adult men's EU 43 foot length and this specific street-shoe pattern.
        checks.append(dict(name=f"fit.{side}.clarks_eu43", measure=["fit", f"foot.{side}.length"], min=27.1, max=27.3))
        checks.append(rule(f"fit.{side}.width_from_source", ["fit", f"foot.{side}.width"],
                           ["source", f"foot.{side}.width"], (-0.2, 0.2)))
        for lod in range(3):
            sample = f"bind.lod{lod}"
            prefix = f"{sample}.{side}"
            for metric, bounds in {
                "length": (29.5, 30.5), "width": (11.4, 12.2), "heel_margin": (0.2, 0.9),
                "toe_margin": (1.8, 2.8), "length_consistency": (-0.08, 0.08),
            }.items():
                checks.append(dict(name=f"{prefix}.sole.{metric}", measure=[sample, f"sole.{side}.{metric}"],
                                   min=bounds[0], max=bounds[1]))
            for axis, bounds in (("width", (0, 1.0)), ("length", (0.6, 1.8))):
                inside = f"shoe_internal.{side}.{axis}"
                checks.append({**rule(f"{prefix}.internal.{axis}.allowance", [sample, inside],
                                      ["fit", f"foot.{side}.{axis}"], bounds), "optional": True})
                checks.append({**rule(f"{prefix}.internal.{axis}.within_sole", [sample, f"sole.{side}.{axis}"],
                                      [sample, inside], (0, 3)), "optional": True})
                if lod:
                    checks.append(rule(f"{prefix}.sole.{axis}.drift", [sample, f"sole.{side}.{axis}"],
                                       ["bind.lod0", f"sole.{side}.{axis}"], (-0.3, 0.3)))
    return checks


def evaluate(report, contract):
    """Return individual results. Optional unavailable metrics stay visible."""
    samples = report["samples"]
    names = set()
    results = []
    for check in contract["checks"]:
        name = check["name"]
        if not isinstance(name, str) or not name or name in names:
            raise ValueError(f"invalid or repeated check name: {name!r}")
        names.add(name)
        if "min" not in check and "max" not in check:
            raise ValueError(f"{name}: no bounds")
        low = number(check["min"], name) if "min" in check else -math.inf
        high = number(check["max"], name) if "max" in check else math.inf
        if low > high:
            raise ValueError(f"{name}: min exceeds max")

        def lookup(address):
            if not isinstance(address, list) or len(address) != 2 or not all(isinstance(v, str) and v for v in address):
                raise ValueError(f"{name}: address must contain a sample and a metric")
            sample, metric = address
            value = samples.get(sample, {}).get(metric)
            return None if value is None else number(value, f"{sample}/{metric}")

        value = lookup(check["measure"])
        baseline = lookup(check["reference"]) if "reference" in check else 0
        result = {"name": name, "unit": check.get("unit", "cm")}
        if value is None or baseline is None:
            result.update(status="unmeasured" if check.get("optional", False) else "missing", value=None)
        else:
            delta = value - baseline
            status = "pass" if low - 1e-9 <= delta <= high + 1e-9 else "out_of_range"
            result.update(status=status, value=delta)
        results.append(result)
    if not results:
        raise ValueError("contract contains no checks")
    return results


def edge_audit(triangles, intentional_boundaries=()):
    """Count unresolved edges in a mesh with shared vertex IDs across each seam."""
    allowed = {tuple(sorted(edge)) for edge in intentional_boundaries}
    edges = Counter()
    degenerate = 0
    for a, b, c in triangles:
        if len({a, b, c}) < 3:
            degenerate += 1
            continue
        edges.update(tuple(sorted(edge)) for edge in ((a, b), (b, c), (c, a)))
    return {
        "topology.unexpected_boundary_edges": sum(count == 1 and edge not in allowed for edge, count in edges.items()),
        "topology.nonmanifold_edges": sum(count > 2 for count in edges.values()),
        "topology.repeated_index_faces": degenerate,
    }


def profile_samples(rows, label):
    points = [(number(x, label), number(y, label)) for x, y in rows]
    if len(points) < 2 or any(b[0] <= a[0] for a, b in zip(points, points[1:])):
        raise ValueError(f"{label}: stations must be strictly increasing")
    return points


def pchip(points):
    """Shape-preserving cubic interpolation with limited endpoint derivatives."""
    xs, ys = zip(*points)
    h = [b - a for a, b in zip(xs, xs[1:])]
    slopes = [(b - a) / dx for dx, a, b in zip(h, ys, ys[1:])]

    def endpoint(h0, h1, d0, d1):
        slope = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
        if slope * d0 <= 0:
            return 0
        return math.copysign(min(abs(slope), 3 * abs(d0)), d0) if d0 * d1 <= 0 else slope

    tangents = [slopes[0] if len(h) == 1 else endpoint(h[0], h[1], slopes[0], slopes[1])]
    for hp, hn, dp, dn in zip(h, h[1:], slopes, slopes[1:]):
        w1, w2 = 2 * hn + hp, hn + 2 * hp
        tangents.append((w1 + w2) / (w1 / dp + w2 / dn) if dp * dn > 0 else 0)
    tangents.append(slopes[-1] if len(h) == 1 else endpoint(h[-1], h[-2], slopes[-1], slopes[-2]))

    def sample(station):
        if not xs[0] <= station <= xs[-1]:
            raise ValueError(f"profile does not cover station {station}")
        i = min(bisect_right(xs, station) - 1, len(h) - 1)
        t = (station - xs[i]) / h[i]
        return ((2*t**3 - 3*t**2 + 1) * ys[i] + (t**3 - 2*t**2 + t) * h[i] * tangents[i]
                + (-2*t**3 + 3*t**2) * ys[i+1] + (t**3 - t**2) * h[i] * tangents[i+1])
    return sample


PROFILE_UNITS = {"offset": "cm", "slope": "cm/cm", "slope_jump": "cm/cm", "curvature": "1/cm"}


def evaluate_profiles(report, contract, stage):
    """Compare each measured strip to its source outline and pattern ease."""
    if report.get("units") != "cm" or contract.get("units") != "cm":
        raise ValueError("profiles and contract must use cm")
    if not contract.get("pose") or report.get("pose") != contract["pose"]:
        raise ValueError("profile pose does not match the contract")
    for field in ("frame", "scale"):
        if field in contract and report.get(field) != contract[field]:
            raise ValueError(f"profile {field} does not match the contract")
    results = []
    for name, spec in contract["profiles"].items():
        entry = report["profiles"].get(name, {})
        max_step = number(spec["max_step"], f"{name}/max_step")
        limits = {metric: number(spec["limits"][metric], f"{name}/{metric}") for metric in PROFILE_UNITS}
        if max_step <= 0 or min(limits.values()) < 0:
            raise ValueError(f"{name}: invalid profile limits")
        available = all(entry.get(field) is not None for field in ("body", stage))
        if not available:
            status = "unmeasured" if spec.get("optional") else "missing"
            results.append(dict(name=name, status=status, value=None, unit="cm"))
            continue
        if entry.get("pose", report["pose"]) != spec.get("pose", contract["pose"]):
            raise ValueError(f"{name}: strip pose does not match the contract")
        stations = profile_samples(entry[stage], f"{name}/{stage}")
        body = pchip(profile_samples(entry["body"], f"{name}/body"))
        pattern = spec["ease"]
        if isinstance(pattern, list):
            ease = pchip(profile_samples(pattern, f"{name}/ease"))
        else:
            fixed_ease = number(pattern, f"{name}/ease")

            def ease(_station):
                return fixed_ease
        if len(stations) < 5 or any(b[0] - a[0] > max_step + 1e-9 for a, b in zip(stations, stations[1:])):
            raise ValueError(f"{name}: candidate profile lacks dense sections")
        if "span" in spec:
            first, last = (number(x, f"{name}/span") for x in spec["span"])
            if not first < last or abs(stations[0][0] - first) > 1e-6 or abs(stations[-1][0] - last) > 1e-6:
                raise ValueError(f"{name}: candidate does not match the contract span")
        exclusions = []
        for joint in spec.get("joints", []):
            at = number(joint["at"], name)
            radius = number(joint["radius"], name)
            if radius <= 0 or joint["reason"] not in ("hem", "belt", "seam"):
                raise ValueError(f"{name}: invalid intentional feature")
            exclusions.append((at - radius, at + radius, joint["reason"]))
        residual = [(s, actual - body(s) - ease(s)) for s, actual in stations]
        measurements = {"offset": residual, "slope": [], "slope_jump": [], "curvature": []}
        slopes = [((a + b)/2, (rb - ra)/(b - a), a, b) for (a, ra), (b, rb) in zip(residual, residual[1:])]
        slope_skips, turn_skips = Counter(), Counter()

        def keep(left, right, counts):
            reasons = {reason for start, end, reason in exclusions if left < end and right > start}
            counts.update(reasons)
            return not reasons

        for s, derivative, a, b in slopes:
            if keep(a, b, slope_skips):
                measurements["slope"].append((s, derivative))
        for (sa, da, a, joint), (sb, db, _, b) in zip(slopes, slopes[1:]):
            if keep(a, b, turn_skips):
                jump = db - da
                measurements["slope_jump"].append((joint, jump))
                measurements["curvature"].append((joint, jump / (sb - sa)))
        for metric, samples in measurements.items():
            skipped = None if metric == "offset" else slope_skips if metric == "slope" else turn_skips
            summary = dict(name=f"{name}.{metric}", unit=PROFILE_UNITS[metric], limit=limits[metric],
                           samples=len(samples), intentional_features=dict(skipped or {}))
            if not samples:
                results.append({**summary, "status": "unmeasured" if spec.get("optional") else "missing", "value": None})
                continue
            station, value = max(samples, key=lambda point: abs(point[1]))
            results.append({**summary, "station_cm": station, "value": value,
                            "status": "pass" if abs(value) <= limits[metric] + 1e-9 else "out_of_range"})
    if not results:
        raise ValueError("contract contains no profiles")
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--contract", type=Path)
    parser.add_argument("--wardrobe-sections", action="store_true")
    parser.add_argument("--foot-measurements", type=Path)
    parser.add_argument("--supplement", type=Path, help="Add a normalised report of extra measured metrics")
    parser.add_argument("--profiles", metavar="STAGE", help="Check dense profile samples for the named stage")
    parser.add_argument("--scale", type=float, default=1.024)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if not args.wardrobe_sections and args.contract is None:
        parser.error("--contract is required for a general measurement report")
    if args.foot_measurements and not args.wardrobe_sections:
        parser.error("--foot-measurements requires --wardrobe-sections")
    try:
        data = json.loads(args.report.read_text(encoding="utf-8"))
        if args.profiles and (args.wardrobe_sections or args.supplement or args.foot_measurements):
            parser.error("--profiles is separate from sectional and footwear reports")
        report = legacy_sections(data, args.scale) if args.wardrobe_sections else data
        contract = json.loads(args.contract.read_text(encoding="utf-8")) if args.contract else wardrobe_contract()
        if args.supplement:
            extra = json.loads(args.supplement.read_text(encoding="utf-8"))
            for sample, measurements in extra["samples"].items():
                existing = report["samples"].setdefault(sample, {})
                if duplicate := existing.keys() & measurements.keys():
                    raise ValueError(f"{sample}: supplement would replace {sorted(duplicate)}")
                existing.update(measurements)
            if not args.contract:
                contract["checks"].extend(body_checks())
        if args.foot_measurements:
            attach_footwear(report, json.loads(args.foot_measurements.read_text(encoding="utf-8")))
            if not args.contract:
                contract["checks"].extend(footwear_checks())
        results = evaluate_profiles(report, contract, args.profiles) if args.profiles else evaluate(report, contract)
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        parser.exit(2, f"Invalid fit input: {error}\n")
    summary = dict(Counter(row["status"] for row in results))
    if args.json:
        print(json.dumps({"summary": summary, "results": results}, indent=2))
    else:
        print(" ".join(f"{status}={count}" for status, count in sorted(summary.items())))
        for row in results:
            if row["status"] != "pass":
                value = "-" if row["value"] is None else f"{row['value']:.3f} {row['unit']}"
                if "station_cm" in row:
                    value += f" at {row['station_cm']:.3f} cm (limit {row['limit']:.3f} {row['unit']})"
                print(f"{row['status']} {row['name']}: {value}")
    return int(any(row["status"] in ("missing", "out_of_range") for row in results))


if __name__ == "__main__":
    raise SystemExit(main())
