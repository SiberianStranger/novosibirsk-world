import type { RailCrossing, RailInfrastructure, RailSample } from '../world/rail-infrastructure';
export interface RailRoadPoint { x: number; z: number }
export interface RailRoadBody extends RailRoadPoint { radius: number; trafficId?: string }
export interface RailGateBox extends RailRoadPoint {
  width: number;
  depth: number;
  yaw: number;
  bottom: number;
  top: number;
}

interface CrossingCluster {
  id: number;
  nodeIds: number[];
  point: RailRoadPoint;
  y: number;
  dx: number;
  dz: number;
  rx: number;
  rz: number;
  minAlong: number;
  maxAlong: number;
  minAcross: number;
  maxAcross: number;
  hasBarrier: boolean;
  obstacles: RailRoadBody[];
  closedBoxes: RailGateBox[];
  animatedBoxes: RailGateBox[];
  closure: number;
  stepped: boolean;
}

const activeDistance = 320;
const armLength = 4;
const armOffset = 4.5;
const armHeight = .87;
const raisedLift = 2.35;
const lowerRate = 1 / 2.0;
const raiseRate = 1 / 1.2;

export function createRailRoadCrossings(infra: RailInfrastructure) {
  const samples: { entry: RailCrossing; rail: RailSample }[] = [];
  for (const entry of infra.crossings.values()) {
    const way = infra.ways.get(entry.ways[0]);
    if (!way) continue;
    const hit = infra.project(way, entry.point.x, entry.point.z);
    const rail = hit && infra.sample(way.id, hit.s);
    if (!rail) continue;
    samples.push({ entry, rail });
  }

  // Group co-located crossing nodes on parallel multi-track corridors into one road-crossing cluster
  // so barriers sit outside the outer track envelope along the road approach and never trap vehicles between tracks.
  const rawClusters: { entry: RailCrossing; rail: RailSample }[][] = [];
  for (const item of samples) {
    let target: { entry: RailCrossing; rail: RailSample }[] | undefined;
    for (const group of rawClusters) {
      const anchor = group[0].rail;
      const dist = Math.hypot(item.rail.x - anchor.x, item.rail.z - anchor.z);
      if (dist > 28) continue;
      const parallel = Math.abs(item.rail.dx * anchor.dx + item.rail.dz * anchor.dz);
      if (parallel < .78) continue;
      const alongOffset = Math.abs((item.rail.x - anchor.x) * anchor.dx + (item.rail.z - anchor.z) * anchor.dz);
      if (alongOffset > 18) continue;
      // Only cluster distinct tracks (avoid merging two separate road crossings along the exact same single rail way).
      const acrossOffset = Math.abs((item.rail.x - anchor.x) * anchor.dz - (item.rail.z - anchor.z) * anchor.dx);
      if (acrossOffset < 1.0 && dist > 3.5) continue;
      target = group;
      break;
    }
    if (target) target.push(item);
    else rawClusters.push([item]);
  }

  const clusters: CrossingCluster[] = [];
  const byNode = new Map<number, CrossingCluster>();

  for (const group of rawClusters) {
    const ref = group[0].rail;
    const dx = ref.dx, dz = ref.dz;
    const nx = -dz, nz = dx;
    let cx = 0, cy = 0, cz = 0;
    for (const { rail } of group) {
      cx += rail.x; cy += rail.y; cz += rail.z;
    }
    cx /= group.length; cy /= group.length; cz /= group.length;

    // Derive road approach direction from multi-track node line across the rails (or rail normal on single track).
    let rx = nx, rz = nz;
    if (group.length > 1) {
      const sorted = [...group].sort((a, b) =>
        ((a.rail.x - cx) * nx + (a.rail.z - cz) * nz) - ((b.rail.x - cx) * nx + (b.rail.z - cz) * nz));
      const first = sorted[0].rail, last = sorted[sorted.length - 1].rail;
      let vx = last.x - first.x, vz = last.z - first.z;
      const len = Math.hypot(vx, vz);
      if (len > 1.2) {
        vx /= len; vz /= len;
        if (vx * nx + vz * nz < 0) { vx = -vx; vz = -vz; }
        if (vx * nx + vz * nz >= .45) { rx = vx; rz = vz; }
      }
    }

    let minProj = 0, maxProj = 0, minAlong = 0, maxAlong = 0, minAcross = 0, maxAcross = 0;
    for (let i = 0; i < group.length; i++) {
      const { rail, entry } = group[i];
      const px = (rail.x - cx) * rx + (rail.z - cz) * rz;
      const al = (entry.point.x - cx) * dx + (entry.point.z - cz) * dz;
      const ac = (entry.point.x - cx) * dz - (entry.point.z - cz) * dx;
      if (i === 0) {
        minProj = maxProj = px;
        minAlong = maxAlong = al;
        minAcross = maxAcross = ac;
      } else {
        minProj = Math.min(minProj, px); maxProj = Math.max(maxProj, px);
        minAlong = Math.min(minAlong, al); maxAlong = Math.max(maxAlong, al);
        minAcross = Math.min(minAcross, ac); maxAcross = Math.max(maxAcross, ac);
      }
    }

    const hasBarrier = group.some(({ entry }) => entry.kind === 'level_crossing' && entry.barrier !== 'no');
    const primaryId = group[0].entry.id;
    const obstacles: RailRoadBody[] = [];
    const closedBoxes: RailGateBox[] = [];
    // Arm extends perpendicular to the road approach vector across the approaching lane.
    // On single-track crossings (rx = -dz, rz = dx), (ax, az) = (dx, dz), matching exact legacy coordinates.
    const ax = rz, az = -rx;
    const yaw = Math.atan2(-az, ax);
    if (hasBarrier) {
      for (const side of [-1, 1] as const) {
        const approachOffset = side < 0 ? minProj - armOffset : maxProj + armOffset;
        const base = { x: cx + rx * approachOffset, z: cz + rz * approachOffset };
        const along = (t: number) => ({ x: base.x - side * ax * t, z: base.z - side * az * t });
        for (let t = .25; t < armLength; t += .5) {
          obstacles.push({ ...along(t), radius: .48, trafficId: 'rail-gate/' + primaryId + '/' + side });
        }
        closedBoxes.push({
          ...along(armLength / 2), width: armLength, depth: .19, yaw,
          bottom: cy + armHeight - .06, top: cy + armHeight + .06,
        });
      }
    }

    const cluster: CrossingCluster = {
      id: primaryId,
      nodeIds: group.map(g => g.entry.id),
      point: group.length === 1 ? group[0].entry.point : { x: cx, z: cz },
      y: cy, dx, dz, rx, rz,
      minAlong, maxAlong, minAcross, maxAcross,
      hasBarrier,
      obstacles,
      closedBoxes,
      animatedBoxes: closedBoxes.map(box => ({ ...box })),
      closure: 0,
      stepped: false,
    };
    clusters.push(cluster);
    for (const { entry } of group) byNode.set(entry.id, cluster);
  }

  function clusterOccupied(cluster: CrossingCluster, moving: readonly RailRoadBody[]) {
    return moving.some(body => {
      if (body.trafficId?.startsWith('rail-gate/')) return false;
      const x = body.x - cluster.point.x, z = body.z - cluster.point.z;
      const along = x * cluster.dx + z * cluster.dz;
      const across = x * cluster.dz - z * cluster.dx;
      return along > cluster.minAlong - 5.25 - body.radius && along < cluster.maxAlong + 5.25 + body.radius &&
        across > cluster.minAcross - 2.75 - body.radius && across < cluster.maxAcross + 2.75 + body.radius;
    });
  }

  function armBlocked(cluster: CrossingCluster, moving: readonly RailRoadBody[]) {
    return cluster.closedBoxes.some(box => moving.some(body => {
      if (body.trafficId?.startsWith('rail-gate/')) return false;
      const c = Math.cos(box.yaw), s = Math.sin(box.yaw);
      const dx = body.x - box.x, dz = body.z - box.z;
      const localX = dx * c - dz * s, localZ = dx * s + dz * c;
      return Math.abs(localX) < box.width / 2 + body.radius + .25 &&
        Math.abs(localZ) < box.depth / 2 + body.radius + .25;
    }));
  }

  function isClusterClosed(cluster: CrossingCluster) {
    return cluster.nodeIds.some(id => infra.closedCrossings.has(id));
  }

  function nearbyClosed(focus: RailRoadPoint) {
    const nearby: CrossingCluster[] = [];
    for (const cluster of clusters) {
      if (!isClusterClosed(cluster)) continue;
      if (Math.hypot(cluster.point.x - focus.x, cluster.point.z - focus.z) <= activeDistance) nearby.push(cluster);
    }
    return nearby;
  }

  return {
    clear(nodeId: number, moving: readonly RailRoadBody[]) {
      const cluster = byNode.get(nodeId);
      if (!cluster) return true;
      return !clusterOccupied(cluster, moving);
    },
    step(dt: number, moving: readonly RailRoadBody[] = []) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      for (const cluster of clusters) {
        cluster.stepped = true;
        const closed = isClusterClosed(cluster);
        if (closed) {
          const straddling = armBlocked(cluster, moving) || clusterOccupied(cluster, moving);
          const cap = straddling && cluster.closure < .35 ? .20 : 1;
          cluster.closure = Math.min(cap, cluster.closure + dt * lowerRate);
        } else {
          cluster.closure = Math.max(0, cluster.closure - dt * raiseRate);
        }
        if (cluster.closure > 0 && cluster.closure < 1) {
          const lift = (1 - cluster.closure) * raisedLift;
          for (let i = 0; i < cluster.closedBoxes.length; i++) {
            const base = cluster.closedBoxes[i], anim = cluster.animatedBoxes[i];
            anim.bottom = base.bottom + lift;
            anim.top = base.top + lift;
          }
        }
      }
    },
    obstacles(focus: RailRoadPoint) { return nearbyClosed(focus).flatMap(cluster => cluster.obstacles); },
    boxes(focus: RailRoadPoint) {
      const out: RailGateBox[] = [];
      for (const cluster of clusters) {
        if (Math.hypot(cluster.point.x - focus.x, cluster.point.z - focus.z) > activeDistance) continue;
        const closed = isClusterClosed(cluster);
        if (!cluster.stepped) {
          if (closed) out.push(...cluster.closedBoxes);
        } else if (cluster.closure >= 1 && closed) {
          out.push(...cluster.closedBoxes);
        } else if (cluster.closure > .02) {
          out.push(...cluster.animatedBoxes);
        }
      }
      return out;
    },
  };
}
