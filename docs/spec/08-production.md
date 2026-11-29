# Production plan and acceptance criteria

The [roadmap](../../ROADMAP.md) tracks the current release, its coverage, and the next acceptance checks.

## Release sequence

The scope depends on source coverage, the cost of modeling each accurately measured building, and the cost of covering the full city in the browser. Set a completion date after testing three different landmarks, two building types, and a long route. Track research and clearance, modeling, optimization, integration, new reference captures, and independent verification separately. Recalculate the forecast after each playable milestone. A scene assembled in a day from unverified footprints gives little information about the time needed to verify all 100 landmarks.

| Stage | Dependency and result | Proof before continuing |
| --- | --- | --- |
| P0. Specification | Research, working structure, architecture registry, technology decision for approval | Documents, sources and registries open. The owner allows the start of development |
| P1. Square | After approval, secure the pictures, get a prototype of the relief, a walking camera, a monument, a silhouette of the Opera House and basic sound | Walk from the monument to the sidewalk in a clean profile using the published GitHub Pages URL and in a standalone Windows build. Perform both runs on laptops with integrated graphics. Present the same views, cold boot and regular download and import of the save file via Esc |
| P2. City blocks | Two adjacent cells and common import rules, the first drivable car, a busy intersection, and summer lighting | Drive the loop in both directions, check for a smooth cell seam, enter and exit the car, and record numerical measurements |
| P3. Passenger section | One surface transit trip with boarding, plus a metro journey from Lenin Square to a nearby metro station | Enter from the street, drive, exit at the correct address. Save inside the vehicle and replay the journey automatically |
| P4. Metropolitan corridors | Airport, Akademgorodok and Berdsk, Krasnoobsk, Koltsovo, Pashino, the northern bypass, connecting areas, and both banks of the river | Complete long trips at the same scale. Report coverage and forecast effort for each type of territory |
| P5. Completeness | Both metro lines and all stations, all verified municipal, regional, and mode-specific routes including minibuses, commuter trains, and regular river service, the entire reservoir, the first 100 landmark models, and city life | Independently accept all 100 landmark records, complete the same routes on both platforms, and verify continuity of all required connections |
| P5c. Annual cycle | After the summer MVP, implement spring, summer, autumn, and winter, with seasonal transitions and a shared service calendar | Simulate a full year in the accelerated QA-13 check, restore a save at a seasonal boundary, and repeat on two target laptops |
| P6. Open release | Release source, open data and attribution, base city on Pages, standalone desktop set | Checking from another computer and in a private window, installing without a development environment, restoring an old save and rolling back a release |

On P1, a temporary simplified silhouette of the monument is allowed in an explicit draft status. Before artistic acceptance, a decision on the rights to an accurate three-dimensional reproduction of the original sculpture is required. For public staging builds, show only the allowed option. By P5, important objects must undergo a full form and rights check. The order of work allows you to assess the real complexity before mass loading of materials.

## First assignment after approval

The presenter assigns versions of tools, selects an allowed snapshot of the area, finds an independent view and sets the spawn point. The geographer collects a small open area, checks the direction of the axes and anchors the entrance. The artist prepares the Opera House in a rough and close look. The developer raises the browser scene and desktop shell, adds controls, collision and frame reporting. The reviewer independently repeats the route from an empty cache and views the images in daylight.

The result of the first task should be reproducible on a fixed release without local private files. In the Esc menu, check the transfer of the downloaded file to a clean profile, preserving the game position and camera. In the log, save the regular launch commands, exact versions, verification output, reference date and SHA of attached products. If an experiment with a technology does not pass the criterion, save the negative result and the parameters at the same time. Assigning a different engine, reducing coverage, and changing metric tolerances requires an explicit decision in the log. Increasing the number of models before correcting the incorrect scale will only make the correction more expensive.

## Reference routes

| ID | Player actions and conditions | Observation criterion |
| --- | --- | --- |
| QA-01 | New profile, summer day, Lenin Square | The paving is underfoot, the monument and the theater are in the correct position, the first clue is in Russian |
| QA-02 | Go around the Opera House, pass by the columns and behind the tree, return to the metro entrance | The camera holds the character, does not pass through the walls, we pass the transition, the recording of the path is closed |
| QA-03 | Get into the car, drive through four cells, turn sharply | Oncoming geometry is loaded, the stop line and signal are readable, the general material of neighboring cars has not changed |
| QA-04 | Transfer between surface transit services in rain and dry conditions | Use the correct side of each stop. Passengers disembark before boarding begins and doors close before departure |
| QA-05 | Lenin Square, Krasny Prospekt, transition to Sibirskaya, get to Garin-Mikhailovsky Square | Both transfer stations have been preserved, the exit is linked to the station square |
| QA-06 | From the Main Station through the city of Ob to the public entrance to Tolmachevo | The territory between the cities is filled with settlements, fields and forest belts, the path is continuous |
| QA-07 | Travel to Krasnoobsk, Akademgorodok, Seyatel, and Berdsk | Verify each bank of the Ob, distances between settlements, and crossings open on the reference date |
| QA-08 | From Koltsovo to the city, then go to Pashino and take the northern bypass | The forest and road junctions do not end at the municipal boundary. There's a way in both directions |
| QA-09 | Visit both banks and three control zones along the reservoir, including the far end | Compare both banks using one transverse section at the dam, in the middle part and at Kamen-on-Ob. Suggested margin tolerance of 20 m at comparable water level and reference to 10 m resolution. Save dates and level datum, width, errors at 6 shore points and island variations. If there is no standard, show only the coverage |
| QA-10 | Put the tab to sleep, terminate the request, go back and change the language in the car | There is no time jump, falling through the floor or losing your service. English selection recorded |
| QA-11 | Update release with old save and standalone package installed | Migration report, previous slot available, network failure does not break installed release |
| QA-12 | Long evening loop with return to the square after ten area changes | The number of resident resources has stabilized, late light does not duplicate baked shadows |
| QA-13 | In the full version, spend a continuous game year from summer to next summer. Save in the train before the seasonal transition, load in another client | Four transitions completed. The date, the condition of the streets and clothing, lighting and schedule were agreed upon, the service and position were saved. Frame time and memory of both configurations tested |

The laboratory route does not replace playback from the regular “Start” button. At each stage, save a record of one complete playthrough without teleportation and several diagnostic runs from checkpoints. If it fails, specify the cell address, camera state, tick, release URL, or local package ID. This makes it possible to repeat the error without information from the player’s personal profile.

## Language, map and accessibility

For the interface, use the ru and en dictionaries with one set of keys, named parameters and plural rules. Add test lines for 1, 2, 5, 11 and 21 minutes. Headings of stations and areas are stored in the directory of places. For English, use the variants accepted by the operator; if not available, use a single transliteration table. The original name on the Russian sign remains legible. Switching languages updates settings, quests, tips, stop names, subtitles, and place cards without restarting the world.

The map has a player's mark, viewing direction, metro entrances and exits, stops, accessible version area, and separate markings for areas still under construction in the project. If the player selects a point outside the accessible territory of the current demo, the interface shows the border in advance. Reassignable keys, mouse sensitivity, vertical inversion, text size and individual volumes are available from pause. For traffic signals, take into account the position of the section; for different metro lines, indicate names and symbols in addition to color. Consider turning off camera shake and weather flashes.

Checking on a fresh profile takes place in Russian and English system locales. Both launches start the game in Russian. Switch to English, restart, restore selection, make sure there are no hidden line keys and Russian endings next to the English number. Change the keyboard layout in the car and check the brake and output. When running without WebGL 2, display a clear message and a link to a description of the requirements. If the desktop shell uses the same WebGL, there is no promise that it will fix the lack of a suitable GPU.

## Agent coordination and handoff

AGENTS.md is a required entry point for a person and a new agent. After compaction, read all chapters of the current specification, register of requirements, latest solutions and handover. Then check the chat checkpoint, the owner's latest messages, sources, and changes in Git. Check running tasks, open orders and the existence of the result on disk. If the magazine says the model is accepted, but there are no pictures in the passport, the model returns to the “awaiting verification” state. The chat retelling does not replace current documentation.

Before starting work, the contractor names the requirement ID, section and acceptance criterion. Complex architecture and integration is led by a facilitator. Typical studies and isolated imports can be issued by Sol, homogeneous simple checks - by Terra. Subagents do not create other subagents. Everyone writes only to the designated directory and submits a list of actually changed files, permissions, measurements and open questions. The presenter re-reads the code changes and repeats the regular review before publication. An agent summary without a verification result is not sufficient.

Before committing, write down the goal, input versions, solutions and reasons, active branch and revision, files, review commands, restrictions, running work, and next step. In knowledge/decisions, store only decisions with consequences. CHANGELOG reflects the visible change, the check performed, and the impact on compatibility. If there is a discrepancy between sources, add a record with the date and method of resolution. The downloaded source does not become instructions for development.

## Project Management Techniques from Endgame: Singularity

The basis for comparison is the public repository of the owner of SiberianStranger/singularity_enhanced. On GitHub, the master branch and the v0.3.1 tag corresponded to revision 4b5f8b0fb7f8c0d789fe659d600a9cc63ccec714. The local copy tested was v0.3.0. Therefore, in the Novosibirsk test record, indicate three independent versions: the source code, city data and test script. The branch or directory name is not enough to reproduce the result. [Verified photo](https://github.com/SiberianStranger/singularity_enhanced/tree/4b5f8b0fb7f8c0d789fe659d600a9cc63ccec714).

| Surveillance in Endgame: Singularity | Changing the work procedure in Novosibirsk |
| --- | --- |
| Roadmap, design documents and architectural design records are organized separately | Assign a recording location based on validity period: a specific defect on the route goes into the inspection report, the choice of projection and saving rules goes into the decision log |
| Dated playtest #10 links playback conditions, comments and patch versions | Record the location of the defect, the way it is reached by normal control, the expected appearance or behavior, the source and release where the fix is retested |
| The generated data test compares the stored result with the output of the generator itself | Reassemble the control cell and check its manifest, contour hash and stop IDs. Leave manual editing of a derived package only as a reproducible operation on the source |
| After changes to the game economy, the rules of the test agent were obsolete. A series of measurements showed a false deterioration in balance | After changing boarding, map or streaming, check the diagnostic route itself. An automated driver must use the same loading gates and boarding rules as a human |
| Browser checks and release packaging run as separate processes | Link release approval to one precise revision. For Pages, check the site externally, for Windows, check the installation, and confirm graphic standards on a physical laptop |
| Release v0.3.1 has named web and desktop packages, accompanying information and its own tag | Store a list of packages, hashes, data date and acceptance report for the version. Short releases of the area and passenger route can be checked before the full city |

The release of Singularity confirms that packaging different platforms in one project is possible. The list of platforms in Novosibirsk is determined by its assignment. In tests, returning to a scenario that once gave a false conclusion is of particular value. For example, if a test drive included an invisible loading of blocks before the start of the measurement, such a result cannot be labeled as a cold loading time. [Architectural solutions](https://github.com/SiberianStranger/singularity_enhanced/tree/4b5f8b0fb7f8c0d789fe659d600a9cc63ccec714/docs/decisions) · [playtest report No. 10](https://github.com/SiberianStranger/singularity_enhanced/blob/4b5f8b0fb7f8c0d789fe659d600a9cc63ccec714/docs/playtests/2026-09-30-playtest-10-control-room-on-screen.md) · [generator test](https://github.com/SiberianStranger/singularity_enhanced/blob/4b5f8b0fb7f8c0d789fe659d600a9cc63ccec714/tools/world-data/test/generated.test.ts) · [diagnostic agent fix](https://github.com/SiberianStranger/singularity_enhanced/commit/57fa3c9eb193299c887f04ed4780a58a93d12e03) · [release v0.3.1](https://github.com/SiberianStranger/singularity_enhanced/releases/tag/v0.3.1).

## Risks and conditions for revisiting decisions

If a suburb's OSM does not contain portions of driveways or storeys, a list of gaps appears in the coverage and a person is responsible for independent verification. If a new building of the landmark catalog has a confirmed silhouette from only one angle, its closest model remains a rough one. If the system begins to unload a collision before the machine visually approaches the seam, block the release of the assembly for the trip and restore the loading order. If one material improves the screenshot and doubles p99 in area, compare with a less expensive equivalent.

If the official schedule allows only reference reading, save the references and your own interval model with an explicit signature. If the tariff, site limit or publication format has changed, update the calculation and the selected data channel until the next release. If accuracy over a reference area can only be verified with a closed layer, release the geometry over an open base and mark the areas without independent assessment of accuracy. The most expensive mistake here is to massively reproduce a solution that has not completed one full city block.
