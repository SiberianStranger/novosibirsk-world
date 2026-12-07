# Changelog

## 0.5.8 — Railway services, weather and the Akademgorodok corridor

Published December 7, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.8-p3) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47774661573) · [Frame profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47774661751) · [VAZ dynamics and traffic](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47774661589) · [Pages deployment](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47786351804) · [Offline Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47784355214) · [Anonymous Windows download and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47785559573).

- Lay period railway tracks, electrification, platforms and crossings. Run reconstructed ED4M commuter trains and regional segments of long-distance trains. Board, take a seat, save aboard and alight at an open platform-side door.
- Run ten historical tram routes with a 21-car roster. Use the licensed KTM-5 body, separate bogies and opening doors. Draw rail heads above shared terrain and road surfaces.
- Rebuild the sedan from the licensed VAZ-21099, repair VAZ-2114 panels, and preserve a continuous body at each distance. Hold parked cars with their brakes, allow roadside takeover and stepping or bailing out at driving speed, and enable optional turbo in debug mode.
- Make a scheduled bus drivable, retain its physical body across the handover, and add through-bus connections to Akademgorodok. Restore southern terminal roads, shape dacha footprints and rework NSU landmarks.
- Apply gradual Mi-2 cyclic and lift response. Add joint-limited falls, directional air control, supported rises and nearby NPC knockdowns.
- Reconstruct measured station and co-operative façades, northern landmarks, the Ob rail bridges, and approaches near Rechnoy Vokzal. Restore physical portals for Krasny Prospekt and repair regional road seams.
- Add sunlight, local night lighting, cloud shadow, rain, fog, wheel dust and exhaust. Move language, sound and weather into settings. Keep one visible label per named road at its selected world position.
- Hold scheduled buses on sloping platforms and reserve the full initial merge space. Use the dated same-name inbound platform at Morskoy Prospekt and retain the paired road and platform records at Rechnoy Vokzal. [Route data and measurements](docs/research/south-corridor-058.md)
- Recover ten additional mainline commuter stop visits (`80/98` exits, `0` unsafe releases) with planar strip triangulation on curved platforms. Separate standalone Metro Entrances #3 and #4 at Garin-Mikhaylovsky Square and rebuild the two-level Suburban Station with its elevated glass skybridge (`4.15 m` road clearance), `34.55 m` clock tower, and walkable overpass concourse serving Platforms 1–7. [Suburban station](docs/research/suburban-station-058.md)
- Upgrade the Opera House relief, capitals, portals, gallery, drum and night forecourt lanterns, add Theatre Square landscape and street fittings, and expand measured central radial frontages from 10 to 44 LOD groups (`63` footprints) while cutting unique frontage materials from 31 to 5. [Central detail](docs/research/center-detail-058.md)
- Add CPU-budgeted fixed-step catch-up, spatial obstacle grids, and distant GPU resource release, lowering hosted frame-profile median CPU time from `233.5 ms` to `49.5 ms` (`6.12 ms/tick`). [Frame lag analysis](docs/research/frame-lag-058.md)
- Add welded bathymetric riverbeds with buoyancy and shoreline recovery, outer parapets on elevated Ob ramps, under-bridge Mi-2 airspace and the 70 m Bugrinsky arch envelope, engine-off autorotation/IGE/ETL, a 13-body native spherical-joint ragdoll with high-drop collapse and under-chassis escape, per-slot bus hijack release, road-aligned multi-track crossing gates, full-bumper tram sweeps, internal-edge smoothing, 120 Hz kinematic rail interpolation, and in-place floating-origin rebasing. [Physics fixes](docs/research/physics-p0-fixes-059.md)
- Introduce a deterministic four-season `ClimateState` foundation (defaulting to summer) with road wetness hysteresis and wet tyre grip, cabin and under-bridge rain masking, light-space texel shadow snapping, under-bridge streetlamp pools, automatic rain/fog headlamps, nocturnal/rainy bird gating, and procedural WebAudio for rain, wet tyres, wind gusts, Mi-2 rotor/turbine, and railway bogie joints. [Climate couplings](docs/research/climate-couplings-059.md)
- Activate six additional regional surface classes (`cemetery`, `farmyard`, `heath`, `beach`, `sand`, `orchard`) and `orchard`/`scrub`/`allotments` vegetation, expand night ground-floor retail storefront profiles (`4,490` mixed buildings) from privacy-clean height and directory corroboration, preserve roof/material/colour/lighting/barrier tags in the OSM importers, and render eight procedural Soviet housing series archetypes with pitched roofs and batched facade details. [Geo enrichment](docs/research/geo-2gis-osm-enrichment-059.md)

The [acceptance table](ROADMAP.md#acceptance-for-058) records the remaining client checks and the scope of each measurement.

## 0.5.7 — Calibrated vehicles, route 13 and Ob crossings

Published December 5, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.7) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47523393941) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47526477160) · [Anonymous Windows and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47526360585).

- Calibrate the three VAZ models separately and reshape the hood, grille, lights, doors and glazing in all three detail levels. Vary ambient vehicle models and paint. Use the player's character in the driver's seat and a civilian in ambient traffic.
- Offer boarding only when the stopped car and its door can admit the player. Allow manual recovery of a stopped overturned car in ordinary play. Adjust lane and bus clearance reservations around the central approaches.
- Model period trams and the full January 2022 route 13. Add rail joints and suspension response, numbered stops, contact wires, open-door passenger access, seats, line sound and ride saves.
- Add Mi-2 angular inertia, transparent glazing and a cockpit for the player. Animate a gradual airborne release before native ragdoll and recovery.
- Refine road and water ownership at the city boundary and retain distant terrain and building volume across all camera bearings. Reconstruct the Oktyabrsky, Dimitrovsky, Bugrinsky and metro bridges from height-aware profiles.
- Rebuild the lower promenade and upper paths with walkable stairs, railings, period waterfront landmarks and paving. Reconstruct the co-operative's projecting façades and the streets around the Opera theatre, with one owner for the overlapping building frontage.

The [release acceptance table](ROADMAP.md#acceptance-for-057) records runtime verification and limits.

## 0.5.6 — Railway station, metro interchange and Mi-2 handling

Published December 5, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.6) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47490165184) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47492119122) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47491980632).

- Rebuild the Mi-2 in a civilian blue and white livery. Integrate rotor thrust, angular response, loaded wheel contact, airborne exits and native ragdoll recovery. Add a spring orbit camera and rooftop entry, exit and save restoration.
- Improve aerial road depth and detailed terrain transitions. Classify mapped paving, paths, grass and curb rims separately. Rebuild central stone façades, projecting balconies and mounted street lettering.
- Rework hand articulation and torso lean in the player's run and sprint. Reserve the Gosbank traffic merge and check bus clearances with the full vehicle outline.
- Add mapped building frontage, markings, parking, overhead wiring and vegetation along Vokzalnaya Magistral, plus the main and suburban stations and the walkable lowered forecourt.
- Add Sibirskaya and Ploshchad Garina-Mikhaylovskogo, passenger service between them, their street entrances and two continuous passages to Krasny Prospekt.
- Use optimized VAZ-2101, VAZ-2114 and reconstructed VAZ-21099 variants with interior meshes, translucent glazing, animated wheels, seated drivers and paired plates.
- Add the separate local model catalogue and conversion pipeline with source records, metrics and comment backups. Simplify map image collection into resumable paired-layer batches and add panorama preview and image saving.

Verification and known limits are recorded in the [acceptance table](ROADMAP.md#acceptance-for-056).

### Release checks

The tagged source `870d0a5a4b4f4d8a722d68fa17b96f52faee45d2` passed 240 unit tests, 25 regular-browser scenarios and three mapped road routes. The updated GIS reports measured final speeds of 0.306 and 0.146 m/s in the two city circuits, with finish offsets of 0.36 and 0.41 m. [Exact source checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47490165184).

Anonymous HTTPS verified all 4,478 files and 177,504,494 bytes from the tested web artifact. Windows packaging verified the same contents in the archive. An independent runner downloaded the published 647,057,350-byte ZIP, verified SHA-256 `3cb303c4a14a6782d878d27cade81e6ceb3cfc51646071f7ccdcfcf7437dc814`, started the game offline and checked native export, import and export again at the Tatarsk checkpoint. [Web hash checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47492119122) · [Public ZIP and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47492326413) · [Release ledger](knowledge/releases.md).

## 0.5.5 — Historic streets, Mi-2 flight and diagnostics

Published December 3, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.5) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805446) · [Paired frame profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805503) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47031568370) · [Anonymous Windows download and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47031533665).

- Add the Mi-2 on the Opera service apron, with pilot controls, rotor animation, save and restore support, touchdown checks and a flight terrain overview.
- Reconstruct selected centre façades and northern landmarks from period references. Extend close street rendering across the old city boundary.
- Add the raised academy parking divider and two angled parking rows. Remove six inferred inner lamp stands while retaining mapped lamps and trolley contact equipment.
- Centre the local atlas at the player and keep a separate province overview.
- Add debug-only sprint, the overturned-car recovery action and a downloadable IndexedDB-backed session journal.
- Adjust the memorial camera, allow safe exits from stationary overturned vehicles and preserve reciprocal motion after bus impacts.
- Reserve the Kalinina merges and keep pedestrians clear of player spawns and restored positions.
- Index road and terrain lookups and batch compatible bus meshes. Record browser profiling results for the integrated build.
- Link local housing and directory evidence to game footprint IDs. The release includes the extraction tools and aggregate counts.

### Integrated playtest receipts

A frontal collision driven with ordinary keyboard input measured a sedan at 30.98 m/s before impact and 1.57 m/s backwards afterwards. The same impact accelerated the bus to 3.78 m/s. The same browser test checked mantling and crouching on the monument. [Physics browser replay](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805446).

A downloaded session report retained all 659 diagnostic events during a browser test that toggled Debug, restored a save, handled errors and retried an asset load. Long sessions keep aggregate counters when event storage reaches its explicit limit. [Session journal replay](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805446).

Matched SwiftShader profiles on the same hosted runner compared 0.5.4 with the exact 0.5.5 source. Mean JavaScript time fell on the square (98.69 to 89.23 ms), while driving (127.16 to 96.31 ms), while riding a bus (116.62 to 100.22 ms) and at Kalinina Square (109.76 to 80.41 ms). It rose at the memorial (99.85 to 109.76 ms) and the regional boundary (61.31 to 62.85 ms). Median software frame intervals were mixed. The regional boundary rose from 250.0 to 316.6 ms, with 148,738 to 185,798 submitted triangles, and Kalinina rose from 416.8 to 433.3 ms. These tests use a software renderer. Frame rates on the target laptop remain unmeasured. [Paired frame profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805503).

## 0.5.4 — Street journeys and the north corridor

Published December 3, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.4) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46984897151) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46990054280) · [Windows download and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46989685140).

- Press C to crouch and stand inside a bus. Walk through the open passenger door. The street entrance no longer needs an interaction prompt. Service buses have a seated driver with both hands on the wheel. Drivers and other NPCs use the stock low-poly civilian model. The mature model is reserved for the player.
- Pedestrians retain their identities through walking, waiting, seating, boarding, riding and alighting. They wait at a specific platform, reserve actual seats and yield to passengers leaving the bus. Metro riders are bound to a specific train departure. The managed simulation has 24 pedestrian slots and allocates at most eight visible managed rigs alongside ambient walkers. Distant travel advances at a coarser rate.
- Mapped curb approaches let scheduled buses signal, pull in, stop with the passenger door near the platform and wait for a safe gap before merging. Cars can pass a stopped vehicle along an eligible adjacent mapped lane after checking the space to move out and return.
- The monument collider follows the visible stone tiers. Walk around the plinth corners and use a forward jump to climb a reachable ledge. The player grips the edge, places one foot followed by the other and stands on the surface. A blocked landing prevents the grab. Moving away releases it.
- The detailed route extends from Lenin Square and the railway station through Kalinina Square, Bogdana Khmelnitskogo Street, Uchitelskaya and AZS to the Jubilee department store. The new detailed landmarks include the Kalinina stela, House-Book, cafe frontage and Jubilee glazing and sign. Lane markings, tram track, tagged overhead wires, lamps and trees stream around the observer.

### Transit and site coverage

The two public directions of municipal route 34 retain the official 35 and 34 stop records. The continuous passenger paths measure 19.260 and 18.650 km between the railway station and Tyulenina. The ride continues on the same bus through Kalinina Square, Uchitelskaya, AZS and Jubilee, including after a portable save. Lines 5 and 8 connect the north network to Lenin Square. A regional geometry audit confirmed 67 of 69 modeled berths. The two unresolved platforms remain in the route data and keep their doors closed: the outward Ice Arena stop and the inbound Svechnikova stop.

Native curb tests measured about 24 cm of clearance at the tested Ordzhonikidze bay, 5 cm at AZS and 11 cm at Uchitelskaya. The northern corpus spans 3.44 km² and includes 1,160 road fragments, 1,073 paths, 351 surfaces and 1,045 buildings. Window, door and facade proportions follow the cited references and are modeled estimates. [North corridor](docs/research/north-corridor.md) · [Facade sources](assets/source/northern-frontages.md) · [Traffic verification](tools/lab/README.md).

### Browser performance

A paired Chromium SwiftShader run used the same runner and camera poses. On the square, submitted triangles fell from 978,300 to 406,362 and the median software frame interval improved from 733.3 to 633.4 ms. Mean JavaScript time changed from 96.20 to 93.05 ms. At Kalinina, triangles fell from 834,245 to 193,471 and the software median went from 516.7 to 416.6 ms. Mean JavaScript time rose from 65.76 to 90.94 ms there. Initial resident path planning peaked at 63.7 ms at the measured northern spawn. Its settled median was 0.2 ms. The paired run measures software rendering. [Paired profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46984897826).

## 0.5.3 — Street transit, seating and physical impacts

Published December 2, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.3) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46932409386) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46934256166) · [Windows download and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46934164702).

- Walk through an open bus passenger door from the pavement. Walk back out at a stop or terminal. E still requests the next stop while riding.
- Use C to crouch on the metro platform or in a moving coach. The street entrances connect to the platforms through their stairs and passages. The camera stays inside the coach as the player reaches its end walls.
- Walk up to a bench or passenger seat and press F to sit. Press F again or resume movement to stand. Seating is available on the street, at a stop shelter, on a metro platform, inside a metro coach and on a bus.
- Open the Atlas with M and switch on Bus routes. Solid lines show complete mapped routes. Dashed lines show mapped sections. Zoom in to see stops and route numbers.
- The Bulgarian House has a detailed corner tower, street-facing wings and an arcade across the pedestrian terrace. Nearby stops get a roof and bench where the road, buildings and pedestrian approaches leave enough room.
- A hard vehicle impact transfers the pedestrian from the walking capsule to a thirteen-body ragdoll. Joint and ground contacts govern the fall. Clothing follows the skeleton. The player regains walking control after standing.
- Cars and buses reserve road space before entering conflicting movements. Bus stop lines account for the chassis swept path and leave room for people using the marked crossings.

### Transit coverage

The open catalog contains 3,267 stop records and 165 route variants, including 136 bus variants. The game derives 924 runnable sections from 129 additional bus variants. Destination signs use the last stop served by each section. The city has 45 ambient car slots and up to 30 scheduled buses, with 16 regular slots and up to 14 additional buses dispatched around the player. Browser verification near the starting point observed four moving additional buses on routes 1, 5 and 21. The normal traffic run observed six additional buses.

Of the catalog's stop records, 1,773 surface platform records qualify for shelter placement. The game places up to 40 nearby shelters in a 170 m radius, subject to pedestrian and curb clearances.

A separate local inventory extracted 365 bus routes from 2GIS for coverage comparison. The public game data comes from the OpenStreetMap catalog. [Map attribution](apps/web/public/world/attribution.md) · [Traffic verification tools](tools/lab/README.md).

### Traffic verification

Three runs with native vehicle physics covered 420 seconds of normal plaza traffic, 240 seconds of dense traffic near the chapel and 180 seconds with a temporary pedestrian obstruction. Each finished with no persistent blockage, circular wait or abrupt transition at a simulation boundary. In the dense run, one bus waited 178 seconds before clearing its queue.

The Bulgarian House follows its mapped footprint and photographed proportions. Façade dimensions and courtyard details remain approximate. [Model sources](assets/source/square-perimeter.md).

## 0.5.2 — Street movement and transit

Published December 1, 2026 (Moscow time). [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.2) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46526001951) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46529246204).

### Added

- Take over a stopped traffic car from its driver’s door. The driver leaves and the player takes control of the same vehicle. Press C to squat or stand, including on the bonnet of a moving car.
- Board the scheduled buses serving the modeled central sections of routes 21 and 54 in either direction. Route 8 remains available. The regular city has 45 ambient cars and 16 scheduled buses.
- Open the local PastVu viewer from the repository to search and map a downloaded archive. The browser game and Windows archive ship separately from that research data. [Viewer instructions](tools/viewer/pastvu/README.md)

### Changed

- Rebuilt metro entrances, halls, passages, station lighting and train interiors. The two services use separate tracks and display the departure interval for each direction. An approaching train can be seen on the opposite track while waiting on the platform.
- Place street names at fixed map coordinates and show the current street and administrative district in the HUD. Pan and zoom across the oblast atlas, and let the minimap zoom out as the car gains speed. The diagnostics toggle is saved.
- Show startup progress and three illustrated local-history cards. Asset batches yield during startup so the interface can keep drawing.
- Refine bus glazing, wheel openings and traffic lights, and add taller firs near the centre. The pedestrian has revised hands, scalp and squat balance.

### Fixed

- Walk through open metro doors with ordinary movement and run inside all four coaches. The moving train retains working coach-end contacts and plays station ventilation, door and rolling audio.
- Keep starter-car wheel geometry and suspension available at startup. Prevent normal jumps and steps from triggering endless body rotation, and allow recovery after a hard knockdown.
- Keep a standing or squatting player on a smoothly moving bonnet and release support under a strong change of motion. Delay and smooth the chase camera’s change of direction when reversing.
- Align physical ground and building foundations at regional tile edges. Native sedan tests drive 14.302 km over nine streamed seams in five legal directions.

### Known limitations

- Pedestrian impact and recovery use a single physical capsule. Articulated ragdoll motion and the full regional transit schedule are still pending.

## 0.5.1 — City vehicle physics

Released November 30, 2026. [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.1) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46486306143) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46488777075).

### Added

- Use Rapier at 120 Hz in the regular city for the player sedan, nearby traffic, buses and the player capsule. Vehicle contacts transfer spatial linear and angular motion, and the wheel controller supplies independent suspension support. [Physics implementation and measurements](docs/research/city-rigid-physics.md)
- Store optional native pose and velocity in sedan, bus, and passenger saves. Earlier portable files remain readable. [Save contract](docs/spec/10-portable-save.md)

### Changed

- Read the rendered chassis, wheels and vehicle audio from the native frame. The northern bypass bridge uses the same deck sections for rendering and support. Active vehicles can retain already loaded terrain collision through visual tile eviction.
- Use actual route progress and a physically stable stop to drive the passenger bus journey and its arrival state.

### Fixed

- Climb the Opera House stairs to the recessed entrance, restore the moving pose from earlier walking saves, and jump immediately after import. Contact on the parked sedan supports bonnet boarding and the player can save and restore on the bonnet.

### Known limitations

- The player uses one physical capsule. Articulated limb contacts, water buoyancy, more detailed vehicle models and target integrated-graphics measurements remain follow-up work.

## 0.5.0 — Novosibirsk Oblast and the metro

Released November 30, 2026. [Play in the browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.0) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46387795554) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46389479917). The previous release is [0.4.1](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.4.1).

- Stream OpenStreetMap roads, building footprints, water and Copernicus terrain across Novosibirsk Oblast, preserving the original city centre and existing save coordinates. The measured 01К-02 corridor connects Kamen-na-Obi to the oblast street network. Terrain uses 32, 64 or 128 m spacing according to local detail. [Regional measurements](docs/research/oblast-streaming.md)
- Rebuild the Lenin Square and Krasny Prospekt passenger halls, platform approaches, entrances and train. Distinct architecture, station signs, passenger camera controls and journey information are covered by the game scenarios. [Station research](docs/research/metro-stations.md)
- Draw street labels on the mini-map using nearby geometry and show settlement names across the region. [Map implementation](apps/web/src/atlas.ts)

## 0.4.1 — Connected river streets and reciprocal vehicle impacts

Released November 30, 2026. [Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.4.1) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313036546) · [Public Windows verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313927304).

### Added

- Connect 259 cells over 16.97 km², including Fabrichnaya Street, the river port and Gorodskoye Nachalo Park. Krasny Prospekt now links the city centre and the waterfront approach past Alexander Nevsky Cathedral. [Map provenance](data/derived/p2-world.md) · [Right-bank routes](docs/research/right-bank-corridor.md)
- Display startup stages, asset counts and retry while the first street scene loads. [Loading checks](docs/research/loading-screen.md)
- Let the player jump from the parked sedan's bonnet to its roof and restore a save on either surface. [Riding checks](docs/research/traffic-riding.md)

### Changed

- Reuse the atlas base drawing across updates to the player marker and group the map's jump targets into geographic zones. [Browser controls](tools/lab/ci-browser.cjs)
- Update City Hall's stone and facade details, the summer canopy behind the museum and around the theatre park, and the character's shoe contact on stairs. [Building references](assets/source/square-perimeter.md) · [Canopy](docs/research/park-canopy-roofs.md) · [Locomotion](docs/research/player-locomotion.md)

### Fixed

- Allow cars to separate after side contact. Parked and moving cars and buses exchange momentum, and manual bus saves preserve collision motion. Background route 8 buses enter and leave through road portals and continue serving both mapped directions. [Collision measurements](docs/research/car-dynamics.md) · [Bus fleet checks](data/derived/p3-transit.md)
- Remove overlapping generic facade and roof surfaces while preserving visible upper storeys and courtyard walls. [Citywide geometry and pixel checks](docs/research/generic-facades.md)

### Known limitations

- The connected right-bank street surface uses modeled terrain heights. The two passenger journeys retain their existing playable directions. The background fleet also travels along the two route 8 directions. [Street coverage](data/derived/p2-world.md) · [Passenger scope](data/derived/p3-transit.md)

## 0.4.0 — From the city center to the Ob and Kalinina Square

Released November 29, 2026. [Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.4.0) · [Route and browser checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46294484951) · [Windows checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46295621368).

### Added

- Connected 241 cells covering 15.79 km². The streets reach the main railway station, State Circus, Central Market, Aura, Rechnoy Vokzal, Mikhailovskaya Embankment, Gagarinskaya and Kalinina Square. The atlas shows the playable perimeter and bilingual destination markers. [Map provenance](data/derived/p2-world.md) · [Camera references](docs/research/station-kalinina-sightlines.md)
- Added the left driver door of the street bus, with handover at the curb. Players can jump onto the bonnet and roof of a slow-moving traffic car, then jump off or lose their footing as it moves. [Bus routes and controls](data/derived/p3-transit.md) · [Vehicle riding](docs/research/traffic-riding.md)
- Added separately adjustable sound volume and map transparency, with controls for movement while the atlas is open.

### Changed

- Reduced startup map downloads by sharing feature records across cells and moving the full directed road graph outside the startup load. The previous cell IDs, object anchors and saved coordinates are retained. [Delivery measurements](docs/research/corridor-delivery.md)
- Refined the avatar's gait, idle and hand motion and the fit of the indigo polo. Updated paving, shopfronts and glazing around Lenin Square, the Opera House roof and the park walks. [Character measurements](docs/research/player-locomotion.md) · [Polo fit](assets/source/russian-man.md) · [Square frontage](assets/source/square-perimeter.md)
- Revised the camera and street audio, road-speed steering, surface braking and tire contact. Vehicle impacts transfer speed and yaw between cars and excite the chassis pitch and roll. [Driving measurements](docs/research/car-dynamics.md)

### Fixed

- An unloaded wheel retains finite rotation after a curb or body impact. The control routes and the browser's checkpoint test exercise driving and restoration through the regular game controls.

### Known limitations

- Street geometry uses an approximate terrain plane with local curb and bridge levels. The playable bus and metro routes each operate in one direction. [Map evidence](data/derived/p2-world.md) · [Transit scope](data/derived/p3-transit.md)


## 0.3.0 — Downtown streets and vehicle handling

Released November 29, 2026. [Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.3.0).

The map covers 3.54 km² across 54 downtown cells. It extends the playable streets toward Kamenskaya Street and connects Exit 6 of Krasny Prospekt to the main map. The City Trading House has a dedicated model with photo-derived facade and metro entrance textures. [Map provenance](data/derived/p2-world.md) · [City Trading House asset notes](assets/source/trade-house.md).

The playable character now uses the mature pedestrian model with dedicated run, sprint, jump, and landing animations. Movement adds gradual acceleration and a recoverable sprint, and saves can restore horizontal momentum while airborne. Street audio distinguishes footsteps on pavement, grass, and asphalt, and adds vehicle sounds tied to engine load, shifting, braking, tire slip, and impacts.

Traffic follows four through routes across six lanes. Drivers maintain speed-dependent separation and check the junction exit before entering. Pedestrians wait for a compatible signal at two mapped crossings. Regression checks cover movement and save restoration, both driving loops, and traffic passing the chapel after a blockage clears. [Traffic analysis](docs/research/center-traffic.md) · [Release acceptance criteria](https://github.com/SiberianStranger/novosibirsk-world/blob/v0.3.0/ROADMAP.md#acceptance-criteria-for-030).

Vehicle handling uses adapted Jolt Physics calculations for wheel slip, tire impulses, automatic shifting, clutch timing, and engine torque. The model follows suspension travel, and the camera eases through turns, braking, and reverse. Shift activates the handbrake. [Vehicle research](docs/research/car-dynamics.md) · [Source and license](ATTRIBUTION.md).

## 0.2.1 — Language persistence

Released November 29, 2026. The game remembers the language selected on the title screen or in the pause menu. Loading a save file restores the language recorded in that save. The Chromium check now switches languages on the title screen before resuming play. [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.2.1).

## 0.2.0 — City blocks and passenger journeys

Published for browsers on November 29, 2026. [Roadmap](ROADMAP.md) · [Source at v0.2.0](https://github.com/SiberianStranger/novosibirsk-world/tree/v0.2.0).

The central district is divided into 16 cells. This release added a drivable car with safe exit beside the door, background traffic and signals, a short bus service, and a metro journey ending in a separate street area. Saves retain passenger and vehicle state. Other additions include camera zoom, jumping, a separate sprint action, and a map arrow showing the character’s heading.

The Opera House, surrounding buildings, and public-space details were refined using archival measurements, SKP models, and street-level and satellite imagery. Materials represent the dome’s scales and the four-part paving pattern. The release added three-dimensional spruce trees and one mature pedestrian. His clothing remains subject to a separate art review. [Release verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46198438788).

## After the laptop playtest — November 28, 2026

Added checks for two kinds of memory headroom and a limit on concurrent local runs. Corrected the map arrow to follow character heading. These changes landed in source after the first test ZIP.

## First playable area — November 28, 2026

Siberian Kino became the approved title. The first summer walking area covered Lenin Square, with the monument as a starting landmark, the Opera House, a metro entrance, ambient street activity, and sound. The same scene runs in a browser and the Windows desktop shell. Save files can be downloaded through the Esc menu and carried between clients.

Added end-to-end checks for walking, save files, and discovering landmarks, along with a diagnostic camera for matching panoramas. Local captures are stored separately from the code and distribution. Research covered geodata, standard building series, model sources, and scaling Three.js to a large world.

## 0.1 — November 28, 2026

Established project directories, a technical specification, a catalog of 100 landmarks, the source-data inventory, technology decisions, and acceptance criteria. Reviewed four external projects, local 2GIS data, and ExM material. Recorded GitHub Free limits and the publication workflow.

Both target configurations were clarified to use laptop integrated graphics. Added workflows for retopology, baking, and texture generation, plus a dedicated check for derivative asset rights. Measurements from four local models provide examples for planning conversion. The specification also gained portable saves from the Esc menu, the full transit network, future regional expansion, research on TES, Fallout, and GTA, and an architecture for future server sessions with dozens of players.

Summer was confirmed for the MVP. In the full game, spring, summer, autumn, and winter follow an in-game calendar. The acceptance plan covers the annual cycle on foot, in transit, and when transferring a save. Thirty more K-words were proposed for the cover line NOVOSIBIRSK 1:1 / SIBERIAN …, drawing on everyday life in Russia, city observation, and humor.

The verification process adopted lessons from Endgame: Singularity on reproducible slices, failures caused by test scenarios, and linking playtest findings to the build that fixes them. The specification was submitted for approval before programming began.
