import { segmentDistance, type Point, type Square, type Way } from './area';

// Crossing ways confirmed against the late-summer overhead view of the square.
// The phase identifies the parallel vehicle approach that shares its green.
const confirmed = new Map<string, 0 | 1>([
  ['way/448509197', 0], // Krasny Prospekt north of Ordzhonikidze.
  ['way/77790910', 1],  // Ordzhonikidze at the metro entrance.
]);

export function confirmedCrossings(world: { paths: readonly Way[] }) {
  return world.paths.flatMap((path) => {
    const phase = confirmed.get(path.id);
    return path.footway === 'crossing' && !(path.layer ?? 0) && phase !== undefined ? [{ path, phase }] : [];
  });
}

export interface WalkLine {
  length: number;
  points: readonly Point[];
  at(distance: number): { point: Point; yaw: number };
}

export function crossingClear(line: WalkLine, distance: number,
  vehicles: readonly { x: number; z: number; radius: number; pedestrian?: boolean }[]) {
  if (distance > 0 && distance < line.length) return true;
  const nextPoints = line.points.slice(1);
  return !vehicles.some(car => !car.pedestrian && nextPoints.some((point, i) =>
    segmentDistance(car.x, car.z, line.points[i], point) < car.radius + 0.40));
}

export function advanceWalkLink(line: WalkLine, distance: number, travel: number, permitted: boolean) {
  if (!permitted && (distance === 0 || distance === line.length)) return distance;
  return Math.max(0, Math.min(line.length, distance + travel));
}

export function walkLine(points: readonly Point[]): WalkLine {
  let length = 0;
  const segments = points.slice(1).flatMap(([x, z], i) => {
    const a = points[i], dx = x - a[0], dz = z - a[1];
    const span = Math.hypot(dx, dz);
    if (!span) return [];
    const start = length;
    length += span;
    return [{ a, dx, dz, start, end: length, yaw: Math.atan2(dx, dz) }];
  });
  return {
    length, points,
    at(distance) {
      const segment = segments.find(({ end }) => distance < end) ?? segments.at(-1)!;
      const { a, dx, dz, start, end, yaw } = segment;
      const t = Math.max(0, Math.min(1, (distance - start) / (end - start)));
      return { point: [a[0] + dx * t, a[1] + dz * t], yaw };
    },
  };
}

type RoadStrip = { a: Point; b: Point; halfWidth: number };

function roadStrips(roads: readonly Way[]) {
  return roads.filter((road) => !road.layer).flatMap((road) => road.points.slice(1)
    .map((end, i): RoadStrip => ({ a: road.points[i], b: end, halfWidth: road.width / 2 })),
  );
}

// Clip a segment against the same flat-sided road ribbon used by the renderer.
// Fractions describe the part of the original segment that lies on asphalt.
function clipStrip(a: Point, b: Point, road: RoadStrip, inset: number) {
  const x = road.b[0] - road.a[0], z = road.b[1] - road.a[1];
  const length = Math.hypot(x, z), width = road.halfWidth - inset;
  if (!length || width <= 0) return;
  const project = ([px, pz]: Point) => {
    const dx = px - road.a[0], dz = pz - road.a[1];
    return [(dx * x + dz * z) / length, (dx * z - dz * x) / length];
  };
  const [u, v] = project(a), [p, q] = project(b);
  let start = 0, end = 1;
  for (const [from, to, min, max] of [[u, p, inset, length - inset], [v, q, -width, width]]) {
    if (from === to) {
      if (from < min || from > max) return;
      continue;
    }
    const lo = (min - from) / (to - from), hi = (max - from) / (to - from);
    start = Math.max(start, Math.min(lo, hi));
    end = Math.min(end, Math.max(lo, hi));
  }
  if (start < end) return [start, end] as const;
}

export function makeCrossingPaint(world: Pick<Square, 'paths' | 'roads'>) {
  const strips = roadStrips(world.roads);
  return confirmedCrossings(world).map(({ path }) => {
    const route = walkLine(path.points);
    const stripes: { a: Point; b: Point; width: number }[] = [];
    const width = 0.46;
    for (let d = 0.35; d < route.length - 0.35; d += 0.93) {
      const { point: [x, z], yaw } = route.at(d);
      const dx = Math.cos(yaw) * 1.65, dz = -Math.sin(yaw) * 1.65;
      const a: Point = [x - dx, z - dz], b: Point = [x + dx, z + dz];
      // Leave enough margin for the thickness of the painted band.
      const intervals = strips.flatMap((strip) => {
        const span = clipStrip(a, b, strip, width / 2);
        return span ? [span] : [];
      }).sort((a, b) => a[0] - b[0]);
      let start = -1, end = -1;
      const point = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (const [lo, hi] of intervals) {
        if (lo <= end) end = Math.max(end, hi);
        else {
          if (start >= 0) stripes.push({ a: point(start), b: point(end), width });
          [start, end] = [lo, hi];
        }
      }
      if (start >= 0) stripes.push({ a: point(start), b: point(end), width });
    }
    return { id: path.id, stripes };
  });
}
