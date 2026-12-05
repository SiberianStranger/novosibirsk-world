"""87-Motors Vaz-21099, source-specific component selection and axle calibration."""
import numpy as np

# Source wheel and bumper centres, in the world frame of the untouched GLB.
STATIONS = [-2.38323, -1.27083, 1.45164, 2.33416]
ROAD = [-2.19, -1.23, 1.23, 2.015]
SCALE = np.array([1.65 / 1.83192, 1.40 / 1.4726, 2.46 / 2.72247])


def calibrated(xyz):
    coords = xyz * SCALE
    coords[:, 2] = np.interp(xyz[:, 2], STATIONS, ROAD)
    return coords


def component(i, m):
    if m == 5:
        return 'paint', 'white', 1
    if m == 15:
        return 'glass', 'glass', 1
    if i in (90, 107):
        return 'brake', 'red', 1
    if i in (62, 102, 150, 173):
        return 'trim', 'amber', 1
    if i in (149, 172):
        return 'trim', 'light', 1
    if i in (30, 55, 58, 84, 98, 105, 110, 118, 132, 135, 158, 167, 213, 215):
        return 'trim', 'black', 1
    if i in (54, 57, 87, 144):
        return 'trim', 'darksteel', .12
    if i in (97, 104, 109, 131, 166):
        return 'trim', 'steel', .25
    if i in (28, 34, 35, 39, 42, 43, 45, 46, 48, 49, 92, 93, 116, 127, 163, 164,
             187, 191, 192, 193, 196, 197, 198, 200, 201, 202, 217, 218):
        return 'trim', 'fabric' if m in (13, 14, 18) and i != 28 else 'black', .18 if i != 116 else .04
