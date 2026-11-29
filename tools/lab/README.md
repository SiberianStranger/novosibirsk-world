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

The Web job in [Game build and checks](../../.github/workflows/game.yml) builds the client, completes both road loops in simulation, and opens the game in Chromium. The browser checks walking, driving across a cell boundary, taking the bus, and emerging from the metro onto the street. After those checks, GitHub stores the web files and their SHA-256 checksums in an artifact.

For Windows, create a version tag and a draft release. Run the same workflow with the tag in `release_tag`. To retry packaging, optionally pass the `web_run_id` of a successful Web job for the same game commit. The workflow checks the repository, revision, results, and checksums. It uses the test driver from the workflow revision and builds the Windows client from the release tag.

The [Windows check](ci-desktop.ps1) extracts the ZIP on a clean remote runner, launches `SiberianKino.exe`, and uses Windows UI Automation to operate buttons and native file dialogs. A firewall rule restricts outbound traffic from the bundled WebView2 during the check. On success, the ZIP and SHA-256 file are attached to the draft release. Record the size, checksum, and workflow run in the [release records](../../knowledge/releases.md).
