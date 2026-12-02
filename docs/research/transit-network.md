# Regional public transport network

The June 2026 offline 2GIS database contains 541 routes and 1,022 directional variants. The 365 bus and 60 shuttle-bus routes account for 836 directions. Each route number can recur across municipalities and transport modes. Use the source primary key to identify it.

| DGDat snapshot | Routes | Directional variants | Named stations | Physical stop points | Stop visits with repeats | Reconstructed legs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| January 2026 | 525 | 986 | 2,394 | 4,403 | 17,072 | 16,086 |
| June 2026 | 541 | 1,022 | 2,399 | 4,408 | 17,653 | 16,631 |

The extractor reads the directory in the offline container, validates the byte and row counts in the column indexes, and joins route, trip, trip-stop and station rows. The stop relation joins through the map-object ID to the indexed geometry. Within each leg, the stored line fragments belong to that leg. Traversing their shared endpoints recovers the travel order. Every reconstructed line starts and ends at the corresponding stop coordinates exactly and uses every source fragment. One bus 17 leg in each edition contains a loop with two possible traversals. The exporter chooses one deterministically. Across June bus, shuttle bus and trolleybus legs with a nonzero recorded distance, the absolute length difference has a median of 0.42 m and a 95th percentile of 1.79 m. June local checks include bus 8 between the main railway station and Tsvetnoy Proyezd, bus 112 to Tolmachevo and bus 119 to Kubovaya. Directional routes in these historical files describe the snapshot. The files do not supply verified current departure times.

The source uses a legacy string encoding. The decoded names can contain case, number and punctuation ambiguities. The private inventory retains each encoded text record as hex after the column XOR transform. It retains source SHA-256 values, table offsets, route and direction keys, physical stop keys, source geometry offsets and fragment IDs.

## Sources and runtime

The checked-in `apps/web/public/world/transit/network.json` uses the pinned regional OpenStreetMap extract. It contains 3,267 mapped stop objects and 165 usable directional portions out of 184 bus, trolleybus and tram relations. The 136 bus, 19 trolleybus and 10 tram portions each have at least two consecutive served stops on a connected travel path. The `partial` field marks portions whose relation geometry had multiple runs or whose mapped stop sequence was cropped. The audit records 19 unused relations. The source contains 815 platform points tagged with shelter, plus 84 platform points explicitly tagged open. A null shelter value records unknown coverage. Platform position and vehicle stopping position can differ. Timings are modelled. [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)

The municipal and oblast registers are separate services and verification sources. Route numbers overlap between nearby cities, so the terminal pair and stops are needed to match a registry row. The November oblast workbook includes 112 to Tolmachevo and 119 to Kubovaya. The local 2GIS dataset contains these routes, including their direction-specific stopping sequence. The June snapshot cannot establish whether their later registry paths had changed. [Municipal register](https://nskgortrans.ru/downloadDocuments) · [Oblast register](https://mintrans.nso.ru/page/4962) · [2GIS desktop downloads](https://info.2gis.ru/novosibirsk/products/download)

An independent overlap audit identified 689 OSM stop objects with an unambiguous name-and-location match in the June 2GIS inventory. 43 more had multiple candidates. The directional audit matched 88 OSM portions to 2GIS trips, comprising 63 bus, 18 trolleybus and seven tram portions. Four had multiple candidates. Stop matching requires the same normalized name within 30 m and a lead of at least 5 m over the second candidate. Route matching requires the same mode and route number and an ordered spatial overlap for at least three stops and half the public portion, with better agreement in the direction of travel. The comparison stores the matched IDs and ambiguous candidates locally. Disagreement can reflect mapped dates, stop placement and the extent of the public portion.

Run from the repository root. The first two commands produce the private inventory and a matching runtime schema for local use. The third regenerates the checked-in OSM network from the local regional OSM SQLite inventory. The JSON coordinates use EPSG:32644 with the world origin at E622720 and N6099712, and X east and Z south.

```powershell
python -B tools/geo/dgdat-transit.py --source 'C:/!Claude/2GIS-Novosibirsk/2026-06/Data_Novosibirsk.dgdat' --output local/transit-2gis-2026-06.json
python -B tools/geo/build-transit-network.py --dgdat-inventory local/transit-2gis-2026-06.json --output local/regional-transit-2gis.json
python -B tools/geo/build-transit-network.py --osm-db local/research/regional-transport/osm.sqlite --output apps/web/public/world/transit/network.json
python -B tools/geo/compare-transit-networks.py --dgdat-network local/regional-transit-2gis.json --osm-network apps/web/public/world/transit/network.json --output local/transit-source-comparison.json
```
