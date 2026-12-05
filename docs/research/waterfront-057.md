# The right-bank waterfront before February 2022

The authored sector follows the existing P2 foot network from Gorodskoye Nachalo to the river terminal and River Park. It covers the lower promenade, a parallel cycleway, the tree-lined upper routes and paths between the two pedestrian levels. The rail and road bridges retain their own deck profiles. The waterfront fixes access across the park and the existing River Park arrivals while the regional renderer supplies the Ob.

## Coordinate and height evidence

| Feature | Game coordinates or OSM records | Evidence and decision |
| --- | --- | --- |
| Western park approach | `way/309692903`, destination `[310.54,1853.59]` | Historic park layout and entry from the Fabrichnaya side were visible before the cutoff. |
| Lower promenade | `way/309692898`, `way/975648658`, `way/46174975` | Unbroken walking alignment, with the shorter Youth Square fork on `way/411199989`. |
| Parallel bicycle route | `way/1057054429`, `way/1075028155` | Surfacing in warm brick red with a distinct tactile edge and intermediate connections. |
| Upper park approach | `way/1075028113`, `way/1075028116` | Existing Central Alley outline and mapped stair connections. |
| Under the Oktabrsky road axis | Lower `[977.07,2403.28]`, cycleway `[978.44,2401.58]`, upper `[1008.43,2364.37]` | Profile target 4.0 m lower and 12.8 m upper above the water datum. Bridge team retains at least 18.0 m underside at the upper crossing and places the piers outside its walking envelope. |
| Historical railway span | `way/39373190` | Mapped historic display outline, endpoints `[266.66,1958.44]` and `[313.72,1886.33]`, roughly 86 m by 7.75 m. |
| Alexander III monument | `node/2249159336` at `[334.68,1856.84]` | The municipality records an 8 m granite base and a 5 m bronze figure. The sculpture is an original silhouette approximation. |
| Terminal arrival | `way/975958471`, `way/975958472` | Service-road grades share a consistent centreline level across the width of the carriageway. Their 0–6.55 m rise is an estimated connection between P2 and the park terrace. |

Sections 1–1 and 2–2 of the municipal project record representative elevations near 94.9 m on the lower walk, 97.7–97.95 m on the middle alley, and 103.9–104.6 m at the upper road. The plan includes 9.5 m of granite paving beside a 3.2 m course of dedicated material. A sample of the local Copernicus DSM gives about 91 m EGM2008 on open water and greater, spatially variable heights on dry land. Water is at zero in the P2 composition, and the profile uses relative rises, level walking bands and transitions into the original local street slab. Bridge decks and tree crowns can contribute to the DSM values. The measured sections guide the reconstruction. Exact grade ties outside their cross-sections are estimates. [Municipal design, sections and surfacing plan](https://novo-sibirsk.ru/upload/pdf_files/dp-MN.compressed.pdf) · [Architect's project record](https://adaptik-a.com/project/mihajlovskaya_naberezhnaya/).

The surface renderer and Rapier share a 2 m grid and diagonal. Treads sit on the mapped stair axes. Close retaining edges and rails use the same profile where they support pedestrian interaction. The coarse park outline preserves the open wet boundary in the game data. Old dry materials are clipped beneath the terrain. New tile textures paint the road, garden and walk divisions along the published geometries.

## Buildings and period evidence

| Model | OSM outline | Source-backed features |
| --- | --- | --- |
| Museum on the Waterfront | `way/79522685` | Red brick, light carved frieze, window surrounds, restored balcony and guard booth reference. |
| City stage | `way/1057054428` | Open concert canopy and stage frontage facing the event space. |
| House with a Wheel | `way/1057054426` | Wheel over the entrance shell, branching legs, paired rims and 30 cabins. Approximate 67–70 m top height from the 2018 project and 2019 opening sources. |
| River Terminal | `way/29187156` | 2013 business centre remodeling. Long glazed river front and darker lower volumes from the period reconstruction. |
| River Park | `way/25673032` | Twelve storeys, matching narrow window cadence and a banded podium. |
| Pier and ticket pavilion | `way/92905238` and `way/411126271` | Small river-facing buildings at the terminal arrival, paced window frames and wayfinding. |

The independently compared 2GIS building outlines are private research. Intersection-over-union was 75.3% for the metro building, 53.4% for the museum, 74.5% for the terminal and 78.5% for River Park. The rendered assets retain public OSM footprints. The waterfront has approximate architectural detailing around exact public map positions. Window dimensions, decor and unmeasured roof forms follow period photographs and the source descriptions. [Museum restoration in 2018](https://novo-sibirsk.ru/news/125429/) · [Ministry of Culture museum photograph](https://www.culture.ru/institutes/11551/muzei-na-naberezhnoi) · [Architectural history of the terminal, illustrated](https://nsuada.ru/nauka/konferentsii/balandinskie-chteniya/xiv/72_Kiselnikova_Filippov.pdf) · [2020 waterfront concert photographs](https://rossaprimavera.ru/news/45f24a64) · [2019 wheel inauguration](https://novo-sibirsk.ru/news/225503/).

The 2017–2018 lower and upper works and the later 500 m lower extension are within the reconstruction period. The flying overlook opened after the cutoff in summer 2022. The visitor centre at the main stair is a later facility. The winter section of the supplied map provides geographic information only. Its seasonal stalls and later ice-town records leave the summer model. Surviving study photographs show paving, red cycle surfaces, light concrete railing posts and dark open-frame lanterns. Runtime meshes and projected lettering are original. [Construction and installed furnishings](https://novo-sibirsk.ru/dep/info/news/132811/) · [Opening chronology of the extension](https://nsknews.info/news/uchastok-naberezhnoy-s-letyashchim-mostom-otkryli-v-novosibirske) · [Waterfront photograph in 2020, K.Artem.1, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Mikhailovskaya_Embankment,_Novosibirsk_12.jpg).

The fine paving detail is rectified from an empty spot in the 2018 photograph by K.Artem.1, CC BY-SA 4.0. The 384 × 384 attributed adaptation has SHA-256 `f6347d727bde9f92e1bed3ed4543d4a6f7ada1a7d91be8d3a168e1b861858c7c` and is 20,906 bytes. The crop excludes people and furnishings. Tile grain and material stitching use the dry geometry only. [Paving photograph](https://commons.wikimedia.org/wiki/File:Mikhailovskaya_Embankment,_Novosibirsk_06.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [Reproduction script](../../tools/assets/waterfront_paving.py).

## Checks

The native tests in `tests/routes/waterfront.test.ts` trace height agreement, wet controls, bridge approach levels, the whole walking alignment, the stairs and arrival to River Park using dynamic bodies. The browser scenario uses normal city save import and keyboard input. It captures poses from the park, museum, lower walk, staircase, stage, port and three different flight heights. Browser approval uses recorded screenshots, draw counts, and moving states. The rendering of both bridge superstructures and the corrected water boundary is verified against the separately merged ownership layers.

The first reference run completed 244 unit checks and recorded a 1,495.23 m native walk and 340.57 m native arrival drive. Its visual review identified the buried appearance of some stair nosings and the high aerial 2 m surface count. The revised stair channel keeps tread tops 4 cm or more above the sampled ground along the reference stair. On the representative 315 m camera frustum, the waterfront layer now submits 115,410 triangles versus 171,440 with the initial geometry. Ground and sky rendering share a texture in each chunk and choose one terrain resolution using a hysteresis band. [First browser and native run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47514023158).
