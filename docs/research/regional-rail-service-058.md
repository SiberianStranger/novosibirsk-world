# Regional rail service

The runtime uses the OSM rail graph dated 31 January 2022, separately from the January timetable observations. Regenerate the ordered route edges with the dated rail research directory.

```powershell
python tools/geo/build-rail-services.py data/research/rail-058 data/catalogs/rail-services-2022-01-31.json
```

| Service | Runtime bounds | Service evidence |
| --- | --- | --- |
| City EMU | Prigorodny Prostor ↔ Novosibirsk-Vostochny, about 22.6 km including staging track | Express-Prigorod winter runs 7309, 7310 and 7311, including the Trans-Siberian crossing of the Ob |
| Southern EMU | Novosibirsk-Glavny ↔ Cherepanovo via Seyatel, Berdsk and Iskitim, about 108.4 km including staging track | Winter run 7103 operated in this corridor to Cherepanovo |
| Southern short working | Novosibirsk-Glavny ↔ Iskitim, about 58.0 km including staging track | Same dated corridor, selectable via the runtime option |
| Russia, regional segment | Ob ↔ Novosibirsk-Vostochny via Novosibirsk-Glavny, about 24.5–24.9 km including staging track | Directional OSM relations 8382151 and 8382148 and shared bridge way 25770565 |

The operator evidence establishes times and routes at the level listed in the [winter bulletin](https://express-prigorod.ru/news/2021-12-03/-12-/). Runtime intervals, stops at the playable boundaries and platform choices are modelled. The two Russia paths prefer the corresponding [westbound](https://www.openstreetmap.org/relation/8382151) and [eastbound](https://www.openstreetmap.org/relation/8382148) members. Track joins, terminal staging approaches and assignments on the regional cut still use adjacent connected railway from the dated map.

The catalogue stores ordered physical edge references. No service path can traverse an edge with incompatible gauge or electrification. Some dated ways lack explicit 3 kV tags. Their IDs are recorded in the catalogue, and a continuous mapped passenger corridor supplies the operational inference. Doors require an actual platform alongside the assigned track and at the position of that door. If a station anchor is known and no suitable platform is present in the runtime geometry, the train can stop and keep its doors closed. The dated launch record places Prigorodny Prostor at the temporary 2021 platform. The nearest corroborated OSM footprint is from June 2022 and is explicitly reconstructed in the regional infrastructure evidence.

Trains use fixed simulation time steps. Traction depends on power, adhesive mass, car masses and grade. Service braking targets the next platform, curvature and speed limits or the limit of movement authority. Dispatch reserves canonical OSM edge blocks and common turnout nodes. A shared single-track section is protected against opposing runs. Road users can be kept out by crossing gate state, and the obstruction callback holds approaching trains until the crossing clears. For terminal turns an EMU changes leading cab and leaves every car in place. Locomotive trains use direction-specific consists with the locomotive leading.

An offscreen train retains its route position and contributes to dispatch. Only trains near the camera or the train carrying the player need render poses. Each car body follows a chord between its bogie pivots. Wheel travel, bogie pose, rail elevation, door release and route chainage come from the same track sampler. A save includes each active consist's state and validates its physical block and train clearance on restore.

Base stock dimensions and masses are carried by the stock module. EMU motor starting effort is modelled around the ED4M technical manual's acceleration requirements. EP2K power comes from the manufacturer and powered-wheel adhesion bounds the starting effort. The TVZ coach represents a locally documented member of the 61-4447 family and the runtime does not claim the precise consist roster for 001/002 on 31 January.

The regional test exercises scheduled movements on the packaged network and published railhead profile, checks the Ob bridge in both directions, records terminal stops and door release, and restores a moving consist on the bridge. The full southern test checks the same car IDs through the Cherepanovo turnaround and return to Glavny. Geometry and terrain coverage polygons from the published regional and oblast layers were checked every 16 m along the dated alignments, including 8,429 points to Cherepanovo. The dedicated central Ob bridge now has an estimated deck maximum of 16.8‰. The service checks an 18‰ ceiling on its immediate bridge and approach routing. The route simulations can run in a sparse worktree using `NSK_RAIL_TEST_NETWORK` to point to the integrated gzip network.
