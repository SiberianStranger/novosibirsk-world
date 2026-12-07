# 0.5.8 station and frame pacing investigation

The owner reported about 9 FPS around the station and jerky vehicle presentation in the public 0.5.8 preview. The paired CI profiles use a 1024 × 613 SwiftShader view. They do not measure the owner's GPU. The original profile did not visit the station.

| Scene | Published 10bd397 median CPU ms/frame, paired 0.5.7 baseline → preview | Published 10bd397 median visible triangles, baseline → preview |
| --- | ---: | ---: |
| Lenin Square | 102.9 → 233.5 | 519,184 → 522,923 |
| Drive | 98.1 → 168.4 | 573,831 → 545,133 |
| Regional seam | 56.6 → 174.3 | 186,864 → 578,181 |

The 0.5.7 baseline ran six simulation ticks per slow software-rendered frame and the 0.5.8 preview ran twelve. The maximum per-frame catch-up interval increased from 0.1 to 0.2 seconds. Mean square simulation cost per executed tick rose from 14.42 to 15.74 ms on the paired AMD runner. The drive scene fell from 13.74 to 12.34 ms per executed tick. Scheduled-bus work at the regional seam rose from 3.28 to 7.39 ms per executed tick. The same regional seam in the 9fabf0b profile submitted 578,181 triangles, including 137,136 sleeper triangles in two draw calls. Those numbers distinguish per-frame catch-up exposure from the cost of each tick and from the geometry submitted to WebGL. [Published preview profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47630383457) · [9fabf0b profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47647283509)

## Narrow renderer change

Each dense 256 m railway sleeper tile now partitions its instances by fixed 64 m cells. Geometry, instance transforms, the detailed tile selection and all gameplay rail data stay the same. Sparse tiles preserve their single batch. The culling test assembles the old instance bounds from the same transforms, then compares visibility against a 56° perspective frustum.

| Camera | Old submitted sleeper instances | New submitted sleeper instances | Sleeper triangles avoided |
| --- | ---: | ---: | ---: |
| Station square, toward the main portal | 0 | 0 | 0 |
| Glavny platform, toward the throat | 11,485 | 3,541 | 95,328 |
| Regional seam, existing profile heading | 11,428 | 825 | 127,236 |

Each avoided instance is a 12-triangle box. These are deterministic scene culling counts. The software A/B profile now includes matched regular saves at the station square and platform and can measure the trade-off against more draw calls. The square camera excludes the sleepers already, so the change alone does not address that camera's simulation, shadows, terrain or presentation costs.

## Deep simulation and frame-pacing breakdown (`work/058-perf-deep`)

### 1. CI SwiftShader phase breakdown (run `47651260665`, Intel Xeon Platinum 8573C)

Inspecting the raw per-frame phase arrays in the paired CI SwiftShader profile (`baseline-frame-profile.json` vs `frame-profile.json`, 1024 × 613) confirmed two compounding CPU regressions:

| Scene | Median CPU ms/frame (0.5.7 → 0.5.8) | Ticks/frame | Sim ms/tick | `scheduledBuses` ms/tick | `roadTraffic` ms/tick | `rigidStep` ms/tick | `draw` median ms/frame |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lenin Square | 86.8 → 201.0 | 6 → 12 | 12.73 → 15.13 | 3.51 → 5.09 | 3.64 → 3.88 | 2.04 → 2.29 | 17.8 → 18.7 |
| Drive | 91.2 → 163.1 | 6 → 12 | 13.68 → 12.10 | 3.12 → 4.81 | 3.80 → 2.98 | 2.84 → 0.94 | 12.9 → 16.4 |
| Bus | 66.9 → 138.7 | 6 → 12 | 10.32 → 10.90 | 4.93 → 3.80 | 2.77 → 2.57 | 0.72 → 1.55 | 7.9 → 11.0 |
| Regional seam | 54.0 → 148.1 | 6 → 12 | 8.79 → 11.83 | 3.55 → 6.29 | 2.80 → 2.66 | 0.25 → 0.28 | 3.9 → 4.8 |
| Kalinina | 64.9 → 134.5 | 6 → 12 | 8.80 → 10.75 | 2.77 → 4.20 | 3.25 → 2.85 | 0.22 → 0.54 | 8.2 → 11.2 |

### 2. Root causes found via V8 CPU profiling (`--cpu-prof`) and micro-profiling

Running real `CitySession` + Rapier WASM against the full streamed world (51 ambient cars, 48 parked cars, 950 scheduled bus agents across core + network transit routes) exposed six primary bottlenecks:

1. **Catch-up spiral of death (`apps/web/src/main.ts`)**: `e0b3820` raised the fixed-step accumulator clamp from `0.1 s` (6 ticks) to `0.2 s` (12 ticks) while keeping `dt = Math.min(.1, elapsed)`. Once per-tick simulation exceeded ~15 ms, every slow frame executed 12 ticks (~180–250 ms), locking slow GPUs into a permanent catch-up spiral.
2. **950-agent scheduled-bus scans (`packages/simulation/scheduled-buses.ts`, `city-session.ts`)**: `scheduledBuses.step()` iterated all 950 agents every 60 Hz tick with nested 950-agent peer scans, `obstacles()` scans over all 950 slots, and ~600 `surface.ambientDrivingOpen()` point-in-polygon queries per tick.
3. **Ambient road traffic probe & GC pressure (`packages/simulation/driving.ts`, `city-traffic.ts`, `network-bus-routes.ts`, `planar-contact.ts`)**: `roadTraffic` ran 0.5 m step probes up to 56 m with 3–4 binary searches per `path.at()`, `{ ...body }` spread allocations in `receiving-space`, closure-per-disc dictionary objects in `attachContactBody` (8.5% GC + 5.6% getter overhead in V8 profile), and O(N) junction scans.
4. **Station-specific rail-frame thrashing (`packages/simulation/city-session.ts`)**: `regionalRail.frames(focus)` was computed on every 60 Hz tick inside `tickRigid()` AND again inside `activity()`, issuing 16 `surface.walkingOpen()` polygon queries per call (~3.5 ms/call at Station Square / Platform) even when trains were stationary between 0.1 s rail steps.
5. **Rapier & terrain per-tick overhead (`packages/simulation/city-rigid-physics.ts`, `rigid-world.ts`, `city-physical-terrain.ts`)**: Passing JS `filterContactPair`/`filterIntersectionPair` hooks into `world.step()` even when zero ragdolls exist; repeated `rigidVehicleFrame` WASM reads (24+ wheel calls per vehicle); rebuilding `railwayGates` colliders every tick even when unchanged; recomputing `oldSurface` cell geometry and water polygon bounds on terrain rebuilds.
6. **Sun shadow map and material refresh (`packages/render/weather/environment-state.ts`, `environment.ts`, `packages/render/square.ts`)**: `environmentQuality.medium` refreshed the 1024 × 1024 sun shadow map at `8 Hz` (nearly every slow frame), and `environment.ts` looped all `emitters`/`wetSurfaces`/`nightTints` materials every frame even when lighting/rain inputs were unchanged.

### 3. Implemented optimizations

- **`apps/web/src/main.ts`**: Added CPU-budgeted fixed-step catch-up: allows up to `0.2 s` (12 ticks) on GPU-bound slow frames so gameplay stays near wall time, while capping simulation work at `100 ms` after 6 ticks so CPU-bound devices (`>16.7 ms/tick`) drop excess catch-up and cannot spiral.
- **`packages/simulation/scheduled-buses.ts`**: Tracked active slots incrementally via `liveSlots` / `coreSlots` / `extraActive`; skipped dormant dispatch scan when `!observer || extraActive >= extraFleetLimit`; built a per-tick 64 m integer-keyed spatial grid for external obstacles; cached `trafficGates`; eliminated per-probe `busFootprint` and array allocations; added fast AABB reject (`11.2 m`) before `busBodyGap`.
- **`packages/simulation/driving.ts`**: Built a per-tick 64 m `fixedGrid`; cached `gates`, `parkedFlat`, and `obstacles()`; replaced `occupiedTrafficZones` `flatMap` with zero-alloc loop; added lazy O(1) `junctionIndex` for `boxOccupant`; removed `{ ...body }` spread allocation in `receiving-space`; hoisted stop-line calculation before the probe loop and added exact 1-Lipschitz sphere-tracing skip on unit-speed boundary paths; guarded `parkedContacts` physics sync by `hasVehicle || near`.
- **`packages/simulation/city-traffic.ts` & `network-bus-routes.ts`**: Precomputed segment `yaw`/`dx`/`dz` and added O(1) sequential segment hint with local walk before binary search.
- **`packages/simulation/planar-contact.ts`**: Replaced closure-allocating dictionary objects in `attachContactBody` with monomorphic `AttachedDisc` class; flipped obstacle/disc loops in `canAdvanceFootprint` and `overlapContact`.
- **`packages/simulation/city-session.ts`**: Added exact 1 m hierarchical open-cell cache `makeAmbientBlocked` (bypassing dynamic metro-mouth, station-court, and waterfront bounds) and `platformOpenCached`; deduplicated per-tick obstacle lists; shared `getRailFrames`/`getTramFrames` between `tickRigid` and `activity()` and reused stationary `railFrames` between 0.1 s rail steps.
- **`packages/simulation/city-rigid-physics.ts`, `rigid-world.ts`, `city-physical-terrain.ts`, `passenger.ts`**: Added state-validated `frameCache` in `CityRigidPhysics.frame(id)` (validates live `translation`/`linvel`/`angvel`/`steering`/`brake` before returning cached wheel data); guarded `demote` by 108 m distance; skipped `syncRailwayGates` rebuild when unchanged; omitted JS Rapier filter hooks when no ragdoll is active; added 0.15 m per-wheel `wheelGripCache`; cached `oldSurface` terrain cells and `platformCovered`; pre-filtered `passenger.ts` bus-space obstacles within 22 m.
- **`packages/render/weather/environment-state.ts`, `environment.ts`, `packages/render/square.ts`**: Reduced `sunHz` to `2 / 4 / 8 Hz` (`low / medium / high`) while forcing immediate shadow refresh when `shadowFocus` crosses an 8 m cell; gated `emitters`/`wetSurfaces`/`nightTints` loops on changed lighting/rain inputs; skipped `setDistrictDetailVisibility` when grid cell is unchanged and guarded ambient car dust ground checks by `|speed| > 3`.

### 4. Paired headless Node/Rapier benchmark (`3d11cea` → `work/058-perf-deep`)

Measured back-to-back on the same workstation using real `CitySession` + Rapier WASM + full world assets (240 ticks per scene; 120 ticks for night road-lighting):

| Scene | Mean ms/tick (before → after) | p50 ms/tick | p95 ms/tick | Max tick ms | `scheduledBuses` ms/t | `roadTraffic` ms/t | `activity()` ms | Worst-case catch-up burst (12× → 6×) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lenin Square (day) | 20.67 → **7.09** (-65.7%) | 19.04 → 6.85 | 31.61 → 10.73 | 119.76 → 18.62 | 7.55 → 1.21 | 5.37 → 2.28 | 0.71 → 0.16 | 248.0 → **42.5 ms** (-82.9%) |
| Lenin Square (night) | 31.36 → **7.71** (-75.4%) | 27.93 → 6.85 | 43.94 → 10.77 | 289.67 → 77.90 | 11.95 → 1.10 | 8.74 → 2.45 | 0.80 → 0.15 | 376.3 → **46.3 ms** (-87.7%) |
| Station Square | 21.07 → **5.08** (-75.9%) | 19.36 → 4.48 | 26.40 → 8.24 | 207.17 → 50.93 | 8.39 → 1.07 | 5.20 → 2.19 | 3.53 → 0.16 | 252.8 → **30.5 ms** (-87.9%) |
| Station Platform | 15.98 → **4.88** (-69.5%) | 15.50 → 4.33 | 21.03 → 8.63 | 25.65 → 10.51 | 6.87 → 1.12 | 3.44 → 1.97 | 2.77 → 0.12 | 191.8 → **29.3 ms** (-84.7%) |
| Driving (starter car) | 12.20 → **5.45** (-55.3%) | 11.53 → 5.12 | 16.48 → 8.03 | 39.00 → 17.01 | 4.88 → 1.03 | 2.77 → 1.37 | 0.34 → 0.28 | 146.4 → **32.7 ms** (-77.7%) |
| Regional Seam | 16.77 → **4.57** (-72.8%) | 15.95 → 4.31 | 21.85 → 7.00 | 78.29 → 12.48 | 8.12 → 0.91 | 3.51 → 1.53 | 0.42 → 0.21 | 201.2 → **27.4 ms** (-86.4%) |

### 5. Caveats and follow-up notes

- These numbers measure CPU simulation, Rapier physics, and scene-activity cost in Node + real Rapier WASM. GPU rasterization and WebGL draw-call time still need confirmation in CI `frame-profile.yml` (once merged into `work/058-integration`) and on the owner's hardware.
- `tools/lab/ci-browser.cjs:197` keeps `simulatedTime` capped at `Math.min(200, ...)` matching the CPU-budgeted `0.2 s` GPU-bound catch-up cap in `apps/web/src/main.ts`.
- `tests/perf-optimizations.test.ts` adds 7 standalone regression tests; registering it in `tools/lab/test.mjs` can be done during integration (outside `perf-opt` owned files).
