import { angle } from './walk';

export interface HelicopterType {
  id: string;
  length: number;
  rotorRadius: number;
  hubHeight: number;
  tailOffset: number;
  tailRadius: number;
  bodyRadius: number;
  maxSpeed: number;
}
export const mi2: HelicopterType = { id: 'opera-mi2', rotorRadius: 7.28, length: 11.94, hubHeight: 3.75,
  tailOffset:7.15,tailRadius:1.45,bodyRadius:2.2,maxSpeed:55.5 };
export const operaApron = { x: 358, z: -121, yaw: -0.16, width: 21, depth: 23 };

export interface FlightInput {
  cyclicForward: number;
  cyclicRight: number;
  collective: number;
  pedals: number;
}
export const neutralFlight: FlightInput = { cyclicForward: 0, cyclicRight: 0, collective: 0, pedals: 0 };
export interface Airspace {
  ready(x: number, z: number, radius: number): boolean;
  floor(x: number, z: number): number;
  blocked(x: number, z: number, y: number, radius: number): boolean;
  landable(x: number, z: number, radius: number): boolean;
}
export interface AircraftState {
  id: string;
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  velocityX: number; velocityY: number; velocityZ: number;
  rpm: number;
  running: boolean; occupied: boolean; grounded: boolean;
}
export function parkedMi2(y: number): AircraftState {
  return { id: mi2.id, x: operaApron.x, z: operaApron.z, yaw: operaApron.yaw, y,
    velocityX: 0, velocityY: 0, velocityZ: 0, pitch: 0, roll: 0, rpm: 0, running: false, occupied: false, grounded: true };
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const axis = (v: number) => clamp(v, -1, 1);
export function aircraftDoor(s: AircraftState, side = 1) {
  // +Z is the nose, +X is the pilot's left.
  const dx = 2 * side, dz = 1.5, c = Math.cos(s.yaw), a = Math.sin(s.yaw);
  return { x: s.x + c * dx + a * dz, z: s.z - a * dx + c * dz };
}
export function clearAircraft(space: Airspace, s: AircraftState, x: number, y: number, z: number,
    yaw = s.yaw, type: HelicopterType = mi2) {
  const tailX = x - type.tailOffset * Math.sin(yaw), tailZ = z - type.tailOffset * Math.cos(yaw);
  return !space.blocked(x, z, y + .65, type.bodyRadius) &&
    !space.blocked(x, z, y + type.hubHeight - .2, type.rotorRadius) &&
    !space.blocked(tailX, tailZ, y + 2.8, type.tailRadius);
}

/** Assisted cyclic and collective: centred controls arrest drift and hold a hover.
 * The fixed city tick integrates tilt, rotor spin-up, acceleration and velocity. */
export function helicopter(s: AircraftState, space: Airspace, type: HelicopterType = mi2) {
  let landingBlocked = false;
  const clearanceRadius = Math.max(type.rotorRadius,type.tailOffset+type.tailRadius);
  const nearDoor = (x: number, z: number) => {
    const door = aircraftDoor(s);
    return s.grounded && Math.hypot(x - door.x, z - door.z) <= 2;
  };
  function toggleEngine() {
    if (s.occupied && (!s.running || s.grounded)) s.running = !s.running;
  }
  function exit(clear: (x: number, z: number) => boolean) {
    if (!s.grounded || Math.hypot(s.velocityX, s.velocityZ) > .3) return;
    for (const side of [1, -1]) {
      const p = aircraftDoor(s, side);
      if (space.landable(p.x, p.z, .35) && clear(p.x,p.z) && Math.abs(space.floor(p.x,p.z)-s.y)<.5) {
        s.occupied = s.running = false;
        s.velocityX = s.velocityY = s.velocityZ = s.pitch = s.roll = 0;
        return { ...p, yaw: s.yaw };
      }
    }
  }
  function step(dt: number, input: FlightInput) {
    landingBlocked = false;
    s.rpm = clamp(s.rpm + (s.running ? .26 : -.33) * dt, 0, 1);
    if (!s.occupied) return;
    const power = clamp((s.rpm - .78) / .22, 0, 1);
    const lift = axis(input.collective) * power;
    const canTilt = !s.grounded;
    const ease = 1 - Math.exp(-2.5 * dt);
    s.pitch += ((canTilt ? axis(input.cyclicForward) * .42 : 0) - s.pitch) * ease;
    s.roll += ((canTilt ? axis(input.cyclicRight) * .4 : 0) - s.roll) * ease;
    const yaw = angle(s.yaw - (canTilt ? axis(input.pedals) * power * 1.05 * dt : 0));
    const a = Math.sin(yaw), c = Math.cos(yaw);
    const forward = Math.sin(s.pitch) * 13 * power, right = Math.sin(s.roll) * 12 * power;
    const drag = canTilt && Math.abs(input.cyclicForward) + Math.abs(input.cyclicRight) > .01 ? .095 : 1.5;
    const decay = Math.exp(-drag * dt);
    s.velocityX = decay * s.velocityX + (a * forward - c * right) * dt;
    s.velocityZ = decay * s.velocityZ + (c * forward + a * right) * dt;
    const scale = Math.min(1, type.maxSpeed / Math.max(.01, Math.hypot(s.velocityX, s.velocityZ)));
    s.velocityX *= scale;
    s.velocityZ *= scale;
    s.velocityY += ((lift * (lift < 0 ? 5 : 8) - (1 - power) * 7) - s.velocityY) * (1 - Math.exp(-1.7 * dt));
    const x = s.x + s.velocityX * dt, z = s.z + s.velocityZ * dt;
    if (space.ready(x, z, clearanceRadius) &&
        clearAircraft(space, s, x, s.y, z, yaw, type) && space.floor(x,z) <= s.y + .38) {
      s.x = x; s.z = z; s.yaw = yaw;
    } else {
      s.velocityX = s.velocityZ = 0;
    }
    const terrain = space.floor(s.x, s.z);
    const y = clamp(s.y + s.velocityY * dt, terrain, 4000);
    if (clearAircraft(space, s, s.x, y, s.z,s.yaw,type)) s.y = y;
    else {
      landingBlocked = s.velocityY < 0;
      s.velocityY = 0;
    }
    // A failed landing holds the machine clear of water or unavailable support.
    if (s.y <= terrain + 1 && (!space.ready(s.x,s.z,clearanceRadius) || !space.landable(s.x,s.z,1.7))) {
      landingBlocked = true;
      s.y = Math.max(s.y,terrain + 1);
      s.velocityY = Math.max(0,s.velocityY);
    }
    s.grounded = s.y <= terrain + .002;
    if (s.grounded) {
      s.y = terrain;
      s.velocityY = Math.max(0,s.velocityY);
      s.velocityX = s.velocityZ = 0;
    }
  }
  return { state: s, nearDoor, toggleEngine, exit, step, get landingBlocked() { return landingBlocked; } };
}
