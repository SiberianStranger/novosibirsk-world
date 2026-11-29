# Novosibirsk metropolitan and Ob reservoir map

The regional geometry is a separate stream aligned with the existing 259-cell city. It uses the same EPSG:32644 projection, E 622720 / N 6099712 origin and east/south axes. The existing city and transit packages keep their coordinates and file paths. A 2,048 m regional tile contains public buildings and their mapped parts, surface cover, pavement, footpaths, rail alignments, mapped stops and place points. Road records retain their OSM identifier, mapped direction, layer, bridge and tunnel tags. The geometry layer describes where a mapped route runs. Timetables, legal turn routing and service simulation have separate source contracts.

## Coverage

The [coverage plan](../../data/derived/region-plan.json) combines the official OSM municipal boundary and seven overlapping outer windows. It extends from the city and Zaeltsovsky district west through the city of Ob and Tolmachevo Airport, through Pashino and the northern bypass, to Kolyvan and the northwestern villages. The southern windows cover both banks, Krasnoobsk and VASKhNIL, Pervomaisky district, the hydroelectric dam, Seyatel, Akademgorodok, Koltsovo, Berdsk and garden settlements beyond the municipal boundary. The reservoir footprint includes the true mapped water polygon, islands, a 2 km coastal buffer and an upstream window around Kamen-na-Obi. Named planning points check map coverage and do not define player spawn positions. [Municipal boundary](https://www.openstreetmap.org/relation/1751445) · [Reservoir outline](https://www.openstreetmap.org/relation/1186282) · [Federal Water Resources Agency](https://voda.gov.ru/reservoirs/7276/)

The northern coverage follows the complete OSM R-254 bypass relation between Prokudskoye and Sokur with a 2 km corridor. The federal inspection lists kilometre 0 to kilometre 76.1. The southern bridge checkpoint uses the municipal inventory coordinate for the Bugrinsky crossing. [Federal road inspection](https://rostransnadzor.gov.ru/news/2905) · [Bypass relation](https://www.openstreetmap.org/relation/14715224) · [Municipal bridge inventory](https://old.novo-sibirsk.ru/dep/info/news/471632/)

The merged boundary covers 4,542.786 km² in 1,300 connected tiles and contains all 21 named checkpoints. The full reservoir outline measures 1,043.964 km² of water. The corridor buffer uses a 2 m simplification of the shoreline to bound the conversion cost. The original water outline and mapped island holes remain in the data. The bypass relation contains 100 distinct ways whose combined mapped linework measures 106.767 km, including parallel carriageways.

| Coverage area | Projected area (km²) | Intersecting tiles |
| --- | ---: | ---: |
| Novosibirsk municipal boundary | 502.543 | 170 |
| Ob and Tolmachevo Airport | 293.356 | 87 |
| R-254 bypass and Pashino | 1,156.176 | 328 |
| Kolyvan and northwestern corridor | 403.014 | 121 |
| Left bank and Krasnoobsk | 355.619 | 106 |
| Pervomaisky, Akademgorodok and Berdsk | 459.007 | 137 |
| Koltsovo and garden settlements | 261.569 | 81 |
| Kamen-na-Obi upstream approach | 285.621 | 91 |
| Reservoir and coastal buffer | 2,015.026 | 616 |

The zones overlap across routes and populated areas. The total and the package index count each covered area once.

## Sources and rights

The [pinned source list](../../data/derived/region-inputs.json) combines OpenStreetMap France extracts of Novosibirsk Oblast and Altai Krai, each with replication timestamp `2026-11-29T00:15:43Z`, and complete OSM relations for city and reservoir boundaries and the northern bypass. The download files total about 199 MB. Input hashes detect later changes to the daily extract URLs. The derivative uses OpenStreetMap contributors’ data under ODbL 1.0. Original PBF files and atlas screenshots stay outside the game distribution. [Regional OSM France extracts](https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/) · [OpenStreetMap copyright and licence](https://www.openstreetmap.org/copyright)

The June 2026 local 2GIS GeoPackages cover 605,314 regional building parts and a 176,664-part city subset. Their sole layer is `building_parts` in EPSG:32644 with polygon geometry, raw centimetres, nominal metres, local spans and WGS84 centre coordinates. The earlier January and June `.dgdat` installations also contain separately researched presentation and transport layers. This map uses 2GIS findings as independent checks. The restricted exports, native packages, associated models and textures remain local. The local Overture GeoJSON is incomplete. [Official 2GIS exports](https://docs.2gis.com/pro/data/built-in/buildings) · [2GIS licensing agreement](https://law.2gis.ru/licensing-agreement/)

## Reproduce

Place the five pinned inputs in `local/region/sources/`. Install the isolated Python dependencies listed in `tools/geo/requirements-region.txt`. Use a new output directory. The import keeps temporary node and feature indexes on disk and checks available working space. It promotes the completed result after writing the tile inventory and hashes. Run one guarded job at a time on the Windows workstation.

```powershell
python -m pip install --target local/region/python -r tools/geo/requirements-region.txt
$env:PYTHONPATH = (Resolve-Path local/region/python).Path
python tools/lab/host_budget.py run asset-convert -- python -B -X utf8 tools/geo/regional_import.py --source-dir local/region/sources --sources data/derived/region-inputs.json --output local/region/mask-review --mask-only
python tools/lab/host_budget.py run asset-convert -- python -B -X utf8 tools/geo/regional_import.py --source-dir local/region/sources --sources data/derived/region-inputs.json --output local/region/world
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/regional_verify.py --world local/region/world
```

`manifest.json` lists small independent tile files with hashes and bounds. `coverage.json` lists areas, named test anchors and counts. Each tile supplies its own exact playable polygons as well as the geometry within them. Clip edges are rounded to one centimetre on the shared grid. Buildings keep whole footprints and stable IDs across tile edges. Local line and surface identifiers combine the stable `osmId` with their tile ID. Bootstrap requests require only the manifest and the existing city packages. The renderer can request adjacent tiles on demand and retain the released city geometry where its original playable cells overlap the regional stream.

The guarded build emitted 1,300 tiles totalling 96,387,294 bytes, with a median tile size of 17,441 bytes and a largest tile of 1,088,736 bytes. The manifest SHA-256 is `0250b745860865efdd447e04351ccb77f9f870673e065203b95da4fd375a27db`. Tile records contain 191,812 building, 65,767 road, 26,631 path, 40,285 surface, 3,755 rail and 5,544 point references. The count for buildings includes repeated references to footprints shared by adjacent tiles. The source reader encountered nine lines and one area it could not assemble across the full extracts. Build commit peaked at 341.6 MiB and the temporary node and feature indexes were released after the result was promoted.

The northern bridge checkpoint lies on `way/26446929` at 82.877691° E, 55.1875737° N, less than 0.03 m from the emitted centreline. The Bugrinsky tile contains the mapped raised bridge, and the hydroelectric and upstream tiles contain the reconstructed Ob and reservoir water. The Kamen-na-Obi checkpoint tile gains 3,068 building and 179 road references from the Altai extract. All 1,300 exported geometry tile addresses match the separately prepared 2 km terrain grid.

The verifier checked the checksum and schema of every tile and found all 100 northern bypass source ways. Adjacent tiles share 9,853 road, 1,592 footpath and 974 rail endpoints with matching source identifiers. The original P2 manifest still has 259 cells at the same origin and cell size. Browser and native WebView acceptance for the regional stream remain runtime integration tasks.
