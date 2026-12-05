import type { RailInfrastructure } from '../world/rail-infrastructure';
export interface RailRoadPoint { x: number; z: number }
export interface RailRoadBody extends RailRoadPoint { radius: number; trafficId?: string }
export interface RailGateBox extends RailRoadPoint {
  width: number;
  depth: number;
  yaw: number;
  bottom: number;
  top: number;
}

interface CrossingSite {
  point: RailRoadPoint;
  dx: number;
  dz: number;
  obstacles: RailRoadBody[];
  boxes: RailGateBox[];
}

const activeDistance = 170;
const armLength = 4;
const armOffset = 4.5;
const armHeight = .87;

export function createRailRoadCrossings(infra: RailInfrastructure) {
  const sites = new Map<number, CrossingSite>();
  for (const entry of infra.crossings.values()) {
    const way = infra.ways.get(entry.ways[0]);
    if (!way) continue;
    const hit = infra.project(way,entry.point.x,entry.point.z);
    const rail = hit && infra.sample(way.id,hit.s);
    if (!rail) continue;
    const { x, y, z, dx, dz } = rail;
    const obstacles: RailRoadBody[] = [], boxes: RailGateBox[] = [];
    if (entry.kind === 'level_crossing' && entry.barrier !== 'no') {
      for (const side of [-1,1]) {
        const base = { x: x - dz * armOffset * side, z: z + dx * armOffset * side };
        const along = (t: number) => ({ x: base.x - side * dx * t, z: base.z - side * dz * t });
        for (let t = .25; t < armLength; t += .5) {
          obstacles.push({ ...along(t), radius: .48, trafficId: 'rail-gate/' + entry.id + '/' + side });
        }
        boxes.push({ ...along(armLength / 2), width: armLength, depth: .19, yaw: Math.atan2(-dz,dx),
          bottom: y + armHeight - .06, top: y + armHeight + .06 });
      }
    }
    sites.set(entry.id,{ point: entry.point, dx,dz,obstacles,boxes });
  }

  function nearbyClosed(focus: RailRoadPoint) {
    const nearby: CrossingSite[] = [];
    for (const id of infra.closedCrossings) {
      const site = sites.get(id);
      if (site && Math.hypot(site.point.x - focus.x,site.point.z - focus.z) <= activeDistance) nearby.push(site);
    }
    return nearby;
  }

  return {
    clear(nodeId: number, moving: readonly RailRoadBody[]) {
      const site = sites.get(nodeId);
      if (!site) return true;
      return !moving.some(body => {
        if (body.trafficId?.startsWith('rail-gate/')) return false;
        const x = body.x - site.point.x, z = body.z - site.point.z;
        const along = x * site.dx + z * site.dz, across = x * site.dz - z * site.dx;
        return Math.abs(along) < 5.25 + body.radius && Math.abs(across) < 2.75 + body.radius;
      });
    },
    obstacles(focus: RailRoadPoint) { return nearbyClosed(focus).flatMap(site => site.obstacles); },
    boxes(focus: RailRoadPoint) { return nearbyClosed(focus).flatMap(site => site.boxes); },
  };
}
