# Sparse terrain for regional expansion

## Decision

Apply the owner's 128, 64 and 32 m terrain policy to the regional package. The geographic scope is Novosibirsk Oblast and the inherited approach to Kamen-na-Obi. Use the existing origin, EPSG:32644 grid, EGM2008 height datum and 2,048 m addresses. Clip gameplay and presentation to the geometry coverage mask. The wider bounds of a COG or height tile are source and sampling padding.

| Spacing | Evidence used to assign it |
| --- | --- |
| 128 m | Default regional ground away from the feature classes listed below. |
| 64 m | One ring of adjacent tiles around verified built-up clusters and mapped towns, mapped village tiles, major road or railway corridors, and mapped mixed shoreline tiles. |
| 32 m | The metropolitan core and suburban polygons, verified local built-up tiles, mapped town centres, documented route structures, major transport at a mapped shore, and locally mapped cliffs, gullies or valleys when present. |
| 8 m | An explicit local overlay where a finer survey supports it, or where a scene requires measured extra tessellation of the 32 m support. The regional fixed profile defaults to 32 m and coarser. |

The first semantic profile uses the inherited Novosibirsk, airport/Ob, left-bank south, southern corridor and Koltsovo zone polygons. Outside that core, a compiled cell with at least 64 building footprints qualifies as a built-up tile. Other settlement evidence comes from mapped place records. Major transport uses motorway, trunk and primary roads and their links, plus mapped rail. A mixed shoreline has at least 0.1 km² of mapped water and 0.1 km² of remaining land within the same tile. A facility, terrain cut or grade-separated structure can warrant local detail independently of the broad class when its location and evidence are recorded.

## Measurements and use

Measure the P95 and maximum difference of a coarse reconstructed triangle surface from the canonical 32 m DSM nodes. Retain the assigned semantic tier during measurement. High residuals identify sites for inspection and possible local refinement. Automatic DSM residual escalation is excluded from the fixed policy because rooftops, woodland and other small surface artifacts can dominate those residuals. Apply dated survey profiles to important roads and rail grades, bridge decks, embankments, river banks and ravines where available. The 30 m-class source and each interpolation remain visible in the provenance. [Regional controls and source limits](../../docs/research/region-elevation.md) · [Eastern source and pack format](../../docs/research/east-sector-terrain.md).

The shared boundary uses the coarser active profile of the two adjoining tiles, and the finer first strip stitches to those vertices. The same support geometry must be used for rendering and collision. A bridge, road deck or water surface has its own measured support when its elevation differs from the terrain. Keep exact original vector coordinates and object IDs through terrain changes.

The **1–2 GB total working-set target** includes client geometry, textures, active terrain, collision and other simulation data. It is an operating target to verify with representative trips through the core, suburbs and sparse areas. As an example of terrain-only residency, nine 32 m, thirty-two 64 m and ninety-six 128 m tiles would use about 3.55 MB of positions, normals and indices with a basic indexed mesh. Fine and coarse decisions also affect traffic, buildings and texture residency separately from the heights. [Runtime streaming contract](../../docs/spec/03-runtime.md).

## Verified eastern implementation

The eastern fixed profile contains 14,348 tiles at 128 m, 2,869 at 64 m and 1,005 at 32 m. Its 19,165,006 compressed height bytes and 6,725,747 index-and-manifest bytes total 25,890,753 bytes. The first adaptive experiment stored 157,497,596 compressed height bytes. The semantic edition retains all 18,222 verified geometry addresses and passes all 35,959 internal shared-edge measurements with zero NoData. It reuses 16,589 tiles' checked canonical samples from the first edition. The index analysis independently matched every encoded spacing to the fixed profile. The manifest SHA-256 is `cb978691cae1b51a14403c73b1b67830fb520c2a567a9a5bbf76e568b76878d1`.

The offline OSM excerpt added evidence from 283 cliff, valley and gully ways across the oblast. Within the eastern mask, the mapped features intersect 150 cells, all retained at 32 m. Mapped town and village centres were taken from the pinned PBF, with the verified Kamen-na-Obi node used for the inherited connector. The native DSM supports terrain context. Independent surveys determine road grades, small ravines and exact ground near structures.

| Stored spacing | Median tile P95 | 95th percentile across tile P95 values | Largest P95 of any tile | Largest individual difference |
| --- | ---: | ---: | ---: | ---: |
| 64 m | 2.13 m | 3.80 m | 5.02 m | 22.64 m |
| 128 m | 4.47 m | 7.81 m | 12.06 m | 36.16 m |

These are reduction differences relative to the canonical 32 m DSM. Two high-difference locators in the evidence file are `(9, -22)` at 64 m and `(36, 18)` at 128 m. Actual ground error cannot be inferred from these values. The local `east-terrain/coarse-height-packs/semantic-policy-verification.json` has the size and spacing checks. The guarded extraction, enrichment and build took 2 minutes 2 seconds and peaked at 104.7 MiB against the 128 MiB job cap.

The source reduction table uses the north-west to south-east diagonal. The delivery publisher uses the client’s opposite diagonal for tessellation. The stored nodes and shared-profile values are independent of that choice. At the two locators above, reconstructing with the client diagonal gives P95 and maximum differences of 3.49/12.63 m and 9.73/19.75 m respectively before neighboring edge adjustments. These are two diagnostic samples, not a new distribution estimate.

## Western input and output budget

The full verified mask includes 43,441 unique tile addresses. Western geometry contributes 25,353 addresses including 134 overlaps, for 25,219 net new terrain tiles. Inverse-projecting the full tiles with a source interpolation halo selected 43 Copernicus COGs. Nineteen are already available. The other 24 total 688,347,231 bytes from verified HTTP metadata. The complete raw rasters total 1,247,678,203 bytes.

If the 25,219 net new tiles all used 128 m, raw encoded heights would take 14,576,582 bytes. All 64 m would take 54,926,982 bytes. In the provisional western geometry profile there are 276 tiles at 32 m, 1,388 at 64 m and 23,689 at 128 m, including overlaps. Using measured eastern gzip payload averages gives about 13.0 MB of western terrain payload before pack indexes and the explicit semantic corridor review. Raw source acquisition, published payload size and total resident memory are separate measured quantities.

## Verified western implementation and source joins

The 24 western COGs were staged within the 2 GB input cap and checked with SHA-256. The western fixed profile contains 19,496 net new tiles at 128 m, 5,230 at 64 m and 493 at 32 m. They occupy 26,825,478 raw encoded bytes and 20,497,563 compressed height bytes. With its 446 indexes and manifest, the western height edition is 29,853,095 bytes. The verified western geometry and its indexes are 138,849,129 bytes, so the two additions are 168,702,224 bytes in total before a delivery archive. The source height editions together have 43,441 unique addresses and 55,743,848 indexed bytes.

The western evidence pass encountered 3,334 significant shoreline tiles and 731 major transport tiles before priority assignment. Five OSM cliff ways intersect six western cells. The western maximum tile P95 and maximum individual reduction difference are 4.49/14.48 m at 64 m and 8.75/24.19 m at 128 m. These figures describe changes to the projected DSM at its canonical nodes.

The west manifest SHA-256 is `7d5b342313943285fca9c82af2a8c0cee2f1e423383b141091d8e6894660dfef`. Its 49,940 internal shared profiles match exactly. The independently warped eastern and western raw source versions disagree on 129 of 133 common edge profiles by up to 0.51 m, and the retained metropolitan-to-east overlay differs on 56 of 336 by up to 0.33 m. A delivery build reconciles these raw edges into one profile per adjacency before rendering or collision. Preserve the metropolitan 32 m boundary values when generating its neighboring strip. Keep the separate source editions and their full checksums for reproducibility. Evidence is in `local/west-terrain/source-join-diagnostics.json` and `local/east-terrain/coarse-height-packs/metro-overlay-edges.json`.

An independent in-memory test of the delivery publisher reconciled all 133 east–west and 336 retained metropolitan boundary pairs from the actual inputs. The test found identical common nodes on every pair and 32 m nodes on both sides of every metropolitan edge. Maximum rounding of an interpolated edge value was 0.005 m. The test record with the publisher SHA-256 is `local/west-terrain/delivery-reconciler-controls.json`. The complete application delivery and device memory remain separate acceptance stages.

An independent read of the emitted browser catalogue and binary members repeated that check. Catalogue `284ea837f8acf56fcb0e6bb5ef63fac2c5a5e04078e63e8d5a08edc68f64c547` contains 42,500 extension addresses, 359 of which share a metropolitan address. Adding the inherited metropolitan edition gives all 43,441 height addresses. All 469 critical delivered joins match. The extension catalogue, spatial indexes and fused geometry-plus-terrain payload total 119,503,957 bytes. The verification reads checksum-identified binary members and is recorded in `local/west-terrain/delivered-boundary-independent.json`.

The meridional grid scale was evaluated at all 43,441 accepted tile centres. In the shared UTM 44N coordinates, the measured differences range from −0.400 to +1.316 m per kilometre, with the largest expansion in the far western region. A single coordinate grid maintains feature placement and stable addresses across the inherited and new packages. Compare geodesic distance separately where actual route length matters.
