# Novosibirsk Oblast streaming

The province uses the same EPSG:32644 metre coordinates and the same historical vertical reference as the established agglomeration. P2 and the 1,300 agglomeration tile files keep their existing paths and hashes. The east and west sources cover disjoint portions of the map, including portions that fall in the same 2 km tile. The province has 42,509 unique extension addresses. With 366 overlapping metro addresses the combined map has 43,443. The delivered footprint measures approximately 178,361.667 km², including about 499.329 km² outside the provincial boundary. This includes the measured 01K-02 access road to Kamen. The source mask check reports zero missing square metres inside the pinned OSM provincial boundary. A shared address gets one combined extension member. At a metro fringe, the runtime adds the exterior polygons and lines to the original agglomeration tile and retains the original elevation file. Repeated whole building records are unified by ID and contour.

## Runtime and web transport

The game fetches the agglomeration manifest and an oblast catalog containing the bounds, settlement anchors and 8×8 occupancy masks. Each catalog row identifies an immutable index by SHA-256. The client looks up a tile by projected coordinate, reads its local index on demand, then requests just the compressed member by HTTP byte range. A member contains a little-endian two-byte terrain byte count, the terrain node bytes, and the UTF-8 geometry, all under one gzip wrapper. Every index, pack and member has a SHA-256. An HTTP 206 response must have the exact content range described by the index. For an HTTP 200 response, including local hosts that ignore Range, the client validates the entire spatial pack before slicing and verifying the individual member.

Eight parsed index pages and two complete fallback packs can stay cached. Normal regional movement requests up to four spatial tiles, with at most two tile transactions in flight. Imports of parked vehicles and players in different parts of the map can briefly hold additional validation tiles. Obsolete requests are cancelled. Unavailable or invalid terrain and geometry keep collision closed. The Windows client uses the same relative asset paths under its offline HTTPS virtual host. The nearby map renders resident geometry. Russian settlement labels come from the bilingual OSM source anchors.

The root catalog occupies 80,712 bytes (SHA-256 `83e9d20769f6071426dc2a44e8fb8721ef620b4a0fa4c64514fdbbb12c8ac7e1`). Its 757 indexes total 3,585,332 bytes, and the 757 compressed spatial packs total 115,866,676 bytes. The oblast addition is 119,532,720 bytes in 1,515 files. Including the original agglomeration stream gives 147,735,332 bytes before the web shell and other game assets. The guarded publisher peaked at 77.1 MiB committed.

## Terrain and structures

Dense or locally prioritized terrain uses 32 m GLO-30 sampling. Transitional areas use 64 m and sparse areas use 128 m. This gives 65×65, 33×33 and 17×17 height nodes per tile, respectively. Road and building footprints retain their mapped coordinates at every terrain spacing. World and save coordinates remain global doubles. Regional meshes store local vertex coordinates and a world translation per tile so far-west facades retain local GPU precision. Terrain and collision both interpolate the same two NE–SW triangles per quad. The source terrain study compared coarser data against a 32 m reference with a NW–SE diagonal. Its statistics describe that reference implementation.

The source elevations use centimetre-encoded EGM2008 heights. The client subtracts 149.09 m at the historical spawn. At a mixed-resolution edge, a finer tile is constrained to the coarser piecewise-linear profile. The original 32 m agglomeration has priority on its own perimeter; its immediate coarser neighbor is resampled to 32 m and given the original 32 m edge profile. The delivery pass selects the same corner values for every adjoining tile. This repairs discrepancies across the separately built source editions. It preserves the original agglomeration data. Bridges use connected mapped way pieces and interpolated deck heights based on DSM end samples. These are approximate road surfaces, and the DSM can include buildings or tree cover. See the [agglomeration implementation](regional-streaming.md) and the [terrain source study](east-sector-terrain.md).

## Reproduction and acceptance

Run the publisher against prepared east/west geometry catalogs and the corresponding verified, independently gzipped Copernicus height packs. The source geometry was prepared by the [east importer at 6bd7eae](https://github.com/SiberianStranger/novosibirsk-world/blob/6bd7eaef963116d72968b6139186535d1d26a401/tools/geo/eastern_import.py) and the [west importer at 9fd954c](https://github.com/SiberianStranger/novosibirsk-world/blob/9fd954c68a65f11bc9b1c3885a75de5f8e9a59fe/tools/geo/western_import.py). The catalog records both source catalog digests and the two terrain manifest digests. Regional geometry and verification traces derive from © OpenStreetMap contributors under ODbL 1.0. Copernicus attribution and the liability notice are included in the in-game credits. Original rasters, private building references, and the photographic archive stay outside the package.

```powershell
python tools/geo/oblast_delivery.py --geometry <east-world> <west-world> --terrain local/east-terrain/coarse-height-packs local/west-terrain/coarse-height-packs
python tools/geo/oblast_kamen_corridor.py --altai <pinned-altai-krai.osm.pbf> --terrain local/terrain/glo30-utm32
python tools/geo/oblast_verify.py
npm test
```

The publisher checkpoints bridge extraction and completed immutable page files under `local/qa/oblast-package-checkpoint`. It writes the root catalog only after all pages are ready. The verifier checks every SHA-256, byte range, unique height address, exact common sample, and interpolated mixed-resolution edge. It builds a directed graph from mapped primary, secondary, tertiary, trunk, motorway, residential and unclassified streets and their connections. It selects a nearby major-road point for Kargat, Chulym, Toguchin, Bolotnoye, Kamen-na-Obi, Barabinsk and Tatarsk. The graph is a geometric connectivity check, with a 0.1 m join tolerance and mapped one-way directions; traffic restrictions, road works, turn prohibitions and travel schedules are separate evidence.

A browser scenario imports portable saves at the seven checkpoints, verifies that WebGL actually drew the expected tile, checks walking through normal controls, and saves one frame per location. On the Linux runner it samples the sum of proportional resident memory (PSS) of Chromium's browser, renderer, GPU and child processes, testing a 2 GiB upper target. This includes shared pages proportionally. Physical integrated GPU allocation and Windows WebView2 measurements require platform-specific evidence.

## Measured integration

The full package passed the independent reader across 43,443 unique grids and 86,036 adjacent edges. Of these, 14,388 join different mesh resolutions. Every common elevation node matched. The maximum difference at a finer intermediate point was 0.005 m. There are 2,472 delivered 32 m grids, 7,512 grids at 64 m, and 33,459 at 128 m. The largest compressed member is 157,358 bytes. A separate check of the final binary ranges examined all 133 east/west and 336 inherited-metro critical boundaries and reproduced the 0.005 m upper result.

Seven targeted simulation and transport tests passed. The whole-oblast route check used at most four resident tiles and two in-flight transactions, observed 2,227 positions, fetched 1,198 tile members, and evicted 1,195. All seven settlement checkpoints admitted walking and sedan movement using the ordinary game rules. The range test used 106 index requests (545,481 bytes) and 1,046 compressed part requests (8,429,651 bytes), with up to eight resident index pages and zero failures. Including old agglomeration assets, tile data requested totalled 14,595,096 bytes. The HTTP 200 fallback test requested adjacent pieces from one validated cached pack. The test process tree and accompanying data checks peaked at 235.6 MiB committed under the local guard. Before adding the Kamen access road, a production-shaped staging build passed TypeScript, Vite, and two inventory checks across **4,224 files / 164,393,815 bytes**. That measured web payload occupies 16.44% of the 1,000,000,000-byte project delivery budget. These figures describe the working-tree build. The final Linux Chromium process tree on the hosted runner peaked at 1,333.86 MiB proportional resident memory over 52 samples including startup and all seven checkpoints. There were no failed tile transactions. This measures the SwiftShader browser run, independently of Windows working-set and physical GPU behavior. [Hosted integration run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46387795554).

### Road connectivity

The delivered motor street graph, including mapped tracks and service connections, has 948,909 vertices and 1,980,102 directed edges. The following routes connect Kargat to the named checkpoints using ordinary mapped streets, without needing a track or service shortcut. Each endpoint is a traversable major-road position verified with the walking and driving controllers.

| Checkpoint | Directed mapped distance from Kargat |
| --- | ---: |
| Chulym | 51.217 km |
| Barabinsk | 143.639 km |
| Kamen-na-Obi | 240.506 km |
| Toguchin | 297.743 km |
| Tatarsk | 301.807 km |
| Bolotnoye | 306.774 km |

### Kamen access road

The first combined province/coastline publication had a break in the Altai approach. Its two ordinary-road ends corresponded to OSM ways 25799673 and 370298880 on regional road 01К-02. A directed source traversal of the pinned Altai Krai PBF found 113 centreline points on eleven OSM ways between the existing road ends. The alignment measures 20,503.606 m, of which 8,562.719 m fell outside the earlier polygon.

The accepted 300 m-wide corridor adds 2.554627 km² after subtracting all existing playable polygons over the **buffered** extent. The preliminary 3.302 km² estimate used the centreline bounding rectangle and omitted some neighboring inherited coverage. The final import adds seven partial metro addresses and two new addresses at `r-54_64` and `r-54_65`. It contains 51 road references, 43 surface references and 57 building references. Both new addresses use the original 32 m Copernicus grids. The regional catalog records the source SHA-256, affected addresses, OSM way IDs, measured lengths, and previous catalog digest. The exact extent adds the real approach and its immediate surroundings.

The complete directed Kargat–Kamen trace now contains 1,428 connected mapped vertices. The hosted fixed-step sedan drove 20,500.51 m along the 20.504 km 01К-02 segment in 1,395.53 simulated seconds. It reached 54.81 km/h with a maximum 1.14 m deviation from the source centreline. The controller streamed 17 tiles with zero failures. [Driving scenario](../../tools/lab/kamen-driving.ts) · [Reproducible approach importer](../../tools/geo/oblast_kamen_corridor.py).

## Released web artifact

The final 0.5.0 web build contains 4,228 files totaling 164,422,674 bytes (16.44% of the project’s 1 GB page budget). Each shipped file matches the successful Actions artifact. The Windows package verified the same inventory after extraction and started the game with network access blocked. [Source checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46387795554) · [Windows package](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46389479917).
