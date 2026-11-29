import type { Point, Square, Way } from '../world/area';
import { confirmedCrossings } from '../world/pedestrian-crossings';
import type { DrivePose, TrafficPath, TrafficSeed } from './driving';

interface LaneRun {
  start: number;
  length: number;
  point: Point;
  direction: Point;
  speedLimit: number;
  curb: number;
}

type Road = Way & { junction?: string; access?: string };
interface OrientedRoad { road: Road; points: Point[] }
type LaneVertex = { point: Point; limit: number; curb: number };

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

function lanesAcross(road: Way) {
  const tagged = Number(road.lanes);
  return tagged > 0 ? tagged : ['yes', '1', 'true', '-1'].includes(road.oneway ?? '') ? 1 : 2;
}

function laneOffset(road: Way, divided: boolean, lane: number) {
  const lanes = lanesAcross(road);
  const width = road.width / lanes;
  if (divided) return lane * width;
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
  coverage?: { size: number; covered: (point: Point) => boolean }) {
  const centerline = ways.flatMap((way, index) =>
    way.points.slice(index ? 1 : 0).map((point) => ({
      point, offset: laneOffset(way.road, divided, laneIndex), width: way.road.width, limit: roadSpeed(way.road),
    })),
  ).filter(({ point }, index, vertices) => !index || metres(point, vertices[index - 1].point) > 0.02);
  const lane = centerline.map(({ point, offset, width, limit }, i) => {
    const a = centerline[Math.max(0, i - 1)].point, b = centerline[Math.min(i + 1, centerline.length - 1)].point;
    const length = metres(a, b) || 1;
    return { point: [point[0] - (b[1] - a[1]) * offset / length,
      point[1] + (b[0] - a[0]) * offset / length] as Point, limit, curb: width / 2 - offset + 0.6 };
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
  const extend = (from: typeof first, to: typeof first) =>
    ({ ...from, point: between(from.point, to.point, -8 / metres(from.point, to.point)) });
  points.unshift(extend(first, points[1]));
  points.push(extend(last, points[points.length - 2]));
  let start = 0;
  const runs = points.slice(1).flatMap(({ point: end, limit }, i): LaneRun[] => {
    const { point, curb } = points[i], length = metres(point, end);
    if (length < 0.001) return [];
    const speedLimit = length > 8 ? limit : Math.min(points[i].limit, limit);
    const run: LaneRun = { start, length, point, direction: [(end[0] - point[0]) / length, (end[1] - point[1]) / length],
      speedLimit, curb };
    start += length;
    return [run];
  });
  const length = start;
  function runAt(distance: number) {
    let low = 0, high = runs.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (runs[mid].start + runs[mid].length < distance) low = mid + 1;
      else high = mid;
    }
    return runs[low];
  }
  function position(distance: number): Point {
    const { point, direction, start } = runAt(distance);
    return [point[0] + direction[0] * (distance - start), point[1] + direction[1] * (distance - start)];
  }
  const path: TrafficPath = {
    length, endsAtBoundary: true, crossings: [],
    speedLimitAt: (distance) => runAt(distance).speedLimit,
    at(distance) {
      const [x, z] = position(distance);
      const a = position(distance - 1), b = position(distance + 1);
      return { x, z, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
    },
  };
  return { path, runs, curbAt: (distance: number) => runAt(distance).curb };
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
  const allowed = (road: Road, reverse: boolean) => {
    const direction = road.oneway ?? (road.junction === 'roundabout' ? 'yes' : 'no');
    return reverse ? !['yes', '1', 'true'].includes(direction) : direction !== '-1';
  };
  const oriented = (road: Road, reverse: boolean): OrientedRoad =>
    ({ road, points: reverse ? [...road.points].reverse() : road.points });
  const continuations = roads.filter((road) => road.name).flatMap((road) =>
    [false, true].filter((reverse) => allowed(road, reverse)).map((reverse) => oriented(road, reverse)),
  );
  const mask = coverage ? new Set(coverage.ids) : null;
  const covered = ([x, z]: Point) => !mask || mask.has(`c${Math.floor(x / coverage!.size)}_${Math.floor(z / coverage!.size)}`);
  const byStart = new Map<string, OrientedRoad[]>(), byFinish = new Map<string, OrientedRoad[]>();
  const keyFor = ([x, z]: Point) => `${x},${z}`;
  if (mask) {
    for (const road of index.values()) {
      if (road.kind === 'service' || ['no', 'private'].includes(road.access ?? '')) continue;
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
  function extendToEdge(route: OrientedRoad[], before: boolean) {
    if (!mask) return;
    const end = route.at(before ? 0 : -1)!;
    const endpoint = end.points.at(before ? 0 : -1)!;
    if (!covered(endpoint)) return;
    const segments = before ? byFinish : byStart;
    type Search = { point: Point; previous: Point; cost: number; via?: OrientedRoad; parent?: Search };
    const queue: Search[] = [{ point: endpoint, previous: end.points.at(before ? 1 : -2)!, cost: 0 }];
    const visited = new Set<string>();
    while (queue.length && visited.size < 2_500) {
      queue.sort((a,b) => b.cost - a.cost);
      const step = queue.pop()!;
      if (!covered(step.point)) {
        const tail: OrientedRoad[] = [];
        for (let current: Search | undefined = step; current?.via; current = current.parent) tail.push(current.via);
        if (before) route.unshift(...tail);
        else route.push(...tail.reverse());
        return;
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
    extendToEdge(route, true);
    extendToEdge(route, false);
    const laneCoverage = coverage ? { size: coverage.size, covered } : undefined;
    return counts.map((count, index) => ({ phase, count, cruise, corridor, index,
      ...buildLane(route, counts.length > 1, index, laneCoverage) }));
  });
  const junctions: { point: Point; lanes: Map<(typeof lanes)[number], { first: number; last: number }> }[] = [];
  for (const northSouth of lanes.filter(({ phase }) => phase === 1)) {
    for (const eastWest of lanes.filter(({ phase }) => phase === 0)) {
      for (const a of northSouth.runs) {
        for (const b of eastWest.runs) {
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
  junctions.forEach(({ lanes }, junction) => {
    for (const [lane, { first, last }] of lanes) {
      lane.path.crossings.push({
        distance: (first + last) / 2, phase: lane.phase, junction, stop: first - 6.5, clear: last + 6.5,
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
        }
      }
    }
  }
  const seeds: TrafficSeed[] = lanes.flatMap(({ path, count, cruise, index }) =>
    Array.from({ length: count }, (_, i) => ({
      path, distance: path.length * (i + 0.32 + index * 0.43) / count,
      cruise: cruise - ((i * 7 + index * 2) % 5) * 0.28,
    })),
  );
  const signals = junctions.flatMap(({ lanes }, junction) => {
    const approaches = new Map([...lanes.keys()].sort((a, b) => a.index - b.index).map((lane) => [lane.corridor, lane]));
    return [...approaches.values()].map(({ path, curbAt, phase }) => {
      const stop = path.crossings.find((crossing) => crossing.junction === junction)!.stop!;
      const { x, z, yaw } = path.at(stop);
      const curb = curbAt(stop);
      return { phase, pose: { x: x + Math.cos(yaw) * curb, z: z - Math.sin(yaw) * curb, yaw } };
    });
  });
  return { seeds, signals };
}
