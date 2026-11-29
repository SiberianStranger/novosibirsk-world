# World and fidelity

Revision 0.1 dated November 28, 2026. Technical specifications for approval. The player goes out to Lenin Square on a summer day, sees the monument and the Opera House, can walk around the theater, get into a car, drive to another area, or take the metro. This episode connects geography, human scale, transportation, and loading budgets. It will be shown in a regular browser and in the installed application.

## Player-facing requirements

The final product represents modern Novosibirsk with its suburbs on a 1:1 scale. One meter of movement corresponds to one meter of terrain. Street directions, the order of intersections, river sides, parks, squares, recognizable buildings and real distances are saved on both clients. A pedestrian is able to walk continuously from one area to another. Going to the subway and boarding a vehicle can hide the loading, but the player’s position after exiting must correspond to the real exit or stop.

MVP shows the city in summer. In the full game, spring, summer, autumn and winter follow each other as game time progresses. The player can return to the same place after several months of play and see how the trees and roads, the clothes of passersby and the available rides have changed. The pace of the game year will have to be selected in the prototype. The date of the original geography and the date of the game calendar are stored separately: the onset of winter does not rebuild buildings according to a different edition of the map.

We are designing the first release as a single-player game. The word “online” means launching a browser client from a GitHub Pages link. The world simulation runs during the player's session. Everyday trips, walking, changing vehicles and exploring areas make up the main game loop. Input, simulation, and state boundaries envision a future server session for several dozen players. A live multiplayer service is planned for a separate future phase. The story campaign and combat mechanics will require a separate task from the owner.

The languages of the interface and game tips are Russian and English. For a new profile, Russian is always selected, including launching on a computer with an English locale. Inscriptions in the urban environment preserve the appearance of the object. The English name or transliteration appears in the place card and search. In summer, scaffolding, fences and detours remain visible and are confirmed for the selected date.

## City reference date and source provenance

The proposed benchmark for the first edition is August 31, 2026. For a photograph, the shooting date is stored, for a map - the data date and version number, for a schedule - an action calendar. The publication date of the news may differ from the opening day of the facility. Open set resolution and observation time are independent. The more important the object is for recognition, the stricter the requirements for both.

Urban renewal is carried out according to an application with a list of changed areas. For example, a metro station is added according to the day passenger traffic begins. Repainting of the façade is based on a dated photograph. If there is no source in summer, the closest-in-time marked geometry is allowed. The status “verified for the summer” is possible only with supporting evidence. The late OSM snapshot is saved separately and checked for changes after August. The September construction plan in itself does not change the summer city.

## World boundary and verification routes

After metropolitan area, it is planned to gradually develop the entire Novosibirsk Oblast, and subsequently the neighboring regions of Siberia. Their delivery criteria are described in the map expansion chapter. The working collection area for the first metropolitan data export is a rectangle 82.40–83.40° E and 54.60–55.40° N This is a suggestion for selecting sources. The supply boundary consists of polygons and road strips. For the entire Ob Sea with both shores, a separate reservoir polygon with a coastal strip and islands along the hydrographic layer is added. Its limits extend from the dam of the Novosibirsk hydroelectric power station to the upstream limit of the reservoir's backwater at Kamen-na-Obi in the Altai Territory. At each shore, describe accessible paths along the water and gaps in natural passage. [Rosvodresursy](https://voda.gov.ru/reservoirs/7276/). The northern bypass is included along the entire length with adjoining areas. If an element extends beyond the working rectangle, the collection area expands. A basic 2 km buffer around the water body, external roads and settlement boundaries is checked for visibility from heights and continuity of path. Further drawing of the horizon is calculated separately.

| Zone | Mandatory content | Trip or view to check |
| --- | --- | --- |
| Right Bank and Center | City grid, Lenin Square, station, embankment, residential areas | From the monument on foot to the metro entrance, by car to the station square |
| Left bank | Marx Square, residential and industrial development, crossings | Cross the Ob along the existing road bridge, return by a different route |
| Ob and Tolmachevo | The city of Ob, the entire stretch between the two built-up areas, fields, forest belts, garages, airport station area | Novosibirsk-Glavny Station - public arrival area at the airport |
| Southern corridor | Krasnoobsk and VASKHNIL, southern development, Akademgorodok, Seyatel, Berdsk | Two independent paths to Akademgorodok, a trip to Berdsk without changing scale |
| Koltsovo and the space between settlements | Residential areas, buildings visible from the street, forest, stops and access roads | Drive in both directions, check the actual connection on the map |
| Pashino and northern bypass | All of Pashino, suburbs, interchanges, northern crossing, open fields | Follow the bypass from the western junction to the eastern junction and turn into Pashino |
| Reservoir | The entire water area, islands, both shores, Berdsk Bay, beach-forest transitions and dachas | Check the northern, middle and southern sections of both banks, including those outside the city limits |

The area between the airport and the city is filled with continuous land use. A single highway model with empty space on both sides will fail acceptance. At the outer edge of the game, the map pre-marks the end of the available path. The primary route between any two of these zones never crosses such a boundary.

## What is considered accurate

| Layer | Verification against an independent standard | Proposed limit |
| --- | --- | --- |
| Anchor points | Distance in plan to the control point on the square, at the ground crossing, at the metro exit | 95th percentile up to 2 m in the central control area and up to 5 m on the remaining streets tested |
| Road network | Check the graph of directions and levels with an independent diagram, measure the length of the trip | All mandatory turns and crossings, length error up to 3% on routes over 2 km |
| Typical buildings | Based on the sample, compare the intersection and union of building footprints, check the entrance from the street | Area ratio from 0.80 in 90% of tested buildings with a reliable independent contour |
| Objects of the landmark catalog | Dimension, height, silhouette from control views, main axes and elements | Plan up to 2 m, confirmed height up to the greater of 1 m or 3%, projection control according to the architecture chapter |
| Coasts and relief | Compare date and water level, check open ground profiles | Separate protocols for coasts and heights. Prohibition on declaring meter accuracy for one raster with a resolution of 30 m |

To evaluate reference points, take at least 30 per control urban area, for mass buildings - at least 50 per building class in at least three spaced blocks. Indicate the proportion of those included in the sample and the proportion with an independent standard. Below 70% of suitable standards for the sample, publish a partial assessment; do not declare numerical tolerances for the untested zone. The numbers in the table set the development goal. Each measurement stores the error of the original source and the shooting conditions. A match with the map from which the model is built verifies data transfer, but is not sufficient for independent acceptance. In the report for the area, show the number of objects verified, the proportion with unknown height and places for which there is no second source. An enclosed yard may have a proven outline and proposed interior layout. It is allowed to complete the façade from above according to the standard family with the explicit status of “approximation”.

## Lenin Square as the first section

The spawn point lies on the accessible paving next to the monument, outside the roadway, flower beds and pedestal geometry. Record longitude, latitude, surface elevation, first sight direction, map version, and nearest sidewalk ID. When placing on the plan, select a point based on open geometry and two allowed street views. The coordinates of the central point of the city or the station of the same name are not suitable as a replacement.

In the first frame, the player can see the scale of the monument, the area and the identifiable silhouette of the Opera House. A group of sculptures, steps, a theater facade and road markings are compared with different photographs. The second frame is shot in the opposite direction. The third captures the approach to the metro. The examiner records the same focal length, height, and camera angle. Using a fresh profile, complete 20 appearances, check the character's capsule support, camera location, and the ability to walk to each of the first three landmarks.

## Acceptance criteria for the full territory

For each sector, the release stores the layer presence mask, the density of the original observations, the number of unfinished buildings in the hundreds, and the results of control trips. A filled view square does not indicate road or pedestrian navigation readiness. A sector is accepted when a mandatory route is passable, major objects have independent cards, the base terrain is continuous, and there is a recent trip record for both platforms.

Publication of the first city blocks is allowed with an explicit stage name and a visible coverage boundary. Final acceptance of an metropolitan area requires complete basic geography in the browser, all 100 accepted landmark records and the functionality of the metro and ground transport. If the technologies do not fit into the scope of Pages, the engineer returns measurements and options to the owner. You cannot independently reduce the declared territory.
