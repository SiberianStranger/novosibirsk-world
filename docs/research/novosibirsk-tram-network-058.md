# Novosibirsk tram services on 31 January 2022

The game runs ten services. Routes 2, 3, 8, 10, 15, 16 and 18 operate on the left bank. Routes 11, 13 and 14 operate on the right bank. The service patterns use separate terminal loops and there is no running connection over the Ob. The municipality withdrew route 9 on 1 July 2021 and directed route 8 to Titova via the Vatutina, Kotovskogo and Blyukhera corridor. [2021 route plan](https://nskpravo.info/upload/iblock/c21/2020%202240.pdf#page=15) · [July 2021 notice](https://novo-sibirsk.ru/dep/info/news/283742/) · [Route 3 operator plan](https://www.nskgortrans.ru/post/90) · [Route 16 operator plan](https://nskgortrans.ru/post/151) · [Routes 11 and 14 operator plan](https://nskgortrans.ru/post/356).

The [dated network catalog](../../data/catalogs/tram-network-2022-01-31.json) contains 260 mapped railway ways, including 27 yard ways, and stores source way IDs, versions, layer and bridge tags. The [compiler](../../tools/geo/compile-tram-network.py) projects the geometry into EPSG:32644 with the existing in-game offset and stores a separate ordered circuit for each new service. Route 13 retains its [published 0.5.7 circuit](../../data/catalogs/tram13-2022-01-31.json) and car IDs. This preserves the meaning of the route distances and stop indices in previous saves.

## Evidence and reconstruction

Fetch the source using the [VK Maps Overpass endpoint](https://maps.vk.com/osm/tools/overpass/api/interpreter). The uncompressed response used here is 775402 bytes and has SHA-256 `7f33ddc252fdf9c24e46e08db26524f9779dda67568a57c152d7e9dd612be266`. Use an identifying HTTP User-Agent and save the response as the compiler's first argument.

```overpass
[out:json][timeout:65][date:"2022-01-31T16:59:59Z"];
(
  way["railway"="tram"](54.90,82.73,55.13,83.11);
  node["railway"="tram_stop"](54.90,82.73,55.13,83.11);
  rel["route"="tram"](54.90,82.73,55.13,83.11);
);
(._;>;);
out meta;
```

The snapshot contains 2732 nodes, 263 ways and 17 relations. All dated tram ways have their full node lists. Track geometry remains ODbL 1.0. The planning sources establish the active route set and resolve stale OSM service relations. The January route 8 relation still names TETs-2. The January versions of the relations subsequently reused for route 3 describe the withdrawn route 9. Route 16's current relations were first created on 20 April 2022. Route 10 uses the continuous order in relation 9082027, with the two patterns meeting at Khlebozavod. For route 14, the January OSM way 406372487 is both a road link and a tram way. The compiler uses the documented two-way tram movement on that link.

Routes 11 and 14 include sections where the same mapped centerline stands in for both tracks. The runtime derives two running lines 3.44 m apart there and converges to the dated nodes at switches and at the junctions with individually mapped tracks. Their lateral separation is a reconstruction. It is derived from opposing route traversal of the same edges and does not claim survey precision. The test rejects a route that jumps by more than 0.9 m on a 0.43 m advance.

Most left-bank stops use dated OSM rail nodes. On routes 11 and 14, the dated relations have no stop members. Their stop lists and later openly mapped tram platforms supply the candidates, which the compiler matches to the dated tracks. The resulting catalog distinguishes direct rail nodes, projected platform positions, terminal loop reference points and the 31.92 m discrepancy on the return route 14 at Gusinobrodskoye Shosse. More precise historical curb positions would require a dated street survey. [Municipal register](https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf#page=5) · [Open platform catalog](../../apps/web/public/world/transit/network.json) · [OpenStreetMap rights](https://www.openstreetmap.org/copyright).

## In-game service and verification

The fleet starts with two cars on each added route and the three existing route 13 cars. Added KTM-5 service assignments are reconstructed fleet slots. Fleet IDs control the saved route identity, stop schedule and destination plate. Close rail chunks are batched by material, and two services sharing the same directed edge share the visible track. The distant terrain LOD paints this same dated edge network into the tile texture. Rail crown, cab grade and contact wire sample the higher of the local terrain or modeled deck beneath the centerline and across both steel crowns. The running surface is 52 mm above that maximum. Intermediate render spans are subdivided when their midpoint differs from the sampled profile by more than 9 mm. Regional road surfaces render up to 19 mm above terrain and regional bridge decks use a 35 mm render offset. The rail model assumes the region already contains any necessary independent bridge profile. Dated bridge tags in the inventory do not create missing civil structures.

The [exact KTM-5 source model](https://sketchfab.com/3d-models/ussr-tram-71-605-hollow-d35bc393ef41411184f5a4e50d1efd6b) by Darkkostas25 uses CC BY 4.0. It is obtained from Allen Institute Objaverse 1.0 and loaded during startup. The game calibrates its axes, shell dimensions, paint and glazing and sections door leaves out of the source geometry. The two original bogie meshes follow the simulated wheelbase and suspension. The original diamond pantograph extends up to the modeled contact wire. The scene exposes the active headlight and tail-light materials for the environment lighting controller. See the [asset hash and credited adaptation](../../apps/web/public/scenery/trams/NOTICE.txt).

The fixed-step tests cover continuity, both terminal joins, track height on a crossfall, ordinary passenger boarding and save restore, and a full stop cycle for every added line. The original route 13 test additionally traverses the district and regional data, tests seating and crouch and checks all 48 original stop visits. The per-route isolated tests are separate from whole-fleet operational observation and browser render inspection. [Tests](../../tests/routes/tram.test.ts).

The rendered-crown test checks the vertices emitted by the Three.js rail mesh at five resident street and regional locations. It measured 52.0 mm minimum above the legacy surface and 32.98–32.99 mm above the regional pavement, in 39,558 crown-vertex probes. The Opera House and the district edge, two western route settings and the northeastern shared alignment are represented in this test.

A concurrent-fleet run on level support advanced all 21 cars for 900 simulated seconds. Individual cars traveled 5.092–6.842 km and visited 9–14 stops. The latest recorded forward motion for every car was within the final 15 seconds. This check exercises shared route traffic with no external road vehicles.

The guarded SwiftShader run on source revision b50914a captured the imported KTM-5 on a regular right-bank street checkpoint. Its PNG SHA-256 is `8c7c918eabca39617185d14f3ab378982e913a2e267bd9c52284e94c1685bc87`. The left-bank browser independently captured route 2 at Permskaya Street and inside the saloon after boarding with the normal walk control. The workstation reserve ended that run before departure and a moving-file restore. The travel and save round trips completed in the fixed-step tests. The captured left-bank doorway view exposed an inner lining surface that the subsequent mesh cut now moves with the leaves. Eighteen Three.js entry rays verify the revised clear openings.
