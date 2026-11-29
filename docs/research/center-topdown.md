# P2 central ground alignment

## Inputs and limits

The local QA uses the ten owner-supplied screenshots in numeric order and the separate red outline. All derived images are in `local/screenshots/topdown/`. The original watermark and map controls remain visible. None of the screenshot pixels or overlays are game assets. The acquisition date of the underlying satellite mosaic is unknown. The GIS package is the 28 November 2026 snapshot recorded in the P2 manifest. Coordinates below use local metres (X east, Z south).

The original overlays use the initial 16 cells. The script loads the active world manifest and deduplicates features by layer and ID. Conflicting duplicate records fail the check. Coral outlines are mapped building ground footprints, blue lines road centerlines, gold lines mapped paths, and green outlines mapped surfaces. Magenta shows modeled support or landscape geometry. The ground registration uses road intersections and the granite apron. Apparent roof displacement cannot establish building ground-footprint error.

## Registration and independent checks

Frame 07 is the world registration. A six-parameter affine least-squares fit uses four hand-picked points: Sovetskaya / Gorkogo, Serebrennikovskaya / Gorkogo, and two corners of the ground-level memorial apron. The next three correspondences were withheld. The road picks refer to estimated centerline intersections on imagery, so their residual includes ambiguity in aligning curved or divided roads to the mapped centerlines.

| Withheld landmark in 07 | World X, Z (m) | Absolute error (m) |
| --- | ---: | ---: |
| South-east corner of granite apron | 93.39, −96.96 | 2.09 |
| Serebrennikovskaya / Deputatskaya | 304.89, −53.98 | 7.67 |
| Krasny Prospekt east / Deputatskaya | 58.56, −9.36 | 6.59 |

Frames 03 and 07 show a shared ground-level plaza layout at different scales. The other satellite frames are transferred through frame 03 using the explicit zoom/translation table and checked visually against the recurring paving edges, paths, crosswalks and planting. These are approximate registrations of related images, not ten independent GIS fits. In particular, frame 04 supports the central bed shape; its matching corners were part of the close-up registration, so the 0.26–0.73 m corner offsets measure internal consistency rather than independent geographic accuracy. Frame 08 repeats the memorial and extends the visible coverage northward. The full report keeps its three transfer checks separately.

The owner outline was fitted independently to four intersections. Its three withheld picks have 11.57–16.44 m residual. Use that graphic for coverage and priority only. Central plaza details are visually constrained by 03–06; the independent results support metre-scale placement with uncertainty up to about 8 m near the weaker road controls.

The red outline reaches approximately X=572 m east near Kamenskaya Street. Its northern and southern picks are approximately Z=−468 m and Z=415 m. All sampled boundary points fall within the new extent of X=−768 to 768 m and Z=−1,536 to 768 m. The earlier X=512 m edge cut through the eastern part of the outline. Re-running the three held-out satellite checks with the active district gives residuals of 2.09, 7.67 and 6.59 m. The frame registration tests cover the original plaza and adjacent streets.

## What changed at ground level

| Element | World result and difference |
| --- | --- |
| Central open axis | The visible paved centerline reaches from approximately (97.28, −121.72) toward (197.94, −142.51), a 102.78 m span. The eastern visual endpoint is 4.60 m from the mapped entrance anchor (202.20, −140.78). Existing connected paving remains in service. The central flower bed is flanked by two clear walks rather than a barrier across the forecourt. |
| Central bed | Vertices (124.28, −131.61), (155.12, −137.39), (156.52, −129.48), (125.68, −123.71); approximately 31.4 × 8.0 m and centered at (140.4, −130.5). Its geometric floral bands and three round accents are an original approximation. |
| North rectangles | Outer corners (158.51, −223.97), (174.35, −227.16), (183.16, −167.51), (167.89, −164.34). The model splits the array into four rows and three bands around the transverse paths. |
| South rectangles | Outer corners (174.60, −108.03), (194.97, −111.96), (204.26, −55.18), (184.19, −50.97). Frame 06 supports the split rectangular layout. Individual planting margins remain approximate. |
| Bench rows | Estimated endpoints (124.89, −139.03) → (155.72, −145.09) and (128.73, −117.57) → (158.15, −123.29). Frame 04 shows the discontinuous seat runs. No bench is placed across the open aisle. |
| North diagonal fragments | Midpoints (102.63, −179.09) and (145.12, −166.60) are respectively 22.09 m and 16.98 m from the nearest mapped path centerline. The later leaf-on comparison and owner confirmation connect both visible reaches to the mapped walks under the crowns. See [canopy and path survey](park-canopy-roofs.md). |
| South diagonal fragments | Midpoints (119.20, −70.28) and (156.96, −91.14) are 2.03 m and 1.93 m from mapped way/78389328. The existing path supplies this alignment; the renderer suppresses a duplicate fragment using the mapped path width and tolerance. |

The superseded two small model beds were centered at roughly (193.08, −169.04) and (202.16, −110.54). They do not represent the long central bed and crowd the ends of the two visible arrays. During integration, remove the old seasonal planting geometry from the theatre's `forecourt` function while retaining its two theatre lanterns. Mount `makePlazaLandscape(world)` once at world origin. The function owns landscape visuals; walking collision and map geometry remain in `StreetMap`. A separate avatar walk is needed to check the assembled scene.

## Reproduce locally

```powershell
python tools/lab/host_budget.py run small -- python -B tools/lab/topdown-check.py --frame 03 --frame 04 --frame 07
```

Omitting `--frame` produces all eleven overlays. Use `--measure-only` for the JSON without opening raster images. The successful supervised batches used a 128 MiB cap with peaks of 28.5 and 28.7 MiB. The outputs retain the owner-source watermarks and remain local.
