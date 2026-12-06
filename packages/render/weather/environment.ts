import type { RoadLightQueries } from './road-lighting';
import { createWindowLighting } from '../photo-window-lighting';
import * as T from 'three';
import { createGenericWindowLighting } from './generic-window-lighting';
import { defaultEnvironment, environmentQuality, normalizeEnvironment, smooth, solarPosition, weatherProfiles,
  wrapMinute, type EnvironmentSettings } from './environment-state';
import { createWeatherSky } from './sky';
import { createNightLights, type VehicleEffectPose } from './night-lights';
import { createWeatherParticles } from './particles';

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
  const photoLighting=createWindowLighting();
  const genericLighting=createGenericWindowLighting();
  const activeSun = new T.Vector3(), shadowFocus = new T.Vector3();
  const weather: { clouds: number; rain: number; haze: number } = { ...weatherProfiles.clear };
  const sky = createWeatherSky(scene), nightLights = createNightLights(scene,roadQueries), particles = createWeatherParticles(scene);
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
  let currentMapSize = 0, lastOutdoor = false, lastNight = 0, lastCloudStrength = 0;
  let lastLampMaterial = -1, lastRainMaterial = -1, lastDaylightMaterial = -1;
  const lastShadowFocus = new T.Vector3(NaN, NaN, NaN);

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
  }
  function draw(frame: Frame) {
    const dt = Number.isFinite(frame.dt) ? Math.max(0, Math.min(.25, frame.dt)) : 0;
    const targetWeather = weatherProfiles[settings.mode];
    const blend = 1 - Math.exp(-dt / 2.1);
    weather.clouds = mix(weather.clouds, targetWeather.clouds, blend);
    weather.rain = mix(weather.rain, targetWeather.rain, blend);
    weather.haze = mix(weather.haze, targetWeather.haze, blend);
    displayClock += dt;
    if (frame.advance && settings.running) {
      settings.minuteOfDay = wrapMinute(settings.minuteOfDay + frame.simulationDt * 1440 / dayLengthSeconds);
    }
    if (frame.advance) weatherClock += frame.simulationDt;
    const solar = solarPosition(settings.minuteOfDay);
    activeSun.set(solar.east, solar.up, solar.south);
    const daylight = smooth(-6.5, 14, solar.altitude);
    const darkness = 1 - smooth(-13, -3.5, solar.altitude);
    const twilit = (1 - smooth(.5, 17, solar.altitude)) * smooth(-12.7, -2.2, solar.altitude);
    const overcast = smooth(.50, .94, weather.clouds);
    const lampStrength = Math.max(1 - smooth(-6.5, 2.2, solar.altitude), weather.rain * .44);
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
    photoLighting.update(settings.minuteOfDay,outside,solar.altitude);
    genericLighting.update(settings.minuteOfDay,outside,solar.altitude);
    sky.draw(frame.camera, outside && !frame.survey, weatherClock);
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
    if (invalidated || Math.abs(weather.rain - lastRainMaterial) > 1e-4) {
      lastRainMaterial = weather.rain;
      for (const [material, dry] of wetSurfaces)
        material.color.copy(dry.color).multiplyScalar(1 - dry.amount * weather.rain);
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
    shadowFocus.set(Math.round(focus.x / 8) * 8, Math.round(focus.y / 8) * 8, Math.round(focus.z / 8) * 8);
    const focusMoved = !shadowFocus.equals(lastShadowFocus);
    if (sunActive && (updateNow || focusMoved || displayClock >= nextSun || sun.shadow.map === null)) {
      lastShadowFocus.copy(shadowFocus);
      const camera = sun.shadow.camera;
      const faceDepth = span * 1.9;
      Object.assign(camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: faceDepth * 2 });
      camera.updateProjectionMatrix();
      // Anchor the view volume to the observer. Hold light and shadow projection together between refreshes.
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
    const localLights = nightLights.update(frame.camera.position, frame.vehicles, dt,
      outside && !frame.survey && frame.altitude < 100 ? lampStrength : 0, settings.quality, updateNow, Math.min(1, weather.haze / .007), frame.canvasHeight,weather.rain);
    if (localLights) renderer.shadowMap.needsUpdate = true;
    particles.draw(frame.camera.position, frame.advance ? dt : 0, outside && !frame.survey && frame.altitude < 160,
      weather.rain, darkness, frame.canvasHeight, tier.rain, tier.wisps, frame.vehicles, nightLights.lights,nightLights.road.enabled);
    invalidated = false;
    lastOutdoor = outside;
  }

  return {
    get: () => ({ ...settings }), set, draw, registerOutdoorMaterial, registerOutdoorMaterials, registerEmissive,
    setRoadLightingPass:nightLights.road.setEnabled,
    setSouthernLamps:nightLights.setSouthernLamps,
    addLamp: nightLights.addLamp, setStreamedLamps: nightLights.setStreamedLamps,
    stats: () => {
      const budget = environmentQuality[settings.quality];
      const solar = solarPosition(settings.minuteOfDay);
      return {
        ...settings, solarAltitude: solar.altitude, solarAzimuth: solar.azimuth, cloudCover: weather.clouds,
        cloudOcclusionStrength: lastCloudStrength, cloudDrift: sky.uniforms.cloudDrift.value.toArray(), rainIntensity: weather.rain, nightLighting: lastNight,
        outdoor: lastOutdoor, sunShadowUpdates: sunUpdates, emissiveMaterials: emitters.size,
        budget: { ...budget }, photoLighting:photoLighting.stats(), genericLighting:genericLighting.stats(), localLights: nightLights.stats(), roadLighting:nightLights.road.stats(), ...particles.stats(),
      };
    },
  };
}
