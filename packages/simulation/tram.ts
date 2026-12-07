import { tramLocal, tramPoint, tramRailHead, tramServiceRoutes, type TramServiceRoute, type TramStop } from '../world/tram-track';
import type { DrivingObstacle } from './driving';
import type { PassengerMotion, PassengerPose } from './passenger';

export const tramModels = {
  '71-605': { length: 15, width: 2.60, roof: 3.15, floor: .89, firstStep: .30, base: 7.50,
    truckBase: 1.94, wheelRadius: .355, tare: 18850, power: 180000, startAccel: 1.5, serviceBrake: 1.52,
    doors: [-5.65, -.25, 5.65], doorWidth: 1.43 },
  '71-619K': { length: 15.33, width: 2.50, roof: 3.08, floor: .88, firstStep: .32, base: 7.50,
    truckBase: 1.94, wheelRadius: .355, tare: 20000, power: 200000, startAccel: 1.4, serviceBrake: 1.50,
    doors: [-5.92, -2.05, 2.05, 5.92], doorWidth: 1.34 },
} as const;
export type TramModel = keyof typeof tramModels;
const route13Fleet = [
  { id: 'tram-3135', number: '3135', model: '71-619K', evidence: 'dated-route' },
  { id: 'tram-3136', number: '3136', model: '71-619K', evidence: 'dated-route' },
  { id: 'tram-ktm5-reconstruction', number: '71-605', model: '71-605', evidence: 'reconstruction' },
 ] as const;
type FleetEntry = { id: string; number: string; model: TramModel; route: string; evidence: 'dated-route' | 'reconstruction' };
const supplements = [...tramServiceRoutes.keys()].filter(route => route !== '13');
export const tramConsist: readonly FleetEntry[] = [
  ...route13Fleet.map(entry => ({ ...entry, route: '13' })),
  ...supplements.flatMap(route => [1, 2].map(number => ({
    id: `tram-${route}-${number}`, number: `${route}/${number}`, route,
    model: '71-605' as const, evidence: 'reconstruction' as const,
  }))),
];
export function tramRouteForCar(id: string) {
  return tramServiceRoutes.get(tramConsist.find(item => item.id === id)?.route ?? '13')!;
}
type Cab = { x: number; z: number; yaw: number; squatting: boolean; seat?: number };
type TramMotion = { s: number; speed: number; acceleration: number; next: number; dwell: number; roll: number;
  rollRate: number; pitch: number; pitchRate: number; heave: number; heaveRate: number; joint: number };
export type TramRideSave = { car: string; x: number; z: number; yaw: number; squatting: boolean;
  seat?: number; motion: TramMotion };
type Car = { entry: FleetEntry; route: TramServiceRoute; limits: number[]; motion: TramMotion };
export type TramGround = { height(x: number, z: number): number; covered(x: number, z: number): boolean;
  open(x: number, z: number, radius: number): boolean };
export type TramFrame = ReturnType<typeof tramFrame>;
export type TramRideFrame = { cab: Cab; frame: TramFrame; next: TramStop; stop: TramStop; canExit: boolean };

const dwellTime = 19;
const terminalDwell = 36;
const runSpeed = 13.9;
const plannedBrake = .96;
const stopTolerance = .10;
const near = (a: {x: number; z: number}, b: {x: number; z: number}, meters: number) =>
  (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < meters ** 2;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const normalized = (yaw: number) => Math.atan2(Math.sin(yaw), Math.cos(yaw));

// The forward speed envelope includes braking for every curve in the loop.
const speedStep = 5;
function routeLimits(route: TramServiceRoute) {
  const limits = Array.from({ length: Math.ceil(route.length / speedStep) }, (_, i) =>
    Math.min(runSpeed, Math.sqrt(.78 / Math.max(.001, Math.abs(route.curvature(i * speedStep))))));
  for (let i = 2 * limits.length - 1; i >= 0; --i) {
    const a = i % limits.length, b = (a + 1) % limits.length;
    limits[a] = Math.min(limits[a], Math.sqrt(limits[b] ** 2 + 2 * plannedBrake * speedStep));
  }
  return limits;
}
const limitsByRoute = new Map([...tramServiceRoutes].map(([id, route]) => [id, routeLimits(route)]));

function rest(route: TramServiceRoute, stop: number, hold: number): TramMotion {
  return { s: route.stops[stop].distance, speed: 0, acceleration: 0, next: (stop + 1) % route.stops.length,
    dwell: hold, roll: 0, rollRate: 0, pitch: 0, pitchRate: 0, heave: 0, heaveRate: 0, joint: 0 };
}

function tramFrame(car: Car, ground: TramGround) {
  const { route } = car, m = car.motion, spec = tramModels[car.entry.model];
  const front = route.sample(m.s + spec.base * .5), rear = route.sample(m.s - spec.base * .5);
  const yFront = tramRailHead(ground.height, front);
  const yRear = tramRailHead(ground.height, rear);
  const stop = route.stops[(m.next + route.stops.length - 1) % route.stops.length];
  const x = (front.x + rear.x) / 2, z = (front.z + rear.z) / 2;
  return { ...car.entry, x, z, y: (yFront + yRear) / 2, yaw: Math.atan2(front.x - rear.x, front.z - rear.z),
    grade: Math.atan2(yFront - yRear, spec.base), s: m.s, speed: m.speed, roll: m.roll, pitch: m.pitch,
    heave: m.heave, joint: m.joint, stop, destination: route.destination(m.s + 2),
    doors: m.dwell > 0 && m.speed < .05,
    front: { ...front, y: yFront, yaw: route.yaw(m.s + spec.base * .5, spec.truckBase / 2) },
    rear: { ...rear, y: yRear, yaw: route.yaw(m.s - spec.base * .5, spec.truckBase / 2) },
  };
}

const serviceLoad = 3720;
export function tramTraction(model: TramModel, speed: number, mass = tramModels[model].tare + serviceLoad) {
  const spec = tramModels[model];
  return Math.min(spec.startAccel * (spec.tare + 8680), spec.power * .88 / Math.max(.5, speed), mass * 9.81 * .20);
}

function spring(position: number, velocity: number, target: number, hz: number, damping: number, dt: number) {
  const w = 2 * Math.PI * hz;
  velocity += ((target - position) * w * w - 2 * damping * w * velocity) * dt;
  return [position + velocity * dt, velocity] as const;
}

function closeConflict(pose: ReturnType<TramServiceRoute['sample']>, obstacles: readonly DrivingObstacle[],
  halfDepth = 1.35) {
  return obstacles.some(other => {
    if (!near(pose, other, other.radius + halfDepth + 1.5)) return false;
    const [x, z] = tramLocal(pose, other.x, other.z);
    return Math.abs(x) < other.radius + 1.25 && Math.abs(z) < other.radius + halfDepth;
  });
}

function stepCar(car: Car, dt: number, ground: TramGround, lead: number, focus?: {x: number; z: number},
                 obstacles: readonly DrivingObstacle[] = []) {
  const { route } = car, m = car.motion, spec = tramModels[car.entry.model];
  if (m.dwell > 0) {
    m.dwell = Math.max(0, m.dwell - dt);
    m.acceleration = 0;
  } else {
    const remain = route.ahead(m.s, route.stops[m.next].distance);
    const pose = route.sample(m.s);
    const local = focus && near(pose, focus, 260);
    const brakeDistance = m.speed ** 2 / (2 * plannedBrake) + 5;
    let clearance = Math.min(remain, Math.max(0, lead - spec.length - 9));
    if (local) {
      // Sweep continuously from inside the front bogie/bumper overhang (7.5..7.665 m) forward in overlapping 2 m windows
      // so vehicles or pedestrians immediately ahead of the 7.66 m front bumper cannot hide in a blind spot.
      const frontHalf = spec.length / 2;
      const ahead = Math.min(90, brakeDistance + frontHalf + 4);
      const startProbe = Math.max(3.5, frontHalf - 2.2);
      for (let d = startProbe; d <= ahead; d += 2) {
        const target = route.sample(m.s + d);
        const uncovered = d >= frontHalf - .2 && !ground.covered(target.x, target.z);
        if (uncovered || closeConflict(target, obstacles, 1.35)) {
          clearance = Math.min(clearance, Math.max(0, d - frontHalf - 2.4));
          break;
        }
      }
    }
    const mass = spec.tare + serviceLoad;
    const ahead = route.sample(m.s + 6), behind = route.sample(m.s - 6);
    const grade = local && ground.covered(ahead.x, ahead.z) && ground.covered(behind.x, behind.z)
      ? clamp((tramRailHead(ground.height, ahead) - tramRailHead(ground.height, behind)) / 12, -.09, .09) : 0;
    const cap = car.limits[Math.floor(m.s / speedStep) % car.limits.length];
    const target = Math.min(cap, Math.sqrt(2 * plannedBrake * Math.max(0, clearance - .05 - m.speed * .36)));
    const resistance = 9.81 * (.003 + grade) + 2.8 * m.speed ** 2 / mass;
    const traction = tramTraction(car.entry.model, m.speed, mass) / mass - resistance;
    const goal = clamp((target - m.speed) * 1.9, -spec.serviceBrake, Math.min(1.32, traction));
    m.acceleration += clamp(goal - m.acceleration, -2.5 * dt, 1.55 * dt);
    const nextSpeed = clamp(m.speed + m.acceleration * dt, 0, runSpeed);
    const step = Math.min(clearance, Math.max(0, (m.speed + nextSpeed) * .5 * dt));
    const earlier = m.s;
    const atBerth = remain - step < stopTolerance && clearance + .001 >= remain;
    m.s = atBerth && (step >= remain - .001 || nextSpeed < .4)
      ? route.stops[m.next].distance : route.wrap(m.s + step);
    m.speed = nextSpeed;
    if (clearance <= .001 && remain > stopTolerance) {
      m.speed = 0;
      m.acceleration = 0;
    }
    if (atBerth && m.speed < .4) {
      const stop = route.stops[m.next];
      m.s = stop.distance;
      m.next = (m.next + 1) % route.stops.length;
      m.dwell = stop.terminal ? terminalDwell : dwellTime;
      m.speed = 0;
      m.acceleration = 0;
    }
    if (step > 0 && m.speed > 1.8) for (const sign of [-1, 1]) for (const axle of [-1, 1]) {
      const offset = sign * spec.base / 2 + axle * spec.truckBase / 2;
      if (Math.floor((earlier + offset) / 25) !== Math.floor((earlier + step + offset) / 25)) {
        m.heaveRate += Math.min(.18, .012 * m.speed);
        m.pitchRate += sign * .035 * Math.min(1, m.speed / 8);
        ++m.joint;
      }
    }
  }
  const lateral = m.speed ** 2 * route.curvature(m.s);
  [m.roll, m.rollRate] = spring(m.roll, m.rollRate, clamp(lateral * .025, -.047, .047), 1.25, .58, dt);
  [m.pitch, m.pitchRate] = spring(m.pitch, m.pitchRate, m.acceleration * .012, 1.65, .66, dt);
  [m.heave, m.heaveRate] = spring(m.heave, m.heaveRate, 0, 2.15, .58, dt);
}

export function tramSeats(model: TramModel) {
  const seats: {x: number; z: number}[] = [];
  for (let z = -6; z < 5.8; z += .735) for (const x of [-.87, .86]) {
    const spec = tramModels[model];
    if (x < 0 && spec.doors.some(door => Math.abs(z - door) < spec.doorWidth / 2 + .25)) continue;
    seats.push({ x, z });
  }
  return seats;
}

const seatsByModel = { '71-605': tramSeats('71-605'), '71-619K': tramSeats('71-619K') };
export function tramOccupiedSeats(model: TramModel) {
  return seatsByModel[model].flatMap((seat, i) => i % 5 === 2 ? [{ ...seat, id: i }] : []);
}
const occupiedSeats = { '71-605': tramOccupiedSeats('71-605'), '71-619K': tramOccupiedSeats('71-619K') };

export function tramBoarding(frame: TramFrame, ground: TramGround) {
  if (!frame.doors) return [];
  const spec = tramModels[frame.model];
  return spec.doors.flatMap(door => {
    // Platforms in the history are running-track markers. Take the physical
    // boarding edge from the right-hand doors and the current walkable grade.
    const [x, z] = tramPoint(frame, -spec.width / 2 - .58, door);
    const y = ground.height(x, z);
    if (!ground.covered(x, z) || !ground.open(x, z, .26) || Math.abs(y - frame.y) > .46) return [];
    return [{ x, z, y, door, inferred: frame.stop.access !== 'historical-stop' }];
  });
}

export function readTramRide(value: unknown): TramRideSave | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const entry = value as Partial<TramRideSave>;
  const car = tramConsist.find(item => item.id === entry.car);
  if (!car || typeof entry.squatting !== 'boolean' || !entry.motion || typeof entry.motion !== 'object') return undefined;
  const spec = tramModels[car.model], route = tramServiceRoutes.get(car.route)!;
  const m = entry.motion;
  const bounded = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
  if (!bounded(entry.x, -spec.width / 2 - .35, spec.width / 2 - .1) ||
      !bounded(entry.z, -spec.length / 2 + .51, spec.length / 2 - 1.24) || !bounded(entry.yaw, -Math.PI, Math.PI) ||
      !bounded(m.s, 0, route.length) || !bounded(m.speed, 0, runSpeed) || !bounded(m.acceleration, -1.6, 1.6) ||
      !bounded(m.dwell, 0, terminalDwell) || !Number.isInteger(m.next) || !bounded(m.next, 0, route.stops.length - 1) ||
      !Number.isSafeInteger(m.joint) || m.joint < 0 ||
      ![m.roll, m.rollRate, m.pitch, m.pitchRate, m.heave, m.heaveRate].every(n => bounded(n, -1, 1)) ||
      (entry.seat !== undefined && (!Number.isInteger(entry.seat) ||
        !bounded(entry.seat, 0, seatsByModel[car.model].length - 1) || occupiedSeats[car.model].some(seat => seat.id === entry.seat))))
    return undefined;
  // An autosave can land between entering a door recess and stepping down.
  // Restore that pose only at a stopped car with a door at the saved position.
  if (entry.x! < -spec.width / 2 + .02 &&
      (m.dwell <= 0 || m.speed > .05 || !spec.doors.some(door => Math.abs(door - entry.z!) < spec.doorWidth / 2)))
    return undefined;
  const remain = route.ahead(m.s, route.stops[m.next].distance);
  const previous = route.stops[(m.next + route.stops.length - 1) % route.stops.length];
  if (remain > route.ahead(previous.distance, route.stops[m.next].distance) + .12 ||
      (m.dwell > 0 && (m.speed > 0 || Math.abs(m.s - previous.distance) > .01))) return undefined;
  return { car: car.id, x: entry.x!, z: entry.z!, yaw: entry.yaw!, squatting: entry.squatting,
    ...(entry.seat !== undefined ? { seat: entry.seat } : {}),
    motion: { s: m.s, speed: m.speed, acceleration: m.acceleration, next: m.next, dwell: m.dwell, roll: m.roll,
      rollRate: m.rollRate, pitch: m.pitch, pitchRate: m.pitchRate, heave: m.heave, heaveRate: m.heaveRate, joint: m.joint } };
}

export function createTrams(ground: TramGround, routeIds?: ReadonlySet<string>) {
  const cars: Car[] = [];
  tramConsist.forEach((entry, i) => {
    if (routeIds && !routeIds.has(entry.route)) return;
    const route = tramServiceRoutes.get(entry.route)!;
    const byStop = (label: string, direction: number) => route.stops.findIndex(s => s.label === label && s.direction === direction);
    const defaultStop = i === 0 ? byStop('Театр оперы и балета', 0) :
      i === 1 ? byStop('Театр оперы и балета', 1) : i === 2 ? byStop('Сад Мичуринцев', 0) :
      Math.floor(route.stops.length * (entry.id.endsWith('-1') ? .21 : .67));
    const spaced = route.stops.findIndex((_, n) => {
      const stop = route.stops[(defaultStop + n) % route.stops.length];
      const p = route.sample(stop.distance);
      return !cars.some(other => near(p, other.route.sample(other.motion.s), 32));
    });
    const stop = i < 3 || spaced < 0 ? defaultStop : (defaultStop + spaced) % route.stops.length;
    cars.push({ entry, route, limits: limitsByRoute.get(entry.route)!, motion: rest(route, stop, 26 + (i > 2 ? i % 7 : 0)) });
  });
  let ride: { car: Car; cab: Cab } | undefined;
  const frame = (car: Car) => tramFrame(car, ground);
  const nearby = (point: {x: number; z: number}, range: number) => cars.filter(car => near(point, car.route.sample(car.motion.s), range));
  const riding = () => ride ? frame(ride.car) : undefined;
  function board(from: PassengerPose, to: {x: number; z: number}): number | undefined {
    if (ride) return;
    for (const car of nearby(to, 11)) {
      const shown = frame(car), spec = tramModels[shown.model];
      const [ax, az] = tramLocal(shown, from.x, from.z), [bx, bz] = tramLocal(shown, to.x, to.z);
      const threshold = -spec.width / 2 - .38;
      if (bx <= threshold || bx - ax < .0005 || ax > -spec.width / 2 + .09) continue;
      const z = az + (bz - az) * clamp((threshold - ax) / (bx - ax), 0, 1);
      if (!tramBoarding(shown, ground).some(place => Math.abs(place.door - z) < spec.doorWidth / 2 - .15)) continue;
      ride = { car, cab: { x: -spec.width / 2 + .27, z, yaw: normalized(from.yaw - shown.yaw), squatting: false } };
      return -shown.yaw;
    }
  }

  function walk(dt: number, motion: PassengerMotion) {
    if (!ride) return;
    const { cab } = ride, shown = frame(ride.car), spec = tramModels[shown.model];
    if (cab.seat !== undefined) return;
    if (motion.squat) cab.squatting = !cab.squatting;
    const speed = cab.squatting ? 1.05 : 2;
    const dx = -motion.side * speed * dt, dz = motion.forward * speed * dt;
      if (Math.hypot(dx, dz) > .001) cab.yaw = Math.atan2(dx, dz);
      const z = clamp(cab.z + dz, -spec.length / 2 + .52, spec.length / 2 - 1.26);
      const door = tramBoarding(shown, ground).find(place => Math.abs(place.door - z) < spec.doorWidth / 2 - .18);
      const outside = cab.x + dx;
      if (door && outside < -spec.width / 2 - .35) {
        ride = undefined;
        return { x: door.x, z: door.z, y: door.y, yaw: normalized(cab.yaw + shown.yaw), yawDelta: shown.yaw };
      }
      if (!door && Math.abs(cab.x) > .55 && Math.abs(dz) > .0001) {
        const seat = seatsByModel[shown.model].some(station => station.x * cab.x > 0 && Math.abs(station.z - z) < .32);
        if (!seat) cab.z = z;
      } else cab.z = z;
      cab.x = clamp(outside, door ? -spec.width / 2 - .34 : -.53, .53);
  }

  return {
    frames: (at: {x: number; z: number}) => nearby(at, 470).map(frame),
    riding,
    step(dt: number, at: {x: number; z: number}, obstacles: readonly DrivingObstacle[]) {
      const poses = cars.map(car => car.route.sample(car.motion.s));
      const clearances = cars.map((car, i) => {
        const tracked = poses[i];
        let lead = Infinity;
        for (let j = 0; j < cars.length; ++j) {
          if (i === j) continue;
          const other = cars[j], pose = poses[j];
          if (car.route === other.route) {
            lead = Math.min(lead, car.route.ahead(car.motion.s, other.motion.s));
            continue;
          }
          if (!near(tracked, pose, 115)) continue;
          for (let d = 10; d < Math.min(110, lead); d += 5) {
            const ahead = car.route.sample(car.motion.s + d);
            if (!near(ahead, pose, 5.5)) continue;
            const [side, forward] = tramLocal(ahead, pose.x, pose.z);
            if (Math.abs(side) < 1.4 && Math.abs(forward) < 3.1) lead = Math.min(lead, d + forward);
          }
        }
        return lead;
      });
      for (let i = 0; i < cars.length; ++i) stepCar(cars[i], dt, ground, clearances[i], at, obstacles);
    },
    obstacles(at: {x: number; z: number}) {
      return nearby(at, 140).flatMap(car => {
        const shown = frame(car), motion = { x: Math.sin(shown.yaw) * shown.speed, z: Math.cos(shown.yaw) * shown.speed };
        return [-6, -4, -2, 0, 2, 4, 6].map(offset => {
          const [x, z] = tramPoint(shown, 0, offset);
          return { x, z, radius: 1.33, trafficId: car.entry.id, trafficMotion: motion, yieldMargin: 1 };
        });
      });
    },
    board,
    walk,
    seat() {
      if (!ride) return false;
      const { cab, car } = ride;
      if (cab.seat !== undefined) {
        cab.seat = undefined;
        cab.x = Math.sign(cab.x) * .46;
        return true;
      }
      const index = seatsByModel[car.entry.model].findIndex((position, i) =>
        Math.hypot(position.x - cab.x, position.z - cab.z) < .72 &&
        !occupiedSeats[car.entry.model].some(seat => seat.id === i));
      if (index < 0) return false;
      Object.assign(cab, seatsByModel[car.entry.model][index], { seat: index, yaw: 0, squatting: false });
      return true;
    },
    presentation(): TramRideFrame | undefined {
      if (!ride) return undefined;
      const shown = frame(ride.car);
      return { cab: { ...ride.cab }, frame: shown, stop: shown.stop,
        next: ride.car.route.stops[ride.car.motion.next], canExit: tramBoarding(shown, ground).length > 0 };
    },
    snapshot(): TramRideSave | undefined {
      if (!ride) return;
      const { seat, ...cab } = ride.cab;
      return { ...cab, ...(seat === undefined ? {} : { seat }), car: ride.car.entry.id, motion: { ...ride.car.motion } };
    },
    restore(snapshot?: TramRideSave) {
      ride = undefined;
      if (!snapshot) return;
      const car = cars.find(candidate => candidate.entry.id === snapshot.car);
      if (!car) return;
      car.motion = { ...snapshot.motion };
      ride = { car, cab: { x: snapshot.x, z: snapshot.z, yaw: snapshot.yaw,
        squatting: snapshot.squatting, seat: snapshot.seat } };
    },
  };
}
