import R, { type RigidBody, type World, type RevoluteImpulseJoint } from 'rapier-rigid';
import { rotate, type Quaternion, type Vector3 } from './rigid-world';
import { bailoutJoint, type BailoutPose } from './bailout';

type Segment = { name: string; parent: string; start: Vector3; end: Vector3; mass: number; radius: number; limits?: [number, number] };
const v = (x: number, y: number, z = 0) => ({ x, y, z });
const parts: Segment[] = [
  { name: 'pelvis', parent: '', start: v(0,.82), end: v(0,1.02), mass: 13, radius: .13 },
  { name: 'torso', parent: 'pelvis', start: v(0,1.02), end: v(0,1.49), mass: 23, radius: .145, limits: [-.48,.62] },
  { name: 'head', parent: 'torso', start: v(0,1.49), end: v(0,1.73), mass: 5.4, radius: .11, limits: [-.5,.55] },
];
for (const [side, sign] of [['L',1], ['R',-1]] as const) {
  const limb = (name: string, parent: string, a: Vector3, b: Vector3, mass: number, radius: number, limits?: [number,number]) =>
    parts.push({ name: name + side, parent, start: a, end: b, mass, radius, limits });
  const shoulder = v(sign*.19,1.43), elbow = v(sign*.23,1.145), wrist = v(sign*.25,.875,.055);
  const hip = v(sign*.106,.89), knee = v(sign*.106,.485,.01), ankle = v(sign*.106,.095);
  limb('arm','torso',shoulder,elbow,2.4,.061);
  limb('forearm','arm'+side,elbow,wrist,1.65,.052,[-2.45,.06]);
  limb('thigh','pelvis',hip,knee,8.1,.093,[-1.75,.52]);
  limb('shin','thigh'+side,knee,ankle,4.35,.071,[-.06,2.38]);
  limb('foot','shin'+side,ankle,v(sign*.106,.062,.155),1.8,.052,[-.55,.65]);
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

function airRotation(parent: Quaternion, part: Segment, pose: BailoutPose) {
  const [x, y, z] = bailoutJoint(part.name, pose).map(angle => angle * .5);
  const pitch = { x: Math.sin(x), y: 0, z: 0, w: Math.cos(x) };
  const yaw = { x: 0, y: Math.sin(y), z: 0, w: Math.cos(y) };
  const roll = { x: 0, y: 0, z: Math.sin(z), w: Math.cos(z) };
  return compose(parent, compose(yaw, compose(pitch, roll)));
}

function bailoutSkeleton(origin: Vector3, rotation: Quaternion, pose: BailoutPose) {
  const bones = new Map<string, { rotation: Quaternion; center: Vector3 }>();
  for (const part of parts) {
    const parent = bones.get(part.parent);
    const parentPart = parts.find(item => item.name === part.parent);
    const turn = airRotation(parent?.rotation ?? rotation, part, pose);
    const center = parent && parentPart ?
      sum(sum(parent.center, rotate(parent.rotation, diff(part.start, mid(parentPart)))),
        rotate(turn, diff(mid(part), part.start))) :
      sum(origin, rotate(rotation, diff(mid(part), v(0, .82))));
    bones.set(part.name, { rotation: turn, center });
  }
  return bones;
}

export function bailoutDirections(rotation: Quaternion, pose: BailoutPose) {
  const skeleton = bailoutSkeleton(v(0, 0, 0), rotation, pose);
  return Object.fromEntries(parts.map(part => [part.name,
    rotate(skeleton.get(part.name)!.rotation, diff(part.end, part.start))]));
}

export function createHumanRagdoll(world: World, capsule: RigidBody, bailout?: BailoutPose) {
  const origin = capsule.translation(), rotation = capsule.rotation(), spin = capsule.angvel();
  const bodies = new Map<string,RigidBody>();
  const seed = bailout && bailoutSkeleton(origin, rotation, bailout);
  // Collider axes stay vertical in this common anatomical frame. Joint anchors use the exact joint positions.
  for (const part of parts) {
    const center = mid(part), offset = rotate(rotation,diff(center,v(0,.82)));
    const initial = seed?.get(part.name);
    const pos = initial?.center ?? v(origin.x+offset.x,origin.y+offset.y,origin.z+offset.z);
    const vel = capsule.velocityAtPoint(pos);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x,pos.y,pos.z)
      .setRotation(initial?.rotation ?? rotation).setLinvel(vel.x,vel.y,vel.z).setAngvel(spin).setLinearDamping(.09)
      .setAngularDamping(.65).setAdditionalSolverIterations(4).setCcdEnabled(true));
    const delta = diff(part.end,part.start), length = Math.hypot(delta.x,delta.y,delta.z);
    const shape = part.name.startsWith('foot') ? R.ColliderDesc.roundCuboid(.043,.026,.068,.021)
      : R.ColliderDesc.capsule(Math.max(.015,length/2-part.radius*.73),part.radius);
    world.createCollider(shape.setMass(part.mass).setFriction(.74).setRestitution(.035)
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS),body);
    bodies.set(part.name,body);
    if (part.parent) {
      const parent = parts.find(p => p.name === part.parent)!;
      const a = diff(part.start,mid(parent)), b = diff(part.start,center);
      const data = part.limits ? R.JointData.revolute(a,b,v(1,0)) : R.JointData.spherical(a,b);
      const joint = world.createImpulseJoint(data,bodies.get(part.parent)!,body,true);
      joint.setContactsEnabled(false);
      if (part.limits) (joint as RevoluteImpulseJoint).setLimits(...part.limits);
      else {
        // A distance limit opposite each shoulder keeps the ball joint inside its
        // swing cone, while allowing the upper arm to swing in any azimuth.
        const chest = { ...a, y: a.y - .18 };
        const elbow = diff(part.end,center);
        const limit = R.JointData.rope(.45,chest,elbow);
        world.createImpulseJoint(limit,bodies.get(part.parent)!,body,true).setContactsEnabled(false);
      }
    }
  }
  capsule.setEnabled(false);
  return { bodies, capsule, pelvis: bodies.get('pelvis')! };
}
export type HumanRagdoll = ReturnType<typeof createHumanRagdoll>;
export function ragdollDirections(rig: HumanRagdoll) {
  const result: Record<string,Vector3> = {};
  for (const part of parts) result[part.name] = rotate(rig.bodies.get(part.name)!.rotation(),diff(part.end,part.start));
  return result;
}
export function removeRagdoll(world: World, rig: HumanRagdoll) {
  for (const body of rig.bodies.values()) world.removeRigidBody(body);
}
