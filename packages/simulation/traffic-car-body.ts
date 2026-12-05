import type { SteeringSide } from './car-takeover';
import type { DrivePose, DrivingFrame } from './driving';
import type { CityRigidFrame } from './city-rigid-physics';
import type { Quaternion } from './rigid-world';
import { sedan } from './car-ground';
import { starterCar } from './car-physics';
import { streetLevels } from '../world/street-levels';
import { vazModelAt, vazProfiles, type VazModel } from './vaz-profiles';

export { vazModelAt } from './vaz-profiles';

export interface TrafficCarFrame extends DrivePose {
  speed: number;
  active: boolean;
  steeringSide?: SteeringSide;
  physical?: CityRigidFrame;
  model?: VazModel;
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

// Heights sampled from the converted VAZ panels in axle-centred metres.
export const starterShell: [number, number][] = [
  [-2.22, .38], [-2.18, .78], [-2.1, .825], [-1.5, .90], [.9, .931], [1.6, .866], [1.70, .839], [1.73, .76], [1.79, .42],
];
export const starterCabin: [number, number][] = [
  [-1.54, .90], [-1.2, 1.28], [-.9, 1.34], [.3, 1.36], [.60, 1.11], [.79, .91],
];
export const starterRoof: [number, number][] = [
  [-1.19, 1.29], [-.9, 1.36], [-.3, 1.401], [0, 1.396], [.30, 1.374], [.4, 1.31],
];
export const starterCabinWidth = 1.36, starterRoofWidth = 1.15, starterUpperBevel = 0.035;

const hatchHood: [number, number][] = [[.91, .943], [1.1, .896], [1.4, .873], [1.5, .85], [1.8, .759], [1.92, .697]];
const hatchRoof: [number, number][] = [[-.92, 1.388], [-.3, 1.399], [0, 1.394], [.30, 1.37], [.43, 1.30]];

function panelAt(x: number, z: number, model: number) {
  const hatch = model !== 0;
  if (Math.abs(x) <= .55 && z >= -.86 && z <= (hatch ? .43 : .37)) {
    const top = topAt(hatch ? hatchRoof : starterRoof, z, z) + (hatch ? 0 : starterUpperBevel);
    return { deck: 'roof' as const, height: top - x * x * (hatch ? .08 : .14) };
  }
  if (Math.abs(x) <= .66 && z >= 1.03 && z <= (hatch ? 1.91 : 1.71)) {
    const top = model === 2 ? .945 - .178 * (z - .88) : topAt(hatch ? hatchHood : starterShell, z, z);
    return { deck: 'bonnet' as const, height: top - x * x * .036 };
  }
  return null;
}

export type RideCarFrame = TrafficCarFrame | (DrivingFrame & { active: boolean });
export type VehicleDeck = 'bonnet' | 'roof';

export function trafficBodyScale(index: number): [number, number, number] {
  return vazModelAt(index) ? [.956, .937, .94] : [.924, .96, .91];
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

function physicalHeight(centerY: number, q: Quaternion, x: number, y: number, z: number, centerHeight: number) {
  const offsetY = y - centerHeight;
  return centerY + 2 * (q.x * q.y + q.w * q.z) * x +
    (1 - 2 * (q.x * q.x + q.z * q.z)) * offsetY + 2 * (q.y * q.z - q.w * q.x) * z;
}

function starterHeight(pose: DrivingFrame, x: number, y: number, z: number) {
  if (pose.physical) return physicalHeight(pose.physical.position.y, pose.physical.rotation, x, y, z, pose.physical.centerHeight);
  const pivot = pose.model === undefined ? starterCar.centreHeight : vazProfiles[pose.model].centerHeight;
  if (pose.rigid) return physicalHeight(pose.rigid.y, pose.rigid.orientation, x, y, z, pivot);
  const { groundHeight, bodyHeave, bodyPitch, bodyRoll } = pose.telemetry;
  return groundHeight + bodyHeave + pivot + ((y - pivot) * Math.cos(bodyRoll) + x * Math.sin(bodyRoll)) *
    Math.cos(bodyPitch) - z * Math.sin(bodyPitch);
}

function starterBodyTop(pose: DrivingFrame, x: number, z: number, radius: number) {
  const p = toTrafficLocal(pose, x, z);
  if (Math.abs(p.x) > sedan.bodyHalfWidth + radius || Math.abs(p.z) > sedan.bodyHalfLength + radius) return 0;
  const top = (profile: [number, number][], width: number, bevel: number) => {
    if (Math.abs(p.x) > width / 2 + bevel + radius) return 0;
    const height = topAt(profile, p.z - radius - bevel, p.z + radius + bevel);
    return height ? height + bevel : 0;
  };
  const hood = top(starterShell, sedan.bodyHalfWidth * 2, radius + Math.abs(p.x) >= 0.48 ? sedan.shellBevel : 0);
  const roof = top(starterRoof, starterRoofWidth, starterUpperBevel);
  const cabin = top(starterCabin, starterCabinWidth, starterUpperBevel);
  return starterHeight(pose, p.x, Math.max(hood, roof, cabin, Math.abs(p.z) + radius >= 2.1 ? 0.80 : 0), p.z);
}

export function starterDeck(pose: DrivingFrame, x: number, z: number) {
  const p = toTrafficLocal(pose, x, z);
  const index = /^ambient:(\d+)$/.exec(pose.vehicleId);
  const panel = panelAt(p.x, p.z, pose.model ?? (index ? vazModelAt(Number(index[1])) : 0));
  return panel && { ...panel, height: starterHeight(pose, p.x, panel.height, p.z) };
}

export function rideBodyTop(pose: RideCarFrame, index: number, x: number, z: number, radius: number) {
  const top = 'telemetry' in pose ? starterBodyTop(pose, x, z, radius) : trafficBodyTop(pose, index, x, z, radius);
  return top || undefined;
}

export function rideDeck(pose: RideCarFrame, index: number, x: number, z: number) {
  return 'telemetry' in pose ? starterDeck(pose, x, z) : trafficDeck(pose, index, x, z);
}

/** World height of the solid body under the character's horizontal capsule. */
export function trafficBodyTop(pose: DrivePose & { physical?: CityRigidFrame }, index: number, x: number, z: number, radius: number) {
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
  return top ? (pose.physical ? physicalHeight(pose.physical.position.y, pose.physical.rotation, p.x, top * sy, p.z, pose.physical.centerHeight)
    : trafficBodyBase + top * sy) : 0;
}

export function trafficDeck(pose: DrivePose & { physical?: CityRigidFrame }, index: number, x: number, z: number) {
  const p = toTrafficLocal(pose, x, z);
  const panel = panelAt(p.x, p.z, vazModelAt(index));
  return panel && { ...panel, height: pose.physical
    ? physicalHeight(pose.physical.position.y, pose.physical.rotation, p.x, panel.height, p.z, pose.physical.centerHeight)
    : trafficBodyBase + panel.height };
}
