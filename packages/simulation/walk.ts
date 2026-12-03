import type { StreetMap } from '../world/area';
import type { VehicleDeck } from './traffic-car-body';

export const CAMERA_DISTANCE = { min: 1.5, initial: 4.25, max: 12 };
export const SPRINT_DURATION = 15;
export const SPRINT_RECOVERY = 10;
export const JUMP_DURATION = 0.72;
export const WALK_SPEED = 1.52;
export const RUN_SPEED = 4.2;
export const SPRINT_SPEED = 7.4;
export const JUMP_APEX = 1.06;
const stepHeight = 0.24;
const jumpCurvature = 4 * JUMP_APEX / JUMP_DURATION ** 2;
export const SPRINT_TAPER = 0.45;

export interface Walker {
  squatting?: boolean;
  rigidFeet?: number;
  rigidWalker?: import('./rigid-checkpoint').RigidWalkerCheckpoint;
  x: number;
  z: number;
  velocityX: number;
  velocityZ: number;
  yaw: number;
  cameraYaw: number;
  cameraPitch: number;
  cameraDistance: number;
  jumpElapsed: number;
  jumpOrigin?: number;
  flightBase?: number;
  dropping?: true;
  vehicleRide?: { index: number; deck: VehicleDeck; height: number; vehicleId?: string };
  sprintRemaining: number;
  sprintRecovery: number;
  tick: number;
}
export interface Motion {
  side: number;
  forward: number;
  turn: number;
  run: boolean;
  // Actions are requests for one simulation tick, even when the key stays held.
  sprint?: boolean;
  unlimitedSprint?: boolean;
  jump?: boolean;
  squat?: boolean;
}
export function spawnWalker(map: StreetMap): Walker {
  const { position, headingDeg } = map.data.spawn;
  const yaw = Math.PI - (headingDeg * Math.PI) / 180;
  return {
    x: position[0],
    z: position[1],
    velocityX: 0,
    velocityZ: 0,
    yaw,
    cameraYaw: yaw,
    cameraPitch: 0.12,
    cameraDistance: CAMERA_DISTANCE.initial,
    jumpElapsed: 0,
    sprintRemaining: 0,
    sprintRecovery: 0,
    tick: 0,
  };
}
export function angle(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
type Flight = Pick<Walker, 'jumpElapsed' | 'jumpOrigin' | 'dropping' | 'flightBase'>;

export function jumpLimit(origin = 0, dropping = false): number {
  const travel = origin / jumpCurvature;
  if (dropping) return Math.sqrt(Math.max(0, travel));
  return JUMP_DURATION / 2 + Math.sqrt(Math.max(0, (JUMP_DURATION / 2) ** 2 + travel));
}

export function jumpHeight(p: Flight): number {
  return Math.max(0, flightOffset(p));
}

function flightOffset(p: Flight): number {
  const time = p.jumpElapsed;
  return (p.jumpOrigin ?? 0) + jumpCurvature * time * ((p.dropping ? 0 : JUMP_DURATION) - time);
}

export function walkerVerticalSpeed(p: Flight) {
  return p.jumpElapsed > 0 ? jumpCurvature * ((p.dropping ? 0 : JUMP_DURATION) - 2 * p.jumpElapsed) : 0;
}

export function walkerFeetHeight(p: Flight & Pick<Walker, 'vehicleRide' | 'rigidFeet'>, elevation: number) {
  if (p.vehicleRide) return p.vehicleRide.height;
  if (p.rigidFeet !== undefined) return p.rigidFeet;
  return p.flightBase === undefined ? elevation + jumpHeight(p) : p.flightBase + flightOffset(p);
}

export function walkerFlightTime(p: Flight, elevation: number) {
  return jumpLimit((p.jumpOrigin ?? 0) + (p.flightBase === undefined ? 0 : p.flightBase - elevation), p.dropping);
}

export function clearFlight(p: Walker) {
  p.jumpElapsed = 0;
  delete p.jumpOrigin;
  delete p.flightBase;
  delete p.dropping;
}

export function advanceWalker(p: Walker, input: Motion, dt: number) {
  p.tick++;
  p.cameraYaw = angle(p.cameraYaw - input.turn * dt * 1.7);
  if (p.jumpElapsed > 0 || input.jump) {
    p.jumpElapsed += dt;
    if (p.flightBase === undefined && p.jumpElapsed >= jumpLimit(p.jumpOrigin, p.dropping)) clearFlight(p);
  }
  if (input.unlimitedSprint) {
    p.sprintRemaining = SPRINT_DURATION;
    p.sprintRecovery = 0;
    return;
  }
  if (input.sprint && p.sprintRemaining === 0 && p.sprintRecovery === 0)
    p.sprintRemaining = SPRINT_DURATION;
  const sprinting = p.sprintRemaining > 0;
  if (sprinting) {
    p.sprintRemaining = Math.max(0, p.sprintRemaining - dt);
    if (p.sprintRemaining < 1e-9) {
      p.sprintRemaining = 0;
      p.sprintRecovery = SPRINT_RECOVERY;
    }
  } else {
    p.sprintRecovery = Math.max(0, p.sprintRecovery - dt);
    if (p.sprintRecovery < 1e-9) p.sprintRecovery = 0;
  }
}

type WalkMap = Pick<StreetMap, 'open'> & Partial<Pick<StreetMap, 'elevation' | 'walkingOpen'>>;

export function step(p: Walker, input: Motion, map: WalkMap, dt: number): number {
  const startGround = map.elevation?.(p.x, p.z) ?? 0;
  const firstFeet = walkerFeetHeight(p, startGround);
  if (map.elevation && p.flightBase === undefined && (p.jumpElapsed > 0 || input.jump)) p.flightBase = startGround;
  advanceWalker(p, input, dt);
  const mag = Math.hypot(input.side, input.forward);
  const baseSpeed = input.run ? RUN_SPEED : WALK_SPEED;
  const burst = Math.min(1, p.sprintRemaining / SPRINT_TAPER);
  const speed = baseSpeed + (SPRINT_SPEED - baseSpeed) * burst;
  const strength = mag < 0.025 ? 0 : speed / Math.max(1, mag);
  const sin = Math.sin(p.cameraYaw), cos = Math.cos(p.cameraYaw);
  const vx = (sin * input.forward - cos * input.side) * strength;
  const vz = (cos * input.forward + sin * input.side) * strength;
  const difference = Math.hypot(vx - p.velocityX, vz - p.velocityZ);
  const braking = Math.hypot(vx, vz) < Math.hypot(p.velocityX, p.velocityZ);
  const acceleration = p.jumpElapsed > 0 ? (braking ? 2 : 4) : (braking ? 20 : 15);
  const blend = difference > 0 ? Math.min(1, acceleration * dt / difference) : 1;
  p.velocityX += (vx - p.velocityX) * blend;
  p.velocityZ += (vz - p.velocityZ) * blend;
  const dx = p.velocityX * dt, dz = p.velocityZ * dt;
  const ox = p.x,
    oz = p.z;
  const segments = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12));
  const sx = dx / segments,
    sz = dz / segments;
  const targetFeet = walkerFeetHeight(p, startGround);
  const open = (x: number, z: number) => {
    if (!map.walkingOpen) return map.open(x, z);
    const limit = p.jumpElapsed > 0 ? Math.max(firstFeet, targetFeet) : (map.elevation?.(p.x, p.z) ?? 0) + stepHeight;
    return map.walkingOpen(x, z, limit);
  };
  for (let segment = 0; segment < segments; segment++) {
    if (sx !== 0) {
      if (open(p.x + sx, p.z)) p.x += sx;
      else p.velocityX = 0;
    }
    if (sz !== 0) {
      if (open(p.x, p.z + sz)) p.z += sz;
      else p.velocityZ = 0;
    }
  }
  if (map.elevation) {
    const ground = map.elevation(p.x, p.z);
    if (p.jumpElapsed > 0 && targetFeet <= ground + 1e-6) clearFlight(p);
    else if (p.jumpElapsed === 0 && startGround - ground > stepHeight) {
      p.flightBase = startGround;
      p.jumpElapsed = 1e-8;
      p.dropping = true;
    }
  }
  const distance = Math.hypot(p.x - ox, p.z - oz);
  if (distance > 0.0001)
    p.yaw = angle(p.yaw + angle(Math.atan2(p.x - ox, p.z - oz) - p.yaw) * (1 - Math.exp(-14 * dt)));
  return distance / dt;
}
