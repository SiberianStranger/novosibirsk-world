# Western Novosibirsk Oblast complement

The western package fills the part of the official OSM oblast relation outside the verified east and metro coverage. Its 104,267.194 km² are the measured complement, rather than a second full oblast download. The oblast polygon measures 177,862.337 km² in the game projection. The combined footprint covers the entire polygon and preserves 496.774 km² of the established reservoir approach outside the oblast, including Kamen-na-Obi. [Boundary relation](https://www.openstreetmap.org/relation/140294) · [Eastern sector and retained metro](eastern-sector.md)

The west adds 25,353 tile payloads to the 18,222 inherited addresses. At 134 addresses, the previous dataset and the new sector supply disjoint portions of the same 2,048 m tile. The resulting 43,441 unique addresses use the same EPSG:32644 origin and axis order. The [western plan](../../data/derived/western-plan.json) pins the original boundary and PBF bytes and identifies 17 checkpoints using exact OSM settlement nodes. Tatarsk, Barabinsk, Kuybyshev, Kupino, Karasuk, the northwestern district centres, and the Chany and Sartlan lake areas lie within the new scope. The retained metro and east geometry provide the dense core and the existing routes into the earlier editions.

## Dataset layout

Start from `catalog.json`. Each index page contains up to 64 tile records, using key `p<floor(ix/8)>_<floor(iz/8)>`. The per-tile data follow the established regional shape format and preserve their stable OSM source IDs. Clipping to a centimetre grid keeps roads, rail lines and water aligned between tiles. The west shape occupies only the unserved part of each shared address. The catalog references the checked east and metro manifests. These remain independent packages at their existing paths.

The terrain profile preserves the previous grid choices. Western tiles request 128 m for remote areas, 64 m for settlements and 32 m for built-up areas and local road detail. The published geometry retains its source coordinates. The profile proposes height sample spacing for the separately prepared terrain. The final elevation package can refine sparse tiles following the terrain error checks.

The source is the same Novosibirsk Oblast PBF used by the east build, from `2026-11-29T00:15:43Z`. The complete 2GIS regional inventory has its reported building-part centres in the inherited east and metro outline, so the west uses the open OSM geometry and tagged heights. The raw licensed map and height sources remain local. [OpenStreetMap France extracts](https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/) · [ODbL and attribution](https://www.openstreetmap.org/copyright)

## Reproduce

Use the existing [Python GIS requirements](../../tools/geo/requirements-region.txt). Source paths below point to the sealed east and metro inputs. Review the scope first. The import rechecks that scope, assembles geometry with a disk-backed index, and promotes the output only once the package is complete.

```powershell
$east = 'C:/!Claude/NovosibirskEast/local/east'
$metro = 'C:/!Claude/NovosibirskRegion/local/region'
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/western_mask.py --boundary "$east/sources/relation-140294.osm" --east-mask "$east/mask-review-index/coverage-polygons.json" --east-catalog "$east/world/catalog.json" --east-profile "$east/world/terrain-profile.json" --output local/west/mask-review
python tools/lab/host_budget.py run asset-convert -- python -B -X utf8 tools/geo/western_import.py --boundary "$east/sources/relation-140294.osm" --east-mask "$east/mask-review-index/coverage-polygons.json" --east-catalog "$east/world/catalog.json" --east-profile "$east/world/terrain-profile.json" --reviewed-scope local/west/mask-review/coverage.json --osm "$metro/sources/novosibirsk_oblast.osm.pbf" --output local/west/world
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/western_verify.py --world local/west/world --east "$east/world/catalog.json" --reviewed-scope local/west/mask-review/coverage.json
```

`build-report.json` records actual geometry and index bytes. Its elevation column is an estimate from the raw UInt16 cells in the full profile. Compare the final site including both previously tested editions with the 1 GB published Pages limit. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
