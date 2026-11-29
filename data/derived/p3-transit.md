# P3 passenger geodata

The [manifest](../../apps/web/public/world/p3/manifest.json) identifies the transit payload and the retained exterior pocket for the original surface extent. World coordinates use EPSG:32644, local X east, Z south, origin E 622720 and N 6099712.

## Bus 8 towards Tsvetnoy Proyezd

The municipal register lists Dom Lenina immediately before the Mayakovsky cinema in this direction. The corresponding OSM route is relation 1694925. The two platform nodes are west of the southbound one-way carriageway of Krasny Prospekt. The reverse service is relation 1694926 and serves different platforms. Its Mayakovsky platform is now inside the expanded bounds at `[170.74,534.40]`. The playable bus service follows the southbound route. [Municipal route register, 54АВ08/0116](https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf), [OSM route](https://www.openstreetmap.org/relation/1694925).

| Stop | Platform X,Z | Centreline stop X,Z | OSM platform and stop IDs |
| --- | --- | --- | --- |
| Дом Ленина | `[46.59,101.46]` | `[58.91,102.43]` | 408781372 and 9465131747 |
| Кинотеатр Маяковского | `[106.02,410.41]` | `[112.01,409.91]` | 408781373 and 9465131749 |

The mapped centreline is 312.05 m between the stops, along ways 173302579 and 264491952. The OSM stop position marks a route point on the road. The game bus door and lane offsets are estimates. Both passenger platforms are inside P2.

### Boarding and driving the street bus

The route uses one exterior bus. At a stop, approach its right middle door to board as a passenger, or its left front door to take over the driver's seat. A handover requires a clear door approach and room for the other driver to step out, pass in front of the stationary bus, and reach the curb. The bus holds position until that crossing is complete. The right door opens when the bus is parked. The original scheduled passenger trip still runs from Dom Lenina to the Mayakovsky cinema and holds for vehicles that obstruct its path.

The manual bus is 10.4 m long and 2.48 m wide, with a 5.97 m wheelbase that follows the existing mesh axles. The model uses an operating mass of 11.2 t, a 160 kW engine, a peak low-speed traction force of 19 kN, and an 80 km/h asphalt governor. Brakes, steering and lower grip act on a separate bus motion model. These are representative urban-bus settings. The comparable CityRitm 10 DLE is 10.08 m long, has a 153 kW engine and lists curb and gross masses of 9.95 and 15 t. The fleet allocation on route 8 is unverified. [Manufacturer specifications](https://www.volgabus.ru/models/sitiritm-10-dle/)

Signals flash on the corresponding side of the same exterior bus. To get out of the driver's position, stop close enough to a clear curb on the right. The parked bus stays in place and can be reboarded from the right as a passenger or driven again from its left door. From the parked cabin, approaching the front left seat also restores control. The bus remains player-managed after a handover.

Version 2 saves accept an optional bus record inside passenger state. The record carries the bus pose, speed, steering, indicator, driver handover, and the driver's final position. The starter car keeps its independent checkpoint. Existing passenger and metro checkpoints use the same load path. The route tests exercise blocked egress, a paused scheduled bus, restart from a moving bus checkpoint, and a right-door exit on the streamed P2 map. [Simulation tests](../../tests/routes/passenger.test.ts)

### Scheduled traffic around the square

Eight background buses cover the two verified directions of route 8, four per direction. The approach from Vokzalnaya Magistral to Dom Lenina and the return via Krasny Prospekt and Ordzhonikidze use consecutive ways from the two OSM relations. Both approaches also stop at the mapped Ploshchad Lenina service point. The additional buses follow the curb lane, share physical road space with other vehicles, and dwell for seven seconds at their mapped stops. Initial spacing and departures are modeled for the game. The Dom Lenina passenger-and-driver run described above has its own vehicle state. [Operator register](https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf) · [Towards Tsvetnoy Proyezd](https://www.openstreetmap.org/relation/1694925) · [Towards Novosibirsk-Glavny](https://www.openstreetmap.org/relation/1694926)

The published 0.4.0 fleet parked permanently at the end of a route if the player stayed within 700 m. The revised fleet crosses a physical road portal before recycling and fades during the outermost 9 m of the continuation. Connector streets beyond the last service point carry modeled vehicle transfers and use the inner right lane. On Chelyuskintsev Street this keeps the bus clear of a facade that lay inside the estimated outer lane. The southeastern connector lets the Tsvetnoy Proyezd service continue along the next mapped ways of Krasny Prospekt to its new departure near `[237,1591]`.

An active bus keeps its contact body at a stop, across a signal change, and while entering or leaving. A player-driven car can displace it. An arriving bus also transfers an impulse to another vehicle or to a pedestrian at close contact. Posted world boundaries apply to the player's travel. Mapped service portals let scheduled bodies clear the city while still checking buildings and river surfaces.

On the 259-cell candidate, the eight buses completed 11 exits and 11 returns after startup in each of two 1,170-second runs. One run included an observer 4 m to the side of the southbound service's departure connector, and one ran without the observer. Both used the simulated traffic signal phases, and all eight buses were moving at the end. The regression suite also checks six minutes of red and green cycling, reciprocal contact with the player car, and a late pedestrian entry into a moving bus path. [Bus and portal tests](../../tests/routes/passenger.test.ts)

## Metro towards Zayeltsovskaya

OSM relation 7733914 shows Krasnyi Prospekt as the next station after Ploshchad Lenina in this direction. The projected track stop for Ploshchad Lenina is `[36.99,-117.35]` and that for Krasnyi Prospekt is `[-198.72,-1380.13]`. The mapped section of way 27070583 is 1,284.59 m in plan. Tunnel grade and depth are unmeasured. The station center `[-201.43,-1365.43]` is a separate map reference. [Operator map](https://nsk-metro.ru/map), [OSM rail route](https://www.openstreetmap.org/relation/7733914), [OSM station group](https://www.openstreetmap.org/relation/7591092).

Exit 6 opens onto the east side of Krasny Prospekt at building 66 and Krylova 7. The entrance node `[-148.43,-1258.94]` is part of the building perimeter. Place the player at the exterior sidewalk node `[-148.09,-1256.19]`, 2.77 m away along mapped footway 919173345. The exit is identified by a separate visible marker. The data does not specify a measured opening, a walkable interior or indoor elevation. Exit 5 is also mapped in the pocket, but the ways connected to its portal are tagged as covered and underground. It was not selected as a street spawn. [Exit 6 and connected ways](https://api.openstreetmap.org/api/0.6/node/775791497/ways), [OSM exit 6](https://www.openstreetmap.org/node/775791497).

Exit 6 and its exterior approach are inside cell `c-1_-5` of the expanded district. Surface collision and rendering use the same world as Lenin Square. The original 256 × 256 m pocket contains 29 buildings, four ground surfaces, 30 road fragments and 22 pedestrian fragments. The game retains the pocket as a fallback for the original district extent. The Square-compatible record includes the original P1 keys for existing clients.

## Reproduce the exterior

The importer uses Python standard libraries and the existing P2 projection. Its source is a [bounded OSM map request](https://api.openstreetmap.org/api/0.6/map?bbox=82.9158,55.0388,82.9208,55.0422), saved to `local/research/p3/krasnyi-prospekt-2026-11-28.osm` with SHA-256 `34d73d8a78afa290859e3468293d8e970698ba67aa3fca60ba6b38893855ae95`. The recorded snapshot contained 1,336 nodes and 205 ways. Two incomplete multipolygons were omitted. The data does not establish conditions on the historical summer date. The street pocket SHA-256 is `b5ae487d4ea0012a56b98a278c0360c7c186d8250bca5e173eb26aebd566d734`.

```powershell
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/p3_metro_pocket.py
```

The source files and data package are distinct. The published coordinates and map geometry are © OpenStreetMap contributors, licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Rendered access, bus boarding fit and traversal between game scenes still require verification in the client.
