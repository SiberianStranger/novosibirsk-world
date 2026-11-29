# Loading the city

Siberian Kino renders a small HTML loading panel before its game module runs. The panel has one short control hint, the active stage and counters where the amount of work is known. The district, transit and asset counters are file or task counts. Startup, scene assembly, the local save check and the first draw have unknown durations and show indeterminate progress. The title offers **Start** or **Continue** after the first scene draw completes.

## References and adaptation

N4SPB at `66f38389` renders its splash from HTML and updates the current build module and completed module count from `src/main.js`. It starts fetching modules in parallel, yields before building each one and warms the initial camera view before setting its ready flag. The local game adopts the early HTML panel and the first draw before play. Its progress indicator follows its own network tasks and asset batches. [N4SPB splash](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/index.html#L69-L103) · [Build loop](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/src/main.js#L169-L201) · [First draw and readiness](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/src/main.js#L524-L558)

Bethesda uses separate text and presentation data for its Creation Kit loading screens. Todd Howard described Fallout 4's screen as influenced by Skyrim's in a launch-era interview. The local equivalent is a short hint about opening the Atlas. The first panel uses CSS and system fonts so it can appear without another image request or 3D work. [Bethesda Creation Kit LoadScreen](https://starfield.creationkit.bethesda.net/LoadScreen) · [Todd Howard interview](https://www.player.one/fallout-4-gameplay-news-exclusive-todd-howard-talks-playtime-map-size-and-more-488359)

## Stages and failures

- The district count advances after a map package or the runtime road list has been read and validated. The transit count tracks parsed responses after the district and transit manifests have described the required files.
- The texture manager reports completed requests after the renderer has registered the whole initial texture batch. A failed texture rejects startup. The model count advances when the mature player, pedestrian template and conifer model sets have loaded. One model set can include several files.
- The local slot check runs alongside the scene build. If it remains pending when the scene is ready, its own stage stays visible. The initial render uses the title pose. Selecting **Continue** subsequently applies the validated slot.
- A module load failure leaves a reload button in static HTML. A rejected required request or WebGL failure reports the active stage and offers reload. Sixty seconds without a stage or count update aborts pending boot requests and exposes retry. This watchdog runs when the page's main thread can process events. Reload restarts the scene without clearing stored saves or settings.

The loading bar uses the HTML indeterminate state by omitting `value` when there is no measured total. Its determinate value counts work items for the current stage. [HTML progress element](https://html.spec.whatwg.org/multipage/form-elements.html#the-progress-element) · [Three.js asset loading example](https://threejs.org/manual/pages/game.html)

The `loading` scenario of `tools/lab/ci-browser.cjs` holds the game script and a required manifest to check cold startup, then navigates within the same Chrome profile to check cached assets. It forces the manifest to return 404 and verifies recovery through the on-screen retry button.
