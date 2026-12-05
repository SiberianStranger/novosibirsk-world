# Street surfaces during walking and Mi-2 flight

The December 5 acceptance capture showed pale green between the Architecture University wall, the mapped sidewalk and the carriageway. It also showed streaks of light pixels changing across asphalt during flight. We reproduced both at the published 0.5.5 revision, including the sidewalk from an imported walking position at `(24, -267)` on Krasny Prospekt.

## Coverage and depth

- The mapped surface polygons retain material priority over estimated frontage paving. The renderer uses the road and path surface tags for asphalt, paving, grass and unpaved tracks. Land with no recorded covering receives a neutral, finely grained ground material. Regional terrain and aerial landcover share the background palette.
- The frontage estimate joins the outer building wall to a parallel mapped paved walk when a named road runs alongside it. Where the curb is close to that path, the paving extends to the curb. Where the curb is farther away, the wider verge keeps its mapped covering. The strips follow the public map coordinates and share the existing ground level within 14 mm. The P2 map yielded 2,847 estimated strips alongside 885 of 4,600 buildings before overlap and material priority. Geometry tests use the actual university and City Hall footprints. [OSM-derived district data](../../data/derived/p2-world.md) · [Regional source coverage](regional-streaming.md)
- The city renderer uses logarithmic depth for the flight horizon and the millimetre-scale layers of the streets. Curb rims share the asphalt edges. Only the outer seam needs the legacy ground underlay. At flight distances where a curb rim is less than about half a pixel, the renderer omits it. The entry and exit thresholds differ so a steady hover does not repeatedly toggle the rims.
- A nearby regional road uses draped geometry and a distant regional road uses the terrain texture. The renderer replaces these at the same detail transition. Road ribbons use the original terrain triangles with render separations of 9 to 19 mm. Physics, saves and the world scale use the existing metre coordinates and support surfaces.

## Matched flight and street replay

The check imports occupied-aircraft saves and holds the regular cyclic-forward key. It samples eight moving frames at each of 80, 380 and 650 m above the flat central street model. Across the compared legs, the camera travelled about 35–37 m. A fourth run at 260 m crosses from `r-1_0` to `r-1_1` across Z = 2,048 m. The run also restores normal pedestrian saves to walk north along the university and view the City Hall entrance. Rendered images and camera state are captured in the same frame.

The measurement projects common points inside the mapped carriageways into each image. It excludes the margins, the helicopter body and points with insufficient observations. A large change is a luma range of at least 40 on a 0–255 scale over the visible frames. The metric includes changes from road markings and moving scene objects.

| Flight height | Common road points | Large changes, 0.5.5 → candidate | P90 luma range | Median triangles |
| --- | ---: | ---: | ---: | ---: |
| 80 m | 266 | 48 → 3 | 95 → 1 | 392,730 → 421,269 |
| 380 m | 998 | 786 → 49 | 127 → 12 | 454,709 → 428,543 |
| 650 m | 730 | 725 → 91 | 127 → 48 | 552,534 → 516,684 |

The data above compare the published 0.5.5 web files at `5053c1bf` with source `9cf8fc3`. The candidate completed the flight tile crossing with the destination tile resident and zero terrain or overview request failures. The matched walking restores retained the same point and support elevation. Paving extends across the university frontage to its stairs and curb, and reaches the City Hall entrance from the mapped flagstone walk. The mapped green park remains visible in aerial frames. Both builds produced 36 distinct observation frames. All 219 tests passed on the candidate. [Chromium replay and captures](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47472133716)

The capture ran Chromium WebGL 2 with SwiftShader. Submitted triangle and draw-call counts are available in `surface-motion.json`. Native GPU frame time and the Windows build need separate measurement.

Download both job artifacts and point the metric tool at their `published-055` and `candidate` subdirectories. It requires Python with Pillow.

```sh
python tools/lab/surface-motion-metrics.py path/to/published-055 path/to/candidate --check
```

The replay uses the [regular browser harness](../../tools/lab/ci-browser.cjs) and the [surface route](../../tools/lab/surface-browser.cjs). The projection in the measurement reflects the orbit camera at the tested source revisions.
