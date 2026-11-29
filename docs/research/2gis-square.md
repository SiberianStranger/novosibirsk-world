# Comparing Lenin Square buildings with local 2GIS data

Within the boundaries of the first game area in both local uploads 2GIS, 226 parts of buildings coincided. For the Opera House, the comparison confirms the similar plan form. The heights are presented in 3.3 m increments, so the suitability of these numbers for silhouette reconstruction has not been confirmed. A separate model of the Opera House has not been identified among the indexed models.

## Boundaries and composition

The rectangle P1 measuring 555 × 525 m was tested. In local coordinates it is X from −115 to 440 m and Z from −370 to 155 m. The origin of the EPSG:32644 grid has coordinates E 622 720 and N 6 099 712 m. Part of the building was included in the calculation if its intersection with rectangle had a positive area. 29 of the 226 parts cross the property line.

| Set | Parts in the entire file | Parts in P1 | Parts with height in P1 |
| --- | ---: | ---: | ---: |
| Regional GeoPackage for June 2026 | 605 314 | 226 | 222 |
| City GeoPackage for June 2026 | 176 664 | 226 | 222 |

All 226 records matched the source offset, the binary representation of the polygon, and the two height fields. Therefore, the coincidence of two files confirms the identity of their data on the site. For independent comparison, 68 contours from an open OpenStreetMap image were used. The combined area of the local parts is 56,948 m², the open contours are 59,684 m². Match 50,104 m². The intersection to union ratio is 75.3%. The number of parts in 2GIS depends on the detailing of the cases and does not indicate the number of individual houses. [Catalog 2GIS for Novosibirsk](https://info.2gis.ru/novosibirsk/products/download), [open source P1](https://api.openstreetmap.org/api/0.6/map?bbox=82.918,55.027,82.928,55.034), [OpenStreetMap attribution](https://www.openstreetmap.org/copyright).

222 pieces have height filled. Their 12 denominations cover the range from 3.3 to 79.2 m with a median of 9.9 m. All filled values are multiples of 3.3 m. 3.3–13.2 m accounts for 157 parts out of 222. Four fields are empty. There is no source of field measurements in the verified tables. The range characterizes the cartographic representation, and the number of denominations characterizes the height values, without inferring the types of houses or their number of storeys.

## Opera House and neighboring facades

Parts were selected for the building in which at least half of the area inside P1 falls within its open contour. IoU is equal to the area of intersection of two contours divided by the area of union. To assess stability, the calculation was repeated with selection thresholds of 25% and 75%. Confidence refers to the similarity of plan. It does not transfer to the façade, material, roof or height.

| Building and public ID | Parts | IoU | Fraction of open contour area at intersection | Plan Comparability |
| --- | ---: | ---: | ---: | --- |
| Opera House, Krasny Prospekt, 36, `way/25642973` | 20 | 92,3% | 95,4% | High. There are the same 20 parts on all three rapids. The centers of the contours diverge by 2.5 m. |
| City Hall, former Prombank, Krasny Prospekt, 34, `way/29160127` | 4 | 61,2% | 61,9% | Average. The four parts are almost entirely within the open contour, but occupy about three-fifths of its area. The centers diverge by 8.6 m. |
| Lenin House, chamber hall of the Philharmonic, Krasny Prospekt, 32, `way/25643039` | 6 | 64,9% | 71,8% | Average. At the 75% threshold, four parts remain and the IoU drops to 52.2%. |
| City Trade Building, Museum of Local Lore, Krasny Prospekt, 23, `way/25657749` | 1 | 73,3% | 73,7% | Average. The closed contour is almost entirely inside the open one; the difference relates mainly to the area covered. |

Parts of the Opera House have three height ratings in the range of 9.9–23.1 m. OpenStreetMap records 15 m as one field for the entire building. The mayor's office, in a publication about the history of the theater, cites the diameter of the dome structure as 60 m and the height as 35 m. This value refers to the structure of the dome. To mark the top above the paving, a certain zero mark is needed. At the City Hall, Lenin House and the trading building, the heights of the open stage are calculated according to the number of floors. Numerical similarity with some local denominations does not confirm the height of the façade. [Passport of the Opera House](https://archportal.nso.ru/upload/iblock/416/h9l7kipvxc5hnwts57ob62p70718guxq.pdf), [publication of the mayor's office about the dome](https://novo-sibirsk.ru/dep/major/news/122336/), [addresses of historical buildings](https://nsuada.ru/umu/rpd/2020-2021/07_04_01_2020_MagArh.plx/Sovremennaya-arhitektura.pdf).

## Detailed models and placement confirmation

The two XMLs each contain 19 placement groups and 28 parts. The groups and matrices match the set of files, and the identifiers of all 28 parts changed between January and June. Matrices and layer identifiers do not provide an absolute geographic point. There is no linking identifier in GeoPackage. The archive and the unpacked folder matched all 71 files. All 28 DAEs are read as XML, declare the Z-axis up and one map unit. They reference 19 existing texture files. In addition to DAE, there is a separate GLB with a valid header.

The names of the models indicate the puppet theater, the Red Torch, the train station and the SibGUTI campus. The exposed control points of these objects lie approximately 0.56, 0.62, 1.52 and 2.13 km from the nearest edge of P1, respectively. These are guidelines for future sites. If the group with the name "Spartak" refers to the stadium on Michurina, its point is approximately 0.65 km beyond the northern border. A group with the name “house of children’s creativity” may have different addresses, including the administrative address of the institution in the city hall building. A single such link is not enough to localize the model. Among the 19 groups there is no confirmed placement within P1. It was not possible to determine the groups of the Opera House and the monument based on the inventory. [Puppet Theater in OSM](https://www.openstreetmap.org/way/25643049), [“Red Torch” in OSM](https://www.openstreetmap.org/way/25643054), [OSM station point](https://www.openstreetmap.org/node/4008724786), [SibGUTI campus in OSM](https://www.openstreetmap.org/way/92333692), [address of DDT “Central”](https://ddtcentr.edusite.ru/sveden/common), [stadium](https://stadion54.ru/o-nas/kontakty).

For the P1 scene, open geometry defines the location of buildings. Silhouettes, facades and roofs require independent construction using approved architectural materials. Conditions 2GIS provide for a separate purchase of the supply of buildings. The composition of the fields, the rights to transform and distribute the game, as well as the rights to textures and models require agreement with the copyright holder. [Terms 2GIS](https://law.2gis.ru/licensing-agreement/), [licensed building unloading](https://docs.2gis.com/pro/data/built-in/buildings).

A reproducible audit and report with aggregates are located in `local/research/2gis-p1/`. The game world build does not use the results of this audit as input.
