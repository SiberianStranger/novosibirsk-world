# Novosibirsk 1:1 — Siberian Kino

[Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Download 0.4.1 for Windows x64](https://github.com/SiberianStranger/novosibirsk-world/releases/download/v0.4.1/Siberian-Kino-v0.4.1-windows-x64.zip)

Siberian Kino is a third-person city game set in Novosibirsk. You start at the monument on Lenin Square. Walk, run, or drive through 16.97 km² at 1:1 scale, from the main railway station and Kalinina Square to the Ob embankment. Follow Krasny Prospekt past Alexander Nevsky Cathedral or take Fabrichnaya Street past the river port to Gorodskoye Nachalo Park. Ride bus No. 8 from the Lenin House to the Mayakovsky Cinema, or take the metro from Lenin Square to Krasny Prospekt and return to the continuous street map at Exit 6.

| Control | Action |
| --- | --- |
| WASD | Move or drive |
| Shift | Walk at a slower pace or use the handbrake while driving |
| R | Sprint briefly |
| Space | Jump or brake while driving |
| Mouse wheel | Adjust camera distance or map zoom |
| E | Board or exit |
| M | Open the map |
| Esc | Pause, download a save, or restore a save from a file |

Version 0.4.1 is available in Russian and English. The Windows ZIP includes WebView2 and can run offline after extraction. The [roadmap](ROADMAP.md) tracks district expansion and the four-season cycle. The [changelog](CHANGELOG.md) records shipped changes.

## Run locally

From the repository root, run `npm ci` and then `npm run dev`. Run `npm run build` to write the browser build to `docs/play`. Run `npm test` to check saves, walking, driving, and passenger states.

See the [browser checks](tools/lab/README.md) and the [Windows packaging script](apps/desktop/Build-Portable.ps1) for platform-specific workflows.

## Project documentation

- [Technical specification and chapter index](docs/index.md)
- [Catalog of 100 landmarks](data/catalogs/landmarks.tsv)
- [Knowledge base](knowledge/README.md) and [release records](knowledge/releases.md)
- [Attribution](ATTRIBUTION.md) and [licenses](LICENSE.md)
