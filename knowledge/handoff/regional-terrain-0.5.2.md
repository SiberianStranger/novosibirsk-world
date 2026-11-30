# Regional terrain and road checks for 0.5.2

The game uses the existing public Copernicus GLO-30 surface-model nodes and OSM vectors. Roofs and canopy can influence urban heights. On the 32 m grid, nodes near streets and buildings use opposite sample pairs within 96 m to estimate local bare ground. A symmetric average of the reconstructed surface reduces short spikes. This preserves a planar slope and the original tile-edge samples. The original source elevations, content hashes, coordinate system and coarse regional grid remain available. A modeled slope does not establish a surveyed street grade.

Roads and paths are clipped to each terrain triangle. Visible road height interpolates the same three vertices as its Rapier surface. Markings on major roads with a known lane count use metre-based spacing. Locations of intersection markings, survey-grade lane boundaries and exact engineering profiles remain outside the data.

Regional buildings use the highest ground intersection along their exterior perimeter. A level first storey rests on a solid plinth. Short and long facades share the same datum in rendering and physical walls. For cross-tile footprints, the owner retains a height-grid reference from adjoining tiles when they stream. Their geometry and spatial indices can be evicted independently. The renderer rebuilds only the cross-tile building group and Rapier replaces its matching wall colliders. Foundations follow each terrain-triangle edge along the wall. Until a neighbor first streams, distant portions use a provisional edge sample. Large footprints can expose tall modeled plinths on their low side; the source does not survey the basement or original grading.

The original pedestrian bridge export interpolated between endpoint DSM observations and added a length-dependent crest. A mapped footbridge crossing a lower ordinary road now carries a modeled 5 m clearance envelope, with attached bridge stairs meeting the raised endpoints. The renderer and collision scene share the geometry of the deck, beams, handrails and roadside supports. This envelope is a playability assumption. It has no traffic-engineering or clearance-sign authority. Multi-level crossings with separate bridge segments split across tile boundaries are not covered by these three street fixtures.

## Reproduction and observations

- The published road segments at 25 Let Oktyabrya and Bogdana Khmelnitskogo originally gave short local grades of 19.6% and 11.5%. The corrected samples measure 8.29% and 5.40%. These are local segment grades.
- Public address map coordinates for the Obedineniya apartment building resolve to game position (2234.41, -7235.21), inside the nine-storey OSM footprint way/51916596. At 173 samples around its exterior, the modeled ground ranges over 1.281 m and the datum reaches the uphill perimeter. [Address card](https://domreestr.ru/novosibirskaya-oblast/novosibirsk/c32ed4/)
- The cross-slope road test reads the actual collider triangle indices, interpolates contact height at the rendered polygon centroids and checks the full metric area of a 7 m carriageway. Maximum discrepancy across 16 faces was below 0.000001 m.
- The native driving tests start a stationary sedan 22 m before each of footbridges way/35861290, way/35861291 and way/35861292. Standard throttle, steering and brake inputs take the sedan at least 18 m past each crossing. These cases run against the production Rapier scene with bridge structures loaded.
- The three city route regressions drive the native sedan along mapped OSM axes under throttle, steering and brake. They completed 65.08 m on 25 Let Oktyabrya (0.048 m maximum lateral error), 65.04 m on Bogdana Khmelnitskogo (0.175 m) and 65.09 m on Obedineniya (0.114 m). All 117 tests, TypeScript checking and hosted browser checks passed. [Final hosted verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46505018844)
- Browser scenario `region` imports normal saves and captures the underpass, 25 Let Oktyabrya and Obedineniya from street level in addition to the airport, Akademgorodok and northern Ob crossing. [Hosted street and terrain run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46504413284)

## Continuous corridor and seam audit

The five traces in `tests/fixtures/regional-city-corridors.json` follow connected road vertices from the distributed OSM tiles. Every directed edge is checked against the actual road and its oneway tag. Each trace starts one stationary native sedan and drives continuously while streaming and rebasing from the actual vehicle position. The controller uses the normal throttle, brake and steering inputs. The test follows the mapped road axis and runs without traffic. Measurements below are distance driven between the start and finish margins.

| Corridor | Driven distance | Tile transitions | Maximum lateral centreline error |
| --- | ---: | ---: | ---: |
| Berdsk highway, toward the city | 3,743.83 m | 3 | 0.33 m |
| Berdsk highway, outbound carriageway | 3,936.44 m | 3 | 0.36 m |
| Bogdana Khmelnitskogo | 4,137.76 m | 2 | 2.61 m |
| 25 Let Oktyabrya | 1,100.98 m | 0 | 0.15 m |
| Obedineniya | 1,382.64 m | 1 | 0.40 m |

Total travel was 14,301.64 m. In the eight corridor tiles, 28 mapped pedestrian bridge records included seven geometric centreline intersections with lower roads. Minimum modeled clearance at those intersections was 5.122 m; the selected street-level surface followed the lower road in all seven.

At nine directional road crossings of the 2,048 m grid, the audit compares original and conditioned terrain profiles every 16 m for 64 m on each side of the exact crossing. Applying half of the estimated ground correction at the first 32 m inward row reduced the largest extra change between successive signed grades from 3.06 to 0.083 percentage points. The largest extra absolute grade was 0.178 percentage points. The separate 25 Let and Bogdana control grades remained 8.29% and 5.40%. A source-model gradient of roughly 12.9% remains on part of the Berdsk corridor; its real surveyed grade is unknown.

Up to the three largest cross-tile footprints by bounding-box area per owner tile yielded 23 unique buildings and 2,321 off-owner wall samples. Before correction, the clamped owner-grid estimate let local ground reach 3.79 m above a first-floor datum and left foundation edges up to 7.77 m above adjoining ground. The corrected wall-plane samples showed zero positive first-floor intrusion and zero positive foundation gap. The visual checkpoint at OSM way/56400425 covers a 343 m-wide footprint tagged only `building=yes`; the exposed plinth on the lower side remains a geometric estimate. [Full route, geometry and Chromium verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46521537540) · [Public-data seam-model comparison](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46521241900)

An independent native horizontal ray at pedestrian leg height exercises late neighbor loading and subsequent eviction. At (9499.28, 6116.85), the original owner grid overestimated ground by 7.518 m. The ray missed the provisional wall, hit the rebuilt wall after the adjoining tile loaded at 0.99996 m (expected 1 m), and still hit after the adjoining geometry left memory. Final verification passed 125 tests, TypeScript checking and the seven hosted Chromium street/region views. [Final hosted run with native wall contact](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46521933602)

The historic survey archive, FABDEM values and owner screenshots are absent from the public game and CI inputs. The local private point comparison serves only as a cross-check. Complete municipality-wide traffic accessibility, every address and every bridge have not been measured.
