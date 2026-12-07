import {
  computeSurfaceGripFactor,
  type ClimateState,
  type ClimateWeatherMode,
  type WindVector,
} from './climate-state';

export type CouplingRoadSurface = 'asphalt' | 'paving' | 'loose';

const DAY_MINUTES = 24 * 60;
const RAD = Math.PI / 180;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function wrapMinute(minute: number): number {
  if (!Number.isFinite(minute)) return 720;
  return ((minute % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

function gaussianMinute(minute: number, center: number, sigma: number): number {
  let diff = Math.abs(minute - center);
  if (diff > 720) diff = DAY_MINUTES - diff;
  return Math.exp(-0.5 * (diff / sigma) * (diff / sigma));
}

/**
 * Pure NOAA fractional-year solar position at Lenin Square, Novosibirsk (55.0299 N, 82.9205 E, UTC+7).
 * Parameterized by `dayOfYear` (defaults to 196 = 15 July for summer MVP compatibility).
 */
export function computeSolarPosition(minuteOfDay: number, dayOfYear = 196) {
  const latitude = 55.0299 * RAD;
  const longitude = 82.9205;
  const safeDay = Number.isFinite(dayOfYear) ? Math.max(1, Math.min(366, dayOfYear)) : 196;
  const wrapped = wrapMinute(minuteOfDay);
  const fractionalYear = ((2 * Math.PI) / 365) * (safeDay - 1 + (wrapped / 60 - 12) / 24);
  const c1 = Math.cos(fractionalYear);
  const s1 = Math.sin(fractionalYear);
  const c2 = Math.cos(2 * fractionalYear);
  const s2 = Math.sin(2 * fractionalYear);
  const c3 = Math.cos(3 * fractionalYear);
  const s3 = Math.sin(3 * fractionalYear);
  const equation = 229.18 * (0.000075 + 0.001868 * c1 - 0.032077 * s1 - 0.014615 * c2 - 0.040849 * s2);
  const declination =
    0.006918 - 0.399912 * c1 + 0.070257 * s1 - 0.006758 * c2 + 0.000907 * s2 - 0.002697 * c3 + 0.00148 * s3;
  const hourAngle = ((wrapped + equation + 4 * longitude - 7 * 60) / 4 - 180) * RAD;
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const north =
    Math.cos(latitude) * Math.sin(declination) - Math.sin(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const up =
    Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return {
    east,
    up,
    south: -north,
    altitude: Math.asin(clamp(up, -1, 1)) / RAD,
    azimuth: (Math.atan2(east, north) / RAD + 360) % 360,
  };
}

export type GripClimateInput = Partial<
  Pick<ClimateState, 'wetness' | 'snowCover' | 'roadIce' | 'surfaceGripFactor'>
>;

const SURFACE_WET_DROP: Readonly<Record<CouplingRoadSurface, number>> = {
  asphalt: 0.28, // 1.00 -> 0.72 wet
  paving: 0.35,  // 1.00 -> 0.65 wet granite/slabs
  loose: 0.42,   // 1.00 -> 0.58 wet mud/turf
};

/**
 * Computes multiplicative tyre-surface grip scaling from climate surface state.
 * - Dry summer asphalt: 1.00
 * - Saturated wet asphalt: ~0.72 (paving ~0.65, loose mud ~0.58)
 * - Snow/ice future seasons: ~0.38 snow -> ~0.18 black ice
 */
export function computeWetGripMultiplier(
  climate: GripClimateInput,
  surface?: CouplingRoadSurface,
): number {
  const wetness = clamp(climate.wetness ?? 0, 0, 1);
  const snow = clamp(climate.snowCover ?? 0, 0, 1);
  const ice = clamp(climate.roadIce ?? 0, 0, 1);

  if (!surface) {
    if (
      typeof climate.surfaceGripFactor === 'number' &&
      Number.isFinite(climate.surfaceGripFactor) &&
      climate.wetness === undefined &&
      climate.snowCover === undefined &&
      climate.roadIce === undefined
    ) {
      return clamp(climate.surfaceGripFactor, 0.15, 1.0);
    }
    return computeSurfaceGripFactor(wetness, snow, ice);
  }

  const drop = SURFACE_WET_DROP[surface] ?? 0.28;
  const wetGrip = 1 - drop * Math.pow(wetness, 0.85);
  const snowTarget = surface === 'loose' ? 0.34 : 0.38;
  const iceTarget = surface === 'paving' ? 0.16 : 0.18;
  const snowGrip = wetGrip + (snowTarget - wetGrip) * Math.pow(snow, 0.9);
  const iceGrip = snowGrip + (iceTarget - snowGrip) * Math.pow(ice, 0.85);
  return clamp(Number(iceGrip.toFixed(6)), 0.15, 1.0);
}

/**
 * Applies wet/snow/ice grip scaling plus progressive high-speed hydroplaning loss above 22 m/s (~80 km/h).
 */
export function computeEffectiveWheelGrip(
  baseDryGrip: number,
  climate: GripClimateInput,
  surface: CouplingRoadSurface = 'asphalt',
  speedMps = 0,
): number {
  const dry = Math.max(0.05, Number.isFinite(baseDryGrip) ? baseDryGrip : 0.96);
  const surfaceScale = computeWetGripMultiplier(climate, surface);
  const wetness = clamp(climate.wetness ?? 0, 0, 1);
  const speed = Math.abs(Number.isFinite(speedMps) ? speedMps : 0);
  const hydroplane = wetness > 0.35 ? 1 - 0.22 * smoothstep(0.35, 1.0, wetness) * smoothstep(22, 48, speed) : 1;
  return Math.max(0.10, dry * surfaceScale * hydroplane);
}

/**
 * Scales AI & driver comfortable braking deceleration so vehicles initiate braking earlier on slick roads.
 */
export function computeAiDecelScale(climate: GripClimateInput): number {
  const grip = computeWetGripMultiplier(climate);
  // Keep a small safety margin below the physical tyre lockup threshold.
  return clamp(0.08 + 0.92 * grip, 0.22, 1.0);
}

export type AiClimateInput = Partial<
  Pick<ClimateState, 'wetness' | 'rainIntensity' | 'hazeDensity' | 'snowCover' | 'roadIce' | 'surfaceGripFactor'>
>;

/**
 * Scales AI traffic/bus target cruise speed for wet grip, rainfall intensity, fog visibility, snow, and ice.
 */
export function computeAiSpeedScale(climate: AiClimateInput): number {
  const wetness = clamp(climate.wetness ?? 0, 0, 1);
  const rain = clamp(climate.rainIntensity ?? 0, 0, 1);
  const haze = Math.max(0, Number.isFinite(climate.hazeDensity) ? climate.hazeDensity! : 0.00145);
  const snow = clamp(climate.snowCover ?? 0, 0, 1);
  const ice = clamp(climate.roadIce ?? 0, 0, 1);

  const wetFactor = 1 - 0.15 * wetness - 0.05 * rain;
  const fogFactor = 1 - 0.24 * smoothstep(0.0025, 0.0095, haze);
  const winterFactor = (1 - 0.32 * snow) * (1 - 0.35 * ice);
  return clamp(Number((wetFactor * fogFactor * winterFactor).toFixed(4)), 0.35, 1.0);
}

export interface WindDriftSample {
  /** Altitude-sheared horizontal wind velocity X (m/s, +X = east). */
  x: number;
  /** Altitude-sheared horizontal wind velocity Z (m/s, +Z = south). */
  z: number;
  /** Effective horizontal wind speed magnitude at altitudeM (m/s). */
  speedMps: number;
  /** Gust speed component at altitudeM (m/s). */
  gustMps: number;
  /** Boundary-layer velocity multiplier relative to the 10 m reference wind. */
  shearFactor: number;
}

/**
 * Computes atmospheric boundary-layer wind velocity at `altitudeM` AGL (power-law profile, z_ref = 10 m).
 * Used for Mi-2 helicopter air-mass drift, elevated Ob bridge crosswinds, and high-altitude wind audio.
 */
export function computeWindDrift(
  climate: { windVector: WindVector },
  altitudeM: number,
): WindDriftSample {
  const wind = climate.windVector;
  const agl = Number.isFinite(altitudeM) ? Math.max(0, altitudeM) : 10;
  // Urban roughness power-law exponent alpha = 0.24 with canopy shelter floor at street level.
  const clampedHeight = Math.max(1.2, Math.min(350, agl));
  const shearFactor = clamp(Math.pow(clampedHeight / 10, 0.24), 0.58, 2.25);
  const x = (Number.isFinite(wind.x) ? wind.x : 0) * shearFactor;
  const z = (Number.isFinite(wind.z) ? wind.z : 0) * shearFactor;
  const gustMps = Math.max(0, (Number.isFinite(wind.gustMps) ? wind.gustMps : 0) * shearFactor);
  return {
    x,
    z,
    speedMps: Math.hypot(x, z),
    gustMps,
    shearFactor,
  };
}

export interface DemandCurveSample {
  /** Combined urban activity scalar in [0.08, 1.0]. */
  total: number;
  /** Ambient road traffic demand multiplier in [0.12, 1.0]. */
  traffic: number;
  /** Pedestrian & transit commuter demand multiplier in [0.04, 1.0]. */
  pedestrian: number;
  /** Surface bus/tram service intensity multiplier in [0.08, 1.0]. */
  transit: number;
  /** Novosibirsk Metro operating hours: open 05:45..00:30, closed 00:30..05:45. */
  metroOpen: boolean;
  phase: 'deep-night' | 'morning-rush' | 'midday' | 'evening-rush' | 'late-evening';
}

/**
 * Bimodal urban demand curve for Novosibirsk (morning peak ~08:30, evening peak ~18:00, quiet night ~03:00).
 */
export function computeDemandCurve(minuteOfDay: number): DemandCurveSample {
  const m = wrapMinute(minuteOfDay);
  const morningPeak = gaussianMinute(m, 8.5 * 60, 82);   // 08:30
  const middayBase = gaussianMinute(m, 13.25 * 60, 210); // 13:15 broad daytime plateau
  const eveningPeak = gaussianMinute(m, 18.0 * 60, 92);  // 18:00
  const lateLeisure = gaussianMinute(m, 21.25 * 60, 95); // 21:15 evening taper

  const rawTraffic = 0.12 + 0.78 * morningPeak + 0.50 * middayBase + 0.80 * eveningPeak + 0.18 * lateLeisure;
  const rawPedestrian = 0.04 + 0.82 * morningPeak + 0.58 * middayBase + 0.86 * eveningPeak + 0.24 * lateLeisure;
  const traffic = clamp(Number((rawTraffic / 1.04).toFixed(4)), 0.12, 1.0);
  const pedestrian = clamp(Number((rawPedestrian / 1.05).toFixed(4)), 0.04, 1.0);

  // Novosibirsk Metro operates 05:45 (345) through 00:30 (30) past midnight.
  const metroOpen = m >= 345 || m <= 30;
  const transit = metroOpen
    ? clamp(Number((0.25 + 0.75 * Math.max(traffic, pedestrian)).toFixed(4)), 0.25, 1.0)
    : 0.08;
  const total = Number((0.55 * traffic + 0.45 * pedestrian).toFixed(4));

  let phase: DemandCurveSample['phase'];
  if (m >= 30 && m < 360) phase = 'deep-night';
  else if (m >= 360 && m < 630) phase = 'morning-rush';
  else if (m >= 630 && m < 975) phase = 'midday';
  else if (m >= 975 && m < 1230) phase = 'evening-rush';
  else phase = 'late-evening';

  return { total, traffic, pedestrian, transit, metroOpen, phase };
}

export interface HeadlightPolicyOptions {
  dayOfYear?: number;
  rainIntensity?: number;
  hazeDensity?: number;
  /** True when the vehicle is beneath a tunnel, wide bridge deck, or covered underpass. */
  overheadOccluded?: boolean;
}

/**
 * Determines whether vehicle headlamps should automatically illuminate (dusk/night/dawn, rain, fog, or tunnel).
 */
export function shouldHeadlightsBeOn(
  minuteOfDay: number,
  mode: ClimateWeatherMode,
  options?: HeadlightPolicyOptions,
): boolean {
  if (options?.overheadOccluded) return true;
  if (mode === 'rain' || mode === 'fog') return true;
  if ((options?.rainIntensity ?? 0) >= 0.30) return true;
  if ((options?.hazeDensity ?? 0) >= 0.0038) return true;
  const solar = computeSolarPosition(minuteOfDay, options?.dayOfYear ?? 196);
  return solar.altitude < 3.5;
}

/**
 * Smooth [0, 1] headlamp beam & halo strength combining twilight darkness, rainfall, fog, and overhead occlusion.
 */
export function computeHeadlampStrength(
  minuteOfDay: number,
  mode: ClimateWeatherMode,
  options?: HeadlightPolicyOptions,
): number {
  const solar = computeSolarPosition(minuteOfDay, options?.dayOfYear ?? 196);
  const duskStrength = 1 - smoothstep(-6.5, 3.8, solar.altitude);
  const rain = clamp(options?.rainIntensity ?? (mode === 'rain' ? 1 : 0), 0, 1);
  const haze = Math.max(0, options?.hazeDensity ?? (mode === 'fog' ? 0.0095 : 0.00145));
  const rainBeam = smoothstep(0.18, 0.75, rain) * 0.72;
  const fogBeam = smoothstep(0.0032, 0.0085, haze) * 0.76;
  const tunnelBeam = options?.overheadOccluded ? 0.85 : 0;
  return clamp(Math.max(duskStrength, rainBeam, fogBeam, tunnelBeam), 0, 1);
}
