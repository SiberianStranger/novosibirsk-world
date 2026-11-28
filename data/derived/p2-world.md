# P2 central blocks

The OpenStreetMap source describes central Novosibirsk. The projected area is a 1,024 × 1,024 m square tiled into sixteen 256 m cells. It contains the whole 250 m radius around the memorial and the P1 spawn and destination anchors. P2 and P1 share the same coordinate origin, with local X east, Y up and Z south. The terrain plane is a prototype at Y=0.

## Reproduce

Use Python 3.11 or newer. The pinned input is the uncompressed response from the [OpenStreetMap map request](https://api.openstreetmap.org/api/0.6/map?bbox=82.910,55.023,82.932,55.036), stored locally as `local/research/p2/center-2026-11-28.osm`. Its SHA-256 is `0c4354b293fc23e4affee609f58998f4310d03d5d1e09ea66357ef42510a5509`. A later response may differ. The maintained importer intentionally rejects a different hash. Use one process under the workstation supervisor.

```powershell
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/p2_import.py
```

The importer requires the existing open P1 JSON to copy its spawn and destinations. It reads XML incrementally, projects the map to EPSG:32644, reconstructs supported multipolygon rings and records omitted incomplete ways and relations. The output is under `apps/web/public/world/p2/`. The raw XML remains local.

The manifest SHA-256 is `54b97015bd8ab96a708c1307c871c1b23a1beac6f30b81fc86e85795ea33149d`. The set contains 350 building records, 134 surfaces, 361 roads, 407 paths, 16 tree points and 193 portal pairs. One incomplete multipolygon from the input was omitted. The JSON files total 913,544 bytes. The import used 26.4 MiB of peak job commit on the workstation.

## Runtime contract

- Load `manifest.json` for the world bounds, origin, cell size, source, spawn, stable P1 landmarks, traffic file path and cell index. Compute a cell ID with `floor(x / 256)` and `floor(z / 256)`, including negative values. The upper outer edge is the exclusive limit for indexing.
- Fetch each entry in `manifest.cells` relative to the manifest. A cell has the P1-compatible arrays `buildings`, `surfaces`, `roads`, `paths` and `points`. Coordinates are local to the common world origin. Full polygons and world-clipped polylines can appear in multiple cells with the same stable feature ID. A renderer and collision index should keep one instance per layer and feature ID while any active cell references it.
- A portal occurs twice, once in each neighbor, with the same ID and position. Its `peer` names the other cell. For a road, `allowsExit` follows the way's mapped direction. Link references use `wayId`. Boundary portals are geometric seam crossings and are separate from junction and right-of-way rules.
- `landmarkTree.core` contains the three P1 anchors. `landmarkTree.surroundings` lists named mapped buildings and surfaces. Its `partial` flag indicates that any shell vertex lies outside the P2 envelope, so the complete place extends beyond the playable bounds.
- `driving.json` contains directed public road edges with stable IDs, node adjacency, mapped signal points and access and turn information used in the route test. A directed edge has its centerline in `points` and its approximate right lane in `rightLanePoints`. Lane widths and center offsets are estimates. The lane segments are guides for turn geometry, not surveyed markings. Check traffic and collision before using them in a moving vehicle.
- `driving.routes` gives replayable centerline and ordered edges for both loops. Test from the named anchors and verify the stated cell sequence. The parked car is on a mapped parking polygon. Its stall pose is estimated and the driveway attachment requires street-level verification.

## Driving checks

Sovetskaya and Ordzhonikidze mark the start and finish of both loops. The other waypoints are Sovetskaya and Maksima Gorkogo, Serebrennikovskaya and Maksima Gorkogo, and Michurina and Ordzhonikidze. The loops visit these corners in opposite orders. One-way streets and mapped turn restrictions send the routes through different adjacent streets.

| Route | Length | Distinct cells | Consecutive cells including revisits |
| --- | ---: | ---: | --- |
| `around` | 3,629.75 m | 11 | `c-2_-2 c-2_-1 c-1_-1 c-1_0 c0_0 c1_0 c1_-1 c0_-1 c0_-2 c1_-2 c1_-1 c0_-1 c-1_-1 c-1_-2 c-2_-2` |
| `return` | 2,505.11 m | 13 | `c-2_-2 c-1_-2 c-1_-1 c0_-1 c0_-2 c1_-2 c1_-1 c1_0 c0_0 c0_1 c-1_1 c-1_0 c-1_-1 c-2_-1 c-2_-2` |

The starter car is at `[12,-233]`, heading 168.7°, on public paid street parking `way/25657567`. The position lies 2.50 m inside the site boundary and 4.52 m from the nearest estimated carriageway edge. The 95.29 m from the player spawn is straight-line distance. Opening the street parking and merging from this position need a manual driving check. The alternate site `way/1568918132` was excluded after finding a private gate at the nearby entrance.

Run `python -B -X utf8 tools/geo/p2_verify.py` to check origin and destination compatibility, duplicate records, portal symmetry, road directions, turn closure and parking containment. The test passes for 16 cells, 193 portal pairs and 1,354 directed edges. Rendering, physical driving and site access remain unverified.

Eight named surroundings intersect the world edge. These include the Globus theatre, Russo-Asiatic Bank, Oktyabrsky business center and the Thirteenth Tram square. The manifest supplies their full open bounds and `partial:true`, so the map can mark them without claiming full playable access.

© OpenStreetMap contributors. The derived packages are available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Display the [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) in the game. Geometry and source metadata in the shipped world are OpenStreetMap-derived.
