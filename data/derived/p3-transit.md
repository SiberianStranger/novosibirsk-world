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

The boarding prompt covers an approach along the right middle door. Actual boarding checks stability, the door side and clearance to the threshold. A stopped background bus in either direction of route 8 accepts a passenger at an open door when a next mapped stop lies on its active route. The player stays in that bus, and its real scheduled stop gives time to step out through the door. The independent service vehicle at Dom Lenina also supports taking over the driver's seat.

The manual bus is 10.4 m long and 2.48 m wide, with a 5.97 m wheelbase that follows the existing mesh axles. The model uses an operating mass of 11.2 t, a 160 kW engine, a peak low-speed traction force of 19 kN, and an 80 km/h asphalt governor. Brakes, steering and lower grip act on a separate bus motion model. These are representative urban-bus settings. The comparable CityRitm 10 DLE is 10.08 m long, has a 153 kW engine and lists curb and gross masses of 9.95 and 15 t. The fleet allocation on route 8 is unverified. [Manufacturer specifications](https://www.volgabus.ru/models/sitiritm-10-dle/)

Signals flash on the corresponding side of the same exterior bus. To get out of the driver's position, stop close enough to a clear curb on the right. The parked bus stays in place and can be reboarded from the right as a passenger or driven again from its left door. From the parked cabin, approaching the front left seat also restores control. The bus remains player-managed after a handover.

Version 2 saves accept an optional bus record inside passenger state. The record carries the bus pose, speed, steering, indicator, driver handover, and the driver's final position. The starter car keeps its independent checkpoint. Existing passenger and metro checkpoints use the same load path. The route tests exercise blocked egress, a paused scheduled bus, restart from a moving bus checkpoint, and a right-door exit on the streamed P2 map. [Simulation tests](../../tests/routes/passenger.test.ts)

An optional `ambientBus` record preserves the fleet slot, direction, boarded stop, route distance, dwell and vehicle pose. The passenger resumes in the same bus body. The next stop in the HUD comes from that bus's route. Arrival holds the bus at the stop while the player remains aboard.

### Scheduled traffic around the square

Eight background buses cover the two verified directions of route 8, four per direction. The approach from Vokzalnaya Magistral to Dom Lenina and the return via Krasny Prospekt and Ordzhonikidze use consecutive ways from the two OSM relations. Both approaches also stop at the mapped Ploshchad Lenina service point. The additional buses follow the curb lane, share physical road space with other vehicles, and dwell for seven seconds at their mapped stops. Initial spacing and departures are modeled for the game. The Dom Lenina passenger-and-driver run described above has its own vehicle state. [Operator register](https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf) · [Towards Tsvetnoy Proyezd](https://www.openstreetmap.org/relation/1694925) · [Towards Novosibirsk-Glavny](https://www.openstreetmap.org/relation/1694926)

The 0.5.2 fleet includes two buses per direction on route 21 to UM-3 and route 54 to Tvardovskogo Street. Both lines use the same directed central corridor verified in their four ordered route relations. Their playable stops are Ploshchad Lenina, Dom Lenina, Mayakovsky Cinema, Ploshchad Sverdlova and Kolyvanskaya Street, with the opposite side in reverse order. The last two stop locations come from the respective Novosibirsk route members. Their service outside the detailed corridor is represented by the existing simulation entry and exit portals. The front sign and passenger save carry the particular route number and destination. [Municipal shared corridor notice](https://novo-sibirsk.ru/dep/info/news/461750/) · [Route 21 out](https://www.openstreetmap.org/relation/13766528) · [Route 21 return](https://www.openstreetmap.org/relation/13766533) · [Route 54 out](https://www.openstreetmap.org/relation/13761755) · [Route 54 return](https://www.openstreetmap.org/relation/13761757)

The three services produce 16 fleet buses. The six motor-traffic lanes carry 45 ambient cars. Each northbound lane gets a car in its largest initial gap while cars already present retain their starting positions. The roads-only fixture from the published cell packages generated all six bus directions with boundary portals and completed a boarding-to-next-stop ride in each of the four added directions.

The mapped one-way connector on Krasny Prospekt near local Z −845 m has a 9.6 m modeled width and no lane count tag. The one-way avenue continues with three tagged lanes at both ends. The connector uses the same three-lane section, keeping the two modeled northbound routes about 3.2 m apart. The sustained driving test checks lane spacing there and through the chapel approach, and runs both signal phases through a full vehicle circulation. [Connector](https://www.openstreetmap.org/way/91833671) · [South continuation](https://www.openstreetmap.org/way/378307480) · [North continuation](https://www.openstreetmap.org/way/91833466) · [Driving tests](../../tests/routes/driving.test.ts)

The published 0.4.0 fleet parked permanently at the end of a route if the player stayed within 700 m. The revised fleet crosses a physical road portal before recycling and fades during the outermost 9 m of the continuation. Connector streets beyond the last service point carry modeled vehicle transfers and use the inner right lane. On Chelyuskintsev Street this keeps the bus clear of a facade that lay inside the estimated outer lane. The southeastern connector lets the Tsvetnoy Proyezd service continue along the next mapped ways of Krasny Prospekt to its new departure near `[237,1591]`.

An active bus keeps its contact body at a stop, across a signal change, and while entering or leaving. A player-driven car can displace it. An arriving bus also transfers an impulse to another vehicle or to a pedestrian at close contact. Posted world boundaries apply to the player's travel. Mapped service portals let scheduled bodies clear the city while still checking buildings and river surfaces.

On the 259-cell candidate, the eight buses completed 11 exits and 11 returns after startup in each of two 1,170-second runs. One run included an observer 4 m to the side of the southbound service's departure connector, and one ran without the observer. Both used the simulated traffic signal phases, and all eight buses were moving at the end. The regression suite also checks six minutes of red and green cycling, reciprocal contact with the player car, and a late pedestrian entry into a moving bus path. [Bus and portal tests](../../tests/routes/passenger.test.ts)

## Leninskaya line between Ploshchad Lenina and Krasny Prospekt

OSM relation 7733914 shows Krasnyi Prospekt as the next station after Ploshchad Lenina in this direction. The projected track stop for Ploshchad Lenina is `[36.99,-117.35]` and that for Krasnyi Prospekt is `[-198.72,-1380.13]`. The mapped section of way 27070583 is 1,284.59 m in plan. Tunnel grade and depth are unmeasured. The station center `[-201.43,-1365.43]` is a separate map reference. [Operator map](https://nsk-metro.ru/map), [OSM rail route](https://www.openstreetmap.org/relation/7733914), [OSM station group](https://www.openstreetmap.org/relation/7591092).

The southbound route uses way 807127699 from `[-209.61,-1378.58]` to `[25.30,-114.90]`, measuring 1,285.33 m in plan. Its platform positions are about 11 m west of the northbound positions. The service signs show Zayeltsovskaya northbound and Ploshchad Marksa southbound. The playable leg ends at the next of the two stations. Each station's coordinates start at its street approach, so the same train reaches the other station at the opposite platform edge. The train, doors and vestibule camera rotate together at the change of frame. Once the doors are clear, the arriving train leaves along that same track. [Southbound OSM route](https://www.openstreetmap.org/relation/3737231) · [Southbound track](https://www.openstreetmap.org/way/807127699) · [Metric dimensions](../../packages/world/metro-layout.ts) · [Playable service data](../../apps/web/public/world/p3/transit.json)

The platform is 100 m long and 10 m wide. Four coaches at a pitch of 19.21 m have four platform-side doors each. The approach opens at a doorway while the stationary train's doors are open. After boarding, walk along that car to another door. Passenger compartments are separated by the car end walls.

The modeled leg takes 115 seconds. The train accelerates and brakes at 0.85 m/s² with a cruising speed of about 46 km/h. Distance and time remaining come from the same motion profile that positions the train. At 180 m to go, the phase changes to approaching. The train stops before the doors open. The simulated departure interval is 88 seconds with up to 13 seconds of open doors before departure. Arrival gives the player time to walk to a door and alight. The seconds and intervals describe the game service.

### Ploshchad Lenina surface access

The four exit numbers cover five mapped street mouths. Two stairs share number 1. Entrance 3 is inside the historic City Trading House, now the Local History Museum. The city confirms the underground connection between numbers 3 and 4. The station corridors use two ends of the platform. Their walkable dimensions, alignment and modeled floor depth are estimates. Surface arrivals use mapped vertices on the pedestrian connections. [Culture Ministry collection](https://ar.culture.ru/ru/subject/stanciya-metro-ploshchad-lenina) · [Municipal vestibule notice](https://novo-sibirsk.ru/news/430743/)

| No. | Entrance node | Exterior landing X,Z | Modeled approach |
| --- | --- | --- | --- |
| 1 | [914760487](https://www.openstreetmap.org/node/914760487) | `[-60.43,-153.53]` | Bank-side right-angle passage to north concourse |
| 1 | [914760515](https://www.openstreetmap.org/node/914760515) | `[-83.58,-177.04]` | West stair through the same north concourse |
| 2 | [280797705](https://www.openstreetmap.org/node/280797705) | `[57.99,-204.89]` | Straight passage from Theatre Square |
| 3 | [280797373](https://www.openstreetmap.org/node/280797373) | `[24.91,-22.32]` | Right-angle museum access to south concourse |
| 4 | [280797546](https://www.openstreetmap.org/node/280797546) | `[89.46,-35.55]` | Straight City Hall access to south concourse |

### Krasny Prospekt surface access

Exit 6 opens onto the east side of Krasny Prospekt at building 66 and Krylova 7. The entrance node `[-148.43,-1258.94]` is part of the building perimeter. Place the player at the exterior sidewalk node `[-148.09,-1256.19]`, 2.77 m away along mapped footway 919173345. The exit is identified by a separate visible marker. The data does not specify a measured opening, a walkable interior or indoor elevation. Exit 5 is also mapped in the pocket, but the ways connected to its portal are tagged as covered and underground. It was not selected as a street spawn. [Exit 6 and connected ways](https://api.openstreetmap.org/api/0.6/node/775791497/ways), [OSM exit 6](https://www.openstreetmap.org/node/775791497).

Exit 6 and its exterior approach are inside cell `c-1_-5` of the expanded district. Surface collision and rendering use the same world as Lenin Square. The original 256 × 256 m pocket contains 29 buildings, four ground surfaces, 30 road fragments and 22 pedestrian fragments. The game retains the pocket as a fallback for the original district extent. The Square-compatible record includes the original P1 keys for existing clients.

### Checkpoints and route verification

Players enter and leave the station by walking across a mapped entrance threshold. Motion has to cross the opening in the correct direction. Each stair threshold uses a tread aligned with its underground branch before the first shared junction. The transfer keeps the lateral position and transforms the camera direction between the two coordinate systems. Approaching a side railing, walking away, and stepping toward a closed coach door leave the player in the current space. An open coach door links the platform and the cabin in the same pose space. The service berth stays in place while the player clears the door.

The four coaches use the same inclusive longitudinal limits in movement, rendering input and save validation. In 0.5.1 the third car could compute a distance of `8.550000000000004` from its centre after being clamped to its nominal 8.55 m end. The following frame could no longer identify the car and produced an invalid pose. The route regression keeps movement pressed after reaching each end while stopped and moving. It also serializes the resulting boundary state. The native street physics mode supplies the animation system with speed from the actual passenger step in stations and coaches, including the shared 4.2 m/s run.

The portable save keeps the optional `passenger.metroOrigin` field from boarding through arrival. A metro cabin save without that field resumes the legacy northbound ride. Its transit time is transformed from the old curve so its position along the mapped track stays the same. The saved lateral position and the first-car coordinate origin stay valid. A legacy position beyond the resized passenger area is moved to its nearest cabin limit. Platform and vestibule saves retain their coordinates. The tests cover the full platform, a door in the fourth car, both travel directions, each numbered Lenin Square exit and both bank stairs, and a portable save during the journey. [Route and save tests](../../tests/routes/passenger.test.ts)

The destination's exterior remains the streaming focus while the player walks in the station. A focused city-session test uses the published square and pocket to verify egress at exit 6 with the original smaller surface extent. The selected passenger tests and portable save suite passed locally. The full streamed-map test exceeded the local 384 MiB process budget. The browser scenario exercises street entry, boarding, file resume and egress at exit 6. It also checks the new direction field in the exported and restored snapshot. [Browser route](../../tools/lab/ci-browser.cjs)

## Reproduce the exterior

The importer uses Python standard libraries and the existing P2 projection. Its source is a [bounded OSM map request](https://api.openstreetmap.org/api/0.6/map?bbox=82.9158,55.0388,82.9208,55.0422), saved to `local/research/p3/krasnyi-prospekt-2026-11-28.osm` with SHA-256 `34d73d8a78afa290859e3468293d8e970698ba67aa3fca60ba6b38893855ae95`. The recorded snapshot contained 1,336 nodes and 205 ways. Two incomplete multipolygons were omitted. The data does not establish conditions on the historical summer date. The street pocket SHA-256 is `b5ae487d4ea0012a56b98a278c0360c7c186d8250bca5e173eb26aebd566d734`.

```powershell
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/p3_metro_pocket.py
```

The source files and data package are distinct. The published coordinates and map geometry are © OpenStreetMap contributors, licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Rendered access, bus boarding fit and traversal between game scenes still require verification in the client.
