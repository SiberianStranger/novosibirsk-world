# Ob bridges at the 2021–early 2022 cutoff

The three road bridges use the existing mapped approaches and a continuous authored deck, with the two directions sharing a longitudinal profile. The adjacent metro bridge is a closed railway gallery. Bridge coordinates are in the game's EPSG:32644 frame and the vertical profile is in the game datum.

| Bridge | Sources and geometry |
| --- | --- |
| Oktyabrsky | The original Communal bridge opened in 1955. The historical account describes seven river spans, cast iron railings and lamp posts. The model uses steel haunches and latticed span members, concrete piers, six traffic lanes and edge sidewalks. OpenStreetMap centreline ways [23523374](https://www.openstreetmap.org/way/23523374) and [245938154](https://www.openstreetmap.org/way/245938154). [Novosibirsk regional library](https://new-old.ngonb.ru/calendar/detail.php?ELEMENT_ID=65772) |
| Dimitrovsky | The second road crossing opened in 1978. The municipal archive records the Sibgiprotrans approach design and welded metal span system. The six spans on seven supports use closed steel side girders in the model. OpenStreetMap ways [23329634](https://www.openstreetmap.org/way/23329634) and [245939299](https://www.openstreetmap.org/way/245939299). [Municipal archive](https://novo-sibirsk.ru/upload/archive/%D0%94%D0%B8%D0%BC%D0%B8%D1%82%D1%80%D0%BE%D0%B2%D1%81%D0%BA%D0%B8%D0%B9%20%D0%BC%D0%BE%D1%81%D1%82__.pdf#page=10) |
| Bugrinsky | The 2014 crossing has a red twin network arch, six lanes, a median and elevated approach viaducts. The 380.86 m survey interval between supports 5 and 6 starts 296.33 m from the left abutment. The model uses a roughly 70 m arch rise. OpenStreetMap ways [71504524](https://www.openstreetmap.org/way/71504524) and [306815411](https://www.openstreetmap.org/way/306815411). [Stroyproekt project brochure](https://www.stpr.ru/upload/iblock/708/edzlutyi314edp84xcpsllosokf8tztb/Stroyproekt-web-brochure.pdf#page=14) · [Survey of the arch installation](https://geosib.sgugit.ru/upload/geosibir/sborniki/2015/%D0%93%D0%B5%D0%BE%D0%B4%D0%B5%D0%B7%D0%B8%D1%8F-%D0%B3%D0%B5%D0%BE%D0%B8%D0%BD%D1%84%D0%BE%D1%80%D0%BC%D0%B0%D1%82%D0%B8%D0%BA%D0%B0-%D0%BA%D0%B0%D1%80%D1%82%D0%BE%D0%B3%D1%80%D0%B0%D1%84%D0%B8%D1%8F-%D0%BC%D0%B0%D1%80%D0%BA%D1%88%D0%B5%D0%B9%D0%B4%D0%B5%D1%80%D0%B8%D1%8F-%D0%A2.1.pdf#page=76) |
| Metro bridge | The covered double-track crossing follows the nearby Oktyabrsky alignment. The historical engineering account describes the closed metal river girder and 33 m approach girders with a protective gallery. The current asset models the gallery, its roof, side panels and supports. [Metrostroy engineering report, 1982](https://www.metro.ru/f/1/library/metrostroy/ms-1982-04.pdf#page=21) |

The mapped source is attributed to OpenStreetMap contributors under ODbL. Plans and photographs were used to derive original geometry. Deck elevations, exact column shapes, some earthwork widths and the visual details of barriers were reconstructed from the historical dimensions and the existing terrain. The coarse DEM records the surrounding terrain at different vertical scales inside and outside the legacy district. The authored grade reconciles those surfaces at the approach, and the locally corrected Bugrinsky approach terrain removes DSM ridges that otherwise protrude through the carriageway. [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)

The modern Novo-Nikolayevsky crossing has two excluded river carriageways, `910048955` and `910048956`. Its late approach flyovers are filtered by their source way IDs. The western road network retains the earlier at-grade streets. The river crossing stays blocked even at gaps in the older water polygons. [2021 work-in-progress footage](https://www.youtube.com/watch?v=hwvejPQz-oQ) · [Opening notice from the concessionaire](https://t.me/s/vis_group?before=3084)

## Verification commands

```powershell
npm test
npm run build
node tools/lab/ci-browser.cjs docs/play ob-bridges
node tools/lab/ci-browser.cjs docs/play architecture-survey ob-bridges-poses.json
```

The focused route suite drives all three road bridges in each direction with the production Rapier vehicle. Each pass starts and ends on the ordinary road beyond the authored deck. The script reinstantiates the native chassis from an exported and parsed checkpoint in mid-crossing. It records four wheel contacts, lateral offsets, tile residency and comparison against the common deck profile. It also casts down to and below the deck, checks the outer rail and tests the live crossing guard for the modern bridge. The WebGL scenario exercises keyboard road travel across the three seams, file export/import and a moving view under the Oktyabrsky bridge. The survey compares the paired center spans, the covered metro gallery, the arch and the piers. [Route suite](../../tests/routes/ob-bridges.test.ts) · [Survey plan](../../tools/lab/ob-bridges-poses.json)
