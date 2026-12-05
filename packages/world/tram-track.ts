import evidence from '../../data/catalogs/tram13-2022-01-31.json';
import catalog from '../../data/catalogs/tram-network-2022-01-31.json';
import type { Point } from './area';

export const tramGauge = 1.520;
export const tramWireHeight = 5.80;
export const tramRailRise = .052;
export const tramRailHalfWidth = .032;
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
const cityNodes: Record<string, Point> = Object.fromEntries(
  Object.entries(catalog.nodes).map(([id, [x, z]]) => [id, [x, z]]),
);
const cityWays = new Map(catalog.ways.map(way => [way.id, way]));

function sourceWayId(wayId: string) {
  const sourceId = /^(?:way\/)?(\d+)(?:@|$)/.exec(wayId)?.[1];
  return sourceId === undefined ? undefined : Number(sourceId);
}

export function route13OwnsTrack(wayId: string) {
  return ownedWayIds.has(sourceWayId(wayId) ?? -1);
}

export function tramNetworkOwnsTrack(wayId: string) {
  return cityWays.has(sourceWayId(wayId) ?? -1) || route13OwnsTrack(wayId);
}

const edgeKey = (a: number, b: number) => a < b ? `${a}/${b}` : `${b}/${a}`;
const forward = new Set<string>(), paired = new Set<string>();
for (const route of catalog.routes) for (const pattern of route.patterns) {
  for (let i = 1; i < pattern.nodes.length; ++i) {
    const a = pattern.nodes[i - 1], b = pattern.nodes[i];
    if (forward.has(`${b}/${a}`)) paired.add(edgeKey(a, b));
    forward.add(`${a}/${b}`);
  }
}
const pairedAt = new Map<number, Set<number>>();
const tracksAt = new Map<number, Set<number>>();
for (const way of catalog.ways) for (let i = 1; i < way.nodes.length; ++i) {
  const a = way.nodes[i - 1], b = way.nodes[i];
  for (const [from, to] of [[a, b], [b, a]]) {
    const list = tracksAt.get(from) ?? new Set();
    list.add(to);
    tracksAt.set(from, list);
  }
}
for (const edge of paired) {
  const [a, b] = edge.split('/').map(Number);
  for (const [from, to] of [[a, b], [b, a]]) {
    const list = pairedAt.get(from) ?? new Set();
    list.add(to);
    pairedAt.set(from, list);
  }
}

function pairedPoint(at: number, toward: number, direction: number): Point {
  const point = cityNodes[at], next = cityNodes[toward];
  if (tracksAt.get(at)?.size !== 2 || pairedAt.get(at)?.size !== 2) return point;
  const other = [...(pairedAt.get(at) ?? [])].find(node => node !== toward);
  if (other === undefined) return point;
  const previous = cityNodes[other];
  let dx = next[0] - previous[0], dz = next[1] - previous[1];
  if (dx * (next[0] - point[0]) + dz * (next[1] - point[1]) < 0) { dx = -dx; dz = -dz; }
  const size = Math.hypot(dx, dz);
  if (size < .001) return point;
  return [point[0] - direction * dz / size * 1.72, point[1] + direction * dx / size * 1.72];
}

function directedPoints(a: number, b: number): [Point, Point] {
  return paired.has(edgeKey(a, b))
    ? [pairedPoint(a, b, 1), pairedPoint(b, a, -1)]
    : [cityNodes[a], cityNodes[b]];
}

export const tramPhysicalEdges = catalog.ways.flatMap(way => way.nodes.slice(1).flatMap((b, i) => {
  const a = way.nodes[i];
  const emit = (from: number, to: number, id: string) => ({ id, way, points: directedPoints(from, to) });
  return paired.has(edgeKey(a, b))
    ? [emit(a, b, `${a}/${b}`), emit(b, a, `${b}/${a}`)]
    : [emit(a, b, edgeKey(a, b))];
}));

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

export function tramRailHead(height: (x: number, z: number) => number, pose: { x: number; z: number; yaw: number }) {
  let top = height(pose.x, pose.z);
  for (const rail of [-tramGauge / 2, tramGauge / 2]) {
    for (const edge of [-tramRailHalfWidth, 0, tramRailHalfWidth])
      top = Math.max(top, height(...tramPoint(pose, rail + edge, 0)));
  }
  return top + tramRailRise;
}

export function tramDestination(s: number, locale: 'ru' | 'en' = 'ru') {
  return wrapTramDistance(s) < tramTurn
    ? locale === 'ru' ? 'ул. Писарева' : 'Pisareva Street'
    : locale === 'ru' ? 'Гусинобродское шоссе' : 'Gusinobrodskoye Shosse';
}

type RouteSample = { x: number; z: number; yaw: number; segment: number; wayId?: number; edge?: string };
export type TramServiceRoute = {
  id: string;
  length: number;
  stops: TramStop[];
  sample(s: number): RouteSample;
  yaw(s: number, halfSpan?: number): number;
  curvature(s: number): number;
  destination(s: number, locale?: 'ru' | 'en'): string;
  wrap(s: number): number;
  ahead(s: number, target: number): number;
};

function createServiceRoute(route: typeof catalog.routes[number]): TramServiceRoute {
  const [first, second] = route.patterns;
  const nodes = [...first.nodes, ...second.nodes.slice(1)];
  const points = nodes.map(node => cityNodes[node]);
  const offsets = [0];
  for (let i = 1; i < points.length; ++i)
    offsets.push(offsets[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = offsets.at(-1)!;
  const turnIndex = first.nodes.length - 1;
  const wrap = (s: number) => (s % length + length) % length;
  const edgeWays = [...first.ways, ...second.ways];
  const railPoints = nodes.slice(1).map((b, i) => directedPoints(nodes[i], b));
  const stops = route.patterns.flatMap((pattern, direction) =>
    (direction ? pattern.stops.slice(1, -1) : pattern.stops).map((stop): TramStop => {
      const index = stop.segment + (direction ? turnIndex : 0);
      const fraction = 'fraction' in stop && typeof stop.fraction === 'number' ? stop.fraction : 0;
      return {
        id: stop.id, label: stop.label,
        distance: offsets[index] + fraction * ((offsets[index + 1] ?? length) - offsets[index]),
        direction: direction as 0 | 1, terminal: stop === pattern.stops[0] || stop === pattern.stops.at(-1),
        access: stop.evidence === 'historical-stop' || stop.evidence === 'geometry-conflict' ? stop.evidence : 'reconstruction',
      };
    }));
  function sample(distance: number): RouteSample {
    const s = wrap(distance);
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid] <= s) lo = mid;
      else hi = mid;
    }
    const [[ax, az], [bx, bz]] = railPoints[lo];
    const t = (s - offsets[lo]) / Math.max(.001, offsets[hi] - offsets[lo]);
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az), segment: lo,
      wayId: edgeWays[lo], edge: `${nodes[lo]}/${nodes[hi]}` };
  }
  function yaw(s: number, halfSpan = 3) {
    const rear = sample(s - halfSpan), front = sample(s + halfSpan);
    return Math.atan2(front.x - rear.x, front.z - rear.z);
  }
  return {
    id: route.id, length, stops, sample, yaw, wrap, ahead: (s, target) => wrap(target - s),
    curvature(s) {
      const angle = yaw(s + 6) - yaw(s - 6);
      return Math.atan2(Math.sin(angle), Math.cos(angle)) / 12;
    },
    destination: s => (wrap(s) < offsets[turnIndex] ? first : second).stops.at(-1)!.label,
  };
}

const services = new Map(catalog.routes.map(route => [route.id, createServiceRoute(route)]));
services.set('13', {
  id: '13', length: tramLength, stops: tramStops, sample: distance => {
    const { way, ...pose } = tramSample(distance);
    return { ...pose, wayId: way?.id };
  }, yaw: tramRouteYaw, curvature: tramCurvature, destination: tramDestination,
  wrap: wrapTramDistance, ahead: tramDistanceAhead,
});
export const tramServiceRoutes: ReadonlyMap<string, TramServiceRoute> = services;
