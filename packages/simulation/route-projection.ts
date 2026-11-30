import type { TrafficPath } from './driving';

/** Use the previous route cursor to disambiguate nearby parallel segments. */
export function projectingDistance(path: { length: number; at(distance: number): Pick<ReturnType<TrafficPath['at']>, 'x' | 'z'> },
  distance: number, position: { x: number; z: number }) {
  let best = distance, error = Infinity;
  const lower = Math.max(0, distance - 5), upper = Math.min(path.length, distance + 9);
  for (let d = lower; d < upper; d += 1) {
    const next = Math.min(upper, d + 1), a = path.at(d), b = path.at(next);
    const dx = b.x - a.x, dz = b.z - a.z, squared = dx * dx + dz * dz;
    const t = squared > 0 ? Math.max(0, Math.min(1, ((position.x - a.x) * dx + (position.z - a.z) * dz) / squared)) : 0;
    const gap = (position.x - a.x - t * dx) ** 2 + (position.z - a.z - t * dz) ** 2;
    if (gap < error) { best = d + (next - d) * t; error = gap; }
  }
  return best;
}
