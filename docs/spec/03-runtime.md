# Client, formats, and world loading

## Engine selection

The initially proposed stack is TypeScript, Three.js with WebGL 2, Vite, and the Tauri 2 desktop container for Windows x64. Both clients run the same simulation and read the same edition of the world. The browser downloads resources from a static site. The desktop version reads the signed or trusted hash manifest from the distribution and opens installed local packages. An important check is that it starts offline after installation with the network turned off. Tauri on Windows uses WebView2. The availability of WebView2 in a clean install and the standalone delivery method of the environment are tested on a separate machine. [Tauri](https://v2.tauri.app/concept/process-model/) · [Vite and GitHub Pages](https://vite.dev/guide/static-deploy/#github-pages).

There are two reasons for this decision. Launching in Pages is mandatory from the first site. The second reason is the proximity of the proven urban project n4spb, where certain problems of street generation, district loading, pedestrian physics and metro entrance have already been solved. A direct transfer of the entire project would require accepting its St. Petersburg data, district contracts and camera assumptions. Savings will come from transferring several modules, each of which undergoes its own test in our fragment of Novosibirsk.

Godot in the browser runs via Compatibility and WebGL 2. Streams require source isolation or appropriate PWA configuration. Native Godot can use other render modes. Two different clients from the first stage double check the seams, lighting, saves and controls. You should return to the choice of engine based on the measurements of the central section. React is not required to render the city. The settings panel and accessible menu can be made into regular DOM. Rust is appropriate for a local tool or a confirmed hot function if the comparison includes data transfer time. [Export Godot to browser](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) · [render modes](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html).

In P1, the desktop package was assembled using WinForms with WebView2. The choice of shell and its reasons are documented in knowledge/decisions/0002-p1-clients.md. The scene and saving format are common with the browser.

## Module responsibilities

| Directory | Input | Output and responsibilities |
| --- | --- | --- |
| packages/world | Version manifest, requested area, memory limit | Unique identifiers, surface data, navigation, requesting and releasing packages |
| packages/simulation | Player actions, fixed step time, graphs, state of entities | New status and events. Browser clock and drawing frequency are not included here. |
| packages/render | Two adjacent simulation states, camera view and quality profile | Interpolation, list of visible objects, GPU loading and resource release |
| apps/web | Publication address, input, IndexedDB, language | HTTPS loading, menu, save entry, context loss handling |
| apps/desktop | Same client and local package directory | Installation, file recording with replacement, offline access to the world |
| tools/geo, tools/assets | Pinned versions of sources, recipes | Repeated release of geometry and materials, loss and rights report |
| tools/lab, tests | Route, initial state and world version | Numerical measurements, snapshots, repeat input actions and report discrepancies |

Input comes into the simulation as the intent of a specific player. The rights to the car and the passenger's seat are checked by a single handler, which can be called locally or later on the server. The main loop can be executed without WebGL and a window. The simulation generates events such as a door opening, a transfer, or a wheel touching the ground. Sound and particles subscribe to an event with the same clock number. If one render frame catches up with several clock cycles, eliminate the repeated slamming of doors. The vehicle and character should live regardless of the presence of a decorative mesh in the frame. For the laboratory, provide state monitoring without creating thousands of Three.js objects.

## Cell and release contract

The world version is unchanged after publication. The root manifest specifies the format version, release ID, coordinate system, layer date, input region, directory hashes, and compatible client versions. The cell defines the integers ix and iz on the grid. For the S side, the address is calculated as floor(X/S), floor(Z/S), including negative values. Indices are rising to the east and south. The left border of the half-interval is included, the right one refers to the neighbor. The cell also specifies a rectangle in meters, a minimum and maximum height, a list of neighbors, models, material dictionaries, detail levels, and links to shared resources. For each resource, the download size, memory estimate after decoding, and SHA-256 are specified. An overflow or unknown required version results in an incompatibility message before the scene is loaded.

In the transit layer, each crossing between cells has two records with a shared identifier and matching direction, height, and transport mode. The rendered road mesh and logical lane refer to the same world segment. Rebuild both sides of the seam after editing a road. Static instances store the type, local position, rotation, scale, and material variant. Each of the 100 unique landmarks retains a stable ID across levels of detail. File names depend on content. If an older file remains available, verify its identity against the hash. If the file returns 404 after publication, the client checks the current release ID, saves the position, and offers a restart. Keeping old tiles indefinitely is outside the storage plan.

Consider a cell crossing at a height of 116.2 m that permits eastbound traffic only and intersects the edge at the local coordinate 98.4 m. The adjacent cell uses the same world point as its entry portal. The maximum gap at the rendered seam is 2 cm after quantization. If the gap exceeds that tolerance, the build should report both segment IDs. If the access modes differ, correct the graph even if the rendered asphalt lines up.

## World loading sequence

Before requesting secondary textures, the client receives the shell, localizations, world catalog, starting-area collision, main square silhouette, character, and nearby surfaces. Enable controls when the character has safe footing, a camera, and a clear path to the first landmarks. Signs and distant trees may appear later. Keep the immediate area visually stable once the player can move. Loading must work after a tab refresh at the project URL and with case-sensitive paths on Linux.

The initial proposal for comparison is a cell of 256 m versus 128 m, delivery packages from several cells and a long-range view from a larger grid. The fine mesh speeds up unloading and helps in dense areas. Large reduces the number of files. The choice is made based on traffic on the round trip and the maximum loading pause. Packets of approximately 0.25–2 MiB in dense areas serve as a hypothesis. An empty square of arable land is described by a reference to the material and a land use mask; a separate megabyte grid is not placed there.

The queue takes into account the speed and direction of movement. The minimum lead time is equal to the sum of the network delay, reading, decoding and loading into the GPU with extra time for a change of direction. At 90 km/h the car travels 25 m per second, and a delay of 4 s requires at least 100 m of distance to spare. At a fork, both allowed continuations are loaded. Cancel background package requests when the player turns around. Keep collision, route graph, and boarding data resident after decorative layers unload. The area in which the passenger is located is fixed until the transfer is completed.

## Level change and network errors

Large road junctions, bridges and subway halls can have their own sets of collisions. The player's entry into such a set is confirmed by the transition geometry and loading state. In case of an error, the player remains on the last valid site. The interface shows a specific area, repeats a short-term failure with increasing intervals, and allows you to return to an already loaded part. The damaged resource is removed from the cache after checking the hash and is requested again once. An error on the second request requires replacing the resource in the next release or reverting to a compatible version.

In the first section, store the directory in memory and use normal requests for entire files from the same source. Increasing complexity using Range, service worker or external CDN is possible after separate testing of HTTPS, CORS, caching and Safari/Firefox behavior. Standard Vite scripts must take into account base for models, workers, WASM, languages and decoders. The absolute path from the domain root often breaks releases like /novosibirsk-world/. [Vite Deployment](https://vite.dev/guide/static-deploy/) · [TypeScript Processing](https://vite.dev/guide/features.html#typescript).

## Saves and replay

The Esc menu provides portable file export and import between browsers and Windows. The exact contract, trip restoration and checks are given in the chapter “Saving to a file and continuing the game.” The autosave slot and portable file share one state snapshot. The save contains the schema version, geography release, seed, world tick, coordinates and orientation, persistent street ID, vehicle or service, and boarding state, language, settings and flags. Write to a temporary transaction first. After a complete check, replace the active version and leave the previous save available. In the browser, use the IndexedDB transaction, on the PC, a temporary file and atomic replacement if possible. Disk failure and storage-denied browser mode turn the session into a temporary session with a clear notification.

During migration, the presence of the original object in the new release is checked. If a stop disappears, first look for the nearest available stop on the previous route. For a deleted car, restore the character on the verified sidewalk with an explanation. If a region is missing, leave the original slot to run a compatible build. Action replay stores tick and input events. Compare route and state tolerance between browsers. Floating point bit identity is not a claimed property.
