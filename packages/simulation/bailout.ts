/** Scoped pose input for the seat release and controlled flight before the first impact. */
export interface BailoutPose {
  age: number;
  side: -1 | 1;
  source?: 'aircraft' | 'road';
  pitch?: number;
  bank?: number;
}

export const bailoutDuration = .66;

const limit = (input: number) => Math.max(-1, Math.min(1, input));
export function advanceBailout(pose: BailoutPose, dt: number, pitch: number, bank: number): BailoutPose {
  const control = pose.source !== 'road' && pose.age > .22;
  const relax = 1 - Math.exp(-4.3 * dt);
  return { ...pose, age: Math.min(bailoutDuration, pose.age + dt),
    pitch: (pose.pitch ?? 0) * (1 - relax) + (control ? limit(pitch) : 0) * relax,
    bank: (pose.bank ?? 0) * (1 - relax) + (control ? limit(bank) : 0) * relax };
}

/** Relative segment rotations around anatomical axes, in radians. */
export function bailoutJoint(name: string, pose: BailoutPose): readonly [number, number, number] {
  const t = Math.min(1, Math.max(0, pose.age / .53));
  const open = t * t * (3 - 2 * t);
  const swing = Math.sin(pose.age * 10.8);
  const pitch = pose.pitch ?? 0, bank = pose.bank ?? 0;
  if (name === 'pelvis') return [open * (pose.source === 'road' ? .44 : .13 + .37 * pitch), 0, -.30 * bank];
  if (name === 'torso') return [open * (.32 + .045 * swing - .29 * pitch), 0, .16 * bank];
  if (name === 'head') return [(-.18 + .09 * pitch) * open, 0, 0];
  const side = name.endsWith('L') ? 1 : -1;
  const outward = side === pose.side;
  const flutter = side * swing;
  switch (name.slice(0, -1)) {
    case 'arm': return [open * (outward ? -.23 + .14 * flutter : .20 + .18 * flutter),
      open * side * .13, open * side * ((outward ? .92 + .10 * flutter : .61 + .10 * flutter) + side * .18 * bank)];
    case 'forearm': return [-open * ((outward ? .82 : .47) + .18 * flutter), 0, 0];
    case 'thigh': return [open * ((outward ? -.55 : -.18) + .12 * flutter - .24 * pitch), 0, 0];
    case 'shin': return [open * ((outward ? .36 : .86) - .13 * flutter), 0, 0];
    case 'foot': return [open * (.14 + .06 * flutter), 0, 0];
    default: return [0, 0, 0];
  }
}
