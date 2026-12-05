# Novosibirsk commuter railway research

The [dataset index](../../data/research/rail-058/index.json), [coverage](../../data/research/rail-058/geometry-coverage.json) and [verification](../../data/research/rail-058/verification.json) lead to the physical railway, stop catalog and available January 2022 timetable evidence for future implementation.

The [rolling stock reference](novosibirsk-rolling-stock-058.md) covers the local EMUs, long-distance consists, traction boundaries, engineering dimensions and reviewed photo catalog.

## Geographic scope

| Corridor | Principal control stations from the city outward |
| --- | --- |
| West | Novosibirsk-Zapadnyy, Ob, Kochenevo, Chulymskaya, Kargat, Barabinsk |
| East | Novosibirsk-Vostochny, Sokur, Moshkovo, Oyash, Bolotnaya |
| South | Rechnoi Vokzal, Seyatel, Berdsk, Iskitim, Cherepanovo |
| Kuzbass | Inskaya, Toguchin, Kurundus |
| Zherebtsovo | Inskaya, Izdrevaya, Zherebtsovo, Sokur via the separate eastern approach |
| City through service | Prigorodnyy Prostor, both banks of the Ob, Novosibirsk-Glavnyy, Novosibirsk-Vostochny |

The [stop catalog](../../data/research/rail-058/corridors.json) follows the geographic order in the March 2026 operator diagram. It includes the western fringe through Tatarskaya to Koloniya and the eastern continuation to Yurga. A train may skip stops or continue through Novosibirsk-Glavnyy. Direct city service to Yurga resumed and Kiselëvka became a scheduled stop on March 29, 2026. Regular service to Klyukvenny began on December 16, 2024. Shagalovskiy's period platform geometry and scheduled service remain unresolved. [Operator directions](https://express-prigorod.ru/news/2022-04-04/-/) · [Scheme and fringe](https://express-prigorod.ru/passazhiram/scheme/) · [Eastern changes](https://express-prigorod.ru/news/2026-03-19/s-29-marta-vozobnovitsja-prjamoe-prigorodnoe-soobschenie-mezhdu-novosibirskoj-i-kemerovskoj-oblastjami/?page=5) · [City railway history](https://express-prigorod.ru/gzd/)

## Physical map

The historical track graph captures OSM at **23:59:59 local time on January 31, 2022**. A separate November 29, 2026 oblast PBF provides later geometry and 155 local train relation candidates. The historical core relation query yielded 14 train relations, including two local candidates labelled for Oyash and Bolotnaya. Route member IDs, roles and order are retained even where an object lies outside the extract. The verifier counts unresolved references by role. [OpenStreetMap terms and attribution](https://www.openstreetmap.org/copyright) · [Oblast comparison extract](https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/novosibirsk_oblast.osm.pbf)

The [schema](../../data/research/rail-058/topology.schema.json) describes both graphs. Each node stores WGS84 longitude and latitude followed by game X and Z in metres. EPSG:32644 uses X = E − 622720 and Z = 6099712 − N. Ways retain source node order, tags, identity, version and observation timestamp. Rail, metro, tram, narrow gauge, construction and inactive classes keep their OSM tags. Junctions come from shared source node IDs. Sidings, yards, service tracks, stations, platforms and buffer stops retain source references. Several objects can describe one physical feature.

The coverage report includes the nearest rail segment and fractional location for each matched stop. Kilometre-name crosswalks use persistent source IDs and the federal naming order. Alignment candidates give connected paths between the nearest nodes and record the fractional anchors for use when trimming to stops. The graph connects both directions physically. Freight tags remain visible, including portions of the pathway to Prigorodnyy Prostor documented in the passenger schedule. Platform assignments, turnout mechanics, track levels, permitted directions, clearances and signal control require further engineering evidence. [Federal naming order](https://rlw.gov.ru/storage/document/document_file/2025-02/19/142_2025-02-19_11-58-04_1%281%29.pdf#page=2)

The January graph retains **3,522 active-rail ways**, of which 215 are tagged yard tracks, 994 sidings, 1,566 spurs and 103 crossovers. It holds 259 source platform features and 3,265 shared-node junction candidates. The graph passes the [seven terminal probes](../../data/research/rail-058/historical-terminal-connections.json), including the central bridge and the two different approaches to Sokur. The city through sequence resolves all 11 stop names. The five main sequences resolve 37/38 west, 25/26 east, 35/35 south, 42/42 Kuzbass and 20/20 via Zherebtsovo against the 2026-dated reference roster. Across the full roster, 161 of 166 adjacent stop pairs have candidate alignments. The five unresolved pairs involve Shagalovskiy, Kiselëvka or Klyukvenny. This measures mapped data coverage. Exact platform counts, uncharted track and timetable service at individual stops remain open.

The [crossing register](../../data/research/rail-058/crossings.json) gives period versions and end nodes for the central single active track and both parallel tracks of the Komsomolsky Ob–Kleshchikha–Inskaya bypass. It also identifies Metromost as a metro crossing. [Central period bridge](https://api.openstreetmap.org/api/0.6/way/25770565/history.json) · [July 2021 second-track proposal](https://vn.ru/news-dlya-proekta-gorodskaya-elektrichka-v-novosibirske-postroyat-eshche-odin-zheleznodorozhnyy-most-cherez-ob/) · [Komsomolsky history](https://novosibirsk-history.ru/projects/obekty/komsomolskiy_most/)

## Historical timetable

The [service evidence](../../data/research/rail-058/service-evidence.json) records the six numbered July 2021 city runs, endpoint clocks, published passed stops and the through workings 6407→7305 and 6409→7307. Four new runs in December brought the weekday city programme to ten. The winter announcement names twelve trains, of which five have both endpoint times and four additionally have an explicit weekday rule. The source also records added time observations for 7301, 6523 and 7103. Launch times describe the July edition. [July launch](https://express-prigorod.ru/news/2021-07-09/-%C2%AB-%C2%BB-/) · [Winter graph](https://express-prigorod.ru/news/2021-12-03/-12-/) · [January confirmation](https://express-prigorod.ru/news/2022-01-20/-2021-195-/)

The operator published 72 winter pairs per weekday and 50 per weekend day. The December 31–January 9 weekend override yields 16 ordinary weekdays and 15 weekend or holiday dates in January. The recovered programme has four rows with both endpoint clocks and an explicit weekday calendar out of 144 published directional runs. Zero rows meet that criterion out of 100 weekend directional runs. Full stop-time sequences and the rest of the winter calendar remain unresolved. A control of the live operator form returned the same 20 Novosibirsk-Glavnyy→Berdsk rows for January 2022, December 2026 and a blank date. The published historical facts come from dated notices. [Holiday override](https://express-prigorod.ru/news/2021-12-27/-/) · [Live timetable](https://express-prigorod.ru/schedule-new/)

The [dated observations](../../data/research/rail-058/dated-observations.json) retain 51 July 2021 work-affected trains and 200 time observations, plus 44 April–May 2022 rows and 83 time observations. Four July rows carry a review flag for inconsistent endpoint and arrival text, including one published truncation. [July track works](https://express-prigorod.ru/news/2021-07-29/-30-/) · [April additions](https://express-prigorod.ru/news/2022-04-04/-11-/)

## Reproduce and verify

The original notices, image, exact OSM queries and source hashes are archived under NovosibirskWorld/local/research/rail-058. Rebuilding the comparison takes pyosmium and uses the existing project projection. Notice extraction uses Beautiful Soup. Historical query replay can yield fresh transport timestamps and hashes for the same target epoch. Use the preserved raw archive for byte-exact builds.

    $rail = 'C:/!Claude/NovosibirskWorld/local/research/rail-058'
    $bundle = 'data/research/rail-058'
    $comparison = 'C:/!Claude/NovosibirskRegion/local/region/sources/novosibirsk_oblast.osm.pbf'

    python -B tools/geo/fetch-rail-research.py --bundle $bundle --sources $rail
    python -B -I -S tools/lab/host_budget.py run asset-convert -- python -B tools/geo/build-rail-research.py --sources $rail --output $bundle --comparison-pbf $comparison
    python -B tools/geo/extract-rail-notices.py --sources $rail --output "$bundle/dated-observations.json"
    python -B tools/geo/verify-rail-research.py $bundle --report "$bundle/verification.json"

The verifier recomputes coordinates, rail incidence, path distances and both-direction adjacency, checks dates and bridge IDs and hashes the bundle. An optional private 2GIS database supplies aggregate stop-coordinate comparison results. Its underlying station and track geometry stays in the private database.

The historical topology, adjacent alignments and terminal checks rebuilt byte for byte from the archived queries. Independent PROJ conversion across every stored node agreed within 9.1 mm for the historical graph and 7.5 mm for the comparison. These deviations measure coordinate conversion, while the original map observations can have larger position errors. Both graph files passed JSON Schema validation.
