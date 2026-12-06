import southernNetwork from './south-bus-network.json';
import { makeBusBerthPlanner } from './bus-berth';
import { segmentDistance, type Point, type Way } from '../world/area';
import type { ScheduledBusRoute } from './city-traffic';
import { occupiedTrafficZones, trafficGates, type DrivePoint, type TrafficPath } from './driving';
import { mapBusCrossings, type MappedSignalSites } from './network-traffic-signals';

interface NetworkStop {
  id: string;
  name: string;
  position: Point;
  kind: string;
  modes: string[];
  shelter?: boolean | null;
}
interface NetworkRoute {
  id: string;
  mode: string;
  ref: string;
  to: string;
  partial: boolean;
  path: Point[];
  stopIds: string[];
  roadStopPositions: Point[];
  provenance?: { unmappedBoardingStopIds?: readonly string[] };
}
export interface PublicTransitNetwork {
  schemaVersion: number;
  crs: string;
  origin: { easting: number; northing: number };
  stops: NetworkStop[];
  routes: NetworkRoute[];
}

// Separate identities keep the existing ambient bus slots stable for portable saves.
const south = southernNetwork as unknown as PublicTransitNetwork;

export function addSouthernTransit(network: PublicTransitNetwork): PublicTransitNetwork {
  if (network.routes.some(route => route.id === south.routes[0].id) ||
      !network.routes.some(route => route.id === 'relation/1694925')) return network;
  const existingStops = new Set(network.stops.map(stop => stop.id));
  return {
    ...network,
    routes: [...network.routes, ...south.routes],
    stops: [...network.stops, ...south.stops.filter(stop => !existingStops.has(stop.id))],
  };
}

const pointKey = ([x, z]: Point) => x.toFixed(2) + ',' + z.toFixed(2);
const edgeKey = (a: Point, b: Point) => pointKey(a) + '/' + pointKey(b);
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isPoint = (point: Point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const tagsOf = (road: Way) => (road as Way & { tags?: Record<string, string> }).tags;
const rightLane = (road: Way) => {
  const oneWay = ['yes', '1', 'true', '-1'].includes(road.oneway ?? tagsOf(road)?.oneway ?? '');
  const tagged = Number(road.lanes ?? tagsOf(road)?.lanes);
  const lanes = tagged || (oneWay ? 1 : 2), laneWidth = road.width / lanes;
  const curbLane = (lanes - 1) * laneWidth / 2;
  return tagged >= 2 && laneWidth >= 2.7 && laneWidth <= 4.6 ? curbLane : Math.min(4.6, curbLane);
};

function roadLaneLookup(roads: readonly Way[]) {
  const tolerance = .065;
  const cellSize = .1;
  const key = (x: number, z: number) => Math.floor(x / cellSize) + ',' + Math.floor(z / cellSize);
  const cells = new Map<string, { a: Point; b: Point; offset: number }[]>();
  const exact = new Map<string, number>();
  function add(a: Point, b: Point, offset: number) {
    exact.set(edgeKey(a, b), offset);
    const cell = key(...a), entries = cells.get(cell);
    if (entries) entries.push({ a, b, offset });
    else cells.set(cell, [{ a, b, offset }]);
  }
  for (const road of roads) for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i], lane = rightLane(road);
    if (road.oneway !== '-1') add(a, b, lane);
    if (!['yes', '1', 'true'].includes(road.oneway ?? '')) add(b, a, lane);
  }
  return (a: Point, b: Point) => {
    const offset = exact.get(edgeKey(a, b));
    if (offset !== undefined) return offset;
    const [x, z] = a;
    let best: number | undefined, gap = Infinity;
    for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      for (const edge of cells.get(key(x + dx * cellSize, z + dz * cellSize)) ?? []) {
        const from = distance(a, edge.a), to = distance(b, edge.b);
        if (from > tolerance || to > tolerance || from + to >= gap) continue;
        best = edge.offset;
        gap = from + to;
      }
    }
    return best;
  };
}

// Registry paths insert stop positions inside OSM edges. Match the
// containing directed span as well as coincident pairs of vertices.
function corridorLaneLookup(roads: readonly Way[]) {
  const size = 24;
  const cells = new Map<string, { a: Point; b: Point; lane: number; length: number; direction: number }[]>();
  for (const road of roads) {
    const tags = tagsOf(road);
    if (road.layer || Number(tags?.layer ?? 0)) continue;
    const lane = rightLane(road);
    const oneWay = road.oneway ?? tags?.oneway ?? '';
    const direction = oneWay === '-1' ? -1 : ['yes', '1', 'true'].includes(oneWay) || tags?.junction === 'roundabout' ? 1 : 0;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i], length = distance(a, b);
      if (length < .02) continue;
      const edge = { a, b, lane, length, direction };
      for (let x = Math.floor((Math.min(a[0], b[0]) - .3) / size); x <= Math.floor((Math.max(a[0], b[0]) + .3) / size); x++) {
        for (let z = Math.floor((Math.min(a[1], b[1]) - .3) / size); z <= Math.floor((Math.max(a[1], b[1]) + .3) / size); z++) {
          const key = x + '/' + z, entries = cells.get(key);
          if (entries) entries.push(edge);
          else cells.set(key, [edge]);
        }
      }
    }
  }
  return (a: Point, b: Point) => {
    const length = distance(a, b);
    if (length < .02) return;
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
    let best: number | undefined, score = Infinity;
    for (const edge of cells.get(Math.floor(x / size) + '/' + Math.floor(z / size)) ?? []) {
      const alignment = ((b[0] - a[0]) * (edge.b[0] - edge.a[0]) +
        (b[1] - a[1]) * (edge.b[1] - edge.a[1])) / (length * edge.length);
      if (Math.abs(alignment) < .98 || (edge.direction && alignment * edge.direction < 0)) continue;
      const gap = segmentDistance(a[0], a[1], edge.a, edge.b) + segmentDistance(b[0], b[1], edge.a, edge.b);
      if (gap > .32 || gap >= score) continue;
      best = edge.lane;
      score = gap;
    }
    return best;
  };
}

function polyline(points: Point[]) {
  const vertices = points.map((point, index) => ({
    start: 0, point, length: index ? distance(points[index - 1], point) : 0,
  }));
  for (let i = 1; i < vertices.length; i++) vertices[i].start = vertices[i - 1].start + vertices[i].length;
  const last = vertices.length - 1;
  const length = vertices[last].start;
  const segYaw = new Float64Array(last);
  const segDx = new Float64Array(last);
  const segDz = new Float64Array(last);
  for (let i = 0; i < last; i++) {
    const a = vertices[i].point, b = vertices[i + 1].point, len = vertices[i + 1].length;
    if (len > 0) {
      const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
      segDx[i] = dx; segDz[i] = dz;
      segYaw[i] = Math.atan2(dx, dz);
    }
  }
  let lastSeg = 0;
  function segmentAt(offset: number) {
    if (offset > vertices[lastSeg].start && offset <= vertices[lastSeg + 1].start) return lastSeg;
    if (lastSeg + 1 < last && offset > vertices[lastSeg + 1].start && offset <= vertices[lastSeg + 2].start)
      return ++lastSeg;
    let low = 0, high = last;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (offset > vertices[mid].start) low = mid;
      else high = mid;
    }
    lastSeg = low;
    return low;
  }
  function sampleNear(at: number, hint: number, out: { x: number; z: number }) {
    const offset = clamp(at, 0, length);
    let low = hint;
    while (low > 0 && offset <= vertices[low].start) low--;
    while (low + 1 < last && offset > vertices[low + 1].start) low++;
    const a = vertices[low], len = vertices[low + 1].length;
    const rel = len > 0 ? offset - a.start : 0;
    out.x = a.point[0] + segDx[low] * rel;
    out.z = a.point[1] + segDz[low] * rel;
  }
  const ptA = { x: 0, z: 0 }, ptB = { x: 0, z: 0 }, ptM = { x: 0, z: 0 };
  return {
    vertices,
    path: {
      length, crossings: [],
      at(offset) {
        const clamped = clamp(offset, 0, length);
        const low = segmentAt(clamped);
        const a = vertices[low], b = vertices[low + 1];
        const rel = b.length > 0 ? clamped - a.start : 0;
        const x = a.point[0] + segDx[low] * rel;
        const z = a.point[1] + segDz[low] * rel;
        if (b.length > 0 && clamped - 1.5 >= a.start && clamped + 1.5 <= b.start && offset >= 1.5 && offset <= length - 1.5)
          return { x, z, yaw: segYaw[low] };
        sampleNear(offset - 1.5, low, ptA);
        sampleNear(offset + 1.5, low, ptB);
        return { x, z, yaw: Math.atan2(ptB.x - ptA.x, ptB.z - ptA.z) };
      },
      speedLimitAt(offset) {
        const clamped = clamp(offset, 0, length);
        const low = segmentAt(clamped);
        const a = vertices[low], b = vertices[low + 1];
        if (b.length > 0 && offset >= 4 && offset <= length - 4 && clamped - 4 >= a.start && clamped + 4 <= b.start)
          return 9.5;
        sampleNear(offset - 4, low, ptA);
        sampleNear(offset, low, ptM);
        sampleNear(offset + 4, low, ptB);
        const turn = Math.atan2(ptM.x - ptA.x, ptM.z - ptA.z) - Math.atan2(ptB.x - ptM.x, ptB.z - ptM.z);
        return clamp(9.5 / Math.sqrt(Math.max(1, 2.8 * Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))))), 2.8, 9.5);
      },
    } satisfies TrafficPath,
  };
}

function projectStops(geometry: ReturnType<typeof polyline>['vertices'], stops: Point[], exactTerminal = false) {
  let start = 1;
  return stops.map(([x, z], index) => {
    // A published terminal loop can pass the same point before turning around.
    // The last exact route node selects the documented departure-side curb.
    const terminal = geometry.at(-1)!;
    if (exactTerminal && index === stops.length - 1 && distance([x, z], terminal.point) <= .08)
      return { gap: distance([x, z], terminal.point), along: terminal.start, segment: geometry.length - 1 };
    let best = { gap: Infinity, along: 0, segment: start };
    for (let i = start; i < geometry.length; i++) {
      const a = geometry[i - 1], b = geometry[i];
      if (b.length < .01) continue;
      const dx = b.point[0] - a.point[0], dz = b.point[1] - a.point[1];
      const t = clamp(((x - a.point[0]) * dx + (z - a.point[1]) * dz) / b.length ** 2, 0, 1);
      const gap = Math.hypot(x - a.point[0] - t * dx, z - a.point[1] - t * dz);
      if (gap < best.gap - .01) best = { gap, along: a.start + b.length * t, segment: i };
      // The published road stops are monotonically placed. The first close
      // match avoids mistaking a later lap on a loop for the outbound stop.
      if (best.gap < .04) break;
    }
    start = best.segment;
    return best;
  });
}

function dispatchNear(path: TrafficPath, seed: number, lastStop: number, firstStop?: number) {
  const terminal = path.at(path.length);
  const origin = firstStop === undefined ? undefined : path.at(firstStop);
  const spacing = 44;
  const cells = new Map<string, { x: number; z: number; along: number }[]>();
  const cellSize = 128;
  const key = (x: number, z: number) => Math.floor(x / cellSize) + '/' + Math.floor(z / cellSize);
  for (let along = 0; along < lastStop; along += spacing) {
    const { x, z } = path.at(along), cell = key(x, z);
    const previous = cells.get(cell);
    const sample = { x, z, along };
    if (previous) previous.push(sample);
    else cells.set(cell, [sample]);
  }
  return ({ x, z }: DrivePoint) => {
    // This public path begins at the departure platform, with no mapped layover approach.
    if (origin && Math.hypot(origin.x - x, origin.z - z) <= 105) return firstStop;
    if (Math.hypot(terminal.x - x, terminal.z - z) <= 350) return;
    let nearest: { x: number; z: number; along: number } | undefined;
    let closest = 110;
    for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      for (const at of cells.get(key(x + dx * cellSize, z + dz * cellSize)) ?? []) {
        const gap = Math.hypot(at.x - x, at.z - z);
        if (gap >= closest) continue;
        nearest = at;
        closest = gap;
      }
    }
    if (!nearest) return;
    for (const behind of [155 + seed % 45, 220, 280]) {
      const along = Math.max(0, nearest.along - behind);
      const start = path.at(along), gap = Math.hypot(start.x - x, start.z - z);
      if (gap >= 135 && gap <= 290 && lastStop - along > 35 && path.length - along > 140 && !occupiedTrafficZones(path, along).length) return along;
    }
  };
}

function routeKey(id: string) {
  if (/^relation\/\d+$/.test(id)) return Number(id.split('/')[1]);
  if (!/^nsk-registry\/[^/]+\/(outbound|inbound)$/.test(id)) return NaN;
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return -(hash >>> 0) - 1;
}

export function makeNetworkBusRoutes(network: PublicTransitNetwork | undefined, roads: readonly Way[],
  existingRelations: readonly number[], signals?: MappedSignalSites,
  localRoads?: (x: number, z: number) => readonly Way[] | undefined, detailedRoads: readonly Way[] = [], detailedPaths: readonly Way[] = []): ScheduledBusRoute[] {
  if (network?.schemaVersion !== 1 || network.crs !== 'EPSG:32644' ||
      network.origin?.easting !== 622720 || network.origin?.northing !== 6099712 ||
      !Array.isArray(network.routes) || !Array.isArray(network.stops)) return [];
  const data = addSouthernTransit(network);
  const stopsById = new Map(data.stops.map(stop => [stop.id, stop]));
  const planBerth = makeBusBerthPlanner(roads);
  const localPlanners = new WeakMap<readonly Way[], ReturnType<typeof makeBusBerthPlanner>>();
  const existing = new Set(existingRelations);
  const busRoutes = data.routes.filter(route => route.mode === 'bus' &&
    Array.isArray(route.path) && route.path.length >= 2 && route.path.every(isPoint) &&
    Array.isArray(route.roadStopPositions) && route.roadStopPositions.every(isPoint) &&
    Array.isArray(route.stopIds) && route.roadStopPositions.length === route.stopIds.length &&
    /^\d{1,5}\p{L}?$/u.test(route.ref) && typeof route.to === 'string');
  const directedEdges = new Set(busRoutes.flatMap(({ path }) =>
    path.slice(1).map((point, index) => edgeKey(path[index], point))));
  const preferredLane = roadLaneLookup(roads);
  const corridorLane = corridorLaneLookup(detailedRoads);
  const planDetailedBerth = detailedRoads.length ? makeBusBerthPlanner(detailedRoads, detailedPaths) : undefined;
  return busRoutes.flatMap(route => {
    const relation = routeKey(route.id);
    const southern = south.routes.some(item => item.id === route.id);
    const registry = route.id.startsWith('nsk-registry/54AV34-0116/') || southern;
    if (!Number.isSafeInteger(relation) || existing.has(relation)) return [];
    const center = route.path.filter((point, i) => !i || distance(point, route.path[i - 1]) > .02);
    if (center.length < 2) return [];
    const geometry = polyline(center);
    const flagged = route.provenance?.unmappedBoardingStopIds;
    const unmappedBoarding = new Set(Array.isArray(flagged) ? flagged : []);
    const stops = projectStops(geometry.vertices, route.roadStopPositions, registry)
      .map((stop, index) => ({ ...stop, platform: unmappedBoarding.has(route.stopIds[index]) ? undefined : stopsById.get(route.stopIds[index]),
        name: stopsById.get(route.stopIds[index])?.name ?? '', roadStop: route.roadStopPositions[index] }))
      .filter(({ gap, name }) => gap <= 0.5 && name.length > 0);
    if (stops.length < 2) return [];

    const laneOffset = (a: Point, b: Point) => preferredLane(a, b) ??
      (registry ? corridorLane(a, b) : undefined) ??
      (directedEdges.has(edgeKey(b, a)) ? 1.56 : undefined);
    const lane = center.map((point, index) => {
      const before = center[Math.max(0, index - 1)], after = center[Math.min(center.length - 1, index + 1)];
      // A shared vertex keeps the incoming road's lane offset, as in the
      // ambient route builder. The OSM export can differ by a centimetre.
      const historicalTwoLane = southern && Math.hypot(point[0] - 11342, point[1] - 20817) < 80 &&
        (point[1] >= (point[0] - 11315.18) * 1.242 + 20784.03 - .35 ||
          point[1] > 20810);
      const offset = historicalTwoLane ? 1.6 : laneOffset(before, point) ?? laneOffset(point, after) ??
        (southern && index > 0 && distance(before, point) < 6 && index === center.length - 1
          ? laneOffset(center[index - 2] ?? before, before) ?? 0 : 0);
      const span = distance(before, after);
      return span < .01 ? point : [point[0] - (after[1] - before[1]) * offset / span,
        point[1] + (after[0] - before[0]) * offset / span] as Point;
    });
    const mapped = polyline(lane);
    const stations = stops.map(({ along, segment, name, platform, roadStop }) => {
      const a = geometry.vertices[segment - 1], b = geometry.vertices[segment];
      const offset = (along - a.start) / b.length;
      const laneStart = mapped.vertices[segment - 1], laneEnd = mapped.vertices[segment];
      return { at: laneStart.start + (laneEnd.start - laneStart.start) * offset, name, platform, roadStop };
    }).filter(({ at }, i, all) => !i || at - all[i - 1].at >= 9);
    if (stations.length < 2) return [];

    const throughService = (route.ref === '34' || southern) && !route.partial && registry;
    // Municipal through services use one path. Other records retain existing saved slots.
    const output: ScheduledBusRoute[] = [];
    for (let first = 0; first < stations.length - 1;) {
      let last = throughService ? stations.length - 1 : first + 1;
      while (last + 1 < stations.length && stations[last + 1].at - stations[first].at < 2300) last++;
      const start = Math.max(0, stations[first].at - 145);
      // Keep following the mapped road after the last section stop. End
      // outside the district that could dispatch the bus, with no lane layover.
      const end = Math.min(mapped.path.length, stations[last].at + 420);
      const path: TrafficPath = {
        length: end - start, crossings: [],
        at: at => mapped.path.at(clamp(at, 0, end - start) + start),
        speedLimitAt: at => mapped.path.speedLimitAt(clamp(at, 0, end - start) + start),
      };
      if (signals) mapBusCrossings(path, signals);
      const section = stations.slice(first, last + 1);
      const startsRoute = first === 0;
      const endsRoute = last === stations.length - 1;
      const berthOptions = (index: number) => ({
        linkedPlatform: registry,
        endpoint: registry && startsRoute && index === 0 ? 'origin' as const :
          registry && endsRoute && index === section.length - 1 ? 'terminal' as const : undefined,
      });
      const berths = section.map((stop, index) => stop.platform?.kind === 'platform' && isPoint(stop.platform.position)
        ? planBerth(path, stop.at - start, stop.roadStop, [stop.platform], berthOptions(index)) ??
          (registry ? planDetailedBerth?.(path, stop.at - start, stop.roadStop, [stop.platform], berthOptions(index)) : undefined)
        : undefined);
      if (path.length >= 170 && !trafficGates(path).some(crossing => crossing.clear === path.length)) output.push({
        relation, routeNumber: route.ref, destination: (southern ? route.to || section.at(-1)!.name : section.at(-1)!.name).slice(0, 80),
        ...(throughService ? { throughService } : {}),
        partial: route.partial || first > 0 || last < stations.length - 1,
        requiresBerth: true,
        stations: section.map((stop, index) => berths[index]?.station ?? stop.at - start), berths, stopNames: section.map(stop => stop.name),
        initial: [0], path, dispatch: dispatchNear(path, Math.abs(relation) + first, section.at(-1)!.at - start,
          throughService ? berths[0]?.station ?? section[0].at - start : undefined),
        ...(localRoads ? { resolveBerth(index: number) {
          if (berths[index]) return berths[index];
          const stop = section[index], platform = stop?.platform;
          if (platform?.kind !== 'platform' || !isPoint(platform.position)) return;
          const loaded = localRoads(...stop.roadStop);
          if (!loaded?.length || loaded === roads) return;
          let plan = localPlanners.get(loaded);
          if (!plan) { plan = makeBusBerthPlanner(loaded, detailedPaths); localPlanners.set(loaded, plan); }
          return plan(path, stop.at - start, stop.roadStop, [platform], berthOptions(index));
        } } : {}),
      });
      first = last;
    }
    return output;
  });
}
