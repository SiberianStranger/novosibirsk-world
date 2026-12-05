# Panorama Archive

Run [start-panorama-archive.bat](start-panorama-archive.bat) to open the Windows app. Single-frame capture uses Python 3.11+, Tkinter, Google Chrome, Pillow, and websocket-client. Install the Python packages with `python -m pip install -r tools/geo/requirements-satellite-survey.txt`. Route collection from a separate viewer uses Node.js and Playwright. Install Playwright with `npm install --prefix local/qa/playwright --ignore-scripts playwright`, or set `PLAYWRIGHT_MODULE` to an existing Playwright module.

1. Open the desired view in Yandex Maps and copy its address or share link. In the app, leave **Панорама по ссылке** selected and paste the address with **Вставить**, Ctrl+V, or the field's context menu.
2. Choose **Показать кадр**. The app loads the selected panorama in a dedicated background Chrome profile and opens a preview of its perspective frame with the provider marks.
3. Choose **Сохранить кадр** in the preview to archive the PNG. The manifest records the source, capture time, location, and the direction and field of view supplied in the URL.

The archive defaults to `local/screenshots/panorama-archive`. The dedicated Yandex capture profile is temporary. On the development laptop its Chrome process tree has a 1 GiB commit cap and runs independently of the heavy-task slot. Provider access errors and startup refusals are shown in the window and written to `archive.log`.

| Source | Result |
| --- | --- |
| **Панорама по ссылке** | PNG from the rendered Yandex panorama player, with source credit pixels. For a rights-cleared viewer with the page contract below, the app collects directional JPEGs and follows its visible frame and neighbor links within the selected radius. |
| **Wikimedia Commons** | Licensed original files from a geographic search with a maximum radius of 10 km. Spherical category labels and wide-format candidates are recorded separately. |
| **Сведения из HTML** | Pose and source link from a saved page. |
| **Импорт по списку** | Existing JPEG, PNG or WebP files with rights and coordinates supplied in a JSON list. The browser and Commons modes do not require a per-file list. |

Yandex capture uses the ordinary viewer with the user-selected location and angle. A challenge or access restriction stops capture and records the source status. Automated traversal uses the separate viewer contract below. The route profile lives at `local/qa/panorama-archive-chrome` and can be prepared with the CLI's `--browser-setup` option. [Yandex Maps terms](https://yandex.ru/legal/maps_termsofuse/ru/) · [Yandex panorama help](https://yandex.ru/support/maps/ru/concept/panoramas)

Commons coordinates may refer to the subject rather than the camera. Each file retains the attribution and license from its Commons page. [Geographic search](https://www.mediawiki.org/wiki/API:Geosearch) · [Image information API](https://www.mediawiki.org/wiki/API:Imageinfo) · [Commons reuse guide](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)

## Rights-cleared viewer contract

The browser worker reads the loaded page and follows its ordinary visible links. The active view exposes these attributes on one visible element after its scene is ready. Surrounding attribution remains in the full viewport JPEG.

```html
<main data-panorama-view data-panorama-ready="true"
      data-panorama-id="square-001" data-date="2026-07-18"
      data-license="CC BY 4.0" data-attribution="Photographer name"
      data-lat="55.0301" data-lon="82.9208" data-projection="perspective"
      data-heading="0" data-pitch="0" data-horizontal-fov="92" data-vertical-fov="60">
  <!-- The displayed scene and attribution go here. -->
</main>
<a data-panorama-frame href="?heading=90">East</a>
<a data-panorama-neighbor href="/square-002?heading=0">Next point</a>
```

Heading is clockwise from geographic north and pitch is positive above the horizon. FOV fields are angular widths in degrees. All links for a point should retain its identity, date and coordinates. Every point should offer all its supported views and adjacent points from its entry page. The tool reads at most 24 links of each type from a point. It reports horizontal coverage by forming the union of the saved level frames' heading intervals. Four level frames 90° apart with 92° horizontal FOV cover the horizon. The result is a set of perspective frames, so the tool leaves them as individual JPEGs. It stores viewport dimensions and the viewer rectangle with each frame.

An authentication prompt, rate limit, incomplete tour or empty search yields a distinct status. Missing API support, capture metadata or rights cannot be inferred from the URL. The real spatial coverage depends on the calibrated pose and imagery provided by the viewer, and the result covers only reachable points within the chosen radius.

## Storage and checks

Images use their SHA-256 as filenames. `index.sqlite3` records IDs and completed files. `manifest.jsonl` exports the metadata, and `archive.log` retains progress with two rotations. A partial write is discarded. Images are individually capped at 32 MiB, and at least 64 MiB of free space is reserved during a write.

```powershell
python -B -X utf8 tools/geo/panorama_archive.py --mode browser --url 'https://your-viewer.example/point' --limit 5
python -B -X utf8 tools/geo/panorama_archive.py --mode commons --limit 50 --max-mib 32 --commons-title 'File:City day (42257823734).jpg'
python -B -X utf8 -m unittest discover -s tests -p test_panorama_archive.py -v
```

Set `NSK_TEST_PANORAMA_BROWSER=1` before running the tests to exercise Chrome against the built-in loopback fixture. The fixture uses two in-radius points, a third point outside the radius, four headings per point and an intentional cycle. It checks distinct JPEGs, radial filtering and a resumed second run.

On December 5, 2026, an isolated Chrome replay rendered a panorama player, retained the source marks and supplied an image to the native preview. **Сохранить кадр** wrote the PNG and its metadata to the test archive. A live request for a selected Yandex panorama returned `limited` (HTTP 429), so a live Yandex panorama capture remains unverified.

The Commons command was verified with one licensed 6,720 × 2,240 JPEG, 20,354,761 bytes, by Dmitry Karyshev under CC BY 2.0. The archived original matched the SHA-1 in the provider's metadata. The geographic result is 139.81 m from the default center. The file is wide-format. [Commons sample file](https://commons.wikimedia.org/wiki/File:City_day_(42257823734).jpg)

The optional local manifest accepts `file`, `lat`, `lon` and `license`, with optional `author`, `date`, `direction_deg`, `kind`, `title` and `source_url`. Image paths must be relative to the manifest folder.
