# Building typology evidence catalogue

The local SQLite catalogue joins game building IDs to housing evidence by source object ID, exact address, verified GAR GUID and contained coordinate. Coverage refers to the delivered regional tile index. The wider housing stock includes addresses and structures beyond that footprint.

The repository carries extraction code and aggregate coverage. Detailed source records and matched 2GIS geometry remain local. The model_candidate view exposes game IDs with an explicit, unconflicted project code. A site's seriesGroup remains recorded separately.

## Verified coverage

The catalogue has 187,884 OSM objects and 188,068 delivered game footprint IDs. Of these objects, 85,384 intersect the city zone. There are 49,518 objects with a linked record and a localized game footprint. GAR resolves 49,428 GUIDs, with three conflicting buildings retained for review. The assigned GUIDs cover 49,427 city-zone objects and one object elsewhere in the delivered tiles. Most outlying source addresses lack explicit compatible locality evidence in this tile index.

The regional program contains 13,843 house IDs, including 7,782 city IDs. Of these, 7,141 have a unique match in the delivered tiles. It yields 7,039 unconflicted commissioning years and 103 conflicting values together with the passport evidence. Separate sources supply 567 unconflicted construction years, 75 bearing-wall and floor-structure records, 60 lift counts and 31 cadastral identifiers. The additional private address-and-containment check links 25,748 2GIS directory records. It retains 133 independently validated 2GIS contour overlaps.

There are 37 game footprint IDs with explicit resolved project codes and 540 objects with catalogue series-group evidence. Exact series remain unknown for 187,847 of the 187,884 indexed objects. That denominator includes other building types and parts. No coverage percentage for the city's apartment-building stock is implied. See the aggregate file data/catalogs/building-typology-coverage.json.

| Source | Contribution |
| --- | --- |
| OpenStreetMap | Exact way and relation IDs, mapped addresses, explicit storeys, roof shape and materials, height, start date and use. [OSM licence](https://www.openstreetmap.org/copyright) |
| Oblast capital-repair program | The October 27, 2026 workbook supplies house ID, locality, street, number, corpus and commissioning year. Work rows collapse by house ID and address. [Regional program](https://www.fondgkh-nso.ru/category/general/reg-prog/reg-programma-na-2014-2043-gody/) |
| GAR, regional 1C distribution | The November 27, 2026 Fast Infoset bundle supplies the parent maps, address objects and house GUIDs. One verified GUID can link a detailed passport to an exact game footprint. [GAR publisher](https://fias-file.nalog.ru/Frontend) · [Regional distribution](https://its.1c.ru/download/gar) |
| Domavnsk | Selected individual passports supply separate construction and commissioning years, project text, floors, foundation, floors' structural material, bearing walls, entrances, lifts and basement area. The initial sample follows the entrance-count ranking. [City directory](https://domavnsk.ru/) |
| BuildingClients | All 18 published series-group pages were read. Each page shows a subset of the group's houses. House rows retain the grouped label, reported material, storeys and construction year. [Series groups](https://buildingclients.ru/katalog/tipy-domov/serii) |
| OpenAddress | Selected profiles reached via validated GAR GUIDs add project strings, cadastral numbers and passport attributes. [Address cards](https://openaddress.ru/houses) |
| 2GIS desktop | The private June DGDat extraction verifies 548,939 address rows, 547,537 map-to-address references, 17,513 street rows, 627,361 map-building and elevation rows, 9,565 directory building records and 81 purpose values. The inspected tables give address coordinates, labels, purpose and raw elevation. They have no labelled construction-year, project-series or bearing-material columns. [Desktop releases](https://info.2gis.ru/novosibirsk/products/download) |

The official GIS HCS documentation confirms a public register archive and an explicit project field in the house card. The portal shell was retrieved. The generated archive and its technical columns remain unverified. Requests for legacy Reform and FRT bulk sources yielded no usable archive. Municipal permits are available for individual construction and commissioning checks. [GIS HCS public archive](https://cdn.dom.gosuslugi.ru/webhelp/topics/houses/och/t_download_archive-och.html) · [House card fields](https://cdn.dom.gosuslugi.ru/webhelp/topics/houses/och/r_card-och.html) · [Municipal permits](https://www.novo-sibirsk.ru/dep/architecture/razresheniya-na-stroitelstvo-i-vvod-v-ekspluatatsiyu-mis-moy-novosibirsk/)

Exact address matching includes street type and preserves corpus notation. Multiple candidate footprints remain unassigned in match_candidate. A DGDat address link uses matching street text and house number with coordinate containment inside the open footprint. The independent 2GIS contour-overlap evidence retains an intersection-over-union score. The local directory retains the original encoded text record and raw elevation values.

The field_evidence view provides source URL, record ID, snapshot hash, raw value, field confidence and link confidence. Disagreement between normalized values appears in resolved_field as an explicit conflict with no chosen value. An absent resolved row represents an unknown field. Construction year, commissioning year and map start date are separate. Basement area records a measurement when given. Raw project descriptions remain available even when no exact code can be extracted.

## Local reproduction

Use Python with openpyxl, beautifulsoup4, Shapely and PyOsmium. The OSM attribute SQLite and world manifest must refer to the same delivered tiles. Extract region 54 members 54_ADDROBJ.FI, 54_ADDRMUN.FI, 54_ADDRADM.FI, and 54_HOUSE.FI from the original regional ZIP. Convert each to the corresponding XML filename with the Fast Infoset class com.sun.xml.fastinfoset.tools.FI_SAX_XML. Pass the original ZIP for provenance hashing.

Run tools/geo/extract-building-directory.py on the June DGDat with --source and --output. Run tools/geo/build-building-typology.py with --osm-index, --world, --repair-workbook, --output, --report and --observed. Add --source-pages for the saved technical cards, --gar-xml with --gar-archive for GAR, --osm-pbf for each pinned region, and --private-address-directory and --private-building-overlap for the private 2GIS evidence. Use --model-candidates to export the verified candidate rows to local JSON. The command help names each input.

```sql
SELECT game_id, series_code, representative_x, representative_z FROM model_candidate ORDER BY game_id;
SELECT field, raw, source_id, source_ref, field_confidence, link_confidence
FROM field_evidence WHERE building_id = ? ORDER BY field, source_id;
```
