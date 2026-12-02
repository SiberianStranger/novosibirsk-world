# Novosibirsk 1:1 — Technical specification

Siberian Kino is a third-person city game at 1:1 scale. Version 0.5.3 adds walk-up bus boarding, street and passenger seating, more bus services and a bus route layer in the Atlas. It also adds the Bulgarian House arcade and articulated pedestrian impacts. The game retains the 259 detailed central cells and streams 43,443 terrain addresses across Novosibirsk Oblast and the Kamen access road. [Roadmap](../ROADMAP.md) · [Play in your browser](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.3).

The fourteen chapters describe the full game and its acceptance criteria. The roadmap records which parts are playable today.

| Chapter | Scope |
| --- | --- |
| [World and fidelity](spec/01-world.md) | Define the territory and how to measure fidelity to the real city |
| [Geodata and world assembly](spec/02-geodata.md) | Use 2GIS for comparison and identify open sources for public geography |
| [Client, formats, and world loading](spec/03-runtime.md) | Share one client between the browser and standalone Windows application |
| [City art and asset production](spec/04-art.md) | Verify architecture, people, vehicles, materials, weather, and sound |
| [Player, transit, and city life](spec/05-simulation.md) | Define pedestrian, driver, passenger, traffic, and metro behavior |
| [Performance, lab, and publication](spec/06-performance.md) | Meet laptop integrated-GPU budgets and publish within GitHub Free limits |
| [Reuse, open material, and rights](spec/07-reuse.md) | Evaluate which parts of four external projects and ExM can be reused |
| [Production plan and acceptance criteria](spec/08-production.md) | Define each milestone and its reproducible checks |
| [Asset conversion for integrated graphics](spec/09-conversion.md) | Choose retopology, baking, or generation based on an asset’s origin |
| [Portable saves](spec/10-portable-save.md) | Download a save through Esc and resume in another browser or on Windows |
| [Full transit network and map expansion](spec/11-regions-transit.md) | Cover transit services and passenger journeys, then expand into the oblast and neighboring regions |
| [Lessons from TES, Fallout, and GTA](spec/12-open-world-lessons.md) | Review primary sources and evaluate techniques on integrated graphics |
| [Future multiplayer support](spec/13-multiplayer.md) | Separate input and state for future sessions with dozens of players |
| [Naming and in-game labels](spec/14-names.md) | Record the approved Siberian Kino title and rules for UI names |

[Landmark catalog](../data/catalogs/landmarks.tsv) · [Requirements matrix](../knowledge/requirements.md) · [Research snapshots](research/snapshots.md) · [Project handoff](../knowledge/handoff/current.md) · [Project instructions](../AGENTS.md) · [Attribution](../ATTRIBUTION.md).

## Research for the first playable area

[2GIS comparison](research/2gis-square.md) · [Housing series](research/housing-series.md) · [Model catalogs](research/model-catalogs.md) · [Street photographs and materials](research/street-photo-sources.md) · [Panorama alignment](research/panorama-check.md) · [Three.js for large worlds](research/three-large-worlds.md) · [PastVu archive methodology](research/pastvu.md).
