# Building use and night windows

The inventory reads the ordinary delivery manifests and their actual P2 cell packs, regional gzip geometry, oblast byte-range members, and embedded metro pockets. It strips only OSM geometry-component suffixes and deduplicates repeated references. Synthetic IDs remain namespace-specific. One regional outline can be present in several districts. The source index includes shipped geometry even where historical scene rules suppress a later footprint or replace it with an authored landmark.

## Evidence

[Compact index](../../data/catalogs/building-use-index.bin.gz) includes an explicit usage code and two art-profile codes for every canonical object. [Coverage](../../data/catalogs/building-use-coverage.json) records delivery manifest hashes, unique ID counts, evidence source counts and archive hash. The authoring policy retains a dated source reference for each historical override. A single code describes the outline, with independent upper and ground visual profiles. A mixed-use designation requires evidence for both residential and nonresidential space at the same site. A storefront does not classify the rest of its building. Unresolved parts and source conflicts stay unknown. A known building part may have its own use evidence.

Geometries and OSM building tags are attributed to OpenStreetMap contributors under ODbL. The world builds use November 2026 extracts. Kind-specific visual profiles are estimates and do not date occupancy. The public repair-program records from October 2026 supply visual housing leads for uniquely joined, pre-2022 homes with unconflicted commissioning years. Explicit OSM `building:use` and `building:flats` supply additional leads. Sources are keyed in the coverage record and policy. Raw address rows, property GUIDs and private map records are excluded from the public outputs. GAR and private 2GIS references stay available in the local research catalogue for finding independent period evidence. Compatibility with the January 2022 target depends on dated use evidence and does not follow from a commissioning date alone. Unknown remains the historical classification unless a documented record supports promotion.

## Runtime

The scene resolves each loaded geometry from the same source profiles, dated overrides and attributed leads used to build the index. The large inventory is a published audit artefact. The client does not download it on startup. Generic city walls, regional walls and modeled dacha glazing use bounded shared materials and batch-local vertex data. Daytime albedo is unchanged by the emissive shader. The glass transmission mask excludes wall and frame material. Wall address derives from canonical object ID and edge orientation and location. The individual room threshold uses the atlas floor and bay; dacha panes carry their own relative opening identity. Regional near and far walls preserve the same floor and bay addressing across LOD. The night threshold changes smoothly with simulation minute. Save restore reconstructs the same room addresses. The glass color range and occupancy curves are modeled values. Known mixed buildings use the separately described ground-floor profile. The shader turns off outdoors during bright daylight and stays disabled in the metro. Texture-specific frontage masks have their own measured pane records and share the simulation-time model.

Residential, student housing, transient lodging, office, school, retail, industrial, shift, unlit-service and neutral uses have separate choices. A current apartment shape can use a residential-looking schedule while its historical use is unknown. The schedule suppresses most residential windows deep at night and gives some windows near dawn. Neutral windows stay much sparser than residential rooms at evening peak. Roadway lamp and headlight pools are owned by the weather lighting subsystem.

## Reproduction

```sh
python tools/geo/build-building-use.py --world apps/web/public/world --out data/catalogs
```

To recreate the attributed visual leads from the local typology database, pass `--housing-db` with the path to `building-typology-complete.sqlite`. That path must refer to a read-only source; the importer selects the OSM and publicly available repair-program evidence. Run the focused `building-use.test.ts` tests through the standard suite. The tests cover canonical IDs, unknown preservation, mixed profiles, continuous day-wrap, shader assembly, and decoding and reconciling every compact ID. Ordinary-client day/night captures and device FPS profiling are separate.
