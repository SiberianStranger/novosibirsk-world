# Accepting photographic facade materials

Apply this check to photographic windows, doors, stone panels, shop fascias and repeating trims added to the city. A matching game camera proves the viewpoint. It cannot establish that perspective has been removed from the pixels on the wall.

1. Identify the physical plane. Mark four intersections on its front face in the full-resolution original. Keep the order top left, top right, bottom right, bottom left. Exclude reveals, return walls, projecting letters on another wall, wires and people in front of the plane. Give door panels, side lights and angled bay returns separate geometry where necessary.
2. Use a single inverse projective transform from the rectangular game patch into those four image points. Record pixel origin, source dimensions and checksum. Choose the target aspect using measured dimensions, architectural proportions or a known circular or square detail. Record the basis and uncertainty. Assign ordinary rectangular UVs to the result. For an atlas use a rectangular tile and guard pixels at its edges.
3. Retain at least one horizontal or vertical internal feature, independent of the four fitted corners. Check its angle on the rectified output and inspect multiple internal lines where available. Features with unknown orientation cannot validate horizontal or vertical alignment.
4. Render the shipped texture on an orthographic flat quad at its intended aspect, then overlay a square checker grid on an identical copy. Inspect jambs, transoms, letter stems, circular emblems, cropped borders and repeated blemishes. A low control error alone does not validate aspect or material placement.
5. Capture the actual facade from a near-normal standing view and a second oblique view. Look for a second vanishing point inside each opening, changes in apparent width across adjacent bays, signs folded around a corner, duplicated shadows and the wrong atlas tile. Compare the original, flat proof and both runtime views before accepting the material.

## Northern facade correction

All coordinates below use original image pixels with the origin at top left. The source filenames are local input aliases. Credits and source links are in the [northern frontage passport](northern-frontages.md). Photograph dimensions and SHA-256:

- cooperative.jpg — 4272 × 2848 — `34d3c62d298db313068b4ba304545ce7a75a613d209a8dcb0a2e9d77fcba42ce`
- book.jpg — 4000 × 3000 — `6443174ab0e7314a687d3269324c446b56fe5aaf577804b56458325efff3ad00`
- kalinin.jpg — 3907 × 2751 — `1c16a00471d83dfc657533bf12ba53420665a5661cbcf940126e4dbe209ed724`

| Plane and native control corners (TL, TR, BR, BL) | Flat patch | Runtime use and scale |
| --- | --- | --- |
| Co-operative sash (2061,966), (2205,998), (2220,1275), (2079,1254) | 192 × 288 | Recessed sash only, model width equals two thirds of aperture height. The photographed right reveal is excluded. The oblique returns have separate small panes with their own normals. |
| Door glazing (1890,2007), (1986,2003), (1993,2142), (1896,2148) | 160 × 232 | Glazed part of the door, 1.00 × 1.45 m. The lower leaf, handle and high transom are separate geometry. The source foreground stair rail is excluded. |
| Pharmacy letters (1833,1684), (1981,1690), (1984,1729), (1836,1724) | 256 × 64 | Separate sign tile, 1.85 × 0.46 m, standing 7 cm in front of the door plane. The letter front faces guide this crop; the native embossed stroke shading remains. |
| Book west lights (958,769), (1727,880), (1726,979), (956,876) | 768 × 64 | Separate west-wing rectangle with 12:1 width to height. Depth of translucent glass and rail thickness remain inferred. |
| Book east lights (1935,882), (2732,790), (2732,891), (1935,983) | 768 × 64 | Separate east-wing rectangle with 12:1 width to height; no additional oblique UV crop. |
| Cafe fascia (1661,592), (3073,991), (3075,1211), (1668,969) | 856 × 96 | 11.46 m wide, height derived from the patch aspect. The green emblem's circular body provides an independent aspect check. The soffit and wall behind the sign use separate geometry. |
| Cafe timber (833,970), (940,982), (949,1555), (840,1570) | 40 × 176 | 17 patches across 11 m, height 2.82 m. Slat spacing is estimated. The sampled front finishes before the corner and excludes the paper notice. |

Physical dimensions are estimates. The listed controls measure straightness rather than building dimensions. The door and letters share a 256 × 440 atlas with clamped padding. The door occupies x=48…208, y=6…238; the letters occupy x=0…256, y=366…430.

## Reproduction

Use the [baker](../../tools/assets/rectify-northern-frontages.cjs) with the original-photo directory and output scenery directory as its two arguments. It decodes just each control region with FFmpeg and bilinearly samples the original pixel plane through the inverse homography. The four-corner transform uses neither a split-triangle approximation nor a skewed rectangular crop.

The [check script](../../tools/lab/frontage-planarity-proof.cjs) writes independent control residuals and the orthographic unlit game-material proof. Pass an output directory and `--measure-only` for the numerical check. Without that flag it uses Chromium/WebGL to produce `orthographic-grid.png`. The local pass criterion for this set is under 1.5° on every measured interior line. The [grounded survey plan](../../tools/lab/photo-planarity-survey-poses.json) compares the rejected material revision with the corrected revision using the same game camera coordinates.
