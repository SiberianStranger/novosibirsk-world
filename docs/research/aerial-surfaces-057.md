# Ob shoreline, Lenin Square and the aerial horizon

The 0.5.6 replay reproduced the broad wedges of dry colour in the Ob from the right bank at 254 m. The low, oblique flight over Lenin Square also reproduced intermittent bright pixels over the intersection and its approaches. The comparison uses the ordinary Mi-2 orbit and the same delivered street and hydrographic sources throughout. [Published-build replay](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47505440519)

## Surface ownership

The P2 Ob outline `relation/7660` covers 2,166,901 m². Roughly 1,164,824 m² extended into territory already represented by the regional scene. The old plane stood at −0.043 m while the transitioned terrain under the duplicated water reached −55.56 m. We divide each P2 ground cell into complementary dry and wet polygons and retire the legacy plane at the edge of those cells. Water within the legacy cells uses Y = 0. At all 219 sampled wet points on the shared boundary the regional terrain also measured Y = 0, with a drop of about 2 cm one metre out. The regional terrain profile, land grades and physical support remain the contract for waterfront and bridge geometry.

Regional and coarse terrain share the exact render-coverage polygons. When a region tile covers part of an overview cell, the uncovered part of the overview remains visible. Its boundary uses the detailed heightfield where it touches the detailed polygon. A change in ownership updates the existing overview in the same frame as the change in the visible tile. Depth and visibility use the original terrain grid and metre coordinates. Collision and portable saves continue to use the existing physics path.

The avenue infill in the square covered 8,171 of 12,651 sampled road points already drawn by the individual strips only 3 mm above it. The infill now uses the difference after subtracting the original road strips and bend caps. The complete avenue outline excludes the underlying dry material and the covered parts of the footpath surfaces. The original road elevation, lane geometry and signed road network support the same journeys. Thin road markings fade according to their projected width, including at a shallow viewing angle. [Central map and source coverage](../../data/derived/p2-world.md)

## Bounded aerial detail

The overview retains the 512 m height grid. In the metropolitan area an additional, sparse 32 m water classification uses the detailed, mapped coast and island outlines, including water inside the legacy jurisdiction. In `r0_1` the old 512 m classification lost 559 of 1,221 detailed water samples. All 1,221 match the source outline in the new 32 m mask. The new texture marks both wet and dry samples within the known coverage. A shared water shade retains the true depth and fog while removing contrast changes caused by the normals of large ground triangles.

Overview buildings use compact instanced volumes selected from mapped footprints. The highest-volume representative in each 256 m cell contributes to the page's capped set. The distant ring covers all headings and exchanges these volumes for the full city footprints as they become available. The collision queue still protects the aircraft and predicted low approaches. Duplicate tile addresses are removed before the eight-slot limit is applied. [Overview design and source data](aerial-streaming-055.md)

The generated package contains 209 pages, 26,173 building silhouettes and 88 metropolitan hydro tiles in 2,938,445 bytes. It adds 300,419 bytes compared with the published 0.5.6 overview. The guarded generator peaked at 39.9 MiB of committed memory. Limit each flight to nine visual pages and two visual requests, alongside eight detailed tiles and two detailed requests. The upper bound for the building proxies is 55,296 submitted cube triangles in nine instanced draws before frustum and ownership exclusions.

## Replay and measurements

The paired [browser scenario](../../tools/lab/surface-browser.cjs) captures eight successive bearings using the normal arrow-key orbit at each of two right-bank locations. It then captures eight moving frames at 67 m over the square and an actual flight across Z = 2,048 m. Each observation records the camera matrices, active terrain and submitted geometry for that same rendered frame. The game canvas and its diagnostic records stay in the local screenshot archive or the hosted test artifact.

The final candidate `aafc03f` passed 242 tests. Both browser jobs recorded 26 distinct frames and reached the same position after crossing Z = 2,048 m. The largest interval between the captured bearings was 64°. Twelve paired bearings contained mapped water points within the camera view. On those pairs the sample colour identified water at 2,392 of 2,684 reference positions and 2,678 of 2,684 candidate positions. Open river sections in the paired frames retain continuous colour. [Exact-source CI and raw captures](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47512145764)

At 67 m the camera moved 45.29 m in the reference and 47.48 m in the candidate. Of the 1,736 matched road points, 555 reference points and 435 candidate points had a luma range of at least 40. The 90th percentile dropped from 72 to 68. Earlier builds with only the near-ribbon partition or the paint filter recorded comparable broad luma changes. The final result includes the removal of the underlying coloured sheets. The measurement still contains residual changes near markings and moving scene objects.

| Camera segment | Median draw calls, 0.5.6 → candidate | Median submitted triangles, 0.5.6 → candidate |
| --- | ---: | ---: |
| Lenin Square, 67 m | 1,334 → 1,330 | 841,172 → 862,248 |
| Ob orbit, 254 m | 224 → 221 | 258,348 → 282,290 |
| Ob orbit, 315 m | 155 → 152 | 275,052 → 320,762 |

The candidate route peaked at six detailed tiles and four overview pages with 156,784 resident overview bytes. The separate Chromium SwiftShader jobs sampled Chrome process-tree peak PSS at 1,897,849 KiB and 1,994,915 KiB. CDP renderer task time was 63.97 s and 66.53 s across the two runs. Target GPU frame time requires an integrated device measurement.

Run the [image analysis](../../tools/lab/aerial-surface-metrics.py) on the `published-056` and `candidate` subdirectories of the downloaded artifacts. The road metric measures a 40-level luma fluctuation at repeatedly visible points inside the mapped lanes. The water metric reprojects interior source water points into paired frames and reads their colour, allowing for the original and corrected height ownership. Bearings toward the city can have no river points in the sampled area. Buildings, rotor blades, bridges, ordinary road markings and differences in arrival positions can affect these image metrics.

```sh
python tools/lab/aerial-surface-metrics.py path/to/published-056 path/to/candidate
```

The terrain dataset can be regenerated by running `tools/geo/aerial_overview.py` from the approved world data. Each emitted page and the source manifests are recorded by SHA-256 in the overview index.

## Integrated release comparison

The final game source `34dcb6d` repeated the 26-frame replay with the new waterfront, bridges and historic routes present. The published 0.5.6 reference and exact release shared 1,736 road observations at 67 m. The count with a luma range of at least 40 fell from 485 to 433. The 90th percentile fell from 71 to 68. The water classification identified 2,350 reference and 2,616 release observations out of 2,641 shared interior samples. Median road-view geometry rose from 838,477 to 1,116,865 triangles. The release flyover used a peak 2,086,906 KiB proportional set size across the Chrome process tree, sampled 161 times. [Exact release replay](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47523393941).

The separate six-scene paired software-rendered profile compared the exact release with published 0.5.6. All timings are milliseconds. CPU measures work for an observed game frame. Presentation measures the median interval between observed frames in the hosted Chromium runner.

| Scene | Mean CPU, 0.5.6 → 0.5.7 | p95 CPU, 0.5.6 → 0.5.7 | Median interval, 0.5.6 → 0.5.7 |
| --- | ---: | ---: | ---: |
| Square | 92.95 → 87.71 | 142.7 → 139.7 | 666.7 → 699.9 |
| Driving | 101.29 → 88.57 | 166.1 → 132.7 | 716.6 → 716.7 |
| Bus | 92.61 → 69.99 | 156.5 → 97.1 | 666.7 → 666.7 |
| Memorial | 108.04 → 93.27 | 185.9 → 184.8 | 683.3 → 733.4 |
| Region seam | 59.29 → 55.72 | 78.1 → 82.1 | 316.6 → 316.7 |
| Kalinina | 78.16 → 68.97 | 104.2 → 89.9 | 449.9 → 449.9 |

Median calls rose from 435 to 630 at the square and from 372 to 571 at the memorial. Hardware GPU frame times and the remaining visual fluctuations across unsampled camera paths are open checks. [Paired browser profile with complete records](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47523394030).
