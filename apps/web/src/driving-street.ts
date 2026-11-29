import { segmentDistance, type Point, type Way } from '../../../packages/world/area';

interface Segment { a: Point; b: Point; name: string; radius: number }
const cell = 64;
export class DrivingStreetLabel {
  private roads?: Way[];
  private grid = new Map<string, Segment[]>();
  private shown = '';
  private candidate = '';
  private since = 0;

  reset() { this.shown = ''; this.candidate = ''; }

  private index(roads: Way[]) {
    this.grid.clear();
    this.roads = roads;
    for (const way of roads) {
      if (!way.name || (way.layer ?? 0) !== 0) continue;
      const radius = Math.max(7, way.width / 2 + 3);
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

  update(roads: Way[], x: number, z: number, time: number) {
    if (this.roads !== roads) this.index(roads);
    let best = Infinity;
    let name = '';
    for (const segment of this.grid.get(Math.floor(x/cell) + ',' + Math.floor(z/cell)) ?? []) {
      const distance = segmentDistance(x, z, segment.a, segment.b);
      if (distance <= segment.radius && distance < best) {
        best = distance;
        name = segment.name;
      }
    }
    if (name !== this.candidate) { this.candidate = name; this.since = time; }
    if (!this.shown || time - this.since >= 1200) this.shown = name;
    return this.shown;
  }
}
