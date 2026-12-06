# Regional rail passengers

A passenger stays in the same car while the train advances over the metric railway graph. The player crosses the open doorway along the stock's vestibule step profile. Boarding and alighting require a compatible stop, a released door on the platform side, deck support and a clear landing. The player walks the vestibule and aisle in the car's coordinate frame. F sits or stands when a seat is within reach and C toggles crouching. The original player body follows the car pose with a fitted seated pose. Nearby passenger seats have a stable occupancy pattern.

The existing portable save schema carries an optional railway entry with the dispatcher time, all active and staged runs, their occupied blocks and the rider's car, seat or step position. Files without a railway entry initialize the dispatcher from the start. Import checks the candidate service and rider before changing live crossing signals or the player. Camera focus and world streaming follow the actual occupied car throughout the journey.

## Profile and timetable evidence

The profile test uses the dated railway network, the active Ob bridge and the real dispatcher with a lightweight terrain stub. Both journeys boarded at Новосибирск-Главный, traversed the saloon, saved and reconstructed the rider in motion, continued the restored service, alighted onto the correct platform and boarded the reverse direction.

| Route | Distance travelled | Moving save | Wait before reverse boarding |
| --- | ---: | --- | ---: |
| Главный → Пригородный Простор | 14,940.135 m | On the active Ob rail bridge | 763.5 s |
| Главный → Черепаново | 107,684.995 m | South of Novosibirsk, past 30 km | 73.5 s |

The first journey starts at Главный along the longer city-through service. At Пригородный Простор only the central cars reach boarding edges. The test boards car 3, whose doors are released at both endpoints. The operating timetable, platform assignments and waits in this build are simulated. Source evidence for the historical services and gaps is recorded in the [commuter rail inventory](novosibirsk-commuter-rail-2022.md).

Run `tests/routes/rail-boarding.test.ts` with the game's esbuild and Node test runner. `NSK_RAIL_TEST_NETWORK` can point to the checked historical network package when using a sparse checkout. The ordinary client scenario lives in `tools/lab/rail-passenger-browser.cjs`. Its starting portable file places the player on the station platform approach. After that, the check uses ordinary walking, seat controls, export and import. The city case observes continuous motion on and off the railway bridge, then alights and restores a save at Zhilmassiv. The mapped deck at Zhilmassiv leaves a gap beyond the steps of car 3. The front right door of car 7 reaches the existing deck there and at Glavny. The native regression follows car 7 and checks support at that door. The browser replays use the same car and record the physical landing. The profile tests exercise train service and rider motion; separate checks cover client visuals, operating system dialogs and approaches from station buildings.
