# 0.5.9 simulation and physics P0/P1 fixes (`work/059-phys-p0`)

This note documents the root causes, physical formulations, and regression verification for the P0 bugs and high-leverage P1 simulation fixes identified in the 0.5.8 simulation & physics audit (`simulation-physics-audit.md`).

| Subsystem | Prior 0.5.8 behaviour | 0.5.9 behaviour (`work/059-phys-p0`) |
| --- | --- | --- |
| Water cutouts (`city-physical-terrain.ts`, `rigid-world.ts`) | `omit()` punched bottomless voids (`y -> -Infinity`), corrupting checkpoints | C0-welded bathymetric silt riverbeds (`-1.15 m` shore, `-2.65 m` channel, `grip = 0.38`), Archimedean buoyancy, hydrodynamic drag, flood stall (`> 0.58 m`), `2.5 s` player shoreline recovery |
| Elevated Ob ramps (`city-physical-terrain.ts`) | All 7 elevated `obRamps` decks lacked side curbs or guardrails | `0.18 m` inner concrete curbs + `1.08 m` outer parapets on all elevated ramp spans, suppressed across ramp/bridge merge gores (`rampSideOpening`) |
| Save/pause crash resilience (`save.ts`, `apps/web/src/main.ts`) | Plain `Error` at `save.ts:220` bypassed `.bak` fallback; unguarded `snap()` on `pause()`/`visibilitychange` | `SaveError('data')` triggers `.bak` slot fallback; `recoverOutOfBoundsActor()` + `try/catch` guard `saveLocal()` and `pause()` |
| Mi-2 under-bridge & regional Ob airspace (`packages/world/airspace.ts`) | `floor` returned bridge deck height (invisible wall down to water); regional `water` columns rose to `+0.05 m` (`58 m` above regional Ob River); Bugrinsky 70 m arch had no air collider | True ground/water `floor`; regional `water` excluded from `blocked()`; 3D `bridgeBlocked()` (soffits, piers, metro gallery, transsib truss, Bugrinsky 70 m parabolic arch ribs/cables/crown) + `bridgeDeckRoof()` |
| Mi-2 engine-off descent & aerodynamics (`aircraft.ts`) | Unpowered (`rpm = 0`) helicopter levitated forever at `+1 m` over water/steep slopes; no autorotation, IGE, or ETL | `poweredHold = s.running && power > 0.25`; natural descent + water ditching spin-down & steep-slope slide; upward-inflow autorotation RPM; `+6.5%` IGE & `+3.2%` ETL folded into `rotorLoad` |
| High-drop freefall ragdoll (`rigid-world.ts`) | Static terrain/roof contacts lacked an `owners` entry, so 30 m drops stayed upright | Static-world impacts with pre-step `fallSpeed > 10.5 m/s` trigger articulated ragdoll while `1–2 m` hops and stairs stay smoothly upright |
| Articulated human ragdoll (`human-ragdoll.ts`) | 25 bodies, 26 joints, `12 × 0.52 kg` gimbal frames (`44:1` torso-to-gimbal mass ratio), axial lumbar drift under `200 km/h` compression | 13 anatomical bodies, 0 gimbal frames, 12 native joints (`R.JointData.spherical` + `RevoluteImpulseJoint`, `1.77:1` lumbar mass ratio), WASM per-axis limits/motors + topological `stabilizeHumanRagdoll()` (`< 3.1 cm` lumbar drift at `200 km/h`) |
| Under-chassis pinning, bailout & vehicle dynamics (`rigid-world.ts`) | Ragdoll trapped indefinitely under low chassis; `0 N` air drag on `road` bailout; `Infinity` wheel force clamp in normal mode; no `rigidBus` `aeroDrag`/ABS | Dual-ray (`pelvis` + `torso`) `3.5 s` pinning extraction (`findUnpinnedSpot`); `0.00062 v^2` road bailout air drag; `normalLoad * effectiveGrip` normal propulsion clamp; `rigidSedan`/`rigidBus` `aeroDrag` (`0.44` / `2.83`) + `0.91` load-clamped ABS |
| Scheduled bus hijack (`scheduled-buses.ts`) | Singleton `claimedSlot` locked out hijacking any second bus for the rest of the session | Per-slot `claimed` `Map`, continuous route projection in `presentClaim`, `releaseClaim(slot?)` with full-route re-attachment (or 28 s off-route recycle), 30 s distant-idle handback |
| Multi-track level crossings & tram bumper (`rail-road-crossings.ts`, `tram.ts`) | Each rail node placed barriers along rail normal (`±4.5 m`), putting Track 1's barrier across Track 2 (`4.1 m` spacing) and snapping shut onto straddling roofs; tram sweep ended at `6.0 m` vs `7.665 m` bumper | Co-located multi-track `CrossingCluster`s aligned to road approach `(rx, rz)` outside outer track envelope (`320 m` horizon) + smooth lowering with straddling-vehicle hold; overlapping `2 m` tram sweep across full `7.665 m` front bumper |
| Solver & streaming polish (`city-physical-terrain.ts`, `city-rigid-physics.ts`) | Internal triangle edge snags on bridges/ramps/platforms; `60 Hz` trains moved `2×` on substep 1 / `0×` on substep 2; `terrain.clear()` wiped manifolds on rebase; `200 km/h` cars outran regional tile streaming | `FIX_INTERNAL_EDGES` on `+Y` grids and `FIX_INTERNAL_EDGES_TWO_SIDED` on 3D bridge/ramp/platform/cutout meshes; `120 Hz` (`0.5 / 1.0`) kinematic rail/tram interpolation; handle-preserving `terrain.rebase(delta)`; `1.35 s` velocity-lookahead streaming + tile-edge braking guard |

---

## 1. Water cutouts, elevated Ob ramp barriers, and autosave/pause recovery

### Welded bathymetric riverbeds & water buoyancy (`city-physical-terrain.ts`, `rigid-world.ts`)
Previously, `terrainTriangles(..., omit)` omitted every legacy and regional `water` triangle with no underlying floor, allowing vehicles and pedestrians that entered the Ob River or regional lakes to accelerate downward indefinitely until `createSnapshot` threw on `y < -150` or `|vy| > 110`.

- **Bathymetric riverbed mesh (`buildRiverbed`)**: For every cell or regional tile containing `water` polygons or `closedObCrossingWater`, `CityPhysicalTerrain` constructs a complementary water-only `TerrainGrid` sharing the exact boundary vertices of the land cutout (`C0` seam continuity) while depressing interior wet nodes to `-1.15 m` adjacent to dry banks and `-2.65 m` offshore with wet-silt friction (`grip = 0.38`) and `TriMeshFlags.FIX_INTERNAL_EDGES`.
- **Hydrodynamics & shoreline recovery (`RigidWorld.applyWaterForces`, `waterLevelAt`)**:
  - Submerged vehicles experience Archimedean upward buoyancy proportional to submerged hull depth (`submergedFrac * 1.18 * m * g`), quadratic planar (`2600 + 820 |v|`) and vertical (`4200`) hydrodynamic drag, angular damping, and engine flood cutout (`depth > 0.58 m`).
  - Grounded dry pedestrians record `lastDryPose`. In water (`depth > 0.15 m`), pedestrians receive upward buoyancy and drag; after `2.5 s` of deep wading/submersion (`depth > 0.95 m`), the actor is cleanly restored upright to `lastDryPose` (within `220 m`).

### Guardrails on elevated Ob bridge ramps (`city-physical-terrain.ts`)
All 7 `obRamps` emitting elevated deck geometry (`rechnoi-north-on`, `rechnoi-north-off`, `rechnoi-south-off`, `rechnoi-south-on`, `voskhod-on`, `voskhod-off`, `zyryanovskaya-off`; `zyryanovskaya-on` stays at grade `y = 0.055 m` across its `surfaceRange` before joining `voskhod-on`) now generate a `0.18 m` raised inner curb ledge and a `1.08 m` (`-0.45..+1.08 m`) outer parapet wall wherever `y > 0.25 m`. `rampSideOpening()` probes adjacent `obBridges` within `width / 2 + 1.85 m` horizontally and `2.6 m` vertically so ramp-to-ramp and ramp-to-Oktyabrsky merge gores remain unobstructed.

### Backup slot fallback & safe snapshot guards (`save.ts`, `apps/web/src/main.ts`)
- `packages/simulation/save.ts:220` now throws `new SaveError("data", "Invalid passenger stance.")` instead of a raw `Error`, allowing `loadBrowserSlot` (`save.ts:530`) to catch corrupted passenger-stance saves and recover from the `.bak` slot.
- `apps/web/src/main.ts` wraps `snap()` inside `saveLocal()` (invoked by autosave, `pause()`, `visibilitychange`, and `pagehide`) in a `try/catch` block preceded by `recoverOutOfBoundsActor()`, clamping non-finite or `< -140 m` vertical outliers back to the local ground datum before serializing.

---

## 2. Mi-2 under-bridge 3D airspace, Bugrinsky 70 m arch, and rotor aerodynamics

### 3D bridge airspace & regional water column fix (`packages/world/airspace.ts`)
- **Under-bridge flight**: `cityAirspace(map).floor(x, z)` now queries `map.terrainElevation(x, z)` rather than `map.groundHeight(x, z)`, removing the solid curtain that previously blocked flight beneath Oktyabrsky, Dimitrovsky, Bugrinsky, Metro, and Trans-Siberian bridges.
- **Regional water column fix**: Regional Ob River tiles sit below the Lenin Square datum (e.g. `y = -58.09 m` at Bugrinsky Bridge with deck at `y = -25.51 m`). Excluding `col.footprint.kind === 'water'` from `blocked()` (while keeping `y - floor(x, z) < -0.1` and `landable()`'s water rejection) eliminates the `58 m`-tall invisible water column that previously extended up to `y = +0.05 m`.
- **3D structural & Bugrinsky arch envelope**: `bridgeBlocked(x, z, y, r)` checks bridge deck/girder soffits (`[deckY - obBridgeUnderside, structureTop]`), enclosed metro gallery (`+3.98 m`), Trans-Siberian through-truss (`+12 m`), river and approach piers, and the Bugrinsky 70 m parabolic network arch (`rise = 4t(1-t)`, `archY = section.y + 0.34 + 70 * rise`, inward-canting rib & hanger planes at `±(carriageway / 2 + 0.17 - 3.42 * rise)`, plus overhead cross-braced crown). `bridgeDeckRoof()` exposes road bridge decks to `Airspace.roof` for landing and door-exit checks.

### Engine-off descent, autorotation, IGE & ETL (`packages/simulation/aircraft.ts`)
- **Unpowered descent**: Non-landable terrain hold (`water` and slopes `>= 0.38 m`) is now gated on `poweredHold = s.running && power > 0.25`. An unpowered Mi-2 descends under gravity to surface contact instead of levitating at `contact + 1 m`, spinning down rapidly in water (`rpm - 1.6 dt`, planar drag `exp(-3.4 dt)`) or sliding downhill along steep terrain gradients.
- **Autorotation, IGE & ETL**: Upward relative airflow during engine-off descent (`!s.running && !s.grounded && s.rpm > 0.25 && s.velocityY < -1`) drives rotor RPM toward `clamp(0.58 + 0.038 * (-vy) - 0.28 * max(0, collective), 0, 0.95)`, while positive collective flare bleeds rotor inertia. Exponential in-ground-effect cushion (`+6.5%` near `h / D -> 0`, vanishing by `1.5 D`) and translational lift (`+3.2%` sinusoidal peak across `6..34 m/s`) scale `liftDemand -> rotorLoad` (`[0, 23]`), preserving the exact `dv_y / dt = rotorLoad * up - g - 0.009 v_y |v_y|` integration invariant.

---

## 3. High-drop collapse, 13-body native spherical ragdoll, and vehicle/bailout dynamics

### Static-world high-drop ragdoll trigger (`packages/simulation/rigid-world.ts`)
`drainContactForceEvents` previously ignored contacts where only one collider belonged to `this.owners`, allowing `30 m` freefalls onto static terrain, bridge decks, or roofs to remain in `standing` capsule mode. Contacts between a standing pedestrian and static geometry (`!first !== !second`) now evaluate pre-substep vertical downward speed `-pedestrian.before.y`; impacts exceeding `10.5 m/s` (`~5.6 m` freefall) with `event.maxForceMagnitude() > 4200` trigger articulated ragdoll collapse, leaving `1–2 m` jumps and stair descents unaffected.

### 13-body native spherical ragdoll (`packages/simulation/human-ragdoll.ts`)
- Replaced all 6 `swing` 3-revolute gimbal chains (`12 × 0.52 kg` intermediate rigid bodies, `44.2:1` torso-to-gimbal mass ratio) with direct `R.JointData.spherical(a, b)` impulse joints linking parent and child anatomical bodies (`13` rigid bodies total, `0` gimbal frames, `12` native joints; lumbar mass ratio `23 kg : 13 kg = 1.77:1`).
- Configured per-axis asymmetric angular limits and PD target motors (`AngX`, `AngY`, `AngZ`) directly through Rapier's WASM joint set (`world.impulseJoints.raw.jointSetLimits`, `jointSetMotorMaxForce`, `jointConfigureMotorPosition`) with `+12` additional solver iterations and CCD on all segments.
- Added topological parent-to-child `stabilizeHumanRagdoll(rig)` after each `120 Hz` substep to bound coupled 3-axis swing-twist excursions (giving `rig.crawling` natural limb compliance), cap post-impact spin (`<= 9 rad/s` pelvis, `<= 22 rad/s` limbs), and hold joint anchor separation `<= 3.0 cm` even under `200 km/h` head-first axial spine compression.

### Under-chassis escape, road bailout drag & vehicle propulsion/ABS (`packages/simulation/rigid-world.ts`)
- **Under-chassis pinning escape**: When `!clear` holds a fallen ragdoll under an overhanging obstacle verified by upward vertical rays above both `pelvis` and `torso` (`hasRoofOver(pelvis) && hasRoofOver(torso)` — avoiding false positives in open-sky gaps between parked sedans) within a `0.75 m` pocket for `>= 3.5 s`, `findUnpinnedSpot()` locates an unobstructed flat ground position (`|y - ground| <= 0.38 m`, `0.58 m` capsule clearance) and translates all 13 ragdoll bodies cleanly out from under the chassis.
- **Road bailout aerodynamic drag**: Restored quadratic air drag (`0.00062 * speed`) for `flightPose.source === 'road'` so `200 km/h` vehicle bailouts decelerate physically in air rather than flying through a vacuum.
- **Wheel load clamp, `rigidBus` `aeroDrag` & ABS**: Clamped normal-mode (`!turbo`) wheel propulsion to `normalLoad * effectiveGrip` (eliminating `Infinity` unloaded wheel forces); added `aeroDrag` (`0.44` on `rigidSedan`, `2.83` on `rigidBus` when `planted > 0` so zero-gravity vacuum momentum tests remain exact); capped service braking to `0.91 * normalLoad * effectiveGrip` (ABS anti-lock); and reused `wheelGripCache` inside `holdParkingBrake`.

---

## 4. Per-slot scheduled bus hijack ownership (`packages/simulation/scheduled-buses.ts`)

Replaced the single `let claimedSlot: number | undefined` variable with a per-slot `claimed` `Map<number, { frame, lastUpdatedClock, idleSeconds }>`:
- `atDriverDoor` skips only slots present in `claimed`, allowing the player to hijack any other stopped bus immediately.
- `presentClaim` advances `agent.distance` via `projectingDistance` as the player drives.
- `releaseClaim(slot?)` re-projects the abandoned pose onto `agent.route.path` (falling back to a full-path scan when `> 6 m` from the previous cursor). If within `8 m` and `0.7 rad` of the route, it mutates `agent.pose` in-place via `agent.contact.reset(pose)` (preserving the shared mutable reference held by `createBusContact`) and resumes autonomous route service; if abandoned far off-route, it cleanly recycles the slot after `28 s`. Buses left un-updated `> 180 m` from the observer for `>= 30 s` auto-release.

---

## 5. Double-track crossing clusters & tram front-bumper sweep

### Road-aligned multi-track crossing clusters (`packages/simulation/rail-road-crossings.ts`, `city-rigid-physics.ts`)
- Co-located crossing nodes across parallel tracks (`dist <= 28 m`, `|dot| >= 0.78`, `alongOffset <= 18 m`, `acrossOffset >= 1.0 m`) are grouped into a single `CrossingCluster`.
- The road approach unit vector `(rx, rz)` is derived across the sorted multi-track rail intersections, and exactly **two** barriers are placed outside the outer track projections (`minProj - 4.5 m` and `maxProj + 4.5 m`), eliminating inter-track barrier traps on `4.1 m` double-track mainlines.
- Raised `activeDistance` from `150 m` to `320 m` and added `step(dt, moving)` (`0.5 / s` smooth lowering, `0.83 / s` raising) which holds lowering arms above vehicle roofs (`closure <= 0.20`, `bottom > 2.2 m`) whenever a vehicle straddles the tracks or arm footprint (reinforced in 3D by `gateZoneOccupied` in `CityRigidPhysics.syncRailwayGates`).

### Tram `7.665 m` front-bumper sweep (`packages/simulation/tram.ts`)
Changed the forward obstacle box sweep from `for (let d = 6; d < horizon; d += 3)` (`halfDepth = 1.1 m`, which left `6.0 + 1.1 = 7.1 m < 7.665 m` blind right in front of the `71-619K` coupler/bumper) to overlapping `2 m` steps starting at `Math.max(3.5, spec.length / 2 - 2.2)` with `halfDepth = 1.35 m`, covering the entire front bumper continuously, and widened the `local` obstacle pre-filter from `140 m` to `260 m`.

---

## 6. Solver internal edges, 120 Hz kinematic substepping, handle-preserving rebase & 200 km/h streaming guard

- **Internal-edge normal clamping (`city-physical-terrain.ts`, `rigid-world.ts`)**: Enabled `Rapier.TriMeshFlags.FIX_INTERNAL_EDGES` on `+Y`-wound ground/riverbed heightfield grids and `Rapier.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED` on 3D bridge, Ob ramp, rail platform, metro cutout, landmark, and station-court meshes (eliminating internal triangle seam snags while preventing backface fall-through on `-Y`-wound `obSpan` decks).
- **120 Hz kinematic rail/tram interpolation (`city-rigid-physics.ts`, `rigid-world.ts`)**: `RigidWorld.step(dt)` invokes `beforeSubstep(substep, substeps)` before each `1 / 120 s` Rapier substep; `CityRigidPhysics` records `{ prevPos, targetPos, prevRot, targetRot }` per kinematic rail/tram body and interpolates `alpha = substep / total` (`0.5` then `1.0`) via linear + normalized quaternion slerp, eliminating `2× / 0×` contact velocity spikes.
- **In-place floating-origin rebase (`city-physical-terrain.ts`, `city-rigid-physics.ts`)**: `CityRigidPhysics.begin()` now calls `this.terrain.rebase(delta)` and translates `furnitureColliders`, `gateStates`, and `aircraftCollider` in-place rather than destroying and recreating every terrain collider via `terrain.clear()`, preserving active Rapier collider handles and wheel/foot contact manifolds across `256 m` origin shifts.
- **High-speed regional streaming guard (`city-rigid-physics.ts`)**: For vehicles exceeding `15 m/s` (up to `200 km/h` = `55.6 m/s`), `step()` projects a `1.35 s` (`<= 96 m`) velocity lookahead point into `region.update()` and `terrain.sync()`, arrests horizontal velocity if a body reaches an unstreamed `!map.covered` boundary, and clamps vertical fall at `-350 m` relative to local datum.

---

## 7. Verification receipts (`work/059-phys-p0`)

- `npx tsc --noEmit`: **0 errors**
- Unit and full world/Rapier simulation suites (**261 / 261 passed**, `0` failures across `16` suites):

| Suite | Passed | Notes |
| --- | ---: | --- |
| `tests/physics-p0-fixes.test.ts` | 12 / 12 | All P0 + P1 regression checks (`[P0-1a]`..`[P1-6]`) |
| `tests/routes/rigid-world.test.ts` | 37 / 37 | 13-body native spherical ragdoll (`0.45 mm` crawl drift), 200 km/h wall impact, two-sedan gap crawl, under-starter recovery, head-on bus momentum (`1.47e-7` error) |
| `tests/routes/ob-bridges.test.ts` | 32 / 32 | All 6 complete Ob bridge drives (Oktyabrsky, Dimitrovsky, Bugrinsky) + all Ob ramp connections with new side parapets, `FIX_INTERNAL_EDGES_TWO_SIDED`, and local-space `waterLevel` |
| `tests/save.test.ts` | 6 / 6 | Includes `SaveError('data')` corrupted passenger stance `.bak` recovery |
| `tests/routes/aircraft.test.ts` | 16 / 16 | RLE Mi-2 climb/speed/bank calibration + exact vertical conservation |
| `tests/routes/tram.test.ts` | 9 / 9 | `7.665 m` front bumper obstacle sweep + route 13 operation |
| `tests/routes/rail-service.test.ts` | 6 / 6 | Double-track level crossings + regional commuter rail |
| `tests/routes/rail-infrastructure.test.ts` | 9 / 9 | Crossing geometries & rail earthwork |
| `tests/routes/mature-anatomy.test.ts` | 4 / 4 | Bailout & ragdoll anatomical joint limits |
| `tests/routes/vehicle-dynamics.test.ts` | 8 / 8 | VAZ & urban bus propulsion, braking, and suspension |
| `tests/routes/car-takeover.test.ts` | 6 / 6 | Ambient & parked vehicle takeover + save round-trip |
| `tests/routes/driving.test.ts` | 34 / 34 | Junction traffic, scheduled buses, and lane manoeuvres |
| `tests/routes/walking.test.ts` | 32 / 32 | Pedestrian locomotion, stairs, and waterfront/bridge decks |
| `tests/routes/waterfront.test.ts` | 5 / 5 | Mikhailovskaya Embankment & Ob River shoreline |
| `tests/routes/passenger.test.ts` | 41 / 41 | Bus, tram, metro, and commuter rail passenger flows |
| `tests/routes/pedestrian-contact.test.ts` | 4 / 4 | Vehicle-pedestrian contact & promotion |
