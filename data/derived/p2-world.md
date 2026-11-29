# P2 central blocks

The central Novosibirsk surface covers 1,536 × 2,304 m in 54 cells of 256 × 256 m, about 3.54 km². X ranges from −768 to 768 m and Z from −1,536 to 768 m. The playable area reaches from the central blocks past Central Park and Spartak Stadium to Krasny Prospekt metro exit 6. The P1 spawn and destination anchors share the same coordinate origin, with local X east, Y up and Z south. The terrain plane is a prototype at Y=0.

## Reproduce

Use Python 3.11 or newer. The pinned input is the uncompressed response from the 29 November 2026 [OpenStreetMap map request](https://api.openstreetmap.org/api/0.6/map?bbox=82.9065,55.0214,82.9330,55.0438), stored locally as `local/research/p2/expanded-center-2026-11-29.osm`. Its SHA-256 is `5286014c0b713525efc22f6fc2e6f429ca4dfa2b1642bc19487f228ad6b91f4c`. A later response may differ. The importer validates the pinned hash. Use one process under the workstation supervisor.

```powershell
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/p2_import.py
```

The importer requires the existing open P1 JSON to copy its spawn and destinations. It reads XML incrementally, projects the map to EPSG:32644, reconstructs supported multipolygon rings and records omitted incomplete ways and relations. The output is under `apps/web/public/world/p2/`. The raw XML remains local.

The manifest SHA-256 is `731df3bbca4cc9992dd31235102cab121966e1041acb139a2f8f5256991d64ac`. The set contains 1,221 building records, 355 surfaces, 1,074 roads, 995 paths, 34 tree points and 715 portal pairs. All 54 cells contain buildings, roads and paths. The importer skipped two incomplete multipolygons. The JSON files total 3,061,583 bytes. The import used 47.8 MiB of peak job commit on the workstation.

## Runtime contract

- Load `manifest.json` for the world bounds, origin, cell size, source, spawn, stable P1 landmarks, traffic file path and cell index. Compute a cell ID with `floor(x / 256)` and `floor(z / 256)`, including negative values. The upper outer edge is the exclusive limit for indexing.
- Fetch each entry in `manifest.cells` relative to the manifest. A cell has the P1-compatible arrays `buildings`, `surfaces`, `roads`, `paths` and `points`. Coordinates are local to the common world origin. Full polygons and world-clipped polylines can appear in multiple cells with the same stable feature ID. A renderer and collision index should keep one instance per layer and feature ID while any active cell references it.
- A portal occurs twice, once in each neighbor, with the same ID and position. Its `peer` names the other cell. For a road, `allowsExit` follows the way's mapped direction. Link references use `wayId`. Boundary portals are geometric seam crossings and are separate from junction and right-of-way rules.
- `landmarkTree.core` contains the three P1 anchors. `landmarkTree.surroundings` lists named mapped buildings and surfaces. Its `partial` flag indicates that any shell vertex lies outside the P2 envelope, so the complete place extends beyond the playable bounds.
- `driving.json` contains directed public road edges with stable IDs, node adjacency, mapped signal points and access and turn information used in the route test. A directed edge has its centerline in `points` and its approximate right lane in `rightLanePoints`. Lane widths and center offsets are estimates. The lane segments are guides for turn geometry, not surveyed markings. Check traffic and collision before using them in a moving vehicle.
- `driving.routes` gives replayable centerline and ordered edges for both loops. Test from the named anchors and verify the stated cell sequence. The parked car is on a mapped parking polygon. Its stall pose is estimated and the driveway attachment requires street-level verification.
- The world retains the earlier P1/P2 origin, spawn, landmark IDs, starter pose, 1,354 historical driving edges and both original road circuits. Clipped roads and paths extend to the new outer edges. Four ways had two published pieces each because they left the old area and then returned. Those pieces keep their IDs and now meet on mapped vertices. Transit route state and the exit 6 landing keep their previous coordinates and identifiers.

## Driving checks

Sovetskaya and Ordzhonikidze mark the start and finish of both loops. The other waypoints are Sovetskaya and Maksima Gorkogo, Serebrennikovskaya and Maksima Gorkogo, and Michurina and Ordzhonikidze. The loops visit these corners in opposite orders. One-way streets and mapped turn restrictions send the routes through different adjacent streets.

| Route | Length | Distinct cells | Consecutive cells including revisits |
| --- | ---: | ---: | --- |
| `around` | 3,629.75 m | 11 | `c-2_-2 c-2_-1 c-1_-1 c-1_0 c0_0 c1_0 c1_-1 c0_-1 c0_-2 c1_-2 c1_-1 c0_-1 c-1_-1 c-1_-2 c-2_-2` |
| `return` | 2,505.11 m | 13 | `c-2_-2 c-1_-2 c-1_-1 c0_-1 c0_-2 c1_-2 c1_-1 c1_0 c0_0 c0_1 c-1_1 c-1_0 c-1_-1 c-2_-1 c-2_-2` |

The starter car is at `[12,-233]`, heading 168.7°, on public paid street parking `way/25657567`. The position lies 2.50 m inside the site boundary and 4.52 m from the nearest estimated carriageway edge. The 95.29 m from the player spawn is straight-line distance. Opening the street parking and merging from this position need a manual driving check. The alternate site `way/1568918132` was excluded after finding a private gate at the nearby entrance.

Run `python -B -X utf8 tools/geo/p2_verify.py` to check origin and destination compatibility, duplicate records, portal symmetry, road directions, turn closure, parking containment and the exit 6 sidewalk. The test passes for 54 populated cells, 715 portal pairs and 4,649 directed edges. The runner also has a driving scenario for crossing the former north edge of P2. Street access and terrain grade remain estimates.

Eighteen named surroundings intersect the new world edge. The manifest supplies their full open bounds and `partial:true`. Globus Theatre and the Thirteenth Tram Square now lie inside the playable bounds.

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
