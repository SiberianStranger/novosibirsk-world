import { busFootprint, busSpaceOpen, createBusContact, nearBusDoor } from './bus-driving';
import type { ScheduledBusRoute } from './city-traffic';
import { crossingOccupant, earlierTrafficRequest, nativeEntryClearance, occupiedTrafficZones, trafficGates, trafficStopLine, type DrivePoint, type DrivePose, type DrivingObstacle, type DrivingOptions, type TrafficCrossing, type TrafficRequest, type TrafficWait } from './driving';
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
  partial?: boolean;
  physical?: NonNullable<CityRigidFrame>;
}

const extraFleetLimit = 14;
const dispatchClearance = 135;
const terminalRetirementDistance = 350;

export function createScheduledBusTraffic(routes: readonly ScheduledBusRoute[], blocked: DrivingOptions['isBlocked'], physics?: CityRigidPhysics) {
  const agents = routes.flatMap((route) => route.initial.map((initial) => {
    const pose = { ...route.path.at(initial) };
    return {
      route, initial, pose, contact: createBusContact(pose, blocked),
      distance: initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0, returnAt: 0,
      entryDistance: 0, terminal: false,
      pending: undefined as RigidVehicleCheckpoint | undefined,
      wait: undefined as TrafficWait | undefined,
      admitted: undefined as TrafficCrossing | undefined,
      request: undefined as TrafficRequest | undefined,
    };
  }));
  const busId = (index: number) => `scheduled/${index}`;
  type Agent = (typeof agents)[number];
  const footprint = (agent: Agent, index: number) => {
    const trafficZones = occupiedTrafficZones(agent.route.path, agent.distance, agent.admitted);
    const discs: DrivingObstacle[] = physics?.frame(busId(index)) ? busFootprint(agent.pose) : agent.contact.obstacles();
    // Keep the contact footprint's live position accessors. A separate
    // vehicle can legally move this body while resolving contact in the tick.
    for (const disc of discs) Object.assign(disc, { trafficId: busId(index), trafficZones, trafficRequest: agent.request });
    return discs;
  };
  const overlapping = (footprint: readonly DrivingObstacle[], bodies: readonly DrivingObstacle[]) =>
    bodies.find(body => footprint.some(disc => (disc.x - body.x) ** 2 + (disc.z - body.z) ** 2 <
      (disc.radius + body.radius) ** 2));
  const servedStop = (agent: Agent) => agent.dwell > 0 ?
    (agent.stop === -1 ? agent.route.stations.length - 1 : agent.stop - 1) : -1;
  let clock = 0;
  const frame = (agent: (typeof agents)[number], index: number): ScheduledBusFrame => ({
    pose: { ...agent.pose }, active: agent.live,
    speed: agent.speed + agent.contact.longitudinalRecoil(), open: stoppedAtDoor(agent, index),
    opacity: agent.route.dispatch ? Math.max(0, Math.min(1, (agent.distance - agent.entryDistance) / 9))
      : Math.min(1, agent.distance / 9, (agent.route.path.length - agent.distance) / 9),
    destination: agent.route.destination,
    routeNumber: agent.route.routeNumber ?? '8',
    partial: agent.route.partial,
    ...(physics ? { physical: physics.frame(busId(index)) } : {}),
  });
  const dormantFrames = agents.map((agent, index) => agent.route.dispatch ? frame(agent, index) : undefined);
  function reset() {
    clock = 0;
    for (const [index, agent] of agents.entries()) {
      physics?.remove(busId(index));
      Object.assign(agent, { distance: agent.initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0,
        returnAt: 0, entryDistance: 0, terminal: false, pending: undefined, wait: undefined, admitted: undefined, request: undefined });
      agent.contact.reset(agent.route.path.at(agent.initial));
    }
  }
  function step(dt: number, external: readonly DrivingObstacle[], observer?: DrivePoint,
    isGreen?: (phase: 0 | 1) => boolean, passenger?: AmbientBusSeat) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.125);
    clock += dt;
    const walkways = new Set(external.flatMap(body => body.crossing ? [body.crossing] : []));
    let extraActive = agents.filter(agent => agent.route.dispatch && agent.live).length;
    for (const [index, agent] of agents.entries()) {
      const id = busId(index);
      agent.wait = undefined;
      agent.admitted = undefined;
      const wasWaiting = agent.request;
      agent.request = undefined;
      const { path, stations, dispatch } = agent.route;
      if (!agent.live && clock < agent.returnAt) continue;
      if (!agent.live && dispatch) {
        if (!observer || extraActive >= extraFleetLimit) continue;
        // Retry lazily while a route is out of range or its staging lane is busy.
        agent.returnAt = clock + 1;
        const distance = dispatch(observer);
        if (distance === undefined || !Number.isFinite(distance) || distance < 0 || distance >= path.length) continue;
        const entry = path.at(distance);
        if (Math.hypot(entry.x - observer.x, entry.z - observer.z) < dispatchClearance) continue;
        agent.cold = false;
        agent.distance = distance;
        agent.entryDistance = distance;
      }
      if (!agent.live && agent.cold && clock > 1.5) {
        agent.distance = 0;
        agent.cold = false;
      }
      const nominal = path.at(agent.distance);
      const pose = agent.live ? agent.pose : nominal;
      const registration = { ...pose, speed: agent.speed, rigid: agent.pending?.rigid };
      const close = ({ x, z }: DrivePoint) => Math.abs(x - pose.x) < 46 && Math.abs(z - pose.z) < 46;
      const obstacles = external.filter(close);
      for (const [slot, other] of agents.entries()) {
        if (index !== slot && other.live && close(other.pose)) obstacles.push(...footprint(other, slot));
      }
      const clearAt = (distance: number) => busSpaceOpen(path.at(distance), blocked, obstacles);
      if (!agent.live) {
        if (!clearAt(agent.distance) || !clearAt(Math.min(path.length, agent.distance + 5))) {
          agent.wait = { reason: 'entry' };
          continue;
        }
        agent.contact.reset(nominal);
        agent.live = true;
        if (dispatch) extraActive++;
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
        agent.wait = { reason: 'dwell' };
        if (passenger?.slot !== index || servedStop(agent) !== passenger.origin + 1)
          agent.dwell = Math.max(0, agent.dwell - dt);
        if (physics?.guide(id, registration, { ...nominal, speed: 0 }, 'bus')) agent.pending = undefined;
        else advance(agent.distance);
        continue;
      }
      if (dispatch && agent.terminal) {
        agent.wait = { reason: 'terminal' };
        if (observer && Math.hypot(agent.pose.x - observer.x, agent.pose.z - observer.z) > terminalRetirementDistance &&
            passenger?.slot !== index) {
          physics?.remove(id);
          Object.assign(agent, { live: false, terminal: false, speed: 0, returnAt: clock + 28 });
          extraActive--;
        } else if (!physics?.guide(id, registration, { ...nominal, speed: 0 }, 'bus')) {
          advance(agent.distance);
        }
        continue;
      }
      const station = stations[agent.stop] ?? Infinity;
      let signal = Infinity;
      let gate: TrafficWait | undefined;
      let admit: TrafficCrossing | undefined;
      let nextRequest: TrafficRequest | undefined;
      const reach = Math.max(18, agent.speed ** 2 / (2 * 2.2) + 11);
      for (const crossing of trafficGates(path)) {
        const line = trafficStopLine(crossing);
        const gap = line - agent.distance;
        if (gap < (physics ? -.15 : 0) || gap > reach || line >= signal) continue;
        const since = wasWaiting?.crossing === crossing ? wasWaiting.since : clock;
        const occupiedWalkway = crossing.walkLinks?.find(link => walkways.has(link));
        const occupant = crossingOccupant(crossing, external) ?? crossingOccupant(crossing, obstacles);
        let wait: TrafficWait | undefined;
        if (!crossing.unsignalized && isGreen && !isGreen(crossing.phase)) {
          wait = { reason: 'signal' };
        } else if (occupant) {
          wait = { reason: 'junction', blocker: occupant.trafficId };
        } else if (occupiedWalkway) {
          wait = { reason: 'pedestrian', blocker: occupiedWalkway };
        } else if (crossing.clear !== undefined) {
          const stationary = obstacles.filter(body => !body.body ||
            Math.hypot(body.body.velocityX, body.body.velocityZ) < .15);
          for (let position = line + 2; position <= crossing.clear + 4; position += 2) {
            // Clear the outgoing end as well as the turning envelope. A bus
            // waiting at a red must leave enough road for the perpendicular phase.
            const bodies = !crossing.exclusive && position < crossing.clear - 3 ? stationary : obstacles;
            const blocker = overlapping(busFootprint(path.at(position)), bodies);
            if (!blocker) continue;
            wait = { reason: blocker.pedestrian ? 'pedestrian' : 'receiving-space', blocker: blocker.trafficId };
            break;
          }
        }
        if (!wait && gap >= 0) {
          const earlier = earlierTrafficRequest(crossing, id, since, external) ?? earlierTrafficRequest(crossing, id, since, obstacles);
          if (earlier) wait = { reason: 'priority', blocker: earlier.trafficId };
        }
        if (!occupiedWalkway && gap <= nativeEntryClearance &&
            (wait?.reason === 'signal' || wait?.reason === 'junction' || wait?.reason === 'priority'))
          nextRequest = { crossing, since };
        if (wait) { signal = line; gate = wait; }
        else if (physics && gap <= nativeEntryClearance) admit = crossing;
      }
      const pace = Math.min(10.8, path.speedLimitAt?.(agent.distance + 4) ?? Infinity);
      const terminal = dispatch ? path.length : Infinity;
      const stopAt = Math.min(station, signal - (physics ? 1.6 : 0), terminal);
      let target = Math.min(pace, Math.sqrt(2 * 2.2 * Math.max(0, stopAt - agent.distance)));
      if (target <= .45) agent.wait = station <= signal ? { reason: 'dwell' } : gate;
      const horizon = 2.8 + agent.speed ** 2 / (2 * 3.4);
      for (let ahead = 1; obstacles.length && ahead < horizon && agent.distance + ahead < path.length; ahead++) {
        if (clearAt(agent.distance + ahead)) continue;
        const limit = Math.sqrt(2 * 3.4 * Math.max(0, ahead - 1.3));
        if (limit < target) {
          target = limit;
          const footprint = busFootprint(path.at(agent.distance + ahead));
          const blocker = overlapping(footprint, obstacles);
          agent.wait = { reason: blocker ? 'following' : 'terrain', blocker: blocker?.trafficId };
        }
        break;
      }
      if (station > signal && agent.wait?.reason !== 'following' && agent.wait?.reason !== 'terrain')
        agent.request = nextRequest;
      const change = target > agent.speed ? 1.2 : 3.4;
      const speed = agent.speed + Math.sign(target - agent.speed) * Math.min(Math.abs(target - agent.speed), change * dt);
      const next = Math.min(station, signal, path.length, agent.distance + speed * dt);
      if (physics) {
        if (target > .6 && stopAt - agent.distance > nativeEntryClearance) agent.admitted = admit;
        const current = physics.frame(id);
        if (current && Math.hypot(current.position.x - nominal.x, current.position.z - nominal.z) < 1.35) physics.demote(id);
        const goal = path.at(Math.min(path.length, agent.distance + 6 + Math.max(0, agent.speed) * 0.55));
        const stoppedAtSignal = signal - agent.distance <= 1.6 && (current || physics.near(pose));
        const live = stoppedAtSignal ? physics.drive(id, registration, { throttle: 0, steer: 0, brake: 1 }, 'bus')
          : physics.guide(id, registration, { ...goal, speed: Math.max(0, target) }, 'bus');
        if (live) {
          agent.pending = undefined;
          continue;
        }
      }
      if (!advance(next)) {
        agent.speed = 0;
        continue;
      }
      agent.speed = speed;
      if (next === station) {
        agent.speed = 0;
        agent.dwell = 7;
        agent.stop = agent.stop + 1 === stations.length ? -1 : agent.stop + 1;
      } else if (next >= path.length) {
        if (dispatch) Object.assign(agent, { terminal: true, speed: 0 });
        else Object.assign(agent, { live: false, distance: 0, speed: 0, returnAt: clock + 28 });
      } else if (next === signal) {
        agent.speed = 0;
      }
    }
  }

  function syncPhysical() {
    if (!physics) return;
    for (const [index, agent] of agents.entries()) {
      if (!agent.live) continue;
      const id = busId(index), body = physics.frame(id);
      if (!body) continue;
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
      if (agent.distance >= path.length - 0.8) {
        if (agent.route.dispatch) {
          if (agent.stop === -1 && !agent.dwell && agent.speed < .75) agent.terminal = true;
        } else if (!physics.near(agent.pose)) {
          physics.remove(id);
          Object.assign(agent, { live: false, distance: 0, speed: 0, returnAt: clock + 28 });
        }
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
      if (!agent.live) continue;
      const origin = servedStop(agent);
      if (origin < 0 || !agent.route.stopNames?.[origin + 1] ||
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
      dwell: checkpoint.dwell, terminal: false, entryDistance: 0, admitted: undefined, request: undefined,
      stop: next < agent.route.stations.length ? next : -1, pending: checkpoint.physical });
    agent.contact.reset({ x: checkpoint.x, z: checkpoint.z, yaw: checkpoint.yaw });
    agent.contact.restoreMotion(checkpoint.speed);
  }
  return {
    step, reset, syncPhysical, atDoor, openDoors, rideDetails, capture, accepts, resume,
    frames: () => agents.map((agent, index) => (!agent.live && dormantFrames[index]) || frame(agent, index)),
    inspect: () => agents.map(({ live, distance, speed, wait }, index) => {
      const id = busId(index);
      const reason: TrafficWait | undefined = wait ?? (live && Math.abs(speed) < .05 && physics?.frame(id)
        ? { reason: 'physical' } : undefined);
      return { id, distance, speed, wait: reason };
    }),
    obstacles: (except?: number) => agents.flatMap((agent, index) => agent.live && index !== except
      ? footprint(agent, index) : []),
  };
}

export type ScheduledBusTraffic = ReturnType<typeof createScheduledBusTraffic>;
