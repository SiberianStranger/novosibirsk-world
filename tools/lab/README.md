# Verify game builds

From the repository root, run `npm ci`, `npm test`, and `npm run build`. For development, `npm run dev` serves the Vite client. To test the release files, run `python -m http.server 5174 --bind 127.0.0.1 --directory docs` and open [the local game](http://localhost:5174/play/).

Browser checks require Playwright with Chromium. The scripts use the installed `playwright` package or the module at the absolute path in `PLAYWRIGHT_MODULE`. Set `CHROME_BIN` to a local Chrome executable if needed. Run one scenario at a time, especially on laptops with shared graphics memory.

- `node tools/lab/p1-browser.cjs http://localhost:5174/play/` checks a clean launch in Russian, movement, the map, language switching, downloading and importing a save after clearing IndexedDB, and rejection of a damaged file.
- `node tools/lab/p1-route.cjs http://localhost:5174/play/` visits the monument, metro entrance 2, and the Opera House through the normal controls. The test uses camera and key input and reads the player’s position. It records frame intervals along the route in `local/qa/p1-route-results.json`.

The lab parameter exposes read-only diagnostic state. Captures are written to `local/screenshots/game` and stay outside Git and ZIP distributions. The numerical tests run without a GPU. See the [geodata register](../../data/derived/README.md) and [landmark notes](../../assets/source/landmark-notes.md) for geometry and source records.

## Windows workstation limits

On a workstation with `local/qa/host-policy.json`, the build and test commands, the browser scenarios `p1-browser.cjs`, `p1-route.cjs`, and `isolated-panorama.cjs`, the `Build-Portable.ps1` packaging script, and the archiver request a shared resource budget automatically. The marker is absent by default on other machines. For other demanding local commands, use `python -I -S tools/lab/host_budget.py run NAME -- EXECUTABLE ARGUMENTS`. Check current limits with `python -I -S tools/lab/host_budget.py status`. The supervisor runs in the background.

On exit code 75, save the handoff and continue with lightweight work. To verify the limiter without a stress test, run `python -I -S tests/test_host_budget.py`. These tests use small child processes and simulate low memory without allocating it.

## GitHub release checks

In [Game build and checks](../../.github/workflows/game.yml), separate jobs check the map and unit tests, drive both road loops in simulation, and build the client. The build job stores the web files and their SHA-256 checksums. Each Chromium job verifies that artifact before testing walking, the atlas and saves, road driving and audio, the bus, the metro, the survey camera or loading and retry.

For Windows, create a version tag and a draft release. Run the same workflow with the tag in `release_tag`. Set `web_run_id` to reuse a complete successful run at that tag's commit. The workflow checks the repository, revision, required job results and asset hashes before packaging. It uses the test driver from the workflow revision and builds the Windows client from the release tag.

The [Windows check](ci-desktop.ps1) extracts the ZIP on a clean remote runner and uses Windows UI Automation to launch `SiberianKino.exe`, enter the walking scene and pause. A firewall rule restricts outbound traffic from the bundled WebView2. The [public download check](../../.github/workflows/test-windows-release.yml) independently downloads the published archive over anonymous HTTPS, verifies its size and SHA-256 and repeats the offline startup. Native file dialogs can be tested with the optional workflow input. Record the size, checksum and workflow run in the [release records](../../knowledge/releases.md).


## Arbitrary cameras and private image comparisons

Open the running game with `?survey=1&x=112&z=-192.33&height=220&heading=357.9&pitch=-90&hfov=60&span=158.7`. X is east, Z is south and height is metres above the local origin. Heading is clockwise from grid north. Positive pitch looks up. Field of view is horizontal. Omit `span` for perspective; supplying a horizontal span in metres selects the orthographic camera for overhead registration. Survey mode leaves player position and saves untouched. To reposition a live survey from the browser console, call `nskSetSurveyPose({x:202.2,z:-140.78,height:1.75,heading:270,pitch:0,hfov:94})`.

The batch tool reuses a single headless browser context and WebGL scene. It stores a plain game frame, a separate measurement overlay, camera parameters and a private index under `local/screenshots`. It accepts a running development URL, or serves a compiled game directory on an ephemeral loopback port and closes it on completion. The installed Playwright package, `PLAYWRIGHT_MODULE`, or the existing local QA install supplies Chromium. `CHROME_BIN` can select another installed Chromium executable.

```powershell
node tools/lab/survey-capture.cjs --base http://localhost:5173/ --x 202.2 --z -140.78 --height 1.75 --heading 0 --pitch 0 --hfov 94 --sweep 90 --id opera-exit --out local/screenshots/opera-turn
node tools/lab/survey-capture.cjs --site docs/play --plan tools/lab/park-survey-poses.json --out local/screenshots/park-survey
node tools/lab/survey-capture.cjs --dry-run --plan tools/lab/park-survey-poses.json
node tools/lab/survey-capture.cjs --site docs/play --plan tools/lab/metro-survey-poses.json --out local/screenshots/metro
```

Use the current development server or a build of the current source to inspect unreleased changes. The [preset plan](park-survey-poses.json) covers the northern canopy, opera roof, a fitted 2011 oblique view, 360° turns at the theatre entrance and behind the museum, and the entire garden. A 90° step gives four views; a 45° step gives eight. For geographical coordinates and a true-north bearing, [panorama-camera.py](panorama-camera.py) converts to the project grid using pyproj.

For a side-by-side comparison, copy the plan into `local` and add `"reference":"local/screenshots/my-view.png"` to the matching pose. Each pose can specify its own `width` and `pixels-high`. If the reference contains UI, provide `"crop":[left,top,width,height]` in original pixels; the crop must match the viewport aspect. A marker has `{"label":"control","world":[x,y,z],"pixel":[u,v]}`. Reference pixels are in the cropped, viewport-sized image. Green boxes show game projections, amber boxes show the picked comparison pixels. The JSON reports the residual in pixels. Avoid using the same markers to fit and independently validate a pose. Private input paths belong only in the local copy of the plan.

## Traffic simulation lab

Run these commands from the repository root after installing dependencies. Each run loads the published P2 roads and playable area, including the real pedestrian links and scheduled stops.

```text
node tools/lab/traffic-lab.mjs --native --network --site=plaza --seconds=480 --seed=0 --scenario=normal --assert-flow --output=local/qa/traffic/plaza.json
node tools/lab/traffic-lab.mjs --native --network --site=gosbank --seconds=400 --seed=41 --scenario=dense --assert-gosbank --output=local/qa/traffic/gosbank.json
node tools/lab/traffic-lab.mjs --native --network --site=chapel --seconds=480 --seed=17 --scenario=dense --assert-flow --output=local/qa/traffic/chapel.json
node tools/lab/traffic-lab.mjs --native --site=plaza --seconds=240 --seed=31 --scenario=obstruction --assert-flow --output=local/qa/traffic/release.json
```

With `--native`, the Rapier simulation runs around the selected site and the normal route solver runs outside it. Omitting the flag runs the simpler route solver everywhere. Use `--network` to add the mapped public OSM bus network and report which sections dispatched around the observation site. Seed 0 uses the published initial roster. Other seeds perturb initial stations deterministically. The dense scenario puts two additional cars on each of the six ambient paths and one additional bus on each of the six base services. The obstruction scenario puts a player car in a junction and drives it away after 90 simulated seconds.

Progress prints every 30 simulated seconds. The JSON contains each vehicle's route progress and latest stopped reason, sampled stops lasting at least 32 seconds, wait-for cycles lasting at least 12 seconds, and vehicles still stopped at the end for at least 64 seconds. The obstruction report identifies the vehicles directly queued behind the player and records which subsequently cleared the junction. The flow assertion also rejects active pose jumps and circulation changes inside the map. Explicit `--output` writes the report even when the assertion fails. Use `--trace=FILE` to record a JSON Lines sample every simulated second with vehicle positions and the full set of current wait-for edges.

The Gosbank scenario samples bus outlines every simulation step. Its local assertion checks prolonged waits within 118 m, meaningful bus overlap, progress on at least three buses, and circulation violations. The report retains all distant wait cycles and stopped vehicles. Run `node tools/lab/ci-browser.cjs docs/play gosbank-buses` after building to observe live delivery near the bank with the regular crowd and physics. [Gosbank measurements](../../docs/research/center-traffic.md#gosbank-bus-approaches)

The GIS circuit driver uses the production VAZ-2101 profile, the same steering-lock calculation as the simulation and the standard car controls. If it stalls and a nearby traffic vehicle reports the test driver as its blocker, it can reverse slowly into its approach lane, yield, and rejoin the mapped course. The report lists those vehicles, their wait reasons and the signed terminal speed. Both circuits require the full ordered cell traversal, alignment within the original distance bound, and a finish beside the start at an absolute speed of at most 0.32 m/s. The regional approach uses the same model. Failed circuit runs list nearby vehicles and their wait reasons.

### Curb and lane maneuver regressions

The mapped stop case loads the published Ordzhonikidze platform and runs the normal native bus controller with the full chassis. It checks the entry signal, stop identity, door alignment, and the distance from the outer door to the curb. The same source route and platform measured 6.97 m on revision 1530516. The curb-aware controller holds the door within 0.5 m of the edge. Separate cases hold a blocked bay, keep the doors open during a passenger crossing, reject a blocked departure gap, and allow a sedan to pass only on a mapped same-direction lane.

```text
node tools/lab/traffic-lab.mjs --native --network --site=plaza --seconds=220 --seed=0 --assert-flow --output=local/qa/traffic/curb-flow.json
```

A berth needs a mapped platform, an aligned road segment and room for the complete pull-in and departure outside the junction. Regional berths use resident road geometry. An empty bus skips a blocked or misaligned bay after a bounded wait and continues under the same motion controller. Lane passing is available on the explicit adjacent lane of a long one-way section outside protected road movements.
