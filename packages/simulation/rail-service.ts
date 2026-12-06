import { railStock, type RailStockDoor, type RailStockId } from '../world/rail-stock';
import type { RailInfrastructure } from '../world/rail-infrastructure';
import { railDoorPath } from './rail-boarding';

export type RailDirection = 1 | -1;
export interface RailXYZ { x: number; y: number; z: number }
export interface RailPose extends RailXYZ { yaw: number; pitch: number; roll: number }
export interface RailTrackSample extends RailXYZ { wayId: number; speedLimit?: number }
export interface RailBlock { id: string; from: number; to: number; direction: RailDirection }
export interface RailSwitch { nodeId: number; s: number; viaWayId: number; reverseWayId?: number }
export interface RailCrossing { nodeId: number; s: number }
export interface RailStop { id: string; name: string; s: number; from: number; to: number; side: RailDirection; platformId?: string }
export interface RailRoute {
  id: string;
  length: number;
  stops: readonly RailStop[];
  blocks: readonly RailBlock[];
  switches: readonly RailSwitch[];
  crossings: readonly RailCrossing[];
  /** Shared canonical railhead geometry. Route chainage is in metres. */
  sample(s: number): RailTrackSample;
  boardingPlatform?(s: number, side: RailDirection): string | undefined;
  platformSupport?: Pick<RailInfrastructure,'platformAt'>;
}
export interface RailRun {
  id: string;
  routeId: string;
  direction: RailDirection;
  fleet: readonly { model: RailStockId; facing: RailDirection }[];
  category: 'commuter' | 'long-distance' | 'freight';
  /** Seconds after starting the modelled traffic clock. */
  dispatch: number;
  initialStop?: string;
  interval: number;
  turnaround: boolean;
  /** Service pattern evidence. Interval and partial route bounds are modelled. */
  evidence?: string;
}
export interface RailServiceHooks {
  platformOpen?(x: number, z: number, y: number): boolean;
  setCrossingClosed?(nodeId: number, closed: boolean): void;
  crossingClear?(nodeId: number): boolean;
  setSwitchRoute?(nodeId: number, viaWayId: number): void;
  /** Only called near the player. Withhold movement until the scene is available. */
  covered?(x: number, z: number): boolean;
}
export interface RailCarFrame extends RailPose {
  id: string;
  model: RailStockId;
  bogies: readonly [RailPose, RailPose];
  wheelDistanceM: number;
  doors: Partial<Record<RailStockDoor['id'], number>>;
  doorSeconds: number;
  nextExit?: string;
  onwardExitUnavailable?: boolean;
  couplers: readonly [RailXYZ, RailXYZ];
}
export interface RailTrainFrame {
  id: string;
  routeId: string;
  direction: RailDirection;
  speed: number;
  acceleration: number;
  distance: number;
  remaining: number;
  destination: string;
  stop?: RailStop;
  next?: RailStop;
  cars: RailCarFrame[];
}
interface Motion {
  direction: RailDirection;
  s: number;
  previousS: number;
  speed: number;
  acceleration: number;
  stopIndex: number;
  nextIndex: number;
  dwell: number;
  doorsHeld: number;
  due: number;
  wait: number;
  active: boolean;
}
export interface RailServiceSnapshot {
  version: 1;
  time: number;
  carry: number;
  trains: { id: string; routeId: string; blockId: string | undefined; motion: Motion }[];
}
interface Car {
  id: string;
  facing: RailDirection;
  model: RailStockId;
  offset: number;
}
interface Train {
  run: RailRun;
  route: RailRoute;
  m: Motion;
  cars: Car[];
  length: number;
  mass: number;
  power: number;
  adhesion: number;
  force: number;
  brake: number;
  maxSpeed: number;
  overlaps: ReadonlyMap<string, readonly { own: RailBlock; other: RailBlock }[]>;
  berths: Map<string, readonly RailStockDoor['id'][]>;
  exitHints: Map<string,string | null>;
}

const frameStep = .1;
const margin = 7;
const crossingLeadTime = 22;
const designDescendingGrade = .035;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const routeSample = (route: RailRoute, s: number) => route.sample(clamp(s, 0, route.length));
const categoryPriority = { 'commuter': 2, 'long-distance': 1, freight: 0 };
const terminal = (train: Train) => train.m.direction === 1 ? train.route.stops.length - 1 : 0;
const dwellTime = (train: Train, index: number) => index === terminal(train) ? 75 :
  train.run.category === 'commuter' ? 24 : train.run.category === 'long-distance' ? 55 : 8;

function clearance(train: Train, s = train.m.s) {
  return [s - train.length / 2, s + train.length / 2] as const;
}

function items<T>(values: readonly T[], from: number, to: number, start: (item: T) => number,
  end = start): T[] {
  let low = 0, high = values.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (end(values[mid]) < from) low = mid + 1;
    else high = mid;
  }
  const result: T[] = [];
  for (let i = low; i < values.length && start(values[i]) <= to; i++) result.push(values[i]);
  return result;
}

const blocksAt = (train: Train, from: number, to: number) =>
  items(train.route.blocks, from, to, b => b.from, b => b.to);
const switchesAt = (train: Train, from: number, to: number) =>
  items(train.route.switches, from, to, x => x.s);
const crossingsAt = (train: Train, from: number, to: number) =>
  items(train.route.crossings, from, to, x => x.s);

function makeTrain(run: RailRun, route: RailRoute): Train {
  let cursor = -run.fleet.reduce((n, part) => n + railStock[part.model].couplerLengthM, 0) / 2;
  const length = -2 * cursor;
  let mass = 0, power = 0, adhesion = 0, force = 0;
  const cars = run.fleet.map((part, i) => {
    const spec = railStock[part.model];
    const car = { ...part, id: run.id + '/' + (i + 1), offset: cursor + spec.couplerLengthM / 2 };
    cursor += spec.couplerLengthM;
    mass += spec.emptyMassKg + (spec.interior?.seats.length ?? 0) * 75;
    power += spec.motorPowerW;
    if (spec.motorPowerW > 0) {
      adhesion += spec.emptyMassKg;
      force += spec.id === 'ep2k' ? 302_000 : 100_000;
    }
    return car;
  });
  if (route.stops.length < 2 || !cars.length || !power ||
    route.stops[0].s < length / 2 || route.stops.at(-1)!.s > route.length - length / 2 ||
    (run.turnaround && run.category !== 'commuter')) throw new Error('Invalid rail run ' + run.id);
  const requestedStop = route.stops.findIndex(stop => stop.name === run.initialStop);
  const stopIndex = requestedStop >= 0 ? requestedStop : run.direction === 1 ? 0 : route.stops.length - 1;
  return {
    run, route, cars, length, mass, power, adhesion, force,
    brake: run.category === 'freight' ? .49 : .72,
    maxSpeed: run.category === 'freight' ? 22.22 : run.category === 'commuter' ? 33.33 : 38.89,
    m: { direction: run.direction, s: route.stops[stopIndex].s, previousS: route.stops[stopIndex].s, speed: 0, acceleration: 0,
      stopIndex, nextIndex: stopIndex + run.direction, dwell: 0, doorsHeld: 0, due: run.dispatch, wait: 0, active: false },
    overlaps: new Map(), berths: new Map(), exitHints: new Map(),
  };
}

function tangent(route: RailRoute, s: number, facing: RailDirection, radius: number) {
  const rear = routeSample(route, s - radius * facing);
  const front = routeSample(route, s + radius * facing);
  return chord(rear, front);
}

function chord(rear: RailXYZ, front: RailXYZ): RailPose {
  const dx = front.x - rear.x, dz = front.z - rear.z, dy = front.y - rear.y;
  return { x: (rear.x + front.x) / 2, y: (rear.y + front.y) / 2, z: (rear.z + front.z) / 2,
    yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), roll: 0 };
}


function carBogiePoses(route: RailRoute, car: Car, center: number) {
  const spec = railStock[car.model];
  const s = center + car.offset;
  const atBogie = (p: number) => {
    const bs = s + p * car.facing;
    const onRail = routeSample(route, bs);
    return { ...tangent(route, bs, car.facing, Math.max(...spec.axlesZ)), x: onRail.x, y: onRail.y, z: onRail.z };
  };
  return [atBogie(spec.bogieCenterZ[0]), atBogie(spec.bogieCenterZ[1])] as const;
}

function admittedDoors(train: Train, car: Car, stop: RailStop) {
  const { route } = train, key = stop.id + ':' + car.id;
  const cached = train.berths.get(key);
  if (cached) return cached;
  const pose = chord(...carBogiePoses(route,car,stop.s));
  const allowed = (railStock[car.model].interior?.doors ?? []).filter(door => {
    const ds = stop.s + car.offset + car.facing * door.z;
    if (door.side * car.facing !== stop.side || ds < stop.from || ds > stop.to) return false;
    if (!route.boardingPlatform) return true;
    if (!stop.platformId) return false;
    if (!route.platformSupport) return route.boardingPlatform(ds,stop.side) === stop.platformId;
    const aperture = Math.max(0,door.width / 2 - .27);
    return [0,-aperture,aperture].some(offset =>
      railDoorPath({ ...pose, model:car.model },door,door.z+offset,stop.platformId!,route.platformSupport!));
  }).map(door => door.id);
  train.berths.set(key,allowed);
  return allowed;
}

function nextCarExit(train: Train, car: Car) {
  const { m, route } = train;
  if (!route.platformSupport || !railStock[car.model].interior) return;
  const key = car.id + '/' + m.direction + '/' + m.stopIndex;
  if (train.exitHints.has(key)) return train.exitHints.get(key) ?? undefined;
  let next: string | undefined;
  for (let i=m.nextIndex; route.stops[i]; i+=m.direction) {
    if (admittedDoors(train,car,route.stops[i]).length) { next = route.stops[i].name; break; }
  }
  if (!next && train.run.turnaround) {
    for (let i=terminal(train)-m.direction; route.stops[i]; i-=m.direction) {
      if (admittedDoors(train,car,route.stops[i]).length) { next = route.stops[i].name; break; }
    }
  }
  train.exitHints.set(key,next ?? null);
  return next;
}

function carFrame(train: Train, car: Car, stop?: RailStop, center = train.m.s, platformOpen?: RailServiceHooks['platformOpen']): RailCarFrame {
  const { m, route } = train;
  const spec = railStock[car.model], s = center + car.offset;
  const bogies = carBogiePoses(route,car,center), pose = chord(...bogies);
  const turn = bogies[1].yaw - bogies[0].yaw;
  const curvature = Math.atan2(Math.sin(turn), Math.cos(turn)) / (spec.bogieCenterZ[1] - spec.bogieCenterZ[0]);
  pose.roll = clamp(Math.atan2(m.speed ** 2 * curvature,9.81) * .23,-.055,.055);
  const doors: RailCarFrame['doors'] = {};
  const doorSeconds = !route.stops[m.nextIndex] && m.wait > 0 ? Math.max(2.5,m.dwell) : m.dwell;
  if (stop && m.speed < .04 && doorSeconds > 0 && train.run.category !== 'freight') {
    for (const id of admittedDoors(train,car,stop)) {
      const door = spec.interior!.doors.find(door => door.id === id)!;
      const aperture = Math.max(0,door.width / 2 - .27);
      const support = route.platformSupport;
      if (platformOpen && support && stop.platformId && ![0,-aperture,aperture].some(offset =>
        railDoorPath({ ...pose, model:car.model },door,door.z+offset,stop.platformId!,support,platformOpen))) continue;
      doors[id] = clamp(doorSeconds / 1.15,0,1);
    }
  }
  const nextExit = nextCarExit(train,car);
  const terminalExit = train.run.turnaround || admittedDoors(train,car,route.stops[terminal(train)]).length > 0;
  const end = (sign: RailDirection, height: number) => {
    const sample = routeSample(route, s + sign * car.facing * spec.couplerLengthM / 2);
    return { x: sample.x, z: sample.z, y: sample.y + height };
  };
  return { ...pose, id: car.id, model: car.model, bogies, doors, doorSeconds, nextExit,
    onwardExitUnavailable: Boolean(route.platformSupport && (!nextExit || !terminalExit)),
    wheelDistanceM: s * car.facing, couplers: [end(-1, spec.rearCouplerY), end(1, spec.frontCouplerY)] };
}

function trainFrame(train: Train, alpha: number, platformOpen?: RailServiceHooks['platformOpen']): RailTrainFrame {
  const { m, route } = train;
  const s = m.previousS + (m.s - m.previousS) * clamp(alpha,0,1);
  const stop = route.stops[m.stopIndex], next = route.stops[m.nextIndex];
  const destination = route.stops[terminal(train)];
  return { id: train.run.id, routeId: route.id, direction: m.direction, speed: m.speed,
    acceleration: m.acceleration, distance: m.direction === 1 ? m.s - route.stops[0].s : route.stops.at(-1)!.s - m.s,
    remaining: Math.abs(destination.s - m.s), destination: destination.name, stop, next,
    cars: train.cars.map(car => carFrame(train, car, stop,s,platformOpen)) };
}

function speedLimit(train: Train, s: number) {
  const {route} = train;
  const r = 18;
  const rear = tangent(route, s - r, 1, r / 2), ahead = tangent(route, s + r, 1, r / 2);
  const angle = ahead.yaw - rear.yaw;
  const curve = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) / (r * 2);
  return Math.min(train.maxSpeed, routeSample(route,s).speedLimit ?? Infinity,
    Math.sqrt(.8 / Math.max(.0001, curve)));
}

function near(a: Pick<RailXYZ, 'x' | 'z'>, b: Pick<RailXYZ, 'x' | 'z'>, range: number) {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= range ** 2;
}

function stepTrain(train: Train, dt: number, authority: number) {
  const { m, route } = train;
  const next = route.stops[m.nextIndex];
  if (!next) return;
  const grade = Math.sin(tangent(route, m.s, m.direction, 10).pitch);
  // Reserve enough distance for the same train braking on the design downhill gradient.
  const plannedBrake = Math.max(.20, train.brake - 9.81 * Math.max(designDescendingGrade, -grade));
  let target = Math.sqrt(2 * plannedBrake * Math.max(0, authority - m.speed * .35));
  target = Math.min(target, speedLimit(train, m.s));
  for (let ahead = 26; ahead <= Math.min(authority, 1_600); ahead *= 1.26)
    target = Math.min(target, Math.sqrt(speedLimit(train, m.s + ahead * m.direction) ** 2 + 2 * plannedBrake * ahead));
  const drag = 9.81 * (.0016 + grade) + 11 * m.speed ** 2 / train.mass;
  const traction = Math.min(train.force, train.power * .89 / Math.max(1, m.speed), train.adhesion * 9.81 * .22) / train.mass;
  const desired = clamp((target - m.speed) * 1.3, -train.brake - drag, Math.max(-train.brake - drag, traction - drag));
  m.acceleration += clamp(desired - m.acceleration, -1.35 * dt, .58 * dt);
  const speed = clamp(m.speed + m.acceleration * dt, 0, train.maxSpeed);
  const distance = Math.min(authority, (m.speed + speed) / 2 * dt);
  m.s += m.direction * distance;
  m.speed = speed;
  if (distance >= authority - .001) {
    m.speed = 0;
    m.acceleration = 0;
  }
  if (Math.abs(m.s - next.s) > .08 || m.speed > .16) return;
  m.s = next.s;
  m.speed = 0;
  m.acceleration = 0;
  m.stopIndex = m.nextIndex;
  m.nextIndex += m.direction;
  m.dwell = dwellTime(train, m.stopIndex);
  m.doorsHeld = 0;
}

export function createRailService(routes: readonly RailRoute[], runs: readonly RailRun[], hooks: RailServiceHooks = {}) {
  const byRoute = new Map(routes.map(route => [route.id, route]));
  const trains = runs.map(run => {
    const route = byRoute.get(run.routeId);
    if (!route) throw new Error('Unknown rail route ' + run.routeId);
    return makeTrain(run, route);
  });
  const byRun = new Map(trains.map(train => [train.run.id, train]));
  if (byRun.size !== runs.length || byRoute.size !== routes.length) throw new Error('Duplicate railway id');
  const trackBlocks = new Map(routes.map(route => [route.id, new Map(route.blocks.map(b => [b.id, b]))]));
  for (const train of trains) {
    const blocks = trackBlocks.get(train.route.id)!;
    const relation = new Map<string, { own: RailBlock; other: RailBlock }[]>();
    for (const other of routes) {
      const shared = other.blocks.flatMap(b => {
        const own = blocks.get(b.id);
        return own ? [{ own, other: b }] : [];
      });
      if (shared.length) relation.set(other.id,shared);
    }
    train.overlaps = relation;
  }
  const occupied = new Map<string, Train>();
  const locked = new Map<number, Train>();
  let closed = new Set<number>();
  let time = 0, carry = 0;

  function markOccupied(train: Train, m = train.m, tracks = occupied, switches = locked) {
    if (!m.active) return true;
    const [rear, front] = clearance(train,m.s);
    const blocks = blocksAt(train,rear,front), nodes = switchesAt(train,rear - 4,front + 4);
    if (blocks.some(b => tracks.has(b.id) && tracks.get(b.id) !== train) ||
      nodes.some(n => switches.has(n.nodeId) && switches.get(n.nodeId) !== train)) return false;
    for (const b of blocks) tracks.set(b.id, train);
    for (const n of nodes) switches.set(n.nodeId, train);
    return true;
  }

  function compatible(train: Train, m: Motion, other: Train, their: Motion): boolean {
    const shared = train.overlaps.get(other.route.id);
    if (!shared) return true;
    const available = (owner: Train, motion: Motion, b: RailBlock) => motion.direction === 1
      ? b.to >= motion.s - owner.length / 2 : b.from <= motion.s + owner.length / 2;
    return !shared.some(pair => pair.own.direction * m.direction !== pair.other.direction * their.direction &&
      available(train,m,pair.own) && available(other,their,pair.other));
  }

  function turn(train: Train, m: Motion) {
    return trains.every(other => other === train || !other.m.active || compatible(train,m,other,other.m));
  }

  function applyCrossings(next: Set<number>) {
    for (const id of closed) if (!next.has(id)) hooks.setCrossingClosed?.(id,false);
    for (const id of next) if (!closed.has(id)) hooks.setCrossingClosed?.(id,true);
    closed = next;
  }

  function advance(focus?: Pick<RailXYZ, 'x' | 'z'>) {
    time += frameStep;
    occupied.clear();
    locked.clear();
    for (const train of trains) {
      train.m.previousS = train.m.s;
      markOccupied(train);
    }
    const order = [...trains].sort((a,b) => {
      const moving = (tr: Train) => tr.m.active && tr.m.speed > .5 ? 1 : 0;
      const rank = (tr: Train) => categoryPriority[tr.run.category] * 15 + tr.m.wait;
      return moving(b) - moving(a) || rank(b) - rank(a) || a.run.id.localeCompare(b.run.id);
    });
    for (const train of order) {
      const { m, run, route } = train;
      if (!m.active) {
        if (time < m.due) continue;
        const index = m.due === run.dispatch ? m.stopIndex : run.direction === 1 ? 0 : route.stops.length - 1;
        const staged = { ...m, active: true, s: route.stops[index].s, previousS: route.stops[index].s,
          direction: run.direction, stopIndex: index,
          nextIndex: index + run.direction, speed: 0, acceleration: 0, dwell: dwellTime(train,index), doorsHeld: 0, wait: 0 };
        if (turn(train,staged) && markOccupied(train,staged)) train.m = staged;
        else m.wait += frameStep;
        continue;
      }
      if (m.dwell > 0) {
        m.dwell = Math.max(0, m.dwell - frameStep);
        continue;
      }
      if (!route.stops[m.nextIndex]) {
        if (run.turnaround) {
          const direction = -m.direction as RailDirection;
          if (!turn(train,{ ...m,direction })) {
            m.wait += frameStep;
            // The doors remain available while the driver waits for a route.
            continue;
          }
          m.direction = direction;
          m.wait = 0;
          m.nextIndex = m.stopIndex + direction;
          m.dwell = 10;
          m.doorsHeld = 0;
        } else {
          // Keep the final consist registered until its departure and scenery culling.
          const at = routeSample(route,m.s);
          if (!focus || !near(at,focus,130)) {
            m.active = false;
            m.due = time + run.interval;
          } else m.dwell = 20;
        }
        continue;
      }

      const plannedBrake = Math.max(.20, train.brake - designDescendingGrade * 9.81);
      const look = Math.max(36, m.speed ** 2 / (2 * plannedBrake) + m.speed * 1.4 + 18);
      const nextStop = route.stops[m.nextIndex];
      const targetDistance = Math.abs(nextStop.s - m.s);
      const nose = m.s + m.direction * train.length / 2;
      const limit = nose + (Math.min(look,targetDistance) + margin) * m.direction;
      const lo = Math.min(nose,limit), hi = Math.max(nose,limit);
      let authority = targetDistance;
      const reserveBlocks = blocksAt(train,lo,hi);
      const reserveSwitches = switchesAt(train,lo - 4,hi + 4);
      for (const b of reserveBlocks) {
        const owner = occupied.get(b.id);
        if (!owner || owner === train) continue;
        const s = m.direction === 1 ? b.from : b.to;
        authority = Math.min(authority, Math.max(0,(s - nose) * m.direction - margin));
      }
      for (const sw of reserveSwitches) {
        const owner = locked.get(sw.nodeId);
        if (owner && owner !== train) authority = Math.min(authority,Math.max(0,(sw.s - nose) * m.direction - 12));
      }

      for (const crossing of crossingsAt(train,lo,hi)) {
        if (hooks.crossingClear?.(crossing.nodeId) === false)
          authority = Math.min(authority, Math.max(0, (crossing.s - nose) * m.direction - 9));
      }
      if (focus && hooks.covered && near(routeSample(route,m.s),focus,350)) {
        const check = Math.min(look,targetDistance) + margin;
        for (let offset = 0; offset <= check; offset += 16) {
          const at = routeSample(route,nose + offset * m.direction);
          if (!hooks.covered(at.x,at.z)) {
            authority = Math.min(authority,Math.max(0,offset - margin - 16));
            break;
          }
        }
      }
      const reserve = nose + m.direction * Math.min(look,authority + margin);
      for (const b of reserveBlocks) {
        if (b.from > Math.max(nose,reserve) || b.to < Math.min(nose,reserve) || occupied.has(b.id)) continue;
        occupied.set(b.id, train);
      }
      for (const sw of reserveSwitches) {
        if (sw.s > Math.max(nose,reserve) || sw.s < Math.min(nose,reserve) || locked.has(sw.nodeId)) continue;
        locked.set(sw.nodeId,train);
        hooks.setSwitchRoute?.(sw.nodeId,m.direction === -1 ? sw.reverseWayId ?? sw.viaWayId : sw.viaWayId);
      }
      m.wait = authority < 1 && m.speed < .1 ? m.wait + frameStep : 0;
      stepTrain(train,frameStep,authority);
      markOccupied(train);
    }

    const next = new Set<number>();
    for (const train of trains) {
      const { m } = train;
      if (!m.active) continue;
      const [rear, front] = clearance(train);
      const extension = m.dwell > 15 || !train.route.stops[m.nextIndex] ? 0 :
        Math.max(45, m.speed * crossingLeadTime + 15);
      for (const c of crossingsAt(train, rear - (m.direction === -1 ? extension : 0) - 10,
        front + (m.direction === 1 ? extension : 0) + 10)) next.add(c.nodeId);
    }
    applyCrossings(next);
  }

  return {
    tick(dt: number, focus?: Pick<RailXYZ, 'x' | 'z'>) {
      if (!Number.isFinite(dt) || dt < 0) return;
      carry += Math.min(dt,.5);
      while (carry + 1e-8 >= frameStep) { carry -= frameStep; advance(focus); }
    },
    frame(runId: string) {
      const train = byRun.get(runId);
      return train?.m.active ? trainFrame(train,carry / frameStep,hooks.platformOpen) : undefined;
    },
    frames(focus?: Pick<RailXYZ, 'x' | 'z'>, pinnedRunId?: string) {
      return trains.filter(train => train.m.active && (!focus || train.run.id === pinnedRunId ||
        near(routeSample(train.route,train.m.s),focus,540 + train.length / 2))).map(train => trainFrame(train,carry / frameStep,hooks.platformOpen));
    },
    holdDoor(runId: string, carId: string, doorId: RailStockDoor['id']) {
      const train = byRun.get(runId), car = train?.cars.find(c => c.id === carId);
      if (!train?.m.active || !car || train.m.doorsHeld >= 6) return false;
      const stop = train.route.stops[train.m.stopIndex];
      if ((carFrame(train,car,stop,train.m.s,hooks.platformOpen).doors[doorId] ?? 0) < .6) return false;
      const more = Math.min(6 - train.m.doorsHeld, Math.max(0,2.5 - train.m.dwell));
      train.m.dwell += more;
      train.m.doorsHeld += more;
      return train.m.dwell >= 2;
    },
    crossingClosed(nodeId: number) { return closed.has(nodeId); },
    snapshot(): RailServiceSnapshot {
      return { version: 1, time, carry: Math.max(0,carry), trains: trains.map(train => ({
        id: train.run.id, routeId: train.route.id, blockId: blocksAt(train,train.m.s,train.m.s)[0]?.id,
        motion: { ...train.m },
      })) };
    },
    restore(snapshot: RailServiceSnapshot) {
      if (snapshot?.version !== 1 || !Number.isFinite(snapshot.time) || snapshot.time < 0 ||
        !Number.isFinite(snapshot.carry) || snapshot.carry < 0 || snapshot.carry >= frameStep ||
        !Array.isArray(snapshot.trains) || snapshot.trains.length !== trains.length) return false;
      const data = new Map(snapshot.trains.map(record => [record?.id, record]));
      const tracks = new Map<string, Train>(), switches = new Map<number, Train>();
      for (const train of trains) {
        const saved = data.get(train.run.id), m = saved?.motion;
        const { route } = train;
        if (!m || saved.routeId !== route.id || saved.blockId !== blocksAt(train,m.s,m.s)[0]?.id || ![m.s,m.previousS,m.speed,m.acceleration,m.dwell,m.doorsHeld,m.due,m.wait].every(Number.isFinite) ||
          typeof m.active !== 'boolean' || (m.direction !== 1 && m.direction !== -1) ||
          m.s < train.length / 2 || m.s > route.length - train.length / 2 ||
          Math.abs(m.s - m.previousS) > train.maxSpeed * frameStep + .1 ||
          m.speed < 0 || m.speed > train.maxSpeed || Math.abs(m.acceleration) > 2 ||
          m.dwell < 0 || m.dwell > 81 || m.doorsHeld < 0 || m.doorsHeld > 6 ||
          m.due < 0 || m.wait < 0 || !Number.isInteger(m.stopIndex) || !Number.isInteger(m.nextIndex) ||
          m.stopIndex < 0 || m.stopIndex >= route.stops.length ||
          m.nextIndex !== m.stopIndex + m.direction ||
          (m.dwell > 0 && (m.speed !== 0 || Math.abs(m.s - route.stops[m.stopIndex].s) > .09)) ||
          !markOccupied(train,m,tracks,switches)) return false;
        if (m.active) {
          for (const other of trains) {
            const their = data.get(other.run.id)?.motion;
            if (other !== train && their?.active && !compatible(train,m,other,their)) return false;
          }
          const last = route.stops[m.stopIndex].s;
          const next = route.stops[m.nextIndex]?.s ?? last;
          if (m.s < Math.min(last,next) - .09 || m.s > Math.max(last,next) + .09) return false;
        }
      }
      for (const train of trains) train.m = { ...data.get(train.run.id)!.motion };
      time = snapshot.time;
      carry = snapshot.carry;
      // Clear stale crossing state before applying restored positions and approaches.
      const restored = new Set<number>();
      for (const train of trains) if (train.m.active) {
        const [rear, front] = clearance(train);
        const forward = Math.max(45, train.m.speed * crossingLeadTime + 15);
        for (const c of crossingsAt(train,rear - (train.m.direction < 0 ? forward : 0) - 10,
          front + (train.m.direction > 0 ? forward : 0) + 10)) restored.add(c.nodeId);
      }
      applyCrossings(restored);
      return true;
    },
  };
}
export type RailService = ReturnType<typeof createRailService>;
