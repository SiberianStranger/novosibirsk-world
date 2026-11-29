# Right bank between Fabrichnaya Street and Gorodskoye Nachalo Park

Twelve cells add 0.79 km² of the urban strip between the railway and the Ob. Fabrichnaya Street now connects the central street grid to the waterfront in both directions. Its two mapped one-way carriageways, `way/94932991` and `way/94933023`, run through the former southern edge. The added area also covers Pristansky Lane, the river port and the western part of Gorodskoye Nachalo Park. The Atlas marks the Krasny Prospekt sidewalk outside Alexander Nevsky Cathedral and a park path near the Alexander III monument. The city identifies the monument and the preserved railway bridge span as features of the park. [Municipal park guide](https://novo-sibirsk.ru/about/for-visitors/attractions/792/) · [Novosibirsk River Port](https://www.nrp54.ru/)

The new OpenStreetMap snapshot agrees with the pinned source records in the overlaps. The 259-cell map retains all 247 previous cell IDs, all 2,909 prior portal pairs, all 18,844 prior directed edges, and the original spawn, starter car, transit exit, eight destination positions and routing fixtures. The same package URLs deliver 110,377 additional startup bytes. Existing building geometry and height fields compare equal by ID. The importer records 383 existing OSM parts with `part: true`. The open river outside mapped bridge lanes and paths stays impassable. [Input hashes and delivery](../../data/derived/p2-world.md)

## Continuous traffic at the expanded boundary

The larger playable mask moved the former Viktor Vashchuk Passage entrance inside the district. The directed road search had reached its former 2,500-state ceiling with more edges still queued. Searching the connected graph reaches an incoming portal near `[1286.65, 10.30]` and keeps the mapped route along Maksima Gorkogo Street. Linking segments carry traffic without adding signal sites. The route test checks that all six lanes start and finish outside the playable mask and that all 43 cars continue to circulate. [Traffic routing](../../packages/simulation/city-traffic.ts) · [Traffic checks](../../tests/routes/driving.test.ts)

At the north portal, two lanes converge onto one-way way `29276716` beside the turn onto way `1078422677`. A car reserves the shared bend until it clears the matching section on its path. At the two confirmed central crosswalks, people wait for a clear link before stepping from the curb, and an occupied crosswalk holds conflicting vehicles at the stop line. With both changes, all 16 northbound cars passed the chapel and all 43 cars crossed an outer portal and re-entered. [Full route and browser verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313036546)

## Footprints and heights

The June 2026 city GeoPackage comparison used EPSG:32644 and selected each 2GIS part when at least half its footprint fell inside the named OSM footprint. The overlap column reports the area shared by the OSM footprint and the selected parts divided by their combined area. The 2GIS heights are nominal part heights. The public map uses the pinned OSM geometries and the estimated heights shown below. [2GIS building data documentation](https://docs.2gis.com/pro/data/built-in/buildings)

| Building | OSM ID | Matched parts | Overlap | 2GIS nominal heights | Game height |
| --- | --- | ---: | ---: | --- | ---: |
| Alexander Nevsky Cathedral | `way/29412252` | 3 | 54.84% | 9.9 m, 13.2 m | 12.8 m |
| River Fleet House | `way/50127030` | 10 | 70.42% | 3.3 m, 16.5 m, 19.8 m | 19.2 m |
| Romanov House Real School | `way/34869324` | 6 | 75.70% | 13.2 m | 12.8 m |
| John the Baptist Chapel | `way/144565888` | 3 | 66.28% | 3.3 m | 3.2 m |
| Melnitsa shopping and exhibition centre | `way/52250770` | 9 | 68.93% | 6.6 m, 23.1 m | 8.0 m |
| Novosibirsk River Port | `way/52250837` | 2 | 80.78% | 9.9 m | 9.6 m |
| Novosibirsk Pasta Factory | `way/94933016` | 0 | unavailable | unavailable | 9.6 m |
| Lemana Pro | `way/309900142` | 7 | 82.17% | 6.6 m | 9.0 m |

## Street evidence

The 2021 image taken at 55.019972° N, 82.923000° E, heading 210°, shows the cathedral's red brick, concentric cornices, arched drum and gold central dome. A smaller gold roof appears behind the main mass. The 2013 camera on the Sovetskaya side at 55.020095° N, 82.922469° E shows the stepped approach, brick gateway arch and iron gates. These views establish street-facing features. Camera height and the measured height of the dome remain unknown. The image catalogued as an overhead view looks up at the drum from the ground, so it cannot support footprint measurement. [2021 Krasny Prospekt view, Ludvig14, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Novosibirsk_KrasnyPr1a_012_7334.jpg) · [2013 Sovetskaya view, Marina Khalyova, CC BY-SA 3.0](https://commons.wikimedia.org/wiki/File:Собор_Александра_Невского_со_стороны_ул._Советской_%281%29.jpg) · [Cathedral heritage register](https://edh.psk-mp.ru/public/objects/object7858.html)

The fixed-step runtime test restores portable saves at the two new Atlas markers, walks their mapped paths, and drives a starter car across the former boundary along Fabrichnaya Street. It also rechecks the earlier Krasny Prospekt connector. The data verifier checks both complete directed carriageways and 3,011 paired portals. The shoreline and street connectivity have map evidence. The rail embankment, underpasses, stair risers and bridge deck elevations remain flat approximations in the current terrain model.
