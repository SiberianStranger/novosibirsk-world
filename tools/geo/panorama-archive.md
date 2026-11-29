# Panorama Archive

Run `start-panorama-archive.bat` from this directory to open the Windows app. It uses Python 3.11 or later and the Tkinter module included in the standard Windows installer. The default center is Lenin Square, `55.030100, 82.920800`, with a 1,500 m radius.

1. Select a source and set the center, radius, candidate limit, and image storage limit.
2. Select an archive folder. The default is `local/screenshots/panorama-archive` in the repository.
3. Choose **Start / Resume**. The window shows the current record or network search and keeps a scrolling activity log. **Pause** preserves completed records after the current read returns. Reopen the same folder and choose **Start / Resume** to continue.

## Sources

| Source | What the archive contains |
| --- | --- |
| **Saved Yandex page** | The saved view's coordinates, bearing, pitch, field of view when present, recognized ID, source link and HTML hash. The app reads embedded JSON without executing the page. The matching `_files` folder contributes only inventory counts. |
| **Local manifest** | Original JPEG, PNG or WebP files the operator has permission to archive. A local JSON list supplies the coordinates, attribution, and source. |
| **Wikimedia Commons** | Original files from the public geographic search within a radius of at most 10 km. The tool selects candidate panoramas based on explicit spherical categories or a width-to-height ratio of at least 2.4 and records the distinction. It accepts recognized Creative Commons attribution licenses or public-domain files, preserving the original file and its attribution metadata. |

Commons searches a bounded list of nearby file records. A location can describe the subject of the picture. A wide-format candidate can be a crop or a stitched view with limited field of view. Licensed originals remain subject to the conditions on their individual file pages. [Geographic search](https://www.mediawiki.org/wiki/API:Geosearch) · [Image information API](https://www.mediawiki.org/wiki/API:Imageinfo) · [Commons reuse guide](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)

The Yandex JavaScript API provides nearby panorama lookup and playback. Its standard terms in §5.1.6 limit storage to temporary performance caching for use within the service, for up to 30 days. The roadmap Tiles API is a different product. A saved page supplies the pose of the captured view and a link for opening it in the supported viewer. An offline collection of Yandex originals needs an agreement that grants archival use. [Yandex panorama player example](https://yandex.ru/dev/jsapi-v2-1/doc/ru/v2-1/examples/cases/panorama_basics) · [Yandex API terms](https://yandex.ru/legal/maps_api/ru/) · [Yandex roadmap Tiles API](https://yandex.com/maps-api/docs/tiles-api/index.html)

Use a local manifest for an authorized export. Put the images alongside the JSON file or in a subfolder. Use decimal latitude and longitude and relative paths. `license`, `file`, `lat` and `lon` are required. The app keeps the optional author, date, direction, kind, title and source link.

```json
[
  {
    "file": "photos/view.jpg",
    "lat": 55.0301,
    "lon": 82.9208,
    "title": "View of Lenin Square",
    "kind": "Equirectangular panorama",
    "author": "Photographer name",
    "license": "Author permission for local archive",
    "source_url": "https://example.org/photo"
  }
]
```

## Storage and headless runs

Image filenames use SHA-256. `index.sqlite3` holds the resume state, `manifest.jsonl` contains the archived metadata and relative image paths, and `archive.log` retains activity with up to two rotated copies. The selected size limit applies to the image directory. Each image is capped at 32 MiB, and the archive keeps at least 64 MiB free on the destination drive during a copy. Commons uses one request at a time with a minimum of one second between requests. If a service responds with an error, the run stops with the completed items recorded. An incomplete copy is discarded so it can be retried cleanly.

```powershell
python -B -X utf8 tools/geo/panorama_archive.py --mode capture --output local/screenshots/panorama-archive-example
python -B -X utf8 tools/geo/panorama_archive.py --mode commons --output local/screenshots/panorama-archive-example --limit 50 --max-mib 32 --commons-title 'File:City day (42257823734).jpg'
```

The sample saved page of Novosibirsk contains one ground view at latitude `55.033391`, longitude `82.907931`, 898.06 m from the default center. It records direction `[174.893556, -12.551469]` and field of view `[114.691726, 60]`. Its 57 sidecars include four regular JPEG images. The archive record contains the saved view's metadata and source link.

The live Commons example stores a separate 6,720 × 2,240 JPEG by Dmitry Karyshev under CC BY 2.0. The original is 20,354,761 bytes, with a Commons location 139.81 m from the default center. Its SHA-1 matches the provider's published digest. The archive records it as a wide-format photograph. [Commons sample file](https://commons.wikimedia.org/wiki/File:City_day_(42257823734).jpg)
