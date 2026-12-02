import * as T from 'three';
import type { Way } from '../world/area';
import { DetailBatch } from './district-batch';

interface Stop {
  id: string;
  position: readonly number[];
  kind: string;
  shelter?: boolean | null;
}
export interface ShelterObstacle { x: number; z: number; width: number; depth: number; yaw: number; bottom: number; top: number }
export interface ShelterPlacement {
  id: string;
  benchX: number;
  benchZ: number;
  groundY: number;
  yaw: number;
  obstacles: ShelterObstacle[];
  mappedShelter: boolean | null;
}

const cellSize = 128, radius = 170, limit = 40;
const cellKey = (x: number, z: number) => Math.floor(x / cellSize) + ',' + Math.floor(z / cellSize);

function locate(stop: Stop, roads: readonly Way[], groundAt: (x: number, z: number) => number,
  blocked?: (x:number,z:number)=>boolean): ShelterPlacement | undefined {
  let [x, z] = stop.position;
  let yaw = 0, best = Infinity;
  const originalX = x, originalZ = z;
  for (const road of roads) {
    if (road.layer || road.bridge || road.width <= 0) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1], [bx, bz] = road.points[i];
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (length < .01) continue;
      const t = Math.max(0, Math.min(1, ((originalX - ax) * dx + (originalZ - az) * dz) / (length * length)));
      const px = ax + dx * t, pz = az + dz * t;
      const distance = Math.hypot(originalX - px, originalZ - pz);
      if (distance >= best || distance > 32) continue;
      best = distance;
      const side = (originalX - px) * dz - (originalZ - pz) * dx < 0 ? -1 : 1;
      const nx = side * dz / length, nz = -side * dx / length;
      // Local +Z faces arriving passengers. The canopy extends 1.45 m forward.
      const correction = Math.max(0, road.width / 2 + 2.30 - ((originalX - px) * nx + (originalZ - pz) * nz));
      x = originalX + nx * correction;
      z = originalZ + nz * correction;
      yaw = Math.atan2(-nx, -nz);
    }
  }
  if (!Number.isFinite(best)) return;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  // Prefer the mapped location, then try nearby positions parallel to the same curb.
  for (const along of [0, -2.1, 2.1, -4.2, 4.2, -6.3, 6.3]) {
    const benchX = x + along*cos, benchZ = z - along*sin;
    const point = (u:number,v:number) => [benchX+u*cos+v*sin,benchZ-u*sin+v*cos] as const;
    if (blocked) {
      let obstructed = false;
      // Include the boarding aisle in front and the complete overhead canopy footprint.
      for (let u=-1.65; u<=1.66 && !obstructed; u+=.33) {
        for (let v=-.59; v<=1.76; v+=.26) if (blocked(...point(u,v))) { obstructed=true; break; }
      }
      if (obstructed) continue;
    }
    const groundY = groundAt(benchX,benchZ);
    const obstacle = (u:number,v:number,width:number,depth:number,bottom:number,top:number): ShelterObstacle => {
      const [cx,cz]=point(u,v);
      return {x:cx,z:cz,width,depth,yaw,bottom:groundY+bottom,top:groundY+top};
    };
    const obstacles = [obstacle(-1.4,-.38,.09,.09,0,2.36),obstacle(1.4,-.38,.09,.09,0,2.36),
      obstacle(0,0,1.85,.26,0,.88),obstacle(0,.46,3.18,1.98,2.36,2.46)];
    return {id:stop.id,benchX,benchZ,groundY,yaw,obstacles,mappedShelter:stop.shelter ?? null};
  }

}

function shelterGeometry() {
  const batch = new DetailBatch();
  const steel = new T.MeshStandardMaterial({color: 0x546165, roughness: .73});
  const roof = new T.MeshStandardMaterial({color: 0x849399, roughness: .76});
  const wood = new T.MeshStandardMaterial({color: 0x97775b, roughness: .92});
  for (const x of [-1.40, 1.40]) {
    batch.box(steel, [x, 1.16, -.38], [.09, 2.32, .09]);
    batch.box(steel, [x, 2.30, .44], [.09, .12, 1.85]);
  }
  batch.box(roof, [0, 2.41, .46], [3.18, .10, 1.98]);
  for (const x of [-.59, .59]) batch.box(steel, [x, .22, 0], [.09, .44, .30]);
  for (const z of [-.15, 0, .15]) batch.box(wood, [0, .455, z], [1.85, .045, .13]);
  batch.box(wood, [0, .78, -.24], [1.85, .20, .05]);
  return batch.finish('stop shelter prototype');
}

export function createStopShelters(stops: readonly Stop[]) {
  const group = new T.Group(), prototype = shelterGeometry();
  group.name = 'Surface transit stop shelters';
  const grid = new Map<string, Stop[]>();
  for (const stop of stops) {
    if ((stop.kind !== 'platform' && stop.kind !== 'tram_stop' && stop.kind !== 'bus_stop') || stop.position.length < 2 || !stop.position.every(Number.isFinite)) continue;
    const key = cellKey(stop.position[0], stop.position[1]);
    const bucket = grid.get(key) ?? [];
    bucket.push(stop);
    grid.set(key, bucket);
  }
  const active = new Map<string, { object: T.Group; placement: ShelterPlacement }>();
  const placements: ShelterPlacement[] = [];
  const unplaced = new Set<string>();
  let lastBlocked: ((x:number,z:number)=>boolean) | undefined;
  let lastX = Infinity, lastZ = Infinity, lastRoads: readonly Way[] | undefined;
  function update(x: number, z: number, roads: readonly Way[], groundAt: (x: number, z: number) => number, blocked?: (x:number,z:number)=>boolean) {
    if (roads === lastRoads && blocked === lastBlocked && Math.hypot(x - lastX, z - lastZ) < 12) return false;
    const newRoads = roads !== lastRoads || blocked !== lastBlocked;
    lastBlocked = blocked;
    lastX = x; lastZ = z; lastRoads = roads;
    const nearby: { stop: Stop; distance: number }[] = [];
    for (let ix = Math.floor((x-radius)/cellSize); ix <= Math.floor((x+radius)/cellSize); ix++) {
      for (let iz = Math.floor((z-radius)/cellSize); iz <= Math.floor((z+radius)/cellSize); iz++) {
        for (const stop of grid.get(ix + ',' + iz) ?? []) {
          const distance = Math.hypot(stop.position[0]-x, stop.position[1]-z);
          if (distance <= radius) nearby.push({ stop, distance });
        }
      }
    }
    const visible = nearby.sort((a,b) => a.distance-b.distance).slice(0,limit);
    const ids = new Set(visible.map(candidate => candidate.stop.id));
    for (const [id, entry] of active) if (!ids.has(id)) {
      group.remove(entry.object);
      active.delete(id);
    }
    placements.length = 0;
    unplaced.clear();
    for (const {stop} of visible) {
      let entry = active.get(stop.id);
      if (!entry || newRoads) {
        const placement = locate(stop, roads, groundAt, blocked);
        if (!placement) {
          if (entry) { group.remove(entry.object); active.delete(stop.id); }
          unplaced.add(stop.id);
          continue;
        }
        const object = entry?.object ?? prototype.clone();
        object.name = stop.id;
        object.userData.estimatedShelter = stop.shelter !== true;
        object.position.set(placement.benchX, placement.groundY, placement.benchZ);
        object.rotation.y = placement.yaw;
        if (!entry) group.add(object);
        entry = {object, placement};
        active.set(stop.id, entry);
      }
      placements.push(entry.placement);
    }
    return true;
  }
  function dispose() {
    unplaced.clear();
    group.clear();
    active.clear();
    placements.length = 0;
    for (const mesh of prototype.children as T.Mesh<T.BufferGeometry,T.Material>[]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
  return {group, update, placements, unplaced, dispose};
}
