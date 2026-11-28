"""Synthetic measurement and topology fixtures for the character fit checker."""

import math
import unittest

from tools.assets import body_fit


class BodyFitTests(unittest.TestCase):
    def test_pchip_preserves_monotone_expansion_at_uneven_stations(self):
        knots = [(0, 8), (1, 9.5), (3.4, 9.7), (5, 11)]
        curve = body_fit.pchip(knots)
        self.assertEqual([curve(s) for s, _ in knots], [v for _, v in knots])
        sampled = [curve(s / 10) for s in range(51)]
        self.assertEqual(sampled, sorted(sampled))
        with self.assertRaises(ValueError):
            curve(5.1)

    def test_dense_profiles_detect_wedge_shoulder_and_uniform_pinch(self):
        source = [(0, 9), (2, 9.4), (4, 11), (6, 12.4), (8, 12)]
        reference = body_fit.pchip(source)
        natural = [(s, reference(s) + 0.7) for s in range(9)]
        waist = [(s, value - {3: 0.3, 4: 2.1, 5: 0.5}.get(s, 0)) for s, value in natural]
        square = [(s, value + {2: 0.9, 3: 0.9, 4: 0.9}.get(s, 0)) for s, value in natural]
        narrow = [(s, value - 2) for s, value in natural]
        spec = dict(max_step=1, span=[0, 8], ease=[(0, 0.7), (8, 0.7)],
                    limits=dict(offset=1.2, slope=0.35, slope_jump=0.4, curvature=0.45))
        names = ("waist.left.lateral", "shoulder.right.front", "waist.right.lateral")
        metadata = dict(units="cm", pose="bind", frame="egocentric", scale=1.024)
        contract = dict(**metadata, profiles={
            name: {**spec, "pose": "neutral"} if name.startswith("shoulder.") else spec for name in names
        })
        report = dict(**metadata, profiles={
            name: dict(body=source, ease=[(0, 0.7), (8, 0.7)], before=defect, after=natural)
            for name, defect in zip(names, (waist, square, narrow))
        })
        report["profiles"]["shoulder.right.front"]["pose"] = "neutral"
        before = {r["name"]: r["status"] for r in body_fit.evaluate_profiles(report, contract, "before")}
        self.assertEqual(before["waist.left.lateral.offset"], "out_of_range")
        self.assertEqual(before["waist.left.lateral.slope_jump"], "out_of_range")
        self.assertEqual(before["shoulder.right.front.offset"], "pass")
        self.assertEqual(before["shoulder.right.front.curvature"], "out_of_range")
        self.assertEqual(before["waist.right.lateral.slope"], "pass")
        self.assertEqual(before["waist.right.lateral.offset"], "out_of_range")
        self.assertTrue(all(r["status"] == "pass" for r in body_fit.evaluate_profiles(report, contract, "after")))

        for field, supplied in (("units", "m"), ("pose", "walk.12"), ("scale", 1.0), ("frame", "world")):
            with self.subTest(field=field), self.assertRaises(ValueError):
                body_fit.evaluate_profiles({**report, field: supplied}, contract, "after")

    def test_hem_suppresses_derivatives_not_absolute_profile(self):
        data = dict(body=[(0, 10), (10, 10)], ease=[(0, 0), (10, 0)],
                    candidate=[(s, 12 if s == 5 else 10) for s in range(11)])
        report = dict(units="cm", pose="bind", profiles={"waist": data})
        spec = dict(max_step=1, ease=0, limits=dict(offset=1, slope=0.35, slope_jump=0.4, curvature=0.45),
                    joints=[dict(at=5, radius=0.2, reason="hem")])
        results = body_fit.evaluate_profiles(report, dict(units="cm", pose="bind", profiles={"waist": spec}), "candidate")
        self.assertEqual([r["status"] for r in results], ["out_of_range", "pass", "pass", "pass"])
        self.assertIn("hem", results[-1]["intentional_features"])

    def test_source_body_is_checked_side_by_side_without_forcing_symmetry(self):
        ref = {"body.left.leg_length": 84, "body.right.leg_length": 85.2}
        current = {"body.left.leg_length": 84.5, "body.right.leg_length": 85.5}
        report = {"samples": {"source": ref, "bind.lod0": current}}
        results = {r["name"]: r["status"] for r in body_fit.evaluate(report, {"checks": body_fit.body_checks()})}
        self.assertEqual(results["body.lod0.left.leg_length"], "pass")
        self.assertEqual(results["body.lod0.right.leg_length"], "pass")
        self.assertEqual(results["body.lod0.chest_perimeter"], "unmeasured")

    def test_phase_clearance_and_lod_drift_use_separate_references(self):
        report = {"samples": {
            "walk.04.lod0": {"left.calf.width": 13.0, "signed_clearance": 0.2},
            "walk.04.lod2": {"left.calf.width": 10.8, "signed_clearance": -0.21},
        }}
        checks = [
            body_fit.rule("drift", ["walk.04.lod2", "left.calf.width"], ["walk.04.lod0", "left.calf.width"], (-1, 1)),
            dict(name="penetration", measure=["walk.04.lod2", "signed_clearance"], min=-0.1),
        ]
        results = body_fit.evaluate(report, {"checks": checks})
        self.assertEqual([r["status"] for r in results], ["out_of_range", "out_of_range"])
        self.assertAlmostEqual(results[0]["value"], -2.2)

    def test_sections_apply_scale_and_missing_side_cannot_pass(self):
        row = dict(sectionCm=29, side="left", bodyWidthDepthGirthCm=[12, 10, 32],
                   garmentWidthDepthGirthCm=[15, 14, 44])
        report = body_fit.legacy_sections({"jeans0": [row]}, 1.024)
        results = {r["name"]: r for r in body_fit.evaluate(report, body_fit.wardrobe_contract())}
        self.assertAlmostEqual(results["bind.lod0.jeans.29.left.width.ease"]["value"], 3.072)
        self.assertEqual(results["bind.lod0.jeans.29.right.width.ease"]["status"], "missing")
        with self.assertRaises(ValueError):
            body_fit.legacy_sections({"jeans0": [row, row]}, 1)

    def test_footwear_inside_can_fail_even_when_sole_and_fit_foot_pass(self):
        report = {"samples": {}}
        shoe = dict(lod=0, externalSoleWidthLengthCm=[11.7, 30], exteriorHeelMarginCm=0.5,
                    exteriorToeMarginCm=2.3, internalWidthLengthCm=[10.0, 26.9])
        row = dict(side="left", sourceFootCm=[10.8, 29.6], fitFootCm=[10.8, 27.2], lods=[shoe])
        body_fit.attach_footwear(report, [row])
        results = {r["name"]: r["status"] for r in body_fit.evaluate(report, {"checks": body_fit.footwear_checks()})}
        self.assertEqual(results["fit.left.clarks_eu43"], "pass")
        self.assertEqual(results["bind.lod0.left.sole.length"], "pass")
        self.assertEqual(results["bind.lod0.left.sole.length_consistency"], "pass")
        self.assertEqual(results["bind.lod0.left.internal.length.allowance"], "out_of_range")
        self.assertEqual(results["bind.lod1.left.internal.length.allowance"], "unmeasured")
        self.assertEqual(results["bind.lod1.left.sole.length"], "missing")

    def test_closed_mesh_removed_face_and_declared_opening(self):
        tetrahedron = [(0, 2, 1), (0, 1, 3), (1, 2, 3), (2, 0, 3)]
        boundary = "topology.unexpected_boundary_edges"
        self.assertEqual(body_fit.edge_audit(tetrahedron)[boundary], 0)
        self.assertEqual(body_fit.edge_audit(tetrahedron[1:])[boundary], 3)
        allowed = [(0, 2), (2, 1), (1, 0)]
        self.assertEqual(body_fit.edge_audit(tetrahedron[1:], allowed)[boundary], 0)
        bad = body_fit.edge_audit([*tetrahedron, (0, 1, 4), (5, 5, 6)])
        self.assertEqual(bad["topology.nonmanifold_edges"], 1)
        self.assertEqual(bad["topology.repeated_index_faces"], 1)

    def test_invalid_numbers_and_duplicate_checks_rejected(self):
        check = dict(name="height", measure=["bind", "body.height"], min=0)
        for invalid in (True, math.nan, math.inf):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                body_fit.evaluate({"samples": {"bind": {"body.height": invalid}}}, {"checks": [check]})
        with self.assertRaises(ValueError):
            body_fit.evaluate({"samples": {}}, {"checks": [check, check]})


if __name__ == "__main__":
    unittest.main()
