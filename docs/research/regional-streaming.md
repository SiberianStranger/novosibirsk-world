# Regional surface streaming

Both the web game and the Windows WebView2 client resolve the relative `world/region/manifest.json`. November OSM geometry covers 4,542.786 km² in 1,300 tiles, each 2,048 m across. The original P2 district and the regional index load at startup. A fresh title screen at Lenin Square requests zero regional geometry or elevation patches. A regional save also requires collision data at its player and vehicle locations.

## Delivery and memory

The index is 421,421 bytes. Geometry objects total 20,577,117 bytes (largest 187,196), and the Copernicus elevation objects total 7,204,074 bytes (largest 7,714). The complete addition is 28,202,612 bytes across 2,601 files. Every object has a content-addressed filename, full SHA-256 and expected byte count. The index carries the source geometry digest, terrain build identity, legacy manifest digest and source notices. Both clients check compressed bytes before inflation. Individual OSM derivatives are downloadable through the in-game credits.

The stream selects tiles within 640 m of the player and revises the selection every 32 m of travel. Up to four tiles intersect this window. At most two tile transactions run concurrently, each requesting one geometry object and one elevation object. Obsolete requests are cancelled and departing tiles are evicted. An in-flight transaction times out after 15 seconds. A failed in-range request retries after two seconds. Collision remains closed until both objects are ready. Save restoration can temporarily pin tiles at the player and parked vehicles. The renderer disposes departing meshes, terrain textures and materials. Regional wall materials are shared. The 259 historical cells remain resident under the P2 loader.

## Ground, buildings and bridges

The game uses the original EPSG:32644 grid with X east, Z south and the origin at 622720 E / 6099712 N. GLO-30 uses EGM2008. The game subtracts 149.09 m, the interpolated DSM height at the historical spawn. A 512 m transition blends the old flat district perimeter into sampled relief. Shared 32 m grid nodes hold centimetre-encoded elevations. Collision and the terrain mesh use the same triangle diagonal. Grid encoding precision is distinct from the accuracy of the 30 m-class DSM.

The delivery process subtracts the P2 cell union from regional roads, paths, rail and surfaces, and removes duplicated historical buildings. The old custom structures, plaza, spawn and saved horizontal coordinates retain their original placement. Regional polygons carry surface cover, roads, footways and rail. Buildings use mapped heights or documented import estimates with triangulated roofs and generic facades. Architectural studies and photographic details remain concentrated in the original district.

The bridge processor rejoins clipped lines by OSM way ID, samples the ends of each connected line, interpolates a deck and adds a bounded crest. It produced profiles for 708 source ways including walking paths. The final clipped payload contains 692 raised line records. Water collision permits normal traversal on a mapped bridge. The terrain can include roofs or canopy, and the modeled decks lack independent engineering height control. At a stacked intersection, the highest applicable deck provides the collision surface. A separately navigable lower level at an underpass remains future work.

## Rebuild

First run the [regional OSM intake](region-map.md) and [Copernicus preparation](region-elevation.md). The delivery tool needs the same Shapely environment as the importer. Prepare an empty release output directory for each new edition. On the shared Windows development machine, use the project's job guard.

```powershell
python tools/geo/regional_delivery.py --geometry local/region/world --terrain local/terrain/glo30-utm32 --output apps/web/public/world/region
python tools/geo/regional_verify_delivery.py apps/web/public/world/region
python tools/geo/regional_qa_routes.py local/region/world tests/fixtures/regional-routes.json
npm test
```

The road fixtures use shortest paths along joined motorway, trunk, primary, secondary and tertiary ways and ramps, respecting mapped direction. One trace runs 22,294 m from the centre to a road node 132 m from the Tolmachevo checkpoint. The other runs 27,824 m to a node 115 m from the Akademgorodok checkpoint. Regional geometry and fixture traces derive from © OpenStreetMap contributors under ODbL 1.0. [Public sources and coverage](region-map.md) · [Packaged credits and terrain licence](../../apps/web/public/licenses/credits.html).

## Verification

An independent check validated all 2,600 SHA-256 values and compared 155,935 corresponding DEM node pairs along 2,399 neighboring tile edges. Five regional runtime tests passed:

- Across both road traces, 343 position observations crossed 26 tile seams. The runtime fetched 54 tile pairs (4,089,399 bytes), evicted 50, admitted at most two concurrent transactions, and retained up to four tiles. Peak combined uncompressed source payload was 2,301,766 bytes. Node RSS started at 78.61 MiB and reached 183.96 MiB, including V8 and the resident historical district. The guarded tests and object verification peaked at 209.6 MiB committed. Browser GPU allocations are outside these measurements.
- The fixed-step walker and sedan independently crossed the prior P2 boundary at X -1570.105, Z 768. The sedan reached 8.274 m/s after passing the boundary. The trace sweep exercises loader and ground queries over two full routes. The fixed-step test exercises normal vehicle and walking rules at one real crossing.
- One test corrupted the downloaded geometry, observed collision rejection, explicitly retried and recovered, then round-tripped an airborne regional save.
- A northern bypass measurement yielded 24.475 m modeled deck clearance above the DSM, with vehicle entry rejected in adjacent river water.

- A held HTTP request was cancelled during a long relocation. The test verified that the old tiles stayed evicted and the destination became traversable.

A local full-suite attempt encountered a Node memory failure in the existing walking suite and was stopped. The local runtime result above covers the five targeted tests. Browser rendering, a full driven journey and a Windows cold start require separate acceptance evidence.
