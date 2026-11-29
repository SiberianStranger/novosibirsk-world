import type { Point, Way } from '../world/area';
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

interface OrientedRoad { road: Way; points: Point[] }

// The divided Krasny approaches and two mapped cross streets. A negative way
// ID means travel against the point order on a two-way street.
const corridors = [
  { ways: [138097969, 173152690, 173152691, 1026597859, 173152688, 378307480], phase: 1, counts: [8, 8], cruise: 14 },
  { ways: [91833465, 1026597862, 173302579, 264491952], phase: 1, counts: [8, 8], cruise: 14 },
  { ways: [25926779, 173152694, 55883939, 55883785, 55883787, 392111040, 54263765, 392111039], phase: 0, counts: [6], cruise: 13.8 },
  { ways: [-25786660, 54179104, 173152697, -25657620, -138362440, -138362441,
    -172805396, -172805394, -172805395, -172805393, -132903876], phase: 0, counts: [5], cruise: 11.2 },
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

function buildLane(ways: OrientedRoad[], divided: boolean, laneIndex: number) {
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
  const points = lane.flatMap((vertex, i) => {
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

export function makeCityTraffic(roads: readonly Way[], paths: readonly Way[] = []) {
  const index = new Map(roads.map((road) => [road.id, road]));
  const allowed = (road: Way, reverse: boolean) =>
    reverse ? !['yes', '1', 'true'].includes(road.oneway ?? '') : road.oneway !== '-1';
  const oriented = (road: Way, reverse: boolean): OrientedRoad =>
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
  const lanes = corridors.flatMap(({ ways, phase, counts, cruise }, corridor) => {
    const connected = ways.map((id) => {
      const way = index.get('way/' + Math.abs(id));
      return way && allowed(way, id < 0) ? oriented(way, id < 0) : undefined;
    });
    if (connected.some((way) => !way || way.points.length < 2)) return [];
    const route = connected as NonNullable<(typeof connected)[number]>[];
    if (route.some((way, i) => i && metres(route[i - 1].points.at(-1)!, way.points[0]) > 0.15)) return [];
    extend(route, true);
    extend(route, false);
    return counts.map((count, index) => ({ phase, count, cruise, corridor, index, ...buildLane(route, counts.length > 1, index) }));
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
