import { segmentDistance, type Point, type Way } from '../world/area';
import { busLocalPoint, busPoint, urbanBus } from './bus-driving';
import { trafficGates, trafficStopLine, type DrivePoint, type DrivePose, type TrafficPath } from './driving';
import { laneOffsetAt, shiftedLanePose } from './lane-manoeuvre';

export interface BusPlatform {
  id?: string;
  name?: string;
  position: readonly number[];
}

export interface BusBerth {
  platformId?: string;
  platform: DrivePoint;
  curb: DrivePoint;
  station: number;
  approach: number;
  departure: number;
  offset: number;
  alignment?: number;
  endpoint?: 'origin' | 'terminal';
  pose: DrivePose;
}

type Segment = { a: Point; b: Point; width: number };
const cellSize = 24;
interface BerthOptions {
  endpoint?: 'origin' | 'terminal';
  linkedPlatform?: boolean;
}
const cellKey = (x: number, z: number) => Math.floor(x / cellSize) + '/' + Math.floor(z / cellSize);
const approachLength = 24;
const departureLength = 24;
const dwellAlignment = 5;
const curbClearance = .24;

export function makeBusBerthPlanner(roads: readonly Way[], paths: readonly Way[] = []) {
  const cells = new Map<string, Segment[]>();
  for (const road of roads) {
    if (road.layer || road.bridge || road.width < 2.7) continue;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i], segment = { a, b, width: road.width };
      for (let x = Math.floor((Math.min(a[0], b[0]) - 12) / cellSize); x <= Math.floor((Math.max(a[0], b[0]) + 12) / cellSize); x++) {
        for (let z = Math.floor((Math.min(a[1], b[1]) - 12) / cellSize); z <= Math.floor((Math.max(a[1], b[1]) + 12) / cellSize); z++) {
          const key = x + '/' + z, current = cells.get(key);
          if (current) current.push(segment);
          else cells.set(key, [segment]);
        }
      }
    }
  }

  const crossings = paths.filter(path => path.footway === 'crossing' && !path.layer);
  const onRoad = (x: number, z: number) => cells.get(cellKey(x, z))?.some(s =>
    segmentDistance(x, z, s.a, s.b) < s.width / 2 - .2);
  function walkClear(a: DrivePoint, b: DrivePoint) {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .6));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (onRoad(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
    }
    return true;
  }
  function reachesMarkedCrossing(a: DrivePoint, b: DrivePoint) {
    return crossings.some(({ points }) => {
      if (!points.some(([x, z]) => Math.hypot(x - a.x, z - a.z) < 25)) return false;
      let enter = false, leave = false;
      for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1], [bx, bz] = points[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
        for (let step = 0; step <= steps; step++) {
          const t = step / steps, point = { x: ax + (bx - ax) * t, z: az + (bz - az) * t };
          if (onRoad(point.x, point.z)) continue;
          enter ||= Math.hypot(point.x - a.x, point.z - a.z) < 22 && walkClear(a, point);
          leave ||= Math.hypot(point.x - b.x, point.z - b.z) < 22 && walkClear(b, point);
          if (enter && leave) return true;
        }
      }
      return false;
    });
  }

  return (path: TrafficPath, anchor: number, roadStop: Point, candidates: readonly BusPlatform[], options: BerthOptions = {}): BusBerth | undefined => {
    const nominal = path.at(anchor);
    const sin = Math.sin(nominal.yaw), cos = Math.cos(nominal.yaw);
    let best: { segment: Segment; distance: number } | undefined;
    for (const segment of cells.get(cellKey(...roadStop)) ?? []) {
      const { a, b } = segment, dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < .01 || Math.abs((dx * sin + dz * cos) / length) < .90) continue;
      const t = Math.max(0, Math.min(1, ((roadStop[0] - a[0]) * dx + (roadStop[1] - a[1]) * dz) / length ** 2));
      const distance = Math.hypot(roadStop[0] - a[0] - dx * t, roadStop[1] - a[1] - dz * t);
      if (distance <= 3.5 && (!best || distance < best.distance)) best = { segment, distance };
    }
    if (!best) return;
    const { a, b, width } = best.segment, dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const forward = (dx * sin + dz * cos) >= 0 ? 1 : -1;
    const tangentX = forward * dx / length, tangentZ = forward * dz / length;
    const rightX = -tangentZ, rightZ = tangentX;
    const sideDistance = (x: number, z: number) => (x - a[0]) * rightX + (z - a[1]) * rightZ;
    const curbSpace = width / 2;
    const feasible = candidates.flatMap(candidate => {
      const [x, z] = candidate.position;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
      const local = busLocalPoint(nominal, { x, z });
      const side = sideDistance(x, z);
      if (side < curbSpace - 3.5 || side > curbSpace + (options.linkedPlatform ? 24 : 16) || Math.abs(local.z) > 22) return [];
      return [{ platform: candidate, score: Math.abs(local.z) + .45 * Math.abs(side - curbSpace) }];
    }).sort((a, b) => a.score - b.score);
    const platform = feasible[0]?.platform;
    if (!platform) return;
    const [px, pz] = platform.position;
    const along = (px - nominal.x) * tangentX + (pz - nominal.z) * tangentZ;
    const requested = anchor + Math.max(-12, Math.min(12, along));
    const heading = Math.atan2(tangentX, tangentZ);
    const shelter = { x: px, z: pz };
    const radius = options.linkedPlatform ? 16 : 8;
    let target: { station: number; parked: DrivePose; offset: number; curb: DrivePoint; waitingPoint: DrivePoint; score: number } | undefined;
    for (let step = -radius; step <= radius; step++) {
      const station = options.endpoint === 'origin' ? 0 : options.endpoint === 'terminal'
        ? path.length : requested + step / 2;
      if (station < 0 || station > path.length) continue;
      const center = path.at(station);
      const angle = Math.abs(Math.sin(center.yaw - heading));
      const lateralGap = curbSpace - urbanBus.width / 2 - sideDistance(center.x, center.z);
      const clearance = lateralGap > 2.5 ? .53 : curbClearance;
      const offset = clearance - lateralGap;
      if (offset > .45 || offset < (options.linkedPlatform ? -6 : -5) || angle > .16 || Math.cos(center.yaw - heading) < 0) continue;
      const score = Math.abs(step / 2) + 5 * angle;
      if (target && score >= target.score) continue;
      const parked = { ...busPoint(center, offset, 0), yaw: center.yaw };
      const curb = busPoint(parked, -(urbanBus.width / 2 + clearance), 0);
      const waiting = Math.max(.65, Math.min(2.1, sideDistance(px, pz) - curbSpace));
      const waitingPoint = [waiting, .65, 1.2, 1.7].map(distance =>
        busPoint(parked, -(urbanBus.width / 2 + clearance + distance), 0)).find(point =>
        Math.hypot(px - point.x, pz - point.z) <= 10 ||
          walkClear(point, shelter) || reachesMarkedCrossing(point, shelter));
      if (waitingPoint) target = { station, parked, offset, curb, waitingPoint, score };
    }
    if (!target) return;
    const { station, parked, offset, curb, waitingPoint } = target;
    const alignment = Math.abs(offset) > 2 ? 10 : dwellAlignment;
    const approach = options.endpoint === 'origin' ? 0 : station - (Math.abs(offset) > 4.5 ? 45 : Math.abs(offset) > 2 ? 34 : approachLength);
    const departure = options.endpoint === 'terminal' ? path.length : station + (Math.abs(offset) > 4.5 ? 40 : Math.abs(offset) > 2 ? 30 : departureLength);
    if ((options.endpoint !== 'origin' && approach < 2) ||
        (options.endpoint !== 'terminal' && departure > path.length - 2)) return;
    // Leave the existing intersection safety model in charge where a bay
    // would otherwise cross a stop line or a committed movement.
    if (trafficGates(path).some(c => approach < (c.clear ?? c.distance + 7) + 3 && departure > trafficStopLine(c) - 3)) return;
    return { platformId: platform.id, platform: waitingPoint,
      curb, station, approach, departure, offset, alignment, endpoint: options.endpoint, pose: parked };
  };
}

export function berthPose(path: TrafficPath, berth: BusBerth, station: number) {
  const pullIn = { start: berth.approach, end: berth.station - (berth.alignment ?? dwellAlignment), from: 0, to: berth.offset };
  const merge = { start: berth.station, end: berth.departure, from: berth.offset, to: 0 };
  const routed = shiftedLanePose(path.at, station, d => {
    if (berth.endpoint === 'origin' && d <= berth.station || berth.endpoint === 'terminal' && d >= berth.station)
      return berth.offset;
    return laneOffsetAt(d <= berth.station ? pullIn : merge, d);
  });
  const setback = Math.max(berth.alignment ?? dwellAlignment, Math.abs(berth.offset) > 2 ? 15 : 0);
  const remaining = berth.station - station;
  if (remaining <= 0 || remaining >= setback + 10 || berth.endpoint === 'origin') return routed;
  const tangent = busPoint(berth.pose, 0, -remaining);
  const t = Math.min(1, (setback + 10 - remaining) / 10);
  const blend = t * t * (3 - 2 * t);
  const angle = Math.atan2(Math.sin(berth.pose.yaw - routed.yaw), Math.cos(berth.pose.yaw - routed.yaw));
  return { x: routed.x + (tangent.x - routed.x) * blend, z: routed.z + (tangent.z - routed.z) * blend,
    yaw: routed.yaw + angle * blend };
}

export function curbsideDoor(pose: DrivePose, berth: BusBerth) {
  const local = busLocalPoint(pose, berth.curb);
  const sideGap = -local.x - urbanBus.width / 2;
  return sideGap >= -.08 && sideGap <= .78 && Math.abs(local.z) <= 1.45 &&
    Math.cos(pose.yaw - berth.pose.yaw) > .99;
}
