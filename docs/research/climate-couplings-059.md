# Cross-System Climate, Weather, Lighting & Procedural Audio Couplings (0.5.9 P1)

This dossier documents the self-contained `0.5.9` P1 upgrades resolving Section 2.5 (`[SIM-ENV-01]` through `[SIM-ENV-05]`) of the `0.5.8` simulation and systems architecture audit, together with exact conflict-free integration hooks for `main.ts`, `driving.ts`, `city-rigid-physics.ts`, `aircraft.ts`, `square.ts`, and `tools/lab/test.mjs`.

---

## 1. Delivered Modules & Physical Architecture

### 1.1 Four-Season Foundation & Wetness Hysteresis (`packages/simulation/climate-state.ts`)
- **Headless & Deterministic:** Zero Three.js, WebGL, or DOM dependencies (`docs/spec/13-multiplayer.md` compliant); zero `Math.random()` calls.
- **Four-Season Profiles (`spring | summer | autumn | winter`):**
  - Defaults to `summer` MVP (`dayOfYear = 196`, 15 July at Lenin Square `55.0299°N, 82.9205°E`, UTC+7) for 100% continuity with `0.5.8` saves and solar benchmarks.
  - Supports Siberian seasonal solar declination (`~56.6°` July noon vs `~13.8°` January noon), diurnal ambient `temperatureC`, `precipitationKind` (`none | rain | sleet | snow`), `snowCover`, and `roadIce`.
- **Surface Wetness Accumulation & Evaporation (`wetness ∈ [0, 1]`):**
  - **Wet-up (`τ_wet ≈ 24 s`):** Builds a continuous road water film smoothly during active rainfall.
  - **Dry-out (`τ_dry ≈ 180–280 s`):** Evaporates gradually after rain clears, accelerated by warm afternoon temperatures and wind speed and slowed by cold air or dense fog (`mode === 'fog'`).
- **Unified Wind & Gust Field (`windVector: { x, z, speedMps, gustMps }`):**
  - Prevailing WSW→ENE Novosibirsk airflow (`atan2(3.9, 11.3)`) modulated by three incommensurate low-frequency harmonics for smooth `C¹`-continuous gusts without random state drift.
- **Surface Traction Curve (`surfaceGripFactor`):**
  - Monotonic physical grip scalar: **`1.00`** dry summer → **`0.72`** saturated wet asphalt → **`0.38`** compacted snow → **`0.18`** black ice.
- **Portable Save Compatibility:** `serializeClimateState` and `restoreClimateState` round-trip compact `ClimateSnapshot` (`version: 1`) records while inferring sensible defaults (`summer`, `dayOfYear = 196`, `wetness = 0.65` in active rain) from legacy `0.5.8` saves.

### 1.2 Pure Cross-System Coupling API (`packages/simulation/weather-coupling.ts`)
- `computeWetGripMultiplier(climate, surface?)` & `computeEffectiveWheelGrip(baseDryGrip, climate, surface, speedMps)`: Material-specific wet traction loss (`asphalt → 0.72×`, `paving → 0.65×`, `loose → 0.58×`) plus progressive high-speed hydroplaning above `22 m/s` (`~80 km/h`).
- `computeAiSpeedScale(climate)` & `computeAiDecelScale(climate)`: Scales AI target cruise speeds and comfortable braking deceleration under wet roads, heavy rain, fog haze, snow, and ice.
- `computeWindDrift(climate, altitudeM)`: Power-law urban atmospheric boundary-layer profile (`z_ref = 10 m`, `α = 0.24`) giving street-canyon shelter (`~0.68×` at `2 m` AGL) and elevated shear aloft (`~1.82×` at `120 m` AGL for Mi-2 flight).
- `computeDemandCurve(minuteOfDay)`: Bimodal Novosibirsk rush-hour demand (`08:30` morning & `18:00` evening peaks `~0.98–1.00`, `13:00` midday plateau `~0.60`, `03:00` night trough `0.12` cars / `0.04` pedestrians) plus Novosibirsk Metro operating window (`metroOpen = true` `05:45–00:30`, closed `00:30–05:45`).
- `shouldHeadlightsBeOn(minuteOfDay, mode, options?)` & `computeHeadlampStrength(...)`: Season-aware automatic headlamp activation at dusk/night/dawn (`solar.altitude < 3.5°`), in `rain` or `fog`, and under tunnels/overpasses (`overheadOccluded`).

### 1.3 Particles, Rain Masking, Wet Wheel Spray & Foliage Sway (`packages/render/weather/particles.ts`, `environment.ts`, `sky.ts`)
- **Cabin & Under-Bridge Rain Masking (`[SIM-ENV-03]`):**
  - Pre-allocated `16 × 16` (`256`-byte `T.RedFormat`) camera-local `ceilingMap` texture masks raindrops beneath bridge soffits, overpasses, and bus-shelter roofs (`base.y < ceilingY`) while preserving visible rainfall beside bridge decks and above low shelter roofs.
  - Auto-derives `RainCabinBounds` OBBs for focused cars/buses (and accepts explicit `frame.cabinBounds` for trams, ED4M trains, and Mi-2 cockpits) so zero raindrops streak inside passenger cabins.
  - Pure helper `isRainDropOccluded(point, options, referenceY)` mirrors the GLSL shader for deterministic headless verification.
- **Wind-Coupled Rain Slant, Cloud Advection & Wisp Drift:**
  - Integrates `windPhase` continuously (`C¹`-smooth across gusts), slants raindrop tails upwind proportionally to instantaneous `windVector`, advects upper-air clouds (`sky.ts`), and relaxes exhaust/spray wisps toward ambient wind.
- **Bounded Wet-Road Wheel Spray:**
  - Inside the existing `maxWisps = 240` particle pool (zero extra draw calls or allocations), suppresses dry brown dust when `wetness > 0.15` and emits silver-grey rear-tyre water-mist spray (`sprayWisps`) during rainfall and post-rain road drying.
- **Foliage Wind Uniforms:**
  - `createEnvironment` exports `foliageWind` (`{ windVector, windPhase, swayAmplitude, gustStrength }`), `registerFoliageMaterial(material, swayScale)`, and pure `computeFoliageSwaySample(...)`.

### 1.4 Light-Space Texel Shadow Snapping & Under-Bridge Road Lighting (`environment.ts`, `environment-state.ts`, `road-lighting.ts`, `night-lights.ts`)
- **Texel-Locked Sun Shadows (`[SIM-ENV-02]`):**
  - `snapShadowFocusToLightTexels(focus, sunDir, span, sunMap)` projects `focus` into Three.js's exact `Matrix4.lookAt` directional light basis `(R, U, Z)` and snaps `(u, v)` to exact orthographic texel increments `2 * span / sunMap`, eliminating sub-texel shadow-edge swimming while adding a `maxLag = max(6 m, 0.05 * span)` high-speed catch-up guard.
- **Under-Bridge Streetlamp Preservation (`[SIM-ENV-04]`):**
  - `resolveLampGroundY` in `road-lighting.ts` detects when `queries.ground(p.x, p.z)` (`map.elevation`) reports an upper bridge deck above a lower-street luminaire (`p.y - queried < 1`), resolving the true lower street surface via `p.groundY` (automatically populated from `lamp.aim[1]` on southern lamps), a downward ray from beneath the lamp head, or nominal pole height.
  - `fieldOrigin.y` anchors to `camera.y` whenever `queries.ground(camera.x, camera.z) > camera.y + 2.5`, preventing upper bridge decks (`+24.6 m`) from pushing lower streets (`0 m`) outside the `±20 m` `BA` height-encoding window.
- **Decoupled Daytime Headlamp Gain:**
  - `nightLights.update` and `roadLighting.update` accept `vehicleStrength` independently of municipal `lampStrength`, illuminating vehicle beams, spotlights, and oncoming lens haloes in daytime fog and rain without turning on daytime streetlamps.

### 1.5 Procedural WebAudio Layers & Bird Gating (`packages/audio/*`, `packages/simulation/street-audio.ts`)
- **Nocturnal / Rainy Bird Fix (`[SIM-ENV-05]`, `street-audio.ts`):**
  - `canPlayAmbientBird` silences `playBird` indoors, underground, at night (`22:00–04:30`), during rain (`rainIntensity >= 0.20`), below `-4°` solar elevation, and above `55 m` AGL.
- **Zero-Asset Procedural Layers (`packages/audio/procedural-layers.ts`):**
  - `WeatherAmbienceAudio`: Seamless Paul-Kellet pink-noise rainfall body + outdoor droplet patter (low-pass muffled `~430 Hz` inside vehicle cabins, silenced in metro), speed × wetness tyre spray hiss (`2.1–4.0 kHz`), and altitude-sheared wind/gust rushing (`175–540 Hz`).
  - `HelicopterAudio`: Mil Mi-2 3-blade `12.3 Hz` harmonic rotor thump + amplitude-modulated blade wash (with descent blade-vortex-interaction slap boost) + twin Isotov GTD-350 free-turbine whine (`460–1,560 Hz`).
  - `RailwayAudio`: Continuous steel-wheel rolling rumble & traction inverter hum, `25 m` paired-bogie rail-joint double-clack rhythm, debounced two-tone Soviet locomotive Tyfon horn (`370 / 441 Hz`), and `2.2 Hz` level-crossing warning bell (`< 75 m`).
- **Voice Cap & Parameter Safety:** `TransientVoiceLimiter` caps concurrent transient one-shots at `MAX_PROCEDURAL_TRANSIENT_VOICES = 10` (`docs/spec/04-art.md`), and `finiteClamp` / `setTargetSafe` guard every `AudioParam` against `NaN`/`Infinity`.

---

## 2. Conflict-Free Integration Hooks (5–10 Lines Each)

All modules are 100% backward-compatible with existing call sites. To activate every cross-system coupling across `main.ts`, `driving.ts`, `city-rigid-physics.ts`, `aircraft.ts`, `square.ts`, and `tools/lab/test.mjs`, apply these minimal hooks during the integration pass:

### 2.1 `tools/lab/test.mjs` (Register New Unit Suite)
Add `'tests/climate-coupling.test.ts'` to `entries`:
```js
const entries = [
  'tests/perf-optimizations.test.ts',
  'tests/night-road-lights.test.ts',
  'tests/climate-coupling.test.ts',
  // ...existing entries
];
```

### 2.2 `apps/web/src/main.ts` (Feed Climate, Mi-2 & Rail Frames into `StreetAudio`)
At `main.ts:1532-1542`, pass the optional 11th `ambient` argument (or call `audio.setAmbient(...)`):
```ts
const envStats = view?.environment.stats();
const air = activity.aircraft;
const airDist = air.occupied ? 0 : Math.hypot(air.x - actor.x, air.y - (actor.rigidFeet ?? 0), air.z - actor.z);
const nearestTrain = activity.railRide
  ? { speedMps: activity.railRide.train.speed, distanceM: 0, aboard: true, wheelDistanceM: activity.railRide.car.wheelDistanceM }
  : activity.railTrains[0] && activity.railTrains[0].cars[0]
    ? {
        speedMps: activity.railTrains[0].speed,
        distanceM: Math.hypot(activity.railTrains[0].cars[0].x - actor.x, activity.railTrains[0].cars[0].z - actor.z),
        accelerationMps2: activity.railTrains[0].acceleration,
      }
    : undefined;
audio.update(
  dt, actor.jumpElapsed > 0 || inVehicle ? 0 : speed, lastSoundGround,
  inVehicle || passenger.scene === 'station', streetTrafficProximity, vehicleSound, vehicleImpact,
  passenger, closestTram?.frame, closestTram?.distance,
  {
    minuteOfDay: envStats?.minuteOfDay,
    solarAltitudeDeg: envStats?.solarAltitude,
    rainIntensity: envStats?.rainIntensity,
    wetness: envStats?.wetness,
    windSpeedMps: envStats?.windVector.speedMps,
    windGustMps: envStats?.windVector.gustMps,
    altitudeAgl: air.occupied ? Math.max(0, air.y - city.surface.elevation(air.x, air.z)) : 0,
    helicopter: { rpm: air.rpm, running: air.running, occupied: air.occupied, distanceM: airDist, velocityY: air.velocityY, speedMps: Math.hypot(air.velocityX, air.velocityZ) },
    rail: nearestTrain,
  },
);
```

### 2.3 `packages/simulation/city-rigid-physics.ts` & `packages/simulation/driving.ts` (Wet Tyre Grip & AI Speed/Braking)
In `city-rigid-physics.ts:56-60` (and planar `car-physics.ts` / `city-traffic.ts`):
```ts
import { computeEffectiveWheelGrip, computeAiSpeedScale, computeAiDecelScale } from './weather-coupling';
// Inside CityRigidPhysics:
this.engine.wheelGrip = (point, speedMps = 0) => {
  const state = this.absolute(point);
  const kind = surface(state.x, state.z);
  const dry = kind === 'asphalt' ? 0.96 : kind === 'paving' ? 0.77 : 0.53;
  return this.climate ? computeEffectiveWheelGrip(dry, this.climate, kind, speedMps) : dry;
};
// Inside traffic / scheduled-buses step:
const speedScale = computeAiSpeedScale(climate);
const decelScale = computeAiDecelScale(climate);
```

### 2.4 `packages/simulation/aircraft.ts` (Mi-2 Boundary-Layer Wind Drift)
Inside `helicopter.step(dt, input, climate?)` around `aircraft.ts:168`:
```ts
import { computeWindDrift } from './weather-coupling';
const drift = !s.grounded && climate ? computeWindDrift(climate, Math.max(0, altitude)) : { x: 0, z: 0 };
const x = s.x + (s.velocityX + drift.x * free) * dt;
const z = s.z + (s.velocityZ + drift.z * free) * dt;
```

### 2.5 `packages/render/square.ts` (Tram/Train/Mi-2 Cabin Rain Masking & Tree Crown Sway)
At `square.ts:1378` before `environment.draw(...)`:
```ts
const cabinBounds = activity?.railRide
  ? { x: activity.railRide.car.x, y: activity.railRide.car.y + 2.1, z: activity.railRide.car.z, yaw: activity.railRide.car.yaw, halfWidth: 1.68, halfHeight: 1.45, halfLength: 10.6 }
  : activity?.tramRide
    ? { x: activity.tramRide.frame.x, y: activity.tramRide.frame.y + 1.9, z: activity.tramRide.frame.z, yaw: activity.tramRide.frame.yaw, halfWidth: 1.28, halfHeight: 1.35, halfLength: 7.4 }
    : activity?.aircraft.occupied
      ? { x: activity.aircraft.x, y: activity.aircraft.y + 1.25, z: activity.aircraft.z, yaw: activity.aircraft.yaw, halfWidth: 0.95, halfHeight: 0.95, halfLength: 2.3 }
      : undefined;
environment.draw({ ..., cabinBounds });
```
And on tree/shrub crown materials (e.g. `plaza-landscape.ts` / `regional-green.ts`), set `crownMaterial.userData.foliageSway = 1.0;` before `environment.registerOutdoorMaterials(root)` (or call `environment.registerFoliageMaterial(crownMaterial, 1.0)` directly).
