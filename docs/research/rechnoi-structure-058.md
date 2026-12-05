# Rechnoy Vokzal crossings and Krasny Prospekt entrances

The plan coordinates use the city UTM 44N origin. Map data is attributed to OpenStreetMap contributors under ODbL. The road, bridge and entrance models are original geometry. Elevations reconcile the regional terrain with the legacy right-bank game datum and are estimates. The game coordinates are unsuitable as a source of engineering clearances or real track grades. [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)

## Junction connections

| Movement or street | Source ways and connection |
| --- | --- |
| Bolshevistskaya from the centre to the left bank | One-way `23363918` joins the westbound main deck at [1125.19, 2205.72] and follows the merge into [1118.99, 2218.05]. |
| Voskhod to the centre side of Bolshevistskaya | One-way `245938151` leaves westbound Voskhod at [1186.16, 2121.57]. |
| Left bank to the south side of Bolshevistskaya | One-way `23363919` leaves the eastbound deck at [1137.64, 2206.27], plus the common two-way leg `39622554`. |
| Bolshevistskaya from the south to Voskhod | Common leg `39622554` joins the separate one-way branch `23363920` at [1255.27, 2236.39], reaching the deck at [1211.73, 2103.91]. |
| Bridge to Voskhod and Zyryanovskaya | Outbound `23523364`, `23363923`, `23363922`, `23363926`. Inbound `42015788`, `245938152`, `245938153`. Zyryanovskaya splits via `25645262`, `92333680`, `42015786` and `53152259`. |
| Left-bank street grid | The western alignment follows `245938155` and `534465187`. At Lyshchinskogo Square traffic continues through `160905723` to Nemirovicha-Danchenko, or via `1358345946` toward `28445521` and `28445524`. `54171161` feeds the reverse bridge carriageway. |

The city planning sheet is a comparative source for the right bank. Proposed roads in that sheet are distinct from the mapped movements above. The through lanes of Bolshevistskaya remain at their own level. The metro bridge approach uses a longer span over the street, since a standard pier was occupying the historical southbound lane in the previous game. [Municipal planning sheet, 2021](https://nskpravo.info/upload/iblock/00b/2021%20578.pdf#page=8)

## Railway and metro

- The central Trans-Siberian bridge carries one active track of 1,520 mm gauge. OSM way `25770565` version 17 (17 August 2021) uses nodes `281072377` and `281072380` with map coordinates [-289.22, 2513.02] and [175.49, 1801.11]. Approach tracks connect to `25770563` and `26026821`. Footage from May 2021 shows the working bridge while the neighboring fourth road bridge is under construction. The state archive and the rail museum distinguish the replaced working spans from the conserved original truss next to the park. Span spacing, upright and brace distribution, visible piers, sleepers, gauge and overhead supply inform the authored geometry. [OSM object history](https://api.openstreetmap.org/api/0.6/way/25770565/history.json) · [State archive](https://archportal.nso.ru/upload/iblock/218/218cf4a6ac06c59999f6d7011e235b8b.pdf#page=22) · [Contractor footage, May 2021](https://www.youtube.com/watch?v=hwvejPQz-oQ) · [Second-track proposal, July 2021](https://vn.ru/news-dlya-proekta-gorodskaya-elektrichka-v-novosibirske-postroyat-eshche-odin-zheleznodorozhnyy-most-cherez-ob/)
- The metro bridge line follows the midpoint of tracks `25673074` and `807109415` over the river, `25673079` and `807109416` on the western curve, and the `807127699` continuation by the right-bank tunnel. The west turn and pier alignment follow the engineering account. Tunnel headwalls and the track floors remain independent of road collisions. [Engineering account](https://lib.sgugit.ru/irbisfulltext/UMK/2016/%D0%B8%D0%B7%20%D0%A0%D0%98%D0%9E/11.02.16/%D0%9A%D0%B0%D1%80%D0%BF%D0%B8%D0%BA%2C%D0%9C%D1%83%D1%80%D0%B7%D0%B8%D0%BD%D1%86%D0%B5%D0%B2%2C%20%D0%9F%D0%B0%D0%B4%D0%B2%D0%B5/PDF/%D0%9A%D0%BD%D0%B8%D0%B3%D0%B0.pdf#page=36)

## Krasny Prospekt

| Exit | Street entrance node | Construction reference |
| --- | --- | --- |
| 1 | `370762077` | Pavilion on the Oblsovprof side, stairs `404545650` |
| 2 | `370762068`, `3292020306` | Two doors of the north pavilion `54256635`, stairs and passage `459176359` and `404545652` |
| 3 | `370762074` | Exposed stair and turn `404545647` |
| 4 | `370762071` | Covered stair `404545648` opposite the wedding palace |
| 5 | `775791469` | Doorway in Krasny Prospekt 59, stair axis `919173350` |
| 6 | `775791497` | Krasny Prospekt 66, stair axis `919173349`, and a second doorway on the adjacent wall located from the corner photograph |

The mapped street lines locate the doors and change of direction. Widths, stair drops, casing proportions and underground corridor layouts are estimates where an engineering drawing is unavailable. Door posts share dimensions between rendering and the physical scene. The floor triangles at each stair mouth are cut by the same footprint used by the render. Historical street photos confirm the difference between the integrated south doors and the north pavilions. [Municipal notice on the north exits](https://novo-sibirsk.ru/news/76755/) · [Municipal notice on exit 4](https://novo-sibirsk.ru/news/89642/) · [Photographs of both ends](https://www.metrowalks.com/ru/novosibirsk/leninskaya/krasnyy-pr/4651)

## Native regressions

The production city session exercises the VAZ-2101 with ordinary throttle, brake and steering commands. Bridge and turning checks restore an exported checkpoint while driving. The underpass follows the southbound street centreline independent of the bridge deck.

| Movement | Recorded distance | Planted wheel samples |
| --- | ---: | ---: |
| North Bolshevistskaya to bridge | 388.47 m | 995 / 1,000 |
| Voskhod to north Bolshevistskaya | 393.01 m | 1,012 / 1,012 |
| Bridge to south Bolshevistskaya | 201.42 m | 468 / 468 |
| South Bolshevistskaya to Voskhod | 156.15 m | 449 / 472 |
| Bolshevistskaya below the metro approach | 56.32 m | Chassis centre between 0.482 and 0.583 m in the game datum |

The straight Oktyabrsky routes also crossed 2,197.47 m and 2,197.68 m. A native pedestrian descended the Krasny Prospekt 66 stair to a recorded foot elevation of −1.95 m and entered the metro using the standard action. Two VAZ nose-first runs into the Krasny Prospekt 66 and Garina 4 facades reached 3.0 and 3.2 m/s and stopped at the doors. These are local test results. A full junction loop beyond the sampled endpoints, browser viewpoints matched to the owner's screenshots and Windows coverage still require integration verification. [Route tests](../../tests/routes/ob-bridges.test.ts) · [Metro geometry tests](../../tests/routes/metro-geometry.test.ts)
