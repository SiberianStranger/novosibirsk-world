import { clamp, createCarGround, createDrivingTelemetry, initialDynamics } from './car-physics';
import { createVehicleContact, type VehicleRecoil } from './planar-contact';
import type { CityRigidFrame } from './city-rigid-physics';
import { readRigidCheckpoint, type RigidCheckpoint } from './rigid-checkpoint';
import type { DriveInput, DrivePoint, DrivePose, DrivingFrame, DrivingObstacle, DrivingOptions } from './driving';

export type BusSignal = -1 | 0 | 1;
export interface BusDriveState extends DrivePose {
  speed: number;
  steer: number;
  remainder: number;
  signal: BusSignal;
  occupied: boolean;
  driverExit: DrivePose;
  handover: number;
  scheduledSlot?: number;
  recoil?: VehicleRecoil;
  rigid?: RigidCheckpoint;
}

export const urbanBus = {
  length: 10.4, width: 2.48, roofHeight: 3, wheelbase: 5.97, mass: 11200, powerKw: 160,
  maxSpeed: 80 / 3.6, reverseSpeed: 3.3, steerLimit: 0.57,
  driverDoor: 3.45, passengerDoor: 0, doorWidth: 1.42, floorHeight: 0.59,
} as const;
const quantum = 1 / 120;
const radius = 1.22;
const bodyOffsets = [-3.96, -1.98, 0, 1.98, 3.96];
const driverPace = 1.5;
const angle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));

export function busPoint(pose: DrivePose, lateral: number, forward: number) {
  const s = Math.sin(pose.yaw), c = Math.cos(pose.yaw);
  return { x: pose.x + c * lateral + s * forward, z: pose.z - s * lateral + c * forward };
}

export const busDoorThreshold = urbanBus.width / 2 + 0.28 + 0.025;
export const busDoorHalfClearance = urbanBus.doorWidth / 2 - 0.28;

export function busLocalPoint(pose: DrivePose, person: DrivePoint) {
  const dx = person.x - pose.x, dz = person.z - pose.z;
  const s = Math.sin(pose.yaw), c = Math.cos(pose.yaw);
  return { x: c * dx - s * dz, z: s * dx + c * dz };
}

export const busFootprint = (pose: DrivePose): DrivingObstacle[] =>
  bodyOffsets.map((offset) => ({ ...busPoint(pose, 0, offset), radius, yieldMargin: 0.75 }));

/** Positive clearance or negative penetration of the full upright body outlines. */
export function busBodyGap(a: DrivePose, b: DrivePose) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const separation = (axis: number) => {
    const reach = (pose: DrivePose) => (urbanBus.length * Math.abs(Math.cos(axis - pose.yaw)) +
      urbanBus.width * Math.abs(Math.sin(axis - pose.yaw))) / 2;
    return Math.abs(dx * Math.sin(axis) + dz * Math.cos(axis)) - reach(a) - reach(b);
  };
  return Math.max(separation(a.yaw), separation(a.yaw + Math.PI / 2),
    separation(b.yaw), separation(b.yaw + Math.PI / 2));
}

export function busSpaceOpen(pose: DrivePose, isBlocked: DrivingOptions['isBlocked'], obstacles: readonly DrivingObstacle[]) {
  return busFootprint(pose).every((disc) => busDoorClear(disc, isBlocked, obstacles));
}

export function createBusContact(pose: DrivePose, blocked: DrivingOptions['isBlocked']) {
  return createVehicleContact(pose, busFootprint, blocked, urbanBus.mass, 106000, 0.10);
}

function busDoorClear(point: DrivingObstacle, isBlocked: DrivingOptions['isBlocked'], obstacles: readonly DrivingObstacle[]) {
  return !isBlocked(point.x, point.z, point.radius) && !obstacles.some((body) =>
    (point.x - body.x) ** 2 + (point.z - body.z) ** 2 < (point.radius + body.radius) ** 2);
}

export function nearBusDoor(person: DrivePoint | undefined, pose: DrivePose, side: -1 | 1) {
  if (!person) return false;
  const dx = person.x - pose.x, dz = person.z - pose.z;
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const lateral = (c * dx - s * dz) * side;
  if (lateral < 1.34) return false;
  if (side === -1)
    return lateral <= 3.25 && Math.abs(s * dx + c * dz - urbanBus.passengerDoor) <= 1.4;
  const door = busPoint(pose, 1.95, urbanBus.driverDoor);
  return Math.hypot(person.x - door.x, person.z - door.z) <= 1.3;
}

export function busDoorAccess(person: DrivePoint, pose: DrivePose, side: -1 | 1,
  isBlocked: DrivingOptions['isBlocked'], obstacles: readonly DrivingObstacle[]) {
  const door = busPoint(pose, side * 1.5, side > 0 ? urbanBus.driverDoor : urbanBus.passengerDoor);
  return [0.25, 0.5, 0.75, 1].every((t) => busDoorClear({
    x: person.x + (door.x - person.x) * t, z: person.z + (door.z - person.z) * t, radius: 0.28,
  }, isBlocked, obstacles));
}

export function busLanding(pose: DrivePose, side: -1 | 1, forward: number,
  isBlocked: DrivingOptions['isBlocked'], obstacles: readonly DrivingObstacle[], road?: (x: number, z: number) => boolean) {
  for (const lateral of [1.58, 1.8, 2.08, 2.38, 2.75, 3.15, 3.55, 3.95, 4.35, 4.75]) {
    const point = busPoint(pose, side * lateral, forward);
    if (!busDoorClear({ ...point, radius: 0.3 }, isBlocked, obstacles)) return null;
    if (lateral >= 1.8 && !road?.(point.x, point.z)) return point;
  }
  return null;
}

function driverWalk(pose: DrivePose, exit: DrivePose) {
  const local = busLocalPoint(pose, exit);
  const walkAround = local.x < 0;
  const end = Math.sign(local.z) * (urbanBus.length / 2 + .85);
  const path = [
    { ...busPoint(pose, 0.58, urbanBus.driverDoor), height: 1.03 },
    { ...busPoint(pose, 1.43, urbanBus.driverDoor), height: 0.45 },
    { ...busPoint(pose, 1.82, urbanBus.driverDoor + 0.24), height: 0.09 },
    ...(walkAround ? [{ ...busPoint(pose, 1.82, end), height: .09 }] : []),
    { ...exit, height: 0.09 },
  ];
  let length = 0;
  const legs = path.slice(1).map((end, i) => {
    const from = path[i], dx = end.x - from.x, dz = end.z - from.z;
    const distance = Math.hypot(dx, dz);
    const start = length;
    length += distance;
    return { from, end, start, distance, yaw: Math.atan2(dx, dz) };
  });
  return {
    length,
    at(distance: number) {
      const leg = legs.find((leg) => distance < leg.start + leg.distance) ?? legs.at(-1)!;
      const t = clamp((distance - leg.start) / leg.distance, 0, 1);
      return { x: leg.from.x + (leg.end.x - leg.from.x) * t, z: leg.from.z + (leg.end.z - leg.from.z) * t,
        height: leg.from.height + (leg.end.height - leg.from.height) * t, yaw: leg.yaw };
    },
  };
}

export function planDriverEgress(pose: DrivePose, isBlocked: DrivingOptions['isBlocked'],
  obstacles: readonly DrivingObstacle[], road?: (x: number, z: number) => boolean, alternate = false) {
  const end = urbanBus.length / 2 + .85;
  const positions: [1 | -1, number][] = [[-1, end]];
  if (alternate) positions.push([-1, -end], [1, urbanBus.driverDoor + .85], [1, .7]);
  for (const [side, forward] of positions) {
    const landing = busLanding(pose, side, forward, isBlocked, obstacles, road);
    if (!landing) continue;
    const exit = { ...landing, yaw: pose.yaw };
    const route = driverWalk(pose, exit);
    let clear = true;
    for (let distance = 0; distance < route.length; distance += .24) {
      if (busDoorClear({ ...route.at(distance), radius: .3 }, isBlocked, obstacles)) continue;
      clear = false;
      break;
    }
    if (clear) return exit;
  }
  return null;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
const between = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function readBusDriveState(value: unknown): BusDriveState | null {
  const bus = record(value), driverExit = record(bus?.driverExit);
  if (!bus || !driverExit) return null;
  const { x, z, yaw, speed, steer, remainder, signal, occupied, scheduledSlot } = bus;
  const handover = bus.handover === undefined ? 1 : bus.handover;
  const recoil = bus.recoil === undefined ? undefined : record(bus.recoil);
  const rigid = bus.rigid === undefined ? undefined : readRigidCheckpoint(bus.rigid);
  if (bus.rigid !== undefined && !rigid) return null;
  if (!between(x, -1e6, 1e6) || !between(z, -1e6, 1e6) || !between(yaw, -Math.PI, Math.PI) ||
      !between(driverExit.x, -1e6, 1e6) || !between(driverExit.z, -1e6, 1e6) || !between(driverExit.yaw, -Math.PI, Math.PI) ||
      !between(speed, -urbanBus.reverseSpeed, urbanBus.maxSpeed) || !between(steer, -urbanBus.steerLimit, urbanBus.steerLimit) ||
      !between(remainder, 0, quantum) || remainder >= quantum ||
      !between(handover, 0, 1) || (handover < 1 && (!occupied || speed !== 0 || remainder !== 0)) ||
      (signal !== -1 && signal !== 0 && signal !== 1) || typeof occupied !== 'boolean' ||
      (scheduledSlot !== undefined && (typeof scheduledSlot !== 'number' || !Number.isSafeInteger(scheduledSlot) || scheduledSlot < 0 || scheduledSlot > 4095)) ||
      (!occupied && (speed !== 0 || signal !== 0 || remainder !== 0)) || (bus.recoil !== undefined && !recoil)) return null;
  let motion: VehicleRecoil | undefined;
  if (recoil) {
    const { velocityX, velocityZ, yawRate } = recoil;
    if (!between(velocityX, -56, 56) || !between(velocityZ, -56, 56) || !between(yawRate, -6, 6)) return null;
    motion = { velocityX, velocityZ, yawRate };
  }
  return { x, z, yaw, speed, steer, remainder, signal, occupied, handover,
    ...(scheduledSlot === undefined ? {} : { scheduledSlot }),
    ...(motion ? { recoil: motion } : {}),
    ...(rigid ? { rigid } : {}),
    driverExit: { x: driverExit.x, z: driverExit.z, yaw: driverExit.yaw } };
}

export function createBusDriving(value: BusDriveState, options: Omit<DrivingOptions, 'vehicle'>, vehicleId: string) {
  const { recoil, ...saved } = value;
  const state = { ...saved, driverExit: { ...value.driverExit } };
  const contact = createBusContact(state, options.isBlocked);
  contact.restoreMotion(state.speed, recoil);
  const driverRoute = driverWalk(state, state.driverExit);
  const ground = createCarGround(options);
  const dynamics = initialDynamics();
  const telemetry = createDrivingTelemetry({ ...state, dynamics }, ground);
  let physical: CityRigidFrame;
  function frame(): DrivingFrame {
    const { x, z, yaw, occupied, steer } = state;
    const signedSpeed = physical?.speed ?? state.speed + contact.longitudinalRecoil();
    const speed = occupied && Math.abs(signedSpeed) > 1e-6 ? signedSpeed : 0;
    const gear = speed < -0.05 ? -1 : speed > 0.05 ? Math.min(5, 1 + Math.floor(speed / 4.3)) : 0;
    const rpm = gear ? clamp(720 + (Math.abs(speed) - Math.max(0, gear - 1) * 4.3) * 265, 720, 2350) : 690;
    Object.assign(telemetry, { gear, rpm, steeringAngle: steer, surface: ground.surfaceAt(x, z) });
    return { x, z, yaw, speed, occupied, vehicleId, telemetry, ...(physical ? { physical } : {}) };
  }
  function step(dt: number, input: DriveInput, obstacles: readonly DrivingObstacle[]) {
    if (!state.occupied || state.handover < 1 || !Number.isFinite(dt) || dt <= 0) return frame();
    const throttle = clamp(input.throttle, -1, 1);
    const steer = clamp(input.steer, -1, 1);
    const brake = Math.max(clamp(input.brake, 0, 1), clamp(input.handbrake ?? 0, 0, 1));
    Object.assign(telemetry, { throttle, brake, impact: contact.takeImpact(), powerKw: 0 });
    state.remainder += Math.min(dt, 0.25);
    while (state.remainder + 1e-10 >= quantum) {
      state.remainder = Math.max(0, state.remainder - quantum);
      const road = ground.surfaceAt(state.x, state.z);
      const speed = Math.abs(state.speed);
      const opposite = state.speed * throttle < -0.02;
      const limit = throttle < 0 ? urbanBus.reverseSpeed : road === 'asphalt' ? urbanBus.maxSpeed : 8;
      const load = brake === 0 && !opposite ? Math.abs(throttle) * clamp((limit - speed) / 0.7, 0, 1) : 0;
      const tractivePower = urbanBus.powerKw * 1000 * 0.88;
      const engine = load * Math.min(19000, tractivePower / Math.max(1, speed));
      const resistance = urbanBus.mass * 9.81 * (road === 'asphalt' ? 0.010 : road === 'paving' ? 0.019 : 0.048)
        + 3.0 * speed ** 2;
      const stopping = Math.max(brake, opposite ? 0.55 : 0) * (road === 'loose' ? 3.7 : 5.6);
      const driveAcceleration = load > 0 ? Math.max(0, engine - resistance) / urbanBus.mass : 0;
      const slowdown = stopping + resistance / urbanBus.mass;
      const nextSpeed = driveAcceleration > 0
        ? clamp(state.speed + Math.sign(throttle) * driveAcceleration * quantum, -urbanBus.reverseSpeed, urbanBus.maxSpeed)
        : Math.sign(state.speed) * Math.max(0, speed - slowdown * quantum);
      const steeringLimit = Math.min(urbanBus.steerLimit / (1 + speed * 0.10),
        Math.atan2(3.5 * urbanBus.wheelbase, Math.max(1, speed ** 2)));
      const target = steer * steeringLimit;
      state.steer += clamp(target - state.steer, -0.82 * quantum, 0.82 * quantum);
      const yawDelta = -nextSpeed * Math.tan(state.steer) * quantum / urbanBus.wheelbase;
      const rear = busPoint(state, 0, -urbanBus.wheelbase / 2);
      const rearMoved = busPoint({ ...rear, yaw: state.yaw + yawDelta / 2 }, 0, nextSpeed * quantum);
      const yaw = angle(state.yaw + yawDelta);
      const candidate = { ...busPoint({ ...rearMoved, yaw }, 0, urbanBus.wheelbase / 2), yaw };
      const moved = contact.move({ x: candidate.x - state.x, z: candidate.z - state.z, yaw: yawDelta },
        quantum, obstacles, undefined, 3.6 + 6 * brake);
      state.speed = moved ? nextSpeed : 0;
      telemetry.impact = Math.max(telemetry.impact, contact.takeImpact());
      telemetry.engineLoad = load;
      telemetry.powerKw = Math.min(urbanBus.powerKw, engine * speed / 880);
    }
    return frame();
  }
  function observe(frame: NonNullable<CityRigidFrame>, input: DriveInput) {
    physical = frame;
    Object.assign(state, { x: frame.position.x, z: frame.position.z, yaw: frame.yaw,
      steer: frame.steering, speed: state.occupied && state.handover >= 1 ? clamp(frame.speed, -urbanBus.reverseSpeed, urbanBus.maxSpeed) : 0,
      remainder: 0, rigid: { y: frame.position.y, orientation: frame.rotation, velocity: frame.velocity,
        angularVelocity: frame.spin, steering: frame.steering } });
    contact.restoreMotion(frame.speed);
    const throttle = Math.abs(input.throttle), brake = Math.max(input.brake, input.handbrake ?? 0);
    Object.assign(telemetry, { throttle: input.throttle, brake, handbrake: input.handbrake ?? 0, impact: frame.impact,
      engineLoad: brake ? 0 : throttle, powerKw: brake ? 0 : Math.min(urbanBus.powerKw, 19 * Math.abs(frame.speed) * throttle),
      groundHeight: frame.position.y - 1.34 });
  }
  return {
    scheduledSlot: state.scheduledSlot,
    step, frame, observe, obstacles: () => physical ? busFootprint(state) : contact.obstacles(), body: contact.body,
    snapshot: (): BusDriveState => {
      const recoil = contact.recoil();
      return { ...state, ...(recoil ? { recoil } : {}), driverExit: { ...state.driverExit } };
    },
    driverPosition: () => state.handover < 1 ? driverRoute.at(state.handover * driverRoute.length)
      : { ...state.driverExit, height: 0.09 },
    advanceDriver(dt: number, obstacles: readonly DrivingObstacle[]) {
      if (!physical && (!state.occupied || state.handover < 1))
        contact.move({ x: 0, z: 0, yaw: 0 }, dt, obstacles, undefined, 8);
      if (state.handover >= 1) return;
      const progress = Math.min(1, state.handover + dt * driverPace / driverRoute.length);
      const next = driverRoute.at(progress * driverRoute.length);
      if (busDoorClear({ ...next, radius: 0.3 }, options.isBlocked, obstacles)) state.handover = progress;
    },
    signal: (direction: BusSignal) => { if (state.occupied) state.signal = state.signal === direction ? 0 : direction; },
    occupy: () => { state.occupied = true; },
    park: () => {
      Object.assign(state, { speed: 0, occupied: false, signal: 0, remainder: 0 });
      contact.reset({ x: state.x, z: state.z, yaw: state.yaw });
    },
  };
}
