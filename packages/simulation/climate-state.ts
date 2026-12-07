export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type ClimateWeatherMode = 'clear' | 'cloudy' | 'rain' | 'fog';
export type PrecipitationKind = 'none' | 'rain' | 'sleet' | 'snow';

export interface WindVector {
  /** Instantaneous east-west wind velocity component in m/s (+X = east). */
  x: number;
  /** Instantaneous north-south wind velocity component in m/s (+Z = south, -Z = north). */
  z: number;
  /** Sustained 10 m AGL reference wind speed in m/s (excluding transient gusts). */
  speedMps: number;
  /** Deterministic transient gust increment in m/s (>= 0). */
  gustMps: number;
}

export interface ClimateState {
  season: Season;
  /** Ordinal day of year in [1, 365]. Summer MVP defaults to 196 (15 July). */
  dayOfYear: number;
  /** Local Novosibirsk civil time (UTC+7) in minutes [0, 1440). */
  minuteOfDay: number;
  mode: ClimateWeatherMode;
  /** Smoothed active precipitation intensity in [0, 1]. */
  rainIntensity: number;
  /** Smoothed fractional cloud cover in [0, 1]. */
  cloudCover: number;
  /** Exponential aerial haze density. */
  hazeDensity: number;
  /** Road/surface water film thickness factor in [0, 1] with wet-up/dry-out hysteresis. */
  wetness: number;
  /** Ground snow accumulation factor in [0, 1] (0 in summer MVP). */
  snowCover: number;
  /** Road black-ice / compacted ice factor in [0, 1] (0 in summer MVP). */
  roadIce: number;
  /** Ambient 2 m air temperature in degrees Celsius. */
  temperatureC: number;
  precipitationKind: PrecipitationKind;
  windVector: WindVector;
  /** Master tyre/surface traction scalar: 1.0 dry -> ~0.72 wet -> ~0.38 snow -> ~0.18 ice. */
  surfaceGripFactor: number;
  /** Deterministic elapsed climate simulation time in seconds. */
  clockSeconds: number;
}

export interface ClimateSnapshot {
  version: 1;
  season: Season;
  dayOfYear: number;
  minuteOfDay: number;
  mode: ClimateWeatherMode;
  rainIntensity: number;
  cloudCover: number;
  hazeDensity: number;
  wetness: number;
  snowCover: number;
  roadIce: number;
  clockSeconds: number;
}

export interface SeasonProfile {
  readonly dayOfYear: number;
  readonly minTempC: number;
  readonly maxTempC: number;
  readonly defaultSnowCover: number;
  readonly defaultRoadIce: number;
  /** Wind direction angle in radians (0 = +X east, +pi/2 = +Z south). */
  readonly windAzimuthRad: number;
  readonly windScale: number;
}

const DAY_MINUTES = 24 * 60;
const DEFAULT_DAY_LENGTH_SECONDS = 36 * 60;
/** Prevailing WSW -> ENE Novosibirsk airflow matching sky cloud advection atan2(3.9, 11.3). */
const PREVAILING_AZIMUTH_RAD = Math.atan2(3.9, 11.3);

export const SEASON_PROFILES: Readonly<Record<Season, SeasonProfile>> = {
  spring: {
    dayOfYear: 115, // 25 April
    minTempC: 1.5,
    maxTempC: 11.5,
    defaultSnowCover: 0.06,
    defaultRoadIce: 0.02,
    windAzimuthRad: PREVAILING_AZIMUTH_RAD + 0.14,
    windScale: 1.12,
  },
  summer: {
    dayOfYear: 196, // 15 July (MVP baseline)
    minTempC: 14.0,
    maxTempC: 24.5,
    defaultSnowCover: 0,
    defaultRoadIce: 0,
    windAzimuthRad: PREVAILING_AZIMUTH_RAD,
    windScale: 1.0,
  },
  autumn: {
    dayOfYear: 283, // 10 October
    minTempC: -0.5,
    maxTempC: 7.5,
    defaultSnowCover: 0,
    defaultRoadIce: 0,
    windAzimuthRad: PREVAILING_AZIMUTH_RAD - 0.18,
    windScale: 1.18,
  },
  winter: {
    dayOfYear: 15, // 15 January
    minTempC: -23.0,
    maxTempC: -14.0,
    defaultSnowCover: 0.85,
    defaultRoadIce: 0.32,
    windAzimuthRad: PREVAILING_AZIMUTH_RAD + 0.28,
    windScale: 1.08,
  },
};

export const CLIMATE_WEATHER_TARGETS: Readonly<Record<ClimateWeatherMode, {
  clouds: number;
  rain: number;
  haze: number;
  baseWindMps: number;
  gustAmplitudeMps: number;
}>> = {
  clear:  { clouds: 0.29, rain: 0, haze: 0.00145, baseWindMps: 3.1, gustAmplitudeMps: 1.1 },
  cloudy: { clouds: 0.67, rain: 0, haze: 0.0021,  baseWindMps: 5.2, gustAmplitudeMps: 2.0 },
  rain:   { clouds: 0.91, rain: 1, haze: 0.0043,  baseWindMps: 8.4, gustAmplitudeMps: 3.8 },
  fog:    { clouds: 0.53, rain: 0, haze: 0.0095,  baseWindMps: 1.6, gustAmplitudeMps: 0.55 },
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function wrapMinute(minute: number): number {
  if (!Number.isFinite(minute)) return 720;
  return ((minute % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

function clampDayOfYear(day: number, fallback = 196): number {
  if (!Number.isFinite(day)) return fallback;
  const rounded = Math.round(day);
  return Math.max(1, Math.min(365, ((rounded - 1) % 365 + 365) % 365 + 1));
}

export function isSeason(value: unknown): value is Season {
  return value === 'spring' || value === 'summer' || value === 'autumn' || value === 'winter';
}

export function isClimateWeatherMode(value: unknown): value is ClimateWeatherMode {
  return value === 'clear' || value === 'cloudy' || value === 'rain' || value === 'fog';
}

export function seasonFromDayOfYear(dayOfYear: number): Season {
  const day = clampDayOfYear(dayOfYear);
  if (day >= 79 && day < 152) return 'spring';   // ~20 Mar .. 31 May
  if (day >= 152 && day < 244) return 'summer';  // 1 Jun .. 31 Aug
  if (day >= 244 && day < 319) return 'autumn';  // 1 Sep .. 14 Nov (Siberian winter onset)
  return 'winter';
}

/**
 * Pure traction curve mapping surface water film, snow pack, and black ice to a [0.15, 1.0] scalar.
 * - Dry summer road (0, 0, 0) -> 1.00
 * - Saturated wet road (1, 0, 0) -> 0.72
 * - Compacted snow (0, 1, 0) -> 0.38
 * - Glazed black ice (0, *, 1) -> 0.18
 */
export function computeSurfaceGripFactor(wetness: number, snowCover = 0, roadIce = 0): number {
  const wet = clamp(wetness, 0, 1);
  const snow = clamp(snowCover, 0, 1);
  const ice = clamp(roadIce, 0, 1);
  const wetGrip = 1 - 0.28 * Math.pow(wet, 0.85);
  const snowGrip = wetGrip + (0.38 - wetGrip) * Math.pow(snow, 0.9);
  const iceGrip = snowGrip + (0.18 - snowGrip) * Math.pow(ice, 0.85);
  return clamp(Number(iceGrip.toFixed(6)), 0.15, 1.0);
}

/**
 * Computes a deterministic, C1-continuous wind & gust vector from weather mode, season, and simulation clock.
 */
export function computeWindVector(
  mode: ClimateWeatherMode,
  season: Season,
  clockSeconds: number,
  rainIntensity = CLIMATE_WEATHER_TARGETS[mode].rain,
): WindVector {
  const profile = SEASON_PROFILES[season];
  const target = CLIMATE_WEATHER_TARGETS[mode];
  const t = Number.isFinite(clockSeconds) ? Math.max(0, clockSeconds) : 0;

  // Blend base wind smoothly with active rain front strength.
  const stormBoost = clamp(rainIntensity, 0, 1) * 1.4;
  const speedMps = Math.max(0.2, (target.baseWindMps + stormBoost * 0.5) * profile.windScale);

  // Sum of three incommensurate low-frequency harmonics produces natural non-repeating Siberian gusts.
  const waveA = 0.5 + 0.5 * Math.sin(t * 0.23 + 0.4);
  const waveB = 0.5 + 0.5 * Math.sin(t * 0.61 + 1.7);
  const waveC = 0.5 + 0.5 * Math.sin(t * 1.13 + 2.9);
  const gustEnvelope = Math.pow(0.45 * waveA + 0.35 * waveB + 0.20 * waveC, 1.6);
  const gustMps = Math.max(0, (target.gustAmplitudeMps + stormBoost * 0.45) * profile.windScale * gustEnvelope);

  // Subtle directional veer (+/- 7 deg) during passing gusts.
  const veerRad = 0.12 * Math.sin(t * 0.17 + 0.9) * (0.4 + 0.6 * gustEnvelope);
  const azimuth = profile.windAzimuthRad + veerRad;
  const effectiveSpeed = speedMps + gustMps;

  return {
    x: Math.cos(azimuth) * effectiveSpeed,
    z: Math.sin(azimuth) * effectiveSpeed,
    speedMps,
    gustMps,
  };
}

export function effectiveWindSpeed(wind: Pick<WindVector, 'x' | 'z'>): number {
  return Math.hypot(wind.x, wind.z);
}

export function computeAmbientTemperatureC(
  season: Season,
  minuteOfDay: number,
  cloudCover: number,
  rainIntensity: number,
): number {
  const profile = SEASON_PROFILES[season];
  const minute = wrapMinute(minuteOfDay);
  // Minimum temperature near 04:30 (270 min), peak solar thermal lag near 15:30 (930 min).
  const diurnalPhase = ((minute - 930) / DAY_MINUTES) * 2 * Math.PI;
  const diurnalUnit = 0.5 + 0.5 * Math.cos(diurnalPhase);
  const mean = 0.5 * (profile.minTempC + profile.maxTempC);
  const halfSwing = 0.5 * (profile.maxTempC - profile.minTempC) * (1 - 0.42 * clamp(cloudCover, 0, 1));
  const evaporativeCooling = 3.2 * clamp(rainIntensity, 0, 1) * (season === 'winter' ? 0.15 : 1.0);
  return Number((mean + (diurnalUnit * 2 - 1) * halfSwing - evaporativeCooling).toFixed(2));
}

export function resolvePrecipitationKind(intensity: number, temperatureC: number): PrecipitationKind {
  if (!Number.isFinite(intensity) || intensity < 0.02) return 'none';
  if (temperatureC <= -0.5) return 'snow';
  if (temperatureC <= 1.8) return 'sleet';
  return 'rain';
}

export interface CreateClimateOptions {
  season?: Season;
  dayOfYear?: number;
  minuteOfDay?: number;
  mode?: ClimateWeatherMode;
  rainIntensity?: number;
  cloudCover?: number;
  hazeDensity?: number;
  wetness?: number;
  snowCover?: number;
  roadIce?: number;
  clockSeconds?: number;
}

export function createClimateState(options: CreateClimateOptions = {}): ClimateState {
  const season: Season = isSeason(options.season)
    ? options.season
    : options.dayOfYear !== undefined
      ? seasonFromDayOfYear(options.dayOfYear)
      : 'summer';
  const profile = SEASON_PROFILES[season];
  const dayOfYear = options.dayOfYear !== undefined ? clampDayOfYear(options.dayOfYear, profile.dayOfYear) : profile.dayOfYear;
  const minuteOfDay = wrapMinute(options.minuteOfDay ?? 720);
  const mode: ClimateWeatherMode = isClimateWeatherMode(options.mode) ? options.mode : 'clear';
  const target = CLIMATE_WEATHER_TARGETS[mode];
  const rainIntensity = clamp(options.rainIntensity ?? target.rain, 0, 1);
  const cloudCover = clamp(options.cloudCover ?? target.clouds, 0, 1);
  const hazeDensity = Math.max(0, Number.isFinite(options.hazeDensity) ? options.hazeDensity! : target.haze);
  const clockSeconds = Math.max(0, Number.isFinite(options.clockSeconds) ? options.clockSeconds! : 0);
  const temperatureC = computeAmbientTemperatureC(season, minuteOfDay, cloudCover, rainIntensity);
  const precipitationKind = resolvePrecipitationKind(rainIntensity, temperatureC);
  const wetness = clamp(
    options.wetness ?? (precipitationKind === 'rain' || precipitationKind === 'sleet' ? rainIntensity : 0),
    0,
    1,
  );
  const snowCover = clamp(options.snowCover ?? profile.defaultSnowCover, 0, 1);
  const roadIce = clamp(options.roadIce ?? profile.defaultRoadIce, 0, 1);
  const windVector = computeWindVector(mode, season, clockSeconds, rainIntensity);
  const surfaceGripFactor = computeSurfaceGripFactor(wetness, snowCover, roadIce);

  return {
    season,
    dayOfYear,
    minuteOfDay,
    mode,
    rainIntensity,
    cloudCover,
    hazeDensity,
    wetness,
    snowCover,
    roadIce,
    temperatureC,
    precipitationKind,
    windVector,
    surfaceGripFactor,
    clockSeconds,
  };
}

export interface StepClimateOptions {
  mode?: ClimateWeatherMode;
  minuteOfDay?: number;
  season?: Season;
  dayOfYear?: number;
  /** Advance internal time-of-day clock when minuteOfDay is not externally pinned (default false). */
  advanceDayClock?: boolean;
  /** Gameplay seconds per 24-hour day when advanceDayClock is true (defaults to 2160 s = 36 min). */
  dayLengthSeconds?: number;
  /** Snap weather channels immediately without exponential transition (e.g. on preset load). */
  immediate?: boolean;
}

/**
 * Pure, deterministic fixed/variable-step integrator for Novosibirsk climate & road surface state.
 * - Accumulates road `wetness` quickly during rainfall (tau ~ 24 s)
 * - Evaporates `wetness` gradually after rain stops (tau ~ 180-280 s depending on warmth, wind & fog)
 */
export function stepClimateState(
  previous: ClimateState,
  dtSeconds: number,
  options: StepClimateOptions = {},
): ClimateState {
  const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(3600, dtSeconds)) : 0;
  const season: Season = isSeason(options.season)
    ? options.season
    : options.dayOfYear !== undefined
      ? seasonFromDayOfYear(options.dayOfYear)
      : previous.season;
  const dayOfYear = options.dayOfYear !== undefined
    ? clampDayOfYear(options.dayOfYear, SEASON_PROFILES[season].dayOfYear)
    : options.season && options.season !== previous.season
      ? SEASON_PROFILES[season].dayOfYear
      : previous.dayOfYear;
  const mode: ClimateWeatherMode = isClimateWeatherMode(options.mode) ? options.mode : previous.mode;
  const dayLength = Math.max(60, options.dayLengthSeconds ?? DEFAULT_DAY_LENGTH_SECONDS);
  const minuteOfDay = options.minuteOfDay !== undefined
    ? wrapMinute(options.minuteOfDay)
    : options.advanceDayClock
      ? wrapMinute(previous.minuteOfDay + (dt * DAY_MINUTES) / dayLength)
      : previous.minuteOfDay;

  const target = CLIMATE_WEATHER_TARGETS[mode];
  const weatherBlend = options.immediate ? 1 : 1 - Math.exp(-dt / 2.1);
  const cloudCover = clamp(previous.cloudCover + (target.clouds - previous.cloudCover) * weatherBlend, 0, 1);
  const rainIntensity = clamp(previous.rainIntensity + (target.rain - previous.rainIntensity) * weatherBlend, 0, 1);
  const hazeDensity = Math.max(0, previous.hazeDensity + (target.haze - previous.hazeDensity) * weatherBlend);
  const clockSeconds = previous.clockSeconds + dt;

  const temperatureC = computeAmbientTemperatureC(season, minuteOfDay, cloudCover, rainIntensity);
  const precipitationKind = resolvePrecipitationKind(rainIntensity, temperatureC);
  const windVector = computeWindVector(mode, season, clockSeconds, rainIntensity);
  const windSpeed = effectiveWindSpeed(windVector);

  // Surface wetness accumulation & drying hysteresis:
  let wetness = previous.wetness;
  const liquidRain = precipitationKind === 'rain' ? rainIntensity : precipitationKind === 'sleet' ? rainIntensity * 0.65 : 0;
  if (options.immediate) {
    wetness = clamp(liquidRain, 0, 1);
  } else if (liquidRain > 0.02 && liquidRain >= wetness) {
    const wetTarget = clamp(liquidRain * 1.04, 0, 1);
    const tauWet = 24 / (0.45 + 0.55 * liquidRain);
    wetness = clamp(wetness + (wetTarget - wetness) * (1 - Math.exp(-dt / tauWet)), 0, 1);
  } else {
    const dryTarget = liquidRain > 0.02 ? liquidRain : 0;
    const warmthFactor = clamp((temperatureC + 5) / 28, 0.2, 1.35);
    const windEvap = clamp(0.75 + 0.055 * windSpeed, 0.75, 1.6);
    const humidityPenalty = mode === 'fog' ? 0.45 : mode === 'cloudy' ? 0.82 : 1.0;
    const tauDry = 220 / Math.max(0.2, warmthFactor * windEvap * humidityPenalty);
    wetness = clamp(wetness + (dryTarget - wetness) * (1 - Math.exp(-dt / tauDry)), 0, 1);
    if (wetness < 1e-4 && dryTarget === 0) wetness = 0;
  }

  // Snow & ice accumulation/melt foundation (remains 0 throughout summer MVP).
  let snowCover = previous.snowCover;
  let roadIce = previous.roadIce;
  if (season === 'summer' && temperatureC > 4) {
    snowCover = Math.max(0, snowCover * Math.exp(-dt / 90));
    roadIce = Math.max(0, roadIce * Math.exp(-dt / 60));
    if (snowCover < 1e-4) snowCover = 0;
    if (roadIce < 1e-4) roadIce = 0;
  } else if (precipitationKind === 'snow') {
    const tauSnow = 180 / (0.4 + 0.6 * rainIntensity);
    snowCover = clamp(snowCover + (1 - snowCover) * (1 - Math.exp(-dt / tauSnow)), 0, 1);
  } else if (temperatureC > 1.5 && snowCover > 0) {
    const meltDelta = snowCover * (1 - Math.exp(-dt / (360 / Math.max(0.5, temperatureC * 0.4))));
    snowCover = Math.max(0, snowCover - meltDelta);
    wetness = clamp(wetness + meltDelta * 0.6, 0, 1);
  }
  if (temperatureC < -1.0 && wetness > 0.05) {
    const freezeDelta = wetness * (1 - Math.exp(-dt / 150));
    roadIce = clamp(roadIce + freezeDelta * 0.75, 0, 1);
    wetness = Math.max(0, wetness - freezeDelta);
  } else if (temperatureC > 1.5 && roadIce > 0) {
    roadIce = Math.max(0, roadIce * Math.exp(-dt / 120));
    if (roadIce < 1e-4) roadIce = 0;
  }

  const surfaceGripFactor = computeSurfaceGripFactor(wetness, snowCover, roadIce);

  return {
    season,
    dayOfYear,
    minuteOfDay,
    mode,
    rainIntensity,
    cloudCover,
    hazeDensity,
    wetness,
    snowCover,
    roadIce,
    temperatureC,
    precipitationKind,
    windVector,
    surfaceGripFactor,
    clockSeconds,
  };
}

export function serializeClimateState(state: ClimateState): ClimateSnapshot {
  return {
    version: 1,
    season: state.season,
    dayOfYear: state.dayOfYear,
    minuteOfDay: Number(wrapMinute(state.minuteOfDay).toFixed(4)),
    mode: state.mode,
    rainIntensity: Number(clamp(state.rainIntensity, 0, 1).toFixed(4)),
    cloudCover: Number(clamp(state.cloudCover, 0, 1).toFixed(4)),
    hazeDensity: Number(Math.max(0, state.hazeDensity).toFixed(6)),
    wetness: Number(clamp(state.wetness, 0, 1).toFixed(4)),
    snowCover: Number(clamp(state.snowCover, 0, 1).toFixed(4)),
    roadIce: Number(clamp(state.roadIce, 0, 1).toFixed(4)),
    clockSeconds: Number(Math.max(0, state.clockSeconds).toFixed(3)),
  };
}

export function restoreClimateState(
  candidate: unknown,
  fallback?: { minuteOfDay?: number; mode?: ClimateWeatherMode },
): ClimateState {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    const mode = isClimateWeatherMode(fallback?.mode) ? fallback.mode : 'clear';
    return createClimateState({
      season: 'summer',
      minuteOfDay: fallback?.minuteOfDay ?? 720,
      mode,
      wetness: mode === 'rain' ? 0.65 : 0,
    });
  }
  const rec = candidate as Partial<ClimateSnapshot>;
  const mode = isClimateWeatherMode(rec.mode)
    ? rec.mode
    : isClimateWeatherMode(fallback?.mode)
      ? fallback.mode
      : 'clear';
  const season = isSeason(rec.season)
    ? rec.season
    : typeof rec.dayOfYear === 'number' && Number.isFinite(rec.dayOfYear)
      ? seasonFromDayOfYear(rec.dayOfYear)
      : 'summer';
  return createClimateState({
    season,
    dayOfYear: typeof rec.dayOfYear === 'number' ? rec.dayOfYear : undefined,
    minuteOfDay: typeof rec.minuteOfDay === 'number' ? rec.minuteOfDay : fallback?.minuteOfDay ?? 720,
    mode,
    rainIntensity: typeof rec.rainIntensity === 'number' ? rec.rainIntensity : undefined,
    cloudCover: typeof rec.cloudCover === 'number' ? rec.cloudCover : undefined,
    hazeDensity: typeof rec.hazeDensity === 'number' ? rec.hazeDensity : undefined,
    wetness: typeof rec.wetness === 'number' ? rec.wetness : (mode === 'rain' ? 0.65 : 0),
    snowCover: typeof rec.snowCover === 'number' ? rec.snowCover : undefined,
    roadIce: typeof rec.roadIce === 'number' ? rec.roadIce : undefined,
    clockSeconds: typeof rec.clockSeconds === 'number' ? rec.clockSeconds : 0,
  });
}
