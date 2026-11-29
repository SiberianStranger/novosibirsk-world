# Downloaded models and textures

The registry included 50 files from 24 families, downloaded on November 28, 2026 from 20:20 to 20:55 Moscow time. For each file, the byte size, SHA-256, format, destination, and processing status are recorded. The formats of individual models have been checked for headings and structure. The composition of the archives was checked using the table of contents without complete unpacking. [File Registry](../../data/catalogs/asset-intake.tsv).

CGTrader cards are mapped to model IDs in the download metadata. The registry lists publicly available cards and the authors listed on them. If the card or conditions could not be confirmed, the `owner-confirmed (research)` mark applies. For Royalty Free, the platform specifies that a third party should not be able to extract the model separately from the product. CGTrader materials and trial derivatives are stored locally. [Royalty Free Terms](https://help.cgtrader.com/hc/en-us/articles/360015124437-Royalty-Free-License).

## Composition and repetitions

- The `fir_tree.glb` contains two triangle groups and three built-in 2048 × 2048 maps. The two color maps are SHA-256 matched and occupy 6,188,419 bytes. The tree is static. `fir+tree.7z` contains variants for Maya, Blender, 3DS, FBX and OBJ, five TGA cards and MTL material. The XT3D card specifies 2324 polygons. In GLB they are represented by 4648 triangles. [Lowpoly Fir tree](https://www.cgtrader.com/3d-models/various/various-models/lowp-51a59fb9-3abb-4c3c-8d5d-9314d6f60c92).
- `pines.rar` contains the Blender scene, its backup copy, FBX, OBJ, DAE, Alembic and images. `leaf.png` occupies 64093 bytes. It's next to a map of the cortex, its normals, and seven images to view. [Game Ready Low Poly Pine Tree Collection](https://www.cgtrader.com/3d-models/plant/other/game-ready-low-poly-pine-tree-collection).
- The Calocedrus archives contain the same nine cards, the Euonymus archives contain the same 96 cards. The names, sizes and CRCs are the same. The Calocedrus FBX package is complemented by three sizes with three levels of detail. Euonymus has summer, autumn and spring leaf variants recorded. [Incense Cedar Collection](https://www.cgtrader.com/free-3d-models/plant/conifer/2021-pbr-incense-cedar-collection-calocedrus-decurrens), [European Spindle Tree Collection](https://www.cgtrader.com/free-3d-models/plant/bush/2021-pbr-european-spindle-tree-collection-euonymus-europaea).
- The `Top.glb` contains 19 grids, six cards and no skeleton or clips. This is a top export from CLO. `Top+13.fbx` refers to a different card. `Untitled.Obj` and color card refer to the male head model. [Basic top Tank](https://www.cgtrader.com/free-3d-models/character/clothing/basic-top-tank-3d-model), [3 D Men T-Shirt](https://www.cgtrader.com/free-3d-models/character/clothing/3-d-men-t-shirt), [Male head Realistic Perfect Head](https://www.cgtrader.com/free-3d-models/character/man/male-head-realistic-perfect-head-1aa54e1d-7edc-4321-a3a3-85d1cb73510d).
- The two horse occlusion maps match SHA-256. FBX has an animation container with one layer, but no animation curves or deformer to snap to the skeleton. Map overlay on both grids has not yet been tested. [Animation ready Horse basemesh](https://www.cgtrader.com/free-3d-models/animal/mammal/horse-basemesh-3baa7740-907a-48da-b36d-2d4f49a72257).
- `Field+Textures.zip` contains maps of grass, mushrooms, leaves, different types of stone and dry soil. The names of the four 8K soil maps correspond to the Brown Mud Dry material from Poly Haven. Checking the bytes of the downloaded set and the original remains a separate task. CC0 confirmed for Poly Haven original. [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry), [Poly Haven License](https://polyhaven.com/license).

## Coniferous tree

The trial version takes the bottom branch from the XT3D color map. For the client, a separate cutout of a coniferous branch was used under CC0 from the `#28/diffuse.tga` Yughues set. In both versions the trunk and tiers are rebuilt from simple geometry. The branches radiate around the trunk, their inclination and length changing from base to top. The default model height is 8 m. Three levels of detail share one atlas with transparent pixels cut off. [Branches textures pack 02](https://opengameart.org/content/branches-textures-pack-02), [notice of origin](../../apps/web/public/vegetation/NOTICE.txt).

| Option | Geometry, bytes | Atlas, bytes | Total, bytes | Triangles |
| --- | ---: | ---: | ---: | --- |
| Original XT3D GLB with built-in cards | | | 17 870 184 | 4 648 |
| XT3D derivative for local verification | 35 396 | 69 173 | 104 569 | 356 / 174 / 106 |
| Model for client with Yughues branch | 35 396 | 87 726 | 123 122 | 356 / 174 / 106 |

The derivative with the XT3D material takes up 0.59% of the original GLB. After reducing the atlas for the client from 384 × 256 to 288 × 192, the PNG was reduced from 148075 to 87726 bytes. On a raster inspection from two angles, the silhouette of the tiers and gaps in the crown are visible after reduction. Up close, 356 triangles are displayed, from 26 m their number decreases to 174, from 60 m to 106. The thresholds scale with the height of the tree. The countdown starts from the base of the model.

Reproducible processing is performed from the project root. For local sampling, `intake_fir.py` takes the original GLB and the rectangle `--crop 18 772 1260 2048`. For the client model, the script accepts TGA from the Yughues archive with parameters `--cc0 --crop 115 12 910 1024 --angle -90`. The Three.js binding is in `packages/render/conifers.ts`. [Conversion script](../../tools/assets/intake_fir.py).

## Sample materials

Seven local WebP samples have been prepared from six families. For Calocedrus, Euonymus and hair, the color is combined with the transparency map. Moss, brick and field materials have their color map checked. For the brick model, an atlas of its edges was obtained; for the basalt, the island layout of the UV stone was preserved. These two maps are suitable for snapping to the original grids. [Material conversion script](../../tools/assets/intake_materials.py).

| Sample | Source size, pixels | Result size, pixels | Source maps, bytes | WebP, bytes |
| --- | ---: | ---: | ---: | ---: |
| Branch Calocedrus | 512 × 1024 | 192 × 384 | 598 164 | 23 252 |
| Euonymus summer leaf | 1024 × 1024 | 384 × 384 | 791 696 | 17 244 |
| Hair cards | 1024 × 1024 | 512 × 512 | 1 257 925 | 134 732 |
| Moss, color | 2048 × 2048 | 512 × 512 | 27 116 536 | 40 352 |
| Brick, atlas of edges | 4096 × 4096 | 512 × 512 | 16 727 702 | 61 542 |
| Field, grass map | 2048 × 2048 | 512 × 512 | 1 014 704 | 35 294 |
| Field, basalt map A | 2048 × 2048 | 512 × 512 | 1 639 376 | 80 810 |

The Source Maps column shows the size of the selected files after unpacking. Summary sheet checked after re-reading WebP. Sequential processing of seven samples used up to 155.8 MiB commit with a limit of 384 MiB.
