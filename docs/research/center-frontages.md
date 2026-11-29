# Lenin Square perimeter survey

The comparison follows the view from the theatre across the monument, then around the square. It covers the buildings that form the near perimeter and the taller volumes that rise behind it. The existing June 2026 2GIS City GeoPackage was used to measure where the two map sources agree and where their representation of the building differs. Addresses, façade details and the playable profile were checked against public records, measured architectural plans, and street photography. The game uses local X/Z edge midpoints from its OpenStreetMap footprints so the façades attach to the same ground geometry as collision and map cells.

## Placement

Each row includes 2GIS parts with at least half their own area inside the corresponding OSM building. The footprint overlap divides the area covered by both sources by the area covered by either one. The centroid difference compares the center of the union of these parts with the center of the OSM polygon. It measures a difference between representations and does not establish a surveyed position error. Heights in the file are cartographic bins, often multiples of 3.3 m.

| Address and building | OpenStreetMap ID | Parts | Footprint overlap | Centroid difference | 2GIS height bins |
| --- | --- | ---: | ---: | ---: | --- |
| Krasny Prospekt 23, City Trading House | `way/25657749` | 1 | 73.30% | 3.25 m | 6.6 m |
| Krasny Prospekt 25, Business House | `relation/339464` | 8 | 74.48% | 3.30 m | 3.3, 9.9, 13.2 m |
| Krasny Prospekt 27, State Bank | `way/77790917` | 3 | 85.67% | 1.12 m | 9.9, 13.2 m |
| Krasny Prospekt 29, Oblpotrebsoyuz | `way/29110441` | 5 | 67.43% | 3.94 m | 3.3, 13.2 m |
| Krasny Prospekt 32, Lenin House | `way/25643039` | 6 | 64.94% | 2.19 m | 9.9, 13.2, 16.5 m |
| Krasny Prospekt 34, City Hall | `way/29160127` | 4 | 61.16% | 8.61 m | 6.6, 19.8 m |
| Krasny Prospekt 38, Architecture University | `way/29110443` | 4 | 86.24% | 0.85 m | 16.5 m |
| Krasny Prospekt 17A, St Nicholas Chapel | `way/25657846` | 1 | 41.28% | 1.32 m | Missing |

The primary hall block of the State Bank measures 56 × 22 m in the 1980 architectural passport. The corresponding OSM frontage and side span 57.10 × 22.27 m. The 2GIS centroid difference of 1.12 m is consistent with retaining that placement. At City Hall the four selected parts cover 61.92% of the open footprint. This comparison does not justify moving the building 8.61 m. The open outline describes a larger composition with rear returns. The visible front has been anchored at the existing avenue edge. The Trading House has its own architectural survey and model. [State Bank passport, section VII and plans](https://archportal.nso.ru/upload/iblock/321/kj33xy999egn2kl92ou5m69ft8gg6xhl.pdf) · [City Hall heritage register order](https://pravo.ppt.ru/prikaz/minkultury/n-353-141000) · [Trading House survey](../../assets/source/trade-house.md)

## Exterior profile

The values below are model heights above the prototype paving. The previous values come from the prior exterior mesh for the Bank, City Hall and Lenin House and from the generic map-based render for the other buildings. Public sources establish the shape and relative heights. The remaining metric values and sRGB materials are scene estimates.

| Building | Prior model | Current profile | Evidence for the change |
| --- | ---: | ---: | --- |
| State Bank | 15.2 m | 22.5 m, including 2.4 m of attic | The gray upper wall and 7.2 m rust base gave way to full-height terracotta. Three main levels and attic slits follow the passport. Its 56 m reference length and a near-frontal aerial photograph give an approximate visible height of 22.56 m. [1980 passport](https://archportal.nso.ru/upload/iblock/321/kj33xy999egn2kl92ou5m69ft8gg6xhl.pdf) · [2011 view by Imdestroy](https://commons.wikimedia.org/wiki/File:ГосбанкIMG_0575.jpg) · [Bank of Russia](https://cbr.ru/press/regevent/?id=69839) |
| Business House | 12.8 m | 16.4 m, four storeys, plus the open sign frame | The 39.04 m square-facing and 64.31 m Lenin Street fronts belong to a four-storey perimeter with tall shopfront glazing and a courtyard. [City visitor bureau](https://www.welcome-novosibirsk.ru/articles/dostoprimechatelnosti/revushchie-dvadtsatye-kak-novosibirsk-obrel-svoe-litso/) · [OpenStreetMap](https://www.openstreetmap.org/relation/339464) |
| Oblpotrebsoyuz | 9.6 m | 12.4 m, three storeys | The east front, return toward the square and high attic establish the northwestern corner. [City visitor bureau](https://welcome-novosibirsk.ru/articles/acts/krasnaya-liniya-novosibirska/) · [2018 street photograph](https://commons.wikimedia.org/wiki/File:Oblpotrebsoyuz_Building,_Novosibirsk_001.jpg) |
| Architecture University | 16 m | 19.8 m, five storeys | The 37.29 m south front forms the north side of the square. The prominent pilasters and attic belong above the rusticated ground floor and west frontage. [University address](https://nsuada.ru/sveden/) · [Regional archive, p. 141](https://archportal.nso.ru/upload/iblock/b7f/b7f10745b710c765dd56f9867f95b450.pdf) · [2016 photograph](https://commons.wikimedia.org/wiki/File:Здание_госучреждений,_Новосибирск_004.jpg) |
| City Hall | 21.4 m, six even window rows | 24.8 m, five rows with a 3.4 m attic | The avenue front has five visible window levels beneath a deep cornice and tall paneled attic. The 2025 paired photo also distinguishes the rear addition. [Ministry of Culture order](https://pravo.ppt.ru/prikaz/minkultury/n-353-141000) · [2025 view by Vyacheslav Bukharov](https://commons.wikimedia.org/wiki/File:Krasny_Avenue_34,_Novosibirsk_(May_2025).jpg) |
| Lenin House | 16 m, uniform upper edge | 12.9 m wings, 16 m central hall, 17.12 m pediment peak and 17.66 m finials | Six Doric columns stand between two solid projecting blocks. The central attic rises above the lower wings. [Municipal architectural description](https://www.novo-sibirsk.ru/about/for-visitors/attractions/764/) · [Paired 2025 view](https://commons.wikimedia.org/wiki/File:Krasny_Avenue_34,_Novosibirsk_(May_2025).jpg) |
| Rostelecom | 28.8 m, estimated from nine OSM levels | 35 m main roof, seven storeys | The cladding contractor's photo report identifies seven storeys. The nearly frontal panel shows a level main parapet and two narrow antennas, and the oblique view shows a lower adjacent volume. The mapped 77.10 m north edge spans about 179 px in the frontal panel and the wall stands about 80–82 px high, giving a model estimate near 35 m. [Contractor's report and photographs](https://www.kraspan.ru/company/news/Proekty/Obekty-zavershennogo-stroitelstva-provedena-fotosessiya-administrativno-tekhnicheskogo-zdaniya-OAO-R/) |

For the State Bank estimate, the four corners of its main front in the 960 × 640 preview were approximately (177, 267), (371, 256), (371, 336) and (176, 346), clockwise from the upper left. The photograph metadata gives a 70 mm lens and a Canon EOS 5D body. A pinhole fit used a centered image and 36 mm sensor width. The norm ratio of the two rectified edge vectors, multiplied by the 56 m reference width, gives 22.56 m. Roof and base picks are approximate, and the stair bay and attic project out of the main plane. [Photograph and EXIF](https://commons.wikimedia.org/wiki/File:ГосбанкIMG_0575.jpg)

The northern apartment frontage at Ordzhonikidze 27 (`way/29187533`) is 99.47 m wide. The municipal property order confirms nine storeys. The attached Ordzhonikidze 25 frontage (`way/54046017`) is based on the nine-storey OSM record, including a short continuation with an inferred material match. The north face of Deputatskaya 38 (`way/54046020`) spans 82.44 m. The taller building behind the State Bank is Rostelecom's administrative and technical building at Ordzhonikidze 18 (`way/61733444`). Its façade contractor documents composite panels and porcelain cladding. The older west-facing aerial photograph shows the pre-renovation tan facade. The owner's 2022 Metro Exit view shows the newer blue silhouette. [Municipal order 8770-r, p. 22](https://novo-sibirsk.ru/upload/iblock/8cd/docs_byulleten_39_ot_20_maya_2008_goda_file_039_2008.pdf#page=22) · [Municipal property register](https://www.novo-sibirsk.ru/upload/land/inf_mun_sobstv_01022026.pdf) · [Cladding contractor](https://www.kraspan.ru/objects/administrativno-tekhnicheskoe-zdanie-oao-rostelekom-g-novosibirsk/)

The 2018 on-site color survey photographed the Lenin Square circuit from one point and checked representative façades against NCS samples. It distinguishes the warm light of the opera, the Bank's terracotta, the darker neutral of City Hall, the warmer gray of the northern residence, and the blue cladding of Ordzhonikidze 18. These guide the relative material tones under the summer lighting. The saved Yandex views supplied the placement and appearance checks for the Bank, Business House and telecommunications building. Tree cover and incomplete image detail obscure the north-side residential facade in the saved north-edge view. No photograph from the private research collection is part of the public world. [Balandin Readings, vol. XIII, p. 26](https://www.spsl.nsc.ru/FullText/konfe/%D0%91%D0%A7_2018_%D0%A2%D0%BE%D0%BC%2013.pdf#page=26) · [Saved panorama inventory](panorama-check.md)

## What the downloaded release contains

The city GeoPackage has one `building_parts` table in EPSG:32644. The June 255.78.0 installer also contains a separate `Data_Novosibirsk.dgdat`. Its embedded map-layer catalogue explicitly lists the following structures. The audit reads the catalogue metadata and does not extract the listed feature records.

| Layer | Declared structure |
| --- | --- |
| `UMLRHOUS` / `UMLRULIC` | Building parts, address points and street centerlines |
| `UMLROSTP` | Point layers for bus, tram, water, cable car and railway stops, plus red and green metro platforms |
| `UMLRMTRE` | Metro exits as points of interest with text |
| `Ветки метро` | Red and green metro line geometry |
| `UMLRZVEN` | Line layers for rail, tram, water and cable transport |

The catalogue establishes the presence of map-side transport geometry. Rider-facing route numbers, ordered stop itineraries, timetables and service calendars have not been established from it. P3 transit retains its separately documented sources. The City GeoPackage and raw catalogue are independent local reference inputs. The public 54-cell GIS package and the exterior coordinates use the existing OSM origin and polygons. [P3 transit sources](../../data/derived/p3-transit.md) · [2GIS building data documentation](https://docs.2gis.com/pro/data/built-in/buildings) · [2GIS licence terms](https://law.2gis.ru/licensing-agreement/)

## Reproduce the local audit

Run `tools/geo/center-reconcile.py` with Python 3.11 or later and Shapely 2. The required argument is the June city GeoPackage. The optional `--dgdat` argument adds the local transport catalogue from release 255.78.0. The script uses the published P2 manifest and reports aggregate footprint statistics, source metadata and the cell count. The expected city GeoPackage SHA-256 is `f0399ece891257cdaff53b3a3fadd79e8fe7b6b484d71d828594a015409d10a7`. [Audit script](../../tools/geo/center-reconcile.py) · [Runtime profile data](../../packages/world/center-frontages.ts)

A geometric check against the 54-cell scene matched all 21 façade anchors to distinct edges within 8 mm of their OSM midpoints. The Three.js CPU-side geometry check constructed all ten perimeter meshes from that data and checked their bounds. Measured maximum heights include the Bank stair wall at 22.95 m, City Hall at 24.92 m, the Business House sign frame at 18.16 m and the Rostelecom parapet at 35.12 m. The appearance of the lit scene is assessed separately from the player's camera.
