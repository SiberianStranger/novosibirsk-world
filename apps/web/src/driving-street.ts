import { insideSurface, segmentDistance, type Point, type Square, type Surface } from '../../../packages/world/area';
import { plazaPavingId } from '../../../packages/world/street-levels';

interface Segment { a: Point; b: Point; name: string; radius: number }
const cell = 64;
export const leninSquare = 'lenin-square';
export class StreetLabel {
  private world?: Square;
  private plaza?: Surface;
  private grid = new Map<string, Segment[]>();
  private shown: string | undefined;
  private candidate = '';
  private since = 0;

  reset() { this.shown = undefined; this.candidate = ''; }

  private index(world: Square) {
    this.grid.clear();
    this.world = world;
    this.plaza = world.surfaces.find(({ id }) => id === plazaPavingId);
    this.reset();
    for (const way of world.roads) {
      if (!way.name || way.bridge || (way.layer ?? 0) !== 0) continue;
      const major = ['trunk', 'primary', 'secondary'].includes(way.kind);
      const radius = way.width / 2 + (major ? 19 : 12);
      for (let i = 1; i < way.points.length; i++) {
        const a = way.points[i-1], b = way.points[i];
        const segment = { a, b, name: way.name, radius };
        for (let x = Math.floor((Math.min(a[0], b[0])-radius)/cell); x <= Math.floor((Math.max(a[0], b[0])+radius)/cell); x++) {
          for (let z = Math.floor((Math.min(a[1], b[1])-radius)/cell); z <= Math.floor((Math.max(a[1], b[1])+radius)/cell); z++) {
            const key = x + ',' + z;
            let group = this.grid.get(key);
            if (!group) this.grid.set(key, group = []);
            group.push(segment);
          }
        }
      }
    }
  }

  private streetAt(x: number, z: number) {
    if (this.plaza) {
      const edge = this.plaza.rings[0];
      const padding = this.shown === leninSquare ? 1.5 : 0.75;
      if (insideSurface(x, z, this.plaza) ||
          edge.some((point, i) => segmentDistance(x, z, point, edge[(i + 1) % edge.length]) <= padding))
        return leninSquare;
    }
    let best = Infinity;
    let name = '';
    for (const segment of this.grid.get(Math.floor(x/cell) + ',' + Math.floor(z/cell)) ?? []) {
      const distance = segmentDistance(x, z, segment.a, segment.b);
      const score = distance - (segment.name === this.shown ? 2.25 : 0);
      if (distance <= segment.radius && score < best) {
        best = score;
        name = segment.name;
      }
    }
    return name;
  }

  update(world: Square, x: number, z: number, time: number) {
    if (this.world !== world) this.index(world);
    const name = this.streetAt(x, z);
    if (name !== this.candidate) { this.candidate = name; this.since = time; }
    if (this.shown === undefined || time - this.since >= 1200) this.shown = name;
    return this.shown;
  }
}
