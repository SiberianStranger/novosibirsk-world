import type { StreetMap } from '../world/area';

export const CAMERA_DISTANCE = { min: 1.5, initial: 4.25, max: 12 };
export const SPRINT_DURATION = 15;
export const SPRINT_RECOVERY = 10;
export const JUMP_DURATION = 0.72;
export const WALK_SPEED = 1.52;
export const RUN_SPEED = 4.2;
export const SPRINT_SPEED = 7.4;
export const JUMP_APEX = 1.06;
export const WALK_RENDER_BASE = 0.09;
const jumpCurvature = 4 * JUMP_APEX / JUMP_DURATION ** 2;
const SPRINT_TAPER = 0.45;

export interface Walker {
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
  dropping?: true;
  vehicleRide?: { index: number; deck: 'bonnet' | 'roof'; height: number };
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
  jump?: boolean;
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
type Flight = Pick<Walker, 'jumpElapsed' | 'jumpOrigin' | 'dropping'>;

export function jumpLimit(origin = 0, dropping = false): number {
  const travel = origin / jumpCurvature;
  if (dropping) return Math.sqrt(travel);
  return JUMP_DURATION / 2 + Math.sqrt((JUMP_DURATION / 2) ** 2 + travel);
}

export function jumpHeight(p: Flight): number {
  const time = p.jumpElapsed;
  return Math.max(0, (p.jumpOrigin ?? 0) + jumpCurvature * time * ((p.dropping ? 0 : JUMP_DURATION) - time));
}

export function clearFlight(p: Walker) {
  p.jumpElapsed = 0;
  delete p.jumpOrigin;
  delete p.dropping;
}

export function advanceWalker(p: Walker, input: Motion, dt: number) {
  p.tick++;
  p.cameraYaw = angle(p.cameraYaw - input.turn * dt * 1.7);
  if (p.jumpElapsed > 0 || input.jump) {
    p.jumpElapsed += dt;
    if (p.jumpElapsed >= jumpLimit(p.jumpOrigin, p.dropping)) clearFlight(p);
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

export function step(p: Walker, input: Motion, map: Pick<StreetMap, 'open'>, dt: number): number {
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
  if (dx === 0 && dz === 0) return 0;
  const ox = p.x,
    oz = p.z;
  const segments = Math.ceil(Math.hypot(dx, dz) / 0.12);
  const sx = dx / segments,
    sz = dz / segments;
  for (let segment = 0; segment < segments; segment++) {
    if (sx !== 0) {
      if (map.open(p.x + sx, p.z)) p.x += sx;
      else p.velocityX = 0;
    }
    if (sz !== 0) {
      if (map.open(p.x, p.z + sz)) p.z += sz;
      else p.velocityZ = 0;
    }
  }
  const distance = Math.hypot(p.x - ox, p.z - oz);
  if (distance > 0.0001)
    p.yaw = angle(p.yaw + angle(Math.atan2(p.x - ox, p.z - oz) - p.yaw) * (1 - Math.exp(-14 * dt)));
  return distance / dt;
}
