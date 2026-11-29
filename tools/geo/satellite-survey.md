# Satellite Survey

Run [start-satellite-survey.bat](start-satellite-survey.bat) on Windows. The app uses Python 3.11+, Tkinter, Pillow and websocket-client. Install the two extra packages from the repository root if needed.

```powershell
python -m pip install -r tools/geo/requirements-satellite-survey.txt
```

## Choose the area

The app starts with **State Bank and Business House**, a small area around Krasny Prospekt 25 and 27. The default contains both mapped building footprints and a 14 m margin. With an 880 × 500 window and 15% overlap it plans **18 frames**. [Business House footprint](https://www.openstreetmap.org/relation/339464) · [State Bank footprint](https://www.openstreetmap.org/way/77790917) · [City listing](https://www.novo-sibirsk.ru/about/for-visitors/attractions/779/)

Choose **Draw on map** to outline the block on the local street and building map. Click the corners in order, right-click to undo, use the wheel to zoom and middle-drag to pan. The State Bank and Business House are highlighted. Choose **Save polygon as zone**, enter a name, then estimate or collect that zone. The local map covers the central study area and uses the game's open street data. **Custom bounds**, preset envelopes and WGS84 GeoJSON remain available through **Save as zone**. [Project area specification](../../docs/spec/01-world.md) · [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)

**Estimate** reports the planned frame count and estimates storage at 0.5–2 MiB per original PNG. The provider determines native image resolution. The zone cap applies even when the estimate is larger. Split a large area into portions you can extract and retire on your local drive.

## Collect images

- **Individual Yandex reference.** Choose **Open next Yandex frame**. The app opens a dedicated Chrome profile. Sign in directly in Chrome if the service asks. Check the **Satellite** layer and allow it to render. Choose **Read visible frame** in the app and review the preview, including imagery and credits. Choose **Save preview** to preserve the full unmodified PNG. Opening the next frame replaces the previous survey tab. Other browser sessions use their own profiles.
- **Authorized Chrome batch.** Open the first frame and verify the browser and account. Enter the provider attribution and their authorization reference. Check **My license permits automated browser collection**, then choose **Start / Resume authorized Chrome batch**. The app advances through the normal rendered site, checks zoom 20 and the Satellite layer, waits for the rendered map and stops if the requested camera or a plausible image fails validation. Run this mode for imagery and browser access covered by an explicit agreement. A sign-in or challenge requires your attention in the dedicated window.
- **Licensed WMS batch.** Enter the provider's HTTPS WMS 1.1.1 endpoint, e.g. a service authorized for archived satellite imagery, plus its satellite layer name, attribution and supported CRS. The app offers EPSG:3395, EPSG:3857 and EPSG:4326. Choose **Start / Resume WMS batch**. It uses standard `GetMap` requests with explicit bounding boxes and original PNG bytes. The optional endpoint query can supply provider parameters such as `TIME`. Archived records store the provider origin and requested layer, without storing the endpoint path or query.
- **Local original.** Choose **Import local frame** to review a PNG or JPEG. Check that it matches the displayed planned center before saving. The footprint of a local import is operator-assigned.

The Yandex consumer terms allow personal non-commercial use under their attribution and preservation conditions. Reuse in a public game or an automated archive across the city needs imagery rights that cover that use. The app retains logos and provider credits in the full screenshot. It operates on the rendered map in the dedicated window. The profile is removed on normal close. Chrome launch uses the shared workstation supervisor and requires its browser memory admission. [Yandex consumer terms §6.2](https://yandex.ru/legal/rules/ru/#6-isklyuchitel-nye-prava-na-soderzhanie-servisov-i-kontent) · [Satellite and hybrid modes](https://www.yandex.ru/support/maps/ru/concept/map-control) · [Shareable map links](https://yandex.ru/support/maps/ru/concept/get-map-reference.html) · [OGC WMS 1.1.1](https://cite.ogc.org/te2/about/wms11/1.1.1/site/OGCTestData/wms/1.1.1/spec/wms1.1.1.html)

## Resume and use footprints

The default workspace is `local/screenshots/satellite-survey`. Each named zone has its own folder under `zones/`. Keep the same workspace, zone, source, viewport and overlap when resuming. **Pause / stop** takes effect after the active read. The next run skips completed positions and continues up to the batch limit. `survey.sqlite3` contains the position and content indexes. Identical originals are stored once by SHA-256 while their camera positions remain separate.

The default and maximum aggregate cap is **1,000,000,000 bytes per selected zone**. The app counts archived images, the zone definition, database, logs, exported footprints and temporary files in that zone, with reserve for the next write and GeoJSON export. Thumbnails are displayed in memory. The dedicated Chrome profile is temporary session storage outside the zone archive. Each image has a separate 10 MiB and five-megapixel cap. Choose **Export footprints** to write an indexed `camera-footprints.geojson` file for GIS. The app preserves other files in the folder, including any extracted material you placed there.

After extracting your reference material, select **Retire a zone** and confirm the displayed zone name. Retirement exports footprints and writes `retirement.json` before removing the original frames managed by that zone. Its name, boundary, database and reports stay available. Other zone folders and manually placed files remain intact. A retired zone stays closed to further captures. Save a new zone name for a new collection.

Footprints are WGS84 longitude/latitude. The planner uses Yandex's ellipsoidal Mercator pixel scale. A browser footprint is an estimate from the published center and visible map element. Full screenshots include map controls and may include empty side margins; `map_window_px` marks the estimated map window within the PNG. WMS records store the requested image bounding box in the selected CRS. These records describe the requested image extent and capture setup. They give no guarantee of imagery date, planimetric accuracy or native resolution. [Yandex projection and zoom reference](https://yandex.ru/dev/jsapi-v2-1/doc/en/v2-1/theory/)

```powershell
python tools/geo/satellite_survey.py --list-zones
python tools/geo/satellite_survey.py --estimate --zone 'State Bank and Business House'
python tools/geo/satellite_survey.py --define-zone 'State Bank west frontage' --bbox 82.917998,55.029182,82.919521,55.030732
python tools/geo/satellite_survey.py --zone 'State Bank west frontage'
python tools/geo/satellite_survey.py --export-zone 'State Bank west frontage'
python tools/geo/satellite_survey.py --retire-zone 'State Bank west frontage'
python -B tests/test_satellite_survey.py
```

Run the export or retirement command after collecting and extracting the selected zone. `--retire-zone` is the explicit command to remove managed originals. Specify `--workspace` on each command to use a nondefault workspace.

The local verification drew a four-corner outline on the Tk basemap around the State Bank block, named it, imported a synthetic frame, checked its thumbnail and exported the footprint. It then retired that zone and verified the original remained in the neighboring fixture zone. A separate public NASA GIBS request archived one 320 × 240 response from MODIS Terra Corrected Reflectance for 1 July 2024. This checked the live WMS path at the requested bounds, with the source's coarse native resolution. A normal public Yandex satellite URL returned HTTP 200. The isolated Chrome rendering and sign-in path still needs a live check when the workstation can admit Chrome. No area-wide batch ran during verification. [NASA GIBS WMS access](https://nasa-gibs.github.io/gibs-api-docs/access-basics/#ogc-web-map-service-wms)
