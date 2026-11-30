# Loading the city

Siberian Kino renders its loading screen before the game module runs. Three illustrated city cards can be browsed with the mouse or keyboard while the district loads. The progress bar counts completed packages, files, scene construction steps, or assets within the current stage. Startup, regional prefetch, simulation setup, the local save check and first draw use indeterminate progress. The title offers **Start** or **Continue** after the first scene draw.

## References and adaptation

N4SPB at `66f38389` renders its splash from HTML and updates the current build module and completed module count from `src/main.js`. It starts fetching modules in parallel, yields before building each one and warms the initial camera view before setting its ready flag. The local game adopts the early HTML panel and the first draw before play. Its progress indicator follows its own network tasks and asset batches. [N4SPB splash](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/index.html#L69-L103) · [Build loop](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/src/main.js#L169-L201) · [First draw and readiness](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/src/main.js#L524-L558)

Bethesda uses separate text and presentation data for its Creation Kit loading screens. Todd Howard described Fallout 4's screen as influenced by Skyrim's in a launch-era interview. The loading screen combines a control hint with illustrations of three Novosibirsk landmarks. Its original CSS illustrations use geometric shapes and gradients, without external images, fonts or 3D work. [Bethesda Creation Kit LoadScreen](https://starfield.creationkit.bethesda.net/LoadScreen) · [Todd Howard interview](https://www.player.one/fallout-4-gameplay-news-exclusive-todd-howard-talks-playtime-map-size-and-more-488359)

## Fact cards

- **1893, the Ob railway bridge.** The city's settlement grew around the Trans-Siberian railway bridge works. [Novosibirsk municipal history](https://www.novo-sibirsk.ru/about/history/1893-1914/)
- **1945, the Opera and Ballet Theatre.** The theatre opened on 12 May with Glinka's *Ivan Susanin*. [Theatre history](https://novat.ru/en/news/events/kak_stroilsya_teatr_pobedy/)
- **1986, the Novosibirsk Metro.** The metro began carrying passengers on 7 January, with Studencheskaya as the only station on the left bank at the time. [Metro chronology](https://nsk-metro.ru/history) · [Metro operator on Studencheskaya](https://nsk-metro.ru/news/stancii-metro-studencheskaya-i-ploschad-marksa-posmotrite-kak-krasivo)

## Stages and failures

- The district count advances after a map package or the runtime road list has been read and validated. The transit count tracks parsed responses after the district and transit manifests have described the required files.
- Scene assembly counts twelve completed groups, from renderer setup through landmarks and street props. Street meshes, building clipping, façade tessellation and tree placement check a 12 ms time budget and yield to pending browser work. Each count describes a finished group. Tree placement looks up nearby ways and surfaces before applying the original distance and polygon checks. Parking and street furniture use the same local lookup approach before their clearance checks. Individual geometry operations still run synchronously.
- The texture manager reports completed requests after the renderer has registered the whole initial texture batch, including textures requested before a yield. A failed texture rejects startup. The model count advances when the mature player, pedestrian template and conifer model sets have loaded. One model set can include several files.
- The local slot check runs alongside the scene build. If it remains pending when the scene is ready, its own stage stays visible. The initial render uses the title pose. Selecting **Continue** subsequently applies the validated slot.
- A module load failure leaves a reload button in static HTML. A rejected required request or WebGL failure reports the active stage and offers reload. Sixty seconds without a stage or count update aborts pending boot requests and exposes retry. This watchdog runs when the page's main thread can process events. Reload restarts the scene without clearing stored saves or settings.

The loading bar uses the HTML indeterminate state by omitting `value` when there is no measured total. Its determinate value counts work items for the current stage. [HTML progress element](https://html.spec.whatwg.org/multipage/form-elements.html#the-progress-element) · [Three.js asset loading example](https://threejs.org/manual/pages/game.html)

The browser Performance timeline records `nsk:boot:*` spans for the loading stages and `nsk:assembly:*` spans for scene construction. Wall times include any cooperative yields. The browser harness also reports main-thread long tasks and observed frame gaps for comparison.

The `loading` scenario of `tools/lab/ci-browser.cjs` holds the game script and a required manifest to check cold startup, then navigates within the same Chrome profile to check cached assets. It checks the three cards before the game module runs and confirms that multiple assembly counts appear in animation frames. It forces the manifest to return 404 and verifies recovery through the on-screen retry button.
