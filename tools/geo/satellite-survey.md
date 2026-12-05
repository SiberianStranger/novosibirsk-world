# Satellite Survey

Run [start-satellite-survey.bat](start-satellite-survey.bat) on Windows. The app uses Python 3.11+, Tkinter, Pillow and websocket-client. Install the two extra packages from the repository root if needed.

```powershell
python -m pip install -r tools/geo/requirements-satellite-survey.txt
```

## Choose the area

The compact Russian interface starts with **Госбанк и Деловой дом** (State Bank and Business House), a small area around Krasny Prospekt 25 and 27. Its saved and CLI name remains `State Bank and Business House`. The default contains both mapped building footprints and a 14 m margin. An 880 × 500 image plan with 15% overlap has **18 frames**. [Business House footprint](https://www.openstreetmap.org/relation/339464) · [State Bank footprint](https://www.openstreetmap.org/way/77790917) · [City listing](https://www.novo-sibirsk.ru/about/for-visitors/attractions/779/)

Choose **Выбрать на карте** (Choose on map). Click to place a corner, drag to pan, roll the mouse wheel to zoom around the pointer, and right-click to undo. **Весь город** (Whole city) fits the municipal boundary, and **К зоне** (Back to zone) fits the selected area. Outline three or more corners in order, select **Сохранить зону** (Save zone), and enter a name. The OpenStreetMap basemap shows detailed streets or the broader region according to the zoom. When its service is unavailable, the app can still show the locally packaged downtown vectors and the municipal and selected-zone outlines. Presets, WGS84 GeoJSON, and custom bounds are available through the zone list and **Настройки** (Settings). [Project area specification](../../docs/spec/01-world.md) · [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)

The map shows its current scale and loads only tiles in the visible viewport at the active zoom. It stores a bounded browsing cache in `.map-cache` outside all zone folders. The map viewer uses spherical Mercator and exports the drawn area as WGS84 before planning ellipsoidal Mercator captures. [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)

**Оценить объём** (Estimate storage) reports saved and planned positions for **Спутник** (Satellite) and **Карта** (Map), plus estimated storage for both layers at 0.5–2 MiB per PNG. The provider determines native image resolution. The zone cap applies even when the estimate is larger.

## Collect images

1. Select a zone and choose **Начать съёмку** (Start capture). The app captures **Спутник** and **Карта** for each position in a dedicated background Chrome profile. It saves each frame as it goes and shows counts for each layer, shared storage use, and the latest frame.
2. Choose **Пауза** (Pause) to stop the queue. **Продолжить съёмку** (Resume capture) starts from the first missing frame. The app retries a transient loading or framing failure once and gives a status for access restrictions. **Повторить съёмку** (Retry capture) also resumes the current zone.
3. Choose **Папка зоны** (Zone folder) to open the archive. **Выгрузить границы кадров** (Export footprints) in the settings creates a GIS index.

**Дополнительный источник** (Additional source) under Settings offers licensed WMS 1.1.1 for an authorized HTTPS endpoint and explicit EPSG:3395, EPSG:3857 or EPSG:4326 bounds. WMS records store the origin and layer and preserve the received PNG. **Добавить файл** (Add file) and **Сохранить добавленный файл** (Save imported file) in Settings support individual local PNG and JPEG images. The operator assigns their footprint. [OGC WMS 1.1.1](https://cite.ogc.org/te2/about/wms11/1.1.1/site/OGCTestData/wms/1.1.1/spec/wms1.1.1.html)

Yandex source marks and provider credits remain in the PNG. The background Chrome tab has a 1 GiB process-tree commit cap on the development laptop and runs independently of the heavy-task slot. The supervisor starts it with at least 1,280 MiB of available RAM and 2,560 MiB of available commit, and stops its process tree if headroom falls below 512 MiB of RAM or 1,280 MiB of commit. A paused or completed run removes the temporary profile. The source determines access and reuse rights. [Yandex Maps terms](https://yandex.ru/legal/maps_termsofuse/ru/) · [Satellite and hybrid modes](https://www.yandex.ru/support/maps/ru/concept/map-control)

## Resume and use footprints

The default workspace is `local/screenshots/satellite-survey`. Each named zone has its own folder under `zones/`. Keep the same workspace, zone, viewport and overlap when resuming. Both layers share the same grid and zone cap. To add an area, draw it and save it with the existing custom zone name. The planner includes the original and added areas, and checkpoints saved on the same grid remain valid. `survey.sqlite3` contains the position and content indexes. Identical images are stored once by SHA-256 while their camera positions remain separate. Older full-window captures remain in the archive and continue to count toward its storage use. The batch counter tracks cropped frames.

The default and maximum aggregate cap is **10,000,000,000 bytes per selected zone, shared by both layers**. The app counts archived images, the zone definition, database, logs, exported footprints and temporary files in that zone, with reserve for the next write and GeoJSON export. Thumbnails are displayed in memory. The dedicated Chrome profile is temporary session storage outside the zone archive. Each image has a separate 10 MiB and five-megapixel cap. Choose **Export footprints** to write an indexed `camera-footprints.geojson` file for GIS. The app preserves other files in the folder, including any extracted material you placed there.

After extracting your reference material, select **Retire a zone** and confirm the displayed zone name. Retirement exports footprints and writes `retirement.json` before removing the original frames managed by that zone. Its name, boundary, database and reports stay available. Other zone folders and manually placed files remain intact. A retired zone stays closed to further captures. Save a new zone name for a new collection.

Footprints are WGS84 longitude/latitude. The planner uses Yandex's ellipsoidal Mercator pixel scale. Chrome measures the rendered map rectangle and URL camera after collapsing the sidebar, then locates the planned ground rectangle inside that viewport. If the rectangle falls outside the visible area, the app adjusts the requested camera and tries again. Capture suppresses search and map controls and copies the visible source marks beneath the map pixels. The GeoJSON export includes the page URL, UTC capture timestamp, selected layer, shared position ID, measured camera position, requested and estimated image footprints, and projected bounding box. `map_window_px` identifies the map pixels above the credit strip. `gdal_geotransform` maps those image coordinates into EPSG:3395. WMS records store the requested image bounding box in the selected CRS. Browser georeferencing is approximate. [Yandex projection and zoom reference](https://yandex.ru/dev/jsapi-v2-1/doc/en/v2-1/theory/)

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

Windows verification exercised the native start button, the two-layer counter and the retry state. In an isolated Chrome replay, closing a 420 CSS pixel sidebar changed the camera longitude from 82.918228° to 82.918510°. Both layers yielded the planned 880 × 500 pixel rectangle with the visible fixture credits retained. The archive checks cover pausing between layers, resuming missing frames, georeferencing, the aggregate cap, deduplication and retirement. On December 5, 2026, the live Yandex requests returned `limited` and HTTP 429, so a live Yandex image batch remains unverified.
