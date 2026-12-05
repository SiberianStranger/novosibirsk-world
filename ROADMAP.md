# Siberian Kino roadmap

Version 0.5.7 adds the January 2022 tram 13, a walkable right-bank waterfront, three drivable Ob bridges and the covered metro crossing. Individually calibrated cars and an updated Mi-2 use the player's character. The detailed city connects to Novosibirsk-Glavny, and regional roads reach Kamen-na-Obi. [Version milestones and playable quality](knowledge/decisions/0005-release-milestones.md).

| Stage | Available today | Further work and verification |
| --- | --- | --- |
| P0. Foundation and specification | Fourteen chapters, a catalog of 100 landmarks, data sources, and acceptance criteria | Revisit the decisions and verification plan whenever scope changes |
| P1. Lenin Square | Start at the monument, walk to the Opera House and the metro, switch between two languages, and transfer saves between clients | Continue measuring geometry and checking street-level views on a target laptop |
| P2. City blocks | A drivable car, ambient traffic with signals, collision response, and an expanded central map | Two complete road loops passed in simulation. A browser test crosses cell boundaries. Extend measurements to more integrated GPUs |
| P3. Passenger journeys | Walk-up bus and metro boarding, live dispatch from mapped bus sections, stop shelters, passenger seating and an Atlas route layer | Extend verified timetables and services across the city and region |
| P4. Metropolitan corridors | Roads, terrain, water and building massing connect the city, Tolmachevo, Pashino, Krasnoobsk, Akademgorodok, Koltsovo, Berdsk and the northern bypass | Improve street-level detail, elevation control, lower road decks and integrated-GPU measurements |
| P5. Region | 43,443 terrain addresses cover the pinned oblast boundary and the Kamen access road. Six directed journeys from Kargat are verified | Add local landmarks, rail passenger services, broader seasonal and land-cover detail; evaluate neighboring regions separately |
| P6. Full release | Planned | Complete final journeys on both platforms and target laptops. Verify offline installation, updates, migrations, and rollback |

## Acceptance for 0.5.8

| Area | Checks and limits |
| --- | --- |
| Railway | The dated topology covers the available city and suburban railway sources. The profile and service replays completed the 14.94 km ride from Glavny to Prigorodny Prostor across the Ob and the 107.68 km ride from Glavny to Cherepanovo with moving save restoration and alighting. The service patterns and platform assignments are reconstructed from incomplete historical records. Final ordinary-browser and Windows acceptance also follows the platform, doorway, seat and stream path. [Infrastructure](docs/research/rail-infrastructure-058.md) · [Service](docs/research/regional-rail-service-058.md) · [Passenger checks](docs/research/rail-passenger-058.md) |
| Trams, south and north | Check visible rail, actual driver or passenger ownership, continuous trips, restored saves and normal entry and exit. Ten tram lines run on the historical map. Survey the northern landmarks and the Akademgorodok dacha and university areas. Repeat both road directions on all three VAZ profiles. [Tram network](docs/research/novosibirsk-tram-network-058.md) · [Southern corridor](docs/research/south-corridor-058.md) · [Northern landmarks](docs/research/northern-landmarks-058.md) |
| Cars, helicopter and human motion | Verify actual entry to all three models, parked brake response, an interrupted righting attempt, a moving exit at speed, physical bus takeover and saved vehicle continuity. Inspect all model distance bands and the native transition from controlled freefall to recovery. [Vehicle interactions](docs/research/vehicle-interactions-058.md) · [Character motion](docs/research/character-motion-058.md) · [Mi-2](docs/research/mi2.md) |
| Buildings, crossings and surfaces | Measure facade openings against dated floor and bay layouts. Inspect both viewing angles. Perform fourteen connector turns, all previous bridge trips and the native car stop tests at metro entrances. The public model retains estimates for heights, hidden openings and finishes. [Façade measurements](docs/research/facade-measurements-058.md) · [Rechnoy approaches](docs/research/rechnoi-structure-058.md) |
| Weather, menus and delivery | Verify menu access, world-fixed atlas labels, portable weather and the native desktop file dialog. Compare day, night and rain captures and process-tree CPU and memory against 0.5.7. Target integrated graphics frame rates require measurements on the device. [Lighting and weather](docs/research/weather-058.md) |

## Acceptance for 0.5.7

| Area | Coverage and open verification |
| --- | --- |
| VAZ models and driving | Inspected all nine model levels. The production chassis matrix exercised speed response, braking, mirrored corners, recovery of grip and contacts for all three VAZ profiles. Chrome checked the player's driver pose, high-speed steering, and that E rejects entry while P rights the stopped overturned car. Grip, inertia and intermediate torque points include simulator estimates. [Calibration](docs/research/vehicle-dynamics-057.md) · [Acceptance method](docs/research/vehicle-acceptance-057.md) · [Fleet](docs/research/zhiguli.md) |
| Mi-2 | Chrome verified ordinary orbit and cyclic input, roof and aerial exits, articulated release, native recovery and save restoration. The angular response and extended assisted bank envelope use modeled settings. [Aircraft](docs/research/mi2.md) |
| Tram and traffic | A fixed-step replay completed all 48 stop events across both directions. Chrome boarded, sat, crouched, saved a moving ride, crossed the district seam in both directions and used regular open doors to exit. Period platforms and one KTM-5 assignment are reconstructions. In the exact 110.3-second City Hall replay, seven separate moving buses and three moving cars were observed, with a longest sampled bus wait of 14.7 seconds. Browser-tree peak PSS was 1,827,202 KiB. [January 2022 evidence](docs/research/novosibirsk-trams-2022.md) · [Traffic and calibration](docs/research/vehicle-dynamics-057.md) |
| City, waterfront and Ob crossings | Ground and moving aerial views covered the Opera streets and shore. The VAZ-2101 crossed each road bridge in both directions, with 18,852 sampled wheel contacts held and moving bridge-deck saves restored. The right bank shared profile supported 1,495 m of walking and 41 stair treads. Relative to 0.5.6, the matched 67 m aerial replay found 433 abrupt road-luminance changes out of 1,736 mapped samples, down from 485. Recognizable water observations increased from 2,350 to 2,616 of 2,641 shared samples. Geometry and draw work rise in some views. [Centre façade evidence](assets/source/centre-frontages-057.md) · [Waterfront](docs/research/waterfront-057.md) · [Bridge profiles](docs/research/ob-bridges.md) · [Surface replay](docs/research/aerial-surfaces-057.md) |
| Two-client delivery | The exact release passed 280 tests, both GIS loops, the 20.5 km Kamen approach, 32 ordinary browser scenarios and the Windows candidate save transfer. The paired SwiftShader profile found lower mean CPU time in all six sampled scenes, with slower median presentation at the square and memorial. Integrated graphics FPS remains unmeasured. [Release ledger](knowledge/releases.md) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47523393941) · [Paired profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47523394030) |

## Acceptance for 0.5.6

| Area | Coverage and open verification |
| --- | --- |
| Mi-2 and aerial roads | The ordinary browser client passed independent orbit, pedal yaw, roof landing and exit, airborne exit and recovery, and save restoration. Across eight moving frames per height, sharp pavement fluctuations fell from 48 to 4 points at 80 m, 752 to 45 at 380 m and 687 to 73 at 650 m. The assisted flight model uses simplified contact surfaces. Integrated graphics frame rates remain unmeasured. [Aircraft](docs/research/mi2.md) · [Street surfaces](docs/research/street-surfaces-056.md) |
| Street movement and traffic | The ordinary client checked walking, sprinting, C and F, bonnet support and takeover. Eight native buses moved through the Gosbank scenario, with a maximum wait of 30.9 simulation seconds in the sampled run. A separate chapel queue remains in the network report. All three far car meshes passed continuous roof, door and window checks, with 74,346 triangles and 13 nonempty batches for 45 cars at 110 m. [Player movement](docs/research/player-locomotion.md) · [Traffic](docs/research/center-traffic.md) · [Fleet](docs/research/zhiguli.md) |
| Streets and stations | Close moving views show rebuilt centre façades. The browser journey drives the station approach and walks down the court. The new metro segment was ridden in both directions, and walking and save checks cover the Krasny Prospekt interchange. Reference-derived interiors, depths and building details are modeled estimates. [Central façades](assets/source/centre-frontages-056.md) · [Station approach](docs/research/station-corridor-056.md) · [Metro](docs/research/metro-stations.md) |
| Research applications | The local catalogue has 99 cards and 249 variants. Comment backup and restore passed. Unavailable conversions and unknown licences are recorded in the catalogue. Satellite and panorama fixtures exercised viewport alignment, batch resume and saving. Both live imagery requests encountered Yandex HTTP 429, which leaves live image capture unverified. [Asset library](docs/research/local-asset-library.md) · [Satellite capture](tools/geo/satellite-survey.md) · [Panorama archive](tools/geo/panorama-archive.md) |
| Delivery | The tagged source passed 240 unit tests, 25 Chromium scenarios, both mapped city circuits and the 20.5 km approach to Kamen-na-Obi. The Windows ZIP uses the verified 4,478-file browser payload. [Hosted game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47490165184) · [Release and public checks](knowledge/releases.md) |

## Acceptance for 0.5.5

| Area | Verified coverage |
| --- | --- |
| Ground play | Chromium verified stopped overturned exits, debug recovery by impulse, reciprocal bus impacts, the crouched memorial camera, spawn clearance and continuous bus and metro journeys with ordinary controls. |
| Traffic | The normal, dense and temporary obstruction runs cleared without local circular waits, persistent blockages or motion violations. The audit preserves transitions at authored outer route portals separately from local discontinuities. |
| Centre and north | Matched frontal and oblique views and the integrated 25-camera survey cover updated facades and northern landmarks. Reference-derived proportions and some street details are geometric estimates. |
| Flight | Chromium verified boarding, ordinary flight, portable save restoration, touchdown, foot exit and a regional tile crossing. Touchdown requires loaded collision terrain. |
| Diagnostics and performance | The downloaded journal retained all 659 events in the test; unit checks cover local storage failure. Matched debug-off and debug-on measurements show mixed complete frame times on SwiftShader. FPS on the owner's Intel graphics is unmeasured. |
| Building catalogue | The local catalogue lists 540 evidence groups and 37 exact residential-series matches against game footprints. Expand confidently matched series and address evidence before mass model replacements. [Current catalogue coverage](docs/research/building-typology-catalogue.md). |

The exact game source passed 217 unit tests and 25 hosted jobs. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805446) · [Matched software profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47027805503) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47030857067) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.5).

## Acceptance for 0.5.4

The source passed 190 tests, three mapped driving routes and fourteen Chromium scenarios. The checks include complete pedestrian bus and metro trips, low-poly seated actors, crouching and walking inside a bus, the physical memorial climb and the lower terrace jump. The route 34 test keeps the same bus from the station through the north corridor to Tyulenina, with a portable save at AZS. Independent curb tests cover the main station, Kalinina Square, Uchitelskaya, AZS, Jubilee and both termini. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46984897151) · [Paired browser profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46984897826) · [Matched street-level views](assets/source/photo-texture-acceptance.md).

## Acceptance for 0.5.3

The source passed 167 tests, three mapped driving routes and twelve Chromium scenarios. The browser checks cover ordinary bus boarding and exit, seating on the street and in moving vehicles, metro passages and crouching, the Atlas route layer and physical impact recovery. Separate native traffic tests ran the plaza for 420 simulated seconds, dense chapel traffic for 240 seconds and a temporary pedestrian obstruction for 180 seconds. All three cleared their queues. The dense test included a bus that waited 178 seconds before continuing. [Changes](CHANGELOG.md#053--street-transit-seating-and-physical-impacts) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46932409386).

## Acceptance for 0.5.2

Use ordinary controls to approach and take over a stopped traffic car, squat and stand on a moving bonnet, and complete the two-direction metro journey. Verify fixed street lettering and district labels, native driving across regional terrain seams, and compatibility with prior portable saves. The release passed 149 unit tests, three full GIS drives and eleven Chromium scenarios. Both public editions contain the same tested browser files. [Changes](CHANGELOG.md#052--street-movement-and-transit) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46526001951) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46529246204).

## Acceptance for 0.5.1

The release passes 109 unit tests, all three complete GIS driving routes and nine Chromium scenarios. The ordinary browser checks include vehicle impact and audio, saved airborne motion, the Ob bridge, the Opera House steps, bonnet boarding and restoration, seven oblast checkpoints, bus and metro journeys, and old portable saves. Windows packages the exact tested web payload and launches it offline. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46486306143) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46488777075).

## Acceptance for 0.5.0

The release passes 98 unit tests, both central driving circuits, a full 20.504 km 01К-02 sedan journey and eight Chromium scenarios. The seven-town browser check includes cold start, saves, walking, rendered terrain and memory sampling. The shipping Windows ZIP contains the tested web files and starts offline. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46387795554) · [Windows verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46389479917).

## Acceptance criteria for 0.4.1

Drive both center-city loops and cross the former map boundary on Krasny Prospekt, Fabrichnaya Street and the Sverdlova Street footway. Exercise side contact between moving cars and reciprocal impacts with parked and scheduled buses. Verify cold and cached startup, recovery from a failed map request, map controls, jump and save restoration on the parked bonnet, the Opera House stairs, and the exposed facade surfaces in Chromium. Ship the same test manifest on Pages and inside the offline Windows archive. [Changes](CHANGELOG.md#041--connected-river-streets-and-reciprocal-vehicle-impacts)

## Acceptance criteria for 0.4.0

The current map covers 241 cells and connects the metro exit to the continuous street surface. The checks below cover the new extent, updated art, and player and vehicle behavior.

| Area | Verification |
| --- | --- |
| Expanded downtown | Walk and drive across the former district boundary, complete both existing driving loops, and verify that Exit 6 opens onto the main street surface. Record verified coverage and approximate street details separately. |
| Lenin Square and the Opera House | Match overhead and pedestrian-level reference views using corresponding camera positions and angles. Check the colonnade, wing junctions, dome pattern, all four quarters of the paving pattern, curbs, lamps, and flower bed boundaries. Attach captures to the local verification record. |
| Characters | Capture the base body and clothed model from the front, side, and back both at rest and mid-stride. Check the collar, shoulder, chest profile, hem, belt, and hairline as levels of detail switch. |
| Journeys and saves | Start the selected route in a browser, save while in transit, load the file on Windows, and disembark at the intended stop. For a new direction, check both termini and the drop-off point at the curb. |
| Laptops with integrated graphics | Record the GPU model, resolution, cold-start time, median frame time, and 95th-percentile frame time on the same walk and ride. Use the measurements to set detail levels for the next district. |

After downtown, expansion follows metropolitan transit corridors into Novosibirsk Oblast. Neighboring regions and multiplayer sessions for several dozen players belong to later stages.

[Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Changelog](CHANGELOG.md) · [0.4.1 gameplay verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313036546) · [0.4.0 gameplay verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46294484951) · [Production stages](docs/spec/08-production.md) · [0.2.0 gameplay verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46198438788).
