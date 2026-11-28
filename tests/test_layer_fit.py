import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "assets"))
from layer_fit import reappearing_layer

class GarmentLayerOrder(unittest.TestCase):
    def test_belt_below_hem_and_skin_above_collar(self):
        self.assertEqual(reappearing_layer([[1],[1],[2],[2],[3],[3]],{2},{1,3})['status'],'pass')

    def test_skin_or_belt_visible_through_fabric(self):
        for inner in [1,3]:
            result=reappearing_layer([[2],[inner],[inner],[2]],{2},{inner})
            self.assertEqual(result['maximum_reappearance_px'],2)
            self.assertEqual(result['status'],'fail')

    def test_disconnected_body_and_missing_fabric(self):
        self.assertEqual(reappearing_layer([[2],[1],[1],[0],[2]],{2},{1})['status'],'pass')
        self.assertEqual(reappearing_layer([[1],[1]],{2},{1})['status'],'unmeasured')
