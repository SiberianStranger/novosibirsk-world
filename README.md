# Novosibirsk 1:1 — Siberian Kino

[Play the 0.5.8-p2 browser update](https://siberianstranger.github.io/novosibirsk-world/play/) · [Download 0.5.8-p1 for Windows](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.8-p1) · [Download the 0.5.8 Windows preview](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.8) · [Download 0.5.7 for Windows x64](https://github.com/SiberianStranger/novosibirsk-world/releases/download/v0.5.7/Siberian-Kino-v0.5.7-windows-x64.zip)

Siberian Kino is a third-person 1:1 game set in Novosibirsk Oblast. Start beside the monument on Lenin Square and explore the detailed original city centre. Beyond it, 43,443 independently addressed terrain tiles cover the oblast, the Ob Reservoir shore and the mapped approach to Kamen-na-Obi. The regional roads and buildings use OpenStreetMap geometry with general-purpose facades and Copernicus relief.

Drive to Tolmachevo Airport or Akademgorodok, ride the modeled bus routes, or take the metro from Ploshchad Lenina to Krasny Prospekt. Two walking passages join Krasny Prospekt to Sibirskaya, where trains run to Ploshchad Garina-Mikhaylovskogo at the railway square. [Region and driving checks](docs/research/oblast-streaming.md) · [Metro stations](docs/research/metro-stations.md).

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
| P | Right a stopped overturned car when the prompt appears |
| M | Open the map |
| Esc | Pause, download a save, or restore a save from a file |

Version 0.5.4 extends the detailed city north from Lenin Square through Kalinina Square to the Jubilee department store. Scheduled buses pull up to verified platforms. Pedestrians walk, wait, sit, enter transit and get off at their destinations. The player can crouch inside a bus and climb reachable ledges around the monument. The game is available in Russian and English. The Windows ZIP includes WebView2 and runs offline after extraction. [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Browser frame profile](docs/research/browser-frame-profile-054.md).

## Run locally

From the repository root, run `npm ci` and then `npm run dev`. Run `npm run build` to write the browser build to `docs/play`. Run `npm test` to check saves, walking, driving, and passenger states.

## 0.5.8-p2

This performance update keeps railway sleepers grouped in smaller visible batches, reduces repeated road checks when a scheduled bus must already stop, and aligns the driver and occupied car to the same rendered transform. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47654052333) · [Paired performance profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47654938844).

## 0.5.8-p1

This checked update adds illumination to 13 photo-textured façades, fixes pedestrian motion pacing and recovery, and restores the ordinary city train journey across the Ob through alighting at Жилмассив. The game still displays 0.5.8. The reported performance and driver-position issues are under investigation. [Checked source run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47647283544).

## 0.5.8 preview

This intermediate build includes the assembled railway, tram, weather and city changes. Character recovery can still pin the player under a vehicle. The extended browser railway exit and some metro scenarios remain under verification. [Preview notes](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.8) · [Exact build checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47630383389).

The railway joins Novosibirsk-Glavny to the city terminals and the southern line through Seyatel, Berdsk, Iskitim and Cherepanovo. Board at an open platform-side door, use **F** for a seat, and use **Esc** to export a moving ride. The track, timetable and rolling-stock documentation describes the dated records and the parts reconstructed from available evidence. [Railway service](docs/research/regional-rail-service-058.md) · [Passenger controls](docs/research/rail-passenger-058.md).

Pause and open **Settings** to change language, sound, time of day or weather. A portable save carries time and weather. Lighting quality belongs to each device. When debug mode is on, **T** toggles turbo behind the wheel of a car. [Lighting and weather](docs/research/weather-058.md) · [0.5.8 acceptance](ROADMAP.md#acceptance-for-058).

## 0.5.7

The VAZ-2101, VAZ-2114 and VAZ-21099 have individually calibrated handling and revised bodywork at all three detail levels. The player keeps the same character when driving or flying. Route 13 runs in both directions with the January 2022 stop order, open-door boarding, on-board seating and portable saves. [Vehicle calibration](docs/research/vehicle-dynamics-057.md) · [Route 13 evidence](docs/research/novosibirsk-trams-2022.md) · [Release checks](ROADMAP.md#acceptance-for-057).

Walk the lower right-bank promenade to the river terminal, use the stairs to the upper paths, or drive the Oktyabrsky, Dimitrovsky and Bugrinsky bridges. The Ob crossings have separate road and shore supports. Look for the covered metro bridge beside the Oktyabrsky crossing. [Waterfront](docs/research/waterfront-057.md) · [Bridge profiles](docs/research/ob-bridges.md).

## 0.5.6

Version 0.5.6 extends the detailed route from Lenin Square to Novosibirsk-Glavny and adds the walkable station forecourt. The street fleet uses VAZ-2101, VAZ-2114 and a reconstructed VAZ-21099. The updated Mi-2 has an independent orbit camera, rooftop exits and airborne exits. [Station corridor](docs/research/station-corridor-056.md) · [Metro stations](docs/research/metro-stations.md) · [Car models and attribution](docs/research/zhiguli.md) · [Verification](ROADMAP.md#acceptance-for-056).

| Control | Action in 0.5.6 |
| --- | --- |
| M | Open the local atlas at the player. Use Entire region for the province view |
| E | Enter the Mi-2 at the cockpit door. Step out on a clear landing surface or jump out in flight |
| I | Start or stop the Mi-2 engines |
| W/S, A/D | Pitch and bank in the Mi-2 |
| Z/X | Turn the Mi-2 left or right |
| Shift, Ctrl | Climb or descend in the Mi-2 |
| Arrow keys | Orbit the Mi-2 camera independently from the aircraft |
| Debug mode, then R | Toggle unlimited sprint for the current session |
| Debug mode, then P | Push a nearby overturned car toward its wheels |
| Save debug data | Download a bounded whole-session journal from the pause or error menu |

The diagnostic journal uses browser-local storage for chronological events and periodic measurements. It can include game positions, input modes and render, timing, save and streaming details. The export reports unavailable storage, size limits and any retained-detail gaps. Error records include recognized technical messages and bundle positions. [Mi-2 controls](docs/research/mi2.md) · [Flight streaming](docs/research/aerial-streaming-055.md) · [Building typology catalogue](docs/research/building-typology-catalogue.md).

See the [browser checks](tools/lab/README.md) and the [Windows packaging script](apps/desktop/Build-Portable.ps1) for platform-specific workflows.

## Local research tools

The Windows asset catalogue launcher opens the local model and texture library with source records, licences, WebGL preview and exportable comments. The survey tools collect paired satellite and map layers by zone and save selected panorama frames. [Asset catalogue launcher](start-asset-viewer.bat) · [Catalogue instructions](tools/viewer/assets/README.md) · [Satellite and map batch](tools/geo/satellite-survey.md) · [Panorama archive](tools/geo/panorama-archive.md).

## Project documentation

- [Technical specification and chapter index](docs/index.md)
- [Catalog of 100 landmarks](data/catalogs/landmarks.tsv)
- [Local PastVu archive viewer](tools/viewer/pastvu/README.md)
- [Knowledge base](knowledge/README.md) and [release records](knowledge/releases.md)
- [Attribution](ATTRIBUTION.md) and [licenses](LICENSE.md)
