# Satellite Survey

Run [start-satellite-survey.bat](start-satellite-survey.bat) on Windows. The app uses Python 3.11+, Tkinter, Pillow and websocket-client. Install the two extra packages from the repository root if needed.

```powershell
python -m pip install -r tools/geo/requirements-satellite-survey.txt
```

## Choose the area

The compact Russian interface starts with **Госбанк и Деловой дом** (State Bank and Business House), a small area around Krasny Prospekt 25 and 27. Its saved and CLI name remains `State Bank and Business House`. The default contains both mapped building footprints and a 14 m margin. An 880 × 500 image plan with 15% overlap has **18 frames**. [Business House footprint](https://www.openstreetmap.org/relation/339464) · [State Bank footprint](https://www.openstreetmap.org/way/77790917) · [City listing](https://www.novo-sibirsk.ru/about/for-visitors/attractions/779/)

Choose **Выбрать на карте** (Choose on map). Click to place a corner, drag to pan, roll the mouse wheel to zoom around the pointer, and right-click to undo. **Весь город** (Whole city) fits the municipal boundary, and **К зоне** (Back to zone) fits the selected area. Outline three or more corners in order, select **Сохранить зону** (Save zone), and enter a name. The OpenStreetMap basemap shows detailed streets or the broader region according to the zoom. When its service is unavailable, the app can still show the locally packaged downtown vectors and the municipal and selected-zone outlines. Presets, WGS84 GeoJSON, and custom bounds are available through the zone list and **Настройки** (Settings). [Project area specification](../../docs/spec/01-world.md) · [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)

The map shows its current scale and loads only tiles in the visible viewport at the active zoom. It stores a bounded browsing cache in `.map-cache` outside all zone folders. The map viewer uses spherical Mercator and exports the drawn area as WGS84 before planning ellipsoidal Mercator captures. [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)

**Оценить** (Estimate) reports saved and planned positions for **Спутник** (Satellite) and **Карта** (Map), plus estimated storage for both layers at 0.5–2 MiB per original PNG. The provider determines native image resolution. The zone cap applies even when the estimate is larger. Split a large area into portions you can extract and retire on your local drive.

## Collect images

- **Individual Yandex reference.** Select **Спутник** or **Карта**, then choose **Открыть кадр в Chrome** (Open frame in Chrome). The app opens a window with a dedicated profile. Sign in directly in Chrome if the service asks. Wait for the selected layer to render, then choose **Проверить кадр** (Review frame) in the app. Check the imagery and credits. **Сохранить кадр** (Save frame) stores the full unmodified PNG. Opening the next frame reuses the survey tab.
- **Authorized Chrome batch.** Open the first frame and verify the browser and account. In **Настройки → Пакетная съёмка** (Settings → Batch capture), enter the attribution and authorization reference. Confirm that the authorization covers browser automation and start the Chrome batch. The app advances through the rendered site, checks the camera and selected layer, and stops if the next frame fails validation. Handle a sign-in or challenge in the dedicated window.
- **Licensed WMS batch.** In the same settings tab, enter the provider's authorized HTTPS WMS 1.1.1 endpoint, layer, attribution and CRS. The app offers EPSG:3395, EPSG:3857 and EPSG:4326. Start or resume WMS to issue standard `GetMap` requests with explicit bounding boxes and preserve original PNG bytes. An endpoint query can supply provider parameters such as `TIME`. Archived records store the origin and layer.
- **Local original.** Choose **Загрузить PNG или JPEG** (Import PNG or JPEG). Check that it matches the displayed planned center before saving. The operator assigns its footprint.

The Yandex consumer terms allow personal non-commercial use under their attribution and preservation conditions. Reuse in a public game or an automated archive across the city needs imagery rights that cover that use. The app retains logos and provider credits in the full screenshot. Chrome launch uses the shared Windows workstation supervisor. If another monitored job is active or memory headroom falls below its admission threshold, the app reports the cause in the status area and keeps the map, estimates, and local-file import available. A failed startup removes the temporary profile. Closing the survey normally also removes the dedicated profile. [Yandex consumer terms §6.2](https://yandex.ru/legal/rules/ru/#6-isklyuchitel-nye-prava-na-soderzhanie-servisov-i-kontent) · [Satellite and hybrid modes](https://www.yandex.ru/support/maps/ru/concept/map-control) · [Shareable map links](https://yandex.ru/support/maps/ru/concept/get-map-reference.html) · [OGC WMS 1.1.1](https://cite.ogc.org/te2/about/wms11/1.1.1/site/OGCTestData/wms/1.1.1/spec/wms1.1.1.html)

## Resume and use footprints

The default workspace is `local/screenshots/satellite-survey`. Each named zone has its own folder under `zones/`. Keep the same workspace, zone, source, viewport and overlap when resuming. **Pause / stop** takes effect after the active read. The next run skips completed positions for the selected layer and continues up to the batch limit. Both layers share the same grid and zone cap. To add an area, draw it and save it with the existing custom zone name. The planner includes the original and added areas, and checkpoints already saved on the same grid remain valid. `survey.sqlite3` contains the position and content indexes. Identical originals are stored once by SHA-256 while their camera positions remain separate.

The default and maximum aggregate cap is **10,000,000,000 bytes per selected zone, shared by both layers**. The app counts archived images, the zone definition, database, logs, exported footprints and temporary files in that zone, with reserve for the next write and GeoJSON export. Thumbnails are displayed in memory. The dedicated Chrome profile is temporary session storage outside the zone archive. Each image has a separate 10 MiB and five-megapixel cap. Choose **Export footprints** to write an indexed `camera-footprints.geojson` file for GIS. The app preserves other files in the folder, including any extracted material you placed there.

After extracting your reference material, select **Retire a zone** and confirm the displayed zone name. Retirement exports footprints and writes `retirement.json` before removing the original frames managed by that zone. Its name, boundary, database and reports stay available. Other zone folders and manually placed files remain intact. A retired zone stays closed to further captures. Save a new zone name for a new collection.

Footprints are WGS84 longitude/latitude. The planner uses Yandex's ellipsoidal Mercator pixel scale. A browser footprint is an estimate from the published center and visible map element. Full screenshots include map controls and may include empty side margins. The GeoJSON export includes the actual page URL, UTC capture timestamp, selected layer, shared position ID, requested and measured extents, and projected bounding box. `map_window_px` marks the estimated map window within the PNG. `gdal_geotransform` maps full-image pixel coordinates into EPSG:3395, and only the area inside the map window represents mapped terrain. The capture metadata includes the estimated ground scale per CSS pixel and the map window size in both CSS and image pixels. WMS records store the requested image bounding box in the selected CRS. These records describe the requested image extent and capture setup. They give no guarantee of imagery date, planimetric accuracy or native resolution. [Yandex projection and zoom reference](https://yandex.ru/dev/jsapi-v2-1/doc/en/v2-1/theory/)

```powershell
python tools/geo/satellite_survey.py --list-zones
python tools/geo/satellite_survey.py --estimate --zone 'State Bank and Business House'
python tools/geo/satellite_survey.py --define-zone 'State Bank west frontage' --bbox 82.917998,55.029182,82.919521,55.030732
python tools/geo/satellite_survey.py --expand-zone 'State Bank west frontage' --bbox 82.919400,55.029182,82.920600,55.030732
python tools/geo/satellite_survey.py --zone 'State Bank west frontage'
python tools/geo/satellite_survey.py --export-zone 'State Bank west frontage'
python tools/geo/satellite_survey.py --retire-zone 'State Bank west frontage'
python -B tests/test_satellite_survey.py
```

Run the export or retirement command after collecting and extracting the selected zone. `--retire-zone` is the explicit command to remove managed originals. Specify `--workspace` on each command to use a nondefault workspace.

Windows verification launched the native survey window through the BAT file and ran the original 18-frame CLI estimate. A Tk interaction test used fixture tiles to move from the default block to the wider city view, pan beyond the bundled geometry, draw an area, and save a Russian-named zone. The live tile smoke test retrieved and decoded one OpenStreetMap city tile at zoom 10. The Chrome launch reached the real workstation supervisor, which refused it at 1,302 MiB of free physical memory and 8,030 MiB of commit headroom. The app displayed the admission reason and removed its temporary profile. A successful Chrome render and sign-in still require a workstation with sufficient headroom.

The archive regression tests cover capture, resumable sessions, deduplication, export, and retirement without touching neighboring zones. An earlier public NASA GIBS request archived one 320 × 240 response from MODIS Terra Corrected Reflectance for 1 July 2024 at the source's coarse native resolution. Verification did not run an area-wide imagery batch. [NASA GIBS WMS access](https://nasa-gibs.github.io/gibs-api-docs/access-basics/#ogc-web-map-service-wms)
