import type { DrivePoint, DrivingObstacle } from './driving';
import type { Quaternion } from './rigid-world';

export interface PedestrianFall {
  /** Heading of the impulse, in world coordinates. */
  direction: number;
  age: number;
  speed: number;
  /** The solver supplies the root rotation. Use this pose only for the limbs. */
  bodyDriven?: true;
  /** Staged release from the cockpit before native ragdoll creation. */
  airborneBailout?: true;
  recovering?: true;
  recoveryFloor?: number;
  directions?: Record<string,{ x: number; y: number; z: number }>;
  orientations?: Record<string, Quaternion>;
}

export const pedestrianMass = 78;
const radius = 0.28;

export function fallTiming(speed: number) {
  const landing = Math.max(0.27, 0.53 - speed * 0.017);
  const rise = landing + Math.min(1.45, 0.45 + speed * 0.075);
  return { landing, rise, end: rise + 0.88 };
}

/** Predict a collision with the vehicle's swept discs along their current velocities. */
export function approachingVehicle(point: DrivePoint, velocity: DrivePoint, obstacles: readonly DrivingObstacle[]) {
  const horizon = 1.2;
  let time = horizon;
  let escape: DrivePoint | undefined;
  for (const obstacle of obstacles) {
    const body = obstacle.body;
    if (!body || obstacle.pedestrian) continue;
    const dx = point.x - obstacle.x, dz = point.z - obstacle.z;
    if (dx * dx + dz * dz > 34 ** 2) continue;
    const vx = body.velocityX + body.yawRate * (obstacle.z - body.z);
    const vz = body.velocityZ - body.yawRate * (obstacle.x - body.x);
    const speed = Math.hypot(vx, vz);
    if (speed < 2.2) continue;
    const rx = vx - velocity.x, rz = vz - velocity.z;
    const relative = rx * rx + rz * rz;
    const closing = dx * rx + dz * rz;
    if (closing <= 0 || relative < 0.01) continue;
    const clearance = obstacle.radius + 0.52;
    const determinant = closing ** 2 - relative * (dx * dx + dz * dz - clearance ** 2);
    if (determinant < 0) continue;
    const hit = Math.max(0, (closing - Math.sqrt(determinant)) / relative);
    if (hit >= time) continue;
    time = hit;
    const side = Math.sign(vz * dx - vx * dz) || Math.sign(vz * velocity.x - vx * velocity.z) || 1;
    escape = { x: side * vz / speed, z: -side * vx / speed };
  }
  return escape;
}

export function createPedestrianContact() {
  const position = { x: 0, z: 0 };
  const velocity = { x: 0, z: 0 };
  let fall: PedestrianFall | undefined;
  let escape: DrivePoint | undefined;
  let escapeRemaining = 0;
  let detourSide: 1 | -1 = 1;
  const obstacle: DrivingObstacle = {
    get x() { return position.x; },
    get z() { return position.z; },
    get radius() { return fall ? 0.38 : radius; },
    pedestrian: true,
    body: {
      get x() { return position.x; },
      get z() { return position.z; },
      get velocityX() { return velocity.x; },
      get velocityZ() { return velocity.z; },
      yawRate: 0, inverseMass: 1 / pedestrianMass, inverseInertia: 0, restitution: 0,
      applyImpulse(x, z, _pointX, _pointZ, incoming = 0) {
        const impulse = Math.hypot(x, z) / pedestrianMass;
        if (incoming < 0.85 || impulse < 0.5) return;
        // A second contact can continue the slide without restarting the same fall every substep.
        if (fall && fall.age < 0.12) return;
        const nextX = velocity.x + x / pedestrianMass;
        const nextZ = velocity.z + z / pedestrianMass;
        const limit = Math.min(1, 8.5 / Math.hypot(nextX, nextZ));
        velocity.x = nextX * limit;
        velocity.z = nextZ * limit;
        if (!fall || fall.age >= fallTiming(fall.speed).rise) {
          fall = { direction: Math.atan2(x, z), age: 0, speed: Math.min(18, incoming) };
        }
        escape = undefined;
        escapeRemaining = 0;
      },
    },
  };

  function reset(point: DrivePoint) {
    position.x = point.x;
    position.z = point.z;
    velocity.x = velocity.z = 0;
    fall = escape = undefined;
    escapeRemaining = 0;
    detourSide = 1;
  }

  function advance(dt: number, target: DrivePoint, routeSpeed: number, vehicles: readonly DrivingObstacle[],
    open: (x: number, z: number) => boolean) {
    const pad = radius + 0.08;
    const minClearance = (x: number, z: number) => {
      let best = Infinity;
      for (let i = 0; i < vehicles.length; i++) {
        const vehicle = vehicles[i];
        const gap = Math.hypot(x - vehicle.x, z - vehicle.z) - (vehicle.radius + pad);
        if (gap < best) best = gap;
      }
      return best;
    };
    const clear = (x: number, z: number) => open(x, z) && minClearance(x, z) >= 0;
    const dx = target.x - position.x, dz = target.z - position.z;
    const distance = Math.hypot(dx, dz);
    const speed = Math.min(routeSpeed, distance / dt);
    const route = distance > 1e-5 ? { x: speed * dx / distance, z: speed * dz / distance } : { x: 0, z: 0 };
    const threat = approachingVehicle(position, route, vehicles);
    if (fall) {
      fall.age += dt;
      const { landing, rise, end } = fallTiming(fall.speed);
      const drag = Math.exp(-(fall.age < landing ? 2.1 : 8.5) * dt);
      velocity.x *= drag;
      velocity.z *= drag;
      const x = position.x + velocity.x * dt, z = position.z + velocity.z * dt;
      if (open(x, z)) Object.assign(position, { x, z });
      else velocity.x = velocity.z = 0;
      // Give a stopped vehicle room to move away, and wait flat for new traffic to pass.
      if (fall.age >= rise && threat) fall.age = rise;
      if (fall.age >= end) fall = undefined;
      return;
    }
    escapeRemaining = Math.max(0, escapeRemaining - dt);
    if (threat && escapeRemaining === 0) {
      const free = (side: number) => clear(position.x + side * threat.x * 0.85, position.z + side * threat.z * 0.85);
      escape = free(1) ? threat : free(-1) ? { x: -threat.x, z: -threat.z } : undefined;
      if (escape) escapeRemaining = 0.57;
    }
    const preferred = escapeRemaining > 0 && escape ? { x: escape.x * 3.8, z: escape.z * 3.8 } : route;
    const x = position.x + preferred.x * dt, z = position.z + preferred.z * dt;
    if (clear(x, z)) {
      Object.assign(position, { x, z });
      Object.assign(velocity, preferred);
      return;
    }
    const moveSpeed = Math.hypot(preferred.x, preferred.z);
    if (moveSpeed > 1e-5) {
      const currentGap = minClearance(position.x, position.z);
      const baseYaw = Math.atan2(preferred.x, preferred.z);
      const angles = [0.55, 1.05, 1.57, 2.2];
      for (let i = 0; i <= angles.length; i++) {
        const signs: readonly (1 | -1)[] = i < angles.length ? [detourSide, (detourSide === 1 ? -1 : 1)] : [1];
        const mag = i < angles.length ? angles[i] : Math.PI;
        for (const side of signs) {
          const vx = Math.sin(baseYaw + side * mag) * moveSpeed;
          const vz = Math.cos(baseYaw + side * mag) * moveSpeed;
          const nx = position.x + vx * dt, nz = position.z + vz * dt;
          if (!open(nx, nz)) continue;
          const nextGap = minClearance(nx, nz);
          if (nextGap >= 0 || (currentGap < 0 && nextGap > currentGap + 1e-4)) {
            if (i < angles.length) detourSide = side;
            Object.assign(position, { x: nx, z: nz });
            velocity.x = vx;
            velocity.z = vz;
            return;
          }
        }
      }
    }
    velocity.x = velocity.z = 0;
  }

  return { position, velocity, obstacle, reset, advance, fall: () => fall };
}
