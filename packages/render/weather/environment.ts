import type { RoadLightQueries } from './road-lighting';
import { createWindowLighting } from '../photo-window-lighting';
import * as T from 'three';
import { createGenericWindowLighting } from './generic-window-lighting';
import {
  defaultEnvironment,
  environmentQuality,
  normalizeEnvironment,
  smooth,
  snapShadowFocusToLightTexels,
  solarPosition,
  weatherProfiles,
  wrapMinute,
  type EnvironmentSettings,
} from './environment-state';
import { createWeatherSky } from './sky';
import { createNightLights, type VehicleEffectPose } from './night-lights';
import { createWeatherParticles, type RainCabinBounds } from './particles';
import {
  createClimateState,
  effectiveWindSpeed,
  stepClimateState,
  type ClimateState,
  type Season,
  type WindVector,
} from '../../simulation/climate-state';
import { computeHeadlampStrength, shouldHeadlightsBeOn } from '../../simulation/weather-coupling';

export { snapShadowFocusToLightTexels } from './environment-state';

export interface FoliageWindUniforms {
  /** Horizontal wind velocity vector (x, z) in m/s. */
  windVector: { value: T.Vector2 };
  /** Monotonic accumulated wind phase (radians) for smooth C1 tree/bush vertex sway. */
  windPhase: { value: number };
  /** Normalized crown sway amplitude in meters. */
  swayAmplitude: { value: number };
  /** Transient gust factor in [0, 1]. */
  gustStrength: { value: number };
}

/** Pure foliage sway sample for CPU or custom shader consumers. */
export function computeFoliageSwaySample(
  wind: WindVector,
  phase: number,
  worldX = 0,
  worldZ = 0,
  heightAboveRootM = 4,
): { dx: number; dz: number; amplitude: number } {
  const speed = effectiveWindSpeed(wind);
  if (speed < 1e-4 || heightAboveRootM <= 0) return { dx: 0, dz: 0, amplitude: 0 };
  const dirX = wind.x / speed;
  const dirZ = wind.z / speed;
  const heightWeight = Math.min(1.6, Math.pow(Math.max(0, heightAboveRootM) / 4, 1.35));
  const amplitude = Math.min(0.42, (0.014 * speed + 0.022 * wind.gustMps) * heightWeight);
  const spatial = worldX * 0.19 + worldZ * 0.23;
  const primary = 0.55 + 0.45 * Math.sin(phase + spatial);
  const cross = 0.28 * Math.cos(phase * 1.37 + spatial * 1.7);
  return {
    dx: (dirX * primary - dirZ * cross) * amplitude,
    dz: (dirZ * primary + dirX * cross) * amplitude,
    amplitude,
  };
}

const mix = T.MathUtils.lerp;
const dayLengthSeconds = 36 * 60;
const day = {
  zenith: new T.Color(0x5e9ed2), horizon: new T.Color(0xc6d9dd),
  light: new T.Color(0xf3eee5), dark: new T.Color(0x879dae),
};
const blueHour = {
  zenith: new T.Color(0x263c6b), horizon: new T.Color(0x7887a7),
  light: new T.Color(0x7584a9), dark: new T.Color(0x4c5676),
};
const night = {
  zenith: new T.Color(0x101a35), horizon: new T.Color(0x3e4f71),
  light: new T.Color(0x39476a), dark: new T.Color(0x273350),
};
const storm = {
  zenith: new T.Color(0x728496), horizon: new T.Color(0xaeb7bb),
  light: new T.Color(0x989eaa), dark: new T.Color(0x59697a),
};
const dawn = new T.Color(0xe6a3a3), sunset = new T.Color(0xf5935f);
const groundDay = new T.Color(0xb8a992), groundDusk = new T.Color(0x938f9b), groundNight = new T.Color(0x676c7d);
const warmSun = new T.Color(0xffa870), daylightSun = new T.Color(0xffe8cb);
const dayAmbient = new T.Color(0xe5f2ff), nightAmbient = new T.Color(0xa7b8df);
const undergroundDirection = new T.Vector3(-.58, .74, -.33);

export function createEnvironment(scene: T.Scene, renderer: T.WebGLRenderer, roadQueries?: RoadLightQueries) {
  let settings = { ...defaultEnvironment };
  let climate: ClimateState = createClimateState({
    season: 'summer',
    minuteOfDay: settings.minuteOfDay,
    mode: settings.mode,
    wetness: 0,
  });
  const foliageWind: FoliageWindUniforms = {
    windVector: { value: new T.Vector2(climate.windVector.x, climate.windVector.z) },
    windPhase: { value: 0 },
    swayAmplitude: { value: 0.045 },
    gustStrength: { value: 0 },
  };
  const foliagePatched = new WeakSet<T.Material>();
  const cloudDriftAccum = { x: 0, z: 0 };

  const photoLighting = createWindowLighting();
  const genericLighting = createGenericWindowLighting();
  const activeSun = new T.Vector3(), shadowFocus = new T.Vector3();
  const weather: { clouds: number; rain: number; haze: number } = { ...weatherProfiles.clear };
  const sky = createWeatherSky(scene), nightLights = createNightLights(scene, roadQueries), particles = createWeatherParticles(scene);
  const ambient = new T.HemisphereLight(dayAmbient, groundDay, 1.65);
  ambient.name = 'Sky and reflected ground light';
  const sun = new T.DirectionalLight(daylightSun, 2.05);
  sun.name = 'Solar directional shadow';
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  sun.shadow.bias = -.00045;
  sun.shadow.normalBias = .06;
  sun.shadow.intensity = .88;
  scene.add(ambient, sun, sun.target);
  const fog = new T.FogExp2(day.horizon, weather.haze);
  const flightFog = new T.FogExp2(fog.color, fog.density);
  const emitters = new Map<T.MeshStandardMaterial | T.MeshLambertMaterial, { base: number; peak: number }>();
  const nightTints = new Map<T.MeshBasicMaterial, T.Color>();
  const nightTint = new T.Color();
  const wetSurfaces = new Map<T.MeshLambertMaterial | T.MeshStandardMaterial, { color: T.Color; amount: number }>();
  let invalidated = true, weatherClock = 0, displayClock = 0, nextSun = 0, sunUpdates = 0;
  let currentMapSize = 0, lastOutdoor = false, lastNight = 0, lastHeadlampStrength = 0, lastCloudStrength = 0;
  let lastLampMaterial = -1, lastWetMaterial = -1, lastDaylightMaterial = -1;
  const lastRenderedFocus = new T.Vector3(NaN, NaN, NaN);

  const defaultCeilingQuery = roadQueries?.ray
    ? (x: number, z: number, refY: number): number | null => {
        const probeRange = 26;
        const originY = refY + 0.25;
        const hit = roadQueries.ray({ x, y: originY, z }, { x: 0, y: 1, z: 0 }, probeRange);
        return hit < probeRange - 0.35 ? originY + hit : null;
      }
    : undefined;

  function syncFoliageUniforms(dt: number) {
    const w = climate.windVector;
    const speed = effectiveWindSpeed(w);
    foliageWind.windVector.value.set(w.x, w.z);
    foliageWind.windPhase.value = (foliageWind.windPhase.value + dt * (1.25 + 0.22 * speed)) % (Math.PI * 2000);
    foliageWind.swayAmplitude.value = Math.min(0.42, 0.012 * speed + 0.02 * w.gustMps);
    foliageWind.gustStrength.value = Math.min(1, w.gustMps / 6);
  }

  function registerFoliageMaterial(material: T.Material, swayScale = 1) {
    if (foliagePatched.has(material)) return;
    foliagePatched.add(material);
    const prior = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '|foliage-wind-v1-' + swayScale.toFixed(2);
    material.onBeforeCompile = function (shader, webglRenderer) {
      prior.call(this, shader, webglRenderer);
      Object.assign(shader.uniforms, {
        foliageWindVec: foliageWind.windVector,
        foliageWindPhase: foliageWind.windPhase,
        foliageSwayAmp: foliageWind.swayAmplitude,
      });
      shader.vertexShader =
        'uniform vec2 foliageWindVec;\nuniform float foliageWindPhase, foliageSwayAmp;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float crownHeight = clamp(transformed.y * 0.22, 0.0, 1.45);
          if (crownHeight > 0.02 && foliageSwayAmp > 0.0005) {
            float windMag = max(0.01, length(foliageWindVec));
            vec2 windDir = foliageWindVec / windMag;
            float spatialPhase = position.x * 0.37 + position.z * 0.41;
            float primarySway = 0.52 + 0.48 * sin(foliageWindPhase + spatialPhase);
            float lateralFlutter = 0.26 * cos(foliageWindPhase * 1.41 + spatialPhase * 1.9);
            vec2 offsetXZ = (windDir * primarySway + vec2(-windDir.y, windDir.x) * lateralFlutter)
              * (foliageSwayAmp * ${swayScale.toFixed(3)} * crownHeight * crownHeight);
            transformed.x += offsetXZ.x;
            transformed.z += offsetXZ.y;
          }`,
        );
    };
    material.needsUpdate = true;
  }

  function registerEmissive(material: T.MeshStandardMaterial | T.MeshLambertMaterial, intensity: number) {
    emitters.set(material, { base: emitters.get(material)?.base ?? material.emissiveIntensity, peak: intensity });
  }

  function registerOutdoorMaterials(root: T.Object3D) {
    root.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) registerOutdoorMaterial(material);
    });
  }

  function registerOutdoorMaterial(material: T.Material) {
    sky.cloudShadows(material);
    nightLights.road.register(material);
    photoLighting.register(material);
    genericLighting.register(material);
    if (material.userData?.foliageSway) {
      const scale = typeof material.userData.foliageSway === 'number' ? material.userData.foliageSway : 1;
      registerFoliageMaterial(material, scale);
    }
    if (material instanceof T.MeshBasicMaterial && material.userData.nightTint && !nightTints.has(material))
      nightTints.set(material, material.color.clone());
    if (!(material instanceof T.MeshStandardMaterial || material instanceof T.MeshLambertMaterial)) return;
    if (typeof material.userData.nightEmission === 'number')
      registerEmissive(material, material.userData.nightEmission);
    if (typeof material.userData.wetDarkening === 'number' && !wetSurfaces.has(material))
      wetSurfaces.set(material, { color: material.color.clone(), amount: material.userData.wetDarkening });
  }

  function set(patch: Partial<EnvironmentSettings>, options?: { immediate?: boolean }) {
    const before = settings;
    settings = normalizeEnvironment({ ...settings, ...patch });
    invalidated ||= settings.minuteOfDay !== before.minuteOfDay || settings.quality !== before.quality || !!options?.immediate;
    if (options?.immediate) Object.assign(weather, weatherProfiles[settings.mode]);
    climate = stepClimateState(climate, 0, {
      mode: settings.mode,
      minuteOfDay: settings.minuteOfDay,
      immediate: options?.immediate,
    });
    syncFoliageUniforms(0);
  }

  function setSeason(season: Season, options?: { dayOfYear?: number; immediate?: boolean }) {
    climate = stepClimateState(climate, 0, {
      season,
      dayOfYear: options?.dayOfYear,
      mode: settings.mode,
      minuteOfDay: settings.minuteOfDay,
      immediate: options?.immediate,
    });
    invalidated = true;
    syncFoliageUniforms(0);
  }

  interface Frame {
    camera: T.Camera;
    focus: { x: number; y: number; z: number };
    dt: number;
    simulationDt: number;
    outdoor: boolean;
    advance: boolean;
    survey: boolean;
    altitude: number;
    fogRange?: number;
    canvasHeight: number;
    vehicles: readonly VehicleEffectPose[];
    cabinBounds?: RainCabinBounds | null;
    ceilingHeight?: (x: number, z: number, referenceY: number) => number | null | undefined;
    isRainOccluded?: (x: number, y: number, z: number) => boolean;
  }

  function draw(frame: Frame) {
    const dt = Number.isFinite(frame.dt) ? Math.max(0, Math.min(.25, frame.dt)) : 0;
    const simDt = Number.isFinite(frame.simulationDt) ? Math.max(0, frame.simulationDt) : dt;
    const targetWeather = weatherProfiles[settings.mode];
    const blend = 1 - Math.exp(-dt / 2.1);
    weather.clouds = mix(weather.clouds, targetWeather.clouds, blend);
    weather.rain = mix(weather.rain, targetWeather.rain, blend);
    weather.haze = mix(weather.haze, targetWeather.haze, blend);
    displayClock += dt;
    if (frame.advance && settings.running) {
      settings.minuteOfDay = wrapMinute(settings.minuteOfDay + simDt * 1440 / dayLengthSeconds);
    }
    const climateDt = frame.advance ? (simDt > 0 ? simDt : dt) : 0;
    if (frame.advance) {
      weatherClock += simDt;
      cloudDriftAccum.x += climate.windVector.x * 2.15 * climateDt;
      cloudDriftAccum.z += climate.windVector.z * 2.15 * climateDt;
    }
    climate = stepClimateState(climate, climateDt, {
      mode: settings.mode,
      minuteOfDay: settings.minuteOfDay,
    });
    syncFoliageUniforms(frame.advance ? dt : 0);

    const solar = solarPosition(settings.minuteOfDay, climate.dayOfYear);
    activeSun.set(solar.east, solar.up, solar.south);
    const daylight = smooth(-6.5, 14, solar.altitude);
    const darkness = 1 - smooth(-13, -3.5, solar.altitude);
    const twilit = (1 - smooth(.5, 17, solar.altitude)) * smooth(-12.7, -2.2, solar.altitude);
    const overcast = smooth(.50, .94, weather.clouds);
    const lampStrength = Math.max(1 - smooth(-6.5, 2.2, solar.altitude), weather.rain * .44);
    const headlampStrength = computeHeadlampStrength(settings.minuteOfDay, settings.mode, {
      dayOfYear: climate.dayOfYear,
      rainIntensity: weather.rain,
      hazeDensity: weather.haze,
    });
    lastHeadlampStrength = headlampStrength;
    const surfaceWetness = Math.max(weather.rain, climate.wetness);

    const { uniforms } = sky;
    uniforms.sunVector.value.copy(activeSun);
    uniforms.cloudCover.value = weather.clouds;
    lastCloudStrength = frame.outdoor ? mix(.53, .88, overcast) : 0;
    sky.cloudStrength.value = lastCloudStrength;
    uniforms.dusk.value = twilit * (1 - overcast * .65);
    uniforms.night.value = darkness;
    uniforms.rain.value = weather.rain;
    uniforms.zenith.value.copy(blueHour.zenith).lerp(day.zenith, daylight).lerp(night.zenith, darkness)
      .lerp(storm.zenith, overcast * .63 * (1 - darkness));
    uniforms.horizon.value.copy(blueHour.horizon).lerp(day.horizon, daylight).lerp(night.horizon, darkness)
      .lerp(storm.horizon, overcast * .74 * (1 - darkness));
    uniforms.cloudLight.value.copy(blueHour.light).lerp(day.light, daylight).lerp(night.light, darkness)
      .lerp(storm.light, overcast * (1 - darkness));
    uniforms.cloudDark.value.copy(blueHour.dark).lerp(day.dark, daylight).lerp(night.dark, darkness)
      .lerp(storm.dark, overcast * (1 - darkness));
    uniforms.twilight.value.copy(solar.east > 0 ? dawn : sunset);
    uniforms.sunColor.value.copy(warmSun).lerp(daylightSun, smooth(3, 34, solar.altitude));
    const outside = frame.outdoor;
    photoLighting.update(settings.minuteOfDay, outside, solar.altitude);
    genericLighting.update(settings.minuteOfDay, outside, solar.altitude);
    sky.draw(frame.camera, outside && !frame.survey, weatherClock, cloudDriftAccum);
    if (outside && !frame.survey) scene.background = null;
    fog.color.copy(uniforms.horizon.value).lerp(uniforms.twilight.value, uniforms.dusk.value * .26);
    fog.density = weather.haze * mix(1, 1.22, darkness);
    flightFog.color.copy(fog.color);
    flightFog.density = fog.density * 1400 / Math.max(1400, frame.fogRange ?? 1400);
    scene.fog = !outside || frame.survey ? null : frame.fogRange ? flightFog : fog;

    ambient.color.copy(dayAmbient).lerp(nightAmbient, outside ? darkness : .12);
    ambient.groundColor.copy(groundDay).lerp(groundDusk, outside ? twilit * .55 : .32)
      .lerp(groundNight, outside ? darkness : .28);
    ambient.intensity = outside ? mix(.91, 1.61, daylight) * mix(1, .82, overcast) : 1.65;
    sun.color.copy(uniforms.sunColor.value);
    sun.intensity = outside ? 2.15 * smooth(-.6, 15, solar.altitude) * mix(1, .55, overcast) : 1.0;
    const targetLamp = outside ? lampStrength : 0;
    if (invalidated || Math.abs(targetLamp - lastLampMaterial) > 1e-4) {
      lastLampMaterial = targetLamp;
      for (const [material, { base, peak }] of emitters)
        material.emissiveIntensity = outside ? mix(base, peak, lampStrength) : base;
    }
    if (invalidated || Math.abs(surfaceWetness - lastWetMaterial) > 1e-4) {
      lastWetMaterial = surfaceWetness;
      for (const [material, dry] of wetSurfaces)
        material.color.copy(dry.color).multiplyScalar(1 - dry.amount * surfaceWetness);
    }
    if (invalidated || Math.abs(daylight - lastDaylightMaterial) > 1e-4) {
      lastDaylightMaterial = daylight;
      nightTint.setRGB(mix(.18, 1, daylight), mix(.24, 1, daylight), mix(.37, 1, daylight));
      for (const [material, color] of nightTints) material.color.copy(color).multiply(nightTint);
    }
    lastNight = targetLamp;

    const tier = environmentQuality[settings.quality];
    const outdoorChanged = lastOutdoor !== outside;
    const updateNow = invalidated || outdoorChanged;
    const sunActive = outside && !frame.survey && sun.intensity > .015 && frame.altitude < 230;
    if (currentMapSize !== tier.sunMap) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.setScalar(tier.sunMap);
      currentMapSize = tier.sunMap;
    }
    const focus = frame.focus;
    const span = settings.quality === 'low' ? 95 : settings.quality === 'medium' ? 128 : 168;
    const snapped = snapShadowFocusToLightTexels(focus, activeSun, span, tier.sunMap);
    shadowFocus.set(snapped.x, snapped.y, snapped.z);
    // Prevent high-speed frustum lag (>6 m) while respecting tier.sunHz during normal walking/stationary frames.
    const maxLag = Math.max(6, span * 0.05);
    const focusMoved = !Number.isFinite(lastRenderedFocus.x) ||
      shadowFocus.distanceToSquared(lastRenderedFocus) >= maxLag * maxLag;
    if (sunActive && (updateNow || focusMoved || displayClock >= nextSun || sun.shadow.map === null)) {
      lastRenderedFocus.copy(shadowFocus);
      const camera = sun.shadow.camera;
      const faceDepth = span * 1.9;
      Object.assign(camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: faceDepth * 2 });
      camera.updateProjectionMatrix();
      // Anchor the orthographic frustum to exact light-space texel increments to eliminate shadow swimming.
      sun.target.position.copy(shadowFocus);
      sun.position.copy(shadowFocus).addScaledVector(activeSun, faceDepth);
      sun.shadow.needsUpdate = renderer.shadowMap.needsUpdate = true;
      sunUpdates++;
      nextSun = displayClock + 1 / tier.sunHz;
    } else if (!sunActive) {
      sun.target.position.copy(shadowFocus);
      sun.position.copy(shadowFocus).addScaledVector(outside ? activeSun : undergroundDirection, 180);
    }
    sun.shadow.intensity = sunActive ? mix(.86, .55, overcast) : 0;
    // A cached shadow keeps the directional shader layout stable as the clock crosses twilight.
    sun.castShadow = sun.shadow.map !== null || sunActive;
    const activeLightWindow = outside && !frame.survey && frame.altitude < 100;
    const localLights = nightLights.update(
      frame.camera.position,
      frame.vehicles,
      dt,
      activeLightWindow ? lampStrength : 0,
      settings.quality,
      updateNow,
      Math.min(1, weather.haze / .007),
      frame.canvasHeight,
      surfaceWetness,
      activeLightWindow ? Math.max(lampStrength, headlampStrength) : 0,
    );
    if (localLights) renderer.shadowMap.needsUpdate = true;
    particles.draw(
      frame.camera.position,
      frame.advance ? dt : 0,
      outside && !frame.survey && frame.altitude < 160,
      weather.rain,
      darkness,
      frame.canvasHeight,
      tier.rain,
      tier.wisps,
      frame.vehicles,
      nightLights.lights,
      nightLights.road.enabled,
      {
        wetness: surfaceWetness,
        wind: climate.windVector,
        cabinBounds: frame.cabinBounds,
        ceilingHeight: frame.ceilingHeight ?? (weather.rain > 0.015 ? defaultCeilingQuery : undefined),
        isRainOccluded: frame.isRainOccluded,
      },
    );
    invalidated = false;
    lastOutdoor = outside;
  }

  return {
    get: () => ({ ...settings }),
    getClimate: (): ClimateState => ({ ...climate, windVector: { ...climate.windVector } }),
    foliageWind,
    set,
    setSeason,
    draw,
    registerOutdoorMaterial,
    registerOutdoorMaterials,
    registerFoliageMaterial,
    registerEmissive,
    setRoadLightingPass: nightLights.road.setEnabled,
    setSouthernLamps: nightLights.setSouthernLamps,
    addLamp: nightLights.addLamp,
    setStreamedLamps: nightLights.setStreamedLamps,
    stats: () => {
      const budget = environmentQuality[settings.quality];
      const solar = solarPosition(settings.minuteOfDay, climate.dayOfYear);
      return {
        ...settings,
        season: climate.season,
        dayOfYear: climate.dayOfYear,
        temperatureC: climate.temperatureC,
        wetness: climate.wetness,
        surfaceGripFactor: climate.surfaceGripFactor,
        windVector: { ...climate.windVector },
        foliageSwayPhase: foliageWind.windPhase.value,
        foliageSwayAmplitude: foliageWind.swayAmplitude.value,
        headlightsActive: shouldHeadlightsBeOn(settings.minuteOfDay, settings.mode, {
          dayOfYear: climate.dayOfYear,
          rainIntensity: weather.rain,
          hazeDensity: weather.haze,
        }),
        headlampStrength: lastHeadlampStrength,
        solarAltitude: solar.altitude,
        solarAzimuth: solar.azimuth,
        cloudCover: weather.clouds,
        cloudOcclusionStrength: lastCloudStrength,
        cloudDrift: sky.uniforms.cloudDrift.value.toArray(),
        rainIntensity: weather.rain,
        nightLighting: lastNight,
        outdoor: lastOutdoor,
        sunShadowUpdates: sunUpdates,
        emissiveMaterials: emitters.size,
        budget: { ...budget },
        photoLighting: photoLighting.stats(),
        genericLighting: genericLighting.stats(),
        localLights: nightLights.stats(),
        roadLighting: nightLights.road.stats(),
        ...particles.stats(),
        ...particles.maskStats(),
      };
    },
  };
}
