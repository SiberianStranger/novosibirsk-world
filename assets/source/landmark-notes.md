# P1 landmark model notes

Both models are built from Three.js primitives and original procedural geometry. The public references below establish architectural facts and exterior cues. No photo pixels, external meshes or textures are incorporated.

| Landmark | Local support envelope in metres | World transform for lenin-square.json |
| --- | --- | --- |
| NOVAT | x −93.9 to +87.88 including flowerbeds and rear trim, z ±69.3, y 0–41.2 | (288.6633, groundY, −155.0322), rotation around +Y 0.154 radians |
| Lenin Square monument | x ±11.69, z ±20.75, y 0–10.74 | (78.2491, groundY, −115.3351), rotation around +Y 0.176 radians |

Local −X points out of both frontages. Local +Y is vertical and local +Z points toward the south side. The transformations were derived from open-map outlines in the project's square data and checked against the theatre entrance anchor. The remainder of the section heights, paving levels, profiles, cladding colors and monument gestures are approximations for the P1 exterior.

The six bronze figures use original hand-authored section profiles, drapery folds and joint positions. The central windblown coat, the worker, soldier and peasant, and the young figures carrying a torch and wheat follow the monument catalogue's exterior views. The individual faces, hands, clothing details and poses are interpretations for the game. [Novosibirsk heritage catalogue, printed page 144](https://bsk.nios.ru/sites/bsk.nios.ru/files/books/npc-mal.pdf#page=144).

## Collision and viewpoints

- The NOVAT entrance axis crosses the world anchor near (202.20, −140.78). In model space, its stair run occupies x −87.57 to −85.32 and spans 74 m along z. The twelve front piers lie at x −84.95. Four returns on the outer bays lie at x −81.32. The solid entrance wall starts at x −79.6. Keep the central aisle open to the wall if integrating a walkable porch. Use the building body outline behind the porch and a separate simplified stair collision. The west landing at (198.70, −140.78) is clear of the central stair front and flowerbeds.
- The monument's public apron is modelled at 0.20 m. Use the ground or a local step/ramp for apron traversal, and block the raised granite podium. In model space it is approximately x −4.6 to +4.6 and z −20.45 to +19.05. The approach supplied by the level is (60.0, −135.0). Check it with the standard avatar capsule after terrain integration.
- Inspect from the square and from oblique public approaches. Compare the scale of the portico and dome, the podium height, and the silhouettes of the six bronze figures. The theatrical entrance has a visual door treatment for this exterior slice.

## Theatre exterior from the November 2026 playtest

The owner's 2022 panoramas show a continuous front rank of square piers, dark stepped capitals and grey plinths (07), with open returns at the ends (05, 08). The side foyer has tall windows with bronze-coloured tracery above darker entrances, shadowed balcony rails and projecting stone piers (03, 05). The drum has rectangular windows beneath the dome, a wider band of semicircular lights, then a projecting cornice above the curved lower facade (04). The model reproduces these layers in geometry. The dome uses a continuous shell and a procedural texture for the overlapping metal scales.

The 55 m portico, 4.73 m front bay spacing, shaft sections, four return piers, side bay count, upper drum heights, window rhythm and cornice profiles are estimates from these views. The 60 m shell span and the twelve-column description follow the municipal references listed below. The city outline and entrance registration still set the position and orientation.

Panoramas 07 and 08 show paired dark branching lamps on stone plinths at the stairs and low, lengthwise beds with a grass margin. The model places the lamps at local x −86.10, z −23.0 and +25.2. The two beds sit at x −92.3, z −28.5 and +30.7, with an unobstructed central approach. The stair width, lamp heights and branch count, bed sizes, symmetry and seasonal red planting are estimates. The panorama dates and reference catalogue entries are recorded in [the square playtest](../../knowledge/playtests/2026-11-28-square.md). The models listed there were not acquired or incorporated.

### Dimensional audit

The archive passport gives dimensions on PDF page 6 and identifies the plan sections V (vestibule), IV (auditorium and foyers), I (stage), II and III (wings) on PDF page 7. The west photograph on page 8 establishes the relative silhouettes of the stage crown, dome and portico. Page 3 of this same document quotes a 55 m dome. The current municipal source specifies 60 m, which the model uses for the shell. [Archive passport, dimensions and plan](https://archportal.nso.ru/upload/iblock/416/h9l7kipvxc5hnwts57ob62p70718guxq.pdf#page=6), [municipal construction history](https://novo-sibirsk.ru/dep/major/news/122336/).

| Feature | External reference | Game dimensions in metres | Scope of comparison |
| --- | --- | --- | --- |
| Central volume IV | 75 m diameter | 75.0 across the set-back round wall, 78.8 across the widest ground-floor OSM vertices in z | The upper wall was calibrated to the nominal diameter. The lower mapped facade and its transitions follow the open-map outline. Cornices project beyond the wall. |
| Dome | 60 m structural span | 60.0 diameter, springing at y 22.75, crown at 37.10 | The span is sourced. The two elevations are estimates from the pavement datum. |
| Vestibule V | 31.5 × 36 | 32.3 across the foyer at the portico wall. The exposed straight returns to the OSM auditorium run 43.5 south and 44.0 north. | The section line in the plan and the transition vertices on the exterior outline measure different endpoints. The visible returns and the registration of the entrance use the mapped outline. |
| South wing, north wing | 39 × 23 each | South extends 39.5 along z on its east return, with a 25.9 m end span in x. North extends 36.8 along z on its west return, with a 24.7 m end span in x. | Wings are slightly skewed in the mapped plan, so the table gives projected lengths along named local axes. |
| Eastern fly tower | The archive photograph and private comparison model both show the crown behind and above the dome | Highest broad west parapet 41.20, 4.10 above the game dome | The isolated comparison mesh has a high stage edge at approximately 43.6 m and its upper dome region at about 39.6 m. The game transfers the relative silhouette. No absolute surveyed stage elevation was established. |
| Main entrance and levels | Twelve piers along the front in the municipal description and the modern front view. Five main doorways and a cornice on modillions in the passport on PDF page 5. | Twelve street-facing piers, five door bays, five visible stair risers, lower drum cornice at roughly 15.5, upper lights at roughly 20.7 | Views 03–08 control the modern street appearance. Counts and positions of the lamp heads and upper drum bays are visual estimates. |

### Privately supplied SketchUp reference and game mesh budget

The downloaded file `Untitled.skp` is 286,739 bytes, SHA-256 `ddd31f024d336608c081057ea48d4c68616b063134d1d36bb89318de15f7e22e`. The header and metadata identify SketchUp 26.2.0 and display units of metres. Its binary model contains the 3D Warehouse ModelID `407e435e5bb27a8895a4f129ff7f0aea`, matching the [gigacyan catalogue entry](https://3dwarehouse.sketchup.com/model/407e435e5bb27a8895a4f129ff7f0aea). The container includes a small image of the scale figure, a usable 381 × 285 exterior reference photograph and a 1048 × 918 Google Earth snapshot.

The component records inside the 526,047-byte `model.dat` were read locally. The theatre component has 1,049 vertices, 1,968 edges and 939 face records. Every edge resolves to two vertices. The figure (17 faces), terrain (200) and snapshot (1) account for the remainder of the catalogue's 1,157 faces. The theatre-only bounding box in component axes is approximately 180.05 × 142.67 × 43.61 m. Terrain explains the catalogue's hundreds-of-metres site extent. A private orthographic wireframe and the material photograph support the stage silhouette and the order of the drum tiers. The author's public description flags the dome as approximate. The reference SKP, its extracts and wireframe stay in the ignored local research folder. All shipping geometry and the roofing texture are original.

| Runtime resource | Verified count |
| --- | --- |
| Roof geometry | 1,241 vertices, 2,232 triangles, zero degenerate triangles, 53,104 bytes for positions, normals, UVs and indices. The preceding per-panel roof used 4,888 triangles. |
| Roof material | One standard material. A single original 512 × 512 RGBA texture drives colour and bump, using 1,048,576 bytes at level zero and 1,398,100 bytes for the full uncompressed mip chain. It is generated at runtime. |
| Complete theatre and its forecourt | 11 material batches, 66,221 vertices, 40,076 triangles and 2,393,128 bytes of geometry buffers. These totals include the roof, steps, lamps and flowerbeds. |

The polar disk unwrap advances each course by distance along the curved surface. Circumference determines the number of scales in each course. Adjacent rows are offset and each pointed sheet overlaps the course below it. The seam and raised fold share the colour-and-bump texture. The crown and the handoff across the meridian both use continuous UV coordinates.

## Public references

- [Novosibirsk city anniversary note for NOVAT](https://novo-sibirsk.ru/major/news/248414/) identifies the twelve-column portico and major architectural masses.
- [Novosibirsk region details on theatre construction](https://85.nso.ru/stroitelstvo-teatra/) describes the auditorium and stage volumes and the 60 m dome diameter.
- [Novosibirsk Region multimedia archive](https://archportal.nso.ru/kalendar-sobytiy/noyabr/5/pamyatnik-v-i-leninu-/) documents the monument and its alignment with the theatre.
- [City tourist information centre walking route](https://welcome-novosibirsk.ru/articles/acts/krasnaya-liniya-novosibirska/) gives bronze and polished grey granite as material cues. The central figure is scaled to roughly 6.5 m.
- [OpenStreetMap NOVAT outline](https://www.openstreetmap.org/way/25642973), [entrance](https://www.openstreetmap.org/node/654020102), and [monument outline](https://www.openstreetmap.org/way/1254292477). OpenStreetMap contributors, ODbL. See the square dataset for snapshot details.
