import R, { type RigidBody, type World, type RevoluteImpulseJoint, type SphericalImpulseJoint } from 'rapier-rigid';
import { rotate, type Quaternion, type Vector3 } from './rigid-world';
import { bailoutJoint, type BailoutPose } from './bailout';
import type { HumanJointPose } from './street-character';

type Range = readonly [number, number];
type Angles = readonly [number, number, number];
type Joint = { hinge: Range } | { swing: readonly [Range, Range, Range] };
type Segment = { name: string; parent: string; start: Vector3; end: Vector3; mass: number; radius: number; joint?: Joint };
type DrivenJoint = { kind: 'hinge'; joint: RevoluteImpulseJoint } | { kind: 'swing'; joint: SphericalImpulseJoint };
type RawJointSet = {
  jointSetLimits(handle: number, axis: number, min: number, max: number): void;
  jointSetMotorMaxForce(handle: number, axis: number, maxForce: number): void;
  jointConfigureMotorPosition(handle: number, axis: number, targetPos: number, stiffness: number, damping: number): void;
};
const v = (x: number, y: number, z = 0) => ({ x, y, z });
const radians = (degrees: number) => degrees * Math.PI / 180;
const range = (lo: number, hi: number): Range => [radians(lo), radians(hi)];
const hinge = (lo: number, hi: number): Joint => ({ hinge: range(lo, hi) });
const swing = (pitch: Range, twist: Range, spread: Range): Joint => ({ swing: [pitch, twist, spread] });
const parts: Segment[] = [
  { name: 'pelvis', parent: '', start: v(0,.82), end: v(0,1.02), mass: 13, radius: .13 },
  { name: 'torso', parent: 'pelvis', start: v(0,1.02), end: v(0,1.49), mass: 23, radius: .145,
    joint: swing(range(-24,43), range(-22,22), range(-21,21)) },
  { name: 'head', parent: 'torso', start: v(0,1.49), end: v(0,1.73), mass: 5.4, radius: .11,
    joint: swing(range(-36,45), range(-53,53), range(-28,28)) },
];
for (const [side, sign] of [['L',1], ['R',-1]] as const) {
  const limb = (name: string, parent: string, a: Vector3, b: Vector3, mass: number, radius: number, joint: Joint) =>
    parts.push({ name: name + side, parent, start: a, end: b, mass, radius, joint });
  const mirrored = (lo: number, hi: number) => sign === 1 ? range(lo, hi) : range(-hi, -lo);
  const shoulder = v(sign*.19,1.43), elbow = v(sign*.23,1.145), wrist = v(sign*.25,.875,.055);
  const hip = v(sign*.106,.89), knee = v(sign*.106,.485,.01), ankle = v(sign*.106,.095);
  limb('arm','torso',shoulder,elbow,2.4,.061, swing(range(-142,43), mirrored(-42,48), mirrored(-16,115)));
  limb('forearm','arm'+side,elbow,wrist,1.65,.052, hinge(-144,2));
  limb('thigh','pelvis',hip,knee,8.1,.093, swing(range(-118,18), mirrored(-29,34), mirrored(-18,41)));
  limb('shin','thigh'+side,knee,ankle,4.35,.071, hinge(-2,138));
  limb('foot','shin'+side,ankle,v(sign*.106,.062,.155),1.8,.052, hinge(-29,42));
}
const mid = (p: Segment) => v((p.start.x+p.end.x)/2,(p.start.y+p.end.y)/2,(p.start.z+p.end.z)/2);
const diff = (a: Vector3,b: Vector3) => v(a.x-b.x,a.y-b.y,a.z-b.z);
const sum = (a: Vector3, b: Vector3) => v(a.x + b.x, a.y + b.y, a.z + b.z);
function compose(a: Quaternion, b: Quaternion): Quaternion {
  return { x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z };
}

const inverse = ({ x, y, z, w }: Quaternion): Quaternion => ({ x: -x, y: -y, z: -z, w });
const jointAxes = [v(1,0,0), v(0,1,0), v(0,0,1)] as const;
const sphericalAxes = [R.JointAxis.AngX, R.JointAxis.AngY, R.JointAxis.AngZ] as const;
const clamp = (value: number, [lo, hi]: Range) => Math.min(hi, Math.max(lo, value));
const ranges = (joint: Joint): readonly [Range, Range, Range] =>
  'hinge' in joint ? [joint.hinge, [0, 0], [0, 0]] : joint.swing;
const segments = new Map(parts.map(part => [part.name, part]));

function anatomyRotation(angles: Angles) {
  const [x, y, z] = angles.map(angle => angle * .5);
  const pitch = { x: Math.sin(x), y: 0, z: 0, w: Math.cos(x) };
  const yaw = { x: 0, y: Math.sin(y), z: 0, w: Math.cos(y) };
  const roll = { x: 0, y: 0, z: Math.sin(z), w: Math.cos(z) };
  return compose(pitch, compose(yaw, roll));
}

function anatomyAngles(q: Quaternion): Angles {
  const right = rotate(q, v(1,0,0)), up = rotate(q, v(0,1,0)), forward = rotate(q, v(0,0,1));
  const twist = Math.asin(Math.min(1, Math.max(-1, forward.x)));
  return [Math.atan2(-forward.y, forward.z), twist, Math.atan2(-up.x, right.x)];
}

function constrained(angles: Angles, joint: Joint): Angles {
  const [pitch, twist, spread] = ranges(joint);
  return [clamp(angles[0], pitch), clamp(angles[1], twist), clamp(angles[2], spread)];
}

function airRotation(parent: Quaternion, part: Segment, pose: BailoutPose) {
  const angles = bailoutJoint(part.name, pose);
  return compose(parent, anatomyRotation(part.joint ? constrained(angles, part.joint) : angles));
}

function posedSkeleton(origin: Vector3, rotation: Quaternion, pose?: BailoutPose, restored?: HumanJointPose) {
  const bones = new Map<string, { rotation: Quaternion; center: Vector3 }>();
  for (const part of parts) {
    const parent = bones.get(part.parent);
    const parentPart = segments.get(part.parent);
    const relative = restored?.[part.name];
    const turn = relative && parent && part.joint
      ? compose(parent.rotation, anatomyRotation(constrained(anatomyAngles(relative), part.joint)))
      : pose ? airRotation(parent?.rotation ?? rotation, part, pose) : parent?.rotation ?? rotation;
    const center = parent && parentPart ?
      sum(sum(parent.center, rotate(parent.rotation, diff(part.start, mid(parentPart)))),
        rotate(turn, diff(mid(part), part.start))) :
      restored ? origin : sum(origin, rotate(turn, diff(mid(part), v(0, .82))));
    bones.set(part.name, { rotation: turn, center });
  }
  return bones;
}

export function bailoutDirections(rotation: Quaternion, pose: BailoutPose) {
  const skeleton = posedSkeleton(v(0, 0, 0), rotation, pose);
  return Object.fromEntries(parts.map(part => [part.name,
    rotate(skeleton.get(part.name)!.rotation, diff(part.end, part.start))]));
}

export function bailoutOrientations(rotation: Quaternion, pose: BailoutPose): Record<string, Quaternion> {
  return Object.fromEntries([...posedSkeleton(v(0, 0), rotation, pose)].map(([name, bone]) => [name, bone.rotation]));
}

export function createHumanRagdoll(world: World, capsule: RigidBody, bailout?: BailoutPose, restored?: HumanJointPose) {
  const origin = capsule.translation(), rotation = capsule.rotation(), spin = capsule.angvel();
  const rawJoints = (world.impulseJoints as unknown as { raw: RawJointSet }).raw;
  const bodies = new Map<string,RigidBody>();
  const joints = new Map<string, DrivenJoint>();
  const frames: RigidBody[] = [];
  const parents = new Map<number, number>();
  const seed = (restored || bailout) && posedSkeleton(origin, rotation, restored ? undefined : bailout, restored);
  // Body axes remain anatomical. Only the capsule geometry rotates to the segment.
  for (const part of parts) {
    const center = mid(part), offset = rotate(rotation,diff(center,v(0,.82)));
    const initial = seed?.get(part.name);
    const pos = initial?.center ?? v(origin.x+offset.x,origin.y+offset.y,origin.z+offset.z);
    const vel = capsule.velocityAtPoint(pos);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x,pos.y,pos.z)
      .setRotation(initial?.rotation ?? rotation).setLinvel(vel.x,vel.y,vel.z).setAngvel(spin).setLinearDamping(.09)
      .setAngularDamping(.8).setAdditionalSolverIterations(12).setCcdEnabled(true));
    const delta = diff(part.end,part.start), length = Math.hypot(delta.x,delta.y,delta.z);
    const shape = part.name.startsWith('foot') ? R.ColliderDesc.roundCuboid(.043,.026,.068,.021)
      : R.ColliderDesc.capsule(Math.max(.015,length/2-part.radius*.73),part.radius);
    if (!part.name.startsWith('foot')) {
      const direction = delta.y > 0 ? delta : v(-delta.x, -delta.y, -delta.z);
      const angle = Math.acos(Math.min(1, direction.y / length)) / 2;
      const transverse = Math.hypot(direction.x, direction.z);
      if (transverse > 1e-6) {
        const sine = Math.sin(angle) / transverse;
        shape.setRotation({ x: direction.z * sine, y: 0, z: -direction.x * sine, w: Math.cos(angle) });
      }
    }
    world.createCollider(shape.setMass(part.mass).setFriction(.74).setRestitution(.035)
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS),body);
    bodies.set(part.name,body);
    if (part.parent && part.joint) {
      const parent = segments.get(part.parent)!;
      const a = diff(part.start,mid(parent)), b = diff(part.start,center);
      const parentBody = bodies.get(part.parent)!;
      parents.set(body.collider(0).handle,parentBody.collider(0).handle);
      if ('hinge' in part.joint) {
        const data = R.JointData.revolute(a, b, jointAxes[0]);
        const joint = world.createImpulseJoint(data, parentBody, body, true) as RevoluteImpulseJoint;
        joint.setContactsEnabled(false);
        joint.setLimits(...part.joint.hinge);
        joints.set(part.name, { kind: 'hinge', joint });
      } else {
        // Native 3-DOF spherical joint directly links parent and child masses without 0.52 kg gimbal frames,
        // locking all 3 linear axes bilaterally (eliminating 44:1 mass ratio and axial lumbar compression slack).
        const data = R.JointData.spherical(a, b);
        const joint = world.createImpulseJoint(data, parentBody, body, true) as SphericalImpulseJoint;
        joint.setContactsEnabled(false);
        part.joint.swing.forEach(([lo, hi], axis) => {
          rawJoints.jointSetLimits(joint.handle, sphericalAxes[axis], lo, hi);
        });
        joints.set(part.name, { kind: 'swing', joint });
      }
    }
  }
  capsule.setEnabled(false);
  return { bodies, frames, joints, rawJoints, parents, driven: false, crawling: false, capsule, pelvis: bodies.get('pelvis')! };
}
export type HumanRagdoll = ReturnType<typeof createHumanRagdoll>;

/** Clamp coupled 3-axis swing-twist excursions, anchor separation, and distal angular rates after extreme impacts. */
export function stabilizeHumanRagdoll(rig: HumanRagdoll) {
  const adjusted = new Set<string>();
  for (const part of parts) {
    const body = rig.bodies.get(part.name)!;
    const maxSpin = part.name === 'pelvis' ? 9 : 22;
    const spin = body.angvel(), rate = Math.hypot(spin.x, spin.y, spin.z);
    if (rate > maxSpin) {
      const k = maxSpin / rate;
      body.setAngvel({ x: spin.x * k, y: spin.y * k, z: spin.z * k }, false);
    }
    if (!part.joint) continue;
    const parent = rig.bodies.get(part.parent)!;
    const parentPart = segments.get(part.parent)!;
    const parentQ = parent.rotation(), childQ = body.rotation();
    const parentAnchor = sum(parent.translation(), rotate(parentQ, diff(part.start, mid(parentPart))));
    const childOffset = rotate(childQ, diff(part.start, mid(part)));
    const childAnchor = sum(body.translation(), childOffset);
    const gap = diff(parentAnchor, childAnchor);
    const drift = Math.hypot(gap.x, gap.y, gap.z);
    const angles = anatomyAngles(compose(inverse(parentQ), childQ));
    const limits = ranges(part.joint);
    const margin = part.name === 'torso' ? .018 : .03;
    const clamped: Angles = [
      clamp(angles[0], [limits[0][0] - margin, limits[0][1] + margin]),
      clamp(angles[1], [limits[1][0] - margin, limits[1][1] + margin]),
      clamp(angles[2], [limits[2][0] - margin, limits[2][1] + margin]),
    ];
    const angleExceeded = clamped[0] !== angles[0] || clamped[1] !== angles[1] || clamped[2] !== angles[2];
    const maxDrift = .030;
    if (angleExceeded || drift > maxDrift || adjusted.has(part.parent)) {
      const nextQ = angleExceeded || adjusted.has(part.parent) ? compose(parentQ, anatomyRotation(clamped)) : childQ;
      const residual = drift > maxDrift ? maxDrift / drift : 1;
      const targetAnchor = drift > maxDrift
        ? { x: parentAnchor.x - gap.x * residual, y: parentAnchor.y - gap.y * residual, z: parentAnchor.z - gap.z * residual }
        : adjusted.has(part.parent) ? parentAnchor : childAnchor;
      const nextPos = diff(targetAnchor, rotate(nextQ, diff(part.start, mid(part))));
      body.setRotation(nextQ, false);
      body.setTranslation(nextPos, false);
      if (angleExceeded && !rig.driven) {
        const pSpin = parent.angvel(), cSpin = body.angvel();
        body.setAngvel({
          x: pSpin.x + (cSpin.x - pSpin.x) * .72,
          y: pSpin.y + (cSpin.y - pSpin.y) * .72,
          z: pSpin.z + (cSpin.z - pSpin.z) * .72,
        }, false);
      }
      adjusted.add(part.name);
    }
  }
}

/** The same joints carry passive impacts and the active bracing / standing targets. */
export function driveHumanRagdoll(rig: HumanRagdoll, pose?: Readonly<Record<string, Angles>>, crawling = false) {
  if (crawling !== rig.crawling) {
    rig.crawling = crawling;
    // The torso can slide during an active crawl while hands and feet retain grip.
    for (const name of ['torso', 'pelvis'] as const)
      rig.bodies.get(name)!.collider(0).setFriction(crawling ? .36 : .74);
  }
  if (!pose && !rig.driven) return;
  rig.driven = Boolean(pose);
  for (const [name, entry] of rig.joints) {
    const request = pose?.[name];
    const range = ranges(segments.get(name)!.joint!);
    if (entry.kind === 'hinge') {
      entry.joint.setMotorMaxForce(110);
      entry.joint.configureMotorPosition(request ? clamp(request[0], range[0]) : 0, request ? 165 : 0, request ? 22 : 0);
    } else {
      for (let axis = 0; axis < 3; axis++) {
        const rawAxis = sphericalAxes[axis];
        rig.rawJoints.jointSetMotorMaxForce(entry.joint.handle, rawAxis, 110);
        rig.rawJoints.jointConfigureMotorPosition(entry.joint.handle, rawAxis,
          request ? clamp(request[axis], range[axis]) : 0, request ? 165 : 0, request ? 22 : 0);
      }
    }
  }
}

export function humanJointMeasurements(rig: HumanRagdoll) {
  return parts.flatMap(part => {
    if (!part.joint) return [];
    const parent = rig.bodies.get(part.parent)!, body = rig.bodies.get(part.name)!;
    const parentFrame = parent.rotation(), childFrame = body.rotation();
    const parentAnchor = sum(parent.translation(), rotate(parentFrame, diff(part.start, mid(segments.get(part.parent)!))));
    const childAnchor = sum(body.translation(), rotate(childFrame, diff(part.start, mid(part))));
    const drift = diff(parentAnchor, childAnchor);
    return [{ name: part.name, limits: ranges(part.joint), angles: anatomyAngles(compose(inverse(parentFrame),childFrame)),
      drift: Math.hypot(drift.x, drift.y, drift.z) }];
  });
}

/** World-space orientation of each physical link in its neutral anatomical frame. */
export function ragdollOrientations(rig: HumanRagdoll): Record<string, Quaternion> {
  return Object.fromEntries(parts.map(part => [part.name, rig.bodies.get(part.name)!.rotation()]));
}

export function ragdollLocalPose(rig: HumanRagdoll): HumanJointPose {
  return Object.fromEntries(parts.flatMap(part => part.parent
    ? [[part.name, compose(inverse(rig.bodies.get(part.parent)!.rotation()), rig.bodies.get(part.name)!.rotation())]]
    : []));
}
export function ragdollDirections(rig: HumanRagdoll) {
  const result: Record<string,Vector3> = {};
  for (const part of parts) result[part.name] = rotate(rig.bodies.get(part.name)!.rotation(),diff(part.end,part.start));
  return result;
}
export function removeRagdoll(world: World, rig: HumanRagdoll) {
  for (const body of rig.frames) world.removeRigidBody(body);
  for (const body of rig.bodies.values()) world.removeRigidBody(body);
}
