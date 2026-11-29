# Krasny Prospekt to Kalinina Square

The north strip adds 63 cells around the Krasny Prospekt corridor, reaching Gagarinskaya and the Kalinina Square roundabout. The full connected map now has 241 cells and covers 15.79 km². All 178 earlier cells, 2,133 portal IDs and 12,656 directed road edges are preserved. One inherited portal shifts 2 cm along its seam when the longer source segment replaces a clipped segment. The complete route to Rechnoy Vokzal is identical to the south revision.

The atlas places a surface marker at `node/1495646346`, 2.73 m from the mapped Gagarinskaya exit 4 node `368183730`. A second marker selects `node/672744856` on the sidewalk east of the Kalinina roundabout. The municipal transport inventory identifies exterior approaches at Krasny Prospekt 88 and 186. The new markers identify street-level destinations. The metro simulation retains its previous service. [Municipal transport inventory](https://novo-sibirsk.ru/upload/iblock/584/Konkursnaya-dokumentatsiya-s-prilozheniyami.pdf) · [Gagarinskaya approach](https://www.openstreetmap.org/node/368183730) · [Kalinina roundabout](https://www.openstreetmap.org/way/309970150)

The verified northbound reference route runs 3,369.97 m from Sovetskaya and Ordzhonikidze via Dostoevskogo and Krasny Prospekt. It takes 2,302.25 m to reach the Gagarinskaya road anchor and another 1,067.72 m to reach the eastern section of the Kalinina roundabout. There are 81 directed edges and 16 distinct cells. This route starts in the central blocks independently of the southern road route. The simulator verifies portable saves and pedestrian movement at both new markers and drives over the former northern edge on Krasny Prospekt.

## Buildings and public references

The local city data available for the comparison is the June 2026 GeoPackage. The archive inventory includes January and June map packages, alongside the June GeoPackage. An April building-height dataset was not available for this check. Heights below use the identified June source, and the game continues to publish OpenStreetMap geometry and its documented height logic. The footprint overlap is the area of intersection divided by the area of union after selecting 2GIS parts with at least half their area inside the mapped OSM footprint. [2GIS source documentation](https://docs.2gis.com/pro/data/built-in/buildings)

| Reference building | OpenStreetMap ID | Parts | Footprint overlap | June 2GIS nominal heights | Game base height |
| --- | --- | ---: | ---: | --- | ---: |
| Gagarinskaya west frontage | `way/51818420` | 1 | 68.87% | 16.5 m | 16.0 m |
| Okean retail block | `way/289856720` | 3 | 57.49% | 6.6 m | 6.4 m |
| Royal Park | `way/59686938` | 5 | 81.15% | 9.9 m | 12.8 m |
| Book building at Kalinina | `way/53163510` | 5 | 67.45% | 3.3 and 36.3 m | 35.2 m |
| Kalina Centre | `way/52892787` | 6 | 62.99% | 13.2 m | 16.0 m |
| Curved western frontage | `way/50802370` | 4 | 67.53% | 3.3 and 23.1 m | 22.4 m |

The licensed entrance photograph shows the roofed descent into Gagarinskaya. Photos at Kalinina show the broad superblock forms and the low shop fronts along the square. The Royal Park street view records the glazed frontage and open pavement. These establish visual context for the current building masses. The photos do not supply measured heights or verify an April construction state. [Gagarinskaya entrance, CC BY-SA 3.0](https://commons.wikimedia.org/wiki/File:Вход_в_метро_ст._Гагаринская.jpg) · [Book building at Kalinina, CC BY-SA 3.0](https://commons.wikimedia.org/wiki/File:Площадь_Калинина-Дом-книжка.JPG) · [Kalinina low frontage, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Kalinin_Square,_Novosibirsk_06.jpg) · [Royal Park frontage, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:ТРЦ_Ройял_Парк,_Новосибирск.jpg)

The 39 fixed-step tests and the GIS seam, route and station checks passed. Rendering and visual acceptance on the target GPU remain separate. The new storefronts and tower still use procedural materials and simple exterior volumes.
