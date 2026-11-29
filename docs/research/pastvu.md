# Local PastVu archive

The archive is intended for the study of Novosibirsk and the Novosibirsk region. Images, card and discussion texts, control boundary geometry, and SQLite database are stored in `local/research/pastvu/`. The folder is excluded from Git by rule `/local/`. The methodology and summary numbers are suitable for publication. The rights to use each image in a game or derivative work are reviewed individually.

## Sources and access

Clause 1.20 of the PastVu rules allows you to save published materials on your computer. Clause 1.16 requires permission from the copyright holder of a specific image for commercial use. PastVu documentation and source code licenses do not apply to user snapshots. If the card does not indicate a license, it remains unknown. [PastVu rules](https://docs.pastvu.com/rules), [PastVu repository](https://github.com/PastVu/pastvu).

Anonymous `api.pastvu.com/api2` is used. The file is taken in public size for viewing from `img.pastvu.com/d/` along with a watermark, if present. To test this route, the server returned `200 image/jpeg` without a login. The “Download” action for verified cards requires a login. The archiver does not call it and does not request files from `/a/`. The API file `robots.txt` does not disable `/api2`, and the image host returned a 404 code for its `robots.txt`. There is no numerical rate limit found in the documentation or a fresh public upload of the entire database. The link from the README of the repository leads to the test base for development. [API PastVu](https://docs.pastvu.com/en/dev/api), [robots.txt](https://api.pastvu.com/robots.txt), [README PastVu](https://github.com/PastVu/pastvu#setup-for-development).

The card and comment tree are returned by `photo.giveForPage` and `comment.giveForObj`. The history of card changes is saved separately from `photo.giveObjHist`. For cards without coordinates, the filter `geo!0_r!331` of the regional gallery `photo.givePS` is used. Both of the latter methods are used by the PastVu interface and are marked public in the source code. Anonymous verification requests via API2 returned the history and list of cards, respectively. Deleted comments, personal data from closed sections and restricted materials are not requested. [Methods code](https://github.com/PastVu/pastvu/blob/main/controllers/photo.js), [gallery code](https://github.com/PastVu/pastvu/blob/main/public/js/module/photo/gallery.js), [history code](https://github.com/PastVu/pastvu/blob/main/public/js/module/photo/hist.js).

## Boundary and sequence

The starting point is in the center of the monument's contour, `55.03010590524447°` p. w. and `82.92123517966138°` c. e. For the area, the administrative boundary of the OpenStreetMap relationship `140294` is used without simplification. The original answers with both geometries are stored in table `source`. The coordinates of the cards are checked to see if they belong to a region polygon, taking into account its border. The distance is calculated using the shortest WGS84 geodetic to the coordinate that PastVu specified for the image. It does not estimate the distance to the depicted building. [Monument outline](https://www.openstreetmap.org/way/1254292477), [area boundary](https://www.openstreetmap.org/relation/140294), [Nominatim documentation](https://nominatim.org/release-docs/latest/api/Lookup/), [OpenStreetMap attribution](https://www.openstreetmap.org/copyright).

`photo.getByBounds` with `z=17` and `localWork=true` returns individual objects without clusters. According to the documentation, a direct query does not have pagination or a limit on the number of results. Cells of size 0.5° are divided into four when a response reaches 3500 objects or exceeds the response size limit. The cell edges overlap on `0,00002°` on each side. The horizontal sides of the request are divided into segments no longer than `0,04°` so that the deviation of the geodesic edges remains within the overlap. Photos and drawings are requested separately, repetitions are cut off by `cid`. The starting pilot walks a rectangle containing a circle 1 km from the monument and saves the nearest 40 cards. After the pilot, the program catalogs the entire area, then downloads `(расстояние, cid)` in ascending order. Cards without coordinates assigned to a region in PastVu go in a separate queue. Coordinates and distances are not filled in. Images in which the fact of shooting in the area is not reflected by either a coordinate or a regional label cannot be taken into account in this sample. [Description of direct request](https://docs.pastvu.com/en/dev/api#direct-object-lookup).

The order and full radius refer to the data that the API showed during the crawl. Requests reflect the state of cards at different moments. Coordinate edits between requests are detected when reading the card. If the coordinate has changed, the record and query at which the work stopped are checked before resuming. The full radius is considered to be a distance strictly less than the first known omission. Until the inventory is completed, this radius is limited to a pilot kilometer. If all found geo-referenced cards have already been saved and inventory is completed, `null` in `complete_coordinate_radius_exclusive_m` indicates full coverage of the administrative area. The maximum distance of the saved frame is displayed separately.

## Launch and control

The tested Windows environment uses Python 3.12.9, Requests 2.32.3, GeographicLib 2.1, and Shapely 2.2.0.

```powershell
Set-Location 'C:/!Claude/NovosibirskWorld'
python -m pip install --target local/research/pastvu-deps requests==2.32.3 geographiclib==2.1 shapely==2.2.0
$env:PYTHONPATH = (Resolve-Path local/research/pastvu-deps).Path
python -u tools/geo/pastvu_archive.py pilot
python -u tools/geo/pastvu_archive.py run --compare-region-gallery
python tools/geo/pastvu_verify.py --all --coverage
```

### Background continuation on a work laptop

After checking the regional list, use the `resume` mode. It reads a queue from SQLite without importing geographic libraries. The following command runs successive batches of four attempts and maintains a connection to the launch process.

```powershell
python -I -S -u tools/geo/pastvu_pump.py --batch-count 4
```

The allowed batch size is from four to eight attempts. Option `--max-batches N` ends the limited session after the specified number of batches. A direct call to `pastvu_archive.py resume --batch-count N` executes one part. At the end of each game, `report.json` shows the current radius, the number of cards saved and the reason for exit. If there are still pending cards, the report indicates that the lot is exhausted. Previously unavailable cards remain as passes in batch mode. The availability of these cards can be checked by running `resume` separately without the batch size parameter.

Each batch is run via `host_budget.py run pastvu-resume` with a Windows Job limit of 128 MiB. Between batches, the archiver leaves the common slot free for other tasks for 25 seconds. If the limiter is busy or there are insufficient resources, the next attempt to obtain a slot waits 10 to 30 seconds. If the 60-second batch timeout expires, terminating the guard closes the child job. The pump reads committed counts from SQLite and resumes the pending queue after waiting 30, 60 or 120 seconds for successive timeouts. A successful batch resets the timeout counter. A fourth consecutive timeout or an unreadable checkpoint stops the pump. A terminal PastVu response, including HTTP 429, also stops the pump. For the next launch, observe any `Retry-After` deadline sent by the server.

Run a background loop from a live Codex session or terminal without `Start-Process`. The program holds system handles to the startup process and found Codex processes. When they complete, the loop stops and the Windows observer closes the current batch. Separate locking allows one background loop per project. SQLite writer lock protects the archive during batch. File `.stop` stops working normally. Before resuming, check the status of the database and the absence of the previous writer, then remove the agreed-upon stop marker from the archive directory. PID, owner, batch results and pauses are recorded in `local/research/pastvu-pump.jsonl`. Windows Job data and memory reserve are stored in `local/qa/host-budget.jsonl`.

Command `run` resumes the SQLite state. The `--compare-region-gallery` flag additionally checks the numbers of geo-referenced map cards and the regional gallery. The gallery accepts a filter based on the presence of coordinates, but excludes the coordinates themselves from the list. For numbers found only in the gallery, the coordinates are checked by a separate call to `photo.giveForPage`. Objects within the region's boundary are added to the queue. The original answer of each such card is saved and used when loading the file. The composition of available objects may change between requests, so the stability of the counter and the absence of repetitions between pages are checked. After successful verification, the flag can be left when continuing; pages will not be loaded again. [Code for removing coordinates from the output](https://github.com/PastVu/pastvu/blob/main/controllers/region.js#L454-L460), [HTTP API manager](https://github.com/PastVu/pastvu/blob/main/app/request.js#L224-L277). The dispatcher accepts one method per request. It does not provide a batch method for receiving cards along with their comments and history.

Two archiver instances cannot write to the same archive. The scan can be run in parallel in read mode. For a normal stop, create an empty file `.stop` in the archive directory. Delete this file before the next `run`. One HTTP request is sent at a time, with request starts separated by a minimum of 1.1 seconds. Network failures and HTTP 5xx are repeated with pauses of 8 and 30 seconds. The program stops on responses 401, 403, 429, 451, an unexpected redirect, or a page with no data. If `Retry-After` is specified, the operator checks the time until restart. HTTP 404, 410 and `NO_SUCH_PHOTO` are saved as card passes. Temporary errors and stops are stored in table `issue`.

The 3,000,000,000 byte limit includes the sum of the lengths of the image, SQLite, temporary record, report, and `labels/` directory files. Before a new entry, the free volume within the limit is checked. In addition to the expected size of the image and its metadata, a reserve of 8 MiB is left for the service record. For future visual cues, an additional 3000 bytes are reserved for each completed CID, including the next one. Tags already included in the archive size are subtracted from this reserve. If the next card does not fit, the archiver stops at it and maintains the order by distance. The image is written to a temporary file and renamed after all bytes have been received. Before running again, the check also shows images that are not registered in SQLite. If there is an emergency stop between the image recording and the transaction, reloading will replace the card file. No extraneous files are placed inside the archive folder. The log of the launch itself is located next to the archive, in `local/research/`.

## Archive composition

| Record | Contents |
| --- | --- |
| `manifest.sqlite`, table `asset` | Card number, type, original coordinates and direction, geodetic distance, status, file path, size, SHA-256 and date of receipt. Source JSON of map or gallery in `map_json`. |
| `asset.raw_photo` | The full anonymous response of the card in bytes. The Author, Source, Description, Permissions, and Watermark fields remain as they are. |
| `asset.raw_comments`, `asset.raw_history` | The source tree of visible discussions with replies and public information about their authors. A separate history of card edits with reasons, if PastVu returned them. |
| `source`, `tile`, `info`, `issue` | Source geodata and gallery pages without coordinates, visited cells, stage completion marks and error log. |
| `report.json` | Summary when the archiver exits. With continued loading, the current numbers are given by `pastvu_verify.py`. |

```sql
SELECT cid, distance_m, path, sha256, bytes
FROM asset
WHERE state = 'ok'
ORDER BY distance_m IS NULL, distance_m, cid;
```

SQL selects ready files for local viewing. In Python, `json.loads()` takes `map_json` as a string, and `raw_photo`, `raw_comments`, and `raw_history` as UTF-8 bytes. For Russian text in the Windows terminal, use `python -X utf8`. The description and comments are stored as the HTML of the original source. The viewer should not execute this HTML. The output of the check program can be transmitted outside the local archive after excluding paths and identifiers from diagnostic messages.

## Verification of the first collection pass

On November 28, 2026, direct inventory and the regional gallery gave the same sets of 20,482 geo-referenced card numbers. These include 20,446 photographs and 36 drawings. The map traversal was completed at the 292 final area tiles. Additionally, five pilot bypass cells have been preserved. Merging the region cells left no areas within the region boundary without a query for each type. The regional gallery confirmed the listing at 205 pages. A separate gallery without coordinates returned 73 cards across three pages. These numbers describe the list of sources. The progress of file loading and its current radius are shown by the counters of saved cards in the local database.

The first 40 images opened as JPEGs, their length and SHA-256 matched the manifest. There are 28 comments in the discussion trees of these cards, and 163 entries in the history of the cards. 18 cards have the author field filled in, 39 have the source field, and all 40 have a direction specified. A separate license field was not found in the first 40 responses. UTF-8 verification passed for all card content, discussions, and history. Regular stop via file `.stop` and subsequent continuation were tested using the same data.

If the regional inventory and list of entries without coordinates have already been completed, resume mode reads the compact CID queue and continues from the first unsaved object. It doesn't repeat geo queries and doesn't load Shapely and NumPy. On the owner's laptop, recording modes go through general resource access. Before resuming, check for the presence of .stop, the current report and both memory counters. Removing .stop does not by itself start a background process.

## November 29 supervised restart

The 13:47 Moscow time restart began with 1,983 saved cards and 18,572 pending in SQLite. The previous shutdown report showed 1,979 saved cards. After an interrupted batch, use a read-only manifest query to establish the current count because the report is refreshed at the end of a batch. The earlier stop marker was preserved beside the archive.

The first resumed batch downloaded the four nearest pending cards in sequence. The manifest reached 1,987 saved cards and 18,568 pending, with full cataloged coverage at distances strictly below 575.4146 m from the monument. Independent verification matched the sizes and SHA-256 hashes of all four JPEGs, parsed their card, comment and history responses, and passed SQLite `quick_check`. The archive occupied about 294 MB of the 3,000,000,000-byte limit.

At the first worker's admission, Windows reported 1,193 MiB of available RAM and 11,067 MiB of free system commit. The worker peaked at 26.5 MiB of job commit under its 128 MiB limit, exited normally and released the shared slot for 25 seconds. The pump remains tied to its launch owner. The current PIDs and any deferred admissions are recorded in the local logs.
