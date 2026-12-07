import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createStreetTraffic } from '../../packages/render/street-props';
import { createDrivingGround } from '../../packages/simulation/city-session';
import { createDriving, steeringLock, vehicleFootprint, type DrivePoint, type DrivingObstacle } from '../../packages/simulation/driving';
import { vazProfiles } from '../../packages/simulation/vaz-profiles';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import type { Point } from '../../packages/world/area';

interface Lane { id: string; from: string; to: string; points: Point[]; rightLanePoints: Point[] }
interface Circuit { orderedEdgeIds: string[]; cells: string[]; distanceM: number }
interface DrivingGraph { edges: Lane[]; routes: Record<string, Circuit> }
const dt = 1 / 30;
const profile = vazProfiles[0];
const spacing = 0.4;
const limit = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const angle = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const interpolate = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const direction = (from: Point, to: Point) => Math.atan2(to[0] - from[0], to[1] - from[1]);
const normalized = (p: Point): Point => { const n = Math.hypot(...p); return [p[0] / n, p[1] / n]; };
const round = (n: number) => Math.round(n * 100) / 100;

function laneVertices(lanes: Lane[]) {
  const result: Point[] = [];
  for (let i = 0; i < lanes.length; i++) {
    const current = lanes[i], next = lanes[(i + 1) % lanes.length];
    assert.equal(current.to, next.from, 'disconnected GIS directed edges');
    result.push(...current.rightLanePoints.slice(1, -1));
    const p = current.rightLanePoints.at(-1)!;
    const q = next.rightLanePoints[0];
    const inbound = normalized(subtract(p, current.rightLanePoints.at(-2)!));
    const outbound = normalized(subtract(next.rightLanePoints[1], q));
    const det = cross(inbound, outbound);
    const gap = subtract(q, p);
    if (dot(inbound, outbound) < -0.45) {
      // The lane-tangent intersection of an obtuse turn can be wholly inside
      // the corner. Take the mapped shared intersection before entering the new lane.
      result.push(interpolate(current.points.at(-1)!, next.points[0], 0.5));
    } else if (Math.abs(det) < 0.13) {
      if (dot(inbound, gap) > 0.6) result.push(p, q);
      else result.push(interpolate(p, q, 0.5));
    } else {
      const reach = cross(gap, outbound) / det;
      const joint: Point = [p[0] + reach * inbound[0], p[1] + reach * inbound[1]];
      if (distance(joint, p) < 11 && distance(joint, q) < 11) result.push(joint);
      else result.push(p, q);
    }
  }
  // Unnecessary intermediate points close to a corner shorten its available tangent.
  let simplified = result.filter((p, i) => distance(p, result[(i + result.length - 1) % result.length]) > 0.16);
  for (let pass = 0; pass < 3; pass++) {
    const ring = simplified;
    simplified = ring.filter((p, i) => {
      const previous = ring[(i + ring.length - 1) % ring.length], next = ring[(i + 1) % ring.length];
      return Math.abs(angle(direction(p, next) - direction(previous, p))) > 0.06;
    });
  }
  return simplified;
}

function curve(lanes: Lane[]) {
  const ring = laneVertices(lanes);
  const smooth: Point[] = [];
  ring.forEach((p, i) => {
    const previous = ring[(i + ring.length - 1) % ring.length], next = ring[(i + 1) % ring.length];
    const bend = Math.abs(angle(direction(p, next) - direction(previous, p)));
    const cut = limit((bend > 1.95 ? 4.9 : 6.8) * Math.tan(Math.min(2.27, bend) / 2), 0.35, 12);
    const from = interpolate(p, previous, Math.min(0.46, cut / distance(p, previous)));
    const to = interpolate(p, next, Math.min(0.46, cut / distance(p, next)));
    const samples = Math.max(3, Math.ceil((distance(from, p) + distance(p, to)) / spacing));
    for (let j = 0; j <= samples; j++) {
      const t = j / samples;
      smooth.push(interpolate(interpolate(from, p, t), interpolate(p, to, t), t));
    }
  });
  const origin = lanes[0].rightLanePoints[0];
  const startIndex = smooth.reduce((best, p, i) => distance(p, origin) < distance(smooth[best], origin) ? i : best, 0);
  const closed = [...smooth.slice(startIndex), ...smooth.slice(0, startIndex + 1)];
  const runs = [0];
  for (let i = 1; i < closed.length; i++) runs.push(runs[i - 1] + distance(closed[i], closed[i - 1]));
  const length = runs.at(-1)!;
  const count = Math.ceil(length / spacing);
  const step = length / count;
  let index = 1;
  const points = Array.from({ length: count }, (_, i) => {
    const at = i * step;
    while (runs[index] < at) index++;
    return interpolate(closed[index - 1], closed[index], (at - runs[index - 1]) / (runs[index] - runs[index - 1]));
  });
  const at = (i: number) => points[((i % count) + count) % count];
  return { at, count, length, step };
}

const directory = new URL('../../apps/web/public/world/p2/', import.meta.url);
const arguments_ = process.argv.slice(2);
const path = arguments_.find((value) => value.startsWith('--asset-root='))?.split('=').slice(1).join('=');
const base = path ? new URL(path.endsWith('/') ? path : path + '/') : directory;
const names = arguments_.filter((value) => !value.startsWith('--'));
const streamed = await loadStreamedSquare(new URL('manifest.json', base), {
  fetch: async (input) => new Response(await readFile(new URL(String(input)), 'utf8')),
});
const graphText = await readFile(new URL('driving.json', base), 'utf8');
const graph = JSON.parse(graphText) as DrivingGraph;
const graphSha256 = createHash('sha256').update(graphText).digest('hex');
const laneIndex = new Map(graph.edges.map((edge) => [edge.id, edge]));
const map = streamed.streetMap;
const ground = createDrivingGround(map, streamed.runtimeRoads ?? graph.edges);
const rangeFrom = (s: DrivePoint, p: Point) => Math.hypot(s.x - p[0], s.z - p[1]);
const flatOverlap = (a: DrivingObstacle, b: DrivingObstacle) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < (a.radius + b.radius) ** 2;

function run(name: string) {
  const route = graph.routes[name];
  assert.ok(route, 'unknown circuit ' + name);
  const lanePath = route.orderedEdgeIds.map((id) => {
    const lane = laneIndex.get(id);
    assert.ok(lane && lane.rightLanePoints.length >= 2, 'missing GIS lane ' + id);
    return lane;
  });
  const preferred = curve(lanePath);
  const { at, count, step } = preferred;
  const start = at(0), yaw = direction(at(-1), at(1));
  const { simulation: traffic } = createStreetTraffic(streamed.world,
    (x, z, radius) => !map.ambientDrivingOpen(x, z, radius));
  let staticBlocks = 0;
  let recordBlocks = false;
  const car = createDriving({
    vehicle: { vehicleId: 'circuit-' + name, x: start[0], z: start[1], yaw, model: profile.model },
    isBlocked: (x, z, radius) => {
      const blocked = !map.drivingOpen(x, z, radius);
      if (blocked && recordBlocks) staticBlocks++;
      return blocked;
    },
    ...ground,
  });
  assert.ok(car.obstacles().every((p) => map.drivingOpen(p.x, p.z, p.radius)), 'starting footprint is blocked');
  assert.ok(car.obstacles().every((p) => traffic.obstacles().every((other) => !flatOverlap(p, other))),
    'ambient traffic already occupies the starting footprint');
  assert.ok(car.enter({ x: start[0] + Math.cos(yaw) * 1.58, z: start[1] - Math.sin(yaw) * 1.58 }), 'driver cannot reach simulated seat');
  recordBlocks = true;
  let progress = 0, elapsed = 0, idle = 0, queue = 0, maxDeviation = 0, pathLength = 0, peakSpeed = 0, lastAdvance = 0;
  let state = car.snapshot(), maxErrorAt: Point = start;
  let yielding: { origin: Point; until: number; holding: boolean } | undefined;
  let yieldCount = 0, lastYieldAt = -Infinity;
  const yieldBlockers: { vehicle: string; reason: string }[] = [];
  const cells: string[] = [];
  const recent: unknown[] = [];
  while (elapsed < 1650 && (progress < count - 1 || rangeFrom(state, start) > 0.6 || Math.abs(state.speed) > 0.32)) {
    const cell = streamed.update([state.x, state.z]).center;
    if (cell && cells.at(-1) !== cell) cells.push(cell);
    let closest = rangeFrom(state, at(progress));
    for (let i = progress + 1; i <= Math.min(count, progress + 23); i++) {
      const error = rangeFrom(state, at(i));
      if (error > closest) continue;
      closest = error;
      progress = i;
      lastAdvance = elapsed;
    }
    // Include the approach behind the progress marker when yielding into the same lane.
    let deviation = closest;
    const previousSamples = elapsed-lastYieldAt < 25 ? 16 : 3;
    for (let back=1; back<=Math.min(progress,previousSamples); back++)
      deviation = Math.min(deviation, rangeFrom(state, at(progress-back)));
    if (deviation > maxDeviation) {
      maxDeviation = deviation;
      maxErrorAt = [state.x, state.z];
    }
    const remaining = Math.max(0, (count - progress) * step);
    const lookahead = Math.min(remaining + 0.05, 2.55 + Math.abs(state.speed) * 0.56);
    const target = at(progress + Math.max(1, Math.round(lookahead / step)));
    const travelAngle = Math.atan2(state.dynamics.lateralSpeed, Math.max(2, state.speed));
    const relative = angle(Math.atan2(target[0] - state.x, target[1] - state.z) - state.yaw - travelAngle);
    const curvature = 2 * Math.sin(relative) / Math.max(1.1, rangeFrom(state, target));
    const lock = steeringLock(state.speed, profile.lateralDemand, profile);
    const steer = limit(-Math.atan(profile.wheelbase * curvature) / lock, -1, 1);
    let speed = Math.min(9.25, Math.sqrt(4.0 * Math.max(0, remaining - 0.08)));
    const horizon = Math.min(25, 5 + Math.ceil(state.speed ** 2 / 3 / step));
    for (let lead = 0; lead < horizon; lead += 2) {
      const i = progress + lead;
      const radians = Math.abs(angle(direction(at(i + 1), at(i + 4)) - direction(at(i - 4), at(i - 1))));
      if (radians > 0.04) speed = Math.min(speed, Math.sqrt(1.7 * (2 * step / radians) + 4.6 * lead * step));
    }
    if (remaining > 1.05) speed = Math.max(1.15, speed);
    const footprint = car.obstacles();
    for (const disc of footprint) disc.trafficId = state.vehicleId;
    traffic.step(dt, footprint);
    const obstacles = traffic.obstacles();
    let queued = false;
    const stopping = Math.max(1.6, state.speed ** 2 / 6 + 1.1);
    for (let ahead = 0.8; ahead <= stopping; ahead += 0.65) {
      const i = progress + Math.ceil(ahead / step);
      const point = at(i);
      const pose = { x: point[0], z: point[1], yaw: direction(at(i - 1), at(i + 1)) };
      const arrival = Math.min(1.1, ahead / Math.max(2.5, state.speed));
      if (vehicleFootprint(pose).some((disc) => obstacles.some((obstacle) => {
        if (flatOverlap(disc, obstacle)) return true;
        const body = obstacle.body;
        return !!body && flatOverlap(disc, {
          x: obstacle.x + body.velocityX * arrival, z: obstacle.z + body.velocityZ * arrival, radius: obstacle.radius,
        });
      }))) {
        speed = Math.min(speed, Math.sqrt(4.8 * Math.max(0, ahead - 0.95)));
        queued = true;
        break;
      }
    }
    const stoppingAtFinish = remaining < 0.45;
    const brake = stoppingAtFinish && Math.abs(state.speed) > 0.2 ? 1 : Math.max(0, Math.min(1, (state.speed - speed - 0.26) * 0.8));
    const throttle = stoppingAtFinish ? 0 : Math.max(0, (speed - state.speed) * 0.52 + 0.045);
    if (!yielding && queued && Math.abs(state.speed)<.2 && elapsed-lastAdvance>3 && elapsed-lastYieldAt>20) {
      const observations=traffic.inspect();
      const blocked=traffic.states().findIndex((other,index)=>other.active && Math.hypot(other.x-state.x,other.z-state.z)<7 &&
        observations[index].wait?.blocker===state.vehicleId);
      if (blocked>=0) {
        yielding={origin:[state.x,state.z],until:elapsed+7,holding:false};
        lastYieldAt=elapsed;
        yieldCount++;
        const other=observations[blocked];
        yieldBlockers.push({vehicle:other.id,reason:other.wait!.reason});
      }
    }
    let controls={throttle:limit(throttle,0,1),steer,brake};
    if (yielding) {
      if (elapsed>=yielding.until) yielding=undefined;
      else {
        if (!yielding.holding && rangeFrom(state,yielding.origin)>=3.8) {
          yielding.holding=true;
          yielding.until=elapsed+3;
        }
        controls=yielding.holding ? {throttle:0,steer:0,brake:1} :
          {throttle:-limit((2.1+state.speed)*.28,0,.41),steer:0,brake:state.speed < -2.35 ? .2 : 0};
      }
    }
    const previous = state;
    state = car.step(dt, controls, obstacles);
    pathLength += Math.hypot(state.x - previous.x, state.z - previous.z);
    const absoluteSpeed = Math.abs(state.speed);
    peakSpeed = Math.max(peakSpeed, absoluteSpeed);
    if (absoluteSpeed < 0.25) idle += dt;
    if (queued && absoluteSpeed < 1) queue += dt;
    elapsed += dt;
    if (Math.floor(elapsed) !== Math.floor(elapsed - dt)) {
      recent.push({ at: round(elapsed), progress: round(progress * step), x: round(state.x), z: round(state.z),
        yaw: round(state.yaw), speed: round(state.speed), target: target.map(round), steer: round(steer), queued, staticBlocks });
      if (recent.length > 8) recent.shift();
    }
    if (elapsed - lastAdvance > 90) break;
  }
  const finishCell = streamed.update([state.x, state.z]).center;
  if (finishCell && cells.at(-1) !== finishCell) cells.push(finishCell);
  let cellOrder = 0;
  for (const cell of cells) if (cell === route.cells[cellOrder]) cellOrder++;
  const report = {
    circuit: name, model: 'VAZ-2101', graphSha256, sourceEpoch: streamed.metrics.epoch, orderedEdges: lanePath.length, mappedMetres: route.distanceM,
    targetMetres: round(preferred.length), drivenMetres: round(pathLength), progressMetres: round(progress * step),
    finishErrorM: round(rangeFrom(state, start)), finishSpeedMps: state.speed,
    finishHeadingErrorDeg: round(Math.abs(angle(state.yaw - yaw)) * 180 / Math.PI),
    initial: start.map(round), finish: [state.x, state.z].map(round),
    maximumDeviationM: round(maxDeviation), maxErrorAt: maxErrorAt.map(round), seconds: round(elapsed),
    peakSpeedMps: round(peakSpeed), stoppedSeconds: round(idle), queuedSeconds: round(queue), staticBlocks, yieldCount, yieldBlockers,
    cells, expectedCells: route.cells.length, cellsInMappedOrder: cellOrder,
    missingCells: [...new Set(route.cells)].filter((id) => !cells.includes(id)),
  };
  console.log(JSON.stringify(report));
  if (progress < count - 1 || rangeFrom(state, start) > 0.6 || Math.abs(state.speed) > 0.32 ||
      cellOrder !== route.cells.length || finishCell !== cells[0] || maxDeviation > 4.1) {
    const observations = traffic.inspect();
    const nearby = traffic.states().flatMap((pose, index) =>
      pose.active && Math.hypot(pose.x-state.x, pose.z-state.z) < 35 ? [{ ...pose, ...observations[index] }] : []);
    console.error(JSON.stringify({ circuit: name, recent, state, nearby }));
    process.exitCode = 1;
  }
}

for (const name of names.length ? names : ['around', 'return']) run(name);
