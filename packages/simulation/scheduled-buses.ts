import { busFootprint, busSpaceOpen, createBusContact, nearBusDoor } from './bus-driving';
import type { ScheduledBusRoute } from './city-traffic';
import type { DrivePoint, DrivePose, DrivingObstacle, DrivingOptions } from './driving';
import type { CityRigidFrame, CityRigidPhysics } from './city-rigid-physics';
import { projectingDistance } from './route-projection';
import { readRigidVehicle, rigidVehicleCheckpoint, type RigidVehicleCheckpoint } from './rigid-checkpoint';

export interface AmbientBusSeat { slot: number; origin: number }
export interface AmbientBusCheckpoint extends AmbientBusSeat, DrivePose {
  routeNumber: string;
  destination: string;
  distance: number;
  speed: number;
  dwell: number;
  physical?: RigidVehicleCheckpoint;
}

export function readAmbientBus(value: unknown): AmbientBusCheckpoint | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { slot, origin, destination, distance, speed, dwell, x, z, yaw, physical,
    routeNumber = '8' } = value as AmbientBusCheckpoint;
  const body = physical === undefined ? undefined : readRigidVehicle(physical);
  if (!Number.isSafeInteger(slot) || slot < 0 || !Number.isSafeInteger(origin) || origin < 0 ||
    typeof routeNumber !== 'string' || !/^\d{1,5}\p{L}?$/u.test(routeNumber) ||
    typeof destination !== 'string' || !destination.length || destination.length > 80 ||
    ![distance, speed, dwell, x, z, yaw].every(Number.isFinite) || distance < 0 ||
    speed < 0 || speed > 100 || dwell < 0 || dwell > 7 || Math.abs(yaw) > Math.PI ||
    (physical !== undefined && (!body || Math.hypot(body.x - x, body.z - z) > 0.02))) return;
  return { slot, origin, routeNumber, destination, distance, speed, dwell, x, z, yaw,
    ...(body ? { physical: body } : {}) };
}

export interface ScheduledBusFrame {
  pose: DrivePose;
  active: boolean;
  speed: number;
  open: boolean;
  opacity: number;
  destination: string;
  routeNumber: string;
  physical?: NonNullable<CityRigidFrame>;
}

export function createScheduledBusTraffic(routes: readonly ScheduledBusRoute[], blocked: DrivingOptions['isBlocked'], physics?: CityRigidPhysics) {
  const agents = routes.flatMap((route) => route.initial.map((initial) => {
    const pose = { ...route.path.at(initial) };
    return {
      route, initial, pose, contact: createBusContact(pose, blocked),
      distance: initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0, returnAt: 0,
      pending: undefined as RigidVehicleCheckpoint | undefined,
    };
  }));
  const busId = (index: number) => `scheduled/${index}`;
  type Agent = (typeof agents)[number];
  const servedStop = (agent: Agent) => agent.dwell > 0 ?
    (agent.stop === -1 ? agent.route.stations.length - 1 : agent.stop - 1) : -1;
  let clock = 0;
  const frame = (agent: (typeof agents)[number], index: number): ScheduledBusFrame => ({
    pose: { ...agent.pose }, active: agent.live,
    speed: agent.speed + agent.contact.longitudinalRecoil(), open: stoppedAtDoor(agent, index),
    opacity: Math.min(1, agent.distance / 9, (agent.route.path.length - agent.distance) / 9),
    destination: agent.route.destination,
    routeNumber: agent.route.routeNumber ?? '8',
    ...(physics ? { physical: physics.frame(busId(index)) } : {}),
  });
  function reset() {
    clock = 0;
    for (const [index, agent] of agents.entries()) {
      physics?.remove(busId(index));
      Object.assign(agent, { distance: agent.initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0,
        returnAt: 0, pending: undefined });
      agent.contact.reset(agent.route.path.at(agent.initial));
    }
  }
  function step(dt: number, external: readonly DrivingObstacle[], _observer?: DrivePoint,
    isGreen?: (phase: 0 | 1) => boolean, passenger?: AmbientBusSeat) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.125);
    clock += dt;
    for (const [index, agent] of agents.entries()) {
      const id = busId(index);
      const { path, stations } = agent.route;
      if (!agent.live && agent.cold && clock > 1.5) {
        agent.distance = 0;
        agent.cold = false;
      }
      const nominal = path.at(agent.distance);
      const pose = agent.live ? agent.pose : nominal;
      const registration = { ...pose, speed: agent.speed, rigid: agent.pending?.rigid };
      const obstacles = [
        ...external, ...agents.flatMap((other, slot) => other !== agent && other.live
          ? (physics?.frame(busId(slot)) ? busFootprint(other.pose) : other.contact.obstacles()) : []),
      ].filter((body) => Math.hypot(body.x - pose.x, body.z - pose.z) < 46);
      const clearAt = (distance: number) => busSpaceOpen(path.at(distance), blocked, obstacles);
      if (!agent.live) {
        if (clock < agent.returnAt || !clearAt(agent.distance) ||
            !clearAt(Math.min(path.length, agent.distance + 5))) continue;
        agent.contact.reset(nominal);
        agent.live = true;
        agent.speed = agent.cold ? 5.3 : 0;
        agent.cold = false;
        agent.stop = stations.findIndex((distance) => distance > agent.distance + 1);
        continue;
      }
      const advance = (distance: number) => {
        const next = path.at(distance), turn = next.yaw - nominal.yaw;
        const stepped = agent.contact.move({ x: next.x - nominal.x, z: next.z - nominal.z,
          yaw: Math.atan2(Math.sin(turn), Math.cos(turn)) }, dt, obstacles, nominal);
        if (stepped) agent.distance = distance;
        return stepped;
      };
      if (agent.dwell > 0) {
        if (passenger?.slot !== index || servedStop(agent) !== passenger.origin + 1)
          agent.dwell = Math.max(0, agent.dwell - dt);
        if (physics?.guide(id, registration, { ...nominal, speed: 0 }, 'bus')) agent.pending = undefined;
        else advance(agent.distance);
        continue;
      }
      const station = stations[agent.stop] ?? Infinity;
      const signal = isGreen ? path.crossings.reduce((limit, crossing) => {
        const line = crossing.stop ?? crossing.distance - 8;
        return agent.distance <= line && !isGreen(crossing.phase) ? Math.min(limit, line) : limit;
      }, Infinity) : Infinity;
      const pace = Math.min(10.8, path.speedLimitAt?.(agent.distance + 4) ?? Infinity);
      let target = Math.min(pace, Math.sqrt(2 * 2.2 * Math.max(0, Math.min(station, signal) - agent.distance)));
      const horizon = 2.8 + agent.speed ** 2 / (2 * 3.4);
      for (let ahead = 1; obstacles.length && ahead < horizon && agent.distance + ahead < path.length; ahead++) {
        if (clearAt(agent.distance + ahead)) continue;
        target = Math.min(target, Math.sqrt(2 * 3.4 * Math.max(0, ahead - 1.3)));
        break;
      }
      const change = target > agent.speed ? 1.2 : 3.4;
      const speed = agent.speed + Math.sign(target - agent.speed) * Math.min(Math.abs(target - agent.speed), change * dt);
      const next = Math.min(station, signal, path.length, agent.distance + speed * dt);
      if (physics) {
        const current = physics.frame(id);
        if (current && Math.hypot(current.position.x - nominal.x, current.position.z - nominal.z) < 1.35) physics.demote(id);
        const goal = path.at(Math.min(path.length, agent.distance + 6 + Math.max(0, agent.speed) * 0.55));
        if (physics.guide(id, registration, { ...goal, speed: Math.max(0, target) }, 'bus')) {
          agent.pending = undefined;
          continue;
        }
      }
      if (!advance(next)) {
        agent.speed = 0;
        continue;
      }
      agent.speed = speed;
      if (next >= path.length) {
        Object.assign(agent, { live: false, distance: 0, speed: 0, returnAt: clock + 28 });
      } else if (next === station) {
        agent.speed = 0;
        agent.dwell = 7;
        agent.stop = agent.stop + 1 === stations.length ? -1 : agent.stop + 1;
      } else if (next === signal) {
        agent.speed = 0;
      }
    }
  }

  function syncPhysical() {
    if (!physics) return;
    for (const [index, agent] of agents.entries()) {
      const id = busId(index), body = physics.frame(id);
      if (!body || !agent.live) continue;
      const { path, stations } = agent.route;
      agent.distance = projectingDistance(path, agent.distance, body.position);
      Object.assign(agent.pose, { x: body.position.x, z: body.position.z, yaw: body.yaw });
      agent.contact.restoreMotion(0);
      agent.speed = Math.max(0, body.speed);
      const station = stations[agent.stop];
      if (station !== undefined && Math.abs(agent.distance - station) < 1.8 && agent.speed < 0.75 && !agent.dwell) {
        agent.dwell = 7;
        agent.stop = agent.stop + 1 === stations.length ? -1 : agent.stop + 1;
      }
      if (agent.distance >= path.length - 0.8 && !physics.near(agent.pose)) {
        physics.remove(id);
        Object.assign(agent, { live: false, distance: 0, speed: 0, returnAt: clock + 28 });
      }
    }
  }
  function rideDetails({ slot, origin }: AmbientBusSeat) {
    const agent = agents[slot], route = agent?.route;
    const start = route?.stopNames?.[origin], target = route?.stopNames?.[origin + 1];
    if (!route || !start || !target) return;
    const originDistance = route.stations[origin], targetDistance = route.stations[origin + 1];
    return { start, target, destination: route.destination, routeNumber: route.routeNumber ?? '8', frame: frame(agent, slot),
      currentStop: servedStop(agent), startPose: route.path.at(originDistance), open: stoppedAtDoor(agent, slot),
      progress: Math.max(0, Math.min(1, (agent.distance - originDistance) / (targetDistance - originDistance))) };
  }
  function stoppedAtDoor(agent: Agent, slot: number) {
    if (!agent.live || !agent.dwell) return false;
    const body = physics?.frame(busId(slot));
    const speed = body ? Math.hypot(body.velocity.x, body.velocity.z) : Math.abs(agent.speed + agent.contact.longitudinalRecoil());
    return speed < 0.35 && (!body || body.upright >= 0.65 && Math.abs(body.velocity.y) < 0.45 &&
      Math.abs(body.spin.y) < 0.2);
  }
  function atDoor(person?: DrivePoint): AmbientBusSeat | undefined {
    if (!person) return;
    for (const [slot, agent] of agents.entries()) {
      const origin = servedStop(agent);
      if (origin < 0 || !agent.live || !agent.route.stopNames?.[origin + 1] ||
          !nearBusDoor(person, agent.pose, -1)) continue;
      if (stoppedAtDoor(agent, slot)) return { slot, origin };
    }
  }
  function openDoors() {
    return agents.flatMap((agent, slot) => {
      const origin = servedStop(agent);
      if (origin < 0 || !agent.route.stopNames?.[origin + 1] || !stoppedAtDoor(agent, slot)) return [];
      return [{ seat: { slot, origin }, pose: agent.pose }];
    });
  }

  function capture(seat: AmbientBusSeat): AmbientBusCheckpoint {
    const agent = agents[seat.slot];
    const frame = physics?.frame(busId(seat.slot));
    const physical = frame ? rigidVehicleCheckpoint(frame) : agent.pending;
    const { x, z, yaw } = physical ?? agent.pose;
    return { ...seat, x, z, yaw, distance: agent.distance, speed: agent.speed,
      dwell: agent.dwell, destination: agent.route.destination, routeNumber: agent.route.routeNumber ?? '8',
      ...(physical ? { physical } : {}) };
  }
  function accepts(checkpoint: AmbientBusCheckpoint, arrived: boolean) {
    const detail = rideDetails(checkpoint), route = agents[checkpoint.slot]?.route;
    if (!detail || !route || detail.destination !== checkpoint.destination || detail.routeNumber !== checkpoint.routeNumber ||
        checkpoint.distance > route.path.length || (arrived && !checkpoint.dwell)) return false;
    const nominal = route.path.at(checkpoint.distance);
    return Math.hypot(checkpoint.x - nominal.x, checkpoint.z - nominal.z) < 64;
  }
  function resume(checkpoint: AmbientBusCheckpoint, arrived: boolean) {
    const agent = agents[checkpoint.slot], next = checkpoint.origin + (arrived ? 2 : 1);
    Object.assign(agent, { live: true, cold: false, distance: checkpoint.distance, speed: checkpoint.speed,
      dwell: checkpoint.dwell, stop: next < agent.route.stations.length ? next : -1, pending: checkpoint.physical });
    agent.contact.reset({ x: checkpoint.x, z: checkpoint.z, yaw: checkpoint.yaw });
    agent.contact.restoreMotion(checkpoint.speed);
  }
  return {
    step, reset, syncPhysical, atDoor, openDoors, rideDetails, capture, accepts, resume,
    frames: () => agents.map(frame),
    obstacles: (except?: number) => agents.flatMap((agent, index) => agent.live && index !== except
      ? (physics?.frame(busId(index)) ? busFootprint(agent.pose) : agent.contact.obstacles()) : []),
  };
}

export type ScheduledBusTraffic = ReturnType<typeof createScheduledBusTraffic>;
