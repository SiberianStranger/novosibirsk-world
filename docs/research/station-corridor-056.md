# Lenin Square to Novosibirsk-Glavny

The normal city scene loads authored street-facing geometry from the Lenin Square approach through Vokzalnaya Magistral, Lenina Street and Garin-Mikhailovsky Square. The shared P2 grid, road graph and save coordinates carry over. Authored skins replace the public footprint buildings by OSM ID. The view from the road stays continuous across the earlier P2 cell boundary.

## Evidence and reconstruction

Owner frames 24–31, 38–45 and 48–50 use 2022 panoramas. Frames 32–37 use 2025 views and inform durable architecture, paving and the railway evergreens. Frames 46–47 use 2026 views and inform the suburban terminal silhouette. Shop names in the younger views carry lower confidence and the billboard designs are illustrative. The runtime atlas uses original text and sign artwork. The source panoramas and private 2GIS data remain local.

| Street or object | Map outline | Owner frames | Modeled features |
| --- | --- | --- | --- |
| Sovetskaya corner and eastern end | `29110534`, `62190684`, `164581838` and adjoining parts | 24–27 | Cornices, shop fronts, tinted paving, lamps and cross-braced railing |
| BCS at Sovetskaya 37 and adjacent retail wing | `256315024`, `53060222` | 24–30 | Ribbon glazing with mullions, alternating pane tones, sill-mounted units, roof lettering, low continuous shop frontage and projecting awnings |
| Railway offices at Vokzalnaya 14 and 12 | `29110344`, `52078726`, `52078722`, `476207207`, `476207208` | 29–33 | Faceted curved corner, ochre and limestone shades, dark red plinths, pilasters, windows, blue spruce row and double-globe cast-iron lights |
| Houses 19, 15 and 13 | `29161071`, `124087636`, `124087635` | 28–35 | Fenestration by row, masonry bands, portals, projecting balconies where the facade has them, and low shop bands |
| Red-brick residential block and Bonanza at 10/1 | `52078698`, `48119749` | 35–38 | Red-brick upper mass, stepped footprint, lighter string courses, low charcoal glass frontage and mounted tenant lettering |
| Long residential and retail blocks west of Dimitrova | `121153866`, `29110432`, `45017416`, `52078495` and adjoining parts | 39–42 | Gray-panel rows, brick stair cores, glazed and open balconies with separate decks and returns, commercial plinths and roadside furnishings |
| Marins Park Hotel and retail perimeter | `89459496`, `121153930`, `89459500`, `121153926`, `226082645` | 43–45, 50 | 74 m map height, 23 hotel floors, window grid, podium glazing, parapet mounts and separate shops. Apelsin's facade opens at metro exit 2 |
| Square residential fronts and Chelyuskintsev 86 | `45017420`, `52078535`, `48119746`, `48119748` | 45, 48, 50 | Dark stone front, cornices and classical pediment, low light-colored corner front with a tall glazed bay |
| Novosibirsk-Glavny | `25643412`, `1255637747`, `1255637748` and associated parts | 46, 48–49 | Mint and limestone exterior, one tall glazed arch, two smaller arches, wing pilasters, cornices, roof signage, lower rusticated front, courtyard and ornate railings |
| Suburban terminal | `52078520`, `1255699239`, `1255699243`, `1255699244` and adjoining parts | 46–47 | Green roof, mint exterior, entrance framing, four clock faces and pointed turret. The facade opens at metro exit 3 |

The corridor adds carriageway lane bands, markings in mapped parking polygons, silver cross-braced barriers, ticket-square furniture, pedestrian and parking signs, framed advertisements and trolley suspension wires. Bricked and gray sidewalk strips use mapped footways and stay clear of the carriageway. Road widths and turning geometry retain the P2 estimates. Individual furniture coordinates and planting intervals are reconstructed.

The low court follows the axis of `way/25643412`, adjacent to `way/405359142` and `way/45017429`. The 43.33 m cut is 31.82 m wide. The estimated floor is 4.035 m below the upper paving. Twenty-four treads and two flanking ramps use one mesh definition for rendering and Rapier support. The ramps meet below the inner guard rails so a person can turn from the lower level and climb back to the plaza. The metro owns entrance structures and subsurface circulation. The lowered railway court is outside the four metro entrance locations. Railway concourses and rail platforms are outside this exterior pass.

Window rows and light fixtures use material batches. Mounts, cornices, sills, balcony slabs and side returns have their own geometry. Far facades retain the footprint, height and glazing rhythm. The 12 m and 17 m transition bands prevent repeated detail changes around the close and distant boundaries. Shadows are cast by the masonry shells and roofs.

## Third-party data and materials

OpenStreetMap footprints, part heights and roads are supplied under ODbL. The prior local 2GIS comparison found 72.64% footprint overlap at the main station and mapped OSM height estimates of 19.2 m for the base and 28.8 m for the tallest parts. The default 8 m values for four railway-adjacent records use photo-counted floor estimates at 3.2 m per storey, shared by the renderer and simulation. These nominal numbers do not constitute a survey of facade heights. [P2 reconciliation](destination-corridors.md#footprints-and-heights) · [OpenStreetMap attribution](https://www.openstreetmap.org/copyright).

The June 2026 2GIS comparison was repeated locally on ten buildings. Intersection over union was 64.92% at the suburban terminal, 62.29% at BCS, 51.77% at the railway office at No. 14, 51.05% at No. 15, 67.75% at No. 10, 85.21% at No. 5, 68.91% at Marins Park, 56.99% at the square's southern block and 50.33% at Chelyuskintsev 86. The tall hotel part has a 79.2 m nominal record compared with the 74 m OSM source. BCS has seven 26.4 m parts compared with the 25.6 m game shell. No. 15 has two nominal 23.1 m parts which support the 22.4 m reconstruction. These comparisons describe two cartographic datasets, with surveyed position and height accuracy still open.

The smaller suburban geometry also uses a September 2021 railway photograph, and the main facade uses a 2016 Wikimedia view for the roof letters and pilaster proportions. [Suburban station photograph](https://railwayz.info/photolines/photo/130614) · [A.Savin facade view](https://commons.wikimedia.org/wiki/File:Novosibirsk_Glavny_Station_07-2016_img1.jpg).

`station-court-stone.webp` is a rectified, de-lit, desaturated and mirrored patch of empty pavement from the 7 October 2012 photograph by Obakeneko, CC BY 3.0 Unported. It supplies stone grain and joints for the reconstructed lower court. Source SHA-256 `6e8542946efd1532d22f30e1f7ffbc3ba45939a558180618f5949eaddacef0b7`. Runtime WebP is 384 × 384, 18,126 bytes, SHA-256 `e7765a3a178e8ff327d1c8b7c830d2e2907e7ce45d9728f54324e55aa674e1c0`. [Original photograph](https://commons.wikimedia.org/wiki/File:Novosibirsk_railway_station_in_the_morning.jpg) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [Reproduction recipe](../../tools/assets/station_court_stone.py).

## Verification

- The native terrain test casts 296 rays across the court, stairs and ramps. Maximum difference between the supporting triangle and analytic walking height is 0.0000072 m. It checks the metro entrance coordinates against the cut and refuses vehicle routing through the lowered court.
- An unassisted Rapier capsule uses ordinary walking velocity through the stairs, across the lower landing and back up the ramp in 71.98 simulation seconds. An earlier test found a lateral ramp step. The finished route and visible guard rails use the ramp's foot and top.
- A single native sedan follows the published road geometry from Ordzhonikidze by Lenin Square to the station-square Lenina approach. It travels 1,453.65 m in 148.07 simulation seconds. The chassis stays above the road and has wheel contact at 1,480 of 1,481 sampled frames.
- The CPU projection of the station layer instantiates 62 OSM replacements and the square furnishings. The tested street cameras submit roughly 47,000–89,000 triangles from the station layer. This excludes the rest of the city, traffic, character models and the WebGL shadow pass. It is independent of cache and device performance.
- The browser scenario imports normal portable saves, checks ground contact at eight street-camera locations, holds W to descend the court stairs, and drives past the railway office with the city sedan. Run it against the built city with `node tools/lab/ci-browser.cjs docs/play station-corridor` on an admitted machine. Public WebGL, Windows and matching photographic-angle acceptance remain to be observed.
