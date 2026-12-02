import type { Vector3 } from './rigid-world';
export type Mantle = { start: Vector3; edge: Vector3; landing: Vector3; inward: Vector3; time: number };
export const mantleDuration = 1.52;
export function phase(t:number, a:number,b:number) {
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)));return u*u*(3-2*u);
}
