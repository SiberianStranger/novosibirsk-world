export interface DrivePoint { x: number; z: number }
export interface DrivePose extends DrivePoint { yaw: number }
export interface DrivingObstacle extends DrivePoint { radius: number }
export interface DrivingSnapshot extends DrivePose {
  vehicleId: string;
  speed: number;
  occupied: boolean;
}
export interface DriveInput { throttle: number; steer: number; brake: number }
export interface DrivingOptions {
  vehicle: DrivePose & { vehicleId: string };
  isBlocked(x: number, z: number, radius: number): boolean;
  isRoad?(x: number, z: number): boolean;
}

const quantum = 1 / 120;
const wheelbase = 2.58;
const carRadius = 0.97;
const bodyOffsets = [-1.26, 0, 1.26];
const forwardLimit = 15;
const reverseLimit = 4.2;

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, Number.isFinite(value) ? value : 0));
}

function angle(value: number) { return Math.atan2(Math.sin(value), Math.cos(value)); }

function towards(value: number, target: number, amount: number) {
  return value + Math.sign(target - value) * Math.min(Math.abs(target - value), amount);
}

export function vehicleFootprint(pose: DrivePose): DrivingObstacle[] {
  return bodyOffsets.map((offset) => ({
    x: pose.x + Math.sin(pose.yaw) * offset,
    z: pose.z + Math.cos(pose.yaw) * offset,
    radius: carRadius,
  }));
}

function overlaps(body: DrivingObstacle, obstacle: DrivingObstacle) {
  return (body.x - obstacle.x) ** 2 + (body.z - obstacle.z) ** 2 < (body.radius + obstacle.radius) ** 2;
}

export function createDriving(options: DrivingOptions) {
  const { isBlocked, isRoad } = options;
  let state: DrivingSnapshot = { ...options.vehicle, yaw: angle(options.vehicle.yaw), speed: 0, occupied: false };
  let remainder = 0;
  const snapshot = () => ({ ...state });

  function open(point: DrivingObstacle, obstacles: readonly DrivingObstacle[]) {
    return !isBlocked(point.x, point.z, point.radius) && !obstacles.some((obstacle) => overlaps(point, obstacle));
  }

  function validPose(pose: DrivePose, obstacles: readonly DrivingObstacle[]) {
    return vehicleFootprint(pose).every((disc) => open(disc, obstacles));
  }

  function restore(value: DrivingSnapshot, obstacles: readonly DrivingObstacle[] = []) {
    if (!value || value.vehicleId !== options.vehicle.vehicleId || typeof value.occupied !== 'boolean' ||
        ![value.x, value.z, value.yaw, value.speed].every(Number.isFinite) ||
        value.speed < -reverseLimit || value.speed > forwardLimit || (!value.occupied && value.speed !== 0) ||
        !validPose(value, obstacles)) return false;
    const yaw = Math.abs(value.yaw) <= Math.PI ? value.yaw : angle(value.yaw);
    state = { vehicleId: value.vehicleId, x: value.x, z: value.z, yaw,
      speed: value.speed, occupied: value.occupied };
    remainder = 0;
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
    remainder = 0;
    return true;
  }

  function exit(obstacles: readonly DrivingObstacle[] = []): DrivePoint | null {
    if (!state.occupied || Math.abs(state.speed) > 0.45) return null;
    for (const side of [-1, 1]) {
      const dx = Math.cos(state.yaw) * side, dz = -Math.sin(state.yaw) * side;
      const landing = { x: state.x + dx * 1.49, z: state.z + dz * 1.49, radius: 0.3 };
      const door = { x: state.x + dx * 1.12, z: state.z + dz * 1.12, radius: 0.26 };
      if (!open(door, obstacles) || !open(landing, obstacles)) continue;
      state.occupied = false;
      state.speed = 0;
      remainder = 0;
      return { x: landing.x, z: landing.z };
    }
    return null;
  }

  function step(dt: number, input: DriveInput, obstacles: readonly DrivingObstacle[] = []) {
    if (!state.occupied || !Number.isFinite(dt) || dt <= 0) return snapshot();
    const throttle = clamp(input.throttle, -1, 1);
    const steer = clamp(input.steer, -1, 1);
    const brake = clamp(input.brake, 0, 1);
    remainder += Math.min(dt, 0.25);
    while (remainder + 1e-10 >= quantum) {
      remainder = Math.max(0, remainder - quantum);
      const limit = isRoad && !isRoad(state.x, state.z) ? 4.2 : forwardLimit;
      const opposing = state.speed * throttle < -0.15;
      const target = brake > 0 || opposing ? 0 : throttle * (throttle < 0 ? reverseLimit : limit);
      const rate = brake > 0 ? 3 + brake * 6 : opposing ? 6 : throttle === 0 ? 1.5 : 3.4;
      const speed = towards(state.speed, target, rate * quantum);
      const wheelAngle = steer * (0.61 / (1 + Math.abs(speed) * 0.068));
      const yawDelta = -speed * Math.tan(wheelAngle) * quantum / wheelbase;
      const heading = state.yaw + yawDelta / 2;
      const candidate = {
        x: state.x + Math.sin(heading) * speed * quantum,
        z: state.z + Math.cos(heading) * speed * quantum,
        yaw: angle(state.yaw + yawDelta),
      };
      if (!validPose(candidate, obstacles)) {
        state.speed = 0;
        continue;
      }
      state.x = candidate.x;
      state.z = candidate.z;
      state.yaw = candidate.yaw;
      state.speed = speed;
    }
    return snapshot();
  }

  return { snapshot, enter, exit, step, restore, obstacles: () => vehicleFootprint(state) };
}

export interface TrafficPath {
  length: number;
  at(distance: number): DrivePose;
  crossings: { distance: number; phase: 0 | 1 }[];
}
export interface TrafficSeed {
  path: TrafficPath;
  distance: number;
  cruise: number;
}

/** Two non-overlapping greens with an all-red clearance interval. */
export function junctionGreen(elapsed: number, phase: 0 | 1) {
  const local = (elapsed + 16 * (1 - phase)) % 32;
  return local < 13;
}

export function createJunctionTraffic(seeds: readonly TrafficSeed[], parked: readonly DrivePose[] = []) {
  const parkedFootprints = parked.flatMap(vehicleFootprint);
  const cars = seeds.map((seed) => ({ ...seed, speed: 0, ...seed.path.at(seed.distance) }));
  let elapsed = 0;
  let remainder = 0;

  /** Clear a newly restored player car from ambient traffic's spawn lanes. */
  function reseat(external: readonly DrivingObstacle[]) {
    const footprints = cars.map(vehicleFootprint);
    cars.forEach((car, index) => {
      if (!footprints[index].some((disc) => external.some((obstacle) => overlaps(disc, obstacle)))) return;
      const other = [...external, ...parkedFootprints, ...footprints.flatMap((body, i) => i === index ? [] : body)];
      for (let offset = 5; offset < car.path.length; offset += 5) {
        const distance = (car.distance + offset) % car.path.length;
        const pose = car.path.at(distance);
        const footprint = vehicleFootprint(pose);
        if (footprint.some((disc) => other.some((obstacle) => overlaps(disc, obstacle)))) continue;
        Object.assign(car, pose, { distance, speed: 0 });
        footprints[index] = footprint;
        break;
      }
    });
  }

  function step(dt: number, external: readonly DrivingObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    remainder += Math.min(dt, 0.25);
    while (remainder + 1e-10 >= quantum) {
      remainder = Math.max(0, remainder - quantum);
      elapsed += quantum;
      const footprints = cars.map(vehicleFootprint);
      cars.forEach((car, index) => {
        const { path, distance } = car;
        let target = car.cruise;
        for (const crossing of path.crossings) {
          const gap = crossing.distance - 5 - distance;
          if (gap >= -0.02 && !junctionGreen(elapsed, crossing.phase))
            target = Math.min(target, Math.sqrt(2 * 3.4 * Math.max(0, gap)));
        }
        const other = [...external, ...parkedFootprints, ...footprints.flatMap((body, i) => i === index ? [] : body)];
        const isClear = (pose: DrivePose) => vehicleFootprint(pose).every((disc) => !other.some((obstacle) => overlaps(disc, obstacle)));
        // Probe along the path to brake behind both queued traffic and the player.
        const lookahead = Math.max(2, car.speed ** 2 / (2 * 3.8) + 1.5);
        for (let ahead = 1; ahead <= lookahead; ahead += 1) {
          if (distance + ahead > path.length) break;
          if (!isClear(path.at(distance + ahead))) {
            target = Math.min(target, Math.sqrt(2 * 3.8 * Math.max(0, ahead - 1.3)));
            break;
          }
        }
        const speed = towards(car.speed, target, (target > car.speed ? 1.8 : 4.2) * quantum);
        const nextDistance = (distance + speed * quantum) % path.length;
        const pose = path.at(nextDistance);
        if (!isClear(pose)) {
          car.speed = 0;
          return;
        }
        Object.assign(car, pose, { distance: nextDistance, speed });
        footprints[index] = vehicleFootprint(pose);
      });
    }
  }

  return {
    step,
    reseat,
    isGreen: (phase: 0 | 1) => junctionGreen(elapsed, phase),
    states: () => cars.map(({ x, z, yaw, speed }) => ({ x, z, yaw, speed })),
    obstacles: () => [...cars.flatMap(vehicleFootprint), ...parkedFootprints],
  };
}
