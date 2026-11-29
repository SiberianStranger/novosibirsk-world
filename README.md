# Novosibirsk 1:1 — Siberian Kino

[Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Download for Windows x64](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.2.1)

Siberian Kino is a third-person city game set in Novosibirsk. You start at the monument on Lenin Square. Walk, run, or drive through a 1,024 × 1,024 m district built at 1:1 scale. The map shows parking, bus stops, and metro entrances. Ride bus No. 8 from the Lenin House to the Mayakovsky Cinema, or take the metro from Lenin Square to Krasny Prospekt and emerge onto a separate street area at Exit 6.

| Control | Action |
| --- | --- |
| WASD | Move or drive |
| Shift | Run |
| R | Sprint briefly |
| Space | Jump or brake while driving |
| Mouse wheel | Adjust camera distance or map zoom |
| E | Board or exit |
| M | Open the map |
| Esc | Pause, download a save, or restore a save from a file |

The game offers Russian and English. Version 0.2.1 is the current Windows release and remembers your language preference. Version 0.3.0 is in development. The [roadmap](ROADMAP.md) tracks district expansion and the four-season cycle, and the [changelog](CHANGELOG.md) records shipped changes.

## Run locally

From the repository root, run `npm ci` and then `npm run dev`. Run `npm run build` to write the browser build to `docs/play`. Run `npm test` to check saves, walking, driving, and passenger states.

See the [browser checks](tools/lab/README.md) and the [Windows packaging script](apps/desktop/Build-Portable.ps1) for platform-specific workflows.

## Project documentation

- [Technical specification and chapter index](docs/index.md)
- [Catalog of 100 landmarks](data/catalogs/landmarks.tsv)
- [Knowledge base](knowledge/README.md) and [release records](knowledge/releases.md)
- [Attribution](ATTRIBUTION.md) and [licenses](LICENSE.md)
