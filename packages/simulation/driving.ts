import {
  carStep as quantum, clamp, createCarGround, createDrivingTelemetry, initialDynamics, readDrivingDynamics,
  starterCar, suspension, tireForces, type DrivingDynamics, type DrivingSurface, type DrivingTelemetry,
} from './car-physics';

export { starterCar, steeringLock } from './car-physics';
export type { DrivingSurface, DrivingTelemetry } from './car-physics';

export interface DrivePoint { x: number; z: number }
export interface DrivePose extends DrivePoint { yaw: number }
export interface DrivingObstacle extends DrivePoint {
  radius: number;
  /** Ambient car slot, shared by its discs and rendered instance. */
  trafficIndex?: number;
  /** Extra following clearance for ambient drivers approaching this moving body. */
  yieldMargin?: number;
}
export interface DrivingSnapshot extends DrivePose {
  vehicleId: string;
  speed: number;
  occupied: boolean;
  dynamics?: DrivingDynamics;
}
export interface DrivingFrame extends DrivingSnapshot { telemetry: Readonly<DrivingTelemetry> }
export interface DriveInput { throttle: number; steer: number; brake: number; handbrake?: number }
export interface DrivingOptions {
  vehicle: DrivePose & { vehicleId: string };
  isBlocked(x: number, z: number, radius: number): boolean;
  isRoad?(x: number, z: number): boolean;
  surfaceAt?(x: number, z: number): DrivingSurface;
  elevationAt?(x: number, z: number): number;
}

const carRadius = 0.97;
const bodyOffsets = [-1.26, 0, 1.26];

function angle(value: number) { return Math.atan2(Math.sin(value), Math.cos(value)); }

function towards(value: number, target: number, amount: number) {
  return value + Math.sign(target - value) * Math.min(Math.abs(target - value), amount);
}

function discAt(pose: DrivePose, offset: number): DrivingObstacle {
  return { x: pose.x + Math.sin(pose.yaw) * offset, z: pose.z + Math.cos(pose.yaw) * offset, radius: carRadius };
}

export function vehicleFootprint(pose: DrivePose): DrivingObstacle[] {
  return bodyOffsets.map((offset) => discAt(pose, offset));
}

function overlaps(body: DrivingObstacle, obstacle: DrivingObstacle) {
  return (body.x - obstacle.x) ** 2 + (body.z - obstacle.z) ** 2 < (body.radius + obstacle.radius) ** 2;
}

export function createDriving(options: DrivingOptions) {
  const { isBlocked } = options;
  const ground = createCarGround(options);
  let state = { ...options.vehicle, yaw: angle(options.vehicle.yaw), speed: 0, occupied: false, dynamics: initialDynamics() };
  let telemetry = createDrivingTelemetry(state, ground);
  const snapshot = () => ({ ...state, dynamics: { ...state.dynamics } });

  function open(point: DrivingObstacle, obstacles: readonly DrivingObstacle[]) {
    return !isBlocked(point.x, point.z, point.radius) && !obstacles.some((obstacle) => overlaps(point, obstacle));
  }

  function validPose(pose: DrivePose, obstacles: readonly DrivingObstacle[]) {
    return bodyOffsets.every((offset) => open(discAt(pose, offset), obstacles));
  }

  function restore(value: DrivingSnapshot, obstacles: readonly DrivingObstacle[] = []) {
    if (!value || value.vehicleId !== options.vehicle.vehicleId || typeof value.occupied !== 'boolean' ||
        ![value.x, value.z, value.yaw, value.speed].every(Number.isFinite) ||
        Math.abs(value.speed) > starterCar.maxSpeed || (!value.occupied && value.speed !== 0) ||
        !validPose(value, obstacles)) return false;
    const dynamics = value.dynamics === undefined ? initialDynamics(value.speed) : readDrivingDynamics(value.dynamics);
    if (!dynamics || (!value.occupied && (dynamics.lateralSpeed !== 0 || dynamics.yawRate !== 0))) return false;
    const yaw = Math.abs(value.yaw) <= Math.PI ? value.yaw : angle(value.yaw);
    state = { vehicleId: value.vehicleId, x: value.x, z: value.z, yaw, speed: value.speed, occupied: value.occupied, dynamics };
    telemetry = createDrivingTelemetry(state, ground);
    return true;
  }

  function enter(person: DrivePoint, vehicleId = state.vehicleId) {
    if (state.occupied || vehicleId !== state.vehicleId || !Number.isFinite(person.x) || !Number.isFinite(person.z)) return false;
    const dx = person.x - state.x, dz = person.z - state.z;
    const lateral = dx * Math.cos(state.yaw) - dz * Math.sin(state.yaw);
    const longitudinal = dx * Math.sin(state.yaw) + dz * Math.cos(state.yaw);
    if (Math.abs(lateral) > 2.25 || Math.abs(longitudinal) > 2.55) return false;
    // A nearby door on the other side of a wall is not accessible.
    const doorSide = Math.sign(lateral || 1);
    const doorX = state.x + Math.cos(state.yaw) * doorSide * 1.04;
    const doorZ = state.z - Math.sin(state.yaw) * doorSide * 1.04;
    for (let sample = 0; sample <= 5; sample++) {
      const t = sample / 5;
      if (isBlocked(person.x + (doorX - person.x) * t, person.z + (doorZ - person.z) * t, 0.22)) return false;
    }
    state.occupied = true;
    state.dynamics.remainder = 0;
    return true;
  }

  function exit(obstacles: readonly DrivingObstacle[] = []): DrivePoint | null {
    if (!state.occupied || Math.hypot(state.speed, state.dynamics.lateralSpeed) > 0.45 ||
        Math.abs(state.dynamics.yawRate) > 0.22) return null;
    for (const side of [-1, 1]) {
      const dx = Math.cos(state.yaw) * side, dz = -Math.sin(state.yaw) * side;
      const landing = { x: state.x + dx * 1.49, z: state.z + dz * 1.49, radius: 0.3 };
      const door = { x: state.x + dx * 1.12, z: state.z + dz * 1.12, radius: 0.26 };
      if (!open(door, obstacles) || !open(landing, obstacles)) continue;
      state.occupied = false;
      state.speed = 0;
      state.dynamics = initialDynamics();
      telemetry = createDrivingTelemetry(state, ground);
      return { x: landing.x, z: landing.z };
    }
    return null;
  }

  function staticNormal(disc: DrivingObstacle, before: DrivingObstacle) {
    // StreetMap exposes overlap. Probe free directions around the offending
    // disc to obtain an outward normal even when the hit is mostly tangential.
    for (const distance of [0.025, 0.064, 0.16, 0.4]) {
      let nx = 0, nz = 0;
      for (let i = 0; i < 8; i++) {
        const heading = i * Math.PI / 4, x = Math.cos(heading), z = Math.sin(heading);
        if (!isBlocked(disc.x + distance * x, disc.z + distance * z, disc.radius)) {
          nx += x;
          nz += z;
        }
      }
      const length = Math.hypot(nx, nz);
      if (length > 0.25) return { x: nx / length, z: nz / length };
    }
    const dx = before.x - disc.x, dz = before.z - disc.z, length = Math.hypot(dx, dz);
    return length > 1e-8 ? { x: dx / length, z: dz / length } : null;
  }

  function resolveContact(next: DrivePose, vx: number, vz: number, yawRate: number, obstacles: readonly DrivingObstacle[]) {
    const headingChange = angle(next.yaw - state.yaw);
    const at = (t: number) => ({
      x: state.x + (next.x - state.x) * t, z: state.z + (next.z - state.z) * t,
      yaw: angle(state.yaw + headingChange * t),
    });
    let low = 0, high = 1;
    const travel = Math.hypot(next.x - state.x, next.z - state.z) + Math.abs(headingChange) * 1.26;
    const sweeps = Math.min(10, Math.ceil(Math.log2(travel / 0.00035)));
    for (let iteration = 0; iteration < sweeps; iteration++) {
      const mid = (low + high) / 2;
      if (validPose(at(mid), obstacles)) low = mid;
      else high = mid;
    }
    const pose = at(low), contact = at(high);
    const invInertia = starterCar.mass / starterCar.yawInertia;
    let impact = 0;
    for (const offset of bodyOffsets) {
      const disc = discAt(contact, offset);
      const other = obstacles.find((obstacle) => overlaps(disc, obstacle));
      let normal: DrivePoint | null = null;
      if (other) {
        const dx = disc.x - other.x, dz = disc.z - other.z, length = Math.hypot(dx, dz);
        if (length > 1e-8) normal = { x: dx / length, z: dz / length };
      }
      if (!normal && isBlocked(disc.x, disc.z, disc.radius)) normal = staticNormal(disc, discAt(state, offset));
      if (!normal) continue;
      const { x: nx, z: nz } = normal;
      const rx = disc.x - pose.x - nx * carRadius, rz = disc.z - pose.z - nz * carRadius;
      const arm = rz * nx - rx * nz;
      const incoming = -(vx * nx + vz * nz + yawRate * arm);
      if (incoming <= 0) continue;
      const restitution = incoming > 1.3 ? (other ? 0.14 : 0.17) : 0;
      const impulse = incoming * (1 + restitution) / (1 + arm ** 2 * invInertia);
      vx += impulse * nx;
      vz += impulse * nz;
      yawRate += impulse * arm * invInertia;
      const tx = -nz, tz = nx, tangentArm = rz * tx - rx * tz;
      const friction = clamp(-(vx * tx + vz * tz + yawRate * tangentArm)
        / (1 + tangentArm ** 2 * invInertia), -impulse * 0.26, impulse * 0.26);
      vx += friction * tx;
      vz += friction * tz;
      yawRate += friction * tangentArm * invInertia;
      impact = Math.max(impact, incoming);
    }
    return { pose, vx, vz, yawRate, impact };
  }

  function step(dt: number, input: DriveInput, obstacles: readonly DrivingObstacle[] = []) {
    if (!state.occupied || !Number.isFinite(dt) || dt <= 0) return snapshot();
    const controls = {
      throttle: clamp(input.throttle, -1, 1), steer: clamp(input.steer, -1, 1),
      brake: clamp(input.brake, 0, 1), handbrake: clamp(input.handbrake ?? 0, 0, 1),
    };
    const dyn = state.dynamics;
    telemetry.impact = 0;
    dyn.remainder += Math.min(dt, 0.25);
    while (dyn.remainder + 1e-10 >= quantum) {
      dyn.remainder = Math.max(0, dyn.remainder - quantum);
      const forces = tireForces(state, controls, ground, telemetry);
      const forward = state.speed + forces.forward * quantum;
      const lateral = dyn.lateralSpeed + forces.lateral * quantum;
      const s = Math.sin(state.yaw), c = Math.cos(state.yaw);
      let vx = forward * s + lateral * c, vz = forward * c - lateral * s;
      const motionSpeed = Math.hypot(vx, vz);
      if (motionSpeed > starterCar.maxSpeed) {
        vx *= starterCar.maxSpeed / motionSpeed;
        vz *= starterCar.maxSpeed / motionSpeed;
      }
      let yawRate = clamp(dyn.yawRate + forces.yaw * quantum, -6, 6);
      if (Math.abs(forward) < 0.025 && Math.abs(lateral) < 0.025 && Math.abs(yawRate) < 0.025 &&
          (telemetry.brake > 0 || controls.throttle === 0)) {
        vx = vz = yawRate = 0;
      }
      let pose = { x: state.x + vx * quantum, z: state.z + vz * quantum, yaw: angle(state.yaw + yawRate * quantum) };
      let impact = 0;
      if ((vx !== 0 || vz !== 0 || yawRate !== 0) && !validPose(pose, obstacles)) {
        ({ pose, vx, vz, yawRate, impact } = resolveContact(pose, vx, vz, yawRate, obstacles));
        if (impact > 0.85) telemetry.impact = Math.max(telemetry.impact, impact);
      }
      const sc = Math.sin(pose.yaw), cc = Math.cos(pose.yaw);
      const speed = vx * sc + vz * cc;
      const sideSpeed = vx * cc - vz * sc;
      if (Math.hypot(speed, sideSpeed) < 0.024 && Math.abs(yawRate) < 0.024 && impact > 0) {
        state.speed = dyn.lateralSpeed = dyn.yawRate = 0;
      } else {
        state.speed = clamp(speed, -starterCar.maxSpeed, starterCar.maxSpeed);
        dyn.lateralSpeed = clamp(sideSpeed, -starterCar.maxSpeed, starterCar.maxSpeed);
        dyn.yawRate = clamp(yawRate, -6, 6);
      }
      Object.assign(state, pose);
      suspension(state, forces, telemetry, impact > 0.85 ? impact : 0, forward);
    }
    if (dyn.remainder < 1e-10) dyn.remainder = 0;
    return snapshot();
  }

  return {
    snapshot, enter, exit, step, restore,
    obstacles: (): DrivingObstacle[] => vehicleFootprint(state).map((disc) => ({ ...disc, yieldMargin: state.occupied ? 0.75 : 0 })),
    telemetry: (): Readonly<DrivingTelemetry> => telemetry,
    frame: (): DrivingFrame => ({ ...snapshot(), telemetry }),
  };
}

export interface TrafficPath {
  length: number;
  at(distance: number): DrivePose;
  crossings: TrafficCrossing[];
  endsAtBoundary?: boolean;
  speedLimitAt?(distance: number): number;
}
export interface TrafficCrossing {
  distance: number;
  phase: 0 | 1;
  junction?: number;
  stop?: number;
  clear?: number;
}
export interface TrafficSeed {
  path: TrafficPath;
  distance: number;
  cruise: number;
}

export type SignalAspect = 'red' | 'amber' | 'green';

/** Two non-overlapping approaches with amber and three seconds of all red. */
export function junctionSignal(elapsed: number, phase: 0 | 1): SignalAspect {
  const local = (elapsed + 16 * (1 - phase)) % 32;
  return local < 11.5 ? 'green' : local < 13 ? 'amber' : 'red';
}
export const junctionGreen = (elapsed: number, phase: 0 | 1) => junctionSignal(elapsed, phase) === 'green';

export function createJunctionTraffic(seeds: readonly TrafficSeed[], parked: readonly DrivePose[] = []) {
  const trafficQuantum = 1 / 60;
  const acceleration = 1.8, braking = 4.2;
  const speedLookahead = [0, 5, 12, 22];
  const parkedFootprints = parked.flatMap(vehicleFootprint);
  const cars = seeds.map((seed) => ({ ...seed, speed: 0, returnAt: 0, active: true, ...seed.path.at(seed.distance) }));
  const trafficFootprint = (pose: DrivePose, trafficIndex: number) =>
    vehicleFootprint(pose).map(disc => ({ ...disc, trafficIndex }));
  const footprints = cars.map(trafficFootprint);
  const stopLine = (crossing: TrafficCrossing) => crossing.stop ?? crossing.distance - 5;
  let elapsed = 0;
  let remainder = 0;

  /** Clear a newly restored player car from ambient traffic's spawn lanes. */
  function reseat(external: readonly DrivingObstacle[]) {
    cars.forEach((car, index) => {
      if (!footprints[index].some((disc) => external.some((obstacle) => overlaps(disc, obstacle)))) return;
      const other = [...external, ...parkedFootprints, ...footprints.flatMap((body, i) => i === index ? [] : body)];
      for (let offset = 5; offset < car.path.length; offset += 5) {
        const distance = (car.distance + offset) % car.path.length;
        const pose = car.path.at(distance);
        const footprint = trafficFootprint(pose, index);
        if (footprint.some((disc) => other.some((obstacle) => overlaps(disc, obstacle)))) continue;
        Object.assign(car, pose, { distance, speed: 0 });
        footprints[index] = footprint;
        break;
      }
    });
  }

  function step(dt: number, external: readonly DrivingObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const fixed = [...external, ...parkedFootprints];
    remainder += Math.min(dt, 0.25);
    while (remainder + 1e-10 >= trafficQuantum) {
      remainder = Math.max(0, remainder - trafficQuantum);
      elapsed += trafficQuantum;
      cars.forEach((car, index) => {
        const { path, distance } = car;
        if (!car.active && elapsed < car.returnAt) return;
        const origin = car.active ? car : path.at(0);
        const headway = 0.65 + car.speed * 0.55;
        const lookahead = Math.min(43, car.speed ** 2 / (2 * braking) + headway + 1);
        const approaches = path.crossings.filter((crossing) => {
          const gap = stopLine(crossing) - distance;
          return gap >= 0 && gap <= lookahead;
        });
        const exitReach = approaches.reduce((reach, crossing) => Math.max(reach,
          crossing.clear === undefined ? 0 : crossing.clear - distance + 4.5), 0);
        const range = Math.max(20, lookahead + 9, exitReach);
        const nearby = fixed.filter((disc) => Math.abs(disc.x - origin.x) < range + disc.radius &&
          Math.abs(disc.z - origin.z) < range + disc.radius);
        for (let i = 0; i < cars.length; i++) {
          const other = cars[i];
          if (i !== index && other.active && Math.abs(other.x - origin.x) < range && Math.abs(other.z - origin.z) < range)
            nearby.push(...footprints[i]);
        }
        const player = nearby.filter((obstacle) => (obstacle.yieldMargin ?? 0) > 0);
        const playerClearance = (footprint: readonly DrivingObstacle[]) => {
          let clearance = Infinity;
          for (const disc of footprint) for (const obstacle of player) {
            const distance = Math.hypot(disc.x - obstacle.x, disc.z - obstacle.z);
            clearance = Math.min(clearance, distance - disc.radius - obstacle.radius - obstacle.yieldMargin!);
          }
          return clearance;
        };
        // If the player enters the margin, let the ambient car leave by moving away.
        // Physical overlap is still checked separately for every candidate pose.
        const requiredClearance = car.active ? Math.min(0, playerClearance(footprints[index])) : 0;
        const isClear = (pose: DrivePose) => {
          if (!nearby.length) return true;
          const footprint = vehicleFootprint(pose);
          return footprint.every((disc) => !nearby.some((obstacle) => overlaps(disc, obstacle))) &&
            playerClearance(footprint) + 1e-6 >= requiredClearance;
        };
        if (!car.active) {
          if (isClear(origin) && isClear(path.at(Math.min(4, path.length)))) {
            Object.assign(car, origin, { distance: 0, active: true });
            footprints[index] = trafficFootprint(car, index);
          }
          return;
        }
        const probeEnd = path.endsAtBoundary ? Math.min(path.length, distance + lookahead) : distance + lookahead;
        let gap = Infinity, stop = Infinity;
        for (let probe = distance + 0.5; nearby.length && probe <= probeEnd; probe += 0.5) {
          if (!isClear(path.at(path.endsAtBoundary ? probe : probe % path.length))) {
            gap = Math.max(0, probe - distance - headway);
            break;
          }
        }
        for (const crossing of approaches) {
          const line = stopLine(crossing);
          const occupied = crossing.junction !== undefined && cars.some((other) => other !== car && other.active &&
            other.path.crossings.some((conflict) => conflict.junction === crossing.junction &&
              conflict.phase !== crossing.phase && other.distance > stopLine(conflict) &&
              other.distance < (conflict.clear ?? conflict.distance + 6)));
          let blocked = !junctionGreen(elapsed, crossing.phase) || occupied;
          if (!blocked && crossing.clear !== undefined) {
            // Wait on the approach until there is space to leave the conflict zone.
            for (let probe = line + 1; probe <= crossing.clear; probe += 1) {
              if (isClear(path.at(probe))) continue;
              blocked = true;
              break;
            }
          }
          if (blocked) stop = Math.min(stop, line - distance);
        }
        let target = Math.min(car.cruise, Math.sqrt(2 * braking * Math.min(gap, stop)));
        if (path.speedLimitAt) for (const ahead of speedLookahead) {
          const cap = path.speedLimitAt(distance + ahead);
          target = Math.min(target, Math.sqrt(cap ** 2 + 2 * braking * ahead));
        }
        const speed = Math.min(
          towards(car.speed, target, (target > car.speed ? acceleration : braking) * trafficQuantum),
          stop / trafficQuantum,
        );
        const advanced = distance + speed * trafficQuantum;
        const nextDistance = path.endsAtBoundary ? Math.min(advanced, path.length) : advanced % path.length;
        const pose = path.at(nextDistance);
        if (!isClear(pose)) {
          car.speed = 0;
          return;
        }
        if (path.endsAtBoundary && nextDistance === path.length) {
          Object.assign(car, pose, { distance: path.length, speed: 0, active: false, returnAt: elapsed + 2 });
          footprints[index] = [];
          return;
        }
        Object.assign(car, pose, { distance: nextDistance, speed });
        footprints[index] = trafficFootprint(pose, index);
      });
    }
  }

  return {
    step,
    reseat,
    isGreen: (phase: 0 | 1) => junctionGreen(elapsed, phase),
    aspect: (phase: 0 | 1) => junctionSignal(elapsed, phase),
    states: () => cars.map(({ x, z, yaw, speed, active }) => ({ x, z, yaw, speed, active })),
    obstacles: () => [...footprints.flat(), ...parkedFootprints],
  };
}
