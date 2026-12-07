import {academyParking,academyIslandTop} from './academy-parking';
import {touchesPodorozhnik} from './centre-kiosk';
import { metroBuildingOpenings, metroRebuiltBuildingIds, metroStationOpening,
  metroStreetLevel, touchesMetroParapet } from './metro-entrances';
import { theatreGardenPaths } from './theatre-paths';
import { waterfrontProfile, winterWaterfrontBuildingIds, type WaterfrontProfile } from './waterfront';
import { hasStationCorridor, stationCourtHeight } from './station-corridor';
import type { RailInfrastructure } from './rail-infrastructure';
import { bridgeWalkDeck, closedObCrossingWater, historicBridgeExcluded, obBridgeUnderside, obDeckAt, obDeckHeight, rebuiltObSpan } from './ob-bridges';
import { containsGroundBox, curbExtraWidth, landmarkLocal, memorialApron, memorialApronHeight, memorialDais,
  memorialSurfaces, memorialRaisedSolids, memorialFigureSolids, memorialPlacement, operaDoorWallX, operaLampPlinths, operaLanding,
  operaPavement, operaPierPlinths, operaPlacement, plazaPavingId, streetLevels } from './street-levels';
export type Point = [number, number];
export interface Surface {
  id: string;
  kind: string;
  rings: Point[][];
  name?: string;
  water?: string;
}
export interface Building extends Surface {
  part?: boolean;
  heightSource?: string;
  height: number;
  baseHeight: number;
  levels?: number;
}
export interface Way {
  id: string;
  kind: string;
  points: Point[];
  width: number;
  surface?: string;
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
  if (!insideRing(x, z, s.rings[0])) return false;
  for (let i = 1; i < s.rings.length; i++) if (insideRing(x, z, s.rings[i])) return false;
  return true;
}
export function segmentDistance(x: number, z: number, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    len = dx * dx + dz * dz;
  const t = len ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
function nearSurfaceEdge(x: number, z: number, radius: number, surface: Surface) {
  const minX = x - radius, maxX = x + radius, minZ = z - radius, maxZ = z + radius;
  for (const ring of surface.rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if (a[0] < minX && b[0] < minX || a[0] > maxX && b[0] > maxX ||
        a[1] < minZ && b[1] < minZ || a[1] > maxZ && b[1] > maxZ) continue;
    if (segmentDistance(x, z, a, b) < radius) return true;
  }
  return false;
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

export function roadLookup(edges: readonly Pick<Way, 'points' | 'width'>[], margin = 0, boundary: 'open' | 'closed' = 'closed') {
  const size = 16;
  const cells = new Map<string, { a: Point; b: Point; radius: number }[]>();
  for (const { points, width } of edges) {
    const radius = width / 2 + margin;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      for (let x = Math.floor((Math.min(a[0], b[0]) - radius) / size); x <= Math.floor((Math.max(a[0], b[0]) + radius) / size); x++) {
        for (let z = Math.floor((Math.min(a[1], b[1]) - radius) / size); z <= Math.floor((Math.max(a[1], b[1]) + radius) / size); z++) {
          const key = `${x},${z}`;
          const segments = cells.get(key) ?? [];
          segments.push({ a, b, radius });
          cells.set(key, segments);
        }
      }
    }
  }
  return (x: number, z: number) => Boolean(cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`)?.some(
    ({ a, b, radius }) => {
      const distance = segmentDistance(x, z, a, b);
      return boundary === 'closed' ? distance <= radius : distance < radius;
    }));
}

function streetElevation(world: Square) {
  const academy=academyParking(world.surfaces);
  const road = world.roads.filter(way => (way.layer ?? 0) >= 0);
  const onRoad = roadLookup(road), onCurb = roadLookup(road, curbExtraWidth / 2);
  const onPath = roadLookup(world.paths.filter(way => (way.layer ?? 0) >= 0));
  const cells = new Map<string, { surface: Surface; height: number }[]>();
  for (const surface of world.surfaces) {
    const height = surface.id === plazaPavingId ? streetLevels.plaza :
      streetLevels[surface.kind as 'park' | 'wood' | 'grass' | 'parking' | 'paving'];
    if (height === undefined) continue;
    const bounds = polyBounds(surface.rings[0]);
    for (let x = Math.floor(bounds.minX / collisionBin); x <= Math.floor(bounds.maxX / collisionBin); x++) {
      for (let z = Math.floor(bounds.minZ / collisionBin); z <= Math.floor(bounds.maxZ / collisionBin); z++) {
        const key = `${x},${z}`;
        const entries = cells.get(key) ?? [];
        entries.push({ surface, height });
        cells.set(key, entries);
      }
    }
  }
  return (x: number, z: number) => {
    if(x>-35 && x<18 && z< -227 && z> -410 && academy?.onIsland(x,z))return academyIslandTop;
    let floor: number = onRoad(x, z) ? streetLevels.road : onCurb(x, z) ? streetLevels.curb : onPath(x, z) ? streetLevels.path : streetLevels.base;
    for (const { surface, height } of cells.get(`${Math.floor(x / collisionBin)},${Math.floor(z / collisionBin)}`) ?? []) {
      if (height > floor && insideSurface(x, z, surface)) floor = height;
    }
    return floor;
  };
}

const operaColumnBases = [...operaPierPlinths, ...operaLampPlinths];

export interface RegionalSurface {
  readonly revision?: number;
  localMap?(x: number, z: number): Square;
  covered(x: number, z: number, radius: number): boolean;
  open(x: number, z: number, radius: number): boolean;
  ground(x: number, z: number): 'asphalt' | 'paving' | 'grass';
  elevation(x: number, z: number): number;
}

export class StreetMap {
  readonly waterfront: WaterfrontProfile | undefined;
  regional?: RegionalSurface;
  railway?: RailInfrastructure;
  private solids = new Map<string, Solid[]>();
  private groundRoad: ReturnType<typeof roadLookup>;
  private groundPath: ReturnType<typeof roadLookup>;
  private green: Solid[];
  private hardscape: Solid[];
  private coverage?: { size: number; ids: Set<string> };
  private rivers: Solid[];
  private bridges: Way[];
  private memorial?: Surface;
  private hasOpera: boolean;
  private readonly hasRailwayCourt: boolean;
  private levelAt?: ReturnType<typeof streetElevation>;
  constructor(public data: Square) {
    this.waterfront=waterfrontProfile(data);
    this.hasRailwayCourt=hasStationCorridor(data);
    const alleys=theatreGardenPaths(data);
    if(alleys.length)this.data={...data,paths:[...data.paths,...alleys]};
    if (data.playableCells) this.coverage = { size: data.playableCells.size, ids: new Set(data.playableCells.ids) };
    for (const surface of data.buildings) {
      if(this.waterfront&&winterWaterfrontBuildingIds.has(surface.id))continue;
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
    this.groundRoad = roadLookup(data.roads.filter(w => !w.layer || w.layer === 0), 0, 'open');
    this.groundPath = roadLookup(this.data.paths, 0, 'open');
    this.memorial = data.surfaces.find((s) => s.kind === 'memorial');
    this.hasOpera = data.buildings.some(building => building.id === OPERA_ID);
    this.hardscape = data.surfaces.filter(s => ['parking', 'paving', 'memorial'].includes(s.kind))
      .map(surface => ({ surface, box: polyBounds(surface.rings[0]) }));
    this.green = data.surfaces.filter(s => ['park', 'grass', 'wood'].includes(s.kind))
      .map(surface => ({ surface, box: polyBounds(surface.rings[0]) }));
    this.rivers = data.surfaces.filter(surface => surface.kind === 'water' && surface.water === 'river')
      .map(surface => ({ surface, box: polyBounds(surface.rings[0]) }));
    this.bridges = [...data.roads, ...data.paths].filter(way => way.bridge &&
      !historicBridgeExcluded(way.id) && !rebuiltObSpan(way.id));
  }
  covered(x: number, z: number, r = 0): boolean {
    return this.legacyCovered(x, z, r) || Boolean(this.regional?.covered(x, z, r));
  }
  legacyCovered(x: number, z: number, r = 0): boolean {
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
    return this.openAt(x, z, r, 'planar');
  }
  drivingOpen(x: number, z: number, r: number): boolean {
    return this.openAt(x, z, r, 'car');
  }
  ambientDrivingOpen(x: number, z: number, r: number): boolean {
    return this.openAt(x, z, r, 'car', false);
  }
  cameraOpen(x: number, y: number, z: number, radius: number) {
    const deck=obDeckAt(x,z);
    if(deck && y+radius>deck.section.y-obBridgeUnderside(deck.bridge,deck.section.s) &&
      y-radius<obDeckHeight(deck)-.015)return false;
    return this.openAt(x,z,radius,'walker',true,y-radius,2*radius) &&
      y-radius>=this.supportElevation(x,z,y-radius)-.015;
  }
  walkingOpen(x: number, z: number, feetLimit: number, r = 0.28): boolean {
    return this.openAt(x,z,r,'walker',true,feetLimit) &&
      (feetLimit===Infinity || this.supportElevation(x,z,feetLimit)<=feetLimit+1e-6);
  }
  private openAt(x: number, z: number, r: number, mode: 'planar' | 'car' | 'walker', requireCoverage = true, feetLimit = Infinity, bodyHeight = 1.64): boolean {
    if(closedObCrossingWater(x,z,r))return false;
    if(touchesMetroParapet(x,z,r))return false;
    if (this.hasOpera && touchesPodorozhnik(x,z,r)) return false;
    if(mode==='car' && metroStreetLevel(x,z)!==undefined)return false;
    if(mode==='car' && this.hasRailwayCourt && stationCourtHeight(x,z)!==undefined)return false;
    if (!Number.isFinite(x) || !Number.isFinite(z) || (requireCoverage && !this.covered(x, z, r))) return false;
    const deck=bridgeWalkDeck(x,z,feetLimit,r);
    const deckAccess=deck&&(mode!=='car'||deck.road);
    const obstacleHeight=Number.isFinite(feetLimit) ? feetLimit : deckAccess ? obDeckHeight(deck) : 0;
    if(this.waterfront?.obstacleAt(x,z,r,obstacleHeight))return false;
    if (requireCoverage && this.regional && !this.legacyCovered(x, z, r)) {
      if (!deckAccess && !this.regional.open(x, z, r)) return false;
    }
    const inRiver = this.rivers.some(({ surface, box }) =>
      x >= box.minX - r && x <= box.maxX + r && z >= box.minZ - r && z <= box.maxZ + r &&
      (insideSurface(x, z, surface) || r > 0 && nearSurfaceEdge(x, z, r, surface)));
    if (inRiver && !deckAccess && !this.bridges.some(way => way.points.slice(1).some((point, i) =>
      segmentDistance(x, z, way.points[i], point) <= Math.max(0, way.width / 2 - r)))) return false;
    // Inner granite dais. The OSM outline also contains low walkable paving.
    if (this.memorial) {
      const local = landmarkLocal(memorialPlacement, x, z);
      if (mode !== 'walker' && containsGroundBox(memorialDais,local.x,local.z,r)) return false;
      if (mode === 'walker') {
        const meets = (box: typeof memorialRaisedSolids[number]) => {
          const dx=Math.max(0,Math.abs(local.x-box.x)-box.width/2);
          const dz=Math.max(0,Math.abs(local.z-box.z)-box.depth/2);
          return dx*dx+dz*dz <= r*r &&
            (!Number.isFinite(feetLimit) || memorialPlacement.y+box.height > feetLimit+.001 &&
             memorialPlacement.y+box.bottom < feetLimit+bodyHeight);
        };
        if (memorialRaisedSolids.some(meets) || memorialFigureSolids.some(meets)) return false;
      }
    }
    if (mode === 'walker' && this.hasOpera && x > 190 && x < 225 && z > -192 && z < -94) {
      const local = landmarkLocal(operaPlacement, x, z);
      if (operaColumnBases.some(box => containsGroundBox(box, local.x, local.z, r))) return false;
    }
    const margin = r > 0 ? r : 0;
    for (let ix = Math.floor((x - margin) / collisionBin); ix <= Math.floor((x + margin) / collisionBin); ix++) {
      for (let iz = Math.floor((z - margin) / collisionBin); iz <= Math.floor((z + margin) / collisionBin); iz++) {
        for (const { surface, box } of this.solids.get(`${ix},${iz}`) ?? []) {
          if(metroRebuiltBuildingIds.has(surface.id))continue;
          const opening = metroBuildingOpenings.get(surface.id);
          if(opening && mode!=='car' && metroStationOpening(opening,x,z,r) &&
            (!Number.isFinite(feetLimit)||feetLimit+bodyHeight<opening.top))continue;
          if (x < box.minX - r || x > box.maxX + r || z < box.minZ - r || z > box.maxZ + r) continue;
          // A pedestrian or orbit camera above a roof clears its footprint.
          // Planar traffic queries use Infinity and must still see the walls.
          if (mode==='walker' && Number.isFinite(feetLimit) && 'height' in surface &&
              feetLimit >= (surface as Building).height+.17-.002) continue;
          if (mode !== 'planar' && surface.id === OPERA_ID) {
            const local = landmarkLocal(operaPlacement, x, z);
            // The mapped outline follows the stair edge. The wall behind the
            // portico is recessed; its piers remain in the vehicle heightfield.
            if (Math.abs(local.z - operaLanding.z) + r <= operaLanding.depth / 2 && local.x + r < operaDoorWallX) continue;
          }
          if (insideSurface(x, z, surface)) return false;
          if (r > 0 && nearSurfaceEdge(x, z, r, surface)) return false;
        }
      }
    }
    return true;
  }
  elevation(x: number, z: number) {
    const deck=obDeckAt(x,z);
    return deck?obDeckHeight(deck):this.terrainElevation(x,z);
  }
  supportElevation(x:number,z:number,feet:number) {
    const deck=bridgeWalkDeck(x,z,feet);
    const surface=deck?obDeckHeight(deck):this.terrainElevation(x,z);
    const platform=this.railway?.platformAt(x,z,feet+.04);
    return platform ? Math.max(surface,platform.y) : surface;
  }
  terrainElevation(x: number, z: number) {
    const entrance=metroStreetLevel(x,z);
    if(entrance!==undefined)return entrance;
    const court=this.hasRailwayCourt ? stationCourtHeight(x,z) : undefined;
    if(court!==undefined)return court;
    const promenade=this.waterfront?.elevation(x,z);
    if(promenade!==undefined)return promenade;
    if (this.regional && !this.legacyCovered(x, z)) return this.regional.elevation(x, z);
    this.levelAt ??= streetElevation(this.data);
    let height = this.levelAt(x, z);
    if (this.hasOpera) height = Math.max(height, operaPavement(x, z));
    if (this.memorial && Math.abs(x - memorialPlacement.x) < 17 && Math.abs(z - memorialPlacement.z) < 24) {
      const local = landmarkLocal(memorialPlacement, x, z);
      for (const shape of memorialSurfaces) if (containsGroundBox(shape,local.x,local.z))
        height = Math.max(height,memorialPlacement.y + shape.height);
      if (insideRing(local.x, local.z, memorialApron)) height = Math.max(height, memorialPlacement.y + memorialApronHeight);
    }
    return height;
  }
  nearSteps(x: number, z: number) {
    return Boolean(this.waterfront?.stairs.some(s=>x>=s.bounds.minX&&x<=s.bounds.maxX&&z>=s.bounds.minZ&&z<=s.bounds.maxZ)) ||
      this.hasRailwayCourt && stationCourtHeight(x,z)!==undefined ||
      this.hasOpera && x > 190 && x < 225 && z > -192 && z < -94 || Boolean(this.memorial) &&
      Math.abs(x - memorialPlacement.x) < 17 && Math.abs(z - memorialPlacement.z) < 24;
  }
  ground(x: number, z: number): 'grass' | 'paving' | 'asphalt' {
    const deck=obDeckAt(x,z);
    if(deck)return deck.road?'asphalt':'paving';
    if (this.hasRailwayCourt && stationCourtHeight(x,z)!==undefined) return 'paving';
    if (this.regional && !this.legacyCovered(x, z)) return this.regional.ground(x, z);
    if (this.groundRoad(x, z)) return 'asphalt';
    const covers = ({ surface, box }: Solid) =>
      x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ && insideSurface(x, z, surface);
    if (this.groundPath(x, z) || this.hardscape.some(covers))
      return 'paving';
    return this.green.some(covers) ? 'grass' : 'paving';
  }
}
