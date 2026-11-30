# Novosibirsk district names in the HUD

The HUD resolves the player's world position against the ten intracity district polygons. Positions within one metre of an edge, or with ambiguous district membership, use the city name. The separately mapped Akademgorodok suburb is shown alongside its district when the player is inside its contour. Outside the city geometry, the existing regional place names and Ob River region fallback still apply.

The list of districts follows the [Novosibirsk city charter](https://novo-sibirsk.ru/about/charter/). The extract combines the OpenStreetMap [city outline](https://www.openstreetmap.org/relation/366544), the matching [urban okrug outline](https://www.openstreetmap.org/relation/1751445) used for verification, the [Akademgorodok suburb](https://www.openstreetmap.org/relation/20981688) and the district relations below. © OpenStreetMap contributors. The standalone [district dataset](../../apps/web/src/novosibirsk-districts.json) is available under the [Open Database License 1.0](https://www.openstreetmap.org/copyright).

| District | OpenStreetMap relation |
| --- | --- |
| Central | [364763](https://www.openstreetmap.org/relation/364763) |
| Dzerzhinsky | [364776](https://www.openstreetmap.org/relation/364776) |
| Zheleznodorozhny | [365341](https://www.openstreetmap.org/relation/365341) |
| Zaeltsovsky | [365385](https://www.openstreetmap.org/relation/365385) |
| Kalininsky | [364762](https://www.openstreetmap.org/relation/364762) |
| Kirovsky | [365403](https://www.openstreetmap.org/relation/365403) |
| Leninsky | [365401](https://www.openstreetmap.org/relation/365401) |
| Oktyabrsky | [364764](https://www.openstreetmap.org/relation/364764) |
| Pervomaisky | [366541](https://www.openstreetmap.org/relation/366541) |
| Sovetsky | [366519](https://www.openstreetmap.org/relation/366519) |

The [Nominatim geometry response](https://nominatim.openstreetmap.org/lookup?osm_ids=R1751445%2CR366544%2CR364763%2CR364776%2CR365341%2CR365385%2CR364762%2CR365403%2CR365401%2CR364764%2CR366541%2CR366519%2CR20981688&format=jsonv2&polygon_geojson=1&polygon_threshold=0&accept-language=ru) was captured on November 30, 2026 at 21:28:42 UTC. Its SHA-256 is `0133e89e48a1b7311e3a51baf2a5f17f93fc5472e14b55ae3350a13bb0f3641f`.

The generator uses the project's EPSG:32644 transformation with the common origin at easting 622720 m and northing 6099712 m. It rounds world positions to whole metres and retains separate polygon parts and inner rings. A geometry check confirmed that the ten projected polygons cover the city outline with zero area overlap and that the Akademgorodok outline lies within Sovetsky District. The HUD reads the bundled data offline.

Regenerate the district dataset from the captured lookup response with the project geometry generator.

```console
python tools/geo/build_novosibirsk_districts.py path/to/district-geometry.json
```
