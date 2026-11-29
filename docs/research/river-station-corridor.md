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
