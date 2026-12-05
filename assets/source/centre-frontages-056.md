# Central stone frontages and arcade lettering

The reference epoch remains 2021 to early 2022. The [0.5.5 source register](centre-frontages-055.md) identifies the underlying owner-supplied studies. References 7 and 12 cover the Building of State Institutions. References 32–40 cover City Hall. References 29–30 show the two arcade signs. The December 5 game captures 19 and 21–23 illustrate the defects against which the new close views are checked. Original screenshots and preparation files remain in the private archive.

City Hall has thirteen avenue axes and five on the Deputatskaya return. Three avenue ground-floor axes and one on the return are entrance doors. Window and door panels use restricted rectangular UVs on the recessed planes. Stone jambs, sills, plinths, pilasters and multiple cornice courses have independent metric UVs. The six principal pilasters on the return project beyond the window jambs. Capital ornament and the crest retain their photographic front-face material. Three balconies over the avenue entrances have projecting slabs, brackets and open balustrades.

The Building of State Institutions has separate wall runs for the recessed avenue centre, its two wings and their returns. The centre bay has three glazing facets. Four wing balconies have stair-stepped slabs, two corbels apiece, open side rails and turned balusters. The outer source sash below each balcony is sampled below the slab's shadow. The balcony door at slab level uses only its unobstructed sash. Window frames at the sill and jambs have their own material. Small roof and opening dimensions are estimated from façade proportions and the mapped edges.

The arcade fascia follows its structural span. Two mounted 0.696 m panels are centred at 43% and 80.5% of the span, with approximate widths of 11.55 and 10.85 m. Sign heights and widths come from their relative size in references 29 and 30. These are estimates. Printed green lettering and botanical marks identify the clinic. Burgundy lettering identifies the kitchen studio. Neither PNG contains an opaque photographed background, pole, reflection or perspective warp. The fascia rail, trim courses and panel backing are separate meshes.

The [texture generator](../../tools/assets/centre-structure.py) creates three 256 × 192 metric masonry tiles. The City Hall and institute tiles use high-frequency grain sampled from planar neutral stone in the already rectified derivative. The arcade tile is procedural. The signs use Segoe Script, Arial Narrow Bold and Arial Bold as rasterized lettering only. No font files are shipped. The sign artwork and procedural arcade tile are project art. The masonry grain and glazing/art crops follow the provenance of the earlier owner-prepared material. No additional licence has been inferred for those source images.

The [close camera plan](../../tools/lab/centre-facades-056-poses.json) records views from both obliques, directly in front and across the road. The [walking check](../../tools/lab/facade-walk.cjs) restores an ordinary save beside each frontage, moves with gameplay keys and captures four frames during each walk. The [mesh tests](../../tests/routes/centre-elevations.test.ts) independently check distinct window faces and the sign planes. Evaluate the screenshots alongside the reference archive and the local geometry results. Aperture and material coordinates alone do not establish visual acceptance.

## Verification

The final WebGL2 run for `0b472dc` passed the build, 15 survey views and three regular gameplay passes with the native physics engine. Each pass produced four distinct frames during ordinary keyboard movement. The player travelled 13.28 m beside the institute, 13.86 m beside City Hall and 14.18 m along the arcade. The inspected frames show open balustrades, recesses and separate cornice courses at oblique angles. Both signs sit below the top coping and their lettering remains legible across the approaches. The source panes are still soft at the closest distances. Pixel detail in those panes depends on the resolution of the individual archival samples. [Hosted run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47473034727) · [Complete screenshots and pose metadata](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47473034727/artifacts/15912727317)

The final targeted check passed five cases, including native roof agreement and retention of the kiosk footprint. All 219 local tests passed on `59f070e` before the last window and lettering refinement. The current browser checks use software WebGL2. A hardware frame-rate benchmark and standalone Windows close-up run remain outside this result.

| Model | Persistent triangles | Nearby triangles | Batched draws with nearby detail |
| --- | ---: | ---: | ---: |
| Building of State Institutions | 6,982 | 6,504 | 10 |
| City Hall | 3,728 | 4,848 | 15 |
| Bulgarian House tower and arcade | 1,816 | 1,352 | 17 |
| Total | 12,526 | 12,704 | 42 |

The three corresponding 0.5.5 models have 2,846 persistent triangles, 2,604 nearby triangles and 32 batched draws. Nearby geometry follows the existing district cell visibility. The complete centre material directory is 842,034 bytes, up 88,641 bytes from 0.5.5. These are mesh and transferred file figures before frustum culling and GPU decoding.
