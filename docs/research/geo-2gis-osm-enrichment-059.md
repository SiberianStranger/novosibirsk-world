# Geo 2GIS-vs-OSM Reconciliation & Procedural City Enrichment (0.5.9)

**Scope:** Non-GLB GIS reconciliation, OSM importer tag preservation, regional terrain/vegetation activation, night storefront lighting, and procedural Soviet housing series archetypes on branch `work/059-geo-2gis-osm`.  
**Privacy & License Compliance:** Zero raw 2GIS `.dgdat`/`.gpkg`/`.sqlite` files, organization names, street addresses, or private geometry blobs are committed to Git. All derived runtime artifacts use opaque OSM-keyed numeric codes (`NSKBU1`, `NSKVL1`), ODbL OSM tags, or procedural TypeScript rules.

---

## 1. Quick Win Q1 — Regional Terrain & Vegetation Activation

Files:
- [`packages/render/regional-scene.ts`](../../packages/render/regional-scene.ts)
- [`packages/render/regional-green.ts`](../../packages/render/regional-green.ts)

Changes:
- Added all 6 previously imported-but-dropped OSM surface classes (`cemetery`, `farmyard`, `heath`, `beach`, `sand`, `orchard`) to `terrainColors` and `groundOrder` in `regional-scene.ts`, activating **794** already-shipped regional polygons (`cemetery`: 118, `farmyard`: 124, `heath`: 211, `beach`: 158, `sand`: 101, `orchard`: 82) with **+0 bytes** world payload and **+0** draw calls.
- Wired `orchard`, `scrub` (1,221 polygons), `allotments` (1,070 polygons), and `tile.data.points` (`kind === 'tree'`) into `regional-green.ts` using per-biome density, height, clearance, and conifer/shrub probabilities while retaining the 1,080 per-tile instance cap and 3 shared `InstancedMesh` draw calls.

---

## 2. 2GIS-vs-OSM Reconciliation & Ground-Floor Retail Night Lighting

Files:
- [`tools/geo/reconcile_2gis_osm.py`](../../tools/geo/reconcile_2gis_osm.py)
- [`tools/geo/build-building-use.py`](../../tools/geo/build-building-use.py)
- [`packages/world/building-use.ts`](../../packages/world/building-use.ts)
- [`data/catalogs/building-use-index.bin.gz`](../../data/catalogs/building-use-index.bin.gz)
- [`data/catalogs/building-use-coverage.json`](../../data/catalogs/building-use-coverage.json)

### 2.1 Building Height Corroboration (`2GIS-Novosibirsk-buildings-2026-06.gpkg` vs OSM)

Read-only spatial R-tree join against **605,314** 2GIS `building_parts` (threshold: part overlap `>= 0.50`, footprint coverage or IoU `>= 0.35`, dominant `3.3 m` storey bin):

| Scope | Non-Part Buildings | OSM `default-estimate` | Corroborated by 2GIS | Known-Height Matched |
| :--- | ---: | ---: | ---: | ---: |
| **P2 Center** | 4,208 | 1,616 | **1,006** (`62.3%`) | 2,194 (`2,097` levels + `97` height) |
| **Region** | 181,732 | 158,475 | **71,038** (`44.8%`) | 16,844 (`15,721` levels + `1,123` height) |
| **Total** | **185,940** | **160,091** | **72,044** (`45.0%`) | **19,038** |

Accuracy across **19,038** matched known-height OSM buildings:
- Median absolute delta: **0.30 m**
- P95 absolute delta: **3.80 m**
- Conflicts (`> 2.0 m` delta): **3,416**

### 2.2 `directoryUse` & `fil_address` Night Storefront Corroboration

Read-only spatial & address reconciliation across `Data_Novosibirsk.dgdat` (`fil_address`: `127,968` branch links / `45,716` addresses), `twogis-building-directory.sqlite` (`548,446` addressed `purpose` rows), and `building-typology-complete.sqlite` (`25,567` `twogis` links):
- Spatial directory matches: **130,440** canonical buildings (`kind='yes'` resolved: **72,934**)
- Buildings with `fil_address`: **21,559** (`15,859` with retail/customer-facing rubrics; **3,107** residential/apartments/dormitory)

Before vs. After across all **405,329** canonical objects in `data/catalogs/building-use-coverage.json`:

| Metric | Before (0.5.8) | After (0.5.9) | Delta |
| :--- | ---: | ---: | ---: |
| `building-use-index.bin.gz` size | 163,154 B | **198,213 B** | +35,059 B |
| `historicalUsage.unknown` | 405,289 | **405,289** | 0 (strict provenance preserved) |
| Upper profile `unknown` | 286,301 | **215,262** | **-71,039** |
| Upper profile `home` | 106,107 | **163,438** | **+57,331** |
| Upper profile `office` | 880 | **6,972** | **+6,092** |
| Upper profile `retail` | 1,437 | **3,345** | **+1,908** |
| Ground profile `retail` | 1,440 | **12,400** | **+10,960** |
| `mixedVisualStorefrontCount` (`home` + `retail` ground) | 3 | **4,490** | **+4,487** |

Runtime `packages/world/building-use.ts` embeds the opaque delta-varint `NSKVL1` table (`222,656` chars base64) decoded into sorted `Float64Array` + `Uint8Array` for O(log N) synchronous lookup without external requests or raw 2GIS strings.

---

## 3. OSM Importer Tag Enrichment

Files:
- [`tools/geo/p2_import.py`](../../tools/geo/p2_import.py)
- [`tools/geo/regional_import.py`](../../tools/geo/regional_import.py)

Preserved backward-compatible optional fields:
- **Buildings:** `roofShape` (`roof:shape`), `buildingColour` (`building:colour`), `buildingMaterial` (`building:material`), `startDate` (`start_date`), `seriesGroup` (`building:series` or optional `--corroborated`), plus optional `corroborated-storey-estimate` heights strictly for `default-estimate` buildings.
- **Ways (`roads`/`paths`):** `lit` (`lit=yes/no/...` preserved city-wide beyond the 113 hardcoded southern ways).
- **Points & linear street details (`points` layer):** `crossing`, `entrance`, `bench`, `barrier` (`fence`, `wall`, `retaining_wall`, `hedge`, `gate`, `lift_gate`, `swing_gate`, `wicket_gate`, `bollard`, `block`, `chain`), and open `natural=tree_row` polylines, validated against `streamed-square.ts` `checkRecord`.

---

## 4. Procedural Soviet Housing Series Archetypes (Zero GLBs)

Files:
- [`packages/world/housing-series.ts`](../../packages/world/housing-series.ts)
- [`packages/render/generic-buildings.ts`](../../packages/render/generic-buildings.ts)
- [`packages/render/regional-scene.ts`](../../packages/render/regional-scene.ts)

Implemented 8 parameterized Novosibirsk architectural profiles (`1-468`, `1-447`, `1-464`, `111-97`, `stalinka`, `khrushchyovka`, `brezhnevka`, `modern-monolith`) with era (`startDate`), `buildingMaterial`, `buildingColour`, and `roofShape` (`flat`, `gabled`, `hipped`, `pyramidal`) support:
- `pitchedRoofGeometry` generates sloped roof & gable wall triangles for pitched roofs.
- `seriesFacadeDetails` generates batched flat-roof parapets, stair-core vertical pilasters, entrance visors, and floor-aligned balconies/loggias merged into existing shared vertex-colored `Faces` batches (`+0` extra draw calls, preserving night emissive window shaders and vertex occupancy addressing).
