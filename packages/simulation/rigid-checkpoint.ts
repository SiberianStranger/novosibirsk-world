import type { Quaternion, Vector3 } from './rigid-world';

export interface RigidCheckpoint {
  y: number;
  orientation: Quaternion;
  velocity: Vector3;
  angularVelocity: Vector3;
  steering: number;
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
  if (!data || !number(data.y, 1500) || !number(data.steering, 0.65)) return undefined;
  const orientation = record(data.orientation), velocity = vector(data.velocity, 145), angularVelocity = vector(data.angularVelocity, 75);
  if (!orientation || !number(orientation.x, 1.001) || !number(orientation.y, 1.001) ||
      !number(orientation.z, 1.001) || !number(orientation.w, 1.001) || !velocity || !angularVelocity) return undefined;
  const { x, y, z, w } = orientation;
  if (Math.abs(Math.hypot(x, y, z, w) - 1) > 0.002) return undefined;
  return { y: data.y, orientation: { x, y, z, w }, velocity, angularVelocity, steering: data.steering };
}
