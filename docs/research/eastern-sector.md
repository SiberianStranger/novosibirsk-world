# Eastern Novosibirsk Oblast sector

The eastern build uses the Novosibirsk Oblast boundary east of 80.2007692° E. That meridian passes through the westernmost boundary vertex of the Kargat town municipality. The eastern, northern and southern limits follow the oblast boundary. The full earlier metro footprint is included, extending the reservoir connection into Altai Krai as far as Kamen-na-Obi. The territory contains 24 checkpoints at settlement nodes read directly from the pinned public OSM extracts. [Oblast boundary](https://www.openstreetmap.org/relation/140294) · [Kargat municipality](https://www.openstreetmap.org/relation/7602834)

The verified scope measures 74,091.918 km² in total. The eastern oblast polygon covers 73,595.144 km². The exact overlay difference adds 69,549.133 km² to the 4,542.786 km² metro and reservoir selection. In longitude and latitude, the combined bounds are `[80.2007691,53.4943074,85.1159568,56.5507245]`. The selected boundary includes Kargat, Chulym, Kochenevo, Moshkovo, Bolotnoye, Toguchin, Pikhtovka, Maslyanino, Cherepanovo, Suzun and the named metro and reservoir settlements. See the [pinned geographic plan](../../data/derived/eastern-plan.json).

## Delivery and coordinate continuity

The eastern package adds 17,281 tile payloads to the old 1,300. There are 18,222 unique addresses on the common 2,048 m grid. At 359 addresses, disjoint portions of one grid square belong to the metro and east selections. Clip each package to its own declared `coverage` polygon. The original metro package supplies its own portion first. The 259 urban P2 cells and the saved-world coordinate origin remain at their released paths and positions.

The east catalog is read first. Its `indexPageSpan: 8` groups up to 64 tile entries in each index file. A page key is `p<floor(ix/8)>_<floor(iz/8)>`, including negative indices. Each page and tile has a measured byte length and SHA-256. The actual tile files use the existing regional format with stable OSM source identifiers. Applications can resolve nearby tile URLs without listing or loading the rest of the region. Geometry keeps its source coordinates. `terrain-profile.json` describes sampling for the common terrain grid, with 8 m display samples for the 10 m urban target and 32, 64 or 128 m elsewhere. The native DSM supports the actual source resolution. Urban display densification interpolates it.

The geometry producer reads the existing pinned Novosibirsk Oblast PBF at `2026-11-29T00:15:43Z`, whose SHA-256 is in the plan. The metro manifest and mask are checked before processing. Its earlier Altai Krai source covers the inherited Kamen connection on disk. The two small boundary relation extracts provide the source for the extent. Raw sources and temporary indexes are local. [OpenStreetMap France downloads](https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/) · [OpenStreetMap contributors and ODbL](https://www.openstreetmap.org/copyright)

## Independent building inventory

The June regional GeoPackage is `2GIS-Novosibirsk-buildings-2026-06.gpkg`. It contains a single EPSG:32644 `building_parts` layer with nominal heights, shape geometry, spans and centre coordinates. The city-only GeoPackage is a subset. The January and June source map packages and model archives remain part of the local reference collection. The eastern inventory checks reported building-part centres and mapped boundary windows. It publishes aggregate evidence only. [2GIS licence](https://law.2gis.ru/licensing-agreement/) · [2GIS building data documentation](https://docs.2gis.com/pro/data/built-in/buildings)

Mapped 2,048 m settlement windows have 3,197 part bounding boxes at Bolotnoye, 1,544 at Toguchin, 1,879 at Moshkovo, 3,104 at Cherepanovo and 2,195 at Suzun. All parts counted in those windows have positive nominal height values. The sampled windows at Kargat, Chulym, Kochki and Kamen-na-Obi have zero. The shape and height layer in the open game package comes from OpenStreetMap.

The regional GeoPackage contains 605,314 located building-part centres within the combined boundary. Of those, 210,359 lie in the eastern addition and 394,955 lie in the retained metro footprint. There are 210,352 positive nominal heights in the addition. These are centre-based counts. A part that straddles the boundary is assigned by the centre stored in the source.

## Reproduce and verify

Install the same [Python GIS dependencies](../../tools/geo/requirements-region.txt) as the metro build. Use the original metro mask and manifest and the boundary XML from the plan. Prepare the outline and tile list before generating the larger package. The final verifier checks all published bytes, index paging, neighbouring endpoints and exact settlement nodes, including those served by the metro layer.

On Windows the eastern import limits the worker's physical residency to 224 MiB while the workstation supervisor monitors the complete process tree. The worker keeps its spatial indexes on disk and opens the final package after a successful build. [Windows working-set controls](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-setprocessworkingsetsizeex)

```powershell
$metro = 'C:/!Claude/NovosibirskRegion/local/region'
$siteBytes = 17239776
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/eastern_mask.py --boundary-dir local/east/sources --metro-mask "$metro/mask-review/coverage-polygons.json" --metro-manifest "$metro/world/manifest.json" --output local/east/mask-review-index
python tools/lab/host_budget.py run asset-convert -- python -B -X utf8 tools/geo/eastern_import.py --boundary-dir local/east/sources --metro-mask "$metro/mask-review/coverage-polygons.json" --metro-manifest "$metro/world/manifest.json" --reviewed-scope local/east/mask-review-index/coverage.json --osm "$metro/sources/novosibirsk_oblast.osm.pbf" --site-baseline-bytes $siteBytes --output local/east/world
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/eastern_verify.py --world local/east/world --metro "$metro/world/manifest.json"
```

`build-report.json` separates measured geometry and index bytes from the raw UInt16 terrain estimate. The site baseline is the 0.4.1 `docs` tree at `da36859`, 17,239,776 bytes. The budget compares the combined site and world files against 1,000,000,000 bytes. It allows the terrain team to replace the estimate with the measured compressed patches and their indexes. GitHub documents a 1 GB published Pages limit and a soft 100 GB monthly bandwidth limit. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

The hosted build emitted 17,281 tiles and 326 index pages. Geometry tiles take 120,291,180 bytes, and the geometry package with its published index and metadata takes 126,734,755 bytes. The largest tile is 765,556 bytes. The startup catalog takes 56,805 bytes and the largest index page takes 23,328 bytes. All saved source bytes were checked against their pins. The resulting Actions archive takes 38,913,344 bytes. [Hosted ODbL build](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46349125739)

Tile records reference 108,644 buildings, 54,882 roads, 1,858 paths, 2,048 rail lines, 110,420 surfaces and 5,391 points. A building may be referenced by more than one tile. The 18,222 terrain grid addresses include 551 urban patches at 8 m, 793 at 32 m, 7,926 at 64 m and 8,952 at 128 m. Uncompressed UInt16 samples for that profile would take 101,923,932 bytes. The site budget including that estimate is 342,684,423 bytes, leaving 657,315,577 bytes under the conservative 1 GB limit before the final terrain index and any runtime additions.

After downloading the hosted archive, a separate verifier hashed every index and tile, checked all 24 exact OSM settlement records, and matched 21,184 road, 249 footpath and 932 rail endpoints across eastern tile seams. At shared addresses it also matched 865 road, 19 footpath and 29 rail endpoints to the immutable metro tiles. The local package is `C:/!Claude/NovosibirskEast/local/east/world`. Its `catalog.json` SHA-256 is `3df7bcd59476d79cf5c5e56757772c760996020e22416e9d5674b12a4d25a2da`. The dataset and its density profile are ready for the client and adaptive terrain integration.
