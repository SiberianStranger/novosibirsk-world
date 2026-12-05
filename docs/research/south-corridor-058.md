# Southern corridor and NSU campus

## Building evidence

The OSM aggregate for the 2015 NSU block, relation 6836799, assigned its 44.8 m maximum height to the entire outline in the regional renderer. Its bounding surfaces obscured the wings and the dome, even though the regional payload includes their individual footprints. The render path now uses the individual volumes. The OSM geometry retains the courtyard, wall lines and access paths. The separately mapped old campus aggregate, way 463266521, similarly yields its render footprint to the lower teaching, classroom and laboratory parts.

| View | Source and measured features | Confidence |
| --- | --- | --- |
| Rectorate facing University Avenue | Kraspan portfolio, p. 22, 2016, frontal image at 1600 by 1200 px. Visible bounding frame x=124..619 px and y=381..1100 px. Upper glass x=288..455 px at y=551..675 px, lower glass x=248..504 px at y=750..1097 px. The belt has four 28 px openings with centers x=287, 347, 405 and 467 px. The attic has four small openings at x=311, 352, 390 and 432 px. The entrance copy is confined to the projecting canopy. | Front counts and coordinates are transcribed from the image. The 24.2 m façade and 35.2 m shoulders use the mapped footprints and estimated height. Depth, frame thickness and reflections are modeled. |
| Rectorate side and dome | Kraspan oblique image, p. 22. The two large curtain-wall fields are separated by a masonry band with small openings. Slava Stepanov's 2020 photo 19 gives the cupola, raised gallery, stepped roof and open courtyard. OSM parts 474129853 and 474129857 ground tower position and roof diameter. | Distinct projected fields and cupola are identified. Pane counts on oblique sides, at the upper gallery and behind ground vegetation remain estimates. |
| Old main building, Pirogova 2 | Stepanov photo 21 shows a flat projecting cornice, four vertical rows, paired sashes and narrow tile piers. The broad entry apron and large trees remain on the regional site. | Visible frontage rhythm and four rows are supported. Obscured end bays and unphotographed rear window patterns remain estimates. |
| Student town | Stepanov photo 22 shows the nine-storey blue and cream blocks by the north approach. Existing named OSM dorm footprints distinguish these from number 4 through 7 farther along the street. A 1978 local notice identifies the older dorm cluster. | Blue/cream high-rise façades and their height are supported. Small dormitories still use mapped outlines and generic façades. |

The regional campus tile drops six features associated with the 2024–25 expansion, including the four opening blocks, the later lecture hall and its attached bridge. [NSU construction chronology](https://future.nsu.ru/)

Dormitory 4 at Pirogova 8 has a documented 2017 mural and glazed vents in the projecting low wing. The source view does not support a window count on the higher residential block. [Artist's 2017 record](https://www.behance.net/gallery/79768723/domestikacija-lis-2017) · [University announcement](https://www.navigato.ru/novosti/publication/na-stene-obshejitiia-ngu-risuut-graffiti-o-domestikacii-lisic)

The period source photographs are used as references for authored geometry and materials. They are absent from the runtime package. Private notes and source images are retained in the owner's evidence working directory. The 2019 university programme distinguishes the new and old blocks and identifies dormitory 4. [Kraspan portfolio](https://xn----7sba2brbalhl.xn--p1ai/portfolio.pdf#page=22) · [City opening notice](https://novo-sibirsk.ru/news/41393/) · [2020 photograph series by Slava Stepanov](https://loveopium.ru/rossiya/novosibirskij-akademgorodok.html) · [NSU anniversary programme](https://events.nsu.ru/page4969493.html) · [Siberian Branch archive](https://www.sbras.info/system/files/archive/archive1961-2009/1978_34.pdf#page=5)

## Highway landmarks

The railway station at Seyatel uses the mapped footprint and the 2020 photograph's six tall glazed bays, tiled red roof and central arched window. Its scale is tied to the mapped 36 m platform façade. The armature, roof depth and side elevations are modeled. The Meshalkin clinic uses the mapped 28.8 m nine-storey outline, with the curtain-wall block over the ordinary punched window rows visible in photo 33. Oblique projections constrain the ribbon and vertical alignment. Hidden wings retain estimated window dimensions. [Photographs 31 and 33 by Slava Stepanov](https://loveopium.ru/rossiya/novosibirskij-akademgorodok.html)

## Allotments and street furniture

The regional importer estimates 8 m for many buildings without an explicit height or floor count. The prior regional renderer applies generic residential window bands and a flat top regardless of garden use. The new profile applies to a mapped allotment house or a small residential footprint contained by mapped allotment land use. Four southern regional cells also have verified blocks of explicitly tagged detached buildings in mapped residential land use. Only the small footprints in that class qualify there. It respects a supplied height and floor count. Rectangular footprints receive a gabled roof along the longer axis. Irregular footprints retain their outline and a flat top. Shared vertex-coloured façade and roof batches carry the local profile variation. Native roof colliders and the renderer use the same eaves and ridge coordinates. House-level siding colours and roof materials are estimates. Other buildings continue through the existing renderer.

The regional scene draws bus-stop signs from the published southern platform points. Shelter frames are limited to stops explicitly marked as sheltered. Their scale and material use representative period street furniture. The near tile owns these meshes and unloads them with its street props.

## Bus service

| Number | Reconstructed endpoints | Distance on projected centreline | Ordered stops |
| --- | --- | --- | --- |
| 8 | Novosibirsk-Glavny and Tsvetnoy Proyezd | 31.30 / 31.29 km | 24 / 23 |
| 38 | UM-3 and Tsvetnoy Proyezd | 27.13 / 26.63 km | 34 / 32 |
| 52 | IKEM and Tsvetnoy Proyezd | 14.64 / 13.35 km | 19 / 16 |
| 52k | Tsvetnoy Proyezd and Ekvatornaya | 17.35 / 19.01 km | 16 / 17 |

The official 2021 report explicitly gives Novosibirsk-Glavny for route 8. Both OSM relations on 31 January 2022 describe the southern leg from Rechnoy Vokzal, so the reconstruction joins those archived ways to the city-side public path at shared directed vertices. The city independently identifies route 38's participating streets. The public route geometry is joined to the period terminal approach on Zhemchuzhnaya. Route 52 uses two archived directions, one recorded as 1152, with its public number normalized to 52. The 52k reconstruction follows the 2021 augmentation via Stroiteley and uses linked stops from a later registry. Its reconstruction is longer than the later registry's 15.70 km per direction and some intermediate platforms remain unconfirmed. Only the positions with a feasible curbside berth open doors during the game service. [Route 8 municipal report](https://novo-sibirsk.ru/dep/info/news/267764/) · [Route 38 municipal start](https://novo-sibirsk.ru/adm/pervom/news/285251/) · [52 timetable](https://novo-sibirsk.ru/news/159148/) · [52k August 2021 change](https://nskgortrans.ru/post/667) · [Later registry table 37](https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf#page=18)

The June 2022 terminal changed boarding points. The shared old boarding platform is OSM node 995127855 and the arrival platform is node 654179831. The regional loader restores pre-change service way 51547858 from the dated network so its road surface and lane are available to the simulation. [Terminal change](https://novo-sibirsk.ru/dep/sovet/news/328094/)

All eight routes are appended after the existing records to preserve older slots in exported saves. The bus simulator stages at the origin curb, maintains state across intermediate stops and uses its existing ambient passenger checkpoint to restore the bus distance, pose, stop cursor and speed. Real-world headways remain outside the scope of the runtime model.

## Reproduction and limits

Rebuild the static data with `tools/geo/build-south-buses.py --archive SOUTH_OSM_20220131 --osm-db REGIONAL_OSM_SQLITE`. The archive query was acquired against `https://maps.vk.com/osm/tools/overpass/api/interpreter` with `[date:"2022-01-31T16:59:59Z"]` for OSM relations 1694925, 1694926, 1695111 and 1695112, recursing to all way nodes. SHA-256 `6bc13449d0ee4395f398a5715e7f0eacfeab66df0c9a40668ee95a58025a71d8`. The only data derivative in Git is the generated world-space transit network. [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)

`tests/routes/south-corridor.test.ts` checks all sixteen end berths against the published city and regional geometry, then stages each bus and resumes a moving passenger checkpoint in planar simulation. It observes the next successfully served curb after restore. This uses actual asset geometry for berth planning and keeps vehicle collision disabled in the isolated service exercise. Full native vehicle contact, simultaneous terminal queues, complete transport time and stop-by-stop lines remain integration checks. The camera plans are in `tools/lab/south-corridor-poses.json`.
