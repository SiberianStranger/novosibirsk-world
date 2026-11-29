import type { DrivePose } from './driving';
import { sedan } from './car-ground';
import { streetLevels } from '../world/street-levels';

export interface TrafficCarFrame extends DrivePose {
  speed: number;
  active: boolean;
}

export const trafficBodyBase = streetLevels.road;
export const trafficShellBevel = sedan.shellBevel;
export const trafficShellHalfWidth = 0.87;
export const trafficAxles = [1.38, -1.44] as const;
export const trafficWheelRadius = 0.31;
export const trafficHalfTrack = 0.81;
export const trafficCabinBevel = 0.035;
export const trafficRoofBevel = 0.026;
export const trafficBodyShell: [number, number][] = [
  [-2.23, 0.4], [-2.2, 0.75], [-1.9, 0.87], [-1.24, 0.91], [1.23, 0.94], [1.9, 0.85], [2.2, 0.7], [2.2, 0.41],
];
export const trafficBodyCabin: [number, number][] = [
  [-1.57, 0.88], [-0.91, 1.37], [-0.64, 1.44], [0.53, 1.44], [0.74, 1.36], [1.18, 0.91],
];
export const trafficBodyRoof: [number, number][] = [
  [-0.83, 1.395], [-0.62, 1.468], [0.52, 1.468], [0.68, 1.405],
];

export function trafficBodyScale(index: number): [number, number, number] {
  const variant = index % 3;
  return [1 + variant * 0.035, 0.94 + variant * 0.065, 0.88 + variant * 0.095];
}

export function toTrafficLocal(pose: DrivePose, x: number, z: number) {
  const dx = x - pose.x, dz = z - pose.z;
  const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

export function fromTrafficLocal(pose: DrivePose, x: number, z: number) {
  const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
  return { x: pose.x + x * cos + z * sin, z: pose.z - x * sin + z * cos };
}

function topAt(profile: [number, number][], low: number, high: number) {
  let top = 0;
  for (let i = 1; i < profile.length; i++) {
    const [z0, h0] = profile[i - 1], [z1, h1] = profile[i];
    if (z1 <= z0 || high < z0 || low > z1) continue;
    const a = Math.max(low, z0), b = Math.min(high, z1);
    top = Math.max(top, h0 + (h1 - h0) * (a - z0) / (z1 - z0), h0 + (h1 - h0) * (b - z0) / (z1 - z0));
  }
  return top;
}

/** World height of the solid body under the character's horizontal capsule. */
export function trafficBodyTop(pose: DrivePose, index: number, x: number, z: number, radius: number) {
  if (Math.abs(x - pose.x) > 3.1 || Math.abs(z - pose.z) > 3.1) return 0;
  const p = toTrafficLocal(pose, x, z);
  const [sx, sy, sz] = trafficBodyScale(index);
  const low = (p.z - radius) / sz, high = (p.z + radius) / sz;
  const bevelTop = (profile: [number, number][], halfWidth: number, bevel: number) => {
    if (Math.abs(p.x) > (halfWidth + bevel) * sx + radius) return 0;
    const height = topAt(profile, low - bevel, high + bevel);
    return height ? height + bevel : 0;
  };
  const top = Math.max(bevelTop(trafficBodyShell, trafficShellHalfWidth - trafficShellBevel, trafficShellBevel),
    bevelTop(trafficBodyCabin, 0.695, trafficCabinBevel), bevelTop(trafficBodyRoof, 0.685, trafficRoofBevel));
  return top ? trafficBodyBase + top * sy : 0;
}

export function trafficDeck(pose: DrivePose, index: number, x: number, z: number) {
  const p = toTrafficLocal(pose, x, z);
  const [sx, sy, sz] = trafficBodyScale(index);
  const along = p.z / sz;
  if (Math.abs(p.x) > 0.66 * sx) return null;
  if (along >= -0.60 && along <= 0.50) return { deck: 'roof' as const, height: trafficBodyBase + (1.468 + trafficRoofBevel) * sy };
  if (along >= 1.25 && along <= 2.02)
    return { deck: 'bonnet' as const, height: trafficBodyBase + (topAt(trafficBodyShell, along, along) + trafficShellBevel) * sy };
  return null;
}
