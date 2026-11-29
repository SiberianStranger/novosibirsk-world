import { theatreGardenPaths } from './theatre-paths';
export type Point = [number, number];
export interface Surface {
  id: string;
  kind: string;
  rings: Point[][];
  name?: string;
}
export interface Building extends Surface {
  height: number;
  baseHeight: number;
  levels?: number;
}
export interface Way {
  id: string;
  kind: string;
  points: Point[];
  width: number;
  layer?: number;
  name?: string;
  footway?: string;
  oneway?: string;
  lanes?: string;
  maxspeed?: string;
}
export interface Destination {
  position: Point;
  approachPosition?: Point;
  label: string;
}
export type PlaceId = 'monument' | 'novat' | 'metro';
export interface Square {
  id: string;
  schemaVersion: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  spawn: { position: Point; headingDeg: number };
  buildings: Building[];
  roads: Way[];
  paths: Way[];
  surfaces: Surface[];
  landmarks: Record<PlaceId, Destination>;
  points: { kind: string; position: Point; id: string }[];
}
export const WORLD_RELEASE = 'lenin-square-p1.1';
export const OPERA_ID = 'way/25642973';
export function insideRing(x: number, z: number, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i],
      [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
export function insideSurface(x: number, z: number, s: Surface) {
  return insideRing(x, z, s.rings[0]) && !s.rings.slice(1).some((r) => insideRing(x, z, r));
}
export function segmentDistance(x: number, z: number, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    len = dx * dx + dz * dz;
  const t = len ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
export function goal(s: Square, id: PlaceId): Point {
  const place = s.landmarks[id];
  return place.approachPosition ?? place.position;
}
export function polyBounds(ring: Point[]) {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(x, minX);
    maxX = Math.max(x, maxX);
    minZ = Math.min(z, minZ);
    maxZ = Math.max(z, maxZ);
  }
  return { minX, minZ, maxX, maxZ };
}
export class StreetMap {
  private solids: { surface: Surface; box: ReturnType<typeof polyBounds> }[];
  private street: Way[];
  private green: Surface[];
  private hardscape: Surface[];
  private memorial?: Surface;
  constructor(public data: Square) {
    const alleys=theatreGardenPaths(data);
    if(alleys.length)this.data={...data,paths:[...data.paths,...alleys]};
    this.solids = data.buildings
      .filter((b) => b.baseHeight < 1.7)
      .map((surface) => ({ surface, box: polyBounds(surface.rings[0]) }));
    this.street = data.roads.filter((w) => !w.layer || w.layer === 0);
    this.memorial = data.surfaces.find((s) => s.kind === 'memorial');
    this.hardscape = data.surfaces.filter((s) => ['parking', 'paving', 'memorial'].includes(s.kind));
    this.green = data.surfaces.filter((s) => ['park', 'grass', 'wood'].includes(s.kind));
  }
  open(x: number, z: number, r = 0.28): boolean {
    const b = this.data.bounds;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      x < b.minX + r ||
      x > b.maxX - r ||
      z < b.minZ + r ||
      z > b.maxZ - r
    )
      return false;
    // Inner granite dais. The OSM outline also contains low walkable paving.
    const dx = x - 78.25,
      dz = z + 115.34;
    if (
      Math.abs(dx * Math.cos(0.176) - dz * Math.sin(0.176)) < 4.6 + r &&
      dx * Math.sin(0.176) + dz * Math.cos(0.176) > -20.45 - r &&
      dx * Math.sin(0.176) + dz * Math.cos(0.176) < 19.05 + r
    )
      return false;
    for (const { surface, box } of this.solids) {
      if (x < box.minX - r || x > box.maxX + r || z < box.minZ - r || z > box.maxZ + r) continue;
      if (insideSurface(x, z, surface)) return false;
      if (
        r > 0 &&
        surface.rings.some((ring) =>
          ring.some((p, i) => segmentDistance(x, z, p, ring[(i + 1) % ring.length]) < r),
        )
      )
        return false;
    }
    return true;
  }
  elevation(x: number, z: number) {
    return this.memorial && insideSurface(x, z, this.memorial) ? 0.2 : 0;
  }
  ground(x: number, z: number): 'grass' | 'paving' | 'asphalt' {
    const near = (w: Way) =>
      w.points.slice(1).some((p, i) => segmentDistance(x, z, w.points[i], p) < w.width / 2);
    if (this.street.some(near)) return 'asphalt';
    if (this.data.paths.some(near) || this.hardscape.some((s) => insideSurface(x, z, s)))
      return 'paving';
    return this.green.some((s) => insideSurface(x, z, s)) ? 'grass' : 'paving';
  }
}
