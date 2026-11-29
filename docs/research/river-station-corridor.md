# Rechnoy Vokzal and the right-bank promenade

Fifty-eight cells extend the central surface through Oktyabrskaya Magistral and the southeast streets to the Rechnoy Vokzal metro exterior and Mikhailovskaya Embankment. The 178 cells cover 11.67 km². The boundary follows the connected cell mask shown in the atlas. The 120 original cells and all 1,479 prior portal IDs and 9,508 prior directed edges are preserved.

The station approach lies on the mapped asphalt sidewalk at `node/903993588`. The promenade marker lies on `node/9774762261`, near the path and visitor-centre area. The added vehicle leg from Aura is 3,991.08 m, reaching a named road anchor on Voskhod Street. This extends the full destination route to 9,497.47 m in 297 directed edges. The embankment marker is a pedestrian destination. The covered bridge approaches end at the playable boundary, and the opposite bank remains outside the map. [City visitor-centre and station reference](https://novo-sibirsk.ru/news/417283/)

The OpenStreetMap water polygon is reconstructed from the full Ob relation and clipped to the district envelope. Water blocks walking and driving away from mapped bridge corridors. The client tests check that a covered river point is blocked, the mapped bridge deck remains open, and sites outside the playable cell mask are inaccessible. They also restore a station and embankment save, walk their paths, and drive across the former southern limit through Oktyabrskaya Magistral. This remains a flat terrain prototype. The shoreline and lane footprints are mapped; bridge height, railway grade and the promenade's stepped terrain have no measured vertical model. The new marker identifies the metro exterior with no added passenger service. [Ob River relation](https://www.openstreetmap.org/relation/7660)

## Source reconciliation

The June 2026 local city GeoPackage was queried with the [same overlap method](destination-corridors.md#footprints-and-heights) as the central station corridor. The game uses OpenStreetMap footprints and heights. The local GeoPackage compares outlines and nominal heights.

| Object | OpenStreetMap ID | Matched 2GIS parts | Footprint overlap | Nominal 2GIS height | Game base height |
| --- | --- | ---: | ---: | ---: | ---: |
| Rechnoy Vokzal metro building | `way/29187178` | 1 | 75.30% | 6.6 m | 9.0 m from mapped height |
| Embankment museum | `way/79522685` | 1 | 53.39% | 6.6 m | 8.0 m fallback |
| Embankment visitor building | `way/92905250` | 0 | unavailable | unavailable | 8.0 m fallback |
| Main stage | `way/1057054428` | 0 | unavailable | unavailable | 8.0 m fallback |

The licensed photographs show the rail-side promenade, open plazas and furnishing bands. The station vestibule photograph records the inside stair and fare zone. The higher north walkway and lower embankment are separate levels in the real scene. The outer foot network uses the map layout and procedural materials. [Embankment pavement, К.Артём.1, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Mikhailovskaya_Embankment,_Novosibirsk_06.jpg) · [Embankment on 30 April 2025, Vyacheslav Bukharov, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Mikhailovskaya_Embankment_in_Novosibirsk_(May_2025)_-_0_1.jpg) · [Station access photo, CC BY-SA 2.0](https://commons.wikimedia.org/wiki/File:Entrance_to_Retchnoy_Voksal_metro_station_(2784041978).jpg)

The fixed-step game tests completed 39/39 under the workstation supervisor using sequential test workers. The GIS checks matched the historical spawn, metro exit, public road loops and new sidewalk positions. Full street-level rendering and the terrain fall across the waterfront remain pending acceptance.

## Krasny Prospekt connection

The former cell mask stopped just south of Sverdlova Street, although the Krasny Prospekt road geometry continued toward the existing waterfront district. Six added cells span X −256 to 256 m and Z 768 to 1,536 m inside the existing envelope. The directed southbound road now follows `way/264491952` from `c0_2` through `c0_3` and `c0_4`, then joins `way/130618745` at OSM node `252703757` before entering `c1_5`. The mapped sidewalk `way/414666600` also crosses the former edge near Sverdlova Street.

The connector uses the existing pinned OpenStreetMap inputs. It adds 102 building records, 71 portal pairs and 416 directed road edges. All 241 previous cells, the 2,838 prior portal pairs, the 18,428 prior road edges, and all previous building records compare equal by ID. The two legacy driving circuits, both destination routes, the metro exit and the starter location stay at their original coordinates. The added startup payload is 104,677 bytes and uses the existing river-approach package.

Alexander Nevsky Cathedral is in the new cell `c0_4`. The municipal heritage register locates the building at Krasny Prospekt 1A, and the 2021 ground photograph records its camera on the Krasny Prospekt side at 55.019972° N, 82.923000° E, facing 210°. These sources provide the address and façade reference for subsequent architectural modeling. The map currently shows its OSM footprint and a nominal height estimated from building levels. [Orthodox architectural heritage register](https://edh.psk-mp.ru/public/objects/object7858.html) · [2021 photograph, Ludvig14, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Novosibirsk_KrasnyPr1a_012_7334.jpg)
