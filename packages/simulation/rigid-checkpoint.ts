import type { Quaternion, Vector3 } from './rigid-world';
import type { CityRigidFrame } from './city-rigid-physics';
import { bailoutDuration, type BailoutPose } from './bailout';

export interface RigidCheckpoint {
  y: number;
  orientation: Quaternion;
  velocity: Vector3;
  angularVelocity: Vector3;
  steering: number;
}

export interface RigidWalkerCheckpoint extends RigidCheckpoint {
  mode: 'standing' | 'falling' | 'rising';
  age: number;
  bailout?: BailoutPose;
}

export interface RigidVehicleCheckpoint {
  x: number;
  z: number;
  yaw: number;
  rigid: RigidCheckpoint;
}

const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const number = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

function vector(value: unknown, limit: number) {
  const data = record(value);
  if (!data || !number(data.x, limit) || !number(data.y, limit) || !number(data.z, limit)) return undefined;
  const { x, y, z } = data;
  return Math.hypot(x, y, z) <= limit ? { x, y, z } : undefined;
}

export function readRigidCheckpoint(value: unknown): RigidCheckpoint | undefined {
  const data = record(value);
  if (!data || !number(data.y, 4010) || !number(data.steering, 0.65)) return undefined;
  const orientation = record(data.orientation), velocity = vector(data.velocity, 145), angularVelocity = vector(data.angularVelocity, 75);
  if (!orientation || !number(orientation.x, 1.001) || !number(orientation.y, 1.001) ||
      !number(orientation.z, 1.001) || !number(orientation.w, 1.001) || !velocity || !angularVelocity) return undefined;
  const { x, y, z, w } = orientation;
  if (Math.abs(Math.hypot(x, y, z, w) - 1) > 0.002) return undefined;
  return { y: data.y, orientation: { x, y, z, w }, velocity, angularVelocity, steering: data.steering };
}

export function readRigidWalker(value: unknown): RigidWalkerCheckpoint | undefined {
  const body = readRigidCheckpoint(value), data = record(value);
  if (!data || !body || (data.mode !== 'standing' && data.mode !== 'falling' && data.mode !== 'rising') ||
      !number(data.age, 120) || data.age < 0) return undefined;
  let bailout: BailoutPose | undefined;
  if (data.bailout !== undefined) {
    const departure = record(data.bailout);
    if (!departure || !number(departure.age, bailoutDuration) || departure.age < 0 ||
        (departure.side !== -1 && departure.side !== 1)) return undefined;
    bailout = { age: departure.age, side: departure.side };
  }
  return { ...body, mode: data.mode, age: data.age, ...(bailout ? { bailout } : {}) };
}

export function readRigidVehicle(value: unknown): RigidVehicleCheckpoint | undefined {
  const data = record(value), rigid = readRigidCheckpoint(data?.rigid);
  if (!rigid || !data || !number(data.x, 1e6) || !number(data.z, 1e6) || !number(data.yaw, Math.PI)) return undefined;
  return { x: data.x, z: data.z, yaw: data.yaw, rigid };
}

export function rigidVehicleCheckpoint(frame: NonNullable<CityRigidFrame>): RigidVehicleCheckpoint {
  return { x: frame.position.x, z: frame.position.z, yaw: frame.yaw,
    rigid: { y: frame.position.y, orientation: { ...frame.rotation }, velocity: { ...frame.velocity },
      angularVelocity: { ...frame.spin }, steering: frame.steering } };
}
