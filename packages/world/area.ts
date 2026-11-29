import { theatreGardenPaths } from './theatre-paths';
import { containsGroundBox, landmarkLocal, memorialDais, memorialPlacement, operaDoorWallX, operaPlacement, operaLanding } from './street-levels';
export type Point = [number, number];
export interface Surface {
  id: string;
  kind: string;
  rings: Point[][];
  name?: string;
  water?: string;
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
  bridge?: boolean;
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
  playableCells?: { size: number; ids: string[] };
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
type Solid = { surface: Surface; box: ReturnType<typeof polyBounds> };
const collisionBin = 32;

export class StreetMap {
  private solids = new Map<string, Solid[]>();
  private street: Way[];
  private green: Surface[];
  private hardscape: Surface[];
  private coverage?: { size: number; ids: Set<string> };
  private rivers: Solid[];
  private bridges: Way[];
  private memorial?: Surface;
  constructor(public data: Square) {
    const alleys=theatreGardenPaths(data);
    if(alleys.length)this.data={...data,paths:[...data.paths,...alleys]};
    if (data.playableCells) this.coverage = { size: data.playableCells.size, ids: new Set(data.playableCells.ids) };
    for (const surface of data.buildings) {
      if (!(surface.baseHeight < 1.7)) continue;
      const box = polyBounds(surface.rings[0]), solid = { surface, box };
      for (let ix = Math.floor(box.minX / collisionBin); ix <= Math.floor(box.maxX / collisionBin); ix++) {
        for (let iz = Math.floor(box.minZ / collisionBin); iz <= Math.floor(box.maxZ / collisionBin); iz++) {
          const key = `${ix},${iz}`;
          const entries = this.solids.get(key) ?? [];
          entries.push(solid);
          this.solids.set(key, entries);
        }
      }
    }
    this.street = data.roads.filter((w) => !w.layer || w.layer === 0);
    this.memorial = data.surfaces.find((s) => s.kind === 'memorial');
    this.hardscape = data.surfaces.filter((s) => ['parking', 'paving', 'memorial'].includes(s.kind));
    this.green = data.surfaces.filter((s) => ['park', 'grass', 'wood'].includes(s.kind));
    this.rivers = data.surfaces.filter(surface => surface.kind === 'water' && surface.water === 'river')
      .map(surface => ({ surface, box: polyBounds(surface.rings[0]) }));
    this.bridges = [...data.roads, ...data.paths].filter(way => way.bridge);
  }
  covered(x: number, z: number, r = 0): boolean {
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
    if (this.coverage) {
      const { size, ids } = this.coverage;
      if (!ids.has(`c${Math.floor(x / size)}_${Math.floor(z / size)}`)) return false;
      for (let ix = Math.floor((x - r) / size); ix <= Math.floor((x + r) / size); ix++) {
        for (let iz = Math.floor((z - r) / size); iz <= Math.floor((z + r) / size); iz++) {
          if (ids.has(`c${ix}_${iz}`)) continue;
          const dx = Math.max(ix * size - x, x - (ix + 1) * size, 0);
          const dz = Math.max(iz * size - z, z - (iz + 1) * size, 0);
          if (dx * dx + dz * dz < r * r) return false;
        }
      }
    }
    return true;
  }
  open(x: number, z: number, r = 0.28): boolean {
    return this.openAt(x, z, r, false);
  }
  drivingOpen(x: number, z: number, r: number): boolean {
    return this.openAt(x, z, r, true);
  }
  private openAt(x: number, z: number, r: number, byCar: boolean): boolean {
    if (!this.covered(x, z, r)) return false;
    const inRiver = this.rivers.some(({ surface, box }) =>
      x >= box.minX - r && x <= box.maxX + r && z >= box.minZ - r && z <= box.maxZ + r &&
      (insideSurface(x, z, surface) || r > 0 && surface.rings.some(ring =>
        ring.some((point, i) => segmentDistance(x, z, point, ring[(i + 1) % ring.length]) < r))));
    if (inRiver && !this.bridges.some(way => way.points.slice(1).some((point, i) =>
      segmentDistance(x, z, way.points[i], point) <= Math.max(0, way.width / 2 - r)))) return false;
    // Inner granite dais. The OSM outline also contains low walkable paving.
    if (this.memorial) {
      const local = landmarkLocal(memorialPlacement, x, z);
      if (containsGroundBox(memorialDais, local.x, local.z, r)) return false;
    }
    const margin = r > 0 ? r : 0;
    for (let ix = Math.floor((x - margin) / collisionBin); ix <= Math.floor((x + margin) / collisionBin); ix++) {
      for (let iz = Math.floor((z - margin) / collisionBin); iz <= Math.floor((z + margin) / collisionBin); iz++) {
        for (const { surface, box } of this.solids.get(`${ix},${iz}`) ?? []) {
          if (x < box.minX - r || x > box.maxX + r || z < box.minZ - r || z > box.maxZ + r) continue;
          if (byCar && surface.id === OPERA_ID) {
            const local = landmarkLocal(operaPlacement, x, z);
            // The mapped outline follows the stair edge. The wall behind the
            // portico is recessed; its piers remain in the vehicle heightfield.
            if (Math.abs(local.z - operaLanding.z) + r <= operaLanding.depth / 2 && local.x + r < operaDoorWallX) continue;
          }
          if (insideSurface(x, z, surface)) return false;
          if (r > 0 && surface.rings.some(ring =>
            ring.some((p, i) => segmentDistance(x, z, p, ring[(i + 1) % ring.length]) < r))) return false;
        }
      }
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
