# Lenin Square geodata

From the repository root, use Python 3.11+ and install the pinned dependencies.

```powershell
python -m pip install -r tools/geo/requirements.txt
python tools/geo/build_lenin_square.py C:/!Claude/2GIS-Novosibirsk/_staging/osm-center-sample.osm
```

The input is an OpenStreetMap map API XML response. The API URL identifies the query extent, and the SHA-256 in the output identifies the exact local snapshot. A fresh API response can reflect later edits. Use the SHA-matched input to reproduce this release. The recorded timestamp is the latest element revision in the XML, and the calendar season remains unverified.

The public derived database is `apps/web/public/world/lenin-square.json`. The importer reprojects, clips, assembles supported multipolygons and retains holes. It omits underground lines and indoor features from the ground scene. A feature can be split at the crop and receive a numeric suffix. Source IDs are OpenStreetMap element types and IDs. Road widths and most building heights are estimated with the method recorded in each feature. The scene uses a flat reference plane at Y=0.

Coordinates are local metres on EPSG:32644. X increases east and Z increases south. The origin is E=622720, N=6099712. The first ring is the shell, followed by any holes. All rings repeat the initial vertex at the end. The runtime may move the floating origin without altering saved positions. Heading is clockwise from north. The spawn is on mapped footway 570435290 and starts at 107°, between the bearings to the theatre entrance and the memorial centroid. The theatre anchor identifies its mapped doorway, and the metro anchor identifies the street-level point of entrance 2.

The map data is © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0). Credit the contributor community on the game credits page and make the derived JSON and licensing information discoverable there. See [OpenStreetMap copyright](https://www.openstreetmap.org/copyright) and the [ODbL 1.0 license](https://opendatacommons.org/licenses/odbl/1-0/).

For local panorama indexing and licensed image collection, see the [Panorama Archive guide](panorama-archive.md).

For zoom-20 satellite references and exported camera footprints, see the [Satellite Survey guide](satellite-survey.md).
