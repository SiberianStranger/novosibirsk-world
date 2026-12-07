import { berthPose, curbsideDoor, type BusBerth } from './bus-berth';
import { laneSweep, laneSweepBlocker } from './lane-manoeuvre';
import { canAdvanceFootprint } from './planar-contact';
import { busBodyGap, busFootprint, busPoint, busSpaceOpen, createBusContact, nearBusDoor } from './bus-driving';
import type { ScheduledBusRoute } from './city-traffic';
import { crossingOccupant, nativeEntryClearance, occupiedTrafficZones, trafficGates, trafficStopLine, type DrivePoint, type DrivePose, type DrivingObstacle, type DrivingOptions, type TrafficCrossing, type TrafficWait } from './driving';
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
  nextStop?: number;
  physical?: RigidVehicleCheckpoint;
}

export function readAmbientBus(value: unknown): AmbientBusCheckpoint | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { slot, origin, destination, distance, speed, dwell, nextStop, x, z, yaw, physical,
    routeNumber = '8' } = value as AmbientBusCheckpoint;
  const body = physical === undefined ? undefined : readRigidVehicle(physical);
  if (!Number.isSafeInteger(slot) || slot < 0 || !Number.isSafeInteger(origin) || origin < 0 ||
    typeof routeNumber !== 'string' || !/^\d{1,5}\p{L}?$/u.test(routeNumber) ||
    typeof destination !== 'string' || !destination.length || destination.length > 80 ||
    ![distance, speed, dwell, x, z, yaw].every(Number.isFinite) || distance < 0 ||
    speed < 0 || speed > 100 || dwell < 0 || dwell > 7 || Math.abs(yaw) > Math.PI ||
    (nextStop !== undefined && (!Number.isSafeInteger(nextStop) || nextStop < -1)) ||
    (physical !== undefined && (!body || Math.hypot(body.x - x, body.z - z) > 0.02))) return;
  return { slot, origin, routeNumber, destination, distance, speed, dwell, x, z, yaw,
    ...(nextStop === undefined ? {} : { nextStop }),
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
  signal?: -1 | 0 | 1;
  currentStop?: number;
  platformId?: string;
  platform?: DrivePoint;
  routeId?: number;
  visit?: number;
  stopName?: string;
  physical?: NonNullable<CityRigidFrame>;
  controlled?: boolean;
}

const extraFleetLimit = 14;
const dispatchClearance = 135;
const terminalRetirementDistance = 350;
const busBodyClearance = .35;
const busDiscRadius = 1.22;
const busDiscOffsets = [-3.96, -1.98, 0, 1.98, 3.96] as const;
const gridCellSize = 64;
const gridKey = (cx: number, cz: number) => (cx + 131072) * 262144 + (cz + 131072);

export function createScheduledBusTraffic(routes: readonly ScheduledBusRoute[], blocked: DrivingOptions['isBlocked'], physics?: CityRigidPhysics) {
  const agents = routes.flatMap((route) => {
    const gates = trafficGates(route.path);
    return route.initial.map((initial) => {
      const pose = { ...route.path.at(initial) };
      return {
        route, gates, initial, pose, contact: createBusContact(pose, blocked),
        distance: initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0, returnAt: 0,
        entryDistance: 0, terminal: false,
        pending: undefined as RigidVehicleCheckpoint | undefined,
        wait: undefined as TrafficWait | undefined,
        admitted: undefined as TrafficCrossing | undefined,
        requestedTurn: undefined as TrafficCrossing | undefined, turnWait: 0,
        berth: undefined as BusBerth | undefined,
        sweep: undefined as readonly DrivingObstacle[] | undefined,
        leaving: false, berthWait: 0, occupiedSeconds: 0, visit: 0, berthIndex: -1,
        pendingBerth: undefined as BusBerth | undefined, berthCheckedAt: -Infinity,
      };
    });
  });
  const liveSlots = new Set<number>();
  const coreSlots: number[] = [];
  for (let i = 0; i < agents.length; i++) if (!agents[i].route.dispatch) coreSlots.push(i);
  let extraActive = 0;
  function setLive(index: number, value: boolean) {
    const agent = agents[index];
    if (agent.live === value) return;
    agent.live = value;
    if (value) {
      liveSlots.add(index);
      if (agent.route.dispatch) extraActive++;
    } else {
      liveSlots.delete(index);
      if (agent.route.dispatch) extraActive--;
    }
  }
  const busId = (index: number) => `scheduled/${index}`;
  const claimed = new Map<number, { frame: ScheduledBusFrame; lastUpdatedClock: number; idleSeconds: number }>();
  let busyDoors: ReadonlySet<number> | undefined;
  type Agent = (typeof agents)[number];
  const footprint = (agent: Agent, index: number) => {
    const trafficZones = occupiedTrafficZones(agent.route.path, agent.distance, agent.admitted);
    const discs: DrivingObstacle[] = physics?.hasVehicle(busId(index)) ? busFootprint(agent.pose) : agent.contact.obstacles();
    // Keep the contact footprint's live position accessors. A separate
    // vehicle can legally move this body while resolving contact in the tick.
    const motion = { x: Math.sin(agent.pose.yaw) * agent.speed, z: Math.cos(agent.pose.yaw) * agent.speed };
    for (const disc of discs) Object.assign(disc, { trafficId: busId(index), trafficZones, trafficMotion: motion });
    if (discs.length) {
      discs[0].trafficSweep = agent.sweep;
      discs[0].trafficTurn = agent.requestedTurn;
    }
    return discs;
  };
  const overlapping = (footprint: readonly DrivingObstacle[], bodies: readonly DrivingObstacle[]) =>
    bodies.find(body => footprint.some(disc => (disc.x - body.x) ** 2 + (disc.z - body.z) ** 2 <
      (disc.radius + body.radius) ** 2));
  const servedStop = (agent: Agent) => agent.dwell > 0 ?
    (agent.stop === -1 ? agent.route.stations.length - 1 : agent.stop - 1) : -1;
  const at = (agent: Agent, distance: number) => {
    const berth = agent.berth;
    if (!berth) return agent.route.path.at(distance);
    // Native steering looks ahead of its present station. Hold the door's
    // tangent until departure is approved, including those lookahead poses.
    if (!agent.leaving && distance > berth.station)
      return { ...busPoint(berth.pose, 0, distance - berth.station), yaw: berth.pose.yaw };
    return berthPose(agent.route.path, berth, distance);
  };
  const originStaged = (agent: Agent) => agent.route.throughService && agent.route.dispatch &&
    agent.entryDistance === agent.route.stations[0];
  function nextStop(agent: Agent) {
    agent.pendingBerth = undefined;
    agent.berthCheckedAt = -Infinity;
    agent.stop = agent.stop + 1 === agent.route.stations.length ? -1 : agent.stop + 1;
  }
  function arrive(agent: Agent) {
    agent.speed = 0;
    agent.dwell = 7;
    agent.visit++;
    agent.occupiedSeconds = 0;
    agent.sweep = undefined;
    nextStop(agent);
  }
  let clock = 0;
  const frame = (agent: Agent, index: number): ScheduledBusFrame => {
    const stop = servedStop(agent);
    const berth = stop < 0 ? undefined : agent.berth ?? agent.route.berths?.[stop];
    return {
      pose: { ...agent.pose }, active: agent.live,
      speed: agent.speed + agent.contact.longitudinalRecoil(), open: stoppedAtDoor(agent, index),
      opacity: originStaged(agent) ? (stop === 0 ? Math.min(1, (7 - agent.dwell) / .5) : 1)
        : agent.route.dispatch ? Math.max(0, Math.min(1, (agent.distance - agent.entryDistance) / 9))
        : Math.min(1, agent.distance / 9, (agent.route.path.length - agent.distance) / 9),
      destination: agent.route.destination,
      routeNumber: agent.route.routeNumber ?? '8',
      partial: agent.route.partial,
      signal: agent.berth ? (agent.dwell > 0 ? 0 : agent.berthIndex !== agent.stop ? 1 : -1) : agent.wait?.reason === 'berth' ? -1 : 0,
      routeId: agent.route.relation, visit: agent.visit,
      currentStop: stop < 0 ? undefined : stop, stopName: agent.route.stopNames?.[stop],
      platformId: berth?.platformId, platform: berth?.platform,
      ...(physics ? { physical: physics.frame(busId(index)) } : {}),
    };
  };
  const dormantFrames = agents.map((agent, index) => agent.route.dispatch ? frame(agent, index) : undefined);
  function reset() {
    clock = 0;
    claimed.clear();
    busyDoors = undefined;
    liveSlots.clear();
    extraActive = 0;
    for (const [index, agent] of agents.entries()) {
      physics?.remove(busId(index));
      Object.assign(agent, { distance: agent.initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0,
        returnAt: 0, entryDistance: 0, terminal: false, pending: undefined, wait: undefined, admitted: undefined,
        requestedTurn: undefined, turnWait: 0,
        berth: undefined, sweep: undefined, leaving: false, berthWait: 0, occupiedSeconds: 0, visit: 0,
        berthIndex: -1, pendingBerth: undefined, berthCheckedAt: -Infinity });
      agent.contact.reset(agent.route.path.at(agent.initial));
    }
  }
  const externalGrid = new Map<number, DrivingObstacle[]>();
  function buildExternalGrid(external: readonly DrivingObstacle[]) {
    externalGrid.clear();
    for (let i = 0; i < external.length; i++) {
      const body = external[i];
      const key = gridKey(Math.floor(body.x / gridCellSize), Math.floor(body.z / gridCellSize));
      const bucket = externalGrid.get(key);
      if (bucket) bucket.push(body);
      else externalGrid.set(key, [body]);
    }
  }
  function queryExternal(px: number, pz: number, range: number): DrivingObstacle[] {
    const out: DrivingObstacle[] = [];
    const minX = Math.floor((px - range) / gridCellSize), maxX = Math.floor((px + range) / gridCellSize);
    const minZ = Math.floor((pz - range) / gridCellSize), maxZ = Math.floor((pz + range) / gridCellSize);
    for (let cx = minX; cx <= maxX; cx++) for (let cz = minZ; cz <= maxZ; cz++) {
      const bucket = externalGrid.get(gridKey(cx, cz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const body = bucket[i];
        if (Math.abs(body.x - px) < range && Math.abs(body.z - pz) < range) out.push(body);
      }
    }
    return out;
  }
  function step(dt: number, external: readonly DrivingObstacle[], observer?: DrivePoint,
    isGreen?: (phase: 0 | 1) => boolean, passenger?: AmbientBusSeat, doorOccupied?: ReadonlySet<number>) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    busyDoors = doorOccupied;
    dt = Math.min(dt, 0.125);
    clock += dt;
    for (const [slot, entry] of [...claimed]) {
      if (clock - entry.lastUpdatedClock <= 0.25) continue;
      entry.idleSeconds += dt;
      const far = !observer || Math.hypot(entry.frame.pose.x - observer.x, entry.frame.pose.z - observer.z) > 180;
      if (far && entry.idleSeconds >= 30) releaseClaim(slot);
    }
    let walkways: Set<string> | undefined;
    for (let i = 0; i < external.length; i++) {
      const crossing = external[i].crossing;
      if (crossing) (walkways ??= new Set()).add(crossing);
    }
    buildExternalGrid(external);
    // When the extra dispatch fleet is full, only live buses and core routes need stepping.
    let activeIndices: number[] | undefined;
    if (!observer || extraActive >= extraFleetLimit) {
      const set = new Set<number>(coreSlots);
      for (const slot of liveSlots) set.add(slot);
      activeIndices = [...set].sort((a, b) => a - b);
    }
    const count = activeIndices ? activeIndices.length : agents.length;
    for (let k = 0; k < count; k++) {
      const index = activeIndices ? activeIndices[k] : k;
      const agent = agents[index];
      const id = busId(index);
      if (claimed.has(index)) continue;
      agent.wait = undefined;
      agent.admitted = undefined;
      agent.requestedTurn = undefined;
      const { path, stations, dispatch } = agent.route;
      const protectedStop = passenger?.slot === index
        ? agent.route.throughService ? stations.length - 1 : passenger.origin + 1
        : undefined;
      if (!agent.live && clock < agent.returnAt) continue;
      if (!agent.live && dispatch) {
        if (!observer || extraActive >= extraFleetLimit) continue;
        // Retry lazily while a route is out of range or its staging lane is busy.
        agent.returnAt = clock + 1;
        const distance = dispatch(observer);
        if (distance === undefined || !Number.isFinite(distance) || distance < 0 || distance >= path.length) continue;
        const entry = path.at(distance);
        const atOrigin = agent.route.throughService && distance === stations[0];
        if (!atOrigin && Math.hypot(entry.x - observer.x, entry.z - observer.z) < dispatchClearance) continue;
        agent.cold = false;
        agent.distance = distance;
        agent.entryDistance = distance;
        const berth = atOrigin ? agent.route.berths?.[0] ?? agent.route.resolveBerth?.(0) : undefined;
        if (atOrigin && !berth) continue;
        agent.berth = berth;
        agent.berthIndex = berth ? 0 : -1;
        if (berth) agent.distance = berth.station;
      }
      if (!agent.live && agent.cold && clock > 1.5) {
        agent.distance = 0;
        agent.cold = false;
      }
      const atTerminalBerth = agent.berth?.endpoint === 'terminal';
      if (agent.live && agent.berth && agent.distance >= agent.berth.departure && !atTerminalBerth) {
        agent.berth = undefined;
        agent.sweep = undefined;
        agent.leaving = false;
      }
      const nominal = at(agent, agent.distance);
      const pose = agent.live ? agent.pose : nominal;
      const registration = { ...pose, speed: agent.speed, rigid: agent.pending?.rigid };
      const vicinity = queryExternal(pose.x, pose.z, 46);
      const obstacles = [...vicinity];
      const peers: { id: string; pose: DrivePose; gap: number }[] = [];
      for (const slot of liveSlots) {
        if (index === slot) continue;
        const other = agents[slot];
        if (Math.abs(other.pose.x - pose.x) >= 46 || Math.abs(other.pose.z - pose.z) >= 46) continue;
        obstacles.push(...footprint(other, slot));
        peers.push({ id: busId(slot), pose: other.pose, gap: busBodyGap(pose, other.pose) });
      }
      const manoeuvreTraffic = () => {
        const traffic = queryExternal(pose.x, pose.z, 78);
        for (const slot of liveSlots) {
          if (index === slot) continue;
          const other = agents[slot];
          if (Math.abs(other.pose.x - pose.x) < 78 && Math.abs(other.pose.z - pose.z) < 78)
            traffic.push(...footprint(other, slot));
        }
        return traffic;
      };
      if (!agent.live) {
        // An approaching car can occupy the entry before a dispatched bus has accelerated.
        const approaching = dispatch && !originStaged(agent) ? queryExternal(pose.x, pose.z, 82).flatMap(body => {
          const velocity = body.trafficMotion;
          if (!velocity || Math.hypot(velocity.x, velocity.z) < .5) return [];
          return [.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map(seconds => ({ ...body,
            x: body.x + velocity.x * seconds, z: body.z + velocity.z * seconds }));
        }) : [];
        const clear = [0, 2.5, 5].every(ahead => {
          const entry = at(agent, Math.min(path.length, agent.distance + ahead));
          return busSpaceOpen(entry, blocked, obstacles) &&
            peers.every(other => busBodyGap(entry, other.pose) >= busBodyClearance);
        }) && (!approaching.length || [0, 2.5, 5, 8, 12, 16].every(ahead =>
          !overlapping(busFootprint(at(agent, Math.min(path.length, agent.distance + ahead))), approaching)));
        if (!clear) {
          agent.wait = { reason: 'entry' };
          continue;
        }
        agent.contact.reset(nominal);
        setLive(index, true);
        agent.speed = agent.cold ? 5.3 : 0;
        agent.cold = false;
        if (originStaged(agent)) {
          agent.stop = 0;
          arrive(agent);
        } else {
          agent.stop = stations.findIndex((distance) => distance > agent.distance + 1);
        }
        continue;
      }
      const advance = (distance: number) => {
        const next = at(agent, distance), turn = next.yaw - nominal.yaw;
        const stepped = agent.contact.move({ x: next.x - nominal.x, z: next.z - nominal.z,
          yaw: Math.atan2(Math.sin(turn), Math.cos(turn)) }, dt, obstacles, nominal);
        if (stepped) agent.distance = distance;
        return stepped;
      };
      if (agent.dwell > 0) {
        agent.wait = { reason: 'dwell' };
        const busyDoor = doorOccupied?.has(index) && agent.occupiedSeconds < 14;
        if (busyDoor) agent.occupiedSeconds += dt;
        if (!busyDoor && servedStop(agent) !== protectedStop)
          agent.dwell = Math.max(0, agent.dwell - dt);
        // An open passenger stop must hold even when the bay slopes. A
        // speed target alone leaves the service brake proportional to drift.
        if (physics?.drive(id, registration, { throttle: 0, steer: 0, brake: 1 }, 'bus', undefined, true, true))
          agent.pending = undefined;
        else advance(agent.distance);
        continue;
      }
      if (dispatch && atTerminalBerth && agent.stop === -1) agent.terminal = true;
      if (dispatch && agent.terminal) {
        agent.wait = { reason: 'terminal' };
        if (observer && Math.hypot(agent.pose.x - observer.x, agent.pose.z - observer.z) > terminalRetirementDistance &&
            passenger?.slot !== index) {
          physics?.remove(id);
          setLive(index, false);
          Object.assign(agent, { terminal: false, speed: 0, returnAt: clock + 28,
            berth: undefined, berthIndex: -1, pendingBerth: undefined, sweep: undefined, leaving: false });
        } else if (!physics?.guide(id, registration, { ...nominal, speed: 0 }, 'bus')) {
          advance(agent.distance);
        }
        continue;
      }
      if (!agent.berth && !agent.pendingBerth && agent.route.resolveBerth && stations[agent.stop] - agent.distance < 108 &&
          clock - agent.berthCheckedAt >= .75) {
        agent.berthCheckedAt = clock;
        agent.pendingBerth = agent.route.resolveBerth(agent.stop);
      }
      const proposed = agent.route.berths?.[agent.stop] ?? agent.pendingBerth;
      const needsBerth = agent.route.requiresBerth && !agent.berth && !proposed;
      const waitingForTerminal = needsBerth && agent.route.throughService && agent.stop === stations.length - 1;
      if (needsBerth && !waitingForTerminal && stations[agent.stop] - agent.distance <= 20) {
        nextStop(agent);
      }
      let manoeuvreStop = waitingForTerminal ? Math.max(agent.distance, stations[agent.stop] - 39) : Infinity;
      let manoeuvreWait: TrafficWait | undefined = waitingForTerminal ? { reason: 'berth' } : undefined;
      if (!agent.berth && proposed && agent.distance >= proposed.approach - .3) {
        const start = Math.max(agent.distance, proposed.approach);
        const candidate = { ...proposed, approach: start };
        const canAlign = start <= proposed.station - 16;
        const sweepAt = (d: number) => berthPose(path, candidate, d);
        const blocker = canAlign ? laneSweepBlocker(sweepAt, start, proposed.station, busFootprint, manoeuvreTraffic(), blocked, 5) : 'terrain';
        if (!blocker) {
          agent.berth = candidate;
          agent.berthIndex = agent.stop;
          agent.sweep = laneSweep(sweepAt, start, proposed.station, busFootprint);
          agent.berthWait = 0;
        } else {
          agent.berthWait += dt;
          const needed = protectedStop === agent.stop;
          if (!needed && (agent.berthWait >= 6 || !canAlign || blocker === 'terrain')) {
            nextStop(agent);
            agent.berthWait = 0;
          } else {
            manoeuvreStop = Math.max(agent.distance, proposed.approach);
            manoeuvreWait = { reason: 'berth', blocker };
          }
        }
      }
      if (agent.berth && agent.stop === agent.berthIndex && agent.distance >= agent.berth.station - 1.75 &&
          Math.abs(agent.speed) < .35 && !curbsideDoor(agent.pose, agent.berth)) {
        agent.berthWait += dt;
        const needed = protectedStop === agent.stop;
        if (agent.berthWait >= 8 && !needed) {
          // Continue from the actual pose with a checked departure sweep.
          nextStop(agent);
          agent.berthWait = 0;
        }
      }
      if (agent.berth && agent.berth.endpoint !== 'terminal' && !agent.leaving && agent.distance >= agent.berth.station - 1.75 && servedStop(agent) < 0 &&
          agent.berthIndex !== agent.stop) {
        const berth = agent.berth, sweepAt = (d: number) => berthPose(path, berth, d);
        const blocker = laneSweepBlocker(sweepAt, agent.distance, berth.departure, busFootprint, manoeuvreTraffic(), blocked, 5);
        if (blocker) {
          manoeuvreStop = agent.distance;
          manoeuvreWait = { reason: 'lane-change', blocker };
        } else {
          agent.leaving = true;
          agent.sweep = laneSweep(sweepAt, agent.distance, berth.departure, busFootprint);
        }
      }
      const station = (agent.berthIndex === agent.stop ? agent.berth?.station : undefined) ?? stations[agent.stop] ?? Infinity;
      let signal = Infinity;
      let gate: TrafficWait | undefined;
      let admit: TrafficCrossing | undefined;
      let waitingTurn: TrafficCrossing | undefined;
      const reach = Math.max(18, agent.speed ** 2 / (2 * 2.2) + 11);
      for (const crossing of agent.gates) {
        const line = trafficStopLine(crossing);
        const gap = line - agent.distance;
        if (gap < (physics ? -.15 : 0) || gap > reach || line >= signal) continue;
        if (crossing.turnPriorityAfter !== undefined && gap < 3.2 && agent.speed < .35) waitingTurn = crossing;
        const red = !crossing.unsignalized && isGreen && !isGreen(crossing.phase);
        const occupant = red ? undefined : crossingOccupant(crossing, external) ?? crossingOccupant(crossing, obstacles);
        let wait: TrafficWait | undefined;
        if (red) {
          wait = { reason: 'signal' };
        } else if (occupant) {
          wait = { reason: 'junction', blocker: occupant.trafficId };
        } else if (walkways && crossing.walkLinks?.some(link => walkways!.has(link))) {
          wait = { reason: 'pedestrian', blocker: crossing.walkLinks.find(link => walkways!.has(link)) };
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
        if (wait) { signal = line; gate = wait; }
        // A bus already rolling around the ring keeps priority while an
        // entering vehicle still has room to stop outside the shared lane.
        else if (physics && (gap <= nativeEntryClearance || agent.speed > .7 && gap <= (crossing.entryReach ?? 0)))
          admit = crossing;
      }
      agent.turnWait = waitingTurn ? agent.turnWait + dt : 0;
      agent.requestedTurn = waitingTurn && agent.turnWait >= waitingTurn.turnPriorityAfter! ? waitingTurn : undefined;
      const selected = agent.berth ?? proposed;
      const dockingSpeed = selected && Math.abs(selected.offset) > 2 ? 4.6 : 5.8;
      const approachPace = selected && agent.distance < selected.approach
        ? Math.sqrt(dockingSpeed ** 2 + 2 * 2.2 * (selected.approach - agent.distance)) : Infinity;
      const pace = Math.min(agent.berth ? dockingSpeed : 10.8, approachPace,
        path.speedLimitAt?.(agent.distance + 4) ?? Infinity);
      const terminal = dispatch ? path.length : Infinity;
      const stopAt = Math.min(station, signal - (physics ? 1.6 : 0), terminal, manoeuvreStop);
      let target = Math.min(pace, Math.sqrt(2 * 2.2 * Math.max(0, stopAt - agent.distance)));
      if (target <= .45) agent.wait = manoeuvreWait ?? (station <= signal
        ? { reason: agent.berth && !curbsideDoor(agent.pose, agent.berth) ? 'berth' : 'dwell' } : gate);
      const current = physics?.frame(id);
      const movement = current ? Math.hypot(current.velocity.x, current.velocity.z) : agent.speed;
      const deceleration = current ? 2.4 : 3.4;
      const headway = current ? 1.6 + movement * .4 : 1.3;
      const horizon = headway + 1.5 + movement ** 2 / (2 * deceleration);
      const yawError = Math.atan2(Math.sin(pose.yaw - nominal.yaw), Math.cos(pose.yaw - nominal.yaw));
      const currentFootprint = target > 0 && obstacles.length ? busFootprint(pose) : undefined;
      const projectedVicinity = target > 0 && vicinity.length
        ? vicinity.map(body => ({ body, x: body.x, z: body.z, r: busDiscRadius + body.radius, r2: (busDiscRadius + body.radius) ** 2 }))
        : undefined;
      const stopHorizon = Math.min(horizon, Math.max(0, stopAt - agent.distance) + headway + 2);
      // An existing stop already requests the lowest possible speed.
      for (let ahead = .5; target > 0 && obstacles.length && ahead < stopHorizon && agent.distance + ahead < path.length; ahead++) {
        const guide = at(agent, agent.distance + ahead);
        const residual = current ? Math.max(0, 1 - ahead / 7) : 0;
        const px = guide.x + (pose.x - nominal.x) * residual;
        const pz = guide.z + (pose.z - nominal.z) * residual;
        const pyaw = guide.yaw + yawError * residual;
        const predicted = { x: px, z: pz, yaw: pyaw };
        let peer: (typeof peers)[number] | undefined;
        for (let p = 0; p < peers.length; p++) {
          const other = peers[p];
          if (Math.abs(px - other.pose.x) > 11.2 || Math.abs(pz - other.pose.z) > 11.2) continue;
          const gap = busBodyGap(predicted, other.pose);
          // After a bump the bus that can increase the gap may pull away.
          // The other driver holds until there is clearance ahead.
          if (gap < busBodyClearance && (other.gap >= busBodyClearance || gap <= other.gap + .015)) {
            peer = other;
            break;
          }
        }
        const sin = Math.sin(pyaw), cos = Math.cos(pyaw);
        let outside = false;
        for (let d = 0; d < 5; d++) {
          const off = busDiscOffsets[d];
          if (blocked(px + sin * off, pz + cos * off, busDiscRadius)) { outside = true; break; }
        }
        let blocker: DrivingObstacle | undefined;
        if (!peer && !outside && projectedVicinity) {
          let predictedFootprint: DrivingObstacle[] | undefined;
          for (let v = 0; v < projectedVicinity.length; v++) {
            const item = projectedVicinity[v];
            const bound = 3.96 + item.r;
            if (Math.abs(px - item.x) >= bound || Math.abs(pz - item.z) >= bound) continue;
            let hit = false;
            for (let d = 0; d < 5; d++) {
              const off = busDiscOffsets[d];
              const dx = px + sin * off - item.x, dz = pz + cos * off - item.z;
              if (dx * dx + dz * dz < item.r2) { hit = true; break; }
            }
            if (!hit) continue;
            if (item.body.pedestrian) { blocker = item.body; break; }
            predictedFootprint ??= busFootprint(predicted);
            if (!canAdvanceFootprint(currentFootprint!, predictedFootprint, [item.body])) {
              blocker = item.body;
              break;
            }
          }
        }
        if (!peer && !outside && !blocker) continue;
        const limit = Math.sqrt(2 * deceleration * Math.max(0, ahead - headway));
        if (limit < target) {
          target = limit;
          agent.wait = { reason: peer || blocker ? 'following' : 'terrain', blocker: peer?.id ?? blocker?.trafficId };
        }
        break;
      }
      const change = target > agent.speed ? 1.2 : 3.4;
      const speed = agent.speed + Math.sign(target - agent.speed) * Math.min(Math.abs(target - agent.speed), change * dt);
      const next = Math.min(station, signal, manoeuvreStop, path.length, agent.distance + speed * dt);
      if (physics) {
        if (target > .6 && stopAt - agent.distance > nativeEntryClearance) agent.admitted = admit;
        if (current && Math.hypot(current.position.x - nominal.x, current.position.z - nominal.z) < 1.35) physics.demote(id);
        const lookahead = agent.berth ? 3.6 + Math.max(0, agent.speed) * .25 : 6 + Math.max(0, agent.speed) * .55;
        const goal = at(agent, Math.min(path.length, agent.distance + lookahead));
        const stoppedAtSignal = Math.min(signal - agent.distance - 1.6, manoeuvreStop - agent.distance) <= .02 &&
          (current || physics.near(pose));
        const live = stoppedAtSignal ? physics.drive(id, registration, { throttle: 0, steer: 0, brake: 1 }, 'bus',undefined,true)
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
      if (next === station && (!agent.route.requiresBerth || agent.berthIndex === agent.stop && agent.berth)) {
        arrive(agent);
      } else if (next >= path.length) {
        if (dispatch) Object.assign(agent, { terminal: true, speed: 0 });
        else {
          setLive(index, false);
          Object.assign(agent, { distance: 0, speed: 0, returnAt: clock + 28 });
        }
      } else if (next === signal) {
        agent.speed = 0;
      }
    }
  }

  function syncPhysical() {
    if (!physics) return;
    for (const index of [...liveSlots]) {
      const agent = agents[index];
      if (!agent.live) continue;
      const id = busId(index), body = physics.frame(id);
      if (!body) continue;
      const { path, stations } = agent.route;
      agent.distance = projectingDistance({ length: path.length, at: distance => at(agent, distance) }, agent.distance, body.position);
      Object.assign(agent.pose, { x: body.position.x, z: body.position.z, yaw: body.yaw });
      agent.contact.restoreMotion(0);
      agent.speed = Math.max(0, body.speed);
      // A bus sliding across the lane can have zero forward speed. It must
      // finish the impact before the timetable declares it parked or retired.
      if (body.impactRecovery>0 || Math.abs(body.lateralSpeed)>.85 || body.upright<.72) continue;
      const station = (agent.berthIndex === agent.stop ? agent.berth?.station : undefined) ?? stations[agent.stop];
      if (station !== undefined && Math.abs(agent.distance - station) < 1.8 && agent.speed < 0.75 && !agent.dwell &&
          (!agent.route.requiresBerth || agent.berthIndex === agent.stop && agent.berth) &&
          (!agent.berth || curbsideDoor(agent.pose, agent.berth))) arrive(agent);
      if (agent.distance >= path.length - 0.8) {
        if (agent.route.dispatch) {
          if (agent.stop === -1 && !agent.dwell && agent.speed < .75) agent.terminal = true;
        } else if (!physics.near(agent.pose)) {
          physics.remove(id);
          setLive(index, false);
          Object.assign(agent, { distance: 0, speed: 0, returnAt: clock + 28 });
        }
      }
    }
  }
  function rideDetails({ slot, origin }: AmbientBusSeat) {
    const agent = agents[slot], route = agent?.route;
    if (!route) return;
    const currentStop = servedStop(agent), lastStop = route.stations.length - 1;
    const next = route.throughService ? (agent.stop < 0 ? lastStop : Math.max(origin + 1, agent.stop)) : origin + 1;
    const previous = route.throughService ? Math.max(origin, currentStop, next - 1) : origin;
    const start = route.stopNames?.[previous], target = route.stopNames?.[next];
    if (!route || !start || !target) return;
    const targetDistance = route.stations[next];
    const legDistance = route.stations[Math.min(previous, next - 1)];
    return { start, target, destination: route.destination, routeNumber: route.routeNumber ?? '8', frame: frame(agent, slot),
      currentStop, throughService: route.throughService, lastStop,
      open: stoppedAtDoor(agent, slot),
      progress: Math.max(0, Math.min(1, (agent.distance - legDistance) / (targetDistance - legDistance))) };
  }

  function startPose({ slot, origin }: AmbientBusSeat) {
    const route = agents[slot]?.route;
    if (!route || route.stations[origin] === undefined) return;
    const berth = route.berths?.[origin] ?? route.resolveBerth?.(origin);
    return berth?.pose ?? route.path.at(route.stations[origin]);
  }
  function stoppedAtDoor(agent: Agent, slot: number) {
    if (!agent.live || !agent.dwell || (agent.route.requiresBerth && !agent.berth) || (agent.berth && !curbsideDoor(agent.pose, agent.berth))) return false;
    if (originStaged(agent) && servedStop(agent) === 0 && agent.dwell > 6.5) return false;
    const body = physics?.frame(busId(slot));
    const speed = body ? Math.hypot(body.velocity.x, body.velocity.z) : Math.abs(agent.speed + agent.contact.longitudinalRecoil());
    return speed < (agent.berth ? .13 : .35) && (!body || body.upright >= 0.65 && Math.abs(body.velocity.y) < 0.45 &&
      Math.abs(body.spin.y) < 0.2);
  }
  function atDoor(person?: DrivePoint): AmbientBusSeat | undefined {
    if (!person) return;
    for (const slot of liveSlots) {
      const agent = agents[slot];
      const origin = servedStop(agent);
      if (origin < 0 || !agent.route.stopNames?.[origin + 1] ||
          !nearBusDoor(person, agent.pose, -1)) continue;
      if (stoppedAtDoor(agent, slot)) return { slot, origin };
    }
  }
  function atDriverDoor(person?: DrivePoint) {
    if (!person) return;
    for (const slot of liveSlots) {
      if (claimed.has(slot)) continue;
      const agent = agents[slot];
      if (busyDoors?.has(slot) || !nearBusDoor(person, agent.pose, 1)) continue;
      const current = frame(agent, slot), body = current.physical;
      if (current.opacity < .72 || Math.abs(current.speed) > .18 || body &&
          (body.upright < .85 || Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z) > .25 ||
            Math.hypot(body.spin.x, body.spin.y, body.spin.z) > .18)) continue;
      return { slot, frame: current };
    }
  }
  function claim(slot: number) {
    if (claimed.has(slot) || !agents[slot]?.live) return false;
    claimed.set(slot, { frame: { ...frame(agents[slot], slot), controlled: true }, lastUpdatedClock: clock, idleSeconds: 0 });
    setLive(slot, false);
    return true;
  }
  function releaseClaim(slot?: number) {
    const targets = slot === undefined ? [...claimed.keys()] : claimed.has(slot) ? [slot] : [];
    if (!targets.length) return false;
    for (const target of targets) {
      const entry = claimed.get(target)!;
      claimed.delete(target);
      const agent = agents[target];
      if (!agent) continue;
      const pose = entry.frame.pose;
      const { path, stations } = agent.route;
      const pathView = { length: path.length, at: (d: number) => path.at(d) };
      let distance = projectingDistance(pathView, agent.distance, pose);
      let ref = path.at(distance);
      if (Math.hypot(ref.x - pose.x, ref.z - pose.z) > 6) {
        let bestD = distance, bestErr = Infinity;
        for (let d = 0; d <= path.length; d += 4) {
          const sample = path.at(d);
          const err = (sample.x - pose.x) ** 2 + (sample.z - pose.z) ** 2;
          if (err < bestErr) { bestErr = err; bestD = d; }
        }
        distance = projectingDistance(pathView, bestD, pose);
        ref = path.at(distance);
      }
      const yawDiff = Math.abs(Math.atan2(Math.sin(pose.yaw - ref.yaw), Math.cos(pose.yaw - ref.yaw)));
      if (Math.hypot(ref.x - pose.x, ref.z - pose.z) <= 8 && yawDiff <= 0.7 && distance < path.length - 1) {
        const next = stations.findIndex(d => d > distance + 1);
        Object.assign(agent, {
          cold: false, distance, speed: Math.max(0, entry.frame.speed), dwell: 0, terminal: false,
          wait: undefined, admitted: undefined, requestedTurn: undefined, turnWait: 0,
          berth: undefined, berthIndex: -1, pendingBerth: undefined, berthCheckedAt: -Infinity,
          sweep: undefined, leaving: false, berthWait: 0, occupiedSeconds: 0,
          stop: next >= 0 ? next : -1,
          pending: entry.frame.physical ? rigidVehicleCheckpoint(entry.frame.physical) : undefined,
        });
        agent.contact.reset(pose);
        agent.contact.restoreMotion(agent.speed);
        setLive(target, true);
      } else {
        physics?.remove(busId(target));
        setLive(target, false);
        const startPose = path.at(agent.initial);
        Object.assign(agent, {
          cold: false, distance: agent.initial, speed: 0, dwell: 0, terminal: false, returnAt: clock + 28,
          wait: undefined, admitted: undefined, requestedTurn: undefined, turnWait: 0,
          berth: undefined, berthIndex: -1, pendingBerth: undefined, sweep: undefined, leaving: false, pending: undefined,
        });
        agent.contact.reset(startPose);
      }
    }
    return true;
  }
  function restoreClaim(slot: number) {
    const agent = agents[slot];
    if (!agent) return;
    claimed.set(slot, { frame: { ...frame(agent, slot), controlled: true }, lastUpdatedClock: clock, idleSeconds: 0 });
    setLive(slot, false);
  }
  function presentClaim(slot: number, pose: DrivePose, speed: number, physical: CityRigidFrame | undefined,
    signal: -1 | 0 | 1, open: boolean) {
    const entry = claimed.get(slot);
    if (!entry) return;
    const agent = agents[slot];
    if (agent) {
      const path = agent.route.path;
      agent.distance = projectingDistance({ length: path.length, at: d => path.at(d) }, agent.distance, pose);
    }
    entry.lastUpdatedClock = clock;
    entry.idleSeconds = 0;
    entry.frame = { ...entry.frame, pose, speed, physical, signal, active: true, open, opacity: 1,
      currentStop: open ? -1 : undefined, platformId: undefined, platform: undefined, controlled: true };
  }
  function openDoors() {
    const out: { seat: AmbientBusSeat; pose: DrivePose }[] = [];
    for (const slot of liveSlots) {
      const agent = agents[slot];
      const origin = servedStop(agent);
      if (origin < 0 || !agent.route.stopNames?.[origin + 1] || !stoppedAtDoor(agent, slot)) continue;
      out.push({ seat: { slot, origin }, pose: agent.pose });
    }
    return out;
  }

  function capture(seat: AmbientBusSeat): AmbientBusCheckpoint {
    const agent = agents[seat.slot];
    const frame = physics?.frame(busId(seat.slot));
    const physical = frame ? rigidVehicleCheckpoint(frame) : agent.pending;
    const { x, z, yaw } = physical ?? agent.pose;
    return { ...seat, x, z, yaw, distance: agent.distance, speed: agent.speed,
      dwell: agent.dwell, destination: agent.route.destination, routeNumber: agent.route.routeNumber ?? '8',
      ...(agent.route.throughService ? { nextStop: agent.stop } : {}),
      ...(physical ? { physical } : {}) };
  }
  function accepts(checkpoint: AmbientBusCheckpoint, arrived: boolean) {
    const detail = rideDetails(checkpoint), route = agents[checkpoint.slot]?.route;
    if (!detail || !route || detail.destination !== checkpoint.destination || detail.routeNumber !== checkpoint.routeNumber ||
        checkpoint.distance > route.path.length || (arrived && !checkpoint.dwell)) return false;
    if (route.throughService) {
      const next = checkpoint.nextStop;
      if (next === undefined || next >= route.stations.length || (next >= 0 && next <= checkpoint.origin) ||
          (arrived && next !== -1)) return false;
    } else if (checkpoint.nextStop !== undefined) return false;
    const nominal = route.path.at(checkpoint.distance);
    return Math.hypot(checkpoint.x - nominal.x, checkpoint.z - nominal.z) < 64;
  }
  function resume(checkpoint: AmbientBusCheckpoint, arrived: boolean) {
    const agent = agents[checkpoint.slot], next = checkpoint.nextStop ?? checkpoint.origin + (arrived ? 2 : 1);
    const served = checkpoint.nextStop === undefined ? checkpoint.origin + (arrived ? 1 : 0)
      : next === -1 ? agent.route.stations.length - 1 : next - 1;
    const mapped = agent.route.berths?.[served] ?? agent.route.resolveBerth?.(served);
    const berth = mapped && curbsideDoor(checkpoint, mapped) ? mapped : undefined;
    setLive(checkpoint.slot, true);
    Object.assign(agent, { cold: false, distance: checkpoint.distance, speed: checkpoint.speed,
      dwell: checkpoint.dwell, terminal: false, entryDistance: 0, admitted: undefined,
      requestedTurn: undefined, turnWait: 0,
      berth, sweep: undefined, berthWait: 0, occupiedSeconds: 0, leaving: false, visit: 1,
      berthIndex: berth ? served : -1, pendingBerth: undefined, berthCheckedAt: -Infinity,
      stop: next < agent.route.stations.length ? next : -1, pending: checkpoint.physical });
    agent.contact.reset({ x: checkpoint.x, z: checkpoint.z, yaw: checkpoint.yaw });
    agent.contact.restoreMotion(checkpoint.speed);
  }
  return {
    step, reset, syncPhysical, atDoor, openDoors, rideDetails, startPose, capture, accepts, resume,
    atDriverDoor, claim, releaseClaim, isClaimed: (slot: number) => claimed.has(slot),
    restoreClaim, presentClaim, nativeId: busId, hasSlot: (slot: number) => Boolean(agents[slot]),
    frames: () => agents.map((agent, index) => claimed.get(index)?.frame ||
      (!agent.live && dormantFrames[index]) || frame(agent, index)),
    inspect: () => agents.map(({ live, distance, speed, wait }, index) => {
      const id = busId(index);
      const reason: TrafficWait | undefined = wait ?? (live && Math.abs(speed) < .05 && physics?.hasVehicle(id)
        ? { reason: 'physical' } : undefined);
      return { id, distance, speed, wait: reason };
    }),
    obstacles: (except?: number) => {
      const out: DrivingObstacle[] = [];
      for (const index of liveSlots) {
        if (index === except) continue;
        out.push(...footprint(agents[index], index));
      }
      return out;
    },
  };
}

export type ScheduledBusTraffic = ReturnType<typeof createScheduledBusTraffic>;
