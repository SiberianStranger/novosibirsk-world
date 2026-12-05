# Siberian Kino credits and sources

| Included material | Creator and license | Changes |
| --- | --- | --- |
| Lenin Square district | © OpenStreetMap contributors, ODbL 1.0 | Clipped to the project area, reprojected in meters, processed building footprints, and estimated missing heights and widths. [Database](apps/web/public/world/lenin-square.json) · [Attribution](apps/web/public/world/attribution.md) |
| Low-poly animated Man pedestrian and additional Low-poly Man animations | Kobi and Razvan Savescu, CC BY 4.0, from the pinned n4spb snapshot | Retained the GLB and adjusted height, normals, materials, and animation blending at runtime. [Creators and originals](apps/web/public/people/NOTICE.txt) |
| Player walk, run, sprint, stops, turns and jump | Open Motion Project, ACCAD / The Ohio State University, CC BY 3.0 | Selected motion-capture takes, transferred the joints, corrected shoe contact and prepared in-place runtime clips. [Source and retargeting](docs/research/player-locomotion.md) |
| Asphalt, stone, grass, bark, deciduous branches, and sky | Poly Haven contributors and paramecij, CC0 | Prepared compact textures, two tree forms, and a lightweight sky panorama. [File inventory and hashes](assets/source/scenery.md) |
| Masonry for standard building types | К.Артём.1, CC BY-SA 4.0 | Used an image generator to adapt a local photograph, then compressed and tiled the result. [Source and changes](assets/source/scenery.md) |
| City Trading House facade and metro entrance | A.Savin, Wikipedia. Free Art License 1.3 | Photographs cropped, rectified and resampled by SiberianStranger. [Sources, changes and texture hashes](assets/source/trade-house.md) |
| Square perimeter facade details | Imdestroy, К.Артём.1, Vyacheslav Bukharov. CC BY-SA 4.0 | Five architectural details rectified and assembled by SiberianStranger. [Source photographs and atlas](assets/source/square-perimeter.md) |
| Building footprint operations | Mike Fogel, Alexander Milevski and Vladimir Agafonkin. MIT and Unlicense | polygon-clipping, splaytree and robust-predicates. [Distributed notices](apps/web/public/licenses/polygon-clipping.txt) |
| Three.js | Three.js contributors, MIT | The client includes the engine. [MIT notice](apps/web/public/licenses/three-MIT.txt) |
| Leaflet 1.9.4 | Vladimir Agafonkin and Leaflet contributors, BSD 2-Clause | Bundled for the local PastVu viewer. [License](tools/viewer/pastvu/vendor/LICENSE) · [Viewer and map attribution](tools/viewer/pastvu/README.md) |
| Vehicle dynamics adapted from Jolt Physics | Copyright 2021 Jorrit Rouwe, MIT | Adapted wheel slip and impulses, automatic shifting and clutch timing, and normalized torque-curve lookup for the two-dimensional city simulation. [Jolt Physics source revision](https://github.com/jrouwe/JoltPhysics/tree/7c06cfc25903844e2b9e1618bb7b107969f9b607) · [MIT notice](apps/web/public/licenses/jolt-vehicle.txt) |
| Rapier 0.21.0 by Dimforge | Apache-2.0 | Unmodified WASM and JavaScript bindings for rigid-body driving in the city and test yard. [Source revision](https://github.com/dimforge/rapier/tree/b716d375efc0201003f0cd9ef7168eee0b62c177) · [License](apps/web/public/licenses/Apache-2.0.txt) |
| Architectural studies, street props, footsteps, and synthesized urban ambience | SiberianStranger, Apache-2.0 | Original procedural assets. [Dimensions and reference sources](assets/source/landmark-notes.md) |
| USSR Tram 71-605 (hollow) | Darkkostas25, CC BY 4.0 | Calibrated the shell proportions and converted the door leaves and glazing for movement in the game. [Original and changes](apps/web/public/scenery/trams/NOTICE.txt) |
| Documentation and landmark catalog | SiberianStranger, CC BY 4.0 | Each catalog entry lists a source for identifying the landmark. |

Research catalogs identify candidates for later releases. The distribution excludes 2GIS source files, screenshots, marketplace previews, and texture samples from local research. [Licenses](LICENSE.md).

## Regional data in 0.5.0

Regional geometry and route fixtures derive from © OpenStreetMap contributors, ODbL 1.0. The GLO-30 elevation grid is a modified Copernicus WorldDEM-30 product. Source digests, modifications, the Copernicus attribution and liability notices, and the downloadable derived databases accompany both clients. [Game credits](apps/web/public/licenses/credits.html) · [Geometry and terrain derivation](docs/research/oblast-streaming.md).
