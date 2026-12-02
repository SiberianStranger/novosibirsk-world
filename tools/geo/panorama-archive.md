# Panorama Archive

Run `start-panorama-archive.bat` to open the Russian-language Windows app. The app requires Python 3.11 or later with Tkinter. Browser capture also requires Node.js, Google Chrome and Playwright. Install the capture dependency locally with `npm install --prefix local/qa/playwright --ignore-scripts playwright`, or set `PLAYWRIGHT_MODULE` to an existing Playwright module.

1. Choose **Съёмка в Chrome** and paste the address with **Вставить**, Ctrl+V, or the field's context menu. **Открыть в Chrome** opens the supplied page in a separate profile. Close that window before starting a browser image run. The address can point to a rights-cleared viewer that exposes the fields below, or to a specific Yandex panorama for manual viewport capture.
2. Set the center, radius, point limit and storage budget. The defaults are Lenin Square, a 1,500 m radius, five points and 512 MiB.
3. Choose **Начать / продолжить**. Each completed image is indexed before the next one starts. **Остановить** preserves completed frames. Resume with the same starting URL and archive folder.

The archive defaults to `local/screenshots/panorama-archive`. Chrome's profile lives separately at `local/qa/panorama-archive-chrome`. The program opens the foreground window only for the login and reference buttons. Collection uses that profile in a headless Chrome window. The manual Yandex viewer uses a separate temporary Chrome profile. On the development laptop its process tree has a 1 GiB commit cap and runs independently of the heavy-task slot.

| Source | Result |
| --- | --- |
| **Съёмка в Chrome** | Directional JPEGs from a viewer with source-provided pose, date, attribution and field of view. The program follows visible frame and neighbor links in the same viewer origin and checks distance before saving a neighbor. For a Yandex panorama, open the URL in Chrome, wait for the view to load, select **Начать / продолжить**, review the viewport, and choose **Сохранить кадр**. The full original PNG includes the site's credits and controls. Its record describes a perspective viewport, with URL, capture time, camera coordinates, and angles when present in the URL. |
| **Wikimedia Commons** | Licensed original files from a geographic search with a maximum radius of 10 km. Spherical category labels and wide-format candidates are recorded separately. |
| **Яндекс · HTML и ссылки** | Pose and source link from a saved page. The browser button opens the normal Yandex Maps viewer for reference. Saving this metadata produces no image files. |
| **Импорт по списку** | Existing JPEG, PNG or WebP files with rights and coordinates supplied in a JSON list. The browser and Commons modes do not require a per-file list. |

The consumer Yandex Maps terms in §4.6 restrict copying and reproduction without permission or an explicit exception. The API terms in §5.1.6 separately limit storage to qualifying temporary service caching. The Yandex reference button opens the ordinary viewer and leaves the page and account controls intact. Automated traversal of linked points uses the viewer contract described below. The manual viewport mode takes one user-selected frame per save. [Yandex Maps terms](https://yandex.ru/legal/maps_termsofuse/ru/) · [Yandex Maps API terms](https://yandex.ru/legal/maps_api/ru/) · [Yandex panorama help](https://yandex.ru/support/maps/ru/concept/panoramas)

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

The Commons command was verified with one licensed 6,720 × 2,240 JPEG, 20,354,761 bytes, by Dmitry Karyshev under CC BY 2.0. The archived original matched the SHA-1 in the provider's metadata. The geographic result is 139.81 m from the default center. The file is wide-format. [Commons sample file](https://commons.wikimedia.org/wiki/File:City_day_(42257823734).jpg)

The optional local manifest accepts `file`, `lat`, `lon` and `license`, with optional `author`, `date`, `direction_deg`, `kind`, `title` and `source_url`. Image paths must be relative to the manifest folder.
