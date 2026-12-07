import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  createClimateState,
  effectiveWindSpeed,
  restoreClimateState,
  seasonFromDayOfYear,
  serializeClimateState,
  stepClimateState,
} from '../packages/simulation/climate-state';
import {
  computeAiDecelScale,
  computeAiSpeedScale,
  computeDemandCurve,
  computeEffectiveWheelGrip,
  computeHeadlampStrength,
  computeSolarPosition,
  computeWetGripMultiplier,
  computeWindDrift,
  shouldHeadlightsBeOn,
} from '../packages/simulation/weather-coupling';
import {
  computeFoliageSwaySample,
  createEnvironment,
  snapShadowFocusToLightTexels,
} from '../packages/render/weather/environment';
import { solarPosition } from '../packages/render/weather/environment-state';
import {
  createWeatherParticles,
  deriveVehicleCabinBounds,
  isRainDropOccluded,
} from '../packages/render/weather/particles';
import { createNightLights } from '../packages/render/weather/night-lights';
import { createRoadLighting } from '../packages/render/weather/road-lighting';
import {
  MAX_PROCEDURAL_TRANSIENT_VOICES,
  StreetAudio,
  canPlayAmbientBird,
} from '../packages/audio';

function createMockAudioContext() {
  let currentTime = 0;
  const sampleRate = 22050;
  const createdOscillators: Array<{ frequency: { value: number }; started: boolean; stopped: boolean }> = [];
  const createdSources: Array<{ started: boolean; stopped: boolean; onended?: () => void }> = [];

  const makeParam = (initial = 0) => {
    const param = {
      value: initial,
      setValueAtTime(v: number, _t: number) {
        assert.ok(Number.isFinite(v), 'AudioParam setValueAtTime received non-finite value');
        param.value = v;
      },
      setTargetAtTime(v: number, _t: number, tau: number) {
        assert.ok(Number.isFinite(v), 'AudioParam setTargetAtTime received non-finite value');
        assert.ok(Number.isFinite(tau) && tau > 0, 'AudioParam timeConstant must be > 0');
        param.value = v;
      },
      linearRampToValueAtTime(v: number, _t: number) {
        assert.ok(Number.isFinite(v), 'AudioParam linearRamp received non-finite value');
        param.value = v;
      },
      exponentialRampToValueAtTime(v: number, _t: number) {
        assert.ok(Number.isFinite(v) && v > 0, 'AudioParam exponentialRamp must be strictly > 0');
        param.value = v;
      },
      cancelScheduledValues(_t: number) {},
    };
    return param;
  };

  const makeNode = <E extends Record<string, unknown> = Record<string, never>>(extra?: E) => ({
    connect(dest: unknown) {
      return dest;
    },
    disconnect() {},
    ...(extra as E),
  });

  const context = {
    sampleRate,
    state: 'running' as AudioContextState,
    get currentTime() {
      return currentTime;
    },
    advance(dt: number) {
      currentTime += dt;
    },
    destination: makeNode(),
    createGain() {
      return makeNode({ gain: makeParam(1) });
    },
    createBiquadFilter() {
      return makeNode({ type: 'bandpass', frequency: makeParam(440), Q: makeParam(1) });
    },
    createStereoPanner() {
      return makeNode({ pan: makeParam(0) });
    },
    createPeriodicWave(_real: Float32Array, _imag: Float32Array) {
      return {};
    },
    createBuffer(_channels: number, length: number, rate: number) {
      const data = new Float32Array(length);
      return {
        length,
        sampleRate: rate,
        duration: length / rate,
        numberOfChannels: 1,
        getChannelData: () => data,
      };
    },
    createBufferSource() {
      const src = makeNode({
        buffer: null as unknown,
        loop: false,
        playbackRate: makeParam(1),
        started: false,
        stopped: false,
        onended: undefined as (() => void) | undefined,
        start() {
          src.started = true;
        },
        stop() {
          src.stopped = true;
          src.onended?.();
        },
      });
      createdSources.push(src);
      return src;
    },
    createOscillator() {
      const osc = makeNode({
        type: 'sine',
        frequency: makeParam(440),
        started: false,
        stopped: false,
        onended: undefined as (() => void) | undefined,
        setPeriodicWave() {},
        start() {
          osc.started = true;
        },
        stop() {
          osc.stopped = true;
          osc.onended?.();
        },
      });
      createdOscillators.push(osc);
      return osc;
    },
    addEventListener() {},
    removeEventListener() {},
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };

  return {
    context: context as unknown as AudioContext & { advance(dt: number): void },
    createdOscillators,
    createdSources,
  };
}

test('ClimateState defaults to summer MVP (day 196) and tracks 4-season solar and save/restore state', () => {
  const summer = createClimateState();
  assert.equal(summer.season, 'summer');
  assert.equal(summer.dayOfYear, 196);
  assert.equal(summer.wetness, 0);
  assert.equal(summer.snowCover, 0);
  assert.equal(summer.roadIce, 0);
  assert.equal(summer.surfaceGripFactor, 1);
  assert.ok(summer.temperatureC > 14 && summer.temperatureC < 26);

  assert.equal(seasonFromDayOfYear(15), 'winter');
  assert.equal(seasonFromDayOfYear(115), 'spring');
  assert.equal(seasonFromDayOfYear(196), 'summer');
  assert.equal(seasonFromDayOfYear(283), 'autumn');

  // Siberian 55.03 N solar arc: high July sun (~56.6 deg) vs low January sun (~13.8 deg)
  const julyNoon = solarPosition(13 * 60 + 30, 196);
  const janNoon = solarPosition(13 * 60 + 30, 15);
  assert.ok(julyNoon.altitude > 54 && julyNoon.altitude < 59);
  assert.ok(janNoon.altitude > 11 && janNoon.altitude < 16);
  assert.deepEqual(computeSolarPosition(810, 15), janNoon);

  const winter = createClimateState({ season: 'winter', minuteOfDay: 180 });
  assert.equal(winter.season, 'winter');
  assert.ok(winter.temperatureC < -14);
  assert.ok(winter.snowCover > 0.5);
  assert.ok(winter.surfaceGripFactor < 0.45);

  const saved = serializeClimateState(winter);
  const restored = restoreClimateState(saved);
  assert.equal(restored.season, 'winter');
  assert.equal(restored.dayOfYear, winter.dayOfYear);
  assert.ok(Math.abs(restored.surfaceGripFactor - winter.surfaceGripFactor) < 1e-3);

  // Legacy 0.5.8 save fallback without climate block
  const legacyRain = restoreClimateState(undefined, { minuteOfDay: 900, mode: 'rain' });
  assert.equal(legacyRain.season, 'summer');
  assert.equal(legacyRain.mode, 'rain');
  assert.ok(legacyRain.wetness >= 0.6);
});

test('road wetness accumulates smoothly during rainfall and dries gradually after rain clears', () => {
  let state = createClimateState({ mode: 'clear', minuteOfDay: 840 });
  assert.equal(state.wetness, 0);
  assert.equal(state.surfaceGripFactor, 1);

  // 75 seconds of steady summer rain builds a continuous water film
  for (let i = 0; i < 75; i++) {
    state = stepClimateState(state, 1, { mode: 'rain' });
  }
  const peakWetness = state.wetness;
  assert.ok(peakWetness > 0.9, `expected saturated road film > 0.9, got ${peakWetness}`);
  assert.ok(state.surfaceGripFactor >= 0.71 && state.surfaceGripFactor <= 0.76);

  // When sky switches to clear, roads do NOT snap dry immediately; they evaporate over minutes
  const justStopped = stepClimateState(state, 5, { mode: 'clear' });
  assert.ok(justStopped.wetness > 0.85, 'road must stay wet right after rain stops');

  let clearDry = justStopped;
  let foggyDry = justStopped;
  for (let i = 0; i < 180; i++) {
    clearDry = stepClimateState(clearDry, 1, { mode: 'clear', minuteOfDay: 900 });
    foggyDry = stepClimateState(foggyDry, 1, { mode: 'fog', minuteOfDay: 180 });
  }
  assert.ok(clearDry.wetness < peakWetness * 0.45, 'warm windy afternoon must dry road significantly');
  assert.ok(clearDry.wetness < foggyDry.wetness, 'sunny windy road must dry faster than cold night fog');

  for (let i = 0; i < 600; i++) {
    clearDry = stepClimateState(clearDry, 1, { mode: 'clear', minuteOfDay: 900 });
  }
  assert.ok(clearDry.wetness < 0.03);
  assert.ok(clearDry.surfaceGripFactor > 0.98);
});

test('pure weather-coupling helpers compute grip, AI speed/decel, wind shear, rush-hour demand and headlamps', () => {
  const dry = createClimateState({ mode: 'clear', wetness: 0 });
  const wet = createClimateState({ mode: 'rain', wetness: 1 });
  const foggy = createClimateState({ mode: 'fog', wetness: 0.2 });
  const icy = createClimateState({ season: 'winter', wetness: 0, snowCover: 1, roadIce: 1 });

  // Wet & winter grip curves
  assert.equal(computeWetGripMultiplier(dry), 1.0);
  assert.equal(computeWetGripMultiplier(wet), 0.72);
  assert.ok(computeWetGripMultiplier(wet, 'paving') < computeWetGripMultiplier(wet, 'asphalt'));
  assert.ok(computeWetGripMultiplier(wet, 'loose') < computeWetGripMultiplier(wet, 'paving'));
  assert.ok(Math.abs(computeWetGripMultiplier(icy) - 0.18) < 0.01);

  // High-speed hydroplaning reduces wet tyre grip further above 22 m/s
  const wetCitySpeed = computeEffectiveWheelGrip(0.96, wet, 'asphalt', 12);
  const wetHighwaySpeed = computeEffectiveWheelGrip(0.96, wet, 'asphalt', 45);
  assert.ok(wetHighwaySpeed < wetCitySpeed * 0.85);

  // AI cruise speed & braking deceleration scales
  assert.equal(computeAiSpeedScale(dry), 1);
  assert.equal(computeAiDecelScale(dry), 1);
  assert.ok(computeAiSpeedScale(wet) <= 0.82 && computeAiSpeedScale(wet) >= 0.75);
  assert.ok(computeAiSpeedScale(foggy) <= 0.76);
  assert.ok(computeAiSpeedScale(icy) < 0.5);
  assert.ok(computeAiDecelScale(wet) < 0.76);

  // Boundary-layer wind shear profile (street canyon < 10 m ref < 120 m Mi-2 flight)
  const streetWind = computeWindDrift(wet, 2);
  const refWind = computeWindDrift(wet, 10);
  const airWind = computeWindDrift(wet, 120);
  assert.ok(streetWind.speedMps < refWind.speedMps);
  assert.ok(Math.abs(refWind.shearFactor - 1) < 1e-6);
  assert.ok(airWind.speedMps > refWind.speedMps * 1.65);

  // Bimodal Novosibirsk rush-hour demand curve + Metro 00:30-05:45 night closure
  const night0300 = computeDemandCurve(3 * 60);
  const morning0830 = computeDemandCurve(8 * 60 + 30);
  const midday1300 = computeDemandCurve(13 * 60);
  const evening1800 = computeDemandCurve(18 * 60);
  const late0015 = computeDemandCurve(15);

  assert.equal(night0300.metroOpen, false);
  assert.ok(night0300.traffic <= 0.14 && night0300.pedestrian <= 0.06);
  assert.equal(morning0830.metroOpen, true);
  assert.equal(evening1800.metroOpen, true);
  assert.equal(late0015.metroOpen, true);
  assert.ok(morning0830.traffic > 0.94 && evening1800.traffic > 0.95);
  assert.ok(morning0830.traffic > midday1300.traffic && evening1800.traffic > midday1300.traffic);

  // Automatic headlamp policy (dusk/night/rain/fog/tunnel)
  assert.equal(shouldHeadlightsBeOn(12 * 60, 'clear'), false);
  assert.equal(shouldHeadlightsBeOn(12 * 60, 'cloudy'), false);
  assert.equal(shouldHeadlightsBeOn(12 * 60, 'rain'), true);
  assert.equal(shouldHeadlightsBeOn(12 * 60, 'fog'), true);
  assert.equal(shouldHeadlightsBeOn(12 * 60, 'clear', { overheadOccluded: true }), true);
  assert.equal(shouldHeadlightsBeOn(23 * 60, 'clear'), true);
  assert.equal(shouldHeadlightsBeOn(17 * 60 + 30, 'clear', { dayOfYear: 15 }), true); // dark by 17:30 in January!
  assert.ok(computeHeadlampStrength(12 * 60, 'fog') > 0.6);
  assert.equal(computeHeadlampStrength(12 * 60, 'clear'), 0);
});

test('rain particles mask enclosed vehicle/bus/train cabins and bridge decks while slanting with wind', () => {
  const busPose = { id: 'bus/1', x: 10, y: 0, z: 20, yaw: Math.PI / 3, speed: 9, bus: true, focus: true };
  const busCabin = deriveVehicleCabinBounds(busPose);
  // Bridge span covering z in [-12, 12] with soffit at y = 16.5 m
  const bridgeCeiling = (_x: number, z: number, refY: number) =>
    Math.abs(z) <= 12 && refY < 16.5 ? 16.5 : null;

  // 1. Inside bus cabin -> occluded; 4 m outside bus side window in open sky -> NOT occluded
  assert.equal(isRainDropOccluded({ x: 10, y: 1.5, z: 20 }, { cabinBounds: busCabin }), true);
  assert.equal(isRainDropOccluded({ x: 10 + 4.5, y: 1.5, z: 20 - 4.5 }, { cabinBounds: busCabin }), false);

  // 2. Under bridge deck (y = 3 m < 16.5 m) -> occluded; beside bridge (z = 16 m) -> NOT occluded;
  //    driving ON TOP of bridge deck (refY = 18 m > 16.5 m) -> NOT occluded!
  assert.equal(isRainDropOccluded({ x: 0, y: 3, z: 0 }, { ceilingHeight: bridgeCeiling }, 2), true);
  assert.equal(isRainDropOccluded({ x: 0, y: 3, z: 16 }, { ceilingHeight: bridgeCeiling }, 2), false);
  assert.equal(isRainDropOccluded({ x: 0, y: 19, z: 0 }, { ceilingHeight: bridgeCeiling }, 18), false);

  // 3. Particle system updates ceiling occlusion grid, cabin mask, wind slant, and post-rain wet wheel spray
  const scene = new T.Scene();
  const particles = createWeatherParticles(scene);
  const camera = new T.Vector3(10, 2, 0);
  particles.draw(camera, 1 / 30, true, 1.0, 0.2, 720, 600, 160, [busPose], [], false, {
    wetness: 0.85,
    wind: { x: 9.5, z: -4.2, speedMps: 7.5, gustMps: 2.9 },
    cabinBounds: busCabin,
    ceilingHeight: bridgeCeiling,
  });
  const mask = particles.maskStats();
  assert.equal(mask.cabinMasked, true);
  assert.ok(mask.rainOcclusion > 0.5 && mask.rainOcclusion < 0.85, `expected partial bridge occlusion, got ${mask.rainOcclusion}`);
  assert.ok(mask.windSlant[0] < -0.3 && mask.windSlant[1] > 0.15, 'rain streak must slant upwind');

  // Even after rain stops (intensity = 0), wet road (wetness = 0.6 > 0.15) still emits bounded tyre spray, zero dust!
  for (let i = 0; i < 30; i++) {
    particles.draw(new T.Vector3(10, 2, 18), 1 / 30, true, 0, 0, 720, 600, 80, [
      { id: 'car/wet', x: 10, y: 0, z: 16, yaw: 0, speed: 14, dusty: true },
    ], [], false, { wetness: 0.6, wind: { x: 4, z: 1 } });
  }
  const postRainStats = particles.stats();
  assert.equal(postRainStats.rainStrokes, 0);
  assert.equal(postRainStats.dustWisps, 0);
  assert.ok(postRainStats.sprayWisps > 0);
  assert.ok(postRainStats.wisps <= 80);
});

test('light-space texel shadow snapping locks static world vertices to exact integer texel steps', () => {
  const sun = solarPosition(10 * 60 + 20, 196);
  const sunDir = { x: sun.east, y: sun.up, z: sun.south };
  const span = 128;
  const mapSize = 1024;
  const staticBuildingCorner = { x: 43.71, y: 14.2, z: -87.35 };

  const base = snapShadowFocusToLightTexels({ x: 0, y: 0, z: 0 }, sunDir, span, mapSize);
  const projectTexelUV = (snapped: ReturnType<typeof snapShadowFocusToLightTexels>) => {
    const dx = staticBuildingCorner.x - snapped.x;
    const dy = staticBuildingCorner.y - snapped.y;
    const dz = staticBuildingCorner.z - snapped.z;
    const uTexels = (dx * snapped.right.x + dy * snapped.right.y + dz * snapped.right.z) / snapped.texelSize;
    const vTexels = (dx * snapped.up.x + dy * snapped.up.y + dz * snapped.up.z) / snapped.texelSize;
    return { uTexels, vTexels };
  };
  const refUV = projectTexelUV(base);

  for (let step = 1; step <= 64; step++) {
    const focus = {
      x: step * 1.73 + Math.sin(step) * 9.4,
      y: Math.cos(step * 0.5) * 4.1,
      z: -step * 2.19 + Math.cos(step) * 6.8,
    };
    const snapped = snapShadowFocusToLightTexels(focus, sunDir, span, mapSize);
    const uv = projectTexelUV(snapped);
    const du = uv.uTexels - refUV.uTexels;
    const dv = uv.vTexels - refUV.vTexels;
    assert.ok(Math.abs(du - Math.round(du)) < 1e-6, `sub-texel U swim ${du - Math.round(du)}`);
    assert.ok(Math.abs(dv - Math.round(dv)) < 1e-6, `sub-texel V swim ${dv - Math.round(dv)}`);
  }
});

test('daytime fog/rain activates vehicle headlamps without turning on daytime municipal streetlamps, and foliage wind advances', () => {
  const scene = new T.Scene();
  const lights = createNightLights(scene, { ground: () => 0, ray: (_p, _d, r) => r });
  lights.addLamp({ position: [4, 8, 4] });
  const car = { id: 'car/0', x: 0, y: 0, z: 0, yaw: 0, speed: 12, focus: true };
  const cam = new T.Vector3(0, 2, 18); // facing oncoming car headlamps

  // Daytime fog: streetlamp strength = 0, vehicle headlamp strength = 0.74
  lights.update(cam, [car], 0.05, 0, 'medium', true, 0.9, 720, 0, 0.74);
  assert.equal(lights.road.stats().pools, 0, 'municipal streetlamp pools must stay off at noon fog');
  assert.equal(lights.road.stats().beams, 2, 'car headlamp beams must project onto daytime foggy road');
  assert.equal(lights.stats().active, 1, 'car headlamp spotlight active');
  assert.equal(lights.stats().visibleHalos, 2, 'two oncoming headlamp lens haloes visible');

  // Foliage sway sample responds to wind vector & phase
  const climate = createClimateState({ mode: 'rain', clockSeconds: 12 });
  assert.ok(effectiveWindSpeed(climate.windVector) > 8);
  const swayA = computeFoliageSwaySample(climate.windVector, 0.5, 10, -20, 6);
  const swayB = computeFoliageSwaySample(climate.windVector, 2.1, 10, -20, 6);
  assert.ok(swayA.amplitude > 0.1);
  assert.notEqual(swayA.dx, swayB.dx);

  // Full createEnvironment exposes foliageWind uniforms & climate snapshot
  const mockRenderer = { shadowMap: { needsUpdate: false } } as unknown as T.WebGLRenderer;
  const env = createEnvironment(new T.Scene(), mockRenderer, { ground: () => 0, ray: (_p, _d, r) => r });
  env.set({ minuteOfDay: 720, mode: 'fog', running: true }, { immediate: true });
  const camObj = new T.PerspectiveCamera();
  camObj.position.set(0, 2, 18);
  env.draw({
    camera: camObj,
    focus: { x: 0, y: 0, z: 0 },
    dt: 0.05,
    simulationDt: 0.05,
    outdoor: true,
    advance: true,
    survey: false,
    altitude: 2,
    canvasHeight: 720,
    vehicles: [car],
  });
  const envStats = env.stats();
  assert.equal(envStats.headlightsActive, true);
  assert.ok(envStats.foliageSwayPhase > 0);
  assert.ok(env.foliageWind.swayAmplitude.value > 0);
});

test('under-bridge road lighting works with explicit groundY, downward ray hits, and nominal pole fallback', () => {
  // Case 1: mock queries without downward hit when upper bridge deck is at 22 m overhead
  const roadFallback = createRoadLighting(new T.Scene(), {
    ground: () => 22,
    ray: (_p, _d, r) => r,
  });
  roadFallback.update(new T.Vector3(0, 2, 0), [], [{ x: 2, y: 8.2, z: 2 }], [], 1, 1, 0.3, 0, 'medium');
  assert.equal(roadFallback.stats().pools, 1);

  // Case 2: explicit groundY on lamp (e.g. southern-lamps aim[1]) fires zero extra height probes
  let rayCalls = 0;
  const roadExplicit = createRoadLighting(new T.Scene(), {
    ground: () => 24,
    ray: (_p, _d, r) => {
      rayCalls++;
      return r;
    },
  });
  roadExplicit.update(new T.Vector3(0, 2, 0), [], [{ x: 3, y: 8.5, z: 3, groundY: 0.25 }], [], 1, 1, 0.2, 0, 'low');
  assert.equal(roadExplicit.stats().pools, 1);
  assert.equal(rayCalls, 17, 'explicit groundY must use exactly 17 horizontal fan rays and 0 vertical probe rays');
});

test('StreetAudio silences birds at 03:00 and during rain, drives procedural rain/wet-tyre/wind/Mi-2/rail layers, and caps voices', () => {
  // Pure predicate boundaries
  assert.equal(canPlayAmbientBird({ minuteOfDay: 3 * 60, rainIntensity: 0 }), false);   // 03:00 AM
  assert.equal(canPlayAmbientBird({ minuteOfDay: 22 * 60 + 15, rainIntensity: 0 }), false); // 22:15 PM
  assert.equal(canPlayAmbientBird({ minuteOfDay: 4 * 60 + 20, rainIntensity: 0 }), false);  // 04:20 AM
  assert.equal(canPlayAmbientBird({ minuteOfDay: 9 * 60, rainIntensity: 0.45 }), false);    // daytime rain
  assert.equal(canPlayAmbientBird({ minuteOfDay: 9 * 60, rainIntensity: 0, interior: true }), false);
  assert.equal(canPlayAmbientBird({ minuteOfDay: 9 * 60, rainIntensity: 0, altitudeAgl: 90 }), false);
  assert.equal(canPlayAmbientBird({ minuteOfDay: 9 * 60, rainIntensity: 0 }), true);

  const { context } = createMockAudioContext();
  const audio = new StreetAudio();
  audio.attachContextForTesting(context);
  assert.equal(audio.status, 'playing');

  // 1. 60 seconds outdoors at 03:00 AM -> ZERO bird calls
  for (let i = 0; i < 600; i++) {
    context.advance(0.1);
    audio.update(0.1, 0, 'asphalt', false, 0.2, undefined, 0, undefined, undefined, 0, {
      minuteOfDay: 180,
      rainIntensity: 0,
    });
  }
  assert.equal(audio.stats().birdCalls, 0, 'birds must stay silent at 03:00 AM');

  // 2. 60 seconds outdoors at 10:00 AM in heavy rain -> ZERO bird calls + active rain ambience
  for (let i = 0; i < 600; i++) {
    context.advance(0.1);
    audio.update(0.1, 0, 'asphalt', false, 0.3, undefined, 0, undefined, undefined, 0, {
      minuteOfDay: 600,
      rainIntensity: 0.9,
      wetness: 0.95,
      windSpeedMps: 9.2,
      windGustMps: 3.4,
    });
  }
  const outdoorRain = audio.stats();
  assert.equal(outdoorRain.birdCalls, 0, 'birds must stay silent in rain');
  assert.ok(outdoorRain.weather.rainGain > 0.1);
  assert.ok(outdoorRain.weather.windGain > 0.04);

  // 3. Inside moving car on wet road -> rain muffled (< outdoor) + wet-tyre road hiss active
  context.advance(0.1);
  audio.update(
    0.1,
    0,
    'asphalt',
    true,
    0.4,
    { speed: 22, rpm: 3100, gear: 3, engineLoad: 0.55, brake: 0, tireSlip: 0.05, surface: 'asphalt' },
    0,
    undefined,
    undefined,
    0,
    { minuteOfDay: 600, rainIntensity: 0.9, wetness: 0.95, windSpeedMps: 9.2, windGustMps: 3.4 },
  );
  const cabinRain = audio.stats();
  assert.ok(cabinRain.weather.rainGain < outdoorRain.weather.rainGain, 'rain must muffle inside vehicle cabin');
  assert.ok(cabinRain.weather.wetTyreGain > 0.07, 'wet-tyre road hiss must scale with speed x wetness');

  // 4. Mi-2 helicopter flight + regional train 25 m rail-joint rhythm, departure horn & crossing bell
  for (let i = 0; i < 40; i++) {
    context.advance(0.1);
    audio.update(0.1, 0, 'asphalt', true, 0, undefined, 0, undefined, undefined, 0, {
      minuteOfDay: 780,
      rainIntensity: 0,
      wetness: 0,
      windSpeedMps: 7,
      windGustMps: 2,
      altitudeAgl: 110,
      helicopter: {
        rpm: 0.98,
        collective: 0.45,
        running: true,
        occupied: true,
        velocityY: -3.2,
        speedMps: 28,
      },
      rail: {
        speedMps: 18,
        distanceM: 12,
        accelerationMps2: 0.5,
        horn: i === 0,
        crossingActive: true,
        crossingDistanceM: 18,
      },
    });
  }
  const activeTransport = audio.stats();
  assert.ok(activeTransport.helicopter.rotorGain > 0.12);
  assert.ok(activeTransport.helicopter.turbineGain > 0.015);
  assert.ok(activeTransport.railway.rollGain > 0.04);
  assert.ok(activeTransport.railway.jointHits >= 4, `expected >= 4 paired bogie rail-joint hits, got ${activeTransport.railway.jointHits}`);
  assert.equal(activeTransport.railway.horns, 1);
  assert.ok(activeTransport.railway.bells >= 2);
  assert.ok(activeTransport.activeTransientVoices <= MAX_PROCEDURAL_TRANSIENT_VOICES);

  // 5. Dry sunny morning outdoors -> birds DO chirp, and NaN/Infinity inputs never throw or exceed voice cap
  for (let i = 0; i < 450; i++) {
    context.advance(0.1);
    audio.update(
      0.1,
      4.5,
      'paving',
      false,
      NaN,
      { speed: Infinity, rpm: NaN, gear: 2, engineLoad: Infinity, brake: 1, tireSlip: NaN, surface: 'asphalt' },
      99,
      undefined,
      undefined,
      0,
      {
        minuteOfDay: 9 * 60,
        rainIntensity: 0,
        wetness: NaN,
        windSpeedMps: Infinity,
        helicopter: { rpm: NaN, collective: Infinity, distanceM: -5 },
        rail: { speedMps: 25, distanceM: 5, horn: true, crossingActive: true, crossingDistanceM: 5 },
      },
    );
    assert.ok(audio.stats().activeTransientVoices <= MAX_PROCEDURAL_TRANSIENT_VOICES);
  }
  assert.ok(audio.stats().birdCalls >= 1, 'birds must chirp on dry sunny daytime streets');

  audio.dispose();
});
