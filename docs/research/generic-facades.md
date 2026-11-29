# Generic facade depth and building parts

The two street locations were recovered by matching the owner's north-up game minimaps against the published 241-cell street and building geometry. The images remain in the private QA directory. The Krasny fit placed the car near local (−478.4, −2931.2) with a normalized correlation of 0.846. The Dusi Kovalchuk fit placed it near (328.5, −4006.2) with a correlation of 0.778. Drive-camera direction, original zoom and exact screenshot time remain approximate. The close crop on Krasny has no minimap available for an independent location fit.

| Location | Cause found in the released data and renderer | Revised exterior |
| --- | --- | --- |
| Krasny Prospekt 104, Berlin | The enclosing 15-storey outline and its two explicit building parts drew on the same exterior planes. The two-storey podium carried a different repeating facade material. | The two mapped parts completely tile the enclosing footprint. The podium keeps its 6.4 m estimate. The 15-storey tower inherits the outline's explicit 50.2 m height because the part's own height was only a floor-count estimate. The outer outline contributes no extra wall or roof. [Building](https://www.openstreetmap.org/relation/17788946) · [Tower part](https://www.openstreetmap.org/relation/17788947) · [Podium part](https://www.openstreetmap.org/relation/17788948) |
| Dusi Kovalchuk 394 | The five-storey outline and the one-storey commercial part included the same street-facing wall. The full wall, brick base and windows could compete across the first floor. | The retail part supplies that street edge and its 3.2 m roof. The uncovered apartment footprint keeps its full 16 m height and its new set-back wall. [Building](https://www.openstreetmap.org/way/52498758) · [Commercial part](https://www.openstreetmap.org/way/1076367574) |

The earlier generator also drew the upper 0.35 m of every textured wall directly underneath a coplanar continuous cornice. The corrected renderer partitions the plinth, wall and cornice vertically. Each visible patch keeps its original longitudinal and vertical texture coordinates across the cuts. Atlas mipmapping already existed in the released renderer; it could not resolve two materials occupying one surface.

## Geometry check

The importer retains the original OSM `building:part` flag. The renderer identifies a part's tightest enclosing outline, honors courtyards and elevated bases and retains any uncovered outline area. A spatial index limits clipping to neighboring footprints. Shared internal wall ranges are removed; coincident outward surfaces and roofs have deterministic ownership. Near-collinear facade comparisons use a 0.025 m horizontal tolerance for centimetre-rounded coordinates. P1 data already retained this field. The P2 import and the P3 metro pocket now preserve it. Source feature IDs, collision polygons and map rendering retain the original records. [Surface construction](../../packages/render/generic-buildings.ts) · [Source importer](../../tools/geo/p2_import.py)

| Measurement on the 241-cell input | Result |
| --- | ---: |
| Distinct published building records | 4,355 |
| Explicit part records after clipping/splitting by the importer | 377 from 368 distinct source OSM part IDs |
| All source wall edges, including bespoke landmarks | 37,188 |
| Eligible source wall edges after landmark exclusions | 36,866 |
| Coincident generic wall pairs, including partial and touching party walls | 4,182 before, 0 after |
| Overlapping same-elevation roof pairs with positive area | 102 before, 0 after |
| Emitted generic exterior wall strips / roof polygons | 34,043 / 4,282 |

Counts include party walls that were normally hidden in solid volumes. They are geometry counts, not a count of defects visible from a particular camera. The independent sweep checks vertical overlap above 1 mm and horizontal length above 25 mm. Roof intersections must exceed 0.0001 m². Synthetic checks cover an open court, a raised section, upper storeys above a lower neighbor and continuity of the facade UVs. The test reads the live manifest rather than assuming a fixed number of cells. [Executable census](../../tests/routes/generic-buildings.test.ts)

## Rendered comparison

The [six camera poses](../../tools/lab/generic-facade-poses.json) include frontal and oblique views of both affected faces and the two approximate road positions. Run the game's documented [survey capture](../../tools/lab/README.md) for local comparisons. The Chromium survey scenario samples 1,173 fixed world points on each target face at frontal and oblique angles. It reprojects the same points after a 12 cm camera translation and checks contrast and luminance changes in the captured framebuffer. No owner images are loaded by CI. [Chromium check](../../tools/lab/ci-generic-facades.cjs)
