import type { Point, Way } from '../world/area';
import type { DrivePose, TrafficPath, TrafficSeed } from './driving';

interface LaneRun {
  start: number;
  length: number;
  point: Point;
  direction: Point;
}

type Road = Way & { oneway?: string };
interface OrientedRoad { road: Road; points: Point[] }

// A negative way ID reverses the point order. A tuple selects an inclusive
// range when the route joins a mapped way between its end nodes.
const corridors = [
  { ways: [138097969, 173152690, 173152691, 1026597859, 173152688, 378307480], phase: 1, count: 4, cruise: 9 },
  { ways: [91833465, 1026597862, 173302579, 264491952], phase: 1, count: 4, cruise: 9 },
  { ways: [[222857786, 17, 14], [38907481, 22, 11], 25926779, 173152694, 55883939,
    55883785, 55883787, 392111040, 54263765, 392111039], phase: 0, count: 3, cruise: 8.4 },
  { ways: [[35135152, 1, 0], [91837653, 1, 0], [417185471, 2, 0], [417185497, 0, 2],
    [673316179, 0, 1], [673316184, 0, 4], [1165036389, 1, 0], [1165036390, 2, 0], [23293096, 2, 0],
    -25786660, 54179104, 173152697, -25657620, -138362440, -138362441, -172805396, -172805394, -172805395,
    -172805393, -132903876, -132903879, -1130684495, -132905065, -25657592, -389191733,
    26004804, 1026597864, 448085386, 306633437, 26004805, 54672533, 120056209, 25926911], phase: 0, count: 2, cruise: 8.1 },
] as const;

const between = (a: Point, b: Point, t: number): Point =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const metres = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function buildLane(ways: OrientedRoad[]) {
  const centerline = ways.flatMap((way, index) =>
    way.points.slice(index ? 1 : 0).map((point) => ({ point, offset: Math.min(2.4, way.road.width * 0.22) })),
  ).filter(({ point }, index, vertices) => !index || metres(point, vertices[index - 1].point) > 0.02);
  const lane = centerline.map(({ point, offset }, i): Point => {
    const a = centerline[Math.max(0, i - 1)].point, b = centerline[Math.min(i + 1, centerline.length - 1)].point;
    const length = metres(a, b) || 1;
    return [point[0] - (b[1] - a[1]) * offset / length, point[1] + (b[0] - a[0]) * offset / length];
  });
  const points = lane.flatMap((point, i): Point[] => {
    const prev = lane[i - 1], next = lane[i + 1];
    if (!prev || !next) return [point];
    const before = between(point, prev, Math.min(0.4, 3.5 / metres(point, prev)));
    const after = between(point, next, Math.min(0.4, 3.5 / metres(point, next)));
    return [0, 0.25, 0.5, 0.75, 1].map((t) => between(between(before, point, t), between(point, after, t), t));
  });
  // Clear the body beyond the streamed road boundary before leaving or joining.
  const first = points[0], last = points[points.length - 1];
  points.unshift(between(first, points[1], -8 / metres(first, points[1])));
  points.push(between(last, points[points.length - 2], -8 / metres(last, points[points.length - 2])));
  let start = 0;
  const runs = points.slice(1).flatMap((end, i): LaneRun[] => {
    const point = points[i], length = metres(point, end);
    if (length < 0.001) return [];
    const run: LaneRun = { start, length, point, direction: [(end[0] - point[0]) / length, (end[1] - point[1]) / length] };
    start += length;
    return [run];
  });
  const length = start;
  function position(distance: number): Point {
    let low = 0, high = runs.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (runs[mid].start + runs[mid].length < distance) low = mid + 1;
      else high = mid;
    }
    const { point, direction, start } = runs[low];
    return [point[0] + direction[0] * (distance - start), point[1] + direction[1] * (distance - start)];
  }
  const path: TrafficPath = {
    length, endsAtBoundary: true, crossings: [],
    at(distance) {
      const [x, z] = position(distance);
      const a = position(distance - 1), b = position(distance + 1);
      return { x, z, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
    },
  };
  return { path, runs };
}

function intersect(a: LaneRun, b: LaneRun) {
  const [ax, az] = a.direction, [bx, bz] = b.direction;
  const det = ax * bz - az * bx;
  if (Math.abs(det) < 0.4) return;
  const dx = b.point[0] - a.point[0], dz = b.point[1] - a.point[1];
  const s = (dx * bz - dz * bx) / det, t = (dx * az - dz * ax) / det;
  if (s >= 0 && s <= a.length && t >= 0 && t <= b.length) return [a.start + s, b.start + t] as const;
}

export function makeCityTraffic(roads: readonly Way[]) {
  const index = new Map(roads.map((road) => [road.id, road as Road]));
  const allowed = (road: Road, reverse: boolean) =>
    reverse ? !['yes', '1', 'true'].includes(road.oneway ?? '') : road.oneway !== '-1';
  const oriented = (road: Road, reverse: boolean): OrientedRoad =>
    ({ road, points: reverse ? [...road.points].reverse() : road.points });
  const continuations = roads.filter((road) => road.name).flatMap((road) =>
    [false, true].filter((reverse) => allowed(road, reverse)).map((reverse) => oriented(road, reverse)),
  );
  function extend(route: OrientedRoad[], before: boolean) {
    const near = before ? 0 : -1, far = before ? -1 : 0;
    const used = new Set(route.map(({ road }) => road.id));
    for (;;) {
      const end = route.at(near)!;
      const position = end.points.at(near)!;
      const choices = continuations.filter(({ road, points }) => road.name === end.road.name &&
        !used.has(road.id) && metres(points.at(far)!, position) <= 0.15);
      if (choices.length !== 1) break;
      const [next] = choices;
      used.add(next.road.id);
      if (before) route.unshift(next);
      else route.push(next);
    }
  }
  const lanes = corridors.flatMap(({ ways, ...corridor }) => {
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
    return [{ ...corridor, ...buildLane(route) }];
  });
  let junction = 0;
  for (const northSouth of lanes.filter(({ phase }) => phase === 1)) {
    for (const eastWest of lanes.filter(({ phase }) => phase === 0)) {
      for (const a of northSouth.runs) {
        for (const b of eastWest.runs) {
          const intersection = intersect(a, b);
          if (!intersection) continue;
          const [s, t] = intersection;
          if (northSouth.path.crossings.some(({ distance }) => Math.abs(distance - s) < 4) ||
              eastWest.path.crossings.some(({ distance }) => Math.abs(distance - t) < 4)) continue;
          northSouth.path.crossings.push({ distance: s, phase: 1, junction, stop: s - 6.5, clear: s + 6.5 });
          eastWest.path.crossings.push({ distance: t, phase: 0, junction, stop: t - 6.5, clear: t + 6.5 });
          junction++;
        }
      }
    }
  }
  const seeds: TrafficSeed[] = lanes.flatMap(({ path, count, cruise }) =>
    Array.from({ length: count }, (_, i) => ({ path, distance: path.length * (i + 0.36) / count, cruise })),
  );
  const signals = lanes.flatMap(({ path }): { pose: DrivePose; phase: 0 | 1 }[] =>
    path.crossings.map(({ stop, phase }) => {
      const { x, z, yaw } = path.at(stop!);
      return { phase, pose: { x: x + Math.cos(yaw) * 5, z: z - Math.sin(yaw) * 5, yaw } };
    }),
  );
  return { seeds, signals };
}
