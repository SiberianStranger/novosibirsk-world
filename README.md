# Novosibirsk 1:1 — Siberian Kino

[Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Download 0.5.3 for Windows x64](https://github.com/SiberianStranger/novosibirsk-world/releases/download/v0.5.3/Siberian-Kino-v0.5.3-windows-x64.zip)

Siberian Kino is a third-person 1:1 game set in Novosibirsk Oblast. Start beside the monument on Lenin Square and explore the detailed original city centre. Beyond it, 43,443 independently addressed terrain tiles cover the oblast, the Ob Reservoir shore and the mapped approach to Kamen-na-Obi. The regional roads and buildings use OpenStreetMap geometry with general-purpose facades and Copernicus relief.

Drive to Tolmachevo Airport or Akademgorodok, ride the modeled sections of bus routes 8, 21 and 54, or take the metro between Ploshchad Lenina and Krasny Prospekt. The two 100 m passenger halls have separate tracks for each direction, new entrance and transfer geometry, and a four-coach train. [Region and driving checks](docs/research/oblast-streaming.md) · [Metro stations](docs/research/metro-stations.md).

| Control | Action |
| --- | --- |
| WASD | Move or drive |
| Shift | Walk at a slower pace or use the handbrake while driving |
| R | Sprint briefly |
| Space | Jump or brake while driving |
| C | Squat or stand on a stable surface, including a car bonnet |
| Mouse wheel | Adjust camera distance or map zoom |
| E | Board, exit, or take over a stopped car at the driver’s door |
| M | Open the map |
| Esc | Pause, download a save, or restore a save from a file |

Version 0.5.3 adds walk-up bus boarding, seating on streets and in transit, and a bus route layer in the Atlas. The Bulgarian House now has a modeled corner tower and courtyard arcade. Heavy vehicle impacts trigger an articulated pedestrian fall with recovery to standing. The game is available in Russian and English. The Windows ZIP includes WebView2 and runs offline after extraction. [Physics checks](docs/research/city-rigid-physics.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md).

## Run locally

From the repository root, run `npm ci` and then `npm run dev`. Run `npm run build` to write the browser build to `docs/play`. Run `npm test` to check saves, walking, driving, and passenger states.

See the [browser checks](tools/lab/README.md) and the [Windows packaging script](apps/desktop/Build-Portable.ps1) for platform-specific workflows.

## Project documentation

- [Technical specification and chapter index](docs/index.md)
- [Catalog of 100 landmarks](data/catalogs/landmarks.tsv)
- [Local PastVu archive viewer](tools/viewer/pastvu/README.md)
- [Knowledge base](knowledge/README.md) and [release records](knowledge/releases.md)
- [Attribution](ATTRIBUTION.md) and [licenses](LICENSE.md)
