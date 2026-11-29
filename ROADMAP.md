# Siberian Kino roadmap

Version 0.4.1 covers 16.97 km² in 259 connected cells. The central district reaches the main railway station, Kalinina Square and the Ob embankment. The right-bank routes reach the river port and Gorodskoye Nachalo Park. The playable bus and metro routes operate in one direction. The full game is planned at 1:1 scale with a wider territory and a four-season cycle.

| Stage | Available today | Further work and verification |
| --- | --- | --- |
| P0. Foundation and specification | Fourteen chapters, a catalog of 100 landmarks, data sources, and acceptance criteria | Revisit the decisions and verification plan whenever scope changes |
| P1. Lenin Square | Start at the monument, walk to the Opera House and the metro, switch between two languages, and transfer saves between clients | Continue measuring geometry and checking street-level views on a target laptop |
| P2. City blocks | A drivable car, ambient traffic with signals, collision response, and an expanded central map | Two complete road loops passed in simulation. A browser test crosses cell boundaries. Extend measurements to more integrated GPUs |
| P3. First passenger journeys | Bus No. 8 from the Lenin House to the Mayakovsky Cinema, and the metro from Lenin Square to Krasny Prospekt with a street exit | Refine interiors, timetables, and return services. Transferring a save mid-journey was checked in Chromium for both journeys |
| P4. Metropolitan corridors | Connected streets reach Rechnoy Vokzal, Mikhailovskaya Embankment, Gagarinskaya and Kalinina Square | Connect the central district to Tolmachevo, Krasnoobsk, Akademgorodok, Berdsk, Koltsovo, Pashino, and the northern bypass. Check route continuity and the cost per square kilometer |
| P5. Full territory and annual cycle | Planned | Verify the agreed territory and both shores of the reservoir, 100 models, all confirmed passenger options, and the transition through all four seasons |
| P6. Full release | Planned | Complete final journeys on both platforms and target laptops. Verify offline installation, updates, migrations, and rollback |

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
