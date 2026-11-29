# Changelog

## Unreleased

- Connected the main railway station, State Circus, Central Market and Aura to the central surface, with public exterior approach markers and a 5.5 km reference road route.
- Expanded the grid to 120 cells while retaining the former 54 cell IDs and URLs, legacy save anchors and the original road circuits. The new cells arrive in four shared packages.
- Added 58 connected cells toward Rechnoy Vokzal metro and Mikhailovskaya Embankment. The atlas shows the playable perimeter and the Ob River has mapped water and bridge collision.
- Added 63 connected cells up Krasny Prospekt to Gagarinskaya and Kalinina Square, with a 3.37 km directed road reference and verified exterior approaches.
- Reduced startup map downloads for the north and south variants by sharing feature records within each package and moving the full directed road graph out of the startup queue.
- Added bilingual Atlas destinations up to Kalinina Square and documented verified station and Kalinina sightlines. [Camera references](docs/research/station-kalinina-sightlines.md)

The player can jump onto the bonnet of a slow-moving traffic car and hop from there to its roof. The car carries the player until they jump off or lose their footing under hard acceleration, braking, a skid or higher speed. Saving on a moving car preserves the position and height for a fall when the save is loaded. [Vehicle riding](docs/research/traffic-riding.md)

## 0.3.0 — Downtown streets and vehicle handling

Released November 29, 2026. [Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.3.0).

The map covers 3.54 km² across 54 downtown cells. It extends the playable streets toward Kamenskaya Street and connects Exit 6 of Krasny Prospekt to the main map. The City Trading House has a dedicated model with photo-derived facade and metro entrance textures. [Map provenance](data/derived/p2-world.md) · [City Trading House asset notes](assets/source/trade-house.md).

The playable character now uses the mature pedestrian model with dedicated run, sprint, jump, and landing animations. Movement adds gradual acceleration and a recoverable sprint, and saves can restore horizontal momentum while airborne. Street audio distinguishes footsteps on pavement, grass, and asphalt, and adds vehicle sounds tied to engine load, shifting, braking, tire slip, and impacts.

Traffic follows four through routes across six lanes. Drivers maintain speed-dependent separation and check the junction exit before entering. Pedestrians wait for a compatible signal at two mapped crossings. Regression checks cover movement and save restoration, both driving loops, and traffic passing the chapel after a blockage clears. [Traffic analysis](docs/research/center-traffic.md) · [Release acceptance criteria](ROADMAP.md#acceptance-criteria-for-030).

Vehicle handling uses adapted Jolt Physics calculations for wheel slip, tire impulses, automatic shifting, clutch timing, and engine torque. The model follows suspension travel, and the camera eases through turns, braking, and reverse. Shift activates the handbrake. [Vehicle research](docs/research/car-dynamics.md) · [Source and license](ATTRIBUTION.md).

## 0.2.1 — Language persistence

Released November 29, 2026. The game remembers the language selected on the title screen or in the pause menu. Loading a save file restores the language recorded in that save. The Chromium check now switches languages on the title screen before resuming play. [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.2.1).

## 0.2.0 — City blocks and passenger journeys

Published for browsers on November 29, 2026. [Roadmap](ROADMAP.md) · [Source at v0.2.0](https://github.com/SiberianStranger/novosibirsk-world/tree/v0.2.0).

The central district is divided into 16 cells. This release added a drivable car with safe exit beside the door, background traffic and signals, a short bus service, and a metro journey ending in a separate street area. Saves retain passenger and vehicle state. Other additions include camera zoom, jumping, a separate sprint action, and a map arrow showing the character’s heading.

The Opera House, surrounding buildings, and public-space details were refined using archival measurements, SKP models, and street-level and satellite imagery. Materials represent the dome’s scales and the four-part paving pattern. The release added three-dimensional spruce trees and one mature pedestrian. His clothing remains subject to a separate art review. [Release verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46198438788).

## After the laptop playtest — November 28, 2026

Added checks for two kinds of memory headroom and a limit on concurrent local runs. Corrected the map arrow to follow character heading. These changes landed in source after the first test ZIP.

## First playable area — November 28, 2026

Siberian Kino became the approved title. The first summer walking area covered Lenin Square, with the monument as a starting landmark, the Opera House, a metro entrance, ambient street activity, and sound. The same scene runs in a browser and the Windows desktop shell. Save files can be downloaded through the Esc menu and carried between clients.

Added end-to-end checks for walking, save files, and discovering landmarks, along with a diagnostic camera for matching panoramas. Local captures are stored separately from the code and distribution. Research covered geodata, standard building series, model sources, and scaling Three.js to a large world.

## 0.1 — November 28, 2026

Established project directories, a technical specification, a catalog of 100 landmarks, the source-data inventory, technology decisions, and acceptance criteria. Reviewed four external projects, local 2GIS data, and ExM material. Recorded GitHub Free limits and the publication workflow.

Both target configurations were clarified to use laptop integrated graphics. Added workflows for retopology, baking, and texture generation, plus a dedicated check for derivative asset rights. Measurements from four local models provide examples for planning conversion. The specification also gained portable saves from the Esc menu, the full transit network, future regional expansion, research on TES, Fallout, and GTA, and an architecture for future server sessions with dozens of players.

Summer was confirmed for the MVP. In the full game, spring, summer, autumn, and winter follow an in-game calendar. The acceptance plan covers the annual cycle on foot, in transit, and when transferring a save. Thirty more K-words were proposed for the cover line NOVOSIBIRSK 1:1 / SIBERIAN …, drawing on everyday life in Russia, city observation, and humor.

The verification process adopted lessons from Endgame: Singularity on reproducible slices, failures caused by test scenarios, and linking playtest findings to the build that fixes them. The specification was submitted for approval before programming began.
