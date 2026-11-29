# P2 central blocks

The central Novosibirsk surface covers about 16.97 km² in 259 cells of 256 × 256 m. The connected mask has an envelope of X −1,792 to 1,792 m and Z −4,096 to 3,072 m. It reaches the main railway station, State Circus, Central Market, Aura, Rechnoy Vokzal and Mikhailovskaya Embankment, Gagarinskaya and Kalinina Square. Krasny Prospekt connects the centre and waterfront approach past Alexander Nevsky Cathedral. Fabrichnaya Street provides a parallel route on the right bank past the river port to Gorodskoye Nachalo Park. The P1 spawn and destination anchors share the same coordinate origin, with local X east, Y up and Z south. The terrain plane is a prototype at Y=0.

## Reproduce

Use Python 3.11 or newer. Store these uncompressed OpenStreetMap API responses together in `local/research/p2/`. The importer validates their hashes and requires matching records across all overlaps. A fresh response may contain subsequent edits. The manifest has individual input URLs, SHA-256 and row counts.

| File | SHA-256 | Source |
| --- | --- | --- |
| `expanded-center-2026-11-29.osm` | `5286014c0b713525efc22f6fc2e6f429ca4dfa2b1642bc19487f228ad6b91f4c` | [Central area](https://api.openstreetmap.org/api/0.6/map?bbox=82.9065,55.0214,82.9330,55.0438) |
| `extension-west.osm` | `9308ca498a1cb446d4ea5695a56f299c2312e09d8238a8f995cc03a8a4ec83fa` | [Western area](https://api.openstreetmap.org/api/0.6/map?bbox=82.8890,55.0208,82.9110,55.0468) |
| `extension-north.osm` | `74e56512454078a5cf30247eaabc02575e710a97ddc187a6bc33c8d21eebff03` | [Northern margin](https://api.openstreetmap.org/api/0.6/map?bbox=82.9055,55.0417,82.9345,55.0473) |
| `extension-east.osm` | `e8167d1739bc1a5e5812f91c9cb3e2bdf70be9099efd03d063b67d46c154a88c` | [Eastern area](https://api.openstreetmap.org/api/0.6/map?bbox=82.9308,55.0208,82.9440,55.0473) |
| `extension-river-approach.osm` | `dceb390ab2fdee04fcbd06f4a147d46dbadb94b6d4e79c1e0501195e4e2b15a5` | [River approach](https://api.openstreetmap.org/api/0.6/map?bbox=82.9140,55.0106,82.9490,55.0270) |
| `extension-river-bank.osm` | `a66c462eb988f87640aaa436ae44b2fa9b52f0f4bbe37106de0f3fd226cee6dd` | [River bank](https://api.openstreetmap.org/api/0.6/map?bbox=82.8970,54.9990,82.9520,55.0175) |
| `extension-north-gagarin.osm` | `95e114909f9b28fa2d462a3d3a941ea377f8b9882e288f151c046f500072941d` | [Gagarinskaya](https://api.openstreetmap.org/api/0.6/map?bbox=82.8970,55.0430,82.9365,55.0574) |
| `extension-north-kalinina.osm` | `1896f2429d723610f701d50e3d881f1ca9e1993b0addfb9fb54ed9fedb52d068` | [Kalinina Square](https://api.openstreetmap.org/api/0.6/map?bbox=82.8940,55.0548,82.9350,55.0683) |
| `extension-ob-right-bank.osm` | `7652078836837b8ded2841dd71014dd30198df83a8e403d9eac68ab790c1c060` | [Fabrichnaya Street and the Ob right bank](https://api.openstreetmap.org/api/0.6/map?bbox=82.8970,55.0093,82.9248,55.0236) |
| `extension-ob-water.osm` | `a811d97f9190e27f9bbf197a717b3d0d97f737b1ebc55734446a1379c26392f7` | [Ob water relation and members](https://api.openstreetmap.org/api/0.6/relation/7660/full) |

```powershell
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/p2_import.py
```

The importer requires the existing open P1 JSON to copy its spawn and destinations. It reads XML incrementally, projects the map to EPSG:32644, reconstructs supported multipolygon rings and records omitted incomplete ways and relations. The output is under `apps/web/public/world/p2/`. The raw XML remains local.

The manifest SHA-256 is `9bdc46755d9ceb6a65eb830ea75e20ea6f8a24fea0c1e1e10aba2230db3bb0b1`. There are 4,600 building records, 1,282 surfaces, 3,706 roads, 3,557 paths, 108 tree points and 3,011 portal pairs. JSON files total 11,694,189 bytes, and the runtime startup files account for 5,636,274 bytes. The right-bank import peaked at 116.9 MiB of commit. [Right-bank checks](../../docs/research/right-bank-corridor.md)

## Runtime contract

- Load `manifest.json` for the world bounds, origin, cell size, source, spawn, stable P1 landmarks, traffic file path and cell index. Compute a cell ID with `floor(x / 256)` and `floor(z / 256)`, including negative values. The upper outer edge is the exclusive limit for indexing.
- Fetch the distinct URLs in `manifest.cells` relative to the manifest. The original 54 cells have their own files. The 205 added cells use eight shared packages with schema version 2. Each package contains per-layer feature arrays, and its `cells` object lists their indices for each cell. Coordinates are local to the common world origin. Full polygons and world-clipped polylines can appear in multiple cells with the same stable feature ID. A renderer and collision index should keep one instance per layer and feature ID while any active cell references it.
- A building with a mapped `building:part` tag retains `part: true`. Building heights remain based on explicit OSM heights, estimates from levels or category defaults. The local 2GIS checks measure agreement with that published layout.
- Fetch `manifest.runtimeRoads` during startup for the five-value pavement segments `[ax,az,bx,bz,width]`. The diagnostic graph in `manifest.driving` remains available for route and direction checks.
- `cellCoverage: "connected-mask"` declares a playable shape described by the cell index. The manifest bounds are the envelope, and movement also checks presence of the cells within that envelope. The Ob river surface is impassable outside mapped bridge lanes and paths.
- A portal occurs twice, once in each neighbor, with the same ID and position. Its `peer` names the other cell. For a road, `allowsExit` follows the way's mapped direction. Link references use `wayId`. Boundary portals are geometric seam crossings and are separate from junction and right-of-way rules.
- `landmarkTree.core` contains the three P1 anchors. `landmarkTree.surroundings` lists named mapped buildings and surfaces. Its `partial` flag indicates that any shell vertex lies outside the P2 envelope, so the complete place extends beyond the playable bounds.
- `driving.json` contains directed public road edges with stable IDs, node adjacency, mapped signal points and access and turn information used in the route test. A directed edge has its centerline in `points` and its approximate right lane in `rightLanePoints`. Lane widths and center offsets are estimates. The lane segments are guides for turn geometry, not surveyed markings. Check traffic and collision before using them in a moving vehicle.
- `driving.routes` gives replayable centerline and ordered edges for both loops. Test from the named anchors and verify the stated cell sequence. The parked car is on a mapped parking polygon. Its stall pose is estimated and the driveway attachment requires street-level verification.
- The world retains the original 54 cell IDs and URLs, all 715 of their portal IDs, the origin, spawn, landmark IDs, starter pose, all 4,649 previous directed road edges and both original road circuits. Sections of 91 road and 69 path records extend beyond the former limits. Split ways retain their published IDs and now meet on mapped vertices. Transit route state and the exit 6 landing keep their previous coordinates and identifiers.

## Driving checks

Sovetskaya and Ordzhonikidze mark the start and finish of both loops. The other waypoints are Sovetskaya and Maksima Gorkogo, Serebrennikovskaya and Maksima Gorkogo, and Michurina and Ordzhonikidze. The loops visit these corners in opposite orders. One-way streets and mapped turn restrictions send the routes through different adjacent streets.

| Route | Length | Distinct cells | Consecutive cells including revisits |
| --- | ---: | ---: | --- |
| `around` | 3,629.75 m | 11 | `c-2_-2 c-2_-1 c-1_-1 c-1_0 c0_0 c1_0 c1_-1 c0_-1 c0_-2 c1_-2 c1_-1 c0_-1 c-1_-1 c-1_-2 c-2_-2` |
| `return` | 2,505.11 m | 13 | `c-2_-2 c-1_-2 c-1_-1 c0_-1 c0_-2 c1_-2 c1_-1 c1_0 c0_0 c0_1 c-1_1 c-1_0 c-1_-1 c-2_-1 c-2_-2` |

The starter car is at `[12,-233]`, heading 168.7°, on public paid street parking `way/25657567`. The position lies 2.50 m inside the site boundary and 4.52 m from the nearest estimated carriageway edge. The 95.29 m from the player spawn is straight-line distance. Opening the street parking and merging from this position need a manual driving check. The alternate site `way/1568918132` was excluded after finding a private gate at the nearby entrance.

Run `python -B -X utf8 tools/geo/p2_verify.py` to check origin and destination compatibility, duplicate records, portal symmetry, road directions, turn closure, parking containment, the exit 6 sidewalk and ten destination approaches. The route through the central destinations and on to Rechnoy Vokzal uses 297 directed edges and crosses 43 distinct cells. The independent north route through Gagarinskaya to Kalinina Square uses 81 directed edges and crosses 16 distinct cells. See the [central route](../../docs/research/destination-corridors.md), [river source checks](../../docs/research/river-station-corridor.md) and [north corridor](../../docs/research/kalinina-corridor.md).

The manifest flags named surroundings with `partial:true` if their mapped polygon extends beyond the playable edge. Globus Theatre and the Thirteenth Tram Square lie inside the playable bounds.

## Independent source comparison

The June 2026 Novosibirsk city GeoPackage from the local 2GIS research contains one `building_parts` layer in EPSG:32644. For each area, the audit clipped building footprints to the same boundary and compared the unions. The final column is the shared footprint area divided by the area covered by either source. Parts and OSM building records use different subdivisions. The differences include coverage and geometry, and the comparison cannot establish which source is more accurate at a given building. [2GIS building data documentation](https://docs.2gis.com/pro/data/built-in/buildings) · [Earlier Lenin Square audit](../../docs/research/2gis-square.md)

| Area | OSM records with positive area | 2GIS parts with positive area | Footprint overlap |
| --- | ---: | ---: | ---: |
| Full expanded district | 1,221 | 3,676 | 63.84% |
| Former square | 349 | 1,147 | 67.35% |
| North extension | 562 | 1,457 | 62.73% |
| South extension | 165 | 518 | 65.60% |
| West extension | 93 | 309 | 55.81% |
| East extension | 112 | 352 | 62.85% |

For four named buildings, 2GIS parts were selected when at least half their area fell inside the corresponding OSM footprint. The resulting footprint overlap is 69.61% for Puppet Theatre, 82.25% for Red Torch Theatre, 80.95% for Globus Theatre and 70.56% for Spartak Stadium. Among the 3,670 local parts with a height, 3,669 use multiples of 3.3 m. The city GeoPackage lacks road, transit and surface layers. The game packages use OpenStreetMap data and retain their own height source for each building. [2GIS licensing terms](https://law.2gis.ru/licensing-agreement/)

The Lenin Square survey covers eight more landmarks and the separate transport layer catalogue in the original June map installation. Its exterior profiles use public OpenStreetMap frontages and independent architectural evidence. [Lenin Square perimeter survey](../../docs/research/center-frontages.md)

The owner's overhead imagery supports the central paving and path alignment checks. The local Yandex archive supplies ground-level views at the original plaza, with missing camera height and field of view for the card previews. The official metro map corroborates the station sequence. The OSM exterior footway supplies the exit 6 placement. The 10 m imagery available from Copernicus Sentinel-2 is suitable for neighborhood-scale land cover, with inadequate resolution for sidewalks and facade details. Outer-sector ground imagery and measured elevations remain unverified. [Overhead alignment](../../docs/research/center-topdown.md) · [Street panorama checks](../../docs/research/panorama-check.md) · [Metro operator map](https://nsk-metro.ru/map) · [Copernicus Sentinel-2](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2)

© OpenStreetMap contributors. The derived packages are available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Display the [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) in the game. Geometry and source metadata in the shipped world are OpenStreetMap-derived.
