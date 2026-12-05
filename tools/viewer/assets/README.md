# Local asset catalogue

Double-click [start-asset-viewer.bat](../../../start-asset-viewer.bat) on Windows. Keep its console open while using the catalogue. The console shows the loopback URL, library folder, and comment database. Press Ctrl+C in the console to stop the server.

The viewer requires Python 3.10+ and the repository's installed Three.js package. Run `npm ci` at the repository root if the package is missing. On the project workstation the launcher can also use the package and asset library already in the sibling `NovosibirskWorld` checkout. Runtime rendering and comments work offline. Source links open the corresponding external pages on demand.

```powershell
python -B tools/viewer/assets/server.py --library C:/path/to/asset-library --open
```

Use `--port 0` if port 8775 is in use. With Windows launcher arguments, use `start-asset-viewer.bat --port 0`. Use `--three` to point to a separate installation of the Three.js package and `--state` to choose a different directory for the comments database.

Pass `--no-open` to the Windows launcher to start the local server without opening a browser tab.

## Catalogue data

The asset pipeline writes `catalogue.json` in the library root. The viewer reads schema version 1 and uses each asset's stable `id` for the URL fragment and comments. Use **Обновить каталог** after generating new variants. The viewer reads source evidence, licence and credit fields as recorded by the pipeline.

- `assets[].files` records immutable originals with names, hashes, sizes, paths, and archive member inventories where available.
- `assets[].variants` contains model formats, paths, metrics, bounds, and levels of detail. Variant paths, optional `mtlPath` and `previewPath`, and external texture or buffer paths recorded in variant `resources` or asset `dependencies` must be relative to the library root and use forward slashes.
- The preview decodes GLB/glTF, FBX, OBJ, STL and PLY. It supports WebGL 2, local Draco, Meshopt and Basis decoders, and material maps that the corresponding loader can resolve. Files in formats such as Blend and archived-only sources need a converted preview.
- The texture tab displays prepared image variants, source images, and decoded material maps with their pixel dimensions. The viewer supports ordinary browser formats, TIFF, and TGA. Source-specific or GPU-compressed formats that cannot be drawn directly still appear in the file inventory.
- The orbit preview scales the display around the selected geometry. Inspection fields show recorded dimensions, or measured model coordinates when bounds are absent. Changing the display camera or turning on wireframe has no impact on asset files.

## Comments and backups

Comments are stored in `comments.sqlite3` in the default sibling directory named `<library-name>-comments`. The database is separate from the generator's output tree. Comment rows contain `id`, `assetId`, `body`, and UTC `createdAt`.

**Скачать комментарии** exports a UTF-8 JSON backup. **Импорт комментариев** merges a backup by comment UUID. Repeating an import skips matching entries. A UUID collision with different contents cancels the entire import. Comments for asset IDs outside the current catalogue remain available in the backup. A fresh database can restore them without an earlier edition of the catalogue.

An agent can read the export through `GET /api/comments/export` or query the SQLite file directly. Catalogue updates retain comments when asset IDs stay stable. Use the JSON export to back up a live session, including comments still in SQLite's write-ahead log.

## Verification

```powershell
python -B tools/viewer/assets/test_server.py
node tools/viewer/assets/test_browser.cjs C:/path/to/asset-library C:/path/to/local/qa
```

The browser test uses Playwright and the workstation's model library. Set `PLAYWRIGHT_MODULE` or `CHROME_BIN` when using an existing external installation. The test writes separate comments databases and images in its output directory. Keep private catalogue inputs and screenshots outside Git and use the workstation's memory limiter for demanding visual QA.
