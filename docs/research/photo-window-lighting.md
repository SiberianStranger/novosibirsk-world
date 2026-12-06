# Night lighting on photographed façades

## Scope and evidence

The first pass covers thirteen existing albedo maps. Source photographs, previously reduced albedo files, sculpture, sign textures and UV addresses stay unchanged. The additional mask contains only measured glass coverage and room thresholds. No new photograph is distributed.

| Existing source | Binding and geometry | Glass and exclusions |
| --- | --- | --- |
| coop-avenue and coop-square | [Measured faces](../../packages/render/centre-cooperative-measurements.ts) and [four-plane and three-plane bays](../../packages/render/centre-cooperative.ts) | Independent office apertures. Facets of an oriel on one course share a room. Storefront side lights have explicit exclusions for the lettering, posters and solid doorways. The separate letter atlas and plaster never receive a transmission map. |
| hall-front and hall-side | [StoneFacade](../../packages/render/centre-stone-facades.ts) | Seven central and six flanking axes on the main wall and five on the return. Keep the crest, capitals, entry doors and clock off. |
| university-front and university-end | [Building of State Institutions](../../packages/render/centre-stone-facades.ts) | Respect actual clear photo rectangles, including balcony crops, the folded bay and the narrow end. Seven separate courtyard axes use the same narrow source crop. A constant per-aperture vertex offset distinguishes them. |
| bank and bank-return | [Gosbank](../../packages/render/centre-elevations.ts) | The long front spans depth-split quads. Sample one common coordinate system across the relief. The perpendicular wing samples six openings in the 208 by 246 source. |
| telecom | [Reconstructed cladding](../../tools/assets/telecom-cladding.cjs) | Use the dark inset panes and lower glass strip. Keep the nested light-coloured portal and opaque cladding off. |
| kalinina-book-east and kalinina-book-west | [Book building](../../packages/render/kalinina-landmarks.ts) | Each photographed row repeats ten times. The stable storey key is shared across both parts of the folded east face. The ground-floor slat photograph on the nearby café contains no window. |
| trade-house-facade and trade-house-metro | [Trading House](../../packages/render/trade-house.ts) | Glass-only subregions of the 2048 by 296 elevation follow the same UVs across its projecting stair and attic profiles. The separate entrance map excludes the brick fascia, signs, notice panels and bin. |

The [central reference register](../../assets/source/centre-frontages-055.md) records the building names, photo numbers, 2021 shop register and limits of the source material. In the [occupancy contract](../../packages/render/weather/window-occupancy.ts), a canonical outline, zone, use, subtype, confidence, evidence and epoch are separate fields. The epoch is the end of 31 January 2022 in Novosibirsk. Tentative, missing and out-of-period assertions fall back to a sparse unknown profile. The upper Co-operative windows are unknown. Only documented storefronts use the retail curve. The book building and telecom sheet remain unknown pending a dated use record. Institutional, museum and transit profiles are illustrative schedules on the named landmarks. They do not establish the actual opening hours of a particular office.

## Runtime

The [mask recipes](../../packages/render/photo-window-masks.ts) use source pixels with a top-left origin, stored bottom-up for DataTexture. Red holds filtered transmission. Green holds a nonzero seven-bit threshold plus the storefront bit. Room keys include the outline, source and physical aperture group. The stable order within a zone distributes thresholds across the full interval. The [shader](../../packages/render/photo-window-lighting.ts) samples coverage with mip filtering and reads the categorical channel at the original texel. Zero always suppresses emission, including at sign borders. Curtains and reflection contrast modulate the additional light.

The material uses its ordinary emissiveMap slot so the central GPU cleanup can release it. The shader chains the cloud callback and program cache key. Outdoor solar fade and six profile fractions share uniforms. The clock runs from simulation time and the stored environment setting. No per-window light, mesh, draw batch or timer is allocated. Only folded/repeated photographic patches need a vertex offset. The summer sun is still above the horizon at 20:00. A high evening occupancy fraction therefore need not imply visible light in full daylight.

## Checks and limits

Run the [night tests](../../tests/photo-window-lighting.test.ts) through the existing test runner. The [camera plan](../../tools/lab/photo-night-poses.json) includes noon, 20:00, 23:00, 02:00 and 05:00 using frozen clear weather. Compare matched poses, inspect the full source registration and check the physical window pattern across distance changes.

A local comparison of the P2 perimeter, Kalinina landmarks and Trading House before and after this slice found identical position and UV hashes, 207 meshes, 149 materials and 69,337 triangles. The masks have 423 source groups before physical repeats, 7,656,928 bytes of RG8 base data and approximately 9.74 MiB of GPU data including mip levels. The extra vertex attributes occupy 1,744 bytes in this comparison. The one-time construction cost is separate from the frame budget. No frame-rate improvement is inferred from unchanged mesh counts.

This pass does not assign a use to every building, change the repeating procedural windows, relight generic triangle-colour architecture or extend street and vehicle lights. Those paths have different ownership, grouping and visibility rules. Narrow frames and partially obscured openings in the source images are approximate.
