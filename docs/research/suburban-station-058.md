# Novosibirsk-Glavny Suburban Station and Metro Entrances #3 and #4 (0.5.8)

This document records the January 2022 architectural, cartographic, and physical reconstruction of the **Novosibirsk-Glavny Suburban Station (`Пригородный вокзал`)** complex (`ul. Dmitriya Shamshurina 41`), its elevated glass skybridge and trackside pedestrian concourse overpass, the Main Station granite arch bridges and Fountain Square transition, and the separated standalone **Metro Entrances #3 and #4** of **Ploshchad Garina-Mikhaylovskogo (`Площадь Гарина-Михайловского`)**.

---

## 1. Summary of Historical & Topological Corrections

In the earlier `0.5.6` pass (`docs/research/station-corridor-056.md`), two distinct real-world structures on the southeast side of Garin-Mikhaylovsky Square were conflated:
1. **Removed bogus metro cut in the Suburban Station (`way/52078520`)**: Metro Entrance #3 (`garina-3`) had been cut directly into the turquoise ground wall of `way/52078520`, turning the commuter railway terminal into an underground metro stairwell and flattening the building to a single-storey box. That opening has been removed from `metroBuildingOpenings`, and `way/52078520` (with its adjoining building parts) is now rebuilt as the two-level 2006 commuter electric-train terminal (`Пригородный вокзал`).
2. **Separated Metro Entrance #3 (`garina-3`, OSM `way/384530869` / `node/570742206`)**: Placed on its real mapped open-air stairwell footprint (`[[-1427.42, -625.96], [-1421.44, -613.77]]`, `13.58 m × 5.20 m`) on the upper pedestrian plaza northwest/northeast of the Suburban Station entrance pavilion, modeled with dark-granite stepped parapets, stainless handrails, a corner waste bin, and a freestanding metro «М» totem sign.
3. **Separated & Rebuilt Metro Entrance #4 (`garina-4`, OSM `way/91275219` / `node/2349395952`)**: Placed inside its standalone surface pavilion (`12.58 m × 23.88 m`, `[[-1362.57, -586.87], [-1376.77, -579.49]]`) southeast near `ul. Dmitriya Shamshurina 41к1`, modeled with pale veined-marble cladding, overhanging `0.76 m` fascia, recessed 4-door silver-framed glass porch (`1.85 m` deep), symmetrical white corner retail/service bays, and rooftop bold red 3D «М» crests on both gable ends.
4. **Full Multi-Level Walkability & Underpass Clearance**:
   - **Lower parking loop & service driveway (`way/457378033`)** passes cleanly beneath the Elevated Glass Skybridge (`way/1255699240`) with **`4.15 m` clear vertical headroom** (`y = +0.052 m` asphalt to `y = 4.20 m` structural soffit), preserving both car driving and street-level walking.
   - **Continuous 3D Rapier pedestrian route** connects the Garin-Mikhaylovsky upper plaza (`y = 0.035 m`) up 28 granite steps (or two flanking wheelchair ramps) into the Upper Entrance Pavilion (`y = 4.65 m`), across the Glass Skybridge (`y = 4.65 m`), through the Main Suburban Hall indoor concourse (`y = 4.65 -> 6.60 m`), along the open-air Pedestrian Overpass Concourse (`y = 6.60 m`, clearing `6.12 m` 3 kV DC contact wire and `4.77 m` train roofs), and down 9 two-flight platform stairways (`y = 6.60 -> 1.12 m`) directly onto mapped `rail-058` commuter platforms (`Platforms 1–7`).

---

## 2. Dated Evidence & Provenance Inventory (Target Epoch: January 2022)

All private owner screenshots, Yandex/2GIS panoramas, and PastVu archive lookups remain strictly local outside Git (`AGENTS.md` Rule 10). Only derived numerical coordinates, counts, and procedural geometry are committed.

| Source group | Reference IDs & dates | Role in January 2022 reconstruction |
| --- | --- | --- |
| Local owner intake (`owner-intake-058-20261206-lag-station`) | `#3` (in-game bug capture); `#4` (Yandex cartographic plan); `#8–#11` (**2022 street panoramas**); `#12–#16` (high-resolution architectural & concourse photographs); `#5–#7`, `#17` (2025–2026 panoramas) | `#8–#11` and `#12–#16` establish the primary 2022 appearance of the Upper Entrance Pavilion, Glass Skybridge, Main Suburban Hall, Clock Tower, Overpass Concourse, Main Station granite arch bridges (`#12`), Fountain Square (`#13`), and «Паровоз Проворный» pavilion (`#13, #15`). Younger 2025–2026 views (`#5–#7, #17`) are used strictly for durable pre-2022 masonry/steel structure (completed 2005–2006) and Metro #3/#4 plaza siting; post-2022 commercial banners and newer retail kiosks are excluded. |
| Earlier owner station & metro intake (`owner-intake-20261205`) | `#46–#47` (suburban exterior & Metro #3 stairwell); `#55, #62` (metro concourse & satellite overlay); `#60` (station plaza); `#63` (close-up of Metro Entrance #4 marble pavilion) | Confirms Metro Entrance #3 dark-granite parapet + bin + «М» pole geometry (`#47`), subsurface exit numbering (`#55, #62`), and exact veined-marble panel layout, 4-door glass porch, corner kiosk windows, and rooftop red «М» emblem on Metro Entrance #4 (`#63`). |
| Public railway & Commons photography | [Railwayz.info photo #130614 (September 2021)](https://railwayz.info/photolines/photo/130614); [Wikimedia Commons `Novosibirsk_Glavny_Station_07-2016_img1.jpg` by A.Savin](https://commons.wikimedia.org/wiki/File:Novosibirsk_Glavny_Station_07-2016_img1.jpg) | September 2021 trackside view corroborates the pre-2022 emerald roof, turquoise/white gables, clock tower LED matrix, concourse canopy, and platform stairways four months before the January 2022 target date. |
| OpenStreetMap (ODbL) & `rail-058` network | Building & part ways `52078520`, `1255699238–1255699244`, `1255699639`, `453032359`, `457377350`, `91275219`; footway/bridge ways `26744523`, `453032362`, `453032358`, `45056112`, `45056114`, `384530869`, `457377346`; road `457378033`; platforms `100948210`, `100948335`, `100948283`, `100948308`, `100948350`, `100948285`, `100948324`, `100948207` | Supplies EPSG:32644 footprints, bridge spans, service road alignment, metro entrance nodes (`570742206`, `2349395952`), and exact track/platform centerlines (`y = +0.32 m` rail head, `y = +1.12 m` platform deck, `y = +6.12 m` 3 kV contact wire). |

---

## 3. Orthogonal Station Frame & Measured Dimensions (Rule 14)

All station-area structures share the orthogonal frame `stationAxis` fitted to the square-facing facade of `way/25643412` (`packages/world/station-corridor.ts`):
- **Origin**: `x = -1518.10 m, z = -709.50 m` (EPSG:32644 local city metres)
- **`+U` axis**: `(ux = +0.4374921, uz = +0.8992223)` — runs southeast parallel to the railway tracks and station frontage
- **`+V` axis**: `(vx = +0.8992223, vz = -0.4374921)` — runs northeast out toward Garin-Mikhaylovsky Square (`-V` runs southwest across Platforms 1–7)

### 3.1 Multi-Level Vertical Datum Budget

| Level / feature | World `y` (m) | Basis & clearance contract |
| --- | --- | --- |
| Garin-Mikhaylovsky upper plaza & sidewalk | `+0.035` | `streetLevels.paving` |
| Service driveway under skybridge (`way/457378033`) | `+0.052` | `streetLevels.road`; `stationCourtHeight` stays `undefined` so vehicles & pedestrians pass freely |
| Railway track rail head (`rail-058`) | `+0.320` | Streamed city/rail datum across Tracks 1–14 |
| Commuter & mainline platform surface (`Platforms 1–7`) | `+1.120` | `rail-058` platform top (`+0.80 m` high-platform standard above rail head) |
| Skybridge structural soffit (`way/1255699240`) | `+4.200` | **`4.148 m` clear vehicle headroom** above `way/457378033` carriageway |
| Upper Entrance Pavilion & Glass Skybridge deck | `+4.650` | `28` granite approach risers (`0.1648 m` each) from `+0.035 m` plaza |
| Electric rolling-stock roof / pantograph locked height | `+4.770` | Cleared by `+1.43 m` under overpass concourse |
| 3 kV DC overhead catenary contact wire | `+6.120` | Cleared under `+6.20 m` overpass concourse structural soffit |
| Overpass Concourse soffit / walkable deck | `+6.200` / `+6.600` | Reached via indoor Main Hall concourse ramp (`v = -5.5 -> -19.5`, slope `13.9%`) |
| Skybridge & Upper Pavilion eave / gable crown | `+8.050` / `+10.650` | Matches 1-storey elevated gallery + stepped curved white parapet |
| Main Suburban Hall eave / standing-seam roof ridge | `+13.850` / `+18.200` | Plus `+0.55 m` wrought-iron decorative ridge cresting |
| Rounded north turret (`way/1255699238`) conical apex | `+16.400` | Semi-circular `R = 4.60 m` drum (`y = 0..13.20 m`) + emerald cone |
| NW corner baroque tower (`way/1255699639`) gable / spire | `+18.600` / `+21.800` | Square corner pavilion (`7.30 m × 7.40 m`) with 4 curved gables |
| Clock Tower (`way/1255699243/44`) cornice / cupola / spire | `+24.800` / `+31.450` / `+34.550` | Square shaft (`6.80 m × 6.80 m`), octagonal lantern (`25.05..28.60 m`), open blue cupola, finial spire |

### 3.2 Facade-by-Facade Bay & Opening Counts (`station-railway.ts`)

| Substructure & elevation | Station `(u, v)` bounds | Exact modeled bays, openings, and architectural elements |
| --- | --- | --- |
| **Upper Entrance Pavilion** (`way/1255699241` + `1255699242`) — Plaza NE front (`v = 39.50`) | `u = 139.30..154.95`, `v = 23.95..39.50` (`15.65 m × 15.55 m`) | `28` full-width granite treads (`u = 143.50..152.00`, `v = 48.20 -> 39.50`) with central double stainless handrail; `2` lateral wheelchair ramps (`u = 133.80..143.50` & `152.00..160.60`, `v = 37.10..39.40`) with rusticated dark-granite retaining plinths and twin-rail balustrades; `2` square white porch columns (`0.84 × 0.84 m` at `u = 142.35, 152.05`); recessed `6.70 m` entrance portal (`u = 144.40..151.10`) with `2` flanking 3-panel burgundy glazed doors + `3.50 m` clear walkable center passage + transom glazing (`y = 4.65..7.65 m`); stepped curved white gable (`12` segments, crown `y = 10.65 m`) with «ПРИГОРОДНЫЙ ВОКЗАЛ» and «РЖД» lettering; `2` freestanding plaza timetable/LED boards (`u = 138.8, 155.6, v = 43.2`). |
| **Upper Entrance Pavilion** — NW & SE side walls | `u = 139.30` & `154.95`, `v = 23.95..36.80` | `3` tall rectangular casement windows per side (`v = 26.2, 30.3, 34.4`, `1.56 m × 2.05 m`, white casings & cross-mullions) above dark rusticated ground-level plinth (`y = 0..4.55 m`). |
| **Elevated Glass Skybridge** (`way/1255699240`) | `u = 142.85..152.35`, `v = 0.50..23.95` (`9.50 m × 23.45 m`) | `8` blue reflective curtain-wall glazing bays per side (`v = 3.60..22.80`, `2.40 m` module, `y = 5.05..7.55 m`, horizontal transom at `y = 6.55 m`); `3` pairs of mint-green tubular steel diagonal V-struts per side (`v = 4.10, 12.25, 20.40`) springing from `y = 1.45 m` pier corbels to `y = 4.55 m` deck cantilevers; dark rusticated lower piers (`v = 0.50..3.80` & `23.60..23.95`) with lower-level double burgundy-framed glass entrance doors (`v = 0.75..3.55` & `24.15..26.95`, `y = 0.05..3.15 m`) on both sides of the driveway; interior walkable gallery (`8.50 m` clear width) with luminous ceiling panels. |
| **Main Suburban Hall** (`way/1255699239`) — East courtyard/driveway front (`v = +0.50`) | `u = 122.20..155.25` (`33.05 m`) | Curved white/turquoise skybridge gable (`u = 141.60..153.60`, peak `y = 14.95 m`) with central arched transom window (`2.80 m` wide); central 4-axis fenestration bay (`u = 129.8, 133.2, 136.6, 140.0`): `4` ground-floor arched windows (`y = 0.95..4.10 m`), `4` tall 2nd-floor windows (`1.85 m × 3.80 m`), and `4` square white-framed attic oculi (`1.18 × 1.18 m` at `y = 12.20..13.30 m`); NE projecting white horseshoe-arch feature (`u = 123.30..128.40`, `y = 1.10..12.60 m`) enclosing `1` tall arched window (`2.40 m` wide) + `2` narrow sidelights. |
| **Main Suburban Hall** — North plaza/Fountain-Square front (`u = 122.20`) | `v = -41.20..+0.50` (`41.70 m`) | NE corner white horseshoe arch (`v = -7.8..-1.2`); `6` tall double-height hall windows (`v = -11.2, -15.4, -19.6, -23.8, -28.0, -32.2`, `y = 4.80..10.80 m`); **Rounded North Turret** (`way/1255699238`, center `(122.20, -24.50)`, `R = 4.60 m`, `12` facets, `6` tall curved-drum windows, emerald conical roof to `y = 16.40 m` + finial); **NW Baroque Corner Tower** (`way/1255699639`, `u = 120.90..128.20, v = -41.60..-34.20`, `4` curved gables at `y = 15.80..18.60 m`, arched windows + spire to `y = 21.80 m`). |
| **Main Suburban Hall** — South facade (`u = 155.25`) | `v = -41.20..+0.50` (`41.70 m`) | `3` narrow east-end windows under clock tower (`v = -3.0, -6.5, -10.0`); `2` monumental 5-mullion double-height hall windows (`v = -22.2..-14.8` & `-32.6..-25.2`, `7.40 m × 6.35 m`, `y = 4.85..11.20 m`) separated by white pilasters; `8` square attic oculi (`v = -13.5..-38.7`, `y = 12.15..13.25 m`); `2` lower rusticated arched service portals (`v = -18.5, -28.9`, `y = 0.05..3.55 m`). |
| **Main Suburban Hall** — West trackside front (`v = -41.20`) | `u = 122.20..155.25` (`33.05 m`) | Curved concourse gable (`u = 139.20..152.00`, peak `y = 15.10 m`) with central arched window (`3.20 m` wide) + `2` flanking windows; 7-ribbed curved emerald entrance canopy (`u = 140.40..150.60`, projecting `2.85 m` over `y = 6.60 m` concourse threshold); `4` arched main-level windows + `4` attic oculi (`u = 130.0, 132.8, 135.6, 138.4`); NW white horseshoe arch (`u = 123.0..127.8`). Indoor walkable concourse (`u = 141.40..149.80`) features «ПРИГОРОДНЫЕ КАССЫ» signage, 4 ticket windows, and luminous ceiling bays. |
| **Clock Tower** (`way/1255699243` + `1255699244`) | `u = 149.00..155.80`, `v = -7.60..-0.80` (`6.80 m × 6.80 m`) | Rises from roof to `y = 24.80 m` cornice with corner white pilasters; `4` circular clock faces (`r = 1.48 m` at `y = 21.65 m`, dark chapter ring, hour ticks, hands); east-facing 4-row red LED matrix board (`3.60 m × 2.70 m` at `y = 16.55..19.25 m`); `3` vertical slit windows on each of the other 3 faces (`y = 16.40..19.60 m`); 8-sided glazed lantern (`y = 25.05..28.60 m`); open 8-rib cobalt-blue cupola (`y = 28.60..31.45 m`) + gold/steel spire (`y = 34.55 m`). |

### 3.3 Pedestrian Overpass Concourse & Platform Stairways (`station-corridor.ts`, `station-railway.ts`)

| Element | Coordinates & dimensions | Details |
| --- | --- | --- |
| East wide concourse span (`way/26744523` + `453032362`) | `u = 139.80..151.00` (`11.20 m` wide), `v = -41.20..-98.00` | `y = 6.60 m` walkable concrete deck, `y = 6.20 m` soffit, twin longitudinal steel girders, support piers placed strictly on Platforms 1 & 2 (`v = -68.75, -91.75`) clear of all tracks, red-and-galvanized guardrails (`1.08 m` high), twin-globe central lamp posts. |
| West concourse extension (`way/453032358`) | `u = 141.60..148.00` (`6.40 m` wide), `v = -98.00..-178.00` | Extends across Platforms 3–7 to the west terminal stair pavilion (`way/453032359`, `u = 140.80..148.80, v = -183.5..-176.5`). |
| 9 descending platform stairways | `16` upper treads + `1.40 m` mid-landing (`y = 3.86 m`) + `16` lower treads (`14.80 + 1.40 = 16.20 m` horizontal run, `y = 6.60 -> 1.12 m`) | **P1 NW** (`v = -68.75, w = 3.2 m`, «1 ПУТЬ»); **P2 NW & SE** (`v = -91.75, w = 3.2 m`, «2–3 ПУТИ»); **P3 NW** (`v = -114.25, w = 2.6 m`) & **P3 SE** (`v = -108.15, w = 2.1 m`, «4–5 ПУТИ»); **P4 SE** (`v = -128.00, w = 2.6 m`, «6–7 ПУТИ»); **P5 SE** (`v = -142.75, w = 2.4 m`, «8–9 ПУТИ»); **P6 SE** (`v = -159.75, w = 2.6 m`, «10–11 ПУТИ»); **P7 SE** (`v = -175.75, w = 2.6 m`, «12–13 ПУТИ»). Includes turquoise glazed platform ticket/shelter pavilions on Platforms 1 and 2 (`v = -68.75, -91.75`). |
| Main Station enclosed concourse & «Паровоз Проворный» pavilion | Enclosed concourse: `u = -16.0..-2.5, v = -50.0..-178.0` (`y = 6.40..10.65 m`); museum pavilion (`way/457377350`): `u = 114.0..121.4, v = -49.2..-31.0` | Visual trackside completion of the enclosed turquoise-and-glass Main Station concourse bridge (with platform stair houses) and the octagonal/glazed «Паровоз Проворный» display pavilion & hexagonal turret kiosk on Platform 1 (`Images #13, #15`). |

### 3.4 Main Station Arch Bridges, Terrace Balustrade & Fountain Square (`station-street.ts`)

| Feature | Station `(u, v)` coordinates | Modeled details |
| --- | --- | --- |
| Main Station pedestrian granite arch bridges (`way/45056112` & `way/45056114`, `Image #12`) | NW: `u = -0.25..4.72, v = 0.20..27.50`; SE: `u = 36.54..42.30, v = 0.20..27.50` | Granite deck paving (`y = +0.043 m`), stepped kerbs, outer ornate iron railings with turquoise piers and paired twin-globe bridge-head lanterns, and court-facing sculpted segmental grey-granite arch spandrels (`8` voussoirs, `v = 5.40..22.00`, crown `y = -0.52 m`, keystone) flanked by rusticated granite abutment piers with recessed arched portals (`Image #12`). |
| Upper terrace turquoise balustrade (`Images #5, #6, #9, #11`) | `u = 87.30..139.30, v = 24.80`; return `u = 87.30, v = 0.40..24.80`; east wing `u = 154.95..173.50, v = 24.80` | Dark granite plinth, `0.38 m` turquoise masonry parapet with white coping, iron picket panels, and square turquoise piers (`~6.4 m` spacing) crowned with carved grey stone spheres (`r = 0.155 m`). Automatically skips any asphalt road crossing. |
| Fountain Square (`way/457377346`, `Image #13`) | Center `(u = 102.0, v = -21.8)`, `y = +0.035 m` | 12-sided pink/grey radial granite apron (`R = 9.40 m`), moulded grey-granite circular pool (`R = 5.45 m`, water `y = +0.475 m`), 3-tier classical bronze/copper fountain (`height = 3.42 m`) with water-jet filaments, `4` timber benches, `4` twin-globe lanterns, `4` corner blue spruces, and ornate black wrought-iron trackside fence (`v = -38.8, u = 86.5..121.5`) with granite gateposts at `u = 99.8..104.2`. |

### 3.5 Metro Entrances #3 and #4 (`metro-entrances.ts`, `metro-dzerzhinskaya.ts`)

| Entrance | World coordinates (EPSG:32644 m) | Dimensions & modeled architecture |
| --- | --- | --- |
| **Garina-Mikhaylovskogo #3** (`garina-3`, `way/384530869` / `node/570742206`) | Stair line `[[-1427.42, -625.96], [-1421.44, -613.77]]` (`stationLocal`: `u = 114.79..128.37, v = 45.0`) | `13.58 m` run × `5.20 m` width, `drop = 3.50 m`; open-air dark-granite stepped side & end parapets, central & side stainless handrails, corner waste bin (`Images #6, #47`), and red «М» pole totem (`ПЛОЩАДЬ ГАРИНА-МИХАЙЛОВСКОГО · ВХОД № 3`). Connects monotonically to underground concourse node `[-16, 141, -3.5] -> [-16, 149, -4.0] -> [0, 149, -4.0]`. |
| **Garina-Mikhaylovskogo #4** (`garina-4`, `way/91275219` / `node/2349395952`) | Stair line `[[-1362.57, -586.87], [-1376.77, -579.49]]` inside `way/91275219` (`stationLocal`: `u = 172.45..185.18, v = 62.3..86.3`) | `12.58 m × 23.88 m` standalone rectangular pavilion (`height = 4.55 m` above plinth), pale veined-marble cladding with panel joints, overhanging `0.76 m` fascia (`13.30 m × 24.60 m`), `1.85 m` recessed NE porch landing, 4 silver-framed glass doors (`width = 5.0 m`) with yellow safety stripes, symmetrical white-framed corner kiosk bays, side metro lettering, and bold red extruded 3D «М» rooftop emblems on both ends (`Image #63`). Connects monotonically via `[24, 149, -3.5] -> [15, 149, -4.0] -> [0, 149, -4.0]`. |

---

## 4. Known Approximations & Reconciled Datums

1. **Flat P2 / `rail-058` Terrain Datum Reconciliation**: On the physical terrain of Novosibirsk, Garin-Mikhaylovsky Square sits on a natural terrace ~4–5 m higher than the lower parking loop and Track 1, allowing the glass skybridge to leave the Upper Entrance Pavilion nearly level with the upper square. Because the existing P2 street network (`streetLevels.paving = +0.035 m`, `streetLevels.road = +0.052 m`) and `rail-058` (`+0.32 m` rail head, `+1.12 m` platform) share a near-flat city datum across the square, the two-level separation is reconciled vertically above `+0.035 m`: pedestrians climb the real front granite stairs/ramps (`+0.035 -> +4.65 m`) into the Upper Entrance Pavilion, cross the Glass Skybridge at `+4.65 m` (`4.15 m` clear vehicle underpass over `way/457378033`), ascend the indoor concourse ramp (`+4.65 -> +6.60 m`) to clear the `+6.12 m` 3 kV catenary, and descend two-flight stairs (`+6.60 -> +1.12 m`) onto the mapped platforms.
2. **Collider Residency Extension (`city-physical-terrain.ts`)**: Added a second `atCourt` bounding circle (`Math.hypot(x + 1535, z + 545) < 145`) alongside the Main Station court circle (`Math.hypot(x + 1493, z + 703) < 163`) so Rapier colliders for the Suburban Overpass Concourse and Platform 2–7 stairways remain resident across the full `-178 m` western span.
3. **Subsurface Corridor Alignments**: As documented in `docs/research/metro-stations.md`, underground passage segments linking `garina-3` and `garina-4` thresholds to the northern concourse of Ploshchad Garina-Mikhaylovskogo are playable monotonic reconstructions rather than surveyed utility cadastres.

---

## 5. Integrated-GPU Budget & Verification Results

- **Zero additional draw calls or materials**: The entire Suburban Station complex, Glass Skybridge, Clock Tower, Overpass Concourse, 9 platform stairways, West Pavilion, enclosed Main Station concourse bridge, and «Паровоз Проворный» pavilion pack into the existing **5 merged LOD meshes** (`15,880` total triangles: `exterior: 490`, `windows and structure: 9,694`, `close details: 5,368` culled beyond `146 m`, `roof: 168`, `distant windows: 160`) of `Novosibirsk-Glavny suburban terminal` plus the single shared `Station corridor attached lettering` atlas mesh (`424` triangles across the whole corridor). Similarly, the Main Station granite arch bridges, upper terrace turquoise balustrade, and Fountain Square pack into the existing **8 merged `StationMesh` batches** (`74,291` triangles across the entire 1.5 km Vokzalnaya Magistral + Garin-Mikhaylovsky Square corridor) in `makeStationStreet`.
- **Automated Verification (`npx tsc --noEmit` + Node/Rapier test suites)**:
  - `npx tsc --noEmit`: **0 errors**.
  - `tests/routes/dzerzhinskaya.test.ts` (**5/5 pass**): All 6 Dzerzhinskaya street entrances (including relocated standalone `garina-3` and `garina-4` marble pavilion) pass continuous 120 Hz `CityRigidPhysics` pedestrian entry, train boarding, save/restore, and street exit.
  - `tests/routes/metro-geometry.test.ts` (**7/7 pass**): Vault/column clearances, coach doors, street stair treads, and camera collision invariants preserved.
  - `tests/routes/station-corridor.test.ts` (**9/9 pass**):
    - Confirms `metroBuildingOpenings.has('way/52078520') === false` and verifies standalone `garina-3` and `garina-4` sit outside Suburban Station (`way/52078520`).
    - Confirms `way/457378033` under the Glass Skybridge stays open for vehicles and pedestrians with **`4.20 m` Rapier soffit** and **`4.65 m` walkable deck**.
    - Walks an unassisted Rapier pedestrian continuously from the Garin-Mikhaylovsky upper plaza (`u = 147.7, v = 50.0`) up the 28 approach treads -> Upper Entrance Pavilion -> Glass Skybridge -> Main Suburban Hall indoor concourse -> open-air Overpass Concourse (`y = 6.60 m`, past `v = -91.75`) -> down the two-flight Platform 2 stairway onto mapped Railway Platform 2 (`way/100948335`), settling grounded at **`footY = 1.07 m` (`~1.12 m` platform deck)**.
    - Preserves all Main Station court raycast (`0.0000071 m` max residual), pedestrian stair/ramp loop (`71.98 s`), and 1,453.6 m Vokzalnaya Magistral sedan drive (`148.08 s`) regressions.
