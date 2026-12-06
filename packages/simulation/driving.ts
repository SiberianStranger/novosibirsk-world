import {
  applyChassisImpulse, carStep as quantum, clamp, createCarGround, createDrivingTelemetry, initialDynamics, readDrivingDynamics,
  powertrain, starterCar, suspension, tireForces, type DrivingDynamics, type DrivingSurface, type DrivingTelemetry,
} from './car-physics';
import type { CityRigidFrame, CityRigidPhysics } from './city-rigid-physics';
import { ambientNativeId, boardingSpeed, canTakeTrafficCar, driverDoorReach, driverSide, parkedNativeId, type SteeringSide } from './car-takeover';
import { laneOffsetAt, laneSweep, laneSweepBlocker, shiftedLanePose } from './lane-manoeuvre';
import { projectingDistance } from './route-projection';
import type { RigidCheckpoint } from './rigid-checkpoint';
import { rotate, type Vector3 } from './rigid-transform';
import { sampleCarGround, type CarGroundContact } from './car-ground';
import { isVazModel, vazProfiles, type VazModel } from './vaz-profiles';
import { attachContactBody, canAdvanceFootprint, contactImpulse, createVehicleContact, overlapContact,
  separateFootprint, type DrivingContactBody } from './planar-contact';

export { starterCar, steeringLock } from './car-physics';
export type { DrivingSurface, DrivingTelemetry } from './car-physics';
export type { DrivingContactBody } from './planar-contact';

export interface DrivePoint { x: number; z: number }
export interface DrivePose extends DrivePoint { yaw: number }
export interface DrivingObstacle extends DrivePoint {
  radius: number;
  /** Ambient car slot, shared by its discs and rendered instance. */
  trafficIndex?: number;
  trafficId?: string;
  trafficMotion?: DrivePoint;
  trafficSweep?: readonly DrivingObstacle[];
  /** A waiting long turn can request the next safe gap on its phase. */
  trafficTurn?: TrafficCrossing;
  /** Signal-controlled boxes committed to by this route-guided vehicle. */
  trafficZones?: readonly TrafficZone[];
  body?: DrivingContactBody;
  pedestrian?: true;
  crossing?: string;
  /** Extra following clearance for ambient drivers approaching this moving body. */
  yieldMargin?: number;
}
export interface TrafficWait {
  reason: 'signal' | 'receiving-space' | 'junction' | 'pedestrian' | 'following' | 'merge' | 'contact' | 'terrain' | 'dwell' | 'entry' | 'terminal' | 'physical' | 'berth' | 'lane-change';
  blocker?: string;
  junction?: number;
}
export interface DrivingSnapshot extends DrivePose {
  vehicleId: string;
  speed: number;
  occupied: boolean;
  coasting?: true;
  steeringSide?: SteeringSide;
  dynamics?: DrivingDynamics;
  rigid?: RigidCheckpoint;
  model?: VazModel;
}
export interface DrivingFrame extends DrivingSnapshot {
  telemetry: Readonly<DrivingTelemetry>;
  physical?: NonNullable<CityRigidFrame>;
}
export type ParkedTrafficFrame = DrivePose & { active: boolean; speed: number; model?: VazModel; physical?: CityRigidFrame };
export interface DriveInput { throttle: number; steer: number; brake: number; handbrake?: number; turbo?: boolean }
export interface CarExit extends DrivePose {
  rigidFeet: number;
  velocityX: number;
  velocityY: number;
  velocityZ: number;
  angularVelocity: Vector3;
  side: -1 | 1;
  bailout: boolean;
}
type ExitPoint = DrivePoint & { feet?: number };
export interface DrivingOptions {
  vehicle: DrivePose & { vehicleId: string; model?: VazModel };
  isBlocked(x: number, z: number, radius: number): boolean;
  exitClear?(vehicleId: string, landing: ExitPoint, door: ExitPoint): boolean;
  exitVelocity?(vehicleId: string, seat: Vector3): Vector3 | undefined;
  isAccessBlocked?(x: number, z: number, radius: number): boolean;
  isRoad?(x: number, z: number): boolean;
  surfaceAt?(x: number, z: number): DrivingSurface;
  elevationAt?(x: number, z: number): number;
  isLoaded?(x: number, z: number): boolean;
  steeringSide?: SteeringSide;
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
  const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
  return bodyOffsets.map(offset => ({ x: pose.x + sin * offset, z: pose.z + cos * offset, radius: carRadius }));
}

function overlaps(body: DrivingObstacle, obstacle: DrivingObstacle) {
  return (body.x - obstacle.x) ** 2 + (body.z - obstacle.z) ** 2 < (body.radius + obstacle.radius) ** 2;
}

export function createDriving(options: DrivingOptions) {
  const { isBlocked } = options;
  const isAccessBlocked = options.isAccessBlocked ?? isBlocked;
  const ground = createCarGround(options);
  let state: DrivingSnapshot & { dynamics: DrivingDynamics } = {
    ...options.vehicle, yaw: angle(options.vehicle.yaw), speed: 0, occupied: false, dynamics: initialDynamics(0, options.vehicle.model),
    ...(options.steeringSide ? { steeringSide: options.steeringSide } : {}),
  };
  let physical: CityRigidFrame;
  const groundAt = (pose: DrivePose, steering = state.dynamics.steeringAngle) =>
    sampleCarGround(pose, ground.elevationAt, steering, options.vehicle.model);
  let contact = groundAt(state);
  let telemetry = createDrivingTelemetry(state, ground, contact);
  let pendingImpact = 0;
  let contactObstacles: readonly DrivingObstacle[] = [];
  const snapshot = () => state.occupied
    ? { ...state, dynamics: { ...state.dynamics } }
    : { ...state, speed: 0, dynamics: initialDynamics(0, state.model) };
  const initialProfile = options.vehicle.model === undefined ? starterCar : vazProfiles[options.vehicle.model];
  const inverseMass = 1 / initialProfile.mass, inverseInertia = 1 / initialProfile.yawInertia;
  const contactBody: DrivingContactBody = {
    get x() { return state.x; },
    get z() { return state.z; },
    get velocityX() { return state.speed * Math.sin(state.yaw) + state.dynamics.lateralSpeed * Math.cos(state.yaw); },
    get velocityZ() { return state.speed * Math.cos(state.yaw) - state.dynamics.lateralSpeed * Math.sin(state.yaw); },
    get yawRate() { return state.dynamics.yawRate; },
    inverseMass, inverseInertia, restitution: 0.2,
    translate(x, z) {
      const next = { x: state.x + x, z: state.z + z, yaw: state.yaw };
      const groundContact = groundAt(next);
      if (!motionPoseOpen(next, contactObstacles, groundContact)) return false;
      Object.assign(state, next);
      contact = groundContact;
      return true;
    },
    applyImpulse(impulseX, impulseZ, pointX, pointZ, incoming = 0) {
      const s = Math.sin(state.yaw), c = Math.cos(state.yaw);
      const forward = (impulseX * s + impulseZ * c) * inverseMass;
      const side = (impulseX * c - impulseZ * s) * inverseMass;
      state.speed = clamp(state.speed + forward, -starterCar.maxSpeed, starterCar.maxSpeed);
      const dyn = state.dynamics;
      dyn.lateralSpeed = clamp(dyn.lateralSpeed + side, -starterCar.maxSpeed, starterCar.maxSpeed);
      dyn.yawRate = clamp(dyn.yawRate + ((pointZ - state.z) * impulseX - (pointX - state.x) * impulseZ) * inverseInertia, -6, 6);
      if (incoming > 0.85) {
        applyChassisImpulse(dyn, forward, side);
        pendingImpact = Math.max(pendingImpact, incoming);
      }
    },
  };

  function open(point: DrivingObstacle, obstacles: readonly DrivingObstacle[], blocked = isBlocked) {
    return !blocked(point.x, point.z, point.radius) && !obstacles.some((obstacle) => overlaps(point, obstacle));
  }

  function validPose(pose: DrivePose, obstacles: readonly DrivingObstacle[], terrain?: CarGroundContact) {
    return bodyOffsets.every((offset) => open(discAt(pose, offset), obstacles)) && !(terrain ?? groundAt(pose)).obstacle;
  }

  function motionPoseOpen(pose: DrivePose, obstacles: readonly DrivingObstacle[], terrain?: CarGroundContact) {
    const footprint = vehicleFootprint(pose);
    return footprint.every((disc) => !isBlocked(disc.x, disc.z, disc.radius)) &&
      !(terrain ?? groundAt(pose)).obstacle &&
      canAdvanceFootprint(vehicleFootprint(state), footprint, obstacles, contactBody);
  }

  function restore(value: DrivingSnapshot, obstacles: readonly DrivingObstacle[] = []) {
    if (!value || value.vehicleId !== options.vehicle.vehicleId || typeof value.occupied !== 'boolean' ||
        ![value.x, value.z, value.yaw, value.speed].every(Number.isFinite) ||
        Math.abs(value.speed) > starterCar.maxSpeed || (!value.occupied && value.speed !== 0) ||
        (value.coasting !== undefined && (value.coasting !== true || value.occupied))) return false;
    if (value.model !== undefined && (!isVazModel(value.model) || value.model !== options.vehicle.model)) return false;
    const model = options.vehicle.model;
    const dynamics = value.dynamics === undefined ? initialDynamics(value.speed, model) : readDrivingDynamics(value.dynamics);
    if (!dynamics || (!value.occupied && (dynamics.lateralSpeed !== 0 || dynamics.yawRate !== 0))) return false;
    if (model !== undefined && dynamics.gear >= vazProfiles[model].ratios.length) {
      const geared = initialDynamics(value.speed, model);
      Object.assign(dynamics, { gear: geared.gear, rpm: geared.rpm, shift: 0, clutchRelease: 0, shiftLatency: 0 });
    }
    const yaw = Math.abs(value.yaw) <= Math.PI ? value.yaw : angle(value.yaw);
    const terrain = groundAt({ ...value, yaw }, dynamics.steeringAngle);
    if (value.rigid && options.isLoaded) {
      if (!options.isLoaded(value.x, value.z) || value.rigid.y < terrain.height - 3) return false;
    } else if (!validPose({ ...value, yaw }, obstacles, terrain)) return false;
    state = { vehicleId: value.vehicleId, x: value.x, z: value.z, yaw, speed: value.speed, occupied: value.occupied, dynamics,
      ...(value.coasting ? { coasting: true } : {}),
      ...(model === undefined ? {} : { model }),
      ...(options.steeringSide ? { steeringSide: options.steeringSide } : {}),
      ...(value.rigid ? { rigid: value.rigid } : {}) };
    physical = undefined;
    contact = terrain;
    telemetry = createDrivingTelemetry(state, ground, contact);
    pendingImpact = 0;
    contactObstacles = [];
    return true;
  }

  function canEnter(person: DrivePoint, vehicleId = state.vehicleId) {
    const rigid = state.rigid, q = rigid?.orientation;
    const upright = physical?.upright ?? (q ? 1 - 2 * (q.x ** 2 + q.z ** 2) : 1);
    const speed = rigid ? Math.hypot(rigid.velocity.x, rigid.velocity.z) : Math.hypot(state.speed, state.dynamics.lateralSpeed);
    if (state.occupied || upright < .85 || speed > boardingSpeed ||
        rigid && (Math.abs(rigid.velocity.y) > .50 || Math.hypot(rigid.angularVelocity.x, rigid.angularVelocity.y, rigid.angularVelocity.z) > .40) ||
        vehicleId !== state.vehicleId || !Number.isFinite(person.x) || !Number.isFinite(person.z)) return false;
    if (options.steeringSide) return driverDoorReach(person, state, options.steeringSide, isAccessBlocked);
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
      if (isAccessBlocked(person.x + (doorX - person.x) * t, person.z + (doorZ - person.z) * t, 0.22)) return false;
    }
    return true;
  }

  function enter(person: DrivePoint, vehicleId = state.vehicleId) {
    if (!canEnter(person, vehicleId)) return false;
    state.occupied = true;
    delete state.coasting;
    state.dynamics.remainder = 0;
    return true;
  }

  function exit(obstacles: readonly DrivingObstacle[] = []): CarExit | null {
    if (!state.occupied) return null;
    const overturned = physical && physical.upright < .65;
    const { x, z, yaw, speed, dynamics } = state;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const velocity = physical?.velocity ?? state.rigid?.velocity ?? {
      x: sin * speed + cos * dynamics.lateralSpeed, y: 0, z: cos * speed - sin * dynamics.lateralSpeed,
    };
    const spin = physical?.spin ?? state.rigid?.angularVelocity ?? { x: 0, y: dynamics.yawRate, z: 0 };
    const bailout = Math.hypot(velocity.x, velocity.y, velocity.z) > 1.15 || Math.hypot(spin.x, spin.y, spin.z) > .45 ||
      Boolean(physical && !overturned && physical.wheels.filter(wheel => wheel.planted).length < 2);
    const driver: -1 | 1 = options.steeringSide ? (driverSide(options.steeringSide) < 0 ? -1 : 1) : -1;
    const sides = [driver, -driver];
    const exits = sides.map(side => ({x:side*1.54,z:0}));
    if (overturned) {
      // A roof or door can lie against a wall. Rear and front openings remain useful.
      for (const end of [-1,1]) for (const side of [0,driver,-driver])
        exits.push({x:side*1.03,z:end*2.85});
      for (const side of sides) exits.push({x:side*2.12,z:0});
    }
    for (const offset of exits) {
      const dx=cos*offset.x+sin*offset.z,dz=-sin*offset.x+cos*offset.z;
      const side: -1 | 1 = (offset.x || driver) < 0 ? -1 : 1;
      const floor = ground.elevationAt(x + dx, z + dz);
      const localSeat = { x: side * .38, y: .76 - (physical?.centerHeight ??
        (state.model === undefined ? starterCar.centreHeight : vazProfiles[state.model].centerHeight)), z: .26 };
      const seat = rotate(physical?.rotation ?? state.rigid?.orientation ?? {
        x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2),
      }, localSeat);
      const feet = bailout ? Math.max(floor + .20, (physical?.position.y ?? state.rigid?.y ?? floor + .60) + seat.y - .42) : floor;
      const landing={x:x+dx,z:z+dz,radius:.3,...(bailout ? {feet} : {})};
      const door={x:x+.60*dx,z:z+.60*dz,radius:.26,...(bailout ? {feet} : {})};
      if (!open(door,obstacles,isAccessBlocked) || !open(landing,obstacles,isAccessBlocked) ||
          options.exitClear && !options.exitClear(state.vehicleId,landing,door)) continue;
      state.occupied = false;
      if (bailout) state.coasting = true;
      const inherited = bailout ? options.exitVelocity?.(state.vehicleId, localSeat) ?? {
        x: velocity.x + spin.y * seat.z - spin.z * seat.y, y: velocity.y + spin.z * seat.x - spin.x * seat.z,
        z: velocity.z + spin.x * seat.y - spin.y * seat.x,
      } : { x: 0, y: 0, z: 0 };
      return { x: landing.x, z: landing.z, yaw: Math.atan2(dx, dz), rigidFeet: feet, side, bailout, angularVelocity: spin,
        velocityX: inherited.x + (bailout ? side * cos * 1.25 : 0),
        velocityY: inherited.y + (bailout ? .60 : 0),
        velocityZ: inherited.z - (bailout ? side * sin * 1.25 : 0) };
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

  function terrainNormal(point: DrivePoint, travelX: number, travelZ: number) {
    const top = ground.elevationAt(point.x, point.z);
    let nx = 0, nz = 0;
    for (let i = 0; i < 8; i++) {
      const heading = i * Math.PI / 4, x = Math.cos(heading), z = Math.sin(heading);
      if (ground.elevationAt(point.x + 0.05 * x, point.z + 0.05 * z) < top - 0.035) {
        nx += x;
        nz += z;
      }
    }
    if (Math.hypot(nx, nz) < 0.25) { nx = -travelX; nz = -travelZ; }
    const length = Math.hypot(nx, nz);
    return length > 1e-8 ? { x: nx / length, z: nz / length } : null;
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
      if (motionPoseOpen(at(mid), obstacles)) low = mid;
      else high = mid;
    }
    const pose = at(low), contact = at(high);
    let impact = 0;
    const hitBodies = new Set<DrivingContactBody>();
    function applyContact(point: DrivePoint, normal: DrivePoint, body?: DrivingContactBody) {
      if (body && hitBodies.has(body)) return;
      const impulse = contactImpulse({ ...pose, velocityX: vx, velocityZ: vz, yawRate, inverseMass, inverseInertia },
        body, point, normal, body ? Math.min(0.2, body.restitution) : 0.23, body ? 0.30 : 0.28);
      if (!impulse) return;
      vx += impulse.x * inverseMass;
      vz += impulse.z * inverseMass;
      yawRate += ((point.z - pose.z) * impulse.x - (point.x - pose.x) * impulse.z) * inverseInertia;
      if (body) {
        hitBodies.add(body);
        body.applyImpulse(-impulse.x, -impulse.z, point.x, point.z, impulse.incoming);
      }
      impact = Math.max(impact, impulse.incoming);
    }
    for (const offset of bodyOffsets) {
      const disc = discAt(contact, offset);
      const before = discAt(state, offset);
      const hit = overlapContact([disc], obstacles, contactBody, [before]);
      let normal: DrivePoint | null = hit?.normal ?? null;
      if (!normal && isBlocked(disc.x, disc.z, disc.radius)) normal = staticNormal(disc, discAt(state, offset));
      if (!normal) continue;
      const point = { x: disc.x - normal.x * disc.radius, z: disc.z - normal.z * disc.radius };
      applyContact(point, normal, hit?.other.body);
    }
    const obstruction = groundAt(contact).obstacle;
    if (obstruction) {
      const normal = terrainNormal(obstruction, vx, vz);
      if (normal) applyContact(obstruction, normal);
    }
    const remaining = (1 - low) * quantum;
    const slide = { x: pose.x + vx * remaining, z: pose.z + vz * remaining, yaw: angle(pose.yaw + yawRate * remaining) };
    const slideTerrain = groundAt(slide);
    return motionPoseOpen(slide, obstacles, slideTerrain) ? { pose: slide, terrain: slideTerrain, vx, vz, yawRate, impact }
      : { pose, terrain: groundAt(pose), vx, vz, yawRate, impact };
  }

  function step(dt: number, input: DriveInput, obstacles: readonly DrivingObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return snapshot();
    contactObstacles = obstacles;
    const dyn = state.dynamics;
    if (state.coasting && Math.hypot(state.speed, dyn.lateralSpeed) < .85) delete state.coasting;
    if (!state.occupied && state.speed === 0 && dyn.lateralSpeed === 0 && dyn.yawRate === 0 && pendingImpact === 0) return snapshot();
    const controls = state.occupied ? {
      throttle: clamp(input.throttle, -1, 1), steer: clamp(input.steer, -1, 1),
      brake: clamp(input.brake, 0, 1), handbrake: clamp(input.handbrake ?? 0, 0, 1),
    } : { throttle: 0, steer: 0, brake: state.coasting ? 0 : 1, handbrake: state.coasting ? 0 : 1 };
    telemetry.impact = pendingImpact;
    pendingImpact = 0;
    dyn.remainder += Math.min(dt, 0.25);
    while (dyn.remainder + 1e-10 >= quantum) {
      dyn.remainder = Math.max(0, dyn.remainder - quantum);
      separateFootprint(contactBody, () => vehicleFootprint(state), obstacles);
      const lastSteering = dyn.steeringAngle;
      const forces = tireForces(state, controls, ground, contact, telemetry);
      const freeForward = state.speed + forces.forward * quantum;
      const forward = telemetry.brake > 0 && freeForward * state.speed <= 0 ? 0 : freeForward;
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
      const moving = vx !== 0 || vz !== 0 || yawRate !== 0;
      let terrain = moving || Math.abs(dyn.steeringAngle - lastSteering) > 1e-6 ? groundAt(pose) : contact;
      if (moving && !motionPoseOpen(pose, obstacles, terrain)) {
        const beforeX = vx, beforeZ = vz;
        ({ pose, terrain, vx, vz, yawRate, impact } = resolveContact(pose, vx, vz, yawRate, obstacles));
        if (impact > 0.85) {
          telemetry.impact = Math.max(telemetry.impact, impact);
          const impactForward = (vx - beforeX) * s + (vz - beforeZ) * c;
          const impactSide = (vx - beforeX) * c - (vz - beforeZ) * s;
          applyChassisImpulse(dyn, impactForward, impactSide);
        }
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
      contact = terrain;
      suspension(state, forces, contact, telemetry);
    }
    if (dyn.remainder < 1e-10) dyn.remainder = 0;
    return snapshot();
  }

  function driveForce(input: DriveInput, dt: number) {
    const controls = { throttle: input.throttle, steer: input.steer, brake: input.brake, handbrake: input.handbrake ?? 0 };
    Object.assign(telemetry, controls);
    let force = 0;
    for (let i = 0; i < Math.max(1, Math.round(dt / quantum)); i++) force = powertrain(state, controls, telemetry);
    return force;
  }

  function observe(frame: NonNullable<CityRigidFrame>, dt: number) {
    const previous = physical;
    physical = frame;
    const dyn = state.dynamics;
    const c = (number: number, limit: number) => clamp(number, -limit, limit);
    state.x = frame.position.x;
    state.z = frame.position.z;
    state.yaw = frame.yaw;
    state.speed = c(frame.speed, starterCar.maxSpeed);
    if (state.coasting && Math.hypot(frame.velocity.x, frame.velocity.y, frame.velocity.z) < .85) delete state.coasting;
    state.rigid = { y: frame.position.y, orientation: frame.rotation, velocity: frame.velocity,
      angularVelocity: frame.spin, steering: frame.steering };
    Object.assign(dyn, { steeringAngle: frame.steering, lateralSpeed: c(frame.lateralSpeed, starterCar.maxSpeed), yawRate: c(frame.spin.y, 6),
      bodyPitch: c(2 * frame.rotation.x, 0.3), bodyRoll: c(2 * frame.rotation.z, 0.3), remainder: 0 });
    const speeds = frame.wheels.map((wheel, i) => previous && dt > 0 ? c((wheel.roll - previous.wheels[i].roll) / dt, 200)
      : c(frame.speed / starterCar.wheelRadius, 200));
    [dyn.frontRightOmega, dyn.frontLeftOmega, dyn.rearRightOmega, dyn.rearLeftOmega] = speeds;
    const [frontRight, frontLeft, rearRight, rearLeft] = frame.wheels.map(wheel => wheel.slip);
    const frontSlip = Math.max(frontRight, frontLeft), rearSlip = Math.max(rearRight, rearLeft);
    Object.assign(telemetry, { gear: dyn.gear, rpm: dyn.rpm, steeringAngle: frame.steering, bodyPitch: dyn.bodyPitch,
      bodyRoll: dyn.bodyRoll, groundHeight: frame.position.y - frame.centerHeight, bodyHeave: 0,
      frontWheelSpeed: (speeds[0] + speeds[1]) / 2, rearWheelSpeed: (speeds[2] + speeds[3]) / 2,
      tireSlip: Math.max(frontSlip, rearSlip), frontSlip, rearSlip, impact: frame.impact,
      drifting: rearSlip > .20 && Math.abs(frame.speed) > 3, surface: ground.surfaceAt(state.x, state.z) });
  }

  return {
    snapshot, canEnter, enter, exit, step, restore, driveForce, observe,
    obstacles: (): DrivingObstacle[] => attachContactBody(vehicleFootprint(state).map((disc) =>
      ({ ...disc, ...(state.occupied ? { yieldMargin: 0.75 } : {}) })), contactBody),
    telemetry: (): Readonly<DrivingTelemetry> => telemetry,
    frame: (): DrivingFrame => ({ ...snapshot(), telemetry, ...(physical ? { physical } : {}) }),
  };
}

export interface TrafficPath {
  length: number;
  at(distance: number): DrivePose;
  crossings: TrafficCrossing[];
  yields?: TrafficCrossing[];
  merge?: { id: number; stop: number; clear: number };
  endsAtBoundary?: boolean;
  speedLimitAt?(distance: number): number;
  passingLaneAt?(distance: number): number | undefined;
}
export interface TrafficZone { junction: number; phase: 0 | 1; exclusive?: boolean }
export interface TrafficCrossing {
  distance: number;
  phase: 0 | 1;
  junction?: number;
  junctions?: readonly number[];
  exclusive?: boolean;
  unsignalized?: boolean;
  entryReach?: number;
  stop?: number;
  clear?: number;
  walkLinks?: string[];
  turnPriorityAfter?: number;
}
export const trafficGates = (path: TrafficPath) => {
  const crossings = path.crossings ?? [];
  return path.yields?.length ? [...crossings, ...path.yields] : crossings;
};
export const trafficStopLine = (crossing: TrafficCrossing) => crossing.stop ?? crossing.distance - 5;
export function crossingJunctions(crossing: TrafficCrossing): readonly number[] {
  return crossing.junctions ?? (crossing.junction === undefined ? [] : [crossing.junction]);
}

export const nativeEntryClearance = 2.6;

const emptyZones: TrafficZone[] = [];

export function occupiedTrafficZones(path: TrafficPath, distance: number, admitted?: TrafficCrossing): TrafficZone[] {
  let out: TrafficZone[] | undefined;
  const check = (list: readonly TrafficCrossing[] | undefined) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const crossing = list[i];
      if (!((crossing === admitted || distance > trafficStopLine(crossing) + 1e-6) &&
          distance < (crossing.clear ?? crossing.distance + 6))) continue;
      const junctions = crossingJunctions(crossing);
      for (let j = 0; j < junctions.length; j++) {
        (out ??= []).push({ junction: junctions[j], phase: crossing.phase, exclusive: crossing.exclusive });
      }
    }
  };
  check(path.crossings);
  check(path.yields);
  return out ?? emptyZones;
}

export function crossingOccupant(crossing: TrafficCrossing, obstacles: readonly DrivingObstacle[]) {
  const junctions = crossingJunctions(crossing);
  if (!junctions.length) return;
  return obstacles.find(body => body.trafficZones?.some(zone =>
    (zone.phase !== crossing.phase || zone.exclusive || crossing.exclusive) && junctions.includes(zone.junction)));
}

export interface TrafficSeed {
  path: TrafficPath;
  distance: number;
  cruise: number;
  speed?: number;
  steeringSide?: SteeringSide;
  model?: VazModel;
}

export type SignalAspect = 'red' | 'amber' | 'green';

const junctionPeriod = 32;
const phaseLength = junctionPeriod / 2;
const greenLength = 11.5;
const phaseOffset = (phase: 0 | 1) => phaseLength * (1 - phase);

/** Two non-overlapping approaches with amber and three seconds of all red. */
export function junctionSignal(elapsed: number, phase: 0 | 1): SignalAspect {
  const local = (elapsed + phaseOffset(phase)) % junctionPeriod;
  return local < greenLength ? 'green' : local < 13 ? 'amber' : 'red';
}
export const junctionGreen = (elapsed: number, phase: 0 | 1) => junctionSignal(elapsed, phase) === 'green';

export function junctionWalkGreen(elapsed: number, phase: 0 | 1, crossingSeconds: number) {
  const shifted = elapsed - phaseOffset(phase);
  if (shifted < 0) return false;
  const local = shifted % junctionPeriod;
  const clearance = crossingSeconds + 1;
  if (local >= greenLength) return false;
  if (clearance <= phaseLength) return local + clearance <= phaseLength;
  // A long crossing can use one conflicting green for clearance. Leave
  // at least one full conflicting green between admitted walk groups.
  const period = junctionPeriod * Math.max(2, Math.ceil((clearance + greenLength + phaseLength) / junctionPeriod));
  return shifted % period < greenLength && local + clearance <= period - phaseLength;
}

export function createJunctionTraffic(seeds: readonly TrafficSeed[], parked: readonly (DrivePose & { model?: VazModel })[] = [],
  terrainBlocked: DrivingOptions['isBlocked'] = () => false, physics?: CityRigidPhysics) {
  const trafficQuantum = 1 / 60;
  const passApproach = 22, passReturn = 42, passEnd = 64;
  interface Pass { start: number; offset: number; sweep: readonly DrivingObstacle[] }
  const acceleration = 1.8, braking = 4.2;
  const mass = 1350, inertia = 2490;
  const speedLookahead = [0, 5, 12, 22];
  const stationary = { x: 0, z: 0, yaw: 0 };
  const parkedPoses = parked.map((pose) => ({ ...pose }));
  const parkedContacts = parkedPoses.map((pose) => {
    const model = pose.model === undefined ? undefined : vazProfiles[pose.model];
    return createVehicleContact(pose, vehicleFootprint, terrainBlocked, model?.mass ?? mass, model?.yawInertia ?? inertia, .15);
  });
  const trafficId = ambientNativeId;
  const claimed = new Set<number>();
  const parkedId = parkedNativeId;
  const claimedParking = new Set<number>();
  const parkedFootprint = (index: number) => {
    if (claimedParking.has(index)) return [];
    const discs = physics?.hasVehicle(parkedId(index)) ? vehicleFootprint(parkedPoses[index]) : parkedContacts[index].obstacles();
    const id = parkedId(index);
    for (let i = 0; i < discs.length; i++) discs[i].trafficId = id;
    return discs;
  };
  const parkedFootprints = parkedContacts.map((_contact, index) => parkedFootprint(index));
  let parkedFlat: DrivingObstacle[] = parkedFootprints.flat();
  const rest = { offsetX: 0, offsetZ: 0, sideX: 0, sideZ: 0, offsetYaw: 0, yawRate: 0, pitch: 0, roll: 0, pitchRate: 0, rollRate: 0 };
  const cars = seeds.map((seed, index) => {
    const pose = seed.path.at(seed.distance);
    return { ...seed, gates: trafficGates(seed.path), passing: undefined as Pass | undefined, nextPassAt: 0, steeringSide: seed.steeringSide ?? 'left' as SteeringSide, speed: clamp(seed.speed ?? 0, 0, seed.cruise), returnAt: 0, active: true, ...pose, laneYaw: pose.yaw, ...rest };
  });
  const gridCellSize = 64;
  const gridKey = (cx: number, cz: number) => (cx + 131072) * 262144 + (cz + 131072);
  const fixedGrid = new Map<number, DrivingObstacle[]>();
  function rebuildFixedGrid(list: readonly DrivingObstacle[]) {
    fixedGrid.clear();
    for (let i = 0; i < list.length; i++) {
      const disc = list[i];
      const key = gridKey(Math.floor(disc.x / gridCellSize), Math.floor(disc.z / gridCellSize));
      const bucket = fixedGrid.get(key);
      if (bucket) bucket.push(disc);
      else fixedGrid.set(key, [disc]);
    }
  }
  function queryFixed(ox: number, oz: number, range: number): DrivingObstacle[] {
    const out: DrivingObstacle[] = [];
    const pad = range + 2;
    const minX = Math.floor((ox - pad) / gridCellSize), maxX = Math.floor((ox + pad) / gridCellSize);
    const minZ = Math.floor((oz - pad) / gridCellSize), maxZ = Math.floor((oz + pad) / gridCellSize);
    for (let cx = minX; cx <= maxX; cx++) for (let cz = minZ; cz <= maxZ; cz++) {
      const bucket = fixedGrid.get(gridKey(cx, cz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const disc = bucket[i];
        const reach = range + disc.radius;
        if (Math.abs(disc.x - ox) < reach && Math.abs(disc.z - oz) < reach) out.push(disc);
      }
    }
    return out;
  }
  let cachedObstacles: DrivingObstacle[] | undefined;
  function passPose(path: TrafficPath, station: number, start: number, offset: number) {
    const out = { start, end: start + passApproach, from: 0, to: offset };
    const back = { start: start + passReturn, end: start + passEnd, from: offset, to: 0 };
    return shiftedLanePose(path.at, station, d => laneOffsetAt(d < back.start ? out : back, d));
  }
  const routePose = (car: (typeof cars)[number], distance: number) =>
    car.passing ? passPose(car.path, distance, car.passing.start, car.passing.offset) : car.path.at(distance);
  const localObstacles: (readonly DrivingObstacle[])[] = cars.map(() => []);
  const merging = cars.flatMap((car, index) => car.path.merge ? [{ car, index, zone: car.path.merge }] : []);
  const mergeOwners = new Map<number, number>();
  const bodies = cars.map((car, index): DrivingContactBody => {
    const profile = car.model === undefined ? undefined : vazProfiles[car.model];
    const bodyMass = profile?.mass ?? mass, yawInertia = profile?.yawInertia ?? inertia;
    return {
    get x() { return car.x; },
    get z() { return car.z; },
    get velocityX() { return Math.sin(car.laneYaw) * car.speed + car.sideX; },
    get velocityZ() { return Math.cos(car.laneYaw) * car.speed + car.sideZ; },
    get yawRate() { return car.yawRate; },
    inverseMass: 1 / bodyMass,
    inverseInertia: 1 / yawInertia,
    restitution: 0.15,
    translate(x, z) {
      const next = { x: car.x + x, z: car.z + z, yaw: car.yaw };
      const footprint = vehicleFootprint(next);
      if (Math.abs(car.offsetX + x) > 2.2 || Math.abs(car.offsetZ + z) > 2.2 ||
          footprint.some((disc) => terrainBlocked(disc.x, disc.z, disc.radius)) ||
          !canAdvanceFootprint(vehicleFootprint(car), footprint, localObstacles[index], bodies[index])) return false;
      Object.assign(car, next);
      car.offsetX += x;
      car.offsetZ += z;
      return true;
    },
    applyImpulse(impulseX, impulseZ, pointX, pointZ) {
      const dx = impulseX / bodyMass, dz = impulseZ / bodyMass;
      const s = Math.sin(car.laneYaw), c = Math.cos(car.laneYaw);
      const forward = dx * s + dz * c;
      car.speed += forward;
      car.sideX += dx - s * forward;
      car.sideZ += dz - c * forward;
      car.yawRate += ((pointZ - car.z) * impulseX - (pointX - car.x) * impulseZ) / yawInertia;
      car.pitchRate -= forward * 0.16;
      car.rollRate += (dx * c - dz * s) * 0.14;
    },
    };
  });
  const trafficFootprint = (pose: DrivePose, trafficIndex: number) => {
    const { path, distance, passing } = cars[trafficIndex];
    const trafficZones = occupiedTrafficZones(path, distance, admissions[trafficIndex]);
    const motion = { x: Math.sin(pose.yaw) * cars[trafficIndex].speed,
      z: Math.cos(pose.yaw) * cars[trafficIndex].speed };
    const discs = vehicleFootprint(pose).map((disc) => ({
      ...disc, trafficIndex, trafficId: trafficId(trafficIndex), trafficZones, trafficMotion: motion,
    }));
    if (discs.length && passing) Object.assign(discs[0], { trafficSweep: passing.sweep });
    return physics?.hasVehicle(trafficId(trafficIndex)) ? discs : attachContactBody(discs, bodies[trafficIndex]);
  };
  const admissions: (TrafficCrossing | undefined)[] = cars.map(() => undefined);
  const footprints = cars.map(trafficFootprint);
  type JunctionEntry = { phase: 0 | 1; exclusive?: boolean; index: number; body: DrivingObstacle };
  let junctionIndex: Map<number, JunctionEntry[]> | undefined;
  let waitingTurnBodies: DrivingObstacle[] | undefined;
  function getJunctionIndex(fixed: readonly DrivingObstacle[]) {
    if (junctionIndex) return junctionIndex;
    const map = new Map<number, JunctionEntry[]>();
    const add = (body: DrivingObstacle, index: number) => {
      const zones = body.trafficZones;
      if (!zones || !zones.length) return;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        let list = map.get(z.junction);
        if (!list) { list = []; map.set(z.junction, list); }
        list.push({ phase: z.phase, exclusive: z.exclusive, index, body });
      }
    };
    for (let i = 0; i < fixed.length; i++) add(fixed[i], -1);
    for (let slot = 0; slot < footprints.length; slot++) {
      const fp = footprints[slot];
      if (fp.length) add(fp[0], slot);
    }
    junctionIndex = map;
    return map;
  }
  const boxOccupant = (crossing: TrafficCrossing, index: number, fixed: readonly DrivingObstacle[]) => {
    const junctions = crossingJunctions(crossing);
    if (!junctions.length) return;
    const map = getJunctionIndex(fixed);
    for (let j = 0; j < junctions.length; j++) {
      const entries = map.get(junctions[j]);
      if (!entries) continue;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.index === index) continue;
        if (entry.phase !== crossing.phase || entry.exclusive || crossing.exclusive) return entry.body;
      }
    }
  };
  const waits: (TrafficWait | undefined)[] = cars.map(() => undefined);
  const pedestrianSeenAt = cars.map(() => -Infinity);
  let elapsed = 0;
  let remainder = 0;

  /** Clear a newly restored player car from ambient traffic's spawn lanes. */
  function reseat(external: readonly DrivingObstacle[]) {
    cachedObstacles = undefined;
    cars.forEach((car, index) => {
      if (claimed.has(index)) return;
      if (!footprints[index].some((disc) => external.some((obstacle) => overlaps(disc, obstacle)))) return;
      const other = [...external, ...parkedFootprints.flat(), ...footprints.flatMap((body, i) => i === index ? [] : body)];
      for (let offset = 5; offset < car.path.length; offset += 5) {
        const distance = (car.distance + offset) % car.path.length;
        const pose = car.path.at(distance);
        const footprint = vehicleFootprint(pose);
        if (footprint.some((disc) => other.some((obstacle) => overlaps(disc, obstacle)))) continue;
        physics?.remove(trafficId(index));
        Object.assign(car, pose, rest, { distance, speed: 0, passing: undefined, laneYaw: pose.yaw });
        footprints[index] = trafficFootprint(car, index);
        break;
      }
    });
  }

  function step(dt: number, external: readonly DrivingObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    cachedObstacles = undefined;
    let fixed = external.length ? [...external, ...parkedFlat] : parkedFlat;
    rebuildFixedGrid(fixed);
    let occupiedCrossings: Set<string> | undefined;
    waitingTurnBodies = undefined;
    for (let i = 0; i < external.length; i++) {
      const item = external[i];
      if (item.crossing) (occupiedCrossings ??= new Set()).add(item.crossing);
      if (item.trafficTurn) (waitingTurnBodies ??= []).push(item);
    }
    remainder += Math.min(dt, 0.25);
    while (remainder + 1e-10 >= trafficQuantum) {
      remainder = Math.max(0, remainder - trafficQuantum);
      elapsed += trafficQuantum;
      junctionIndex = undefined;
      for (const { car, index, zone } of merging) {
        if (mergeOwners.get(zone.id) === index && (!car.active || car.distance >= zone.clear || car.distance < zone.stop - 35))
          mergeOwners.delete(zone.id);
      }
      for (const { car, index, zone } of merging) {
        if (!car.active || car.distance < zone.stop - 28 || car.distance >= zone.clear) continue;
        const previous = mergeOwners.get(zone.id);
        if (previous === undefined) {
          mergeOwners.set(zone.id, index);
        } else {
          const other = cars[previous];
          const otherProgress = other.distance - other.path.merge!.stop;
          if (otherProgress <= 0 && car.distance - zone.stop > otherProgress) mergeOwners.set(zone.id, index);
        }
      }
      let parkingMoved = false;
      parkedContacts.forEach((contact, index) => {
        if (claimedParking.has(index)) return;
        const parked = parkedPoses[index], id = parkedId(index);
        if (physics && (physics.hasVehicle(id) || physics.near(parked))) {
          physics.demote(id);
          if (physics.guide(id, { ...parked, speed: contact.longitudinalRecoil() }, undefined)) {
            parkedFootprints[index] = parkedFootprint(index);
            parkingMoved = true;
            return;
          }
        }
        if (!contact.moving()) return;
        const current = parkedPoses[index];
        const nearby = [...external, ...footprints.flat(), ...parkedFootprints.flat()].filter((disc) =>
          disc.body !== contact.body && Math.abs(disc.x - current.x) < 13 && Math.abs(disc.z - current.z) < 13);
        contact.move(stationary, trafficQuantum, nearby, undefined, 7.5);
        parkedFootprints[index] = parkedFootprint(index);
        parkingMoved = true;
      });
      if (parkingMoved) {
        parkedFlat = parkedFootprints.flat();
        fixed = external.length ? [...external, ...parkedFlat] : parkedFlat;
        rebuildFixedGrid(fixed);
      }
      for (let index = 0; index < cars.length; index++) {
        const car = cars[index];
        waits[index] = undefined;
        admissions[index] = undefined;
        if (claimed.has(index)) continue;
        const { path, distance } = car;
        if (car.passing && distance >= car.passing.start + passEnd) {
          car.passing = undefined;
          car.nextPassAt = elapsed + 4;
        }
        if (!car.active && elapsed < car.returnAt) continue;
        const origin = car.active ? car : path.at(0);
        const forward = Math.max(0, car.speed);
        const headway = 0.85 + forward * 0.65;
        const lookahead = Math.min(56, forward ** 2 / (2 * 3.25) + headway + 4);
        const approaches = car.gates.filter((crossing) => {
          const gap = trafficStopLine(crossing) - distance;
          return gap >= (physics ? -0.45 : 0) && gap <= lookahead;
        });
        const exitReach = approaches.reduce((reach, crossing) => Math.max(reach,
          crossing.clear === undefined ? 0 : crossing.clear - distance + 4.5), 0);
        const range = Math.max(20, lookahead + 9, exitReach, path.passingLaneAt && !car.passing ? 24 : 0);
        const nearby = queryFixed(origin.x, origin.z, range);
        for (let i = 0; i < cars.length; i++) {
          const other = cars[i];
          if (i !== index && other.active && Math.abs(other.x - origin.x) < range && Math.abs(other.z - origin.z) < range)
            nearby.push(...footprints[i]);
        }
        localObstacles[index] = nearby;
        const body = bodies[index];
        const id = trafficId(index);
        if (Math.hypot(car.offsetX, car.offsetZ) < 1.45 && Math.abs(car.offsetYaw) < 0.3 && physics?.demote(id))
          footprints[index] = trafficFootprint(car, index);
        if (car.active && !physics?.hasVehicle(id)) separateFootprint(body, () => vehicleFootprint(car), nearby);
        const isClear = (pose: DrivePose) => {
          const next = vehicleFootprint(pose);
          return car.active ? canAdvanceFootprint(footprints[index], next, nearby, body)
            : next.every((disc) => !nearby.some((obstacle) => overlaps(disc, obstacle)));
        };
        if (!car.active) {
          if (isClear(origin) && isClear(path.at(Math.min(4, path.length)))) {
            Object.assign(car, origin, rest, { distance: 0, active: true, laneYaw: origin.yaw });
            footprints[index] = trafficFootprint(car, index);
          } else waits[index] = { reason: 'entry' };
          continue;
        }
        let following = Infinity, pedestrianGap = Infinity, stop = Infinity;
        let pedestrian: DrivingObstacle | undefined;
        let leader: DrivingObstacle | undefined;
        let gate: TrafficWait | undefined;
        let admit: TrafficCrossing | undefined;
        for (const crossing of approaches) {
          const line = trafficStopLine(crossing);
          const aspect = junctionSignal(elapsed, crossing.phase);
          const mustStop = !crossing.unsignalized &&
            (aspect === 'red' || aspect === 'amber' && line - distance > forward ** 2 / (2 * 3.25));
          const waitingTurn = !mustStop && waitingTurnBodies?.find(obstacle => obstacle.trafficTurn?.phase === crossing.phase &&
            crossingJunctions(obstacle.trafficTurn).some(id => crossingJunctions(crossing).includes(id)));
          const occupant = mustStop ? undefined : boxOccupant(crossing, index, fixed)?.trafficId ??
            (waitingTurn ? waitingTurn.trafficId : undefined);
          const walkway = occupiedCrossings ? crossing.walkLinks?.find(id => occupiedCrossings!.has(id)) : undefined;
          let reason: TrafficWait['reason'] | undefined = mustStop ? 'signal' : occupant ? 'junction' :
            walkway ? 'pedestrian' : undefined;
          let blocker = reason === 'junction' ? occupant : reason === 'pedestrian' ? walkway : undefined;
          if (!reason && crossing.clear !== undefined) {
            const clear = crossing.clear;
            // Reserve receiving space past the intersection. A leader in the
            // box itself may continue draining with this approach's green.
            const stationary = nearby.filter(({ body, trafficIndex }) =>
              trafficIndex === undefined && (!body || Math.hypot(body.velocityX, body.velocityZ) < 0.1));
            for (let probe = line + 1; !reason && stationary.length && probe <= clear; probe += 1) {
              const footprint = vehicleFootprint(path.at(probe));
              const hit = stationary.find(body => footprint.some(disc => overlaps(disc, body)));
              if (hit) { reason = 'receiving-space'; blocker = hit.trafficId; }
            }
            for (const probe of [clear, Math.min(path.length, clear + 3.2)]) {
              if (reason) break;
              const fpPose = path.at(probe);
              const fSin = Math.sin(fpPose.yaw), fCos = Math.cos(fpPose.yaw);
              const fx0 = fpPose.x + fSin * bodyOffsets[0], fz0 = fpPose.z + fCos * bodyOffsets[0];
              const fx1 = fpPose.x, fz1 = fpPose.z;
              const fx2 = fpPose.x + fSin * bodyOffsets[2], fz2 = fpPose.z + fCos * bodyOffsets[2];
              let hit: DrivingObstacle | undefined;
              for (let n = 0; n < nearby.length; n++) {
                const nb = nearby[n];
                const motion = nb.body;
                const bx = motion ? nb.x + motion.velocityX * 0.7 : nb.x;
                const bz = motion ? nb.z + motion.velocityZ * 0.7 : nb.z;
                const lim = (carRadius + nb.radius) ** 2;
                if ((fx0 - bx) ** 2 + (fz0 - bz) ** 2 < lim ||
                    (fx1 - bx) ** 2 + (fz1 - bz) ** 2 < lim ||
                    (fx2 - bx) ** 2 + (fz2 - bz) ** 2 < lim) {
                  hit = nb;
                  break;
                }
              }
              if (hit) { reason = 'receiving-space'; blocker = hit.trafficId; }
            }
          }
          if (!reason && physics && line - distance <= nativeEntryClearance) admit = crossing;
          if (reason && line - distance < stop) {
            stop = line - distance;
            gate = { reason, blocker, junction: crossing.junction };
          }
        }
        const merge = path.merge;
        const mergeOwner = merge && mergeOwners.get(merge.id);
        if (merge && distance <= merge.stop && mergeOwner !== index && merge.stop - distance < stop) {
          stop = merge.stop - distance;
          gate = { reason: 'merge', blocker: mergeOwner === undefined ? undefined : trafficId(mergeOwner) };
        }
        const rawProbeEnd = path.endsAtBoundary ? Math.min(path.length, distance + lookahead) : distance + lookahead;
        const hasPedestrian = nearby.some((obstacle) => obstacle.pedestrian);
        const hasLead = nearby.some((obstacle) => !obstacle.pedestrian);
        // Any lead vehicle strictly beyond the stop-line braking envelope cannot constrain speed more tightly.
        const probeEnd = !hasPedestrian && stop < Infinity
          ? Math.min(rawProbeEnd, distance + Math.max(0, stop) + headway + 1.5)
          : rawProbeEnd;
        // Contact accessors remain live between vehicles. During a single
        // driver's forecast no controller moves obstacles, so sample once.
        let maxBound = 0;
        const projectedObstacles = nearby.map(obstacle => {
          const reach = carRadius + obstacle.radius;
          const bound = 1.26 + reach;
          if (bound > maxBound) maxBound = bound;
          return { obstacle, x: obstacle.x, z: obstacle.z, limit: reach * reach, boundSq: bound * bound };
        });
        const unitSpeedPath = car.offsetX === 0 && car.offsetZ === 0 && !car.passing && Boolean(path.endsAtBoundary);
        const minSkipSq = (maxBound + 0.55) ** 2;
        for (let probe = distance + 0.5; nearby.length && probe <= probeEnd; probe += 0.5) {
          const guide = routePose(car, path.endsAtBoundary ? probe : probe % path.length);
          const residual = Math.max(0, 1 - (probe - distance) / 7);
          const px = guide.x + car.offsetX * residual, pz = guide.z + car.offsetZ * residual;
          const pyaw = guide.yaw + car.offsetYaw * residual;
          const sin = Math.sin(pyaw), cos = Math.cos(pyaw);
          const frontX = px + sin * bodyOffsets[2], frontZ = pz + cos * bodyOffsets[2];
          const rearX = px + sin * bodyOffsets[0], rearZ = pz + cos * bodyOffsets[0];
          let footprint: DrivingObstacle[] | undefined;
          let minCenterSq = Infinity;
          for (let j = 0; j < projectedObstacles.length; j++) {
            const { obstacle, x, z, limit, boundSq } = projectedObstacles[j];
            if (obstacle.pedestrian ? pedestrianGap < Infinity : following < Infinity) continue;
            const dx = px - x, dz = pz - z;
            const centerSq = dx * dx + dz * dz;
            if (centerSq < minCenterSq) minCenterSq = centerSq;
            if (centerSq >= boundSq) continue;
            if (!((rearX - x) ** 2 + (rearZ - z) ** 2 < limit ||
                centerSq < limit ||
                (frontX - x) ** 2 + (frontZ - z) ** 2 < limit)) continue;
            if (obstacle.pedestrian) {
              const gap = probe - distance - .5;
              if (gap < pedestrianGap) {
                pedestrianGap = gap;
                pedestrian = obstacle;
              }
            } else if (following === Infinity) {
              footprint ??= vehicleFootprint({ x: px, z: pz, yaw: pyaw });
              if (canAdvanceFootprint(footprints[index], footprint, [obstacle], body)) continue;
              leader = obstacle;
              const leaderBody = obstacle.body;
              const ahead = leaderBody ? Math.max(0, leaderBody.velocityX * sin + leaderBody.velocityZ * cos) : 0;
              const clearance = Math.max(0, probe - distance - 0.5 - headway - (obstacle.yieldMargin ?? 0));
              following = Math.sqrt(ahead ** 2 + 2 * 3.25 * clearance);
            }
          }
          if ((!hasLead || following < Infinity) && (!hasPedestrian || pedestrianGap < Infinity)) break;
          // On a unit-speed polyline, triangle inequality guarantees no overlap within minClearance.
          if (unitSpeedPath && minCenterSq > minSkipSq) {
            const skip = Math.floor((Math.sqrt(minCenterSq) - maxBound - 0.05) / 0.5) * 0.5;
            if (skip > 0) probe += skip;
          }
        }
        if (!car.passing && leader && !leader.pedestrian && following < car.cruise * .84 && forward > 1 &&
            elapsed >= car.nextPassAt && path.passingLaneAt && distance + passEnd + 8 < path.length) {
          const leadSpeed = leader.trafficMotion ? Math.hypot(leader.trafficMotion.x, leader.trafficMotion.z)
            : leader.body ? Math.hypot(leader.body.velocityX, leader.body.velocityZ) : 0;
          const offset = path.passingLaneAt(distance);
          car.nextPassAt = elapsed + .55;
          const clearJunction = !car.gates.some(c => distance - 8 < (c.clear ?? c.distance + 9) &&
            distance + passEnd + 14 > trafficStopLine(c)) &&
            (!path.merge || distance - 8 > path.merge.clear || distance + passEnd + 14 < path.merge.stop);
          if (leadSpeed < 3 && offset && clearJunction &&
              [10, 20, 30, 40, 50, 64].every(ahead => path.passingLaneAt!(distance + ahead) === offset &&
                (path.speedLimitAt?.(distance + ahead) ?? Infinity) >= 7)) {
            const at = (station: number) => passPose(path, station, distance, offset);
            const visible = queryFixed(origin.x, origin.z, 80);
            for (let slot = 0; slot < cars.length; slot++)
              if (slot !== index && cars[slot].active && Math.abs(cars[slot].x - origin.x) < 80 && Math.abs(cars[slot].z - origin.z) < 80) visible.push(...footprints[slot]);
            if (!laneSweepBlocker(at, distance, distance + passEnd, vehicleFootprint, visible, terrainBlocked, 9))
              car.passing = { start: distance, offset, sweep: laneSweep(at, distance, distance + passEnd, vehicleFootprint) };
          }
        }
        if (pedestrianGap === Infinity) pedestrianSeenAt[index] = -Infinity;
        else if (pedestrianSeenAt[index] === -Infinity) pedestrianSeenAt[index] = elapsed;
        // A person who steps into the lane is observed before brakes build up.
        const reactsToPedestrian = pedestrianGap < Infinity && elapsed - pedestrianSeenAt[index] >= 0.58 + (index % 5) * 0.045;
        const pedestrianTarget = reactsToPedestrian ? Math.sqrt(2 * 3.25 * Math.max(0, pedestrianGap - 0.75)) : Infinity;
        const emergency = reactsToPedestrian && pedestrianGap < forward ** 2 / (2 * 3.25) + 0.75;
        const stoppingDistance = physics ? Math.max(0, stop - 1.6) : stop;
        const stopDeceleration = physics ? 2.05 : 3.25;
        let target = Math.min(car.cruise, following, pedestrianTarget, Math.sqrt(2 * stopDeceleration * stoppingDistance));
        if (target <= 0.45) waits[index] = target === pedestrianTarget ?
          { reason: 'pedestrian', blocker: pedestrian?.trafficId ?? pedestrian?.crossing } :
          target === following ? { reason: 'following', blocker: leader?.trafficId } : gate;
        if (path.speedLimitAt) for (const ahead of speedLookahead) {
          const cap = path.speedLimitAt(distance + ahead);
          target = Math.min(target, Math.sqrt(cap ** 2 + 2 * braking * ahead));
        }
        if (physics) {
          // Native motion takes a tick to leave the braking buffer. Advertise
          // the permission now so another approach cannot launch in that tick.
          if (target > .6 && stop > nativeEntryClearance) admissions[index] = admit;
          const goal = routePose(car, Math.min(path.length, distance + 5 + forward * 0.55));
          const registration = { ...car, sideways: car.sideX * Math.cos(car.yaw) - car.sideZ * Math.sin(car.yaw) };
          // Approach the line under braking and keep the brakes applied at rest.
          const holding = stop <= 1.6 && (physics.near(car) || physics.hasVehicle(id));
          const live = holding ? physics.drive(id, registration, { throttle: 0, steer: 0, brake: 1 })
            : physics.guide(id, registration, { ...goal, speed: Math.min(target, Math.sqrt(5 * (path.length - distance))) });
          if (live) {
            footprints[index] = trafficFootprint(car, index);
            junctionIndex = undefined;
            continue;
          }
        }
        const speed = Math.min(
          towards(car.speed, target, (target > car.speed ? acceleration : emergency ? 7.4 : braking) * trafficQuantum),
          stop / trafficQuantum,
        );
        const advanced = Math.max(0, distance + speed * trafficQuantum);
        const nextDistance = path.endsAtBoundary ? Math.min(advanced, path.length) : advanced % path.length;
        const lane = routePose(car, nextDistance);
        const h = trafficQuantum;
        const sideX = car.sideX + (-15 * car.offsetX - 5.8 * car.sideX) * h;
        const sideZ = car.sideZ + (-15 * car.offsetZ - 5.8 * car.sideZ) * h;
        const yawRate = car.yawRate + (-31 * car.offsetYaw - 8.7 * car.yawRate) * h;
        const offsetX = clamp(car.offsetX + sideX * h, -2, 2);
        const offsetZ = clamp(car.offsetZ + sideZ * h, -2, 2);
        const offsetYaw = clamp(car.offsetYaw + yawRate * h, -0.7, 0.7);
        const pose = { x: lane.x + offsetX, z: lane.z + offsetZ, yaw: lane.yaw + offsetYaw };
        car.pitchRate += (-93 * car.pitch - 14 * car.pitchRate) * h;
        car.rollRate += (-72 * car.roll - 12 * car.rollRate) * h;
        car.pitch = clamp(car.pitch + car.pitchRate * h, -0.25, 0.25);
        car.roll = clamp(car.roll + car.rollRate * h, -0.25, 0.25);
        const diverged = Math.abs(offsetX) + Math.abs(offsetZ) + Math.abs(offsetYaw) > 1e-6;
        if (!isClear(pose) || (diverged && vehicleFootprint(pose).some((disc) => terrainBlocked(disc.x, disc.z, disc.radius)))) {
          const hit = overlapContact(vehicleFootprint(pose), nearby, body, footprints[index]);
          waits[index] = { reason: hit ? 'contact' : 'terrain', blocker: (hit?.other as DrivingObstacle | undefined)?.trafficId };
          if (hit?.other.body) {
            const other = hit.other.body;
            const impulse = contactImpulse({
              ...car, velocityX: Math.sin(car.laneYaw) * speed + sideX,
              velocityZ: Math.cos(car.laneYaw) * speed + sideZ, yawRate,
              inverseMass: body.inverseMass, inverseInertia: body.inverseInertia,
            }, other, hit.point, hit.normal, Math.min(body.restitution, other.restitution), 0.30);
            if (impulse) {
              Object.assign(car, { speed, sideX, sideZ, yawRate });
              body.applyImpulse(impulse.x, impulse.z, hit.point.x, hit.point.z, impulse.incoming);
              other.applyImpulse(-impulse.x, -impulse.z, hit.point.x, hit.point.z, impulse.incoming);
              continue;
            }
          }
          car.speed = 0;
          car.sideX *= -0.14;
          car.sideZ *= -0.14;
          car.yawRate *= -0.14;
          continue;
        }
        if (path.endsAtBoundary && nextDistance === path.length) {
          Object.assign(car, lane, rest, { distance: path.length, speed: 0, active: false, returnAt: elapsed + 2, laneYaw: lane.yaw });
          footprints[index] = [];
          junctionIndex = undefined;
          continue;
        }
        Object.assign(car, pose, { distance: nextDistance, speed, laneYaw: lane.yaw, sideX, sideZ, yawRate, offsetX, offsetZ, offsetYaw });
        footprints[index] = trafficFootprint(pose, index);
        junctionIndex = undefined;
      }
    }
  }

  function syncPhysical() {
    if (!physics) return;
    cachedObstacles = undefined;
    cars.forEach((car, index) => {
      const frame = physics.frame(trafficId(index));
      if (!frame || !car.active || claimed.has(index)) return;
      car.distance = projectingDistance({ length: car.path.length, at: distance => routePose(car, distance) }, car.distance, frame.position);
      const lane = routePose(car, car.distance);
      Object.assign(car, { x: frame.position.x, z: frame.position.z, yaw: frame.yaw, laneYaw: lane.yaw,
        speed: frame.speed, sideX: frame.velocity.x - Math.sin(frame.yaw) * frame.speed,
        sideZ: frame.velocity.z - Math.cos(frame.yaw) * frame.speed, yawRate: frame.spin.y,
        offsetX: frame.position.x - lane.x, offsetZ: frame.position.z - lane.z, offsetYaw: angle(frame.yaw - lane.yaw),
        pitch: cRotation(frame.rotation.x), roll: cRotation(frame.rotation.z) });
      footprints[index] = trafficFootprint(car, index);
    });
    parkedPoses.forEach((pose, index) => {
      if (claimedParking.has(index)) return;
      const frame = physics.frame(parkedId(index));
      if (!frame) return;
      Object.assign(pose, { x: frame.position.x, z: frame.position.z, yaw: frame.yaw });
      parkedFootprints[index] = parkedFootprint(index);
    });
    parkedFlat = parkedFootprints.flat();
  }

  const cRotation = (x: number) => clamp(2 * x, -0.3, 0.3);

  function vehicleState(index: number) {
    const { x, z, yaw, pitch, roll, speed, active, steeringSide, model } = cars[index];
    const { passing, distance } = cars[index];
    const signal = passing && distance <= passing.start + passApproach ? 1 :
      passing && distance >= passing.start + passReturn ? -1 : 0;
    return { x, z, yaw, pitch, roll, speed, steeringSide, model, signal, active: active && !claimed.has(index),
      ...(physics ? { physical: physics.frame(trafficId(index)) } : {}) };
  }
  function restoreClaims(indices: readonly number[]) {
    cachedObstacles = undefined;
    const next = new Set(indices);
    for (const index of claimed) {
      if (next.has(index)) continue;
      const car = cars[index], pose = car.path.at(car.distance);
      Object.assign(car, pose, rest, { speed: 0, laneYaw: pose.yaw, active: true });
      footprints[index] = trafficFootprint(car, index);
    }
    claimed.clear();
    for (const index of indices) {
      if (!cars[index]) continue;
      cars[index].active = false;
      claimed.add(index);
      footprints[index] = [];
    }
  }
  function claim(index: number) {
    if (!cars[index] || !canTakeTrafficCar(vehicleState(index))) return false;
    cachedObstacles = undefined;
    cars[index].active = false;
    claimed.add(index);
    footprints[index] = [];
    return true;
  }
  function claimParked(index: number) {
    if (!parkedPoses[index] || claimedParking.has(index)) return false;
    cachedObstacles = undefined;
    claimedParking.add(index);
    parkedFootprints[index] = [];
    parkedFlat = parkedFootprints.flat();
    return true;
  }
  function restoreParkingClaims(indices: readonly number[]) {
    cachedObstacles = undefined;
    for (const index of claimedParking) parkedContacts[index].reset(parked[index]);
    claimedParking.clear();
    for (const index of indices) if (parkedPoses[index]) claimedParking.add(index);
    parkedPoses.forEach((_, index) => { parkedFootprints[index] = parkedFootprint(index); });
    parkedFlat = parkedFootprints.flat();
  }

  return {
    step,
    inspect: () => cars.map(({ active, distance, speed }, index) => {
      const id = trafficId(index);
      const wait: TrafficWait | undefined = waits[index] ?? (active && Math.abs(speed) < .05 && physics?.hasVehicle(id)
        ? { reason: 'physical' } : undefined);
      return { id, distance, speed, wait };
    }),
    reseat,
    syncPhysical,
    isGreen: (phase: 0 | 1) => junctionGreen(elapsed, phase),
    isWalkGreen: (phase: 0 | 1, crossingSeconds: number) => junctionWalkGreen(elapsed, phase, crossingSeconds),
    aspect: (phase: 0 | 1) => junctionSignal(elapsed, phase),
    states: () => cars.map((_, index) => vehicleState(index)),
    claim,
    restoreClaims,
    claimParked,
    restoreParkingClaims,
    parkedStates: () => parkedPoses.map((pose, index) => ({
      ...pose, active: !claimedParking.has(index), speed: parkedContacts[index].longitudinalRecoil(),
      ...(physics ? { physical: physics.frame(parkedId(index)) } : {}),
    })),
    obstacles: () => cachedObstacles ??= [...footprints.flat(), ...parkedFlat],
  };
}
