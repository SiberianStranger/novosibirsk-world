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
  low:    { sunMap: 768,  sunHz: 4,  spotMaps: 0, spotHz: 0, spots: 2, rain: 250, wisps: 80 },
  medium: { sunMap: 1024, sunHz: 8,  spotMaps: 1, spotHz: 6, spots: 3, rain: 600, wisps: 160 },
  high:   { sunMap: 1536, sunHz: 12, spotMaps: 2, spotHz: 8, spots: 4, rain: 1000, wisps: 240 },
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

/** NOAA fractional-year series, using a representative 15 July at Lenin Square, UTC+7. */
export function solarPosition(minuteOfDay: number) {
  const latitude = 55.0299 * rad, longitude = 82.9205;
  const dayOfYear = 196;
  const fractionalYear = 2 * Math.PI / 365 * (dayOfYear - 1 + (wrapMinute(minuteOfDay) / 60 - 12) / 24);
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
