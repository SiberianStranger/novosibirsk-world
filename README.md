# Novosibirsk 1:1 — Siberian Kino

[Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Download 0.5.4 for Windows x64](https://github.com/SiberianStranger/novosibirsk-world/releases/download/v0.5.4/Siberian-Kino-v0.5.4-windows-x64.zip)

Siberian Kino is a third-person 1:1 game set in Novosibirsk Oblast. Start beside the monument on Lenin Square and explore the detailed original city centre. Beyond it, 43,443 independently addressed terrain tiles cover the oblast, the Ob Reservoir shore and the mapped approach to Kamen-na-Obi. The regional roads and buildings use OpenStreetMap geometry with general-purpose facades and Copernicus relief.

Drive to Tolmachevo Airport or Akademgorodok, ride the modeled sections of bus routes 8, 21 and 54, or take the metro between Ploshchad Lenina and Krasny Prospekt. The two 100 m passenger halls have separate tracks for each direction, new entrance and transfer geometry, and a four-coach train. [Region and driving checks](docs/research/oblast-streaming.md) · [Metro stations](docs/research/metro-stations.md).

| Control | Action |
| --- | --- |
| WASD | Move or drive |
| Shift | Walk at a slower pace or use the handbrake while driving |
| R | Sprint briefly |
| Space | Jump or brake while driving |
| C | Squat or stand on a stable surface, including a car bonnet |
| F | Sit on an available seat or stand up |
| Mouse wheel | Adjust camera distance or map zoom |
| E | Board, exit, or take over a stopped car at the driver’s door |
| M | Open the map |
| Esc | Pause, download a save, or restore a save from a file |

Version 0.5.4 extends the detailed city north from Lenin Square through Kalinina Square to the Jubilee department store. Scheduled buses pull up to verified platforms. Pedestrians walk, wait, sit, enter transit and get off at their destinations. The player can crouch inside a bus and climb reachable ledges around the monument. The game is available in Russian and English. The Windows ZIP includes WebView2 and runs offline after extraction. [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Browser frame profile](docs/research/browser-frame-profile-054.md).

## Run locally

From the repository root, run `npm ci` and then `npm run dev`. Run `npm run build` to write the browser build to `docs/play`. Run `npm test` to check saves, walking, driving, and passenger states.

## 0.5.5 candidate

The development build expands the reconstructed 2021 to early-2022 centre and northern corridor. It adds an original Mi-2 on the Opera service apron, wider regional street detail, and an altitude-aware terrain overview. The candidate also contains changes to overturned-car exits, vehicle impacts, the Kalinina traffic merge, the memorial camera and pedestrian spawning. The download at the top is the published 0.5.4 release. [Candidate verification and remaining work](ROADMAP.md).

| Control | Action in the candidate |
| --- | --- |
| M | Open the local atlas at the player. Use Entire region for the province view |
| E | Enter the Mi-2 beside its left cockpit door, exit after touchdown or leave a stationary overturned car from a safe side |
| I | Start or stop the Mi-2 engines |
| W/S, A/D, Q/X | Flight cyclic and yaw |
| Space, Shift | Increase or decrease helicopter collective |
| Debug mode, then R | Toggle unlimited sprint for the current session |
| Debug mode, then P | Push a nearby overturned car toward its wheels |
| Save debug data | Download a bounded whole-session journal from the pause or error menu |

The diagnostic journal uses browser-local storage for chronological events and periodic measurements. It can include game positions, input modes and render, timing, save and streaming details. The export reports unavailable storage, size limits and any retained-detail gaps. Error records include recognized technical messages and bundle positions. [Mi-2 controls](docs/research/mi2.md) · [Flight streaming](docs/research/aerial-streaming-055.md) · [Building typology catalogue](docs/research/building-typology-catalogue.md).

See the [browser checks](tools/lab/README.md) and the [Windows packaging script](apps/desktop/Build-Portable.ps1) for platform-specific workflows.

## Project documentation

- [Technical specification and chapter index](docs/index.md)
- [Catalog of 100 landmarks](data/catalogs/landmarks.tsv)
- [Local PastVu archive viewer](tools/viewer/pastvu/README.md)
- [Knowledge base](knowledge/README.md) and [release records](knowledge/releases.md)
- [Attribution](ATTRIBUTION.md) and [licenses](LICENSE.md)
