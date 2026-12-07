import Rapier, { type Collider, type ColliderDesc, type DynamicRayCastVehicleController, type RigidBody } from 'rapier-rigid';
import { findMantle, mantleDuration, mantleFeet, mantleLandingClear, type Mantle } from './ledge-mantle';
import { createHumanRagdoll, driveHumanRagdoll, removeRagdoll, stabilizeHumanRagdoll, type HumanRagdoll } from './human-ragdoll';
import type { HumanJointPose } from './street-character';
import type { BailoutPose } from './bailout';
import { clamp, starterCar } from './car-physics';
import { sedan } from './car-ground';
import { urbanBus } from './bus-driving';
import type { DriveInput } from './driving';
import { starterShell } from './traffic-car-body';
import { vazProfiles, type VazModel } from './vaz-profiles';
import { crawlPose, getUpDuration, getUpPose, getUpRoot } from './character-recovery';
import { rotate, type Quaternion, type Vector3 } from './rigid-transform';

export { rotate, type Quaternion, type Vector3 } from './rigid-transform';

export const rigidStep = 1 / 120;
const gravity = 9.81;
const identity = { x: 0, y: 0, z: 0, w: 1 };
type Pose = Vector3 & { yaw: number };
type GroundBox = { center: Vector3; size: Vector3; rotation?: Quaternion; grip?: number };
export const zeroDrive: DriveInput = { throttle: 0, steer: 0, brake: 0 };

const course = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
const magnitude = ({ x, y, z }: Vector3) => Math.hypot(x, y, z);
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vector3, b: Vector3): Vector3 => ({ x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const subtract = (a: Vector3, b: Vector3): Vector3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (v: Vector3, k: number): Vector3 => ({ x: v.x * k, y: v.y * k, z: v.z * k });
const forward = { x: 0, y: 0, z: 1 };
const up = { x: 0, y: 1, z: 0 };
const down = { x: 0, y: -1, z: 0 };
const stopped = { x: 0, y: 0, z: 0 };
function turning(q: Quaternion, axis: Vector3, radians: number): Quaternion {
  const v = scale(axis, Math.sin(radians / 2)), w = Math.cos(radians / 2);
  const product = cross(v, q);
  return { x: w * q.x + q.w * v.x + product.x, y: w * q.y + q.w * v.y + product.y,
    z: w * q.z + q.w * v.z + product.z, w: w * q.w - dot(v, q) };
}
const finite = (value: number | null | undefined, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

type VehicleProfile = {
  kind: 'car' | 'bus'; model?: VazModel;
  mass: number; width: number; length: number; height: number; centerHeight: number;
  wheelbase: number; track: number; wheelRadius: number; suspension: number; stiffness: number;
  driveForce: number; power: number; brakeForce: number; maxSteer: number; steerRate: number;
  forwardLimit: number; reverseLimit: number; yawInertia: number; driveFront: boolean;
  aeroDrag?: number;
};

export const rigidSedan: VehicleProfile = {
  kind: 'car',
  mass: starterCar.mass, width: sedan.bodyHalfWidth * 2, length: sedan.bodyHalfLength * 2, height: 1.46,
  centerHeight: starterCar.centreHeight, wheelbase: sedan.wheelbase, track: sedan.track, wheelRadius: sedan.wheelRadius,
  suspension: 0.34, stiffness: 35, driveForce: 5650, power: 87000, brakeForce: starterCar.maxBrakeForce,
  maxSteer: 0.55, steerRate: 1.40, forwardLimit: starterCar.maxSpeed, reverseLimit: starterCar.reverseSpeed,
  yawInertia: starterCar.yawInertia, driveFront: true, aeroDrag: 0.44,
};

export const rigidBus: VehicleProfile = {
  kind: 'bus',
  mass: urbanBus.mass, width: urbanBus.width, length: urbanBus.length, height: urbanBus.roofHeight, centerHeight: 1.34,
  wheelbase: urbanBus.wheelbase, track: 2.30, wheelRadius: 0.50, suspension: 0.41, stiffness: 31,
  driveForce: 19000, power: urbanBus.powerKw * 1000, brakeForce: 72000,
  maxSteer: urbanBus.steerLimit, steerRate: 0.82, forwardLimit: urbanBus.maxSpeed, reverseLimit: urbanBus.reverseSpeed,
  yawInertia: 106000, driveFront: false, aeroDrag: 2.83,
};

export const rigidVazProfiles: readonly VehicleProfile[] = vazProfiles.map(profile => ({
  ...profile, kind: 'car', length: profile.front + profile.rear,
  driveForce: profile.torque * profile.ratios[1] * profile.finalDrive * .87 / profile.wheelRadius,
  forwardLimit: profile.maxSpeed, reverseLimit: profile.reverseSpeed,
}));

export type RigidVehicle = {
  id: string; body: RigidBody; profile: VehicleProfile; input: DriveInput;
  controller: DynamicRayCastVehicleController; steering: number; rotation: Quaternion;
  impactRecovery: number; sideImpact?: boolean; autonomous?: boolean; righting?: {axis:Vector3; remaining:number};
  suspensionSolved: boolean; wheelRoll: number[];
  wheelMounts: Vector3[]; impactImpulse: number; contactImpulse: number; propulsion?: number; route?: Route;
  driverLoaded?: boolean;
  parkingBrake?: boolean;
  parkingAnchor?: { position: Vector3; heading: Vector3 };
  parkingSideTraction?: boolean;
  wheelGripCache?: { x: number; z: number; grip: number }[];
  submerged?: number;
  lastDryPose?: Pose;
};
export type RigidPedestrian = {
  id: string; body: RigidBody; mode: 'standing' | 'falling' | 'rising';
  age: number; quiet: number; target: Vector3; yaw: number; impactImpulse: number; contactImpulse: number; grounded: boolean;
  airborne: boolean; launched: boolean; unsupported: number; stepTime: number; stepY: number;
  heading: number; before: Vector3; mantle?: Mantle; jumpStart?: { y:number; apex:number }; ragdoll?: HumanRagdoll; lastDirections?: Record<string,Vector3>; recoveryFloor?: number;
  bailoutSeed?: BailoutPose;
  flightPose?: BailoutPose;
  restoredJoints?: HumanJointPose;
  getUp?: { prone: boolean; tilt: number; height: number; anchor: Vector3 };
  interruptedRise?: number;
  moveBeforeRise?: boolean;
  interruptedAt?: Vector3;
  escape?: Vector3;
  escapeOrigin?: Vector3;
  pinnedTime?: number;
  pinnedOrigin?: Vector3;
  submerged?: number;
  lastDryPose?: Pose;
};
type Route = { points: readonly { x: number; z: number }[]; speed: number; next: number };
export const pedestrianHalfHeight = 0.82;
const pedestrianMass = 78;

function chassisInertia(profile: VehicleProfile) {
  const { mass, length, width, height, yawInertia, kind } = profile;
  return { x: mass * (length ** 2 + height ** 2) / 13, y: yawInertia,
    // Most sprung mass lies inside the outer bodywork.
    z: mass * (width ** 2 + height ** 2) / (kind === 'car' ? 16 : 14) };
}
type Movable = RigidVehicle | RigidPedestrian;

let engine: Promise<void> | undefined;
export function initRigidPhysics() {
  return engine ??= Rapier.init().catch(error => { engine = undefined; throw error; });
}

export class RigidWorld {
  readonly world = new Rapier.World({ x: 0, y: -gravity, z: 0 });
  readonly vehicles: RigidVehicle[] = [];
  readonly pedestrians: RigidPedestrian[] = [];
  private readonly contacts = new Rapier.EventQueue(true);
  private readonly owners = new Map<number, Movable>();
  private readonly terrainGrip = new Map<number, number>();
  private remainder = 0;
  ticks = 0;
  wheelGrip?: (point: Vector3) => number;
  waterLevel?: (point: Vector3) => number | undefined;
  beforeSubstep?: (substep: number, totalSubsteps: number) => void;

  constructor() {
    this.world.timestep = rigidStep;
    this.world.numSolverIterations = 8;
    this.world.maxCcdSubsteps = 4;
  }

  addGround({ center, size, rotation = identity, grip = 0.96 }: GroundBox) {
    // Narrow upright roadside edges can catch a tyre sidewall, unlike open road or a ramp.
    const kerb = Math.min(size.x,size.z) < .75 && size.y >= .10 && Math.abs(rotation.x) + Math.abs(rotation.z) < .01;
    const collider = this.world.createCollider(Rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setTranslation(center.x, center.y, center.z).setRotation(rotation).setCollisionGroups(kerb ? 0x0003ffff : 0x0002ffff).setFriction(grip).setRestitution(0.06));
    this.terrainGrip.set(collider.handle, grip);
    return collider;
  }

  addTerrain(vertices: Float32Array, indices: Uint32Array, origin: Vector3, grip = 0.96,
    smoothInternalEdges: boolean | 'two-sided' = false) {
    if (!indices.length) return undefined;
    const flags = smoothInternalEdges === 'two-sided'
      ? Rapier.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED
      : smoothInternalEdges ? Rapier.TriMeshFlags.FIX_INTERNAL_EDGES : undefined;
    const collider = this.world.createCollider(Rapier.ColliderDesc.trimesh(vertices, indices, flags)
      .setTranslation(origin.x, origin.y, origin.z).setCollisionGroups(0x0003ffff).setFriction(grip).setRestitution(0.06));
    this.terrainGrip.set(collider.handle, grip);
    return collider;
  }

  removeTerrain(collider: Collider) {
    this.terrainGrip.delete(collider.handle);
    this.world.removeCollider(collider, false);
  }

  private dynamicCollider(desc: ColliderDesc, actor: Movable, restitution = .12) {
    const collider = this.world.createCollider(desc.setMass(0).setFriction('mode' in actor ? 0.32 : 0.72).setRestitution(restitution)
      .setActiveEvents(Rapier.ActiveEvents.CONTACT_FORCE_EVENTS), actor.body);
    this.owners.set(collider.handle, actor);
  }

  addVehicle(id: string, pose: Pose, profile = rigidSedan): RigidVehicle {
    const { mass, width, length, height, centerHeight, suspension, stiffness } = profile;
    const carBody = profile.kind === 'car';
    const model = profile.model === undefined ? undefined : vazProfiles[profile.model];
    const rotation = course(pose.yaw);
    const body = this.world.createRigidBody(Rapier.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y + centerHeight, pose.z).setRotation(rotation)
      .setAdditionalMassProperties(mass, { x: 0, y: 0, z: model ? (model.frontWeight - .5) * profile.wheelbase : 0 },
        chassisInertia(profile), identity).setLinearDamping(model ? 0 : .046).setAngularDamping(0.16).setCcdEnabled(true));
    const controller = this.world.createVehicleController(body);
    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2;
    const anchors = model?.wheels ?? [profile.wheelbase / 2, -profile.wheelbase / 2]
      .flatMap(z => [profile.track / 2, -profile.track / 2].map(x => ({ x, z })));
    const wheelMounts = anchors.map(({x,z}) => {
      const staticShare = model ? (z > 0 ? model.frontWeight : 1 - model.frontWeight) / 2 : .25;
      return { x, y: profile.wheelRadius + suspension - gravity * staticShare / stiffness - centerHeight, z };
    });
    const car: RigidVehicle = { id, body, controller, profile, steering: 0, rotation, wheelMounts, impactImpulse: 0,
      contactImpulse: 0, impactRecovery: 0, input: { ...zeroDrive }, suspensionSolved: false, wheelRoll: [0, 0, 0, 0] };
    this.vehicles.push(car);
    // The sill and bumpers leave open wheel arches below the continuous upper band.
    const lower = carBody ? 0.36 : 0.32;
    const belt = carBody ? 0.92 : 1.35;
    const arch = profile.wheelRadius + 0.11;
    const archTop = Math.min(belt - 0.05, 2 * profile.wheelRadius + 0.15), end = (length - 0.10) / 2;
    const shellBox = (wide: number, bottom: number, top: number, start: number, finish: number) => {
      if (finish - start <= 0.02 || top - bottom <= 0.02) return;
      // The external side rail and the two bumper ends can return more normal
      // speed than sheet metal. The softer surface limits a bumper contact.
      const exposedBusSill = !carBody && wide === width && bottom === lower;
      const sidePanel = exposedBusSill && start < 0 && finish > 0;
      const bumper = exposedBusSill && start * finish > 0;
      const shape = Rapier.ColliderDesc.cuboid(wide / 2, (top - bottom) / 2, (finish - start) / 2)
        .setTranslation(0, (bottom + top) / 2 - centerHeight, (start + finish) / 2);
      if (bumper) shape.setRestitutionCombineRule(Rapier.CoefficientCombineRule.Min);
      this.dynamicCollider(shape, car, bumper ? .22 : sidePanel ? .28 : .12);
    };
    const sillEnd = carBody ? profile.wheelbase / 2 + arch : end;
    shellBox(width, archTop, belt, -sillEnd, sillEnd);
    shellBox(width * 0.76, lower, archTop, -sillEnd, sillEnd);
    for (const [start, finish] of [[-sillEnd, -profile.wheelbase / 2 - arch], [-profile.wheelbase / 2 + arch,
      profile.wheelbase / 2 - arch], [profile.wheelbase / 2 + arch, sillEnd]]) shellBox(width, lower, archTop, start, finish);
    if (carBody) {
      // The overhangs follow the drawn bonnet and trunk slopes, including the lowered nose.
      for (const direction of [-1, 1]) {
        const edge = sillEnd * direction;
        const profileEnd = model && model.model !== 0
          ? direction > 0 ? [[model.front - .28, .84], [model.front, .66], [model.front, .40]]
            : [[-model.rear + .22, .85], [-model.rear, .70], [-model.rear, .36]]
          : starterShell.filter(([z]) => z * direction >= sillEnd);
        const outline = [[edge, lower], [edge, belt], ...profileEnd];
        const vertices = Float32Array.from(outline.flatMap(([z, y]) => [-width / 2, width / 2]
          .flatMap(x => [x, y - centerHeight, z])));
        const hull = Rapier.ColliderDesc.convexHull(vertices);
        if (hull) this.dynamicCollider(hull.setRestitutionCombineRule(Rapier.CoefficientCombineRule.Min), car, .20);
      }
    }
    this.dynamicCollider(Rapier.ColliderDesc.cuboid(width * (carBody ? 0.40 : 0.49),
      (height - belt) / 2, length * (carBody ? 0.28 : 0.49))
      .setTranslation(0, (belt + height) / 2 - centerHeight, carBody ? -0.10 : 0), car);
    wheelMounts.forEach((point, index) => {
      // The ray wheel provides ordinary suspension. Its recessed hub also contacts
      // wheel arches and other vehicles when their tyres interlock.
      this.dynamicCollider(Rapier.ColliderDesc.roundCuboid(carBody ? 0.075 : 0.115,
        profile.wheelRadius * .58, profile.wheelRadius * .64, profile.wheelRadius * .14)
        .setTranslation(point.x, profile.wheelRadius - centerHeight, point.z).setCollisionGroups(0x00010001), car);
      controller.addWheel(point, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, suspension, profile.wheelRadius);
      controller.setWheelSuspensionStiffness(index, stiffness);
      controller.setWheelSuspensionCompression(index, model?.compression ?? 4.8);
      controller.setWheelSuspensionRelaxation(index, model?.rebound ?? 5.6);
      controller.setWheelMaxSuspensionTravel(index, carBody ? 0.22 : 0.27);
      controller.setWheelMaxSuspensionForce(index, mass * gravity * 1.05);
      controller.setWheelSideFrictionStiffness(index, 1.0);
    });
    body.recomputeMassPropertiesFromColliders();
    return car;
  }

  setVehicleDriver(car: RigidVehicle, occupied: boolean) {
    const model = car.profile.model;
    if (model === undefined || !!car.driverLoaded === occupied) return;
    const base = rigidVazProfiles[model], driver = occupied ? pedestrianMass : 0;
    const mass = base.mass + driver;
    const center = { x: 0, y: driver * (.75 - base.centerHeight) / mass,
      z: (base.mass * (vazProfiles[model].frontWeight - .5) * base.wheelbase + driver * .26) / mass };
    car.profile = { ...base, mass, yawInertia: base.yawInertia * mass / base.mass };
    car.driverLoaded = occupied;
    car.body.setAdditionalMassProperties(mass, center, chassisInertia(car.profile), identity, true);
    car.body.recomputeMassPropertiesFromColliders();
  }

  addPedestrian(id: string, pose: Pose): RigidPedestrian {
    const body = this.world.createRigidBody(Rapier.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y + pedestrianHalfHeight, pose.z).setRotation(course(pose.yaw))
      .setAdditionalMassProperties(pedestrianMass, { x: 0, y: 0, z: 0 }, { x: 19, y: 3.1, z: 19 }, identity)
      .lockRotations().setCcdEnabled(true).setLinearDamping(0.12).setAngularDamping(0.2));
    const pedestrian: RigidPedestrian = { id, body, mode: 'standing', age: 0, quiet: 0, grounded: false,
      impactImpulse: 0, contactImpulse: 0, target: stopped, yaw: pose.yaw, heading: pose.yaw, airborne: false,
      launched: false, unsupported: 0, stepTime: 0, stepY: 0, before: stopped };
    this.dynamicCollider(Rapier.ColliderDesc.capsule(pedestrianHalfHeight - 0.28, 0.28), pedestrian);
    // A portable save can receive its first jump before the integration pipeline has run.
    body.recomputeMassPropertiesFromColliders();
    this.pedestrians.push(pedestrian);
    return pedestrian;
  }

  clearVehicleExit(car: RigidVehicle, landing: Vector3, door: Vector3, airborne = false) {
    const center=car.body.translation();
    const floor=this.floor({...landing,y:center.y+1.15},3.20);
    if (!airborne && !floor) return false;
    const base = airborne ? landing.y : center.y + 1.15 - floor!.timeOfImpact;
    if (!airborne && (Math.abs(base-landing.y)>.40 || Math.abs(center.y-base)>1.85)) return false;
    const shape=new Rapier.Capsule(.54,.28);
    const position={...landing,y:base+.85};
    if (this.world.intersectionWithShape(position,identity,shape)) return false;
    const delta={x:landing.x-door.x,y:0,z:landing.z-door.z};
    return !this.world.castShape({...door,y:position.y},identity,delta,shape,.002,1,true,
      undefined,undefined,undefined,car.body);
  }

  private rightingContact(car: RigidVehicle, person: Vector3) {
    const {body, profile}=car;
    const normal=rotate(body.rotation(),up), heading=rotate(body.rotation(),forward);
    if (car.righting || profile.kind!=='car' || normal.y>.60 || magnitude(body.linvel())>1.1 || magnitude(body.angvel())>.65) return;
    const center=body.translation(), separation=subtract(person,center);
    if (Math.hypot(separation.x,separation.z)>4.4 || Math.abs(separation.y)>2.2) return;
    const reach=magnitude(separation);
    if (reach>.01 && this.world.castRay(new Rapier.Ray(person,scale(separation,-1/reach)),reach,true,
      Rapier.QueryFilterFlags.ONLY_FIXED)) return;
    return { normal, heading, separation };
  }

  canPushOverturnedCar(car: RigidVehicle, person: Vector3) {
    const contact = this.rightingContact(car, person);
    return !!contact && this.rightingClear(car, this.rightingAxis(car, contact));
  }

  private rightingAxis(car: RigidVehicle, contact: NonNullable<ReturnType<RigidWorld['rightingContact']>>) {
    const { normal, heading, separation } = contact;
    let axis=cross(normal,up);
    if (magnitude(axis)<.15) {
      const sign=dot(separation,rotate(car.body.rotation(),{x:1,y:0,z:0}))<0 ? -1:1;
      axis=scale(heading,sign);
    }
    return scale(axis,1/magnitude(axis));
  }

  private rightingClear(car: RigidVehicle, axis: Vector3, duration = .30) {
    const { body, profile } = car;
    const center = body.translation(), rotation = body.rotation(), velocity = body.linvel();
    const inclination = Math.acos(clamp(rotate(rotation, up).y, -1, 1));
    const sweep = Math.min(inclination, Math.max(1.8, magnitude(body.angvel())) * duration);
    const shape = new Rapier.Cuboid(profile.width / 2 + .035, (profile.height - .32) / 2 + .035, profile.length / 2 + .035);
    for (const fraction of [0, .35, .7, 1]) {
      const pose = turning(rotation, axis, sweep * fraction);
      const offset = rotate(pose, { x: 0, y: (profile.height + .32) / 2 - profile.centerHeight, z: 0 });
      const time = duration * fraction;
      const position = { x: center.x + offset.x + velocity.x * time,
        y: center.y + offset.y + Math.max(0, velocity.y) * time, z: center.z + offset.z + velocity.z * time };
      if (this.world.intersectionWithShape(position, pose, shape, Rapier.QueryFilterFlags.EXCLUDE_FIXED,
        undefined, undefined, body)) return false;
      // Also catch a closing vehicle before it crosses into the predicted shell.
      if (time > 0) {
        for (const other of this.vehicles) {
          if (other === car || other.body.isSleeping()) continue;
          const p = other.body.translation(), v = other.body.linvel();
          if (Math.hypot(p.x - position.x, p.z - position.z) > 11) continue;
          const relative = { x: position.x - v.x * time, y: position.y - v.y * time, z: position.z - v.z * time };
          if (this.world.intersectionWithShape(relative, pose, shape, Rapier.QueryFilterFlags.EXCLUDE_FIXED,
            undefined, undefined, body, collider => collider.parent()?.handle === other.body.handle)) return false;
        }
      }
    }
    return true;
  }

  pushOverturnedCar(car: RigidVehicle, person: Vector3) {
    const contact = this.rightingContact(car, person);
    if (!contact) return false;
    const {body, profile}=car;
    const axis = this.rightingAxis(car, contact);
    if (!this.rightingClear(car, axis)) return false;
    const inv=body.effectiveWorldInvInertia();
    const response=axis.x*(inv.m11*axis.x+inv.m12*axis.y+inv.m13*axis.z)+
      axis.y*(inv.m21*axis.x+inv.m22*axis.y+inv.m23*axis.z)+axis.z*(inv.m31*axis.x+inv.m32*axis.y+inv.m33*axis.z);
    if (response<=0) return false;
    const rollInertia=1/response;
    const roof = contact.normal.y < -.65;
    car.righting={axis,remaining:3};
    body.applyImpulse({x:0,y:profile.mass*(roof ? 2.3 : .75),z:0},true);
    body.applyTorqueImpulse(scale(axis,Math.sqrt(2*rollInertia*profile.mass*gravity*profile.width*(roof ? .55 : .19))),true);
    return true;
  }

  jumpPedestrian(p: RigidPedestrian, apex: number) {
    if (p.mode !== 'standing' || !p.grounded || p.launched || p.mantle) return false;
    const toward = magnitude(p.target) > .15 ? p.target : rotate(course(p.yaw),forward);
    p.mantle = findMantle(this.world,p.body,toward,apex);
    if (p.mantle) {
      p.heading = p.yaw = Math.atan2(p.mantle.inward.x,p.mantle.inward.z);
      p.body.setRotation(course(p.yaw),true);
      p.grounded = false;
      p.stepTime = 0;
      return true;
    }
    p.grounded = false;
    p.jumpStart = {y:p.body.translation().y-pedestrianHalfHeight,apex};
    p.launched = p.airborne = true;
    p.stepTime = 0;
    p.body.applyImpulse({ x: 0, y: p.body.mass() * Math.sqrt(2 * gravity * apex), z: 0 }, true);
    return true;
  }

  remove(actor: Movable) {
    if ('controller' in actor) {
      this.world.removeVehicleController(actor.controller);
      this.vehicles.splice(this.vehicles.indexOf(actor), 1);
    } else {
      if (actor.ragdoll) {
        this.clearRagdoll(actor.ragdoll);
        actor.body = actor.ragdoll.capsule;
      }
      this.pedestrians.splice(this.pedestrians.indexOf(actor), 1);
    }
    for (let i = 0; i < actor.body.numColliders(); i++) this.owners.delete(actor.body.collider(i).handle);
    this.world.removeRigidBody(actor.body);
  }

  /** A route supplies steering and pedals while the body keeps its physical state. */
  setRoute(car: RigidVehicle, points: Route['points'], speed = 6) {
    car.route = points.length ? { points, speed, next: 0 } : undefined;
  }

  private guide(car: RigidVehicle, route: Route) {
    const position = car.body.translation();
    let target = route.points[route.next];
    if (Math.hypot(target.x - position.x, target.z - position.z) < 3.5) {
      route.next = (route.next + 1) % route.points.length;
      target = route.points[route.next];
    }
    const direction = rotate(car.rotation, forward);
    const heading = Math.atan2(direction.x, direction.z);
    const delta = Math.atan2(target.x - position.x, target.z - position.z) - heading;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    const desired = route.speed * Math.max(0.25, 1 - Math.abs(angle) / 2.3);
    const speed = dot(car.body.linvel(), direction);
    car.input = { throttle: clamp((desired - speed) * 0.48, 0, 0.48), steer: clamp(angle * 1.65, -1, 1),
      brake: clamp((speed - desired) * 0.55, 0, 0.7) };
  }

  private drive(car: RigidVehicle) {
    const { body, controller, profile } = car;
    car.rotation = body.rotation();
    if (car.righting) {
      const push=car.righting, normal=rotate(car.rotation,up);
      const angular = body.angvel();
      push.remaining-=rigidStep;
      const onWheels = car.wheelMounts.filter((_, index) => controller.wheelIsInContact(index)).length >= 3;
      if (push.remaining<=0 || normal.y > .985 && onWheels && Math.hypot(angular.x, angular.z) < .25) car.righting=undefined;
      else {
        const tilt=cross(normal,up);
        const inclination = Math.acos(clamp(normal.y,-1,1));
        const axis=magnitude(tilt)>.035 ? scale(tilt,1/magnitude(tilt)) : push.axis;
        const clear = this.rightingClear(car, axis);
        if (!clear) car.righting = undefined;
        const speed=dot(angular,axis), demand=!clear || inclination < .06 ? 0 : Math.min(3.2,inclination*3.3);
        const torque=clamp((demand-speed)*profile.mass*2.7,-profile.mass*4.5,profile.mass*9.5);
        body.applyTorqueImpulse(scale(axis,torque*rigidStep),true);
      }
    }
    car.impactRecovery=Math.max(0,car.impactRecovery-rigidStep);
    if (!car.impactRecovery) car.sideImpact=false;
    const yielding=car.impactRecovery>0 && (car.autonomous || !!car.route);
    if (car.route && !yielding) this.guide(car, car.route);
    const throttle = yielding ? 0 : finite(car.input.throttle, 0), steer = yielding ? 0 : finite(car.input.steer, 0);
    const brake = yielding ? 0 : finite(car.input.brake, 0), handbrake = yielding ? 0 : finite(car.input.handbrake, 0);
    if (body.isSleeping()) {
      // The native controller applies suspension impulses with wake_up=false.
      // Skip them until motion resumes so an idle car cannot bank hidden velocity.
      if (Math.abs(throttle) < 1e-5 && Math.abs(steer) < 1e-5) return;
      body.wakeUp();
    }
    const velocity = body.linvel();
    const speed = dot(velocity, rotate(car.rotation, forward));
    const groundSpeed = Math.hypot(velocity.x, velocity.z);
    const model = profile.model === undefined ? undefined : vazProfiles[profile.model];
    const target = clamp(steer, -1, 1) * Math.min(profile.maxSteer,
      Math.atan2(profile.wheelbase * (model?.lateralDemand ?? (profile.kind === 'car' ? 6.8 : 3.6)), Math.max(1, groundSpeed ** 2)));
    car.steering += clamp(target - car.steering, -profile.steerRate * rigidStep, profile.steerRate * rigidStep);
    const radius = Math.abs(car.steering) < 1e-5 ? Infinity : profile.wheelbase / Math.tan(Math.abs(car.steering));
    const sign = Math.sign(car.steering);
    const opposing = throttle * speed < -0.15;
    const pedal = Math.max(clamp(brake, 0, 1), opposing ? 0.62 : 0);
    const turbo = !!car.input.turbo && !car.autonomous && !car.parkingBrake && profile.kind === 'car' && throttle > 0 && !opposing;
    const limiter = throttle < 0 ? profile.reverseLimit : turbo ? 200 / 3.6 : profile.forwardLimit;
    const requested = clamp(throttle, -1, 1) * Math.min(profile.driveForce, profile.power / Math.max(2, Math.abs(speed)));
    const boost = turbo ? Math.min(profile.mass * 3.2, 145000 / Math.max(2, Math.abs(speed))) * throttle : 0;
    const pos = body.translation();
    const waterY = this.waterLevel?.(pos);
    const submergedDepth = waterY !== undefined ? waterY - (pos.y - profile.centerHeight) : 0;
    const engineFlooded = submergedDepth > 0.58;
    const engineForce = !pedal && !yielding && !engineFlooded ? (finite(car.propulsion, requested) + boost) *
      clamp((limiter - Math.abs(speed)) / 1.2, 0, 1) : 0;
    const coasting = model || Math.abs(speed) < 0.2 ? 0 : Math.min(profile.mass * .20, Math.abs(speed) * profile.mass / rigidStep);
    const parkingSideTraction = !!car.parkingBrake && !car.righting;
    if (parkingSideTraction !== !!car.parkingSideTraction) {
      for (let i = 0; i < car.wheelMounts.length; i++) controller.setWheelSideFrictionStiffness(i, parkingSideTraction ? 0 : 1);
      car.parkingSideTraction = parkingSideTraction;
    }
    let planted = 0, surfaceResistance = 0;
    const gripCache = car.wheelGripCache ??= car.wheelMounts.map(() => ({ x: NaN, z: NaN, grip: 0.96 }));
    for (let index = 0; index < car.wheelMounts.length; index++) {
      const front = index < 2;
      const ground = controller.wheelGroundObject(index);
      const point = controller.wheelContactPoint(index);
      let grip: number;
      if (point && this.wheelGrip) {
        const cached = gripCache[index];
        if (Math.abs(point.x - cached.x) < 0.15 && Math.abs(point.z - cached.z) < 0.15) {
          grip = cached.grip;
        } else {
          grip = this.wheelGrip(point);
          cached.x = point.x; cached.z = point.z; cached.grip = grip;
        }
      } else {
        grip = this.terrainGrip.get(ground?.handle ?? -1) ?? 0.96;
      }
      const inContact = controller.wheelIsInContact(index);
      if (inContact) {
        planted++;
        surfaceResistance += grip >= .9 ? .013 : grip >= .7 ? .022 : .050;
      }
      const steering = front ? sign * Math.atan2(profile.wheelbase, radius - sign * car.wheelMounts[index].x) : 0;
      controller.setWheelSteering(index, steering);
      const powered = front === profile.driveFront;
      const normalLoad = inContact ? Math.max(0, finite(controller.wheelSuspensionForce(index), 0)) : 0;
      const effectiveGrip = grip * (model?.grip ?? 1);
      const gripLimit = car.suspensionSolved ? normalLoad * effectiveGrip : Infinity;
      controller.setWheelEngineForce(index, powered ? clamp(engineForce / 2, -gripLimit, gripLimit) : 0);
      const brakeShare = model ? (front ? model.frontBrakeShare : 1 - model.frontBrakeShare) / 2 : .25;
      const brakeDemand = coasting / 4 + profile.brakeForce * (pedal * brakeShare + (front ? 0 : handbrake * .4));
      const absScale = pedal > .05 && handbrake < .05 && groundSpeed > 2.5 ? 0.91 : 1;
      const tyreBrake = !car.suspensionSolved ? brakeDemand
        : inContact ? Math.min(brakeDemand, normalLoad * effectiveGrip * absScale)
        : Math.min(brakeDemand, profile.mass * 0.25);
      controller.setWheelBrake(index, tyreBrake * rigidStep);
      // A sliding tyre has less available force than one still gripping the road.
      let skid=0;
      if (profile.kind === 'bus' && car.sideImpact && point) {
        const lateral=rotate(car.rotation,{x:Math.cos(steering),y:0,z:-Math.sin(steering)});
        skid=clamp((Math.abs(dot(body.velocityAtPoint(point),lateral))-.65)/3,0,1);
      }
      controller.setWheelFrictionSlip(index, effectiveGrip * (1-.32*skid) * (front ? 1 : 1 - 0.68 * handbrake));
    }
    const aero = model?.aeroDrag ?? profile.aeroDrag ?? 0;
    if (groundSpeed > .05 && (model || planted > 0 && aero > 0)) {
      const rolling = model
        ? (planted ? surfaceResistance / 4 * profile.mass * gravity : 0)
        : (planted ? Math.max(0, surfaceResistance / 4 - .013) * profile.mass * gravity : 0);
      const resistance = aero * groundSpeed ** 2 + rolling;
      if (resistance > 0) {
        const ratio = Math.min(profile.mass, resistance * rigidStep / groundSpeed);
        body.applyImpulse({ x: -velocity.x * ratio, y: 0, z: -velocity.z * ratio }, true);
      }
    }
    if (submergedDepth > 0) {
      const hullHeight = Math.min(profile.height * 0.72, 1.15);
      const sub = clamp(submergedDepth / hullHeight, 0, 1);
      const buoyancy = profile.mass * gravity * 0.88 * sub;
      const speed3d = magnitude(velocity);
      const hydroGain = Math.min(0.45 * profile.mass / rigidStep, (2.4 + 1.65 * speed3d) * profile.mass * sub);
      body.applyImpulse({
        x: -velocity.x * hydroGain * rigidStep,
        y: (buoyancy - velocity.y * hydroGain * 1.25) * rigidStep,
        z: -velocity.z * hydroGain * rigidStep,
      }, true);
      const spin = body.angvel();
      const angDamp = Math.min(0.35, 3.2 * sub * rigidStep);
      if (angDamp > 0) body.setAngvel({ x: spin.x * (1 - angDamp), y: spin.y * (1 - angDamp), z: spin.z * (1 - angDamp) }, false);
      car.submerged = (car.submerged ?? 0) + (submergedDepth > 0.75 ? rigidStep : 0);
    } else if (waterY === undefined && car.suspensionSolved && planted >= 3 && Math.abs(velocity.y) < 1.2) {
      car.submerged = 0;
      const dir = rotate(car.rotation, forward);
      car.lastDryPose = { x: pos.x, y: pos.y - profile.centerHeight, z: pos.z, yaw: Math.atan2(dir.x, dir.z) };
    }
    controller.updateVehicle(rigidStep, Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC);
    // Rapier applies side impulses at 10% of the contact patch's vertical lever arm.
    // Restore the omitted moment using its solved, traction-limited impulse. This
    // transfers load across the suspension without adding any linear momentum.
    const chassisUp = rotate(car.rotation, up), center = body.worldCom();
    for (let i = 0; i < car.wheelMounts.length; i++) {
      const impulse = controller.wheelSideImpulse(i);
      if (!impulse || !controller.wheelIsInContact(i)) continue;
      const normal = controller.wheelContactNormal(i)!, point = controller.wheelContactPoint(i)!;
      const steering = controller.wheelSteering(i) ?? 0;
      const axle = rotate(car.rotation, { x: -Math.cos(steering), y: 0, z: Math.sin(steering) });
      const tangent = subtract(axle, scale(normal, dot(axle,normal)));
      const length = magnitude(tangent);
      if (length < 1e-4) continue;
      const lever = scale(chassisUp, .9 * dot(chassisUp,subtract(point,center)));
      body.applyTorqueImpulse(cross(lever,scale(tangent,impulse/length)),false);
    }
    car.suspensionSolved = true;
    for (let i = 0; i < car.wheelRoll.length; i++) car.wheelRoll[i] = finite(controller.wheelRotation(i), car.wheelRoll[i]);
  }

  private holdParkingBrake(car: RigidVehicle) {
    const { body, controller, profile } = car;
    if (!car.parkingBrake || car.righting || !car.suspensionSolved) {
      car.parkingAnchor = undefined;
      return;
    }
    if (body.isSleeping()) return;
    const rotation = body.rotation(), heading = rotate(rotation, forward);
    const modelGrip = profile.model === undefined ? 1 : vazProfiles[profile.model].grip;
    // Resolve the locked rear tyres after the contact solver has applied external impulses.
    // Free front wheels still roll. A tyre that loses support contributes no brake impulse.
    const patches = Array.from({ length: 2 }, () => ({ point: { x: 0, y: 0, z: 0 }, load: 0, grip: 0, wheels: 0 }));
    const plane = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < car.wheelMounts.length; i++) {
      const point = controller.wheelContactPoint(i), normal = controller.wheelContactNormal(i);
      if (!controller.wheelIsInContact(i) || !point || !normal || normal.y < .45) continue;
      const ground = controller.wheelGroundObject(i);
      const cached = car.wheelGripCache?.[i];
      let grip: number;
      if (this.wheelGrip) {
        if (cached && Math.abs(point.x - cached.x) < 0.15 && Math.abs(point.z - cached.z) < 0.15) grip = cached.grip;
        else {
          grip = this.wheelGrip(point);
          if (cached) { cached.x = point.x; cached.z = point.z; cached.grip = grip; }
        }
      } else {
        grip = this.terrainGrip.get(ground?.handle ?? -1) ?? .96;
      }
      const load = clamp(finite(controller.wheelSuspensionForce(i), 0), 0, profile.mass * gravity * 1.05);
      if (load <= 0) continue;
      const patch = patches[i < 2 ? 0 : 1];
      patch.point.x += point.x * load; patch.point.y += point.y * load; patch.point.z += point.z * load;
      plane.x += normal.x * load; plane.y += normal.y * load; plane.z += normal.z * load;
      patch.load += load;
      patch.grip += load * grip * modelGrip * rigidStep;
      patch.wheels++;
    }
    const [front, rear] = patches;
    if (!(front.load + rear.load)) {
      car.parkingAnchor = undefined;
      return;
    }
    const normal = scale(plane, 1 / magnitude(plane));
    const projected = subtract(heading, scale(normal, dot(heading, normal)));
    if (magnitude(projected) < 1e-4) return;
    const tangent = scale(projected, 1 / magnitude(projected)), lateral = cross(normal, tangent);
    const center = body.worldCom();
    const anchor = car.parkingAnchor ??= { position: center, heading: tangent };
    const error = subtract(center, anchor.position), velocity = body.linvel();
    // Bias small displacement accumulated within the contact step back into adhesion.
    // Release the patch once a greater force slides it. No pose or body velocity is assigned.
    const requested = (axis: Vector3) => -profile.mass * (dot(velocity, axis) + clamp(dot(error, axis) * 12, -.6, .6));
    const longitudinal = requested(tangent), sideways = requested(lateral);
    const maxBrake = Math.min(rear.grip, rear.wheels * profile.brakeForce * .4 * rigidStep);
    const appliedBrake = clamp(longitudinal, -maxBrake, maxBrake);
    const rearLateral = Math.sqrt(Math.max(0, rear.grip ** 2 - appliedBrake ** 2));
    const maxSide = front.grip + rearLateral;
    const appliedSide = clamp(sideways, -maxSide, maxSide);
    const tangentialTravel = Math.hypot(dot(error, tangent), dot(error, lateral));
    const slipping = Math.hypot(dot(velocity, tangent), dot(velocity, lateral)) > .24;
    if ((Math.abs(sideways) > maxSide || Math.abs(longitudinal) > maxBrake) &&
      (slipping && tangentialTravel > .035 || tangentialTravel > .14)) car.parkingAnchor = undefined;
    const frontPoint = front.load ? scale(front.point, 1 / front.load) : undefined;
    const rearPoint = rear.load ? scale(rear.point, 1 / rear.load) : undefined;
    let frontSide = maxSide ? appliedSide * front.grip / maxSide : 0;
    if (frontPoint && rearPoint) {
      const frontArm = dot(cross(subtract(frontPoint, center), lateral), normal);
      const rearArm = dot(cross(subtract(rearPoint, center), lateral), normal);
      const yawError = Math.atan2(dot(cross(anchor.heading, tangent), normal), dot(anchor.heading, tangent));
      const yawSpeed = dot(body.angvel(), normal);
      if (Math.abs(frontArm - rearArm) > .5) {
        const requiredTorque = -profile.yawInertia * (yawSpeed + clamp(yawError * 12, -.6, .6));
        const wantedFront = (requiredTorque - rearArm * appliedSide) / (frontArm - rearArm);
        const min = Math.max(-front.grip, appliedSide - rearLateral);
        const max = Math.min(front.grip, appliedSide + rearLateral);
        frontSide = clamp(wantedFront, min, max);
        if (Math.abs(yawError) > .16 && Math.abs(yawSpeed) > .40 && Math.abs(wantedFront - frontSide) > .01)
          car.parkingAnchor = undefined;
      }
    }
    if (frontPoint) body.applyImpulseAtPoint(scale(lateral, frontSide), frontPoint, false);
    if (rearPoint) {
      const along = scale(tangent, appliedBrake), across = scale(lateral, appliedSide - frontSide);
      body.applyImpulseAtPoint({ x: along.x + across.x, y: along.y + across.y, z: along.z + across.z },
        rearPoint, false);
    }
  }

  private floor(position: Vector3, reach = 1.42) {
    const hit = this.world.castRayAndGetNormal(new Rapier.Ray(position, down), reach, true,
      Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC);
    return hit && hit.normal.y > 0.60 ? hit : undefined;
  }

  private upright(p: RigidPedestrian) {
    p.body.setAngvel(stopped, true);
    p.body.setRotation(course(p.yaw), true);
    p.body.setLinearDamping(.12);
    p.body.lockRotations(true, true);
    p.heading = p.yaw;
    p.lastDirections = undefined;
    p.recoveryFloor = undefined;
    p.getUp = undefined;
    p.interruptedRise = undefined;
    p.moveBeforeRise = undefined;
    p.interruptedAt = undefined;
    p.escape = undefined;
    p.escapeOrigin = undefined;
    p.pinnedTime = undefined;
    p.pinnedOrigin = undefined;
    p.bailoutSeed = undefined;
    p.mode = 'standing';
    p.age = 0;
  }

  private clearRagdoll(rig: HumanRagdoll) {
    for (const segment of rig.bodies.values()) this.owners.delete(segment.collider(0).handle);
    removeRagdoll(this.world,rig);
  }

  private riseClear(p: RigidPedestrian, position: Vector3, floor: number, width = .305) {
    let clear = true;
    this.world.intersectionsWithShape({ ...position, y: floor + pedestrianHalfHeight + .036 }, identity,
      new Rapier.Capsule(pedestrianHalfHeight + .025 - width, width), () => { clear = false; return false; },
      Rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined,
      collider => this.owners.get(collider.handle) !== p);
    return clear;
  }

  private escapeSpace(p: RigidPedestrian, position: Vector3, ground: number, clearance: number, heading?: number) {
    let nearest: Vector3 | undefined;
    for (const radius of [.46, .76, 1.18, 1.68, 2.2, 2.8]) {
      for (let edge = 0; edge < (heading === undefined ? 12 : 5); edge++) {
        const delta = Math.ceil(edge / 2) * (edge % 2 === 0 ? -1 : 1);
        const turn = (heading ?? p.yaw) + (heading === undefined ? edge : delta) * Math.PI / 6;
        const probe = { x: position.x + Math.sin(turn) * radius, y: position.y + .45,
          z: position.z + Math.cos(turn) * radius };
        const floor = this.floor(probe, 2);
        if (!floor) continue;
        const y = probe.y - floor.timeOfImpact;
        if (p.moveBeforeRise && radius < .76 || Math.abs(y - ground) > .36 || !this.riseClear(p, probe, y, clearance)) continue;
        nearest ??= probe;
        const path = subtract({ ...probe, y: Math.max(position.y, y + .23) }, position);
        const hit = this.world.castShape(position, identity, path, new Rapier.Ball(.135), 0, .98, false,
          Rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined,
          collider => this.owners.get(collider.handle) !== p && collider.handle !== floor.collider.handle);
        if (!hit) return probe;
      }
    }
    // The current pelvis can be against a bumper, which invalidates every straight
    // sweep. Continue toward a valid destination using contact-driven limb motion.
    return nearest;
  }

  private findUnpinnedSpot(p: RigidPedestrian, position: Vector3, ground: number): Vector3 | undefined {
    for (const radius of [1.35, 1.85, 2.4, 3.0, 3.8]) {
      for (let edge = 0; edge < 12; edge++) {
        const turn = p.yaw + edge * Math.PI / 6;
        const probe = { x: position.x + Math.sin(turn) * radius, y: position.y + .95, z: position.z + Math.cos(turn) * radius };
        const floor = this.floor(probe, 2.6);
        if (!floor) continue;
        const y = probe.y - floor.timeOfImpact;
        if (Math.abs(y - ground) > .38 || !this.riseClear(p, probe, y, .58)) continue;
        return { x: probe.x, y, z: probe.z };
      }
    }
    return undefined;
  }

  private recover(p: RigidPedestrian) {
    if (!p.ragdoll) {
      p.ragdoll = createHumanRagdoll(this.world, p.body, p.bailoutSeed, p.restoredJoints);
      p.restoredJoints = undefined;
      for (const body of p.ragdoll.bodies.values()) this.owners.set(body.collider(0).handle,p);
      p.body = p.ragdoll.pelvis;
      p.mode = 'falling';
    }
    const rig = p.ragdoll, pelvis = rig.pelvis, position = pelvis.translation(), velocity = pelvis.linvel();
    const floor = this.floor(position, 1.75);
    const grounded = floor && floor.timeOfImpact < .48;
    const ground = floor && position.y - floor.timeOfImpact;
    const clearance = p.mode === 'rising' ? .49 : .49 + Math.min(3,p.interruptedRise ?? 0) * .075;
    const clear = ground !== undefined && this.riseClear(p, position, ground, clearance);
    if (p.mode === 'rising' && (!clear || p.contactImpulse > 60)) {
      p.mode = 'falling';
      p.age = p.quiet = 0;
      p.getUp = undefined;
      p.interruptedRise = (p.interruptedRise ?? 0) + 1;
      p.moveBeforeRise = true;
      p.escapeOrigin = { x: position.x, y: position.y, z: position.z };
      p.interruptedAt = { ...position };
    }
    if (p.mode === 'falling') {
      p.quiet = grounded && magnitude(velocity) < .8 ? p.quiet + rigidStep : 0;
      if (!floor || ground === undefined || p.age < .72) return;
      const origin = p.escapeOrigin ?? p.interruptedAt;
      const movedClear = origin !== undefined && Math.hypot(position.x - origin.x, position.z - origin.z) >= .68;
      if (p.moveBeforeRise && clear && (
        movedClear ||
        (p.escape && Math.hypot(p.escape.x - position.x, p.escape.z - position.z) < .17)
      )) {
        p.moveBeforeRise = false;
        p.escapeOrigin = undefined;
        p.interruptedAt = undefined;
      }
      if ((!clear || p.moveBeforeRise || !grounded && floor.timeOfImpact < 1.6) && p.age > .9 && magnitude(velocity) < 2.2) {
        const torsoPos = rig.bodies.get('torso')!.translation();
        const hasRoofOver = (pt: Vector3) => Boolean(this.world.castRay(
          new Rapier.Ray({ x: pt.x, y: ground + .08, z: pt.z }, up), .88, true,
          Rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined,
          collider => this.owners.get(collider.handle) !== p && collider.handle !== floor.collider.handle,
        ));
        const overheadPinned = !clear && hasRoofOver(position) && hasRoofOver(torsoPos);
        if (overheadPinned && magnitude(velocity) < 1.85) {
          if (!p.pinnedOrigin || Math.hypot(position.x - p.pinnedOrigin.x, position.z - p.pinnedOrigin.z) > .75) {
            p.pinnedOrigin = { ...position };
            p.pinnedTime = 0;
          } else {
            p.pinnedTime = (p.pinnedTime ?? 0) + rigidStep;
          }
          if ((p.pinnedTime ?? 0) >= 3.5) {
            const safe = this.findUnpinnedSpot(p, position, ground);
            if (safe) {
              const delta = { x: safe.x - position.x, y: Math.max(0, safe.y + .24 - position.y), z: safe.z - position.z };
              for (const body of [...rig.bodies.values(), ...rig.frames]) {
                const cur = body.translation();
                body.setTranslation({ x: cur.x + delta.x, y: cur.y + delta.y, z: cur.z + delta.z }, true);
                body.setLinvel(stopped, true);
                body.setAngvel(stopped, true);
              }
              p.pinnedTime = 0;
              p.pinnedOrigin = undefined;
              p.escape = undefined;
              p.escapeOrigin = undefined;
              p.moveBeforeRise = false;
              p.interruptedAt = undefined;
              p.quiet = .25;
              return;
            }
          }
        } else if (!overheadPinned) {
          p.pinnedTime = Math.max(0, (p.pinnedTime ?? 0) - rigidStep * 2);
          if (!p.pinnedTime) p.pinnedOrigin = undefined;
        } else {
          p.pinnedTime = Math.max(0, (p.pinnedTime ?? 0) - rigidStep * .5);
        }
        const still = magnitude(velocity) < .12;
        const steer = grounded && Math.hypot(p.target.x, p.target.z) > .5;
        if ((steer || !p.escape || still && !p.moveBeforeRise) && Math.round(p.age / rigidStep) % 28 === 0) {
          // If steering directly into an obstacle leaves the ragdoll wedged for > 2 s,
          // open the escape search to all 360 degrees so it can crawl sideways out from under a wheel.
          const heading = steer && !(!clear && p.quiet > 2.0) ? Math.atan2(p.target.x, p.target.z) : undefined;
          p.escape = this.escapeSpace(p, position, ground, clearance, heading) ?? p.escape;
        }
        if (p.escape) {
          const pull = subtract(p.escape, position);
          const planar = Math.hypot(pull.x, pull.z);
          if (planar > .08) {
            const wedged = !clear && p.quiet > .65;
            const boost = wedged && p.quiet > 1.80 ? 1 + Math.min(.42, (p.quiet - 1.80) * .35) : 1;
            const force = { x: 685 * boost * pull.x / planar - velocity.x * 490,
              y: 198 * boost, z: 685 * boost * pull.z / planar - velocity.z * 490 };
            pelvis.applyImpulse(scale(force, rigidStep * .63), true);
            rig.bodies.get('torso')!.applyImpulse(scale(force, rigidStep * .37), true);
            if (wedged) {
              // Free limbs caught against a wheel or bumper before attempting to stand.
              for (const name of ['armL', 'armR', 'thighL', 'thighR'] as const) {
                const limb = rig.bodies.get(name)!;
                const motion = limb.linvel();
                limb.applyImpulse({ x: (245 * boost * pull.x / planar - 82 * motion.x) * rigidStep,
                  y: 0, z: (245 * boost * pull.z / planar - 82 * motion.z) * rigidStep }, true);
              }
              if (p.quiet > 1.80) {
                for (const name of ['forearmL', 'forearmR', 'shinL', 'shinR'] as const) {
                  const limb = rig.bodies.get(name)!;
                  const motion = limb.linvel();
                  limb.applyImpulse({ x: (115 * pull.x / planar - 45 * motion.x) * rigidStep,
                    y: 26 * rigidStep, z: (115 * pull.z / planar - 45 * motion.z) * rigidStep }, true);
                }
              }
            }
          }
        }
        return;
      }
      if (!grounded || p.moveBeforeRise || p.quiet < .18) return;
      p.escape = undefined;
      p.pinnedTime = 0;
      p.pinnedOrigin = undefined;
      const facing = rotate(pelvis.rotation(), forward), long = rotate(pelvis.rotation(), up);
      const prone = facing.y < 0;
      p.yaw = Math.atan2(prone ? -long.x : long.x, prone ? -long.z : long.z);
      p.getUp = { prone, tilt: Math.atan2(-facing.y, Math.hypot(facing.x,facing.z)), height: floor.timeOfImpact,
        anchor: position };
      p.mode = 'rising';
      p.age = 0;
    }
    const rise = p.getUp;
    if (!rise || ground === undefined) return;
    const target = getUpRoot(p.age, p.yaw, rise.prone, rise.tilt, rise.height);
    const q = pelvis.rotation(), t = target.rotation;
    const delta = {
      x: -t.w * q.x + t.x * q.w - t.y * q.z + t.z * q.y,
      y: -t.w * q.y + t.x * q.z + t.y * q.w - t.z * q.x,
      z: -t.w * q.z - t.x * q.y + t.y * q.x + t.z * q.w,
      w: t.w*q.w + t.x*q.x + t.y*q.y + t.z*q.z,
    };
    const spin = pelvis.angvel(), sign = delta.w < 0 ? -1 : 1;
    const motor = (err: number, rate: number) => rigidStep * clamp(err * sign * 270 - rate * 27, -130, 130);
    pelvis.applyTorqueImpulse({ x: motor(delta.x, spin.x), y: motor(delta.y, spin.y), z: motor(delta.z, spin.z) }, true);
    const error = ground + target.height - position.y;
    const lift = clamp(gravity * .78 + error * 99 - velocity.y * 17, 0, 36);
    const anchor = p.interruptedRise ? rise.anchor : position;
    const brace = (distance: number, speed: number) => clamp(distance * 850 - speed * 235, -245, 245);
    for (const body of [pelvis, rig.bodies.get('torso')!]) {
      body.applyImpulse({ x: brace(anchor.x - position.x, velocity.x) * rigidStep,
        y: pedestrianMass * rigidStep * lift * (body === pelvis ? .65 : .35),
        z: brace(anchor.z - position.z, velocity.z) * rigidStep }, true);
    }
    if (p.age < getUpDuration || Math.abs(error) > .07 || magnitude(velocity) > .65 ||
        rotate(q, up).y < .95 || !this.riseClear(p, position, ground)) return;
    p.body = rig.capsule;
    this.clearRagdoll(rig);
    p.ragdoll = undefined;
    p.body.setTranslation({ ...position, y: ground + pedestrianHalfHeight + .01 }, true);
    p.body.setLinvel(velocity, true);
    p.body.setEnabled(true);
    this.upright(p);
  }

  private applyPedestrianWater(p: RigidPedestrian): boolean {
    const pos = p.body.translation();
    const waterY = this.waterLevel?.(pos);
    const footOffset = p.ragdoll ? .22 : pedestrianHalfHeight;
    const depth = waterY !== undefined ? waterY - (pos.y - footOffset) : 0;
    if (depth > 0) {
      const sub = clamp(depth / 1.48, 0, 1);
      const vel = p.body.linvel();
      const speed = magnitude(vel);
      const dragRate = Math.min(.55 / rigidStep, (2.8 + 1.85 * speed) * sub);
      const buoyAccel = gravity * 1.12 * sub;
      if (p.ragdoll) {
        for (const body of p.ragdoll.bodies.values()) {
          const bv = body.linvel(), m = body.mass();
          body.applyImpulse({
            x: -bv.x * dragRate * m * rigidStep,
            y: (buoyAccel - bv.y * dragRate) * m * rigidStep,
            z: -bv.z * dragRate * m * rigidStep,
          }, true);
        }
      } else {
        p.body.applyImpulse({
          x: -vel.x * dragRate * pedestrianMass * rigidStep,
          y: (buoyAccel - vel.y * dragRate) * pedestrianMass * rigidStep,
          z: -vel.z * dragRate * pedestrianMass * rigidStep,
        }, true);
      }
      p.submerged = (p.submerged ?? 0) + (depth > .85 ? rigidStep : 0);
      if (p.id === 'player' && p.submerged >= 2.5 && p.lastDryPose &&
          Math.hypot(p.lastDryPose.x - pos.x, p.lastDryPose.z - pos.z) < 220) {
        const dry = p.lastDryPose;
        if (p.ragdoll) {
          p.body = p.ragdoll.capsule;
          this.clearRagdoll(p.ragdoll);
          p.ragdoll = undefined;
          p.body.setEnabled(true);
        }
        p.yaw = dry.yaw;
        p.body.setTranslation({ x: dry.x, y: dry.y + pedestrianHalfHeight + .02, z: dry.z }, true);
        p.body.setLinvel(stopped, true);
        p.submerged = 0;
        p.flightPose = undefined;
        this.upright(p);
        return true;
      }
    } else if (waterY === undefined && p.mode === 'standing' && p.grounded) {
      p.submerged = 0;
      p.lastDryPose = { x: pos.x, y: pos.y - pedestrianHalfHeight, z: pos.z, yaw: p.yaw };
    }
    return false;
  }

  private balance(p: RigidPedestrian) {
    p.age += rigidStep;
    if (this.applyPedestrianWater(p)) return;
    if (p.mode !== 'standing') { this.recover(p); return; }
    const flight = p.flightPose;
    if (flight) {
      if (flight.source === 'road') p.body.setLinearDamping(0);
      const velocity = p.body.linvel();
      const speed = magnitude(velocity);
      const pressure = clamp(-velocity.y / 24, 0, 1);
      const acceleration = rotate(course(p.yaw), {
        x: -(flight.bank ?? 0) * pressure * 3.5, y: 0, z: (flight.pitch ?? 0) * pressure * 3.1,
      });
      const drag = flight.source === 'road' ? .00062 * speed : .035 * pressure;
      p.body.applyImpulse(scale({ x: acceleration.x - velocity.x * drag,
        y: Math.min(5.7, velocity.y ** 2 * .0037) * pressure,
        z: acceleration.z - velocity.z * drag }, pedestrianMass * rigidStep), true);
      return;
    }
    const { body } = p;
    const velocity = body.linvel(), position = body.translation();
    if (!p.mantle && p.launched && p.jumpStart && this.ticks%4 === 0 &&
        position.y-pedestrianHalfHeight-p.jumpStart.y > .25 && velocity.y > -1.5) {
      p.mantle=findMantle(this.world,body,p.target,p.jumpStart.apex,p.jumpStart.y);
      if (p.mantle) {
        p.heading=p.yaw=Math.atan2(p.mantle.inward.x,p.mantle.inward.z);
        body.setRotation(course(p.yaw),true);
        p.jumpStart=undefined;
      }
    }
    if (p.mantle) {
      const climb = p.mantle;
      const backing = dot(p.target,climb.inward) < -.5;
      const expected = mantleFeet(climb);
      if (backing || !mantleLandingClear(this.world,body,climb) ||
          Math.hypot(expected.x-position.x,expected.y+pedestrianHalfHeight-position.y,expected.z-position.z) > .34) {
        p.mantle = undefined;
      } else {
        climb.time = Math.min(mantleDuration,climb.time+rigidStep);
        const next = mantleFeet(climb);
        const aimY = next.y + pedestrianHalfHeight;
        body.setLinvel({x:clamp((next.x-position.x)/rigidStep,-3,3),
          y:clamp((aimY-position.y)/rigidStep+gravity*rigidStep,-2,4.5),
          z:clamp((next.z-position.z)/rigidStep,-3,3)},true);
        if (climb.time >= mantleDuration) p.mantle = undefined;
        return;
      }
    }
    if (Math.abs(p.yaw - p.heading) > 1e-4) {
      body.setRotation(course(p.yaw), false);
      p.heading = p.yaw;
    }
    const pace = Math.hypot(p.target.x, p.target.z);
    p.stepTime = Math.max(0, p.stepTime - rigidStep);
    const floor = this.floor(position);
    if (p.grounded && !p.launched && !p.stepTime && pace > 0.1 && floor) {
      // Narrow nosings may put two distinct risers within the capsule's reach.
      // Select the first accessible tread, then probe again as the player ascends.
      const riseAt = (distance: number) => {
        const ahead = this.floor({ x: position.x + p.target.x * distance/pace,
          y: position.y + .26, z: position.z + p.target.z * distance/pace });
        return ahead ? floor.timeOfImpact + .26 - ahead.timeOfImpact : 0;
      };
      let rise = riseAt(.43);
      if (rise > .255) {
        for (const near of [.20,.28,.36]) {
          const tread = riseAt(near);
          if (tread > .045 && tread <= .255) { rise = tread; break; }
        }
      }
      if (rise > .045 && rise <= .255) {
        p.stepY = position.y - floor.timeOfImpact + rise + pedestrianHalfHeight + .014;
        p.stepTime = .25;
      }
    }
    const stepVelocity = clamp((p.stepY - position.y) * 16, -0.38, 1.82);
    const lift = p.stepTime > 0 ? clamp(gravity + (stepVelocity - velocity.y) * 54, -18, 80) : 0;
    const advance = p.grounded || p.stepTime > 0 ? 17 : 3.6;
    const supportDrive = p.grounded && pace > 0.1 ? 3.4 / pace : 0;
    const accelerateX = (p.target.x - velocity.x) * 40 + p.target.x * supportDrive;
    const accelerateZ = (p.target.z - velocity.z) * 40 + p.target.z * supportDrive;
    body.applyImpulse({ x: rigidStep * pedestrianMass * clamp(accelerateX, -advance, advance),
      y: rigidStep * pedestrianMass * lift,
      z: rigidStep * pedestrianMass * clamp(accelerateZ, -advance, advance) }, true);
  }

  private updateSupport(p: RigidPedestrian) {
    if (p.mode !== 'standing' || p.mantle) { p.grounded = p.airborne = p.launched = false; return; }
    const position = p.body.translation(), velocity = p.body.linvel();
    const floor = this.floor(position);
    const clearance = (floor?.timeOfImpact ?? Infinity) - pedestrianHalfHeight;
    let supported = clearance < (p.grounded ? .085 : .05);
    if (!supported && !p.launched && Math.abs(velocity.y)<.65) {
      // A rounded heel can already rest on the edge while the centre ray still sees the lower floor.
      const hit = this.world.castShape({ ...position,y:position.y-.54+.045 },identity,down,
        new Rapier.Ball(.275),.001,.105,true,Rapier.QueryFilterFlags.ONLY_FIXED);
      supported = !!hit && hit.normal1.y > .48;
    }
    p.grounded = supported && Math.abs(velocity.y) < .65;
    if (p.grounded) {
      p.jumpStart=undefined;
      p.unsupported = 0;
      p.airborne = p.launched = false;
    } else {
      p.unsupported += rigidStep;
      p.airborne = p.launched || (!p.stepTime && p.unsupported > 0.12 && clearance > 0.17 && velocity.y < -0.44);
    }
  }

  private solve() {
    for (const vehicle of this.vehicles) this.drive(vehicle);
    let hasRagdoll = false;
    for (const pedestrian of this.pedestrians) {
      this.balance(pedestrian);
      if (pedestrian.ragdoll) {
        hasRagdoll = true;
        const crawling = !pedestrian.getUp && !!pedestrian.escape && !pedestrian.flightPose;
        driveHumanRagdoll(pedestrian.ragdoll, pedestrian.getUp ? getUpPose(pedestrian.age, pedestrian.getUp.prone)
          : crawling ? crawlPose(pedestrian.age, pedestrian.quiet > 1.25) : undefined,
        crawling && pedestrian.quiet > .65);
      }
      pedestrian.before = pedestrian.body.linvel();
    }
    if (hasRagdoll) {
      this.world.step(this.contacts, {
        filterContactPair: (a,b) => {
          const owner = this.owners.get(a);
          const parents = owner && 'mode' in owner && owner.ragdoll?.parents;
          return parents && (parents.get(a) === b || parents.get(b) === a) ? null : Rapier.SolverFlags.COMPUTE_IMPULSE;
        },
        filterIntersectionPair: () => true,
      });
    } else {
      this.world.step(this.contacts);
    }
    for (const vehicle of this.vehicles) this.holdParkingBrake(vehicle);
    this.ticks++;
    this.contacts.drainContactForceEvents(event => {
      const a = this.owners.get(event.collider1()), b = this.owners.get(event.collider2());
      if (a === b) return;
      const impulse = event.totalForceMagnitude() * rigidStep;
      if (a && b && 'profile' in a && 'profile' in b) {
        const severity = impulse / Math.min(a.profile.mass,b.profile.mass);
        if (severity>1.7) {
          const reaction=clamp(.32+.085*severity,.45,1.35);
          const direction=event.maxForceDirection();
          for (const car of [a,b]) {
            car.impactRecovery=Math.max(car.impactRecovery,reaction);
            const lateral=rotate(car.body.rotation(),{x:1,y:0,z:0});
            if (Math.abs(dot(lateral,direction))>.55) car.sideImpact=true;
          }
        }
      }
      for (const actor of [a, b]) {
        if (!actor) continue;
        actor.impactImpulse = Math.max(actor.impactImpulse, impulse);
        actor.contactImpulse = Math.max(actor.contactImpulse, impulse);
        if (!('mode' in actor) || actor.mode === 'falling' || impulse <= 44) continue;
        const other = actor === a ? b : a;
        const vehicleStrike = Boolean(other && 'profile' in other);
        if (!vehicleStrike) {
          if (other) continue;
          const fallSpeed = -actor.before.y;
          const deltaVy = actor.body.linvel().y - actor.before.y;
          const highDrop = fallSpeed > 10.5 && (impulse > pedestrianMass * 6.5 || deltaVy > 8.5);
          const violentCrash = magnitude(actor.before) > 13.5 && impulse > pedestrianMass * 10.5;
          if (!highDrop && !violentCrash) continue;
        }
        const capsule = actor.body.collider(0), otherCollider = this.world.getCollider(actor === a ? event.collider2() : event.collider1());
        let point: Vector3 | undefined;
        this.world.contactPair(capsule, otherCollider, contact => {
          point ??= contact.numSolverContacts() ? contact.solverContactPoint(0) ?? undefined : undefined;
        });
        const center = actor.body.translation();
        point ??= { ...center, y: center.y - 0.22 };
        if (vehicleStrike && magnitude((other as RigidVehicle).body.velocityAtPoint(point)) < 1.1) continue;
        const received = scale(subtract(actor.body.linvel(), actor.before), pedestrianMass);
        const contactTorque = cross(subtract(point, center), received);
        // A struck standing capsule also pivots over its supported foot during the first impact;
        // a pure vertical high-drop tumbles forward along its heading rather than balancing upright.
        const footTorque = actor.grounded ? cross({ x: 0, y: -0.42, z: 0 }, scale(received, -0.36)) : stopped;
        let torque = { x: contactTorque.x + footTorque.x, y: contactTorque.y, z: contactTorque.z + footTorque.z };
        if (!vehicleStrike && magnitude(torque) < 18) {
          const tumble = rotate(course(actor.yaw), { x: 42, y: 0, z: 14 });
          torque = { x: torque.x + tumble.x, y: torque.y + 4, z: torque.z + tumble.z };
        }
        actor.body.lockRotations(false, true);
        actor.body.applyTorqueImpulse(scale(torque, Math.min(1, 116 / (magnitude(torque) || 1))), true);
        actor.mantle = undefined;
        actor.flightPose = undefined;
        actor.mode = 'falling';
        actor.age = actor.quiet = 0;
        actor.stepTime = 0;
      }
    });
    for (const p of this.pedestrians) {
      if (p.ragdoll) stabilizeHumanRagdoll(p.ragdoll);
      this.updateSupport(p);
      if (p.mode !== 'standing' || !p.grounded || p.target.x || p.target.z || p.contactImpulse > 22) continue;
      const speed = p.body.linvel();
      if (Math.hypot(speed.x, speed.z) < 0.12) p.body.setLinvel({ x: 0, y: speed.y, z: 0 }, false);
    }
  }

  step(dt = rigidStep) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const actor of this.vehicles) actor.contactImpulse = 0;
    for (const actor of this.pedestrians) actor.contactImpulse = 0;
    this.remainder += Math.min(dt, 0.15);
    const totalSubsteps = Math.floor((this.remainder + 1e-10) / rigidStep);
    let substep = 0;
    while (this.remainder + 1e-10 >= rigidStep) {
      this.remainder = Math.max(0, this.remainder - rigidStep);
      substep++;
      this.beforeSubstep?.(substep, Math.max(1, totalSubsteps));
      this.solve();
    }
  }

  dispose() {
    for (const car of this.vehicles) this.world.removeVehicleController(car.controller);
    this.contacts.free();
    this.world.free();
  }
}

export function rigidPose(body: RigidBody) {
  const position = body.translation(), rotation = body.rotation();
  return { position, rotation, velocity: body.linvel(), spin: body.angvel(), upright: rotate(rotation, up).y };
}

export function rigidVehicleFrame(car: RigidVehicle) {
  const { controller, profile } = car;
  const pose = rigidPose(car.body);
  return { ...pose, brake: car.input.brake, model: profile.model, centerHeight: profile.centerHeight,
    wheels: car.wheelMounts.map((mount, i) => {
      const steering = finite(controller.wheelSteering(i), 0);
      const planted = car.suspensionSolved && controller.wheelIsInContact(i);
      const point = planted && profile.kind === 'car' ? controller.wheelContactPoint(i) : null;
      let slip = 0;
      if (point) {
        const velocity = car.body.velocityAtPoint(point);
        const forward = rotate(pose.rotation, { x: Math.sin(steering), y: 0, z: Math.cos(steering) });
        const lateral = rotate(pose.rotation, { x: Math.cos(steering), y: 0, z: -Math.sin(steering) });
        slip = Math.atan2(Math.abs(dot(velocity, lateral)), Math.max(.5, Math.abs(dot(velocity, forward))));
      }
      return {
        x: mount.x, z: mount.z,
        y: mount.y - clamp(car.suspensionSolved ? finite(controller.wheelSuspensionLength(i), profile.suspension) : profile.suspension,
          Math.max(.035, profile.suspension - .27), profile.suspension + .27),
        steering, slip, roll: car.wheelRoll[i], planted, load: finite(controller.wheelSuspensionForce(i), 0),
      };
    }) };
}

export type RigidVehicleFrame = ReturnType<typeof rigidVehicleFrame>;

export function rigidSpeed(car: RigidVehicle) {
  return dot(car.body.linvel(), rotate(car.body.rotation(), forward));
}
