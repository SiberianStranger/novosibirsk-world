# Mature summer pedestrian

The playable candidate is staged in `local/research/model-downloads/russian-man/candidate/` for visual review. The source character is [Realistic Old Russian Guy (animated)](https://sketchfab.com/3d-models/realistic-old-russian-guy-animated-6b8009a6e4f747f59ccadb121adc3679) by [Jungle Jim](https://sketchfab.com/jungle_jim), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The asset's embedded metadata and the Sketchfab API response agree on its UID and attribution. The downloaded GLB is 76,224,528 bytes, SHA-256 `4432b8e785347fcb1b6040ebcdb01c342a8d7ea02a60e63e74448c580e0029b9`. It contains 53,891 triangles, 102 joints, 16 mesh primitives, 17 embedded images and one animation.

## Garments and hair

| Part | Source and rights | Adaptation |
| --- | --- | --- |
| Face, eyes, arms and hands | Jungle Jim, CC BY 4.0 | The original geometry, texture and age cues remain visible. The cheeks and lower jaw received a small shape adjustment. |
| Indigo polo | Namuhekam, MakeHuman, CC0 1.0 | The single sewn sleeve and body pattern was fitted in the character's relaxed pose. The short placket, knit collar and original UV layout were retained. [Shirts 01 source catalogue](https://static.makehumancommunity.org/assets/assetpacks/shirts01.html) |
| Jeans | MakeHuman male_casualsuit04 and the CC0 export by kblood | Fitted the thighs, calves, waistband and hem to left and right anatomical sections. [CharacterCreator license and part inventory](https://github.com/kblood/CharacterCreator/blob/master/LICENSE-NOTES.md) |
| Oxford shoes | Mindfront, MakeHuman, CC BY 4.0 | Adjusted stance, heel position, ball width and length to the character's fitting last. [Shoes 02 source catalogue](https://static.makehumancommunity.org/assets/assetpacks/shoes02.html) |
| Short swept hair | MakeHuman short04 and the CC0 export by kblood | Fitted, recolored and trimmed the source strand cutouts to opaque geometry. The close taper is baked into the original scalp UVs. [CharacterCreator license and part inventory](https://github.com/kblood/CharacterCreator/blob/master/LICENSE-NOTES.md) |

The local candidate ships its own `CREDITS.txt`. The department-store and personal reference photos informed the fit. Their pixels are absent from the game atlas. The model uses one opaque skinned draw, one shared atlas and 30 joints. Switching among the three geometries retains the same skeleton and animation time.

## Fitting reference

The stature target is approximately 1.72 m before the volume of the haircut. The original character's floor-to-medial-crotch distance is 73.59 cm; the projected vertical distance from hip joint to ankle is 80.71 cm. Those measurements describe different landmarks. The EU 43 fitting last in this project uses 27.2 cm from heel to longest toe. This is the men's EU 43 entry in the [Clarks fit guide](https://www.clarks.com/en-gb/fitguide).

| Measurement | Right | Left |
| --- | ---: | ---: |
| Original bare foot, heel to toe | 29.60 cm | 29.68 cm |
| Original bare foot, maximum transverse width | 10.79 cm | 10.79 cm |
| Game fitting foot, heel to toe | 27.20 cm | 27.20 cm |
| Game fitting foot, maximum transverse width | 10.79 cm | 10.79 cm |

The source body remains on disk at the original scale. The fitting last reduces its forefoot length about the heel. The project measures the rendered outsole and separately constructs a digital insole envelope from the convex sole footprint with a specified wall inset. Its margins describe this modeled cavity. Actual manufacturing allowances for a physical Oxford are outside the measurement.

## Inspection

The source body, first beige garment, rejected blue garment and candidate use a common orthographic frame for silhouette measurements. The project captures both sides of the thigh, knee, calf, abdomen, chest, clavicle and deltoid. It also compares the torso in fixed front, side, back and three-quarter depth maps. The front of the actor faces local +Z. The software silhouette check uses the original shoulder surface and a depth-tested, interpolated mask of the skin that should be covered by the sleeve. It samples both animations across all three levels of detail.

The local comparison panels are `local/screenshots/russian-man/indigo-before-after.png`, `polo-body-fit.png`, `polo-walk-lods.png`, `mature-hair-turn.png` and `hair-attachment-before-after.png`. Measured files include `dense-fit-profiles.json`, `section-measurements.json`, `foot-measurements.json`, `hair-attachment.json`, `hair-measurements.json`, `shoulder-check.json` and `measurements.json` under the local character research directory. The fixed-camera inputs and their metric transform are in `fit-depth/`. Each data set identifies its units, source pose or measurement method in the corresponding generator.
