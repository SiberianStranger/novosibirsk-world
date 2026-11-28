"""Synthetic raster regressions for author-profile silhouette comparisons."""

import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw

from tools.assets import silhouette_fit


class SilhouetteFitTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.folder = Path(directory.name)
        author = dict(character="synthetic", build="authored broad thorax", age_reference="adult",
                      sex_reference="authored man", season="summer", layer="polo", examples=["fixture"])
        self.mask("body.png", 24, 74)
        self.mask("fit.png", 23, 76)
        self.mask("lip.png", 23, 76, spike=True)
        self.view = dict(camera="front", pose="neutral", lod=0, px_per_m=100,
                         origin_px=[50, 90], canvas_px=[100, 100],
                         body_mask="body.png", body_depth="body-depth.png",
                         depth_cm_per_code=0.01, outward_depth_sign=-1, stages={
                             "fit": dict(mask="fit.png", depth="fit-depth.png"),
                             "bulge": dict(mask="fit.png", depth="bulge-depth.png"),
                             "lip": dict(mask="lip.png"),
                         })
        self.report = dict(author_profile=author, views={"front-neutral": self.view})
        self.spec = {key: self.view[key] for key in ("camera", "pose", "lod", "px_per_m", "origin_px", "canvas_px")}
        self.spec["require"] = list(self.spec)
        self.spec["outline"] = {"right": dict(height_cm=[35, 60], edge="image_right", ease_cm=2,
                                               min_coverage=.9, offset_cm=[-1, 1], slope_jump=[-1, 1])}
        self.spec["depth"] = {
            name: dict(height_cm=[height - 1, height + 1], x_cm=[-8, 8], ease_cm=1.3,
                       min_coverage=.9, offset_cm=[-1, 1.5])
            for name, height in (("upper", 59), ("mid", 55), ("lower", 51), ("belly", 38))
        }
        self.spec["contrast"] = {"front-bulge": dict(upper=["upper", "mid", "lower"], lower=["belly"],
                                                      ease_diff_cm=0, offset_cm=[-1.4, 1.4])}
        self.contract = dict(author_profile=author, views={"front-neutral": self.spec})
        for name in ("body", "fit", "bulge"):
            depth = Image.new("I;16", (100, 100))
            draw = ImageDraw.Draw(depth)
            # Chest is genuinely 8 cm farther out than the abdomen on the chosen body.
            for y in range(20, 72):
                chest = y < 45
                step = 0 if name == "body" else 130
                if name == "bulge" and chest:
                    step += 400
                draw.line((24, y, 74, y), fill=(2200 if chest else 3000) - step)
            depth.save(self.folder / f"{name}-depth.png")

    def mask(self, filename, left, right, spike=False):
        im = Image.new("L", (100, 100))
        draw = ImageDraw.Draw(im)
        draw.rectangle((left, 20, right, 72), fill=255)
        if spike:
            draw.line((right, 34, 81, 34), fill=255)
        im.save(self.folder / filename)

    def check(self, stage):
        return silhouette_fit.evaluate(self.report, self.contract, stage, self.folder)

    def test_natural_broad_chest_with_uniform_ease_passes(self):
        self.assertEqual(self.check("fit")["status"], "pass")

    def test_bulge_fails_depth_while_identical_front_outline_passes(self):
        result = self.check("bulge")
        checks = result["views"]["front-neutral"]["checks"]
        self.assertEqual(result["status"], "fail")
        self.assertEqual(checks["right"]["measurements"]["offset_cm"]["status"], "pass")
        self.assertAlmostEqual(checks["front-bulge"]["measurements"]["contrast_cm"]["value"], 4)

    def test_outline_local_peak_and_missing_depth_have_distinct_statuses(self):
        checks = self.check("lip")["views"]["front-neutral"]["checks"]
        self.assertEqual(checks["right"]["measurements"]["slope_jump"]["status"], "fail")
        self.assertEqual(checks["upper"]["measurements"]["depth_offset_cm"]["status"], "unmeasured")
        self.assertEqual(self.check("absent")["status"], "unmeasured")

    def test_semantic_zone_coverage_is_relative_to_labelled_pixels(self):
        labels = Image.new("L", (100, 100))
        ImageDraw.Draw(labels).rectangle((48, 30, 50, 40), fill=7)
        labels.save(self.folder / "labels.png")
        self.view["semantic_mask"] = "labels.png"
        self.spec["depth"]["upper"]["semantic_id"] = 7
        self.spec["depth"]["mid"]["semantic_id"] = 8
        checks = self.check("fit")["views"]["front-neutral"]["checks"]
        self.assertEqual(checks["upper"]["coverage"], 1)
        self.assertEqual(checks["upper"]["measurements"]["depth_offset_cm"]["status"], "pass")
        self.assertEqual(checks["mid"]["measurements"]["depth_offset_cm"]["status"], "unmeasured")

    def test_depth_without_binary_masks_still_measures_inner_chest(self):
        del self.view["body_mask"]
        del self.view["stages"]["bulge"]["mask"]
        checks = self.check("bulge")["views"]["front-neutral"]["checks"]
        self.assertAlmostEqual(checks["front-bulge"]["measurements"]["contrast_cm"]["value"], 4)

    def test_rejects_framing_or_different_author_selection(self):
        for key, value in (("px_per_m", 90), ("camera", "back"), ("pose", "walk.02"), ("lod", 1)):
            with self.subTest(key=key), patch.dict(self.view, {key: value}):
                with self.assertRaises(ValueError):
                    self.check("fit")
        self.report["author_profile"] = {**self.report["author_profile"], "layer": "winter coat"}
        with self.assertRaises(ValueError):
            self.check("fit")


if __name__ == "__main__":
    unittest.main()
