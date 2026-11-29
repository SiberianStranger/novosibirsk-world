# Checking the fit of a character's clothes and shoes

`body_fit.py` checks numerical measurements against acceptance conditions. The model and its images remain with the measurement provider. In CI, a report with numbers and a verification contract are enough. Limits are set for a specific character, cut and export format. Asymmetry is maintained by comparing each centimeter measurement with a standard on the same side.

## Reference measurements

Convert the original model and the candidate into one game coordinate system. For the first series of measurements, the posture and position of the feet are the same. The upper point for growth is on the scalp, the lower corresponds to the supporting plane of the bare foot. The coordinates of the hair and outer sole are not included in body height. The width of the shoulders is measured between the bone landmarks of the shoulders, and the chest and pelvis along the sections specified in the body passport. Store section heights and contour selection rules along with the report.

The length of the leg is determined by the same landmarks of the pelvis and the supporting point of the foot. Measure the circumferences of the thigh, knee and calf across the axis of the corresponding segment. Record the girth from the sewing measure and the perimeter of the convex shell of the cut in different fields. For clothing, use the same section and the same side. The allowance is equal to the clothing size minus the body size. A positive difference in width or perimeter does not in itself confirm the absence of wall intersection.

| Body measurement from field `source` | Trial tolerance for changes during transfer, see |
| --- | ---: |
| Growth | ±0,6 |
| Shoulder width | ±0,8 |
| Perimeters of the chest and pelvis | ±1,5 |
| Length of each leg | ±0,6 |
| Thigh perimeter | ±1,2 |
| Knee and calf perimeters | ±1,0 |

These are the tolerances for maintaining the shape when transferring a given model. In the project they are available through `body_checks()` for measurements `body.height`, `body.shoulder_width`, `body.chest_perimeter`, `body.hip_perimeter` and `body.{left,right}.{leg_length,thigh_perimeter,knee_perimeter,calf_perimeter}`. Existing export sections contain width, depth, and convex perimeter. A separate export is required for a complete set of landmarks. The dimensions of the original mesh in GLB are used only as geometric boundaries before specifying anatomical landmarks.

## Example with current clothes

In `section-measurements.json`, the original units correspond to centimeters of the scene. For the current character, the lengths are multiplied by 1.024. Sections of jeans were taken at heights of 29, 44, 60 and 66 original centimeters on each side. Sections of the torso extend at 89, 97 and 108 cm. At the sleeves, distances of 10, 14 and 16 cm are measured along the humerus. For this model, the working allowance intervals are 0.5–10 cm in width, 0.5–8 cm in depth and 3–22 cm along the convex perimeter. The permissible shift relative to LOD0 is 1.5 cm in width and depth, 3 cm around the perimeter. For other cuts, use your own contract and spacing.

```powershell
$asset = 'local/research/model-downloads/russian-man'
python tools/assets/body_fit.py "$asset/section-measurements.json" --wardrobe-sections --foot-measurements "$asset/foot-measurements.json"
```

The first run produced 297 results within the contract. When repeating measurements after editing the profile, 284 results fell within the limits, 13 went beyond them. In both measurements, 24 inner shoe comparisons have the status `unmeasured`. The release contract may make these measurements mandatory. Height, shoulder width, leg lengths, seam continuity and animation phases require their own series of measurements.

## Foot and shoes

Size 43 for the image is taken according to the Clarks men's chart. In this table, the men's EU 43 corresponds to a foot length of 272 mm. The designation "43" refers to this image and the selected table. To measure, use the distance from the extreme point of the heel to the longest toe, separately for the left and right feet. [Clarks Men's Chart and Measurement Method](https://www.clarks.com/en-gb/fitguide).

In the original body, the foot length on the right is 29.60 cm, on the left 29.68 cm. For shoe fitting, a contour of 27.20 cm in length is selected, maintaining a width of 10.79 cm. The outer sole of the candidate is 29.91–30.02 cm in length and 11.74–11.78 cm in width in the measured LODs. The outer ridges towards the toe and heel refer to the projection of the sole. To check the internal space, you need to independently measure the useful contour of the block or the internal surface in the same local system. The `internalWidthLengthCm` field conveys this measurement in the order “width, length”. For this shoe, the trial stock for the internal length is 0.6–1.8 cm relative to the fit contour, for the width 0–1.0 cm. These limits are set by the project for the selected shoe shape.

## Frames, seams and intersection areas

Match different LODs on the same pedestrian frame with the same applied animation. For `Idle` and `Walk`, start with 17 uniform phases, including the extreme frames and separately the moments of knee extension and foot support. Comparison of phases of one LOD is carried out according to the values in the local frame of the joint or according to separately specified limit values. This way, knee tilt and shoulder rotation do not translate into changes in length. Do not average the results across phases, since the intersection may only appear at one step.

For mesh checking, `edge_audit()` counts edges with one incident triangle and no resolved boundary. Before checking, sew the duplicate vertices that appeared when splitting UVs and normals, only on real seams. Write down the neckline, cuffs and hem of the garment within the acceptable limits. Edges with more than two triangles and faces with repeating indices are taken into account separately. Using this test you can find index gaps. Geometric self-intersections require a separate test.

In the area with the agreed surface direction, measure the marked gap between the skin and clothing. A positive sign indicates stock, a negative sign indicates penetration. The measurement method, sampling step and permissible error are included in the model contract. In open areas with a controversial sign, indicate the gap in the data and check the problem area at magnification. To strictly check intersections, a separate test of the triangles of the two meshes is required, taking into account acceptable contacts at the cuffs and joints. `body_fit.py` accepts the numerical results of such a check.

## Contract for other characters

The report is stored in the `samples` dictionary. The pattern key denotes the pose and LOD, the measure key denotes the location and the measured value. `measure` and `reference` contain a pair of `[sample, metric]` in the contract. Linking to `reference` turns the test into a difference test. Without reference, `min` and `max` refer to the measurement itself. Borders are included. A missing mandatory measurement returns `missing`, an optional measurement returns `unmeasured`. You can use centimeters for length and integers for counters, denoting the unit with the field `unit`. The values are converted to the same units on the exporter's side before comparison.

```json
{
  "samples": {
    "source": {"body.height": 173.2},
    "bind.lod0": {"body.height": 173.5},
    "walk.04.lod2": {"left.knee.signed_clearance": -0.14}
  }
}
```

```json
{
  "checks": [
    {"name": "stature", "measure": ["bind.lod0", "body.height"], "reference": ["source", "body.height"], "min": -0.6, "max": 0.6},
    {"name": "knee_clearance", "measure": ["walk.04.lod2", "left.knee.signed_clearance"], "min": -0.1}
  ]
}
```

```text
python tools/assets/body_fit.py report.json --contract contract.json --json
python -m unittest discover -s tests -p test_body_fit.py
```

Completion code 0 corresponds to passing mandatory conditions, 1 means limit violation or absence of mandatory measurement, 2 means input data error. For an additional set of measurements, you can transfer `--supplement`. Repeated determination of one measurement is prohibited.

## Waist and shoulder profiles

For the waist, remove strips from the bottom ribs through the waistband and pelvis to the top of each thigh. For the shoulders, draw stripes from the neck through the acromion to the outside of the deltoid muscle. Write down the front, back, outer sides and each side separately. At the branching of the pelvis, switch to the side of the corresponding leg. Take sections along each profile with a given step in a general position and a common reference system. The `[s, x]` measure contains a longitudinal station and an outward surface coordinate, both in centimeters. On the opposite side the direction of `x` also faces outwards. It is advisable to take stations before and after editing from the same measurement grid.

In the `profiles` report, each band name corresponds to `body` and one or more variants, such as `before` and `after`. The original skin serves as a standard for the form. The addition of a specific pattern is written in the contract as a constant number or a set of reference points `ease`. Measurement of the difference between finished garments and leather can be kept separately for graphs. This measurement is not used when calculating the standard.

At the intervals between the reference points, the original profile and allowance are restored by shape-preserving piecewise cubic interpolation PCHIP. At each station, the sum of these curves is subtracted from the clothing coordinates. The report includes the largest deviation in absolute value and its station. At adjacent stations the difference slope is calculated, at a pair of adjacent intervals the slope jump and the change in slope per centimeter are calculated. This checks the width of the silhouette and the smoothness of the transitions. A smooth but too narrow silhouette violates the absolute deviation limit. The implementation uses the Python standard library. [PCHIP formulas](https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.PchipInterpolator.html).

In the contract, for each strip, set `max_step`, `ease` and the limits `offset` in cm, `slope` and `slope_jump` in cm/cm, `curvature` in 1/cm. `span` fixes the beginning and end of the strip. `units` and `pose` must be the same in the report and contract. If the contract also specifies `frame` and `scale`, these values are checked. The waistband, hem and construction seam can be marked in `joints` with the entry `{"at": 92, "radius": 0.4, "reason": "hem"}`. Derivatives crossing the marked area are excluded taking into account the reason. Absolute retreat is checked at all stations. For a deliberately protruding hem, its volume should be included in an independent allowance curve.

`body-fit-profile-contract.json` sets 12 mandatory stripes for the current character. A trial increment to the surface coordinate of 1.3 cm is taken from the free polo task and is used as a guide for the continuous silhouette with jeans. For the shoulder, a deviation of up to 1.2 cm is allowed, for the waist-hip transition up to 1.5 cm. The limits of slopes and jumps are fixed before reading the candidate’s results. Responses serve as the basis for checking a specific section with the type of model and clothing data. [Profile Contract](body-fit-profile-contract.json).

The `waistHip` stripes extend in height from 58.470 to 115.814 playing cm, in 0.512 cm increments. For the `shoulderChain`, the height of the top surface is measured after being adjusted to a neutral pose. The stations run from 6.656 to 26.624 cm laterally from the centerline. The front, middle and rear stripes lie at three fixed depth coordinates. This frame of reference refers to the silhouette of the shoulder. Sleeve sections across the humerus are checked separately.

```powershell
$asset = 'local/research/model-downloads/russian-man'
$contract = 'docs/research/body-fit-profile-contract.json'
python tools/assets/body_fit.py "$asset/dense-fit-profiles.json" --contract $contract --profiles before --json
python tools/assets/body_fit.py "$asset/dense-fit-profiles.json" --contract $contract --profiles rejected --json
python tools/assets/body_fit.py "$asset/dense-fit-profiles.json" --contract $contract --profiles after --json
```

In the deviated dark set at station 85.606 cm, the deviation of the posterior surface of the pelvis from the standard was −5.506 cm on the left and −5.277 cm on the right. The first edit reduced these deviations to −0.48 and −0.50 cm, respectively. At the same time, the measurement revealed a new outlier of +14.235 cm on the right front strip at a height of 87.142 cm. When adjusting the inclined hem, part of the section was taken as a closed contour. When editing calculations, full sections are used. Overshoot is checked by absolute deviation even near the hem.

### Repeated measurement

The table compares identical stations of the dark set before editing and after correcting the incomplete section. Maximums are given across the entire belt or shoulder and may apply to different stations. The contract remained the same.

| Measured value | Rejected dark kit | After correction |
| --- | ---: | ---: |
| Pelvis rear left, 85.606 cm | −5.506 cm | −0.477 cm |
| Pelvis rear right, 85.606 cm | −5.277 cm | −0.502 cm |
| Right front hem stripe, 87.142 cm | +1.883 cm | −0.146 cm |
| Maximum incline jump at the waist | 13.820 cm/cm | 1.268 cm/cm |
| Maximum absolute belt retreat | 5.506 cm | 1.417 cm |
| Right shoulder middle stripe, 26.624 cm | +5.662 cm | +0.869 cm |
| Back stripe right shoulder, 25.600 cm | +5.477 cm | +0.360 cm |
| Maximum absolute shoulder retreat | 5.662 cm | 3.382 cm |
| Maximum shoulder tilt jump | 1.680 cm/cm | 1.188 cm/cm |

At the station of the front right band, the intermediate emission decreased from +14.235 to −0.146 cm. All six bands of the belt were within the absolute deviation limit. The sharpest jump in slope remains on the left side stripe at a height of 86.630 cm. On the shoulder, the main excess has moved to the base of the neck. In the front right lane, the setback is −3.382 cm at a distance of 6.656 cm from the center line. The external shoulder stations from the table fell within the limit of 1.2 cm.

All 12 LOD0 bands were measured, 113 stations per belt band and 40 stations per shoulder band. In the rejected dark set, all 48 maximum checks were outside the contract limits. In the repeated measurement, 10 met the limits, 38 returned `out_of_range`. The tight stripes were checked in supporting poses. The dense contour for LOD1, LOD2 and motion blocks has the status `unmeasured`.

## Checking using raster masks

The surface profile from 3D is complemented by a separate raster check. Front, back, side and three-quarter cameras capture the original body and each clothing option with the same orthographic projection. Pose, LOD, camera angle, origin, pixels per meter scale, and frame size are recorded as metadata. For new clothes, the operator selects a contract based on the character's data. The contract specifies body type, author's age and gender reference, season, layer of clothing and accepted examples. This information comes from the character's quest and passport.

`silhouette_fit.py` accepts the mask of the original body and the mask of the visible character with clothes. The masks are read as a black background and a white figure. On each line, the outer edges are compared. The side camera allows you to measure anterior and posterior deflections independently. The curves of the original body, the expected allowance and the candidate are plotted on the mask. Red marks local excesses, yellow marks dips. The test also measures the maximum slope jump with a given difference increment. You can set a horizontal range to separate the arm from the torso. When touching its boundary, the edge is considered unobservable.

A depth raster is needed when the outer contours coincide and the crease protrudes in the center of the frame. For body and clothing, single-channel 16-bit PNGs are exported. Zero indicates background. In the absence of a binary mask, the silhouette is taken from non-zero depth pixels or surface labels. For each corresponding pixel within both silhouettes, the code is converted to centimeters. A positive difference corresponds to a displacement from the body outward. The contract specifies the height and width of the area, the expected allowance, the depth percentile, and the minimum proportion of observed pixels. Additional PNG tags can highlight the desired surface via `semantic_id`. To do this, you need a general zone mask in camera coordinates, with integer identifiers from 0 to 255.

### Summer polo

For an adult character P1, three stripes of the chest pass at heights of 109.7, 114.8 and 119.9 cm, three stripes of the abdomen at 92.3, 98.4 and 104.6 cm. The stripes occupy the central 16 cm in width, the height of each stripe is 1.5 cm. The design increase of 1.3 cm is subtracted from the 80th percentile of the outer protrusion. Then The median increases on the chest and abdomen are compared. The allowed deviation in each strip is from −1.0 to +1.5 cm, the permissible additional contrast between the chest and abdomen is ±1.4 cm. Thus, the natural difference in depth in the original body is preserved even with pronounced breasts. [Summer polo contract](silhouette-fit-mature-polo.json).

The `--russian-man-export` adapter reads `cameras.json` and files like `body-front.mask.png`, `candidate-front.mask.png`, `body-front.depth.png`, `candidate-front.depth.png`. For the rejected version, `rejected` is used in the names. For another exporter, it is enough to send a general report with fields `author_profile` and `views`. Each chamber stores `camera`, `angle_deg`, `pose`, `lod`, `px_per_m`, `origin_px`, `canvas_px`, `body_mask` and `stages`, where the stage key refers to `mask` and, if present, to `depth`. For depth measurement, `body_depth`, `depth_cm_per_code` and `outward_depth_sign` are added. Settings and a list of fields to be accurately verified are specified separately in the contract.

```powershell
$source = 'local/research/model-downloads/russian-man/fit-depth/cameras.json'
$contract = 'docs/research/silhouette-fit-mature-polo.json'
python tools/assets/silhouette_fit.py $source --russian-man-export --contract $contract --stage rejected --overlay local/screenshots/body-fit
python tools/assets/silhouette_fit.py $source --russian-man-export --contract $contract --stage candidate --overlay local/screenshots/body-fit
python -m unittest discover -s tests -p test_silhouette_fit.py
```

The utility needs the Pillow library. Numeric JSON is printed to standard output and PNGs are stored in `local/screenshots/body-fit`. Code 0 means `pass`, code 1 means at least one `fail`, code 3 means `unmeasured` if there are no known violations. Code 2 indicates a data error. The synthetic test retains the wide original torso and the same external frontal contour. An additional four-centimeter protrusion inside the chest is detected in depth.

For the release version of November 29, 2026, paired masks and depth maps were produced in four orthographic projections. At three chest heights, the fabric of the deflected polo protruded beyond the surface of the body by 1.84, 1.39 and 2.10 cm. For the release polo, the gaps were 1.33, 1.38 and 1.49 cm. At three belly heights, 1.16, 1.19 and 1.11 cm were obtained. All six values fit within the tolerance. In checking the overall contour at a height of 119.7 cm, the right side in front and the left side in back went beyond the lower border by 0.1 cm. [Model data sheet and strip sizes](../../assets/source/russian-man.md)

Function `reappearing_layer` checks the order of layers based on the marked image. In the collar area, she finds skin that is visible between two sections of fabric of the same column. At the waist, she also finds the leather of the belt between the sections of the polo. The open neck and belt below the hem give the usual layering sequence. Local inspection removes the belt and collar from the side and back at 2mm per pixel increments. Stripes of two pixels or more in length are saved in the report with coordinates. [Verification code](../../tools/assets/layer_fit.py)
