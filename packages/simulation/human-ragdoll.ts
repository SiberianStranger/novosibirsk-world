import R, { type RigidBody, type World, type RevoluteImpulseJoint } from 'rapier-rigid';
import { rotate, type Quaternion, type Vector3 } from './rigid-world';
import { bailoutJoint, type BailoutPose } from './bailout';
import type { HumanJointPose } from './street-character';

type Range = readonly [number, number];
type Angles = readonly [number, number, number];
type Joint = { hinge: Range } | { swing: readonly [Range, Range, Range] };
type Segment = { name: string; parent: string; start: Vector3; end: Vector3; mass: number; radius: number; joint?: Joint };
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
const neutral: Quaternion = { x: 0, y: 0, z: 0, w: 1 };
const jointAxes = [v(1,0,0), v(0,1,0), v(0,0,1)] as const;
const frameMass = .52;
const lumbarStopReach = .25;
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

function addLumbarStops(world: World, pelvis: RigidBody, torso: RigidBody,
  pelvisAnchor: Vector3, torsoAnchor: Vector3, [pitch, twist, spread]: readonly [Range, Range, Range], fastRelease: boolean) {
  const lever = v(0, lumbarStopReach);
  const tether = (first: Vector3, second: Vector3, minCosine: number) => {
    const limit = lumbarStopReach * Math.sqrt(2 - 2 * minCosine) + .002;
    const stop = R.JointData.rope(limit, sum(pelvisAnchor,first), sum(torsoAnchor,second));
    world.createImpulseJoint(stop,pelvis,torso,true).setContactsEnabled(false);
  };
  const maxSpread = Math.max(Math.abs(spread[0]), Math.abs(spread[1]));
  const maxTwist = Math.max(Math.abs(twist[0]), Math.abs(twist[1]));
  // A second constraint across the spine distributes the wall-contact load
  // directly between the two skin bodies instead of through both internal frames.
  for (const [reference, extreme] of [[radians(-30),pitch[1]], [radians(60),pitch[0]]]) {
    const difference = Math.abs(extreme - reference);
    const minCosine = Math.cos(difference)*Math.cos(maxSpread) -
      Math.sin(difference)*Math.sin(maxTwist)*Math.sin(maxSpread);
    const frame = rotate(anatomyRotation([reference,0,0]), lever);
    tether(frame,lever,minCosine);
  }
  if (!fastRelease) return;
  // For Rx * Ry * Rz the rotated forward lever's X component is sin(twist).
  // Leave clearance beyond the revolute limit so this second load path only
  // engages when a contact transient saturates the primary constraint.
  const forward = v(0,0,lumbarStopReach);
  const twistClearance = radians(6);
  tether(v(lumbarStopReach,0),forward,Math.sin(twist[0] - twistClearance));
  tether(v(-lumbarStopReach,0),forward,-Math.sin(twist[1] + twistClearance));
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
  const incoming = capsule.linvel();
  const fastRelease = Math.hypot(incoming.x,incoming.y,incoming.z) >= 19;
  const bodies = new Map<string,RigidBody>();
  const hinges = new Map<string, RevoluteImpulseJoint[]>();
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
    const gimbal = part.joint && 'swing' in part.joint;
    world.createCollider(shape.setMass(part.mass - (gimbal ? 2 * frameMass : 0)).setFriction(.74).setRestitution(.035)
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS),body);
    bodies.set(part.name,body);
    if (part.parent && part.joint) {
      const parent = segments.get(part.parent)!;
      const a = diff(part.start,mid(parent)), b = diff(part.start,center);
      const parentBody = bodies.get(part.parent)!;
      parents.set(body.collider(0).handle,parentBody.collider(0).handle);
      function connect(first: RigidBody, second: RigidBody, anchor1: Vector3, anchor2: Vector3, axis: Vector3, limit: Range) {
        const data = R.JointData.revolute(anchor1, anchor2, axis);
        const joint = world.createImpulseJoint(data, first, second, true) as RevoluteImpulseJoint;
        joint.setContactsEnabled(false);
        joint.setLimits(...limit);
        return joint;
      }
      if ('hinge' in part.joint) {
        hinges.set(part.name, [connect(parentBody, body, a, b, jointAxes[0], part.joint.hinge)]);
      } else {
        // Three colocated hinge axes form Rx * Ry * Rz. The two internal frames have
        // inertia but no skin contacts. Their mass is deducted from the child segment.
        const parentQ = parentBody.rotation();
        const [x,y] = anatomyAngles(compose(inverse(parentQ),initial?.rotation ?? rotation));
        const pivot = sum(parentBody.translation(), rotate(parentQ,a));
        const velocity = capsule.velocityAtPoint(pivot);
        const makeFrame = (rotation: Quaternion) => {
          const frame = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pivot.x,pivot.y,pivot.z)
            .setRotation(rotation).setLinvel(velocity.x,velocity.y,velocity.z).setAngvel(spin)
            .setAdditionalMassProperties(frameMass, v(0,0), v(.010,.010,.010), neutral).setAdditionalSolverIterations(12));
          frames.push(frame);
          return frame;
        };
        const pitch = makeFrame(compose(parentQ,anatomyRotation([x,0,0])));
        const twist = makeFrame(compose(parentQ,anatomyRotation([x,y,0])));
        const [pitchLimit, twistLimit, spreadLimit] = part.joint.swing;
        const zero = v(0,0);
        hinges.set(part.name, [connect(parentBody,pitch,a,zero,jointAxes[0],pitchLimit),
          connect(pitch,twist,zero,zero,jointAxes[1],twistLimit),
          connect(twist,body,zero,b,jointAxes[2],spreadLimit)]);
        if (part.name === 'torso') addLumbarStops(world,parentBody,body,a,b,part.joint.swing,fastRelease);
      }
    }
  }
  capsule.setEnabled(false);
  return { bodies, frames, hinges, parents, driven: false, crawling: false, capsule, pelvis: bodies.get('pelvis')! };
}
export type HumanRagdoll = ReturnType<typeof createHumanRagdoll>;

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
  for (const [name, hinges] of rig.hinges) {
    const request = pose?.[name];
    const range = ranges(segments.get(name)!.joint!);
    for (const [axis, hinge] of hinges.entries()) {
      hinge.setMotorMaxForce(axis === 0 ? 110 : 48);
      hinge.configureMotorPosition(request ? clamp(request[axis],range[axis]) : 0, request ? 165 : 0, request ? 22 : 0);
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
