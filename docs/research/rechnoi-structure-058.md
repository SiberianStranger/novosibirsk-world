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

The shared road deck ends where the two Voskhod carriageways split. The inbound and outbound centre lines then follow separate profiles. Zyryanovskaya turns use the same surface at their junction and the native terrain once they reach street level. At the south ramp fork, both branches match the common ramp height across their merge.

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
| North Bolshevistskaya to bridge | 388.45 m | 992 / 992 |
| Voskhod to north Bolshevistskaya | 393.06 m | 1,008 / 1,008 |
| Bridge to south Bolshevistskaya | 201.40 m | 472 / 472 |
| South Bolshevistskaya to Voskhod | 156.23 m | 364 / 364 |
| Voskhod to bridge | 156.50 m | 368 / 368 |
| Bridge to Voskhod | 158.09 m | 352 / 356 |
| Zyryanovskaya to bridge approach | 85.28 m | 219 / 224 |
| Bridge approach to Zyryanovskaya | 74.86 m | 140 / 144 |
| Bridge to Nemirovicha-Danchenko | 578.79 m | 1,336 / 1,336 |
| Bridge to Bluchera | 606.73 m | 1,396 / 1,396 |
| Bridge to Marksa | 651.70 m | 1,494 / 1,496 |
| Nemirovicha-Danchenko to bridge | 608.17 m | 1,200 / 1,200 |
| Marksa to bridge via the square | 691.50 m | 1,384 / 1,384 |
| Bluchera to bridge via the square | 757.17 m | 1,532 / 1,532 |
| Bolshevistskaya below the metro approach | 56.32 m | Chassis centre between 0.482 and 0.583 m in the game datum |
| Northbound Bolshevistskaya below the metro approach | 105.16 m | Chassis centre between 0.483 and 0.569 m in the game datum |

Both through-bridge directions passed with the shorter common deck. A native pedestrian descended the Krasny Prospekt 66 stair to a recorded foot elevation of −1.95 m and entered the metro using the standard action. Two VAZ nose-first runs into the Krasny Prospekt 66 and Garina 4 facades reached 3.0 and 3.2 m/s and stopped at the doors. The revised active rail deck reaches 16.8‰. In 52 wet samples its minimum gap above rendered water is 6.39 m to the deck and 4.69 m to the underside. The physical lower track remains open under the extended western approach. The linked camera positions are available for browser and Windows comparisons. [Route tests](../../tests/routes/ob-bridges.test.ts) · [Metro geometry tests](../../tests/routes/metro-geometry.test.ts) · [Camera positions](../../tools/lab/rechnoi-058-poses.json)

Both Krylova 66 views were captured and inspected in the Windows Chrome software WebGL survey. The first survey exposed a view straight through the stair interior. The follow-up verified an enclosed view from both street doors. Native tests also exercised the shaft landing collider with the normal pedestrian entry action and both car impact scenarios.

For an airborne comparison, run the regular `ob-bridges` browser scenario with `NSK_OB_058_AERIAL=railway` or `NSK_OB_058_AERIAL=approaches` and a capture output directory. It restores the normal Mi-2 flight state and waits for both the regional detail tile and aerial overview before taking the frame. A standalone railway survey made the steel spans visible, but left the opposite bank unloaded. The subsequent normal-flight capture was stopped by the local memory supervisor at 1,472 MiB of available physical memory before the required tiles had rendered. The complete airborne comparison remains pending.
