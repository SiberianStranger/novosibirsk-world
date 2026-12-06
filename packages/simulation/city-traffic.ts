import { makeBusBerthPlanner, type BusBerth, type BusPlatform } from './bus-berth';
import type { Point, Square, Way } from '../world/area';
import { confirmedCrossings } from '../world/pedestrian-crossings';
import type { DrivePoint, DrivePose, TrafficPath, TrafficSeed } from './driving';
import { vehicleFootprint } from './driving';
import { vazModelAt } from './vaz-profiles';

interface LaneRun {
  start: number;
  length: number;
  point: Point;
  direction: Point;
  yaw: number;
  speedLimit: number;
  curb: number;
  transfer: boolean;
  passingOffset?: number;
}

type Road = Way & { junction?: string; access?: string };
interface OrientedRoad { road: Road; points: Point[]; transfer?: true }
type LaneVertex = { point: Point; limit: number; curb: number; transfer: boolean; passingOffset?: number };

// A negative way ID reverses the point order. A tuple selects an inclusive
// range when the route joins a mapped way between its end nodes.
const corridors = [
  { ways: [138097969, 173152690, 173152691, 1026597859, 173152688, 378307480], phase: 1, counts: [8, 8], cruise: 14 },
  { ways: [91833465, 1026597862, 173302579, 264491952], phase: 1, counts: [8, 8], cruise: 14 },
  { ways: [[222857786, 17, 14], [38907481, 22, 11], 25926779, 173152694, 55883939,
    55883785, 55883787, 392111040, 54263765, 392111039], phase: 0, counts: [6], cruise: 13.8 },
  { ways: [[35135152, 1, 0], [91837653, 1, 0], [417185471, 2, 0], [417185497, 0, 2],
    [673316179, 0, 1], [673316184, 0, 4], [1165036389, 1, 0], [1165036390, 2, 0], [23293096, 2, 0],
    -25786660, 54179104, 173152697, -25657620, -138362440, -138362441, -172805396, -172805394, -172805395,
    -172805393, -132903876, -132903879, -1130684495, -132905065, -25657592, -389191733,
    26004804, 1026597864, 448085386, 306633437, 26004805, 54672533, 120056209, 25926911], phase: 0, counts: [5], cruise: 11.2 },
] as const;

const between = (a: Point, b: Point, t: number): Point =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const metres = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function allowed(road: Road, reverse: boolean) {
  const direction = road.oneway ?? (road.junction === 'roundabout' ? 'yes' : 'no');
  return reverse ? !['yes', '1', 'true'].includes(direction) : direction !== '-1';
}

const oriented = (road: Road, reverse: boolean): OrientedRoad =>
  ({ road, points: reverse ? [...road.points].reverse() : road.points });

function routeBoundary(roads: readonly Road[], coverage?: Square['playableCells'], minWidth = 0) {
  const mask = coverage && new Set(coverage.ids);
  const covered = ([x, z]: Point) => !mask || mask.has(`c${Math.floor(x / coverage!.size)}_${Math.floor(z / coverage!.size)}`);
  const byStart = new Map<string, OrientedRoad[]>(), byFinish = new Map<string, OrientedRoad[]>();
  const keyFor = ([x, z]: Point) => `${x},${z}`;
  if (mask) {
    for (const road of roads) {
      if (road.width < minWidth || road.kind === 'service' || ['no', 'private'].includes(road.access ?? '')) continue;
      for (const reverse of [false, true]) {
        if (!allowed(road, reverse)) continue;
        const { points } = oriented(road, reverse);
        for (let i = 1; i < points.length; i++) {
          const segment = { road, points: [points[i - 1], points[i]] };
          for (const [table, location] of [[byStart, points[i - 1]], [byFinish, points[i]]] as const) {
            const key = keyFor(location), entries = table.get(key) ?? [];
            entries.push(segment);
            table.set(key, entries);
          }
        }
      }
    }
  }
  function extendToEdge(route: OrientedRoad[], before: boolean) {
    if (!mask) return true;
    const end = route.at(before ? 0 : -1)!;
    const endpoint = end.points.at(before ? 0 : -1)!;
    if (!covered(endpoint)) return true;
    const segments = before ? byFinish : byStart;
    type Search = { point: Point; previous: Point; cost: number; via?: OrientedRoad; parent?: Search };
    const queue: Search[] = [{ point: endpoint, previous: end.points.at(before ? 1 : -2)!, cost: 0 }];
    const visited = new Set<string>();
    while (queue.length) {
      queue.sort((a, b) => b.cost - a.cost);
      const step = queue.pop()!;
      if (!covered(step.point)) {
        const tail: OrientedRoad[] = [];
        for (let current: Search | undefined = step; current?.via; current = current.parent)
          tail.push({ ...current.via, transfer: true });
        if (before) route.unshift(...tail);
        else route.push(...tail.reverse());
        return true;
      }
      const key = keyFor(step.point), from = `${keyFor(step.previous)}>${key}`;
      if (visited.has(from)) continue;
      visited.add(from);
      for (const candidate of segments.get(key) ?? []) {
        const next = candidate.points[before ? 0 : 1];
        const ax = step.point[0] - step.previous[0], az = step.point[1] - step.previous[1];
        const bx = next[0] - step.point[0], bz = next[1] - step.point[1];
        const length = Math.hypot(bx, bz);
        if (length < 0.02 || ax * bx + az * bz < -.65 * Math.hypot(ax, az) * length) continue;
        queue.push({ point: next, previous: step.point, via: candidate, parent: step,
          cost: step.cost + length + (candidate.road.name === (step.via?.road ?? end.road).name ? 0 : 30) });
      }
    }
    return false;
  }
  return { covered, extendToEdge };
}

function lanesAcross(road: Way) {
  const tagged = Number(road.lanes);
  // The untagged Krasny Prospekt connector continues three lanes between
  // OSM ways 378307480 and 91833466 at the same 9.6 m road width.
  if (!tagged && road.id === 'way/91833671' && road.oneway === 'yes' && road.width === 9.6) return 3;
  return tagged > 0 ? tagged : ['yes', '1', 'true', '-1'].includes(road.oneway ?? '') ? 1 : 2;
}

function laneOffset(road: Way, divided: boolean, lane: number) {
  const lanes = lanesAcross(road);
  const width = road.width / lanes;
  if (divided) {
    const oneWay = ['yes', '1', 'true', '-1'].includes(road.oneway ?? '') || (road as Road).junction === 'roundabout';
    if (oneWay) {
      const center = (lanes - 1) / 2;
      return (Math.min(lanes - 1, Math.floor(center) + lane) - center) * width;
    }
    // Boundary extensions may join a two-way street. Split its two directions
    // physically, and merge the parallel tracks when each side has one lane.
    const available = Math.max(1, Math.floor(lanes / 2));
    return ((lanes % 2 ? 1 : 0.5) + Math.min(lane, available - 1)) * width;
  }
  return lanes === 1 ? 0 : (lanes % 2 ? 1 : 0.5) * width;
}

function roadSpeed(road: Way) {
  const classKph = road.kind === 'primary' ? 50 : road.kind === 'secondary' ? 40 :
    road.kind.endsWith('_link') ? 24 : 33;
  const tagged = Number(road.maxspeed);
  return Math.min(classKph, tagged > 0 ? tagged : Infinity) / 3.6;
}

function clipLane(points: LaneVertex[], size: number, covered: (point: Point) => boolean) {
  let best = points, bestLength = 0, part: LaneVertex[] = [], length = 0;
  for (let i = 1; i < points.length; i++) {
    const { point: a } = points[i - 1], { point: b } = points[i];
    const seams = new Set([0, 1]);
    for (const axis of [0, 1] as const) {
      const low = Math.min(a[axis], b[axis]), high = Math.max(a[axis], b[axis]);
      for (let edge = Math.floor(low / size) + 1; edge * size < high; edge++) {
        seams.add((edge * size - a[axis]) / (b[axis] - a[axis]));
      }
    }
    const sorted = [...seams].sort((x, y) => x - y);
    for (let j = 1; j < sorted.length; j++) {
      const low = sorted[j - 1], high = sorted[j];
      if (!covered(between(a, b, (low + high) / 2))) {
        part = [];
        length = 0;
        continue;
      }
      if (!part.length) part.push({ ...points[i - 1], point: between(a, b, low) });
      part.push({ ...points[i], point: between(a, b, high) });
      length += metres(a, b) * (high - low);
      if (length > bestLength) {
        best = part;
        bestLength = length;
      }
    }
  }
  return best;
}

function buildLane(ways: OrientedRoad[], divided: boolean, laneIndex: number,
  coverage?: { size: number; covered: (point: Point) => boolean }, curbLane = false) {
  const centerline = ways.flatMap((way, index) =>
    way.points.slice(index ? 1 : 0).map((point) => ({
      point, offset: curbLane && !way.transfer ? way.road.width / 2 * (1 - 1 / lanesAcross(way.road)) :
        laneOffset(way.road, divided, laneIndex), width: way.road.width, limit: roadSpeed(way.road), transfer: !!way.transfer,
      passingOffset: divided && laneIndex === 1 && !way.transfer &&
        ['yes', '1', 'true'].includes(way.road.oneway ?? '') && lanesAcross(way.road) >= 2
        ? laneOffset(way.road, true, 1) - laneOffset(way.road, true, 0) : undefined,
    })),
  ).filter(({ point }, index, vertices) => !index || metres(point, vertices[index - 1].point) > 0.02);
  const lane = centerline.map(({ point, offset, width, limit, transfer, passingOffset }, i) => {
    const a = centerline[Math.max(0, i - 1)].point, b = centerline[Math.min(i + 1, centerline.length - 1)].point;
    const length = metres(a, b) || 1;
    return { point: [point[0] - (b[1] - a[1]) * offset / length,
      point[1] + (b[0] - a[0]) * offset / length] as Point, limit, curb: width / 2 - offset + 0.6, transfer, passingOffset };
  });
  const smooth = lane.flatMap((vertex, i): LaneVertex[] => {
    const { point } = vertex;
    const prev = lane[i - 1]?.point, next = lane[i + 1]?.point;
    if (!prev || !next) return [vertex];
    const before = between(point, prev, Math.min(0.4, 3.5 / metres(point, prev)));
    const after = between(point, next, Math.min(0.4, 3.5 / metres(point, next)));
    const inward = Math.atan2(point[0] - prev[0], point[1] - prev[1]);
    const outward = Math.atan2(next[0] - point[0], next[1] - point[1]);
    const turn = Math.abs(Math.atan2(Math.sin(outward - inward), Math.cos(outward - inward)));
    const limit = Math.min(vertex.limit, Math.max(4.5, 9.5 / Math.sqrt(Math.max(0.4, turn * 2.1))));
    return [0, 0.25, 0.5, 0.75, 1].map((t) =>
      ({ ...vertex, point: between(between(before, point, t), between(point, after, t), t), limit }));
  });
  const points = coverage ? clipLane(smooth, coverage.size, coverage.covered) : smooth;
  // Clear the body beyond the streamed road boundary before leaving or joining.
  const first = points[0], last = points[points.length - 1];
  const exitLength = curbLane ? 24 : 8;
  const extend = (from: typeof first, to: typeof first) =>
    ({ ...from, point: between(from.point, to.point, -exitLength / metres(from.point, to.point)) });
  points.unshift(extend(first, points[1]));
  points.push(extend(last, points[points.length - 2]));
  let start = 0;
  const runs = points.slice(1).flatMap(({ point: end, limit, transfer, passingOffset }, i): LaneRun[] => {
    const { point, curb } = points[i], length = metres(point, end);
    if (length < 0.001) return [];
    const speedLimit = length > 8 ? limit : Math.min(points[i].limit, limit);
    const dx = (end[0] - point[0]) / length, dz = (end[1] - point[1]) / length;
    const run: LaneRun = { start, length, point, direction: [dx, dz], yaw: Math.atan2(dx, dz),
      speedLimit, curb, transfer: transfer || points[i].transfer,
      passingOffset: passingOffset === points[i].passingOffset ? passingOffset : undefined };
    start += length;
    return [run];
  });
  const length = start;
  const lastRun = runs.length - 1;
  let lastIdx = 0;
  function runIndexAt(distance: number) {
    const cur = runs[lastIdx];
    if (distance >= cur.start && distance <= cur.start + cur.length) return lastIdx;
    if (lastIdx < lastRun && distance > cur.start + cur.length && distance <= runs[lastIdx + 1].start + runs[lastIdx + 1].length)
      return ++lastIdx;
    let low = 0, high = lastRun;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (runs[mid].start + runs[mid].length < distance) low = mid + 1;
      else high = mid;
    }
    lastIdx = low;
    return low;
  }
  function runAt(distance: number) {
    return runs[runIndexAt(distance)];
  }
  const path: TrafficPath = {
    length, endsAtBoundary: true, crossings: [],
    speedLimitAt: (distance) => runs[runIndexAt(distance)].speedLimit,
    ...(divided && laneIndex === 1 ? { passingLaneAt: (distance: number) => runs[runIndexAt(distance)].passingOffset } : {}),
    at(distance) {
      const idx = runIndexAt(distance);
      const run = runs[idx];
      const rel = distance - run.start;
      const x = run.point[0] + run.direction[0] * rel;
      const z = run.point[1] + run.direction[1] * rel;
      if (rel >= 1 && rel <= run.length - 1) return { x, z, yaw: run.yaw };
      const dA = distance - 1, dB = distance + 1;
      let ai = idx;
      while (ai > 0 && runs[ai - 1].start + runs[ai - 1].length >= dA) ai--;
      const rA = runs[ai];
      const ax = rA.point[0] + rA.direction[0] * (dA - rA.start);
      const az = rA.point[1] + rA.direction[1] * (dA - rA.start);
      let bi = idx;
      while (bi < lastRun && runs[bi].start + runs[bi].length < dB) bi++;
      const rB = runs[bi];
      const bx = rB.point[0] + rB.direction[0] * (dB - rB.start);
      const bz = rB.point[1] + rB.direction[1] * (dB - rB.start);
      return { x, z, yaw: Math.atan2(bx - ax, bz - az) };
    },
  };
  return { path, runs, curbAt: (distance: number) => runAt(distance).curb };
}

function stationAlong(path: TrafficPath, point: Point) {
  let station = 0, closest = Infinity;
  for (let i = 0; i < path.length; i += 2) {
    const { x, z } = path.at(i);
    const distance = (x - point[0]) ** 2 + (z - point[1]) ** 2;
    if (distance < closest) {
      closest = distance;
      station = i;
    }
  }
  return { station, gap: Math.sqrt(closest) };
}

export function isChapelTrafficJunction({ x, z }: DrivePoint) {
  return Math.hypot(x - 94, z - 212) < 40;
}

function reserveKrasnyLaneMerge(path: TrafficPath) {
  const { station, gap } = stationAlong(path, [243, 1594]);
  if (gap > 5 || station < 27 || path.length - station < 27) return;
  // At ways 509742823 and 309686448 the trajectories converge through a bend.
  // A bus sweeps across the sedan lane, so both approaches share a reservation.
  path.yields = [{ distance: station, stop: station - 24, clear: station + 23,
    phase: 1, junction: -1, exclusive: true, unsignalized: true }];
}

function reserveRouteTapers(path: TrafficPath) {
  const tapers = [
    { point: [301.3, 1334] as Point, direction: -1, junction: -4 },
    { point: [292, 1576] as Point, direction: 1, junction: -5 },
    { point: [-1330, -691] as Point, direction: -1, junction: -6 },
  ];
  for (const { point, direction, junction } of tapers) {
    const { station, gap } = stationAlong(path, point);
    if (gap > 6 || station < 23 || path.length - station < 24 || Math.cos(path.at(station).yaw) * direction < .65)
      continue;
    // The two offsets converge here before separating again. Enter the
    // constriction only after the previous body has cleared its exit.
    (path.yields ??= []).push({ distance: station, stop: station - 20, clear: station + 23,
      phase: 1, junction, exclusive: true, unsignalized: true });
  }
}

export const kalininaWestMerge = -2;
export const kalininaSouthFork = -3;

function reserveKalininaCirculation(path: TrafficPath, inbound: boolean) {
  // Cars from the west join the circulating lane. At the south fork, a
  // separate circulating movement continues around the ring past the exit.
  const point: Point = inbound ? [-627.55, -3366.45] : [-611.95, -3405.6];
  const { station, gap } = stationAlong(path, point);
  const clearance = inbound ? 35 : 23;
  if (gap > (inbound ? 2.65 : 4.1) || station < 19 || path.length - station < clearance) return;
  (path.yields ??= []).push({ distance: station, stop: station - (inbound ? 18 : 15), clear: station + clearance,
    phase: 1, junction: inbound ? kalininaWestMerge : kalininaSouthFork,
    exclusive: true, unsignalized: true });
}

export interface ScheduledBusRoute {
  path: TrafficPath;
  routeNumber?: string;
  relation?: number;
  stations: number[];
  berths?: readonly (BusBerth | undefined)[];
  requiresBerth?: boolean;
  resolveBerth?(stop: number): BusBerth | undefined;
  stopNames?: string[];
  initial: number[];
  destination: string;
  partial?: boolean;
  throughService?: boolean;
  /** Additional mapped services may start in the player's wider district. */
  dispatch?(observer: DrivePoint): number | undefined;
}

/** Consecutive way members from OSM relations 1694925 and 1694926. */
export function makeScheduledBusRoutes(roads: readonly Way[], coverage?: Square['playableCells'], platforms: readonly BusPlatform[] = []): ScheduledBusRoute[] {
  const planBerth = makeBusBerthPlanner(roads);
  const western = [25657592, 132905065, 1130684495, 132903879, 132903876, 172805393, 172805395,
    172805394, 172805396, 138362441, 138362440];
  const runs = [
    { ids: [...western, 56239540, 1136381606, 173302579, 264491952, 130618745,
      138097968, 1028682513, 93333339, 56179210, 1421789846, 521706066],
      core: ['way/25657592', 'way/264491952'],
      stations: [[-107.42, -207.12], [58.91, 102.43], [112.01, 409.91]] as Point[],
      stopNames: ['Площадь Ленина', 'Дом Ленина', 'Кинотеатр Маяковского'],
      supplementary: [[211.64, 947.74], [277.51, 1398.77]] as Point[],
      relation: 1694925, near: [-138, -218] as Point, destination: 'Цветной проезд',
      signals: [{ point: [77, 205] as Point, phase: 1 as const, offset: 13, junctions: [2], exclusive: true }] },
    { ids: [215285376, 250099448, 250099443, 1026597860, 1028682512, 93333370,
      138097969, 173152690, 173152691, 173152696, -25657620, ...[...western].reverse().map((id) => -id), -389191733, 26004804],
      core: ['way/138097969', 'way/25657592'],
      stations: [[165.39, 529.89], [83.53, 119.05], [-107.42, -207.12]] as Point[],
      stopNames: ['Кинотеатр Маяковского', 'Дом Ленина', 'Площадь Ленина'],
      supplementary: [[237.59, 937.48], [304.78, 1397.26]] as Point[],
      relation: 1694926, near: [51, -47] as Point, destination: 'Новосибирск-Главный',
      signals: [{ point: [106, 215] as Point, phase: 1 as const, offset: 13, junctions: [0], exclusive: true },
        // The bus turns into westbound Lenina. Wait while still parallel to
        // Krasny, with a complete bus length clear of the turn and crosswalk.
        { point: [0, -210] as Point, phase: 1 as const, offset: 32, junctions: [1, 3], exclusive: true }] },
  ];
  const available = new Map(roads.map((road) => [road.id, road as Road]));
  const { covered, extendToEdge } = routeBoundary([...available.values()], coverage, 4.4);
  const laneCoverage = coverage && { size: coverage.size, covered };
  const directions = runs.flatMap(({ ids, core, stations, stopNames, supplementary, relation, near, destination, signals }) => {
    const selected = ids.map((id) => {
      const road = available.get('way/' + Math.abs(id));
      if (!road || road.points.length < 2 || !allowed(road, id < 0)) return undefined;
      return oriented(road, id < 0);
    });
    if (selected.some((road) => !road)) return [];
    const ways = selected as OrientedRoad[];
    if (ways.some((road, i) => i > 0 && metres(ways[i - 1].points.at(-1)!, road.points[0]) > 0.15)) return [];
    for (const before of [true, false]) {
      // Optional OSM tails can end inside the loaded map at a source seam.
      // Keep the service stops and try the last connected public departure.
      while (!extendToEdge(ways, before)) {
        if (ways.at(before ? 0 : -1)!.road.id === core[before ? 0 : 1]) return [];
        if (before) ways.shift();
        else ways.pop();
      }
    }
    const { path } = buildLane(ways, false, 0, laneCoverage, true);
    reserveKrasnyLaneMerge(path);
    reserveRouteTapers(path);
    if (coverage && [0, path.length].some((distance) => {
      const { x, z } = path.at(distance);
      return covered([x, z]);
    })) return [];
    const projectStop = (point: Point, name: string) => ({ ...stationAlong(path, point), name, point });
    const inRoute = ({ station, gap }: { station: number; gap: number }) =>
      station > 10 && path.length - station > 10 && gap < 14;
    const stops = stations.map((point, index) => projectStop(point, stopNames[index]))
      .filter(inRoute).sort((a, b) => a.station - b.station);
    if (stops.length !== stations.length) return [];
    for (const { point, phase, offset, junctions, exclusive } of signals) {
      const { station: distance, gap } = stationAlong(path, point);
      if (gap < 13 && distance > offset && distance < path.length - 14)
        path.crossings.push({ distance, phase, stop: distance - offset, clear: distance + 14, junctions, exclusive });
    }
    const first = stationAlong(path, near).station;
    // Keep two initial approaches to the center even when the exterior
    // transfer is long. The other buses start along the wider corridor.
    const spacing = Math.min(620, path.length / 4);
    const rest = [path.length - spacing, path.length * 0.31, path.length * 0.57];
    const initial = [first, ...rest.map((offset) => (first + offset) % path.length)];
    function stopGeometry(list: typeof stops) {
      const berths = list.map(stop => planBerth(path, stop.station, stop.point,
        platforms.filter(platform => platform.name === stop.name)));
      return { berths, requiresBerth: platforms.length > 0, stations: list.map((stop, index) => berths[index]?.station ?? stop.station),
        stopNames: list.map(stop => stop.name) };
    }
    const base = { path, routeNumber: '8', relation, ...stopGeometry(stops), initial, destination };
    const expanded = [...stops, ...supplementary.map((point, index) =>
      projectStop(point, index === 0 ? 'Площадь Свердлова' : 'Колыванская улица')).filter(inRoute)]
      .sort((a, b) => a.station - b.station);
    const outbound = relation === 1694925;
    // The ordered relations for both services share these directed ways and public stops.
    const added = [
      { routeNumber: '21', relation: outbound ? 13766528 : 13766533, destination: outbound ? 'УМ-3' : destination, phase: .13 },
      { routeNumber: '54', relation: outbound ? 13761755 : 13761757, destination: outbound ? 'Улица Твардовского' : destination, phase: .24 },
    ].map(({ phase, ...service }) => ({
      ...base, ...service, ...stopGeometry(expanded),
      initial: [phase, phase + .48].map(offset => (first + path.length * offset) % path.length),
    }));
    return [{ base, added }];
  });
  return [...directions.map(direction => direction.base), ...directions.flatMap(direction => direction.added)];
}

type LineRun = Pick<LaneRun, 'start' | 'length' | 'point' | 'direction'>;

function intersect(a: LineRun, b: LineRun) {
  const [ax, az] = a.direction, [bx, bz] = b.direction;
  const det = ax * bz - az * bx;
  if (Math.abs(det) < 0.4) return;
  const dx = b.point[0] - a.point[0], dz = b.point[1] - a.point[1];
  const s = (dx * bz - dz * bx) / det, t = (dx * az - dz * ax) / det;
  if (s >= 0 && s <= a.length && t >= 0 && t <= b.length) return [a.start + s, b.start + t] as const;
}

export function makeCityTraffic(roads: readonly Way[], paths: readonly Way[] = [], coverage?: Square['playableCells']) {
  const index = new Map(roads.map((road) => [road.id, road as Road]));
  const continuations = roads.filter((road) => road.name).flatMap((road) =>
    [false, true].filter((reverse) => allowed(road, reverse)).map((reverse) => oriented(road, reverse)),
  );
  const { covered, extendToEdge } = routeBoundary([...index.values()], coverage);
  function extend(route: OrientedRoad[], before: boolean) {
    const near = before ? 0 : -1, far = before ? -1 : 0;
    const used = new Set(route.map(({ road }) => road.id));
    for (;;) {
      const end = route.at(near)!;
      const position = end.points.at(near)!;
      if (!covered(position)) break;
      const choices = continuations.filter(({ road, points }) => road.name === end.road.name &&
        !used.has(road.id) && metres(points.at(far)!, position) <= 0.15);
      if (choices.length !== 1) break;
      const [next] = choices;
      used.add(next.road.id);
      if (before) route.unshift(next);
      else route.push(next);
    }
  }
  const lanes = corridors.flatMap(({ ways, phase, counts, cruise }, corridor) => {
    const connected = ways.map((leg) => {
      const id = typeof leg === 'number' ? Math.abs(leg) : leg[0];
      const road = index.get('way/' + id);
      const reverse = typeof leg === 'number' ? leg < 0 : leg[1] > leg[2];
      if (!road || !allowed(road, reverse)) return undefined;
      if (typeof leg === 'number') return oriented(road, reverse);
      const [, first, last] = leg;
      if (Math.max(first, last) >= road.points.length) return undefined;
      const points = road.points.slice(Math.min(first, last), Math.max(first, last) + 1);
      return { road, points: reverse ? points.reverse() : points };
    });
    if (connected.some((way) => !way || way.points.length < 2)) return [];
    const route = connected as NonNullable<(typeof connected)[number]>[];
    if (route.some((way, i) => i && metres(route[i - 1].points.at(-1)!, way.points[0]) > 0.15)) return [];
    extend(route, true);
    extend(route, false);
    if (!extendToEdge(route, true) || !extendToEdge(route, false)) return [];
    const laneCoverage = coverage ? { size: coverage.size, covered } : undefined;
    return counts.map((count, index) => ({ phase, count, cruise, corridor, index,
      ...buildLane(route, counts.length > 1, index, laneCoverage) }));
  });
  for (const { path } of lanes) {
    reserveKrasnyLaneMerge(path);
    reserveRouteTapers(path);
  }
  // Residential one-way ways 29276716 and 1078422677 share the north portal bend.
  for (const { path, corridor } of lanes) {
    if (corridor > 1) continue;
    reserveKalininaCirculation(path, corridor === 1);
    const { station, gap } = stationAlong(path, [-657.39, -3402.29]);
    if (gap < 5 && station > 47 && station + 38 < path.length)
      path.merge = { id: 0, stop: station - 47, clear: station + 38 };
  }
  const junctions: { point: Point; lanes: Map<(typeof lanes)[number], { first: number; last: number }> }[] = [];
  for (const northSouth of lanes.filter(({ phase }) => phase === 1)) {
    for (const eastWest of lanes.filter(({ phase }) => phase === 0)) {
      for (const a of northSouth.runs) {
        for (const b of eastWest.runs) {
          // Boundary transfers carry the continuous route without inferring new signal sites.
          if (a.transfer || b.transfer) continue;
          const intersection = intersect(a, b);
          if (!intersection) continue;
          const [s, t] = intersection;
          const { x, z } = northSouth.path.at(s);
          const point: Point = [x, z];
          let junction = junctions.find((site) => metres(site.point, point) < 11);
          if (!junction) {
            junction = { point, lanes: new Map() };
            junctions.push(junction);
          }
          for (const [lane, distance] of [[northSouth, s], [eastWest, t]] as const) {
            const span = junction.lanes.get(lane);
            junction.lanes.set(lane, { first: Math.min(span?.first ?? distance, distance),
              last: Math.max(span?.last ?? distance, distance) });
          }
        }
      }
    }
  }
  junctions.forEach(({ point, lanes }, junction) => {
    // Turning scheduled buses sweep across the waiting lines at the chapel.
    // Give their full body room between the two staggered carriageways.
    const chapel = isChapelTrafficJunction({ x: point[0], z: point[1] });
    const exit = chapel ? 9 : 6.5;
    for (const [lane, { first, last }] of lanes) {
      // Route 5 crosses both carriageways, runs south briefly, then turns
      // east into the theatre approach. Leave its complete rear swing free.
      const northbound = lane.phase === 1 && Math.cos(lane.path.at(first).yaw) < 0;
      const entrance = chapel ? northbound ? 22 : 12 : 6.5;
      lane.path.crossings.push({
        distance: (first + last) / 2, phase: lane.phase, junction, stop: first - entrance, clear: last + exit,
      });
    }
  });
  for (const { path: footway, phase } of confirmedCrossings({ paths })) {
    for (let i = 1; i < footway.points.length; i++) {
      const point = footway.points[i - 1], end = footway.points[i], length = metres(point, end);
      if (length < 0.02) continue;
      const walk: LineRun = { point, length, start: 0, direction: [(end[0] - point[0]) / length, (end[1] - point[1]) / length] };
      for (const lane of lanes) {
        if (lane.phase === phase) continue;
        for (const run of lane.runs) {
          const hit = intersect(run, walk);
          if (!hit) continue;
          const [distance] = hit;
          const gate = lane.path.crossings.find((crossing) => Math.abs(crossing.distance - distance) < 26);
          if (!gate) continue;
          gate.stop = Math.min(gate.stop!, distance - 5.2);
          gate.clear = Math.max(gate.clear!, distance + 5.2);
          const walks = gate.walkLinks ??= [];
          if (!walks.includes(footway.id)) walks.push(footway.id);
        }
      }
    }
  }
  const seeds: TrafficSeed[] = lanes.flatMap(({ path, count, cruise, index, phase, corridor }) => {
    const roster: TrafficSeed[] = Array.from({ length: count }, (_, i) => ({
      path, distance: path.length * (i + 0.32 + index * 0.43) / count,
      cruise: cruise - ((i * 7 + index * 2) % 5) * 0.28,
    }));
    // Keep moving cars near the two central approaches as through routes grow.
    const plaza = path.crossings.find(({ distance }) => {
      const point = path.at(distance);
      return Math.hypot(point.x - 12, point.z + 212) < 45;
    });
    const chapel = phase === 1 && path.crossings.find(({ distance }) => {
      const { x, z, yaw } = path.at(distance);
      return Math.cos(yaw) < 0 && Math.hypot(x - 95, z - 211) < 32;
    });
    const startingDistances = plaza ? (phase === 1 ? [54 + index * 17, 114 + index * 19] : [63])
      .map((before) => plaza.stop! - before) : [];
    if (chapel) startingDistances.push(chapel.stop! - 54 - index * 17);
    const placed = new Set<TrafficSeed>();
    for (const distance of startingDistances) {
      if (distance < 12 || roster.some((seed) => placed.has(seed) && Math.abs(seed.distance - distance) < 20)) continue;
      const seed = roster.filter((seed) => !placed.has(seed))
        .sort((a, b) => Math.abs(a.distance - distance) - Math.abs(b.distance - distance))[0];
      seed.distance = distance;
      seed.speed = 0.68 * Math.min(seed.cruise, path.speedLimitAt?.(distance) ?? Infinity);
      placed.add(seed);
    }
    if (corridor === 0) {
      // Insert into a free interval on the two northbound lanes. Keep the
      // existing fleet spacing at the southern approach and shared merge.
      const distances = [0, ...roster.map(seed => seed.distance), path.length].sort((a, b) => a - b);
      let gap = 0, distance = 0;
      for (let i = 1; i < distances.length; i++) {
        const width = distances[i] - distances[i - 1];
        if (width <= gap) continue;
        gap = width;
        distance = distances[i - 1] + gap / 2;
      }
      if (gap > 20) roster.push({ path, distance, cruise: cruise - .56 });
    }
    return roster;
  });
  const signals = junctions.flatMap(({ lanes }, junction) => {
    const approaches = new Map([...lanes.keys()].sort((a, b) => a.index - b.index).map((lane) => [lane.corridor, lane]));
    return [...approaches.values()].map(({ path, curbAt, phase }) => {
      const stop = path.crossings.find((crossing) => crossing.junction === junction)!.stop!;
      const { x, z, yaw } = path.at(stop);
      const curb = curbAt(stop);
      return { phase, pose: { x: x - Math.cos(yaw) * curb, z: z + Math.sin(yaw) * curb, yaw } };
    });
  });
  const plazaJunctions = junctions.flatMap(({ point }, index) =>
    metres(point, [12, -212]) < 24 ? [index] : []);
  for (const { path, phase } of lanes) {
    if (phase !== 0) continue;
    const plaza = path.crossings.filter(crossing => {
      const { x, z, yaw } = path.at(crossing.distance);
      return Math.sin(yaw) < -.8 && Math.hypot(x - 12, z + 212) < 24;
    });
    if (!plaza.length && plazaJunctions.length >= 2) {
      const { station, gap } = stationAlong(path, [7, -213]);
      // This mapped connector approaches from the same lane before turning
      // north. Its transfer segments have no inferred intersection gates.
      if (gap < 4 && Math.sin(path.at(station).yaw) < -.8 && station > 36 && station + 24 < path.length)
        path.crossings.push({ distance: station, stop: station - 36, clear: station + 24,
          phase, junctions: plazaJunctions, exclusive: true });
      continue;
    }
    if (plaza.length < 2) continue;
    // A bus turning west across the two carriageways shares the whole box
    // with the through lane. A car must not queue in the gap between gates.
    const first = plaza.reduce((a, b) => a.distance < b.distance ? a : b);
    first.junctions = plaza.flatMap(crossing => crossing.junction === undefined ? [] : [crossing.junction]);
    first.stop = Math.min(...plaza.map(crossing => crossing.stop!));
    first.clear = Math.max(...plaza.map(crossing => crossing.clear!));
    first.walkLinks = [...new Set(plaza.flatMap(crossing => crossing.walkLinks ?? []))];
    path.crossings = path.crossings.filter(crossing => crossing === first || !plaza.includes(crossing));
  }
  // Insert one additional car on each mapped approach to the square. Keep
  // existing IDs and reserve a full following interval at the initial pose.
  const existing = seeds.flatMap(seed => vehicleFootprint(seed.path.at(seed.distance)));
  let sharedWestApproachSeeded = false;
  for (const { path, cruise } of lanes) {
    const crossing = path.crossings.find(gate => {
      const { x, z } = path.at(gate.distance);
      return Math.hypot(x - 12, z + 212) < 32;
    });
    if (!crossing) continue;
    const occupied = seeds.filter(seed => seed.path === path);
    const westbound = crossing.phase === 0 && Math.sin(path.at(crossing.distance).yaw) < -.8;
    const stations = westbound && sharedWestApproachSeeded
      ? [28, 45, 66, 80, 110].map(gap => crossing.clear! + gap)
      : [29, 89, 145, 53, 117, 174, 197].map(gap => crossing.stop! - gap);
    const distance = stations.find(at => at > 15 && at < path.length - 15 && occupied.every(seed => Math.abs(seed.distance - at) > 18) &&
        [-7, 0, 7].every(advance => vehicleFootprint(path.at(at + advance)).every(disc =>
          existing.every(other => Math.hypot(other.x - disc.x, other.z - disc.z) >= other.radius + disc.radius + .32))));
    if (distance === undefined) continue;
    sharedWestApproachSeeded ||= westbound;
    seeds.push({ path, distance, cruise: cruise - .56, speed: 5.6 });
    existing.push(...vehicleFootprint(path.at(distance)));
  }
  seeds.forEach((seed, index) => { seed.model = vazModelAt(index); });
  return { seeds, signals };
}
