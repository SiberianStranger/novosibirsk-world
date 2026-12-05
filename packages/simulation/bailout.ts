/** Time and door side of the only player fall that starts from a vehicle seat. */
export interface BailoutPose {
  age: number;
  side: -1 | 1;
}

export const bailoutDuration = .66;

/** Relative segment rotations around anatomical axes, in radians. */
export function bailoutJoint(name: string, pose: BailoutPose): readonly [number, number, number] {
  const t = Math.min(1, Math.max(0, pose.age / .53));
  const open = t * t * (3 - 2 * t);
  const swing = Math.sin(pose.age * 10.8);
  if (name === 'torso') return [open * (.39 + .045 * swing), 0, 0];
  if (name === 'head') return [-.18 * open, 0, 0];
  const side = name.endsWith('L') ? 1 : -1;
  const outward = side === pose.side;
  const flutter = side * swing;
  switch (name.slice(0, -1)) {
    case 'arm': return [open * (outward ? -.23 + .14 * flutter : .20 + .18 * flutter),
      open * side * .13, open * side * (outward ? .92 + .10 * flutter : .61 + .10 * flutter)];
    case 'forearm': return [-open * ((outward ? .82 : .47) + .18 * flutter), 0, 0];
    case 'thigh': return [open * ((outward ? -.55 : -.18) + .12 * flutter), 0, 0];
    case 'shin': return [open * ((outward ? .36 : .86) - .13 * flutter), 0, 0];
    case 'foot': return [open * (.14 + .06 * flutter), 0, 0];
    default: return [0, 0, 0];
  }
}
