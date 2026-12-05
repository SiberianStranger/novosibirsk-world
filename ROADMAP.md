# Siberian Kino roadmap

Version 0.5.6 extends the detailed city to Novosibirsk-Glavny, adds a walkable interchange and two metro stations, and updates flight, street movement and the passenger car fleet. The game retains managed pedestrian trips, continuous municipal route 34, the regional terrain and the 01К-02 approach to Kamen-na-Obi. [Version milestones and playable quality](knowledge/decisions/0005-release-milestones.md).

| Stage | Available today | Further work and verification |
| --- | --- | --- |
| P0. Foundation and specification | Fourteen chapters, a catalog of 100 landmarks, data sources, and acceptance criteria | Revisit the decisions and verification plan whenever scope changes |
| P1. Lenin Square | Start at the monument, walk to the Opera House and the metro, switch between two languages, and transfer saves between clients | Continue measuring geometry and checking street-level views on a target laptop |
| P2. City blocks | A drivable car, ambient traffic with signals, collision response, and an expanded central map | Two complete road loops passed in simulation. A browser test crosses cell boundaries. Extend measurements to more integrated GPUs |
| P3. Passenger journeys | Walk-up bus and metro boarding, live dispatch from mapped bus sections, stop shelters, passenger seating and an Atlas route layer | Extend verified timetables and services across the city and region |
| P4. Metropolitan corridors | Roads, terrain, water and building massing connect the city, Tolmachevo, Pashino, Krasnoobsk, Akademgorodok, Koltsovo, Berdsk and the northern bypass | Improve street-level detail, elevation control, lower road decks and integrated-GPU measurements |
| P5. Region | 43,443 terrain addresses cover the pinned oblast boundary and the Kamen access road. Six directed journeys from Kargat are verified | Add local landmarks, rail passenger services, broader seasonal and land-cover detail; evaluate neighboring regions separately |
| P6. Full release | Planned | Complete final journeys on both platforms and target laptops. Verify offline installation, updates, migrations, and rollback |

## Acceptance for 0.5.7

| Area | Candidate acceptance |
| --- | --- |
| VAZ models and driving | Inspect all nine model levels from multiple angles and repeat the calibration matrix on the production chassis profiles. Verify the recorded model in each of the three driver seats, ordinary E and P, takeover, contact and saved steering state. [Calibration](docs/research/vehicle-dynamics-057.md) · [Acceptance method](docs/research/vehicle-acceptance-057.md) · [Fleet](docs/research/zhiguli.md) |
| Mi-2 | Compare timed cyclic response, inspect both pilot windows, and repeat roof exit, airborne release, save restoration and native recovery in the ordinary client. The angular response and cockpit details include authored estimates. [Aircraft](docs/research/mi2.md) |
| Tram and traffic | Verify the complete route 13 stop sequence in both directions. Board, sit, crouch, save during a ride and leave through a regular open door. Replay busy approaches and report traffic movement alongside memory measurements. [January 2022 evidence](docs/research/novosibirsk-trams-2022.md) |
| City, waterfront and Ob crossings | Inspect street-level façades and the waterfront. Compare all-azimuth river views and moving road samples to the published build. Drive all three bridges in both directions, verify deck and shore support at different heights, and verify save restoration on the deck. [Centre façade evidence](assets/source/centre-frontages-057.md) · [Waterfront](docs/research/waterfront-057.md) · [Bridge profiles](docs/research/ob-bridges.md) · [Surface replay](docs/research/aerial-surfaces-057.md) |
| Two-client delivery | The exact candidate must pass both GIS circuits, all registered game browsers, paired frame profiling and the native Windows save round trip with the verified web payload. |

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
