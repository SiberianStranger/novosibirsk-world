# P3 passenger geodata

The [manifest](../../apps/web/public/world/p3/manifest.json) identifies the transit payload and the retained exterior pocket for the original surface extent. World coordinates use EPSG:32644, local X east, Z south, origin E 622720 and N 6099712.

## Bus 8 towards Tsvetnoy Proyezd

The municipal register lists Dom Lenina immediately before the Mayakovsky cinema in this direction. The corresponding OSM route is relation 1694925. The two platform nodes are west of the southbound one-way carriageway of Krasny Prospekt. The reverse service is relation 1694926 and serves different platforms. Its Mayakovsky platform is now inside the expanded bounds at `[170.74,534.40]`. The playable bus service follows the southbound route. [Municipal route register, 54АВ08/0116](https://nskgortrans.ru/downloadDocuments/download?name=9d7167d6ff0992263108349a3b6e8f60&type=pdf), [OSM route](https://www.openstreetmap.org/relation/1694925).

| Stop | Platform X,Z | Centreline stop X,Z | OSM platform and stop IDs |
| --- | --- | --- | --- |
| Дом Ленина | `[46.59,101.46]` | `[58.91,102.43]` | 408781372 and 9465131747 |
| Кинотеатр Маяковского | `[106.02,410.41]` | `[112.01,409.91]` | 408781373 and 9465131749 |

The mapped centreline is 312.05 m between the stops, along ways 173302579 and 264491952. The OSM stop position marks a route point on the road. The game bus door and lane offsets are estimates. Both passenger platforms are inside P2.

## Metro towards Zayeltsovskaya

OSM relation 7733914 shows Krasnyi Prospekt as the next station after Ploshchad Lenina in this direction. The projected track stop for Ploshchad Lenina is `[36.99,-117.35]` and that for Krasnyi Prospekt is `[-198.72,-1380.13]`. The mapped section of way 27070583 is 1,284.59 m in plan. Tunnel grade and depth are unmeasured. The station center `[-201.43,-1365.43]` is a separate map reference. [Operator map](https://nsk-metro.ru/map), [OSM rail route](https://www.openstreetmap.org/relation/7733914), [OSM station group](https://www.openstreetmap.org/relation/7591092).

Exit 6 opens onto the east side of Krasny Prospekt at building 66 and Krylova 7. The entrance node `[-148.43,-1258.94]` is part of the building perimeter. Place the player at the exterior sidewalk node `[-148.09,-1256.19]`, 2.77 m away along mapped footway 919173345. The exit is identified by a separate visible marker. The data does not specify a measured opening, a walkable interior or indoor elevation. Exit 5 is also mapped in the pocket, but the ways connected to its portal are tagged as covered and underground. It was not selected as a street spawn. [Exit 6 and connected ways](https://api.openstreetmap.org/api/0.6/node/775791497/ways), [OSM exit 6](https://www.openstreetmap.org/node/775791497).

Exit 6 and its exterior approach are inside cell `c-1_-5` of the expanded district. Surface collision and rendering use the same world as Lenin Square. The original 256 × 256 m pocket contains 29 buildings, four ground surfaces, 30 road fragments and 22 pedestrian fragments. The game retains the pocket as a fallback for the original district extent. The Square-compatible record includes the original P1 keys for existing clients.

## Reproduce the exterior

The importer uses Python standard libraries and the existing P2 projection. Its source is a [bounded OSM map request](https://api.openstreetmap.org/api/0.6/map?bbox=82.9158,55.0388,82.9208,55.0422), saved to `local/research/p3/krasnyi-prospekt-2026-11-28.osm` with SHA-256 `34d73d8a78afa290859e3468293d8e970698ba67aa3fca60ba6b38893855ae95`. The recorded snapshot contained 1,336 nodes and 205 ways. Two incomplete multipolygons were omitted. The data does not establish conditions on the historical summer date. The street pocket SHA-256 is `df14d28d8d667411d4d48a12796c850b72f3646274ef3be704a4b9439c0d086c`.

```powershell
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python -B -X utf8 tools/geo/p3_metro_pocket.py
```

The source files and data package are distinct. The published coordinates and map geometry are © OpenStreetMap contributors, licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Rendered access, bus boarding fit and traversal between game scenes still require verification in the client.
