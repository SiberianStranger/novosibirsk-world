# Mature summer pedestrian

The player uses the relaxed indigo polo in `apps/web/public/people/mature/`. The earlier frozen release is recorded below for comparison. The source character is [Realistic Old Russian Guy (animated)](https://sketchfab.com/3d-models/realistic-old-russian-guy-animated-6b8009a6e4f747f59ccadb121adc3679) by [Jungle Jim](https://sketchfab.com/jungle_jim), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The asset's embedded metadata and the Sketchfab API response agree on its UID and attribution. The downloaded GLB is 76,224,528 bytes, SHA-256 `4432b8e785347fcb1b6040ebcdb01c342a8d7ea02a60e63e74448c580e0029b9`. It contains 53,891 triangles, 102 joints, 16 mesh primitives, 17 embedded images and one animation.

## Current relaxed polo

The garment uses the original MakeHuman pattern and atlas. The lower front, back and side panels gain up to 2.15 cm of depth and 2.25 cm of width per side in model coordinates. The hem hangs up to 3.9 cm lower. A local surface filter softens the sleeve caps and limits each shoulder vertex displacement to 1.25 cm before the lower-panel adjustment. The fitted GLBs preserve the accepted topology, weights, bind matrices and animation tracks. The clearance values in the historical sections below describe the earlier fits.

The fitting script is `local/research/model-downloads/russian-man/relaxed-fit.py`. Comparison renders in `local/screenshots/russian-man/native-views/relaxed-polo-comparison.jpg` show the actual mesh in idle and three phases of the embedded walk. The LOD0, LOD1 and LOD2 SHA-256 prefixes are `54bc3e8c598f`, `ac1cd181a7d8` and `c59ccfca9c4f`, respectively.

## Frozen release

| File | Triangles | Bytes | SHA-256 |
| --- | ---: | ---: | --- |
| street-lod0.glb | 18,938 | 695,480 | `8fb02e1ea16c6d7d2f2d31153281f368414d18271dc682f4d94fd9010952d1d7` |
| street-lod1.glb | 10,390 | 413,112 | `4df4ceb05ad72db32f899228f6a6d0febd8b95b12371fc2612d729c39ab63256` |
| street-lod2.glb | 5,802 | 254,828 | `5ea4861feefcc8fa0696cc66f018651b957aa80fc10f9cc80540c99bb9802183` |
| street-atlas.jpg | | 229,079 | `f003e095f79805cfb2734187b4abd34316213576a68352d3ed93d198036c806b` |
| CREDITS.txt | | 1,563 | `cb54b7f24679921f2e0c624fd850f764d24a92b2c15679e9eb71e1918e118944` |

The frozen set is **1,594,062 bytes**. Its local inspection files are `release-frozen-around.png`, `release-frozen-details.png` and `release-frozen-walk-lods.png` under `local/screenshots/russian-man/`. A front/profile hair attachment test placed the root samples 0.077 cm inside their own LOD scalp. The reduced hair mesh uses 1,450, 760 and 330 opaque triangles respectively, on the existing material. The shoulder check reported zero lost reference pixels and zero exposed covered-skin pixels across all 264 pose/view/LOD combinations at its 3.8 mm sampling pitch. The shoe may dip approximately 9 mm through the flat ground in one phase of the frozen walk. The collar edges and leather appearing through parts of the hem remain visible limitations of this release.

| Fixed front-depth check | Rejected indigo outfit | Frozen release |
| --- | ---: | ---: |
| Chest at 109.7 cm, clearance from the source body | 1.84 cm | 1.33 cm |
| Chest at 114.8 cm | 1.39 cm | 1.38 cm |
| Chest at 119.9 cm | 2.10 cm | 1.49 cm |
| Abdomen at 92.3 cm | 2.32 cm | 1.16 cm |
| Abdomen at 98.4 cm | 2.26 cm | 1.19 cm |
| Abdomen at 104.6 cm | 1.96 cm | 1.11 cm |

These are the 80th-percentile clearance values in six preselected bands. Both versions passed the chest/abdomen bands; the frozen version came closer to the 1.3 cm design clearance. A separate full-width outline check missed its lower bound by 0.1 cm on front-right and back-left at 119.7 cm. Fabrics, normals, collar layering and belt visibility still require visual inspection.

## Garments and hair

| Part | Source and rights | Adaptation |
| --- | --- | --- |
| Face, eyes, arms and hands | Jungle Jim, CC BY 4.0 | The original geometry, texture and age cues remain visible. The cheeks and lower jaw received a small shape adjustment. |
| Indigo polo | Namuhekam, MakeHuman, CC0 1.0 | The single sewn sleeve and body pattern was fitted in the character's relaxed pose. The short placket, knit collar and original UV layout were retained. [Shirts 01 source catalogue](https://static.makehumancommunity.org/assets/assetpacks/shirts01.html) |
| Jeans | MakeHuman male_casualsuit04 and the CC0 export by kblood | Fitted the thighs, calves, waistband and hem to left and right anatomical sections. [CharacterCreator license and part inventory](https://github.com/kblood/CharacterCreator/blob/master/LICENSE-NOTES.md) |
| Oxford shoes | Mindfront, MakeHuman, CC BY 4.0 | Adjusted stance, heel position, ball width and length to the character's fitting last. [Shoes 02 source catalogue](https://static.makehumancommunity.org/assets/assetpacks/shoes02.html) |
| Short swept hair | MakeHuman short04 and the CC0 export by kblood | Fitted, recolored and trimmed the source strand cutouts to opaque geometry. The close taper is baked into the original scalp UVs. [CharacterCreator license and part inventory](https://github.com/kblood/CharacterCreator/blob/master/LICENSE-NOTES.md) |

The local candidate ships its own `CREDITS.txt`. The department-store and personal reference photos informed the fit. Their pixels are absent from the game atlas. The model uses one opaque skinned draw, one shared atlas and a common skeleton across all three detail levels. Switching geometry retains the animation time.

The running revision restores 26 original finger joints to the 30-joint fitted player rig. The converter matches existing hand vertices to the attributed GLB by centimetre-space position, then checks that the original weights collapse to the fitted weights before restoring each match. It retains the fitted rest pose, positions, normals, UVs, triangle indices and atlas. The distant mesh has no vertices weighted to the middle phalanx of the right little finger after simplification, and retains the joint for compatibility with the shared animation. [Reproduction script](../../tools/assets/restore-player-fingers.py)

| Player mesh | Triangles | Reweighted vertices | SHA-256 |
| --- | ---: | ---: | --- |
| `street-lod0.glb` | 19,631 | 669 | `4be2b5a4457130fe82bd6442d1d94cdbb3a2ed29d54ae2ecff3c38d2da4be011` |
| `street-lod1.glb` | 11,068 | 312 | `8954c6cfbbb37727c1eb7abb88e50a87a7d50502bba5ef58603d8ec74fa1a5f2` |
| `street-lod2.glb` | 7,861 | 171 | `ec9f3a9515ee98d16f9ffbadaa2a554fc95fab373c045b3e1a5f72d2fb4fff68` |

The runtime uses an authored standing idle and a sidecar of retargeted Open Motion Project captures. The walk, run, two turning steps, stop and jump come from the Ohio State recordings. The sprint extends the recorded running stride. The retargeter aligns corresponding left and right steps and corrects foot contact, eye line, palm orientation and hand flexion. [Motion provenance and measurements](../../docs/research/player-locomotion.md)

## Fitting reference

The stature target is approximately 1.72 m before the volume of the haircut. The original character's floor-to-medial-crotch distance is 73.59 cm; the projected vertical distance from hip joint to ankle is 80.71 cm. Those measurements describe different landmarks. The EU 43 fitting last in this project uses 27.2 cm from heel to longest toe. This is the men's EU 43 entry in the [Clarks fit guide](https://www.clarks.com/en-gb/fitguide).

| Measurement | Right | Left |
| --- | ---: | ---: |
| Original bare foot, heel to toe | 29.60 cm | 29.68 cm |
| Original bare foot, maximum transverse width | 10.79 cm | 10.79 cm |
| Game fitting foot, heel to toe | 27.20 cm | 27.20 cm |
| Game fitting foot, maximum transverse width | 10.79 cm | 10.79 cm |

The source body remains on disk at the original scale. The fitting last reduces its forefoot length about the heel. The rendered outsole is 30.12 cm long at every LOD. Its transverse width is 12.38 cm on the right and 12.36 cm on the left. The digital insole envelope is inset 0.30 cm at the side, increasing to 0.42 cm at the heel. It provides 1.63 cm of longitudinal toe room and 0.56 cm behind the heel, measured from the fitting foot. Minimum clearance around the entire foot outline is 0.23 cm on the right and 0.21 cm on the left. These margins describe the modeled cavity.

## Inspection

The source body, first beige garment, rejected blue garment and candidate use a common orthographic frame for silhouette measurements. The project captures both sides of the thigh, knee, calf, abdomen, chest, clavicle and deltoid. It also compares the torso in fixed front, side, back and three-quarter depth maps. The front of the actor faces local +Z. The software silhouette check uses the original shoulder surface and a depth-tested, interpolated mask of the skin that should be covered by the sleeve. It samples both animations across all three levels of detail.

The local comparison panels are `local/screenshots/russian-man/indigo-before-after.png`, `polo-body-fit.png`, `polo-walk-lods.png`, `mature-hair-turn.png` and `hair-attachment-before-after.png`. Measured files include `dense-fit-profiles.json`, `section-measurements.json`, `foot-measurements.json`, `hair-attachment.json`, `hair-measurements.json`, `shoulder-check.json` and `measurements.json` under the local character research directory. The fixed-camera inputs and their metric transform are in `fit-depth/`. Each data set identifies its units, source pose or measurement method in the corresponding generator.
