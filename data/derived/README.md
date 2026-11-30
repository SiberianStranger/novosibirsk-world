# Lenin Square source register

The distributable mapping derivatives are published alongside the web client in `apps/web/public/world/`.

Release file `lenin-square.json` has SHA-256 `141fc0228b8af62599241377918febeb3f72afd96fb06d1f2beaf03f1844ab0b`. Its display labels include `Оперный театр` and `Площадь Ленина, вход № 2`.

| Layer | Provenance | Date and precision |
| --- | --- | --- |
| Streets, paths, surfaces, buildings and landmarks | OpenStreetMap map API, bbox 82.918,55.027,82.928,55.034 | Exact input SHA-256 and latest recorded element edit in JSON. Source position, summer state and measured dimensions require independent reference evidence. |
| Building heights | OSM height where given, OSM levels × 3.2 m where present, class defaults otherwise | Render estimates preserve their origin per feature. The NOVAT source tag is 15 m and does not establish cupola height. |
| Ground elevation | Constant Y=0 for the first slice | Placeholder with no measured vertical datum. |

The map credit is © OpenStreetMap contributors. [Copyright information](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Reproduction steps and axis convention are in the geo tool README.

## P1 route checks

- Spawn is on OSM footway 570435290, about 11 m from the edge of the estimated carriageway.
- The linked OSM footways to metro entrance 2 give a 89.06 m route along the clear side of the entrance parapet.
- The linked OSM paths towards the theatre plus a final 15.65 m open-ground connection give a 270.89 m route to the marked approach, which sits 3.5 m west of the mapped door.
- The memorial approach is 14.09 m from the spawn across open prototype ground.

These are two-dimensional checks against building and memorial footprints and estimated road edges. The ground connections and public access remain to be verified against dated street-level evidence. The scene does not represent the interior of the theatre or metro.

The spawn heading is 107° clockwise from north. From the spawn position the theatre doorway bears 92.1° and the memorial footprint centroid 137.4°, placing both directions on either side of the initial view axis. These are plan bearings. The actual camera offset and horizontal field of view govern framing.

Walking check points use local `[x,z]` metres in route order.

- Metro entrance 2: `[51.65,-146.35]`, `[42.11,-198.94]`, `[40.50,-208.59]`, `[41.05,-209.86]`, `[57.99,-204.89]`, `[51.50,-202.91]`.
- Opera Theater (`Оперный театр`): follow the metro points through the fork at `[57.99,-204.89]`, then `[83.05,-168.87]`, `[87.01,-152.43]`, `[96.76,-130.02]`, `[119.43,-133.67]`, `[169.15,-141.69]`, `[173.89,-142.45]`, `[183.38,-143.98]`, `[198.70,-140.78]`. The last link crosses the prototype's open ground.
