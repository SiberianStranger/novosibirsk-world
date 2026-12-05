import evidence from '../../data/catalogs/tram13-2022-01-31.json';
import type { Point } from './area';

export const tramGauge = 1.520;
export const tramWireHeight = 5.80;
export const tramRailRise = .018;
export const tramRoute = '13';
export const tramMapDate = evidence.referenceDate;

type HistoricWay = typeof evidence.trackWays[number];
export type TramStop = {
  id: string; label: string; distance: number; direction: 0 | 1;
  terminal: boolean; access: 'historical-stop' | 'reconstruction' | 'geometry-conflict';
};

const [outward, returning] = evidence.directions;
export const tramTrackPoints = [...outward.coords, ...returning.coords.slice(1)] as Point[];
const ways = new Map(evidence.trackWays.map(way => [way.id, way]));
const wayAtSegment = [...outward.wayAtSegment, ...returning.wayAtSegment];
const ownedWayIds = new Set(wayAtSegment);

export function route13OwnsTrack(wayId: string) {
  const sourceId = /^(?:way\/)?(\d+)(?:@|$)/.exec(wayId)?.[1];
  return sourceId !== undefined && ownedWayIds.has(Number(sourceId));
}

const lengths = [0];
for (let i = 1; i < tramTrackPoints.length; ++i) {
  const [x, z] = tramTrackPoints[i];
  const [px, pz] = tramTrackPoints[i - 1];
  lengths.push(lengths[i - 1] + Math.hypot(x - px, z - pz));
}
export const tramLength = lengths.at(-1)!;
export const tramTurn = lengths[outward.coords.length - 1];
export const wrapTramDistance = (s: number) => (s % tramLength + tramLength) % tramLength;
export const tramDistanceAhead = (s: number, goal: number) => wrapTramDistance(goal - s);

export const tramStops: TramStop[] = evidence.directions.flatMap((pattern, index) => {
  const span = index ? tramLength - tramTurn : tramTurn;
  const offset = index ? tramTurn : 0;
  // At a terminal the incoming and departing directions share one stop event.
  const visits = index ? pattern.stops.slice(1, -1) : pattern.stops;
  return visits.map(stop => ({
    id: stop.id,
    label: stop.labelRu,
    distance: offset + stop.chainageM * span / pattern.lengthM,
    direction: index ? 1 : 0,
    terminal: stop.chainageM < 1 || Math.abs(stop.chainageM - pattern.lengthM) < 1,
    access: stop.locationEvidence !== 'historic-stop-member' ? 'reconstruction' :
      (stop.offsetToTrackM ?? 0) > 6 ? 'geometry-conflict' : 'historical-stop',
  }));
});
// The source distance is rounded to millimetres. Pin the joins to the actual
// polyline nodes so a stop exactly at a join survives save/reload and wrapping.
tramStops[0].distance = 0;
tramStops[outward.stops.length - 1].distance = tramTurn;

export function tramSample(distance: number) {
  const s = wrapTramDistance(distance);
  let lo = 0, hi = lengths.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid] <= s) lo = mid;
    else hi = mid;
  }
  const [ax, az] = tramTrackPoints[lo], [bx, bz] = tramTrackPoints[hi];
  const t = (s - lengths[lo]) / Math.max(.001, lengths[hi] - lengths[lo]);
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az),
    segment: lo, way: ways.get(wayAtSegment[lo]) as HistoricWay | undefined };
}

export function tramRouteYaw(distance: number, halfSpan = 3) {
  const rear = tramSample(distance - halfSpan), front = tramSample(distance + halfSpan);
  return Math.atan2(front.x - rear.x, front.z - rear.z);
}

export const tramCurvature = (s: number) => {
  const turn = tramRouteYaw(s + 6) - tramRouteYaw(s - 6);
  return Math.atan2(Math.sin(turn), Math.cos(turn)) / 12;
};

export function tramLocal(pose: {x: number; z: number; yaw: number}, x: number, z: number): Point {
  const dx = x - pose.x, dz = z - pose.z, c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  return [dx * c - dz * s, dx * s + dz * c];
}

export function tramPoint(pose: {x: number; z: number; yaw: number}, x: number, z: number): Point {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  return [pose.x + x * c + z * s, pose.z - x * s + z * c];
}

export function tramDestination(s: number, locale: 'ru' | 'en' = 'ru') {
  return wrapTramDistance(s) < tramTurn
    ? locale === 'ru' ? 'ул. Писарева' : 'Pisareva Street'
    : locale === 'ru' ? 'Гусинобродское шоссе' : 'Gusinobrodskoye Shosse';
}
