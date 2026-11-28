import type { StreetMap } from '../world/area';

export const CAMERA_DISTANCE = { min: 1.5, initial: 4.25, max: 12 };
export const SPRINT_DURATION = 15;
export const SPRINT_RECOVERY = 10;
export const JUMP_DURATION = 0.72;
const SPRINT_SPEED = 6.7;
const JUMP_APEX = 0.64;

export interface Walker {
  x: number;
  z: number;
  yaw: number;
  cameraYaw: number;
  cameraPitch: number;
  cameraDistance: number;
  jumpElapsed: number;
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
export function jumpHeight(p: Pick<Walker, 'jumpElapsed'>): number {
  const phase = p.jumpElapsed / JUMP_DURATION;
  return 4 * JUMP_APEX * phase * (1 - phase);
}

export function step(p: Walker, input: Motion, map: StreetMap, dt: number): number {
  p.tick++;
  p.cameraYaw = angle(p.cameraYaw - input.turn * dt * 1.7);
  if (p.jumpElapsed > 0 || input.jump) {
    p.jumpElapsed += dt;
    if (p.jumpElapsed >= JUMP_DURATION) p.jumpElapsed = 0;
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
  const mag = Math.hypot(input.side, input.forward);
  if (mag < 0.025) return 0;
  const speed = sprinting ? SPRINT_SPEED : input.run ? 4.2 : 1.52;
  const f = input.forward / Math.max(1, mag),
    s = input.side / Math.max(1, mag);
  const dx = (Math.sin(p.cameraYaw) * f - Math.cos(p.cameraYaw) * s) * speed * dt;
  const dz = (Math.cos(p.cameraYaw) * f + Math.sin(p.cameraYaw) * s) * speed * dt;
  const ox = p.x,
    oz = p.z;
  const segments = Math.ceil(Math.hypot(dx, dz) / 0.12);
  const sx = dx / segments,
    sz = dz / segments;
  for (let segment = 0; segment < segments; segment++) {
    if (map.open(p.x + sx, p.z)) p.x += sx;
    if (map.open(p.x, p.z + sz)) p.z += sz;
  }
  const distance = Math.hypot(p.x - ox, p.z - oz);
  if (distance > 0.0001)
    p.yaw = angle(p.yaw + angle(Math.atan2(p.x - ox, p.z - oz) - p.yaw) * Math.min(1, dt * 15));
  return distance / dt;
}
