# Central Novosibirsk Architectural & Streetscape Upgrade (0.5.8)

## Scope & Historical Epoch

This note documents the 0.5.8 geometry, facade measurement, and streetscape upgrade across Ring 1 (Lenin Square, Theatre Square, and the Opera House — *«Театр оперы и балета»* / *«Оперный театр»*) and Ring 2 (the central radial corridors along Krasny Prospekt, Ordzhonikidze, Deputatskaya, Kamenskaya, Michurina, Serebrennikovskaya, Lenina, and Sovetskaya).

- **Target historical baseline:** End of January 2022 (`2020–January 2022` street-level photography and verified pre-2022 architectural fabric).
- **Post-January-2022 source discipline:** Where later photographs (late 2022–2026) were consulted to cross-check masonry bay counts or roof geometry, only durable pre-2022 structural architecture was used; post-January-2022 temporary banners (such as the 2025 Lenin House centenary banner), winter plaza arches, and post-2022 commercial screens were excluded.
- **Performance & night-lighting preservation:** All 13 rectified photo-window masks (`7,656,928` mask bytes, `423` rooms) remain unchanged, while newly detailed central landmarks, Ring 2 frontages, and park post lanterns expose `userData.nightEmission` hooks for twilight and night rendering. Shared material caching reduced redundant material instances across both `makeSquarePerimeter` and `makeOperaFrontages`.

---

## Before vs. After Geometry & Material Budget

Measured via headless Three.js geometry traversal across `lenin-square.json` and the central P2 cell grid (`x = -2..2`, `z = -6..2`) from baseline `3d11cea`:

| Module / Pass | Baseline Meshes | Upgraded Meshes | Baseline Materials | Upgraded Materials | Baseline Triangles | Upgraded Triangles | Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `makeOpera()` (`landmarks.ts` + `theatre-detail.ts`) | 10 | 13 | 10 | 13 | 33,780 | 79,554 | Added lantern-globe night emissive material, oxidized copper foyer sheet roof, and oxide-red flagpole mast (+3 draw calls). |
| `makeMonument()` (`landmarks.ts`) | 4 | 4 | 4 | 4 | 17,102 | 17,186 | Added stepped plinth base molding and vertical granite ashlar joint lines (+0 draw calls). |
| `makePlazaLandscape()` (`plaza-landscape.ts`) | 7 | 7 | 7 | 7 | 1,740 | 4,200 | Added granite flowerbed curb coping, multi-slat benches with cast-iron frames, and cylindrical litter bins (+0 draw calls). |
| `makeSquarePerimeter()` — `mass` (17 buildings) | 98 | 124 | 86 | 75 | 24,250 | 31,532 | Shared `(color, roughness)` material cache cut **11** `mass` materials despite adding hipped roofs, dormers, and multi-wing elevations. |
| `makeSquarePerimeter()` — `detail` (17 buildings) | 38 | 64 | 35 | 40 | 20,628 | 30,640 | Added balustrades, canopies, oriel hoods, corner LED clock, stairwell mullions, and chimney stacks. |
| `makeOperaFrontages()` — `close` (`< 128 m` LOD) | 31 (10 groups / 19 IDs) | 175 (44 groups / 63 IDs) | 31 | **5** | 181,705 | 620,729 | Expanded `4.4x` in group coverage while cutting unique materials from **31 down to 5** (`-83.9%`); only ~4–6 groups sit within `128 m` at once. |
| `makeOperaFrontages()` — `far` (`>= 128 m` LOD) | 10 (10 groups) | 44 (44 groups) | 10 | **1** | 16,145 | 48,953 | Distant LOD across all 44 groups shares **1** vertex-colored material (`< 8%` of close triangle count overall, `< 50%` per group). |
| `makeOperaStreetDetails()` (`opera-street-details.ts`) | 5 | 11 | 5 | 11 | 1,032 | 20,399 | Added curbside guardrails, 7 zebra crossings, Harp Plaza + muse statue, North Pavilion, park post lamps, exhibition colonnades, Honor Board, and poster pillars. |

---

## Ring 1 — Opera House, Theatre Square & Lenin Square Perimeter

### 1. Opera House (*«Театр оперы и балета»*, `way/25642973`, Krasny Prospekt 36)
- **Sources:** 1980 architectural measurement passport plans/elevations, Wikimedia Commons `File:Novosibirsk OperaTheatre 0817.jpg` (2021-06-04), `File:Novosibirsk KrasnyPr Opera Theatre 07-2016.jpg` (2016-07-23), `File:Главный вход... Ноябрь 2015.jpg`, `File:Купол главной сцены... Ноябрь 2015.jpg`, and 2021–early-2022 Theatre Square panoramas.
- **Measured upgrades (`theatre-detail.ts`, `landmarks.ts`):**
  - **West Portico (`12` front piers + `4` return piers on `4.73 m` module):** Stepped granite plinth moldings, 4-sided vertical pilaster fillets, sculpted dark charcoal Corinthian/composite capitals with corner volutes, eye-level bronze playbill frames on the 6 central piers, coffered portico soffit (`12` transverse + longitudinal beams), stepped central attic linking the two flanking pylons, open stone vertical-baluster roof balustrade with pier pedestals, and 3 tall suspended theatre repertoire banners in bays `B4`, `B6`, `B8`.
  - **Vestibule Front Wall (`x = -79.6 m`):** 5 rectangular bronze-glazed entrance portals with stone architraves and cornice hoods, circular sculpted crest medallion centered above `B6`, `3×4`-pane upper foyer windows, 2 flanking semicircular-arched niches (`i = ±3`), and 2 outer secondary service bays (`i = ±4`).
  - **Curved Auditorium Gallery (`curvedBays`):** Colossal engaged columns with charcoal capitals, tripartite ground gallery lights, molded 2nd-floor window architraves, 3rd-floor recessed loggias behind stone balustrades, and continuous modillion cornice.
  - **2-Tier Drum, Dome & Stage Wings:** 44 lower-drum arched lunettes with paired pilasters, modillions, and open attic balustrade crowned by turned stone vases every second axis; 40 upper-drum tripartite colonnade bays with stone piers and dentils; dome crown oculus cap and oxide-red spire flagpole; oxidized copper-brown standing-seam sheets on the two west foyer pitches; 4-storey north, south, east, and west elevations on the 39 × 23 m stage wings (including central staff portals with canopies on the outer north/south 25 m end walls); 4-sided slit frieze atop the 41 m eastern fly tower; night-emissive forecourt 5-globe lanterns (`nightEmission = 1.65`) and subtle vestibule window glow (`0.28`).

### 2. Theatre Square & Lenin Monument (`plaza-landscape.ts`, `landmarks.ts`, `opera-street-details.ts`)
- **Sources:** `File:Novosibirsk OperaTheatre 0817.jpg` (2021), `File:Novosibirsk KrasnyPr Opera Theatre 07-2016.jpg` (2016), and pre-2022 overhead/street views.
- **Measured upgrades:**
  - Granite curb coping around the central axial flowerbed and north/south parterre beds, 7-slat wooden benches with dark cast-iron end frames and center armrests, and stepped cylindrical aggregate litter bins (`plaza-landscape.ts`).
  - Vertical pedestal plinth molding and ashlar joint lines on `makeMonument()` (`landmarks.ts`), preserving all horizontal ray-probed memorial surfaces.
  - **South Circular "Harp" Plaza (`[258, -85]`):** Granite-curbed circular court (`r = 6.6 m`) with 6 alternating floral and light-stone radial wedges, stepped white cylindrical pedestal, classical white muse figure, and 3 perimeter benches (`opera-street-details.ts`).
  - **North Park Pavilion (`[244, -221]`):** Octagonal granite pad, 8 classical cream columns, entablature ring, and dark-zinc octagonal roof.
  - **Park Post Lamps, Fences & Exhibition Stands:** 8 tapered park post lanterns (`nightEmission = 1.55`), low black cast-iron lawn borders behind the central benches, 4 white-canopy photo exhibition stands along the SW diagonal walk, and the east Michurina wrought-iron service fence on cream stucco piers with clipped hedge.

### 3. Lenin Square Perimeter & Lenina 2–6 (`square-perimeter.ts`, `centre-*.ts`)

| OSM ID | Building / Address | Verified Storeys / Height | Key Architectural Upgrades | Primary Dated Sources |
| :--- | :--- | :--- | :--- | :--- |
| `way/25643039` | **Lenin House** (Krasny Prospekt 32) | 3F + attic (`16.0 m`) | Warm cream-ivory palette; open stone portico balustrade; 7 arched attic windows with raised archivolts & keystones; bronze frieze bar; 4 corner roof obelisks + side roof balustrades; central oak portal + iron ground grilles; 7 steps with cheek blocks; **3-storey pilastered side/rear wings** with paneled parapets; 2 white columned forecourt exhibition pavilions + SW *«Городская доска почёта»* monument wall. | `File:Дом Ленина, вид со стороны Первомайского сквера.jpg` (2013), 2021–2022 square views |
| `way/29160127` | **City Hall** (Krasny Prospekt 34) | 5F (`24.8 m`) | Corner pilaster LED clock/thermometer housing (`3400 K` / red emissive digits) on SW Krasny/Deputatskaya pilaster; exterior north/east courtyard wings (`rearWings`) with 2F granite socle, 5F regular glazing, pilasters, and crown cornice. | 2021–early-2022 Krasny/Deputatskaya views |
| `way/77790917` | **Gosbank** (Krasny Prospekt 27) | 3–5F (`22.5 m`) | Projecting full-height glazed Constructivist corner stairwell on south Lenina face, secondary casement column + cantilevered service canopy, 4 × 3 muntined hall windows, attic vents. | Pre-2022 south/east Gosbank views, `archportal.nso.ru` |
| `way/29110441` | **Oblpotrebsoyuz** (Krasny Prospekt 29) | 3–4F (`20.0 m`) | Curved projecting white concrete entrance canopies over both Krasny Prospekt portals, 3-sided cornice hoods & plinth aprons on all 6 faceted shopfront bays, recessed spandrels, steel downspouts. | 2020–early-2022 Krasny Prospekt views |
| `relation/339464` | **Business House** (Krasny Prospekt 25) | 4F (`16.4 m`) | Constructivist corner staircase risalits (`+1.96 m`) with triple clerestory openings, open steel pipe balustrades atop ground gallery and 5-bay central projection (preserving unobstructed `±0.35 m` shopfront depth), outer bronze portals, and pier-grouped Lenina/Pervomaisky elevations. | `File:Деловой дом, Новосибирск 1..4.jpg` (2016–2018) |
| `way/164581838`, `164581840`, `164581843` | **Bulgarian House** (Ordzhonikidze 23) | 6–9F (`19.2–28.8 m`) | Horizontal rustication joints on 4 m stone base, alternating wide paired-sash and narrow single-sash upper bay rhythm, wide semicircular arched mansard loggias on avenue wing. | `nsk.novosibdom.ru/node/2186`, early-2022 Ordzhonikidze view |
| `way/29187533` | **Ordzhonikidze 27** | 9F (`28.8 m`) | `26` bays across `99.47 m`, dark stone pilastered ground commercial podium, belt course above 2F, 5 stairwell columns, alternating balcony stacks, crimson pitched hip roof (`addHipRoof`) + 6 chimney stacks. | `File:Ordzhonikidze street in Novosibirsk.jpg` (2014), `File:Marriott, Novosibirsk 1.jpg` (2013) |
| `way/54046017` | **Ordzhonikidze 25** | 9F (`28.8 m`) | `8` bays across `26.6 m`, dark commercial podium + east archway, stacked balconies, silver-grey pitched hip roof (`addHipRoof`). | Pre-2022 square north-east views |
| `way/54046020` | **Deputatskaya 38** | 7F (`22.4 m`) | Split 2-section elevation (`82.44 m`): west 17 bays in warm grey-olive stucco with paired-bay pilasters, top frieze windows, carriageway arch, crimson hipped roof + 5 chimneys; east 5 bays in cool light-grey stucco with rounded-arch stairwell strip. | `File:Улица Депутатская (Новосибирск) 8.jpg` (2016), early-2022 Deputatskaya views |
| `way/45311830` | **Lenina 2** (Gosbank wing) | 3 tall F (`14.1 m`) | Deep terracotta plaster (`#994235`), `8` bays across `33.28 m`, full-height vertical stairwell glazing slot at east Gosbank junction, dark socle, downspouts, stepped crimson hipped roof. | `File:Lenin Street, Novosibirsk 11.jpg` (2021) |
| `way/45311829` | **Lenina 4** | 5F (`16.0 m`) | 2-storey dark-grey horizontally rusticated base (`6.55 m`) with retail portals & projecting canopies, projecting pale stone belt cornice above 2F, 3 upper grey-olive stucco floors (`11` bays), silver-grey hipped roof with **2 curved front dormers**. | `File:Lenin Street, Novosibirsk 11.jpg` (2021) |
| `way/45311828` & `way/29109914` | **Lenina 6 / Sovetskaya 18–20** (Textile Syndicate) | 3–4F (`12.8–14.2 m`) | Dark charcoal-olive Constructivist plaster (`#575a54`) with crisp white window architraves and white cornice, 4F on Lenina + 3F tall bays with projecting solid-parapet balconies on Sovetskaya, bevelled corner stairwell glazing. | `File:Улица Советская, Новосибирск 3.jpg` (2014), `nsk.novosibdom.ru/node/340` |

---

## Ring 2 — Outward Central Corridors (`opera-frontages.ts`)

`makeOperaFrontages` was expanded from **10** groups (`19` IDs) to **44** LOD-managed groups (`63` unique OSM footprints, 100% disjoint from `perimeterCoverage`, `stationArchitectureIds`, `kalininaCoverage`, and standalone landmarks), sharing just **5** materials at `< 128 m` and **1** material at `>= 128 m`:

1. **Immediate Opera East & Deputatskaya / Ordzhonikidze / Kamenskaya / Michurina (`18` groups):**
   - `way/54046019` (**Deputatskaya 36/38 City Hall annex**): Measured 7-axis brown-buff ashlar facade (`5F` + 3-vent attic frieze, `1F` dark granite base, axis-2 2-column Tuscan portico, axes 3–4 red-granite wheelchair ramp + rail, axis-6 courtyard archway, `7×4` six-pane windows).
   - `way/144034806` (**Ordzhonikidze 31, Marriott**, `File:Novosibirsk Marriott Hotel 01.jpg`, 2017): 2F pinkish-granite arched base, cantilevered SE porte-cochere + 4 white flagpoles, colossal cream pilasters, 10F crown.
   - `way/113973665` (**Ordzhonikidze 35/37**, `File:Ordzhonikidze Street 37, Novosibirsk 01.jpg`, 2017): 5F Stalinist block, 8 measured south bays, balconies on bays `1, 3, 6, 8`, blank ochre west gable end, pitched roof.
   - `relation/17800084..86` (**First Polyclinic**, Serebrennikovskaya 42, `File:Поликлиника ул. Серебренниковская, 42 Новосибирск 1.jpg`, 2012): Constructivist sage-grey plaster, 12-pane windows, stepped entrance canopy + period sign.
   - `way/350622678` + `29316793` (Ordzhonikidze 33 & 33/1), `way/29160890` (Michurina 4 River College, 5F), `way/53266676` (Kamenskaya 30), `way/405344349` (Kamenskaya 32), `way/29237695` (Deputatskaya 50, red brick + green mansard hip), `way/29237693` (Kamenskaya 26–28, 10F), `way/29316848` (Kamenskaya academic block), `way/53266675` + `144131979` (Deputatskaya 48 & 48/1), `relation/1320254` + parts (Deputatskaya 46 Citycenter 23F curtain tower), `way/54046015` (Deputatskaya 38 south 6F wing), `way/453977121` + `relation/6717429` (Gorky college wings), `way/29160143` & `relation/16030693` (Serebrennikovskaya 37–39 3F Stalinist + 10F tower, `File:Улица Депутатская (Новосибирск) 4.jpg`, 2014), `relation/6717428` (*«Дом Актёра»*, Serebrennikovskaya 35, 2F arched heritage hall).

2. **Lenina Street & Sovetskaya Corridor (`9` groups):**
   - `way/29109874` (**Hotel Tsentralnaya**, Lenina 3, `File:Lenin Street, Novosibirsk 6..11.jpg`, 2021): 6F, 2F dark-grey horizontally grooved rusticated base with shopfronts, white belt cornice, 4 upper buff-brick floors.
   - `way/1156910388` (**Lenina 3 west pavilion**, `File:Lenin Street, Novosibirsk 9.jpg`, 2021): 1F dark brick & glass pavilion with vertical black steel fin ribs.
   - `relation/194981` (**Main Post Office**, Sovetskaya 33 / Lenina 5, `File:Nsk sovetskaya 33.jpg`, 2021-09-26): 4 tall floors (`16.0 m`), dark granite plinth, arched 1F bays, colossal pilasters, 24-pane Constructivist windows.
   - `way/94532795` (**Cinema Pobeda**, Lenina 7, `File:Pobeda cinema in Novosibirsk.jpg`, 2013 & `File:Кинотеатр "Победа", Новосибирск.jpg`, 2016): **8 Corinthian columns** (`10.2 m` entablature) + 4 film banners along the portico edge, 1-storey curved arched wings, and **13.2 m dark reflective glass cinema hall** behind the portico.
   - `way/29110130` (**Glinka Conservatory**, Sovetskaya 31, `File:NSC named Glinka.jpg`, 2018): 4F, 11 bays on Sovetskaya, olive-taupe 2F base + cream-white 2F upper tier, central 4-column Ionic portico + arched 3F window.
   - `way/29187487` (**Palace of Labor / SGUWT**, Shchetinkina 33, `File:Дворец труда.JPG`, 2013): Sage-green Constructivist body with continuous white sculptural bas-relief frieze band between 3F and 4F.
   - `way/29109950` (**Lenina 12 / Sovetskaya 35**, `File:Улица Ленина, Новосибирск 1.jpg`, 2015 & `File:Улица Советская, Новосибирск 3.jpg`, 2014): 5F yellow-ochre wing with dark ground salon fascia + **12-storey (`38.8 m`) corner tower** on the SW wing.
   - `way/29109989` + `589931666` (**Universam**, Lenina 10, `File:Улица Ленина, Новосибирск 1.jpg`, 2015): 1F glazed supermarket + raised white corrugated fascia parapet + red right entrance canopy.
   - `way/29110135` (**Sovetskaya 23–25**, `File:Nsk sovetskaya 25.jpg`, 2021-09-26).

3. **Krasny Prospekt North & South Corridors (`17` groups):**
   - **North:** `way/72994601` (**Piramida**, KP 29/1, 2022 `File:Красный проспект, Новосибирск 31.jpg`), `way/442891933` (**KP 31–33**, 5F with 2F dark-teal glass commercial gallery, 2022 `File:Красный проспект, Новосибирск 31.jpg`), `way/29187555` (**KP 40**, 2021 `File:Красный проспект, Новосибирск 27.jpg`), `way/59475412` + `59475413` (**KP 42–44**, 2019 `File:Красный проспект, Новосибирск 42.jpg`), `way/114434550` (**Hotel Oktyabrskaya**, 12F buff-brick tower + `45.8 m` penthouse shaft with giant circular oculus), `way/29110585` (**KP 49–51**, 2019 `File:Новосибирск, Красный проспект, 49, 1..3.jpg`), `way/29187725` + `29187640` (**Dom Byta 7F & Gymnasium #1 4F**, KP 48–50, vertical curtain ribs), `way/53625489` (**House of Officers**, KP 63, 2016 `File:Novosibirsk Officers House 07-2016 img1..2.jpg`, red-brick/ochre 3F with central 4-column portico over carriageway arch).
   - **South:** `way/350617610` + `relation/18311732` (**BC Buton**, KP 17/2, 2017 `File:RU Novosibirsk Saint Nicholas Chapel 0002.jpg`, 10F dark glass with champagne-gold diagonal lattice mullions), `way/36917866` (**Arnold Kats State Concert Hall**, KP 18/1, 2017 `File:Arnold Kats State Concert Hall, Novosibirsk 01.jpg`, dark glass curtain + disc-canopy steel columns + cream box portico), `way/25643579` (**Mayakovsky Cinema**, KP 15, 1971 cantilevered 2F glass vitrage over recessed lobby), `way/39212535` + `1160891129..30` (**Buzolina 2F red-brick house + 14F towers**, KP 15/1, 2012 `File:Доходный дом Н.В. Бузолиной... 3.jpg`), `way/29228645` (**Russo-Asiatic Bank**, KP 13), `way/25643017` + `1253939768..70` (**Globus Youth Theatre**, Kamenskaya 1, `File:Театр Глобус - panoramio (1).jpg`, 2011, curved white-marble drum + porthole oculi + asymmetric slate saddle + **`23.1 m` white-marble sailboat fin**), `way/36917868` (**Clock House**, KP 11, 6F Constructivist corner balconies + rooftop clock tower), `way/38907536` (**Regional Library**, Sovetskaya 6), `way/30773222` (**Oblast Administration**, KP 18).

---

## Explicit Estimates & Remaining Unknowns (Rule 14)

1. **Unphotographed Inner Courtyards:** Rear courtyard elevations of `way/29187533` (Ordzhonikidze 27 north yard), `way/45311828` (Textile Syndicate inner yard), `way/29160890` (Michurina 4 portal canopy), `way/53266676` (Kamenskaya 30), and `way/405344349` (Kamenskaya 32) are occluded from public street photography; they use the building's verified upper-floor bay spacing and material palette without invented commercial signage.
2. **Relief & Moulding Depths:** Window reveal depths (`0.065–0.23 m`), cornice projections (`0.24–1.48 m`), and balcony slab depths (`0.82–0.92 m`) are architectural scale estimates calibrated against façade photographs rather than laser scans.
3. **Visual Superstructures Above Flat OSM Tags:** On multi-volume landmarks whose single OSM polygon carries only the lower podium height (`way/94532795` Cinema Pobeda `6.4 m` -> `13.2 m` rear hall; `way/25643017` Globus Youth Theatre `9.6 m` -> `23.1 m` sailboat fin; `way/29109950` Lenina 12 `16.0 m` -> `38.8 m` SW tower; `way/114434550` Hotel Oktyabrskaya `38.4 m` -> `45.8 m` oculus shaft), visual superstructures are reconstructed in `opera-frontages.ts`, while underlying physical terrain roof colliders continue to read the published world JSON heights until world tile re-export.
