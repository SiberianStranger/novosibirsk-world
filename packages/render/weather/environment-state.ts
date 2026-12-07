export type WeatherMode = 'clear' | 'cloudy' | 'rain' | 'fog';
export type EnvironmentQuality = 'low' | 'medium' | 'high';
export interface EnvironmentSettings {
  minuteOfDay: number;
  mode: WeatherMode;
  running: boolean;
  quality: EnvironmentQuality;
}
export const defaultEnvironment: Readonly<EnvironmentSettings> = {
  minuteOfDay: 720, mode: 'clear', running: true, quality: 'medium',
};
export const environmentQuality = {
  low:    { sunMap: 768,  sunHz: 2,  spotMaps: 0, spotHz: 0, spots: 2, rain: 250, wisps: 80 },
  medium: { sunMap: 1024, sunHz: 4,  spotMaps: 1, spotHz: 6, spots: 3, rain: 600, wisps: 160 },
  high:   { sunMap: 1536, sunHz: 8,  spotMaps: 2, spotHz: 8, spots: 4, rain: 1000, wisps: 240 },
} as const;
export const weatherProfiles = {
  clear:  { clouds: .29, rain: 0, haze: .00145 },
  cloudy: { clouds: .67, rain: 0, haze: .0021 },
  rain:   { clouds: .91, rain: 1, haze: .0043 },
  fog:    { clouds: .53, rain: 0, haze: .0095 },
} as const;
const dayMinutes = 24 * 60;
const rad = Math.PI / 180;
export const wrapMinute = (minute: number) => ((minute % dayMinutes) + dayMinutes) % dayMinutes;
export const smooth = (start: number, end: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
};

export function normalizeEnvironment(
  candidate: Partial<EnvironmentSettings>,
  fallback = defaultEnvironment,
): EnvironmentSettings {
  const { minuteOfDay, mode, running, quality } = candidate;
  return {
    minuteOfDay: typeof minuteOfDay === 'number' && Number.isFinite(minuteOfDay) ? wrapMinute(minuteOfDay) : fallback.minuteOfDay,
    mode: mode === 'clear' || mode === 'cloudy' || mode === 'rain' || mode === 'fog' ? mode : fallback.mode,
    running: typeof running === 'boolean' ? running : fallback.running,
    quality: quality === 'low' || quality === 'medium' || quality === 'high' ? quality : fallback.quality,
  };
}

/** NOAA fractional-year series at Lenin Square, UTC+7 (defaults to dayOfYear = 196, 15 July). */
export function solarPosition(minuteOfDay: number, dayOfYear = 196) {
  const latitude = 55.0299 * rad, longitude = 82.9205;
  const safeDay = Number.isFinite(dayOfYear) ? Math.max(1, Math.min(366, dayOfYear)) : 196;
  const fractionalYear = 2 * Math.PI / 365 * (safeDay - 1 + (wrapMinute(minuteOfDay) / 60 - 12) / 24);
  const c1 = Math.cos(fractionalYear), s1 = Math.sin(fractionalYear);
  const c2 = Math.cos(2 * fractionalYear), s2 = Math.sin(2 * fractionalYear);
  const c3 = Math.cos(3 * fractionalYear), s3 = Math.sin(3 * fractionalYear);
  const equation = 229.18 * (.000075 + .001868 * c1 - .032077 * s1 - .014615 * c2 - .040849 * s2);
  const declination = .006918 - .399912 * c1 + .070257 * s1 - .006758 * c2 + .000907 * s2 - .002697 * c3 + .00148 * s3;
  const hourAngle = ((wrapMinute(minuteOfDay) + equation + 4 * longitude - 7 * 60) / 4 - 180) * rad;
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const north = Math.cos(latitude) * Math.sin(declination) - Math.sin(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const up = Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return {
    east, up, south: -north,
    altitude: Math.asin(Math.max(-1, Math.min(1, up))) / rad,
    azimuth: (Math.atan2(east, north) / rad + 360) % 360,
  };
}

export interface SnappedShadowFocus {
  x: number;
  y: number;
  z: number;
  texelSize: number;
  right: { x: number; y: number; z: number };
  up: { x: number; y: number; z: number };
  forward: { x: number; y: number; z: number };
}

/**
 * Projects `focus` into the directional sun light's exact Three.js `lookAt` orthographic basis (R, U, Z),
 * snaps (u, v) to exact shadow-map texel increments `2 * frustumHalfSpan / shadowMapSize`, and reconstructs
 * the world-space shadow target so static shadow edges never swim across sub-texel fractions as the camera moves.
 */
export function snapShadowFocusToLightTexels(
  focus: { x: number; y: number; z: number },
  sunDirection: { x: number; y: number; z: number },
  frustumHalfSpan: number,
  shadowMapSize: number,
): SnappedShadowFocus {
  const len = Math.hypot(sunDirection.x, sunDirection.y, sunDirection.z) || 1;
  const zx = sunDirection.x / len;
  const zy = sunDirection.y / len;
  const zz = sunDirection.z / len;

  // Match Three.js Matrix4.lookAt(eye, target, DEFAULT_UP=(0,1,0)), with fallback up=(0,0,1) near zenith.
  let rx: number, ry: number, rz: number;
  if (Math.abs(zy) > 0.9999) {
    // up = (0, 0, 1) -> up x Z = (-zy, zx, 0)
    const rLen = Math.hypot(zy, zx) || 1;
    rx = -zy / rLen;
    ry = zx / rLen;
    rz = 0;
  } else {
    // up = (0, 1, 0) -> up x Z = (zz, 0, -zx)
    const rLen = Math.hypot(zz, zx) || 1;
    rx = zz / rLen;
    ry = 0;
    rz = -zx / rLen;
  }

  // U = Z x R (already unit length since Z and R are unit & orthogonal)
  const ux = zy * rz - zz * ry;
  const uy = zz * rx - zx * rz;
  const uz = zx * ry - zy * rx;

  const texelSize = (2 * Math.max(1, frustumHalfSpan)) / Math.max(1, shadowMapSize);
  const depthStep = 4 * texelSize;

  const u = focus.x * rx + focus.y * ry + focus.z * rz;
  const v = focus.x * ux + focus.y * uy + focus.z * uz;
  const w = focus.x * zx + focus.y * zy + focus.z * zz;

  const uSnap = Math.round(u / texelSize) * texelSize;
  const vSnap = Math.round(v / texelSize) * texelSize;
  const wSnap = Math.round(w / depthStep) * depthStep;

  return {
    x: rx * uSnap + ux * vSnap + zx * wSnap,
    y: ry * uSnap + uy * vSnap + zy * wSnap,
    z: rz * uSnap + uz * vSnap + zz * wSnap,
    texelSize,
    right: { x: rx, y: ry, z: rz },
    up: { x: ux, y: uy, z: uz },
    forward: { x: zx, y: zy, z: zz },
  };
}
