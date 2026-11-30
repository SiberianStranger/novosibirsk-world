# Local PastVu viewer

Open `start-pastvu-viewer.bat` from the repository root on Windows. It starts the viewer and opens the default browser. A second launch opens the same viewer if it is already running for this archive. To stop the local service, press Ctrl+C in its console.

The viewer uses Python 3.10 or newer and the standard library. From the repository root, run `python tools/viewer/pastvu/server.py` to start the service without opening a browser. Browse to [127.0.0.1:8765](http://127.0.0.1:8765/). Use `--archive PATH` to browse another archive with the same structure and `--port PORT` if the default port is occupied.

The catalog reads saved cards from `local/research/pastvu/manifest.sqlite` and visual annotations from `labels/luna*.jsonl`. It checks for updates every eight seconds in a visible tab. Committed SQLite card metadata is cached in memory and refreshed on change. The viewer reads new complete lines from append-only files and rereads atomically replaced label files. Cards retain their relative viewport position when their record survives a change in the current result page. Each page contains up to 24 browser-lazy previews served from the existing archive images.

Search accepts a phrase or card number. The landmark filter uses the same aliases as `tools/geo/pastvu_search.py`. A range filter includes any card whose date range overlaps the selected years. For older annotations with no explicit indoor or outdoor field, standard exterior, aerial and interior scene classes supply the filter category. Other legacy annotations can have an undetermined setting.

The service listens on IPv4 loopback and reads the archive without modifying it. Images, raw source metadata and labels stay under the ignored `local/` directory. Each detail view shows the PastVu card link and available attribution. Card coordinates and compass sectors describe the original record. A visual estimate of the camera position appears in the annotation when available. See the [archive methodology](../../../docs/research/pastvu.md) for sources and reuse terms.
