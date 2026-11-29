# Central streets from the railway station to Aura

The current surface connects the central blocks to Novosibirsk-Glavny, the State Circus, Central Market and Aura through OpenStreetMap roads and sidewalks. The atlas marks the exterior approach of each building. The rectangle is 7.86 km² with 120 cells. The four extension packages increase the bootstrap from 54 to 58 cell-file requests, with the original cap of four in flight. The map still loads its district transactionally, including the collision and road data. [Data manifest](../../data/derived/p2-world.md)

## Street continuity

The directed road graph gives a 5,506.39 m reference route from Sovetskaya and Ordzhonikidze through the four destinations in order. Road anchors lie on public roads near the pedestrian approaches. The player can use the same connected surface between cells.

| Section | Length | Road anchors and streets |
| --- | ---: | --- |
| Central start to Novosibirsk-Glavny | 1,270.67 m | Vokzalnaya Magistral and Lenina Street |
| Station to State Circus | 1,017.79 m | Lenina, Chelyuskintsev, Lunin Square and Narymskaya |
| Circus to Central Market | 1,294.87 m | Narymskaya, Lunin Square, Chelyuskintsev, Sovetskaya and Krylova |
| Market to Aura | 1,923.06 m | Krylova, Semyi Shamshinykh and Voennaya |

The GIS checks cover the 170-edge route, cell seams and legal road connectivity. Fixed-step game checks use portable saves at the four public exterior approaches and walk on the mapped sidewalks. A separate step drives over the former west edge on Vokzalnaya Magistral. These checks sample the same collision and vehicle rules as play. Station interiors, platform elevations, the complete journey under player control and a rendered street comparison still need their own verification.

## Footprints and heights

The local June 2026 city GeoPackage, SHA-256 `f0399ece891257cdaff53b3a3fadd79e8fe7b6b484d71d828594a015409d10a7`, has a `building_parts` layer in EPSG:32644. For each landmark, select parts whose area overlaps the OpenStreetMap footprint by at least half. Compare the union of those parts with the whole OpenStreetMap outline, using intersection divided by union. The shipped geometry and heights come from OpenStreetMap tags or documented level estimates. The closed geometry stays local. [2GIS data model](https://docs.2gis.com/pro/data/built-in/buildings)

| Landmark | Public footprint | Parts | Overlap | Centroid difference | Local height values | Game base mass |
| --- | --- | ---: | ---: | ---: | --- | --- |
| Novosibirsk-Glavny | `way/25643412` | 3 | 72.64% | 6.80 m | 13.2 and 19.8 m | 19.2 m from OSM levels, additional mapped parts up to 28.8 m |
| State Circus | `way/25643426` | 20 | 80.62% | 2.80 m | 6.6 m | 12.8 m from OSM levels |
| Central Market | `relation/3848544` | 20 | 89.01% | 5.80 m | 3.3, 6.6 and 9.9 m | 3.2 m from OSM levels |
| Aura | `way/79524744` | 5 | 82.93% | 9.85 m | 13.2 m | 30.0 m from the mapped height |

Differences are largest where a source describes several roof levels or stores a nominal height for a wide footprint. The street photos show the station's turquoise facade and stepped mass, the circus's projecting dark roof, and a sheltered market approach with steps. The market interior shows a ribbed roof structure. Aura's aerial photo shows the large glazed entry bay, orange facade panels and the plaza axis. These observations support a future modelling pass. The playable volume uses the mapped outlines and heights above. [Station, A.Savin, Free Art License](https://commons.wikimedia.org/wiki/File:Novosibirsk_Glavny_Station_07-2016_img1.jpg) · [Circus, A.Savin, Free Art License](https://commons.wikimedia.org/wiki/File:Novosibirsk_State_Circus_07-2016.jpg) · [Market approach, К.Артём.1, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Central_Market,_Novosibirsk_5.jpg) · [Market interior, К.Артём.1, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Central_Market,_Novosibirsk_2.jpg) · [Aura from above, Aura account2020, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Aura_Mall,_Novosibirsk_DJI_0027%2B.jpg)

The local reconciliation can be reproduced without exporting the GeoPackage geometry.

```powershell
python tools/geo/center-reconcile.py 'C:/!Claude/2GIS-Novosibirsk/2GIS-Novosibirsk-city-buildings-2026-06.gpkg' --target way/25643412 --target way/25643426 --target relation/3848544 --target way/79524744
```

## Next corridors

The mapped Rechnoi Vokzal point `[1238.51,2205.62]` lies about 1.44 km south of the current edge and close to its east boundary. A useful waterfront extension needs both the embankment and the graded street, pedestrian and rail approaches. Extending the flat reference plane alone would give the wrong access geometry. Kalinina Square lies about 1.7 km north of the present edge. Krasny Prospekt through Gagarinskaya offers a connected alignment for its next road audit. These two corridors remain outside the current playable extent. [Mikhailovskaya Embankment, city record](https://novo-sibirsk.ru/dep/info/news/42742/) · [City transport approach references](https://novo-sibirsk.ru/upload/iblock/5e7/Proekt-kontsessionnogo-soglasheniya-s-prilozheniyami.pdf)
