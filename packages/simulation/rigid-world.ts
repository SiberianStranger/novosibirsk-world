import Rapier, { type Collider, type ColliderDesc, type DynamicRayCastVehicleController, type RigidBody } from 'rapier-rigid';
import { clamp, starterCar } from './car-physics';
import { sedan } from './car-ground';
import { urbanBus } from './bus-driving';
import type { DriveInput } from './driving';

export const rigidStep = 1 / 120;
const gravity = 9.81;
const identity = { x: 0, y: 0, z: 0, w: 1 };
export type Vector3 = { x: number; y: number; z: number };
export type Quaternion = Vector3 & { w: number };
type Pose = Vector3 & { yaw: number };
type GroundBox = { center: Vector3; size: Vector3; rotation?: Quaternion; grip?: number };
export const zeroDrive: DriveInput = { throttle: 0, steer: 0, brake: 0 };

export function rotate(q: Quaternion, v: Vector3): Vector3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx };
}

const course = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
const magnitude = ({ x, y, z }: Vector3) => Math.hypot(x, y, z);
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const forward = { x: 0, y: 0, z: 1 };
const up = { x: 0, y: 1, z: 0 };

type VehicleProfile = {
  mass: number; width: number; length: number; height: number; centerHeight: number;
  wheelbase: number; track: number; wheelRadius: number; suspension: number; stiffness: number;
  driveForce: number; power: number; brakeForce: number; maxSteer: number; steerRate: number;
  forwardLimit: number; reverseLimit: number; yawInertia: number; driveFront: boolean;
};

export const rigidSedan: VehicleProfile = {
  mass: starterCar.mass, width: sedan.bodyHalfWidth * 2, length: sedan.bodyHalfLength * 2, height: 1.46,
  centerHeight: starterCar.centreHeight, wheelbase: sedan.wheelbase, track: sedan.track, wheelRadius: sedan.wheelRadius,
  suspension: 0.34, stiffness: 35, driveForce: 5650, power: 87000, brakeForce: starterCar.maxBrakeForce,
  maxSteer: 0.55, steerRate: 1.40, forwardLimit: starterCar.maxSpeed, reverseLimit: starterCar.reverseSpeed,
  yawInertia: starterCar.yawInertia, driveFront: true,
};

export const rigidBus: VehicleProfile = {
  mass: urbanBus.mass, width: urbanBus.width, length: urbanBus.length, height: urbanBus.roofHeight, centerHeight: 1.34,
  wheelbase: urbanBus.wheelbase, track: 2.30, wheelRadius: 0.50, suspension: 0.41, stiffness: 31,
  driveForce: 19000, power: urbanBus.powerKw * 1000, brakeForce: 72000,
  maxSteer: urbanBus.steerLimit, steerRate: 0.82, forwardLimit: urbanBus.maxSpeed, reverseLimit: urbanBus.reverseSpeed,
  yawInertia: 106000, driveFront: false,
};

export type RigidVehicle = {
  id: string; body: RigidBody; profile: VehicleProfile; input: DriveInput;
  controller: DynamicRayCastVehicleController; steering: number; rotation: Quaternion;
  wheelMounts: Vector3[]; impactImpulse: number; contactImpulse: number; propulsion?: number; route?: Route;
};
export type RigidPedestrian = {
  id: string; body: RigidBody; mode: 'standing' | 'falling' | 'rising';
  age: number; quiet: number; target: Vector3; yaw: number; impactImpulse: number; contactImpulse: number; grounded: boolean;
};
type Route = { points: readonly { x: number; z: number }[]; speed: number; next: number };
export const pedestrianHalfHeight = 0.82;
const pedestrianMass = 78;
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

  constructor() {
    this.world.timestep = rigidStep;
    this.world.numSolverIterations = 8;
    this.world.maxCcdSubsteps = 4;
  }

  addGround({ center, size, rotation = identity, grip = 0.96 }: GroundBox) {
    const collider = this.world.createCollider(Rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setTranslation(center.x, center.y, center.z).setRotation(rotation).setFriction(grip).setRestitution(0.06));
    this.terrainGrip.set(collider.handle, grip);
    return collider;
  }

  addTerrain(vertices: Float32Array, indices: Uint32Array, origin: Vector3, grip = 0.96) {
    if (!indices.length) return undefined;
    const collider = this.world.createCollider(Rapier.ColliderDesc.trimesh(vertices, indices)
      .setTranslation(origin.x, origin.y, origin.z).setFriction(grip).setRestitution(0.06));
    this.terrainGrip.set(collider.handle, grip);
    return collider;
  }

  removeTerrain(collider: Collider) {
    this.terrainGrip.delete(collider.handle);
    this.world.removeCollider(collider, false);
  }

  private dynamicCollider(desc: ColliderDesc, actor: Movable) {
    const collider = this.world.createCollider(desc.setMass(0).setFriction('mode' in actor ? 0.32 : 0.72).setRestitution(0.12)
      .setActiveEvents(Rapier.ActiveEvents.CONTACT_FORCE_EVENTS), actor.body);
    this.owners.set(collider.handle, actor);
  }

  addVehicle(id: string, pose: Pose, profile = rigidSedan): RigidVehicle {
    const { mass, width, length, height, centerHeight, yawInertia, suspension, stiffness } = profile;
    const rotation = course(pose.yaw);
    const body = this.world.createRigidBody(Rapier.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y + centerHeight, pose.z).setRotation(rotation)
      .setAdditionalMassProperties(mass, { x: 0, y: 0, z: 0 }, {
        x: mass * (length ** 2 + height ** 2) / 13,
        y: yawInertia,
        z: mass * (width ** 2 + height ** 2) / 13,
      }, identity).setLinearDamping(0.046).setAngularDamping(0.16).setCcdEnabled(true));
    const controller = this.world.createVehicleController(body);
    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2;
    const mountY = profile.wheelRadius + suspension - gravity / (4 * stiffness) - centerHeight;
    const wheelMounts = [profile.wheelbase / 2, -profile.wheelbase / 2]
      .flatMap(z => [profile.track / 2, -profile.track / 2].map(x => ({ x, y: mountY, z })));
    const car: RigidVehicle = { id, body, controller, profile, steering: 0, rotation, wheelMounts, impactImpulse: 0,
      contactImpulse: 0, input: { ...zeroDrive } };
    this.vehicles.push(car);
    // The sill and bumpers leave open wheel arches below the continuous upper band.
    const lower = profile.driveFront ? 0.36 : 0.32;
    const belt = profile.driveFront ? 0.92 : 1.35;
    const arch = profile.wheelRadius + 0.11;
    const archTop = Math.min(belt - 0.05, 2 * profile.wheelRadius + 0.15), end = (length - 0.10) / 2;
    const shellBox = (wide: number, bottom: number, top: number, start: number, finish: number) => {
      if (finish - start <= 0.02 || top - bottom <= 0.02) return;
      this.dynamicCollider(Rapier.ColliderDesc.cuboid(wide / 2, (top - bottom) / 2, (finish - start) / 2)
        .setTranslation(0, (bottom + top) / 2 - centerHeight, (start + finish) / 2), car);
    };
    shellBox(width, archTop, belt, -end, end);
    shellBox(width * 0.76, lower, archTop, -end, end);
    for (const [start, finish] of [[-end, -profile.wheelbase / 2 - arch], [-profile.wheelbase / 2 + arch,
      profile.wheelbase / 2 - arch], [profile.wheelbase / 2 + arch, end]]) shellBox(width, lower, archTop, start, finish);
    this.dynamicCollider(Rapier.ColliderDesc.cuboid(width * (profile.driveFront ? 0.40 : 0.49),
      (height - belt) / 2, length * (profile.driveFront ? 0.28 : 0.49))
      .setTranslation(0, (belt + height) / 2 - centerHeight, profile.driveFront ? -0.10 : 0), car);
    wheelMounts.forEach((point, index) => {
      controller.addWheel(point, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, suspension, profile.wheelRadius);
      controller.setWheelSuspensionStiffness(index, stiffness);
      controller.setWheelSuspensionCompression(index, 4.8);
      controller.setWheelSuspensionRelaxation(index, 5.6);
      controller.setWheelMaxSuspensionTravel(index, profile.driveFront ? 0.22 : 0.27);
      controller.setWheelMaxSuspensionForce(index, mass * gravity * 1.05);
      controller.setWheelSideFrictionStiffness(index, 1.0);
    });
    return car;
  }

  addPedestrian(id: string, pose: Pose): RigidPedestrian {
    const body = this.world.createRigidBody(Rapier.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y + pedestrianHalfHeight, pose.z).setRotation(course(pose.yaw))
      .setAdditionalMassProperties(pedestrianMass, { x: 0, y: 0, z: 0 }, { x: 19, y: 3.1, z: 19 }, identity)
      .setCcdEnabled(true).setLinearDamping(0.12).setAngularDamping(0.2));
    const pedestrian: RigidPedestrian = { id, body, mode: 'standing', age: 0, quiet: 0, grounded: false,
      impactImpulse: 0, contactImpulse: 0, target: { x: 0, y: 0, z: 0 }, yaw: pose.yaw };
    this.dynamicCollider(Rapier.ColliderDesc.capsule(pedestrianHalfHeight - 0.28, 0.28), pedestrian);
    // A portable save can receive its first jump before the integration pipeline has run.
    body.recomputeMassPropertiesFromColliders();
    this.pedestrians.push(pedestrian);
    return pedestrian;
  }

  remove(actor: Movable) {
    if ('controller' in actor) {
      this.world.removeVehicleController(actor.controller);
      this.vehicles.splice(this.vehicles.indexOf(actor), 1);
    } else this.pedestrians.splice(this.pedestrians.indexOf(actor), 1);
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
    if (car.route) this.guide(car, car.route);
    const { throttle, steer, brake, handbrake = 0 } = car.input;
    if (body.isSleeping()) {
      // The native controller applies suspension impulses with wake_up=false.
      // Skip them until motion resumes so an idle car cannot bank hidden velocity.
      if (Math.abs(throttle) < 1e-5 && Math.abs(steer) < 1e-5) return;
      body.wakeUp();
    }
    const velocity = body.linvel();
    const speed = dot(velocity, rotate(car.rotation, forward));
    const groundSpeed = Math.hypot(velocity.x, velocity.z);
    const target = clamp(steer, -1, 1) * Math.min(profile.maxSteer,
      Math.atan2(profile.wheelbase * (profile.driveFront ? 6.8 : 3.6), Math.max(1, groundSpeed ** 2)));
    car.steering += clamp(target - car.steering, -profile.steerRate * rigidStep, profile.steerRate * rigidStep);
    const radius = Math.abs(car.steering) < 1e-5 ? Infinity : profile.wheelbase / Math.tan(Math.abs(car.steering));
    const sign = Math.sign(car.steering);
    const opposing = throttle * speed < -0.15;
    const pedal = Math.max(clamp(brake, 0, 1), opposing ? 0.62 : 0);
    const limiter = throttle < 0 ? profile.reverseLimit : profile.forwardLimit;
    const engineForce = !pedal ? (car.propulsion ?? clamp(throttle, -1, 1) *
      Math.min(profile.driveForce, profile.power / Math.max(2, Math.abs(speed)))) *
      clamp((limiter - Math.abs(speed)) / 1.2, 0, 1) : 0;
    const coasting = Math.abs(speed) < 0.2 ? 0 : Math.min(profile.mass * 0.20, Math.abs(speed) * profile.mass / rigidStep);
    for (let index = 0; index < car.wheelMounts.length; index++) {
      const front = index < 2;
      const ground = controller.wheelGroundObject(index);
      const point = controller.wheelContactPoint(index);
      const grip = point && this.wheelGrip ? this.wheelGrip(point) : this.terrainGrip.get(ground?.handle ?? -1) ?? 0.96;
      const steering = front ? sign * Math.atan2(profile.wheelbase, radius - sign * car.wheelMounts[index].x) : 0;
      controller.setWheelSteering(index, steering);
      controller.setWheelEngineForce(index, front === profile.driveFront ? engineForce / 2 : 0);
      controller.setWheelBrake(index, (coasting / 4 + profile.brakeForce * (pedal / 4 + (front ? 0 : handbrake * 0.4))) * rigidStep);
      controller.setWheelFrictionSlip(index, grip * (front ? 1 : 1 - 0.68 * handbrake));
    }
    controller.updateVehicle(rigidStep, Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC);
  }

  private balance(p: RigidPedestrian) {
    const { body } = p;
    const velocity = body.linvel(), spin = body.angvel(), position = body.translation();
    const upright = rotate(body.rotation(), up);
    const ground = this.world.castRay(new Rapier.Ray(position, { x: 0, y: -1, z: 0 }), 1.35, true,
      Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC);
    p.grounded = Boolean(ground && ground.timeOfImpact <= pedestrianHalfHeight + 0.13 && upright.y > 0.75 && Math.abs(velocity.y) < 0.6);
    p.age += rigidStep;
    if (p.mode === 'falling') {
      p.quiet = ground && magnitude(velocity) < 0.55 && magnitude(spin) < 1 ? p.quiet + rigidStep : 0;
      if (p.age > 0.65 && p.quiet > 0.32) {
        p.mode = 'rising';
        p.age = 0;
      } else return;
    }
    const recover = p.mode === 'rising';
    const tiltX = upright.y < -0.98 ? 1 : -upright.z;
    const torqueLimit = recover ? 270 : ground ? 1850 : 160;
    const spring = recover ? 640 : 3200, damping = recover ? 124 : 275;
    const heading = rotate(body.rotation(), forward);
    const yaw = p.yaw - Math.atan2(heading.x, heading.z);
    body.applyTorqueImpulse({
      x: rigidStep * clamp(tiltX * spring - spin.x * damping, -torqueLimit, torqueLimit),
      y: rigidStep * clamp(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 35 - spin.y * 15, -32, 32),
      z: rigidStep * clamp(upright.x * spring - spin.z * damping, -torqueLimit, torqueLimit),
    }, true);
    if (!ground) return;
    const pace = Math.hypot(p.target.x, p.target.z);
    if (!recover && p.grounded && pace > 0.1) {
      const reach = 0.36 / pace, probeHeight = 0.26;
      const ahead = this.world.castRay(new Rapier.Ray({ x: position.x + p.target.x * reach,
        y: position.y + probeHeight, z: position.z + p.target.z * reach }, { x: 0, y: -1, z: 0 }),
        pedestrianHalfHeight + probeHeight + 0.23, true, Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC);
      const rise = ahead ? ground.timeOfImpact + probeHeight - ahead.timeOfImpact : 0;
      if (rise > 0.055 && rise < 0.25) {
        // A walking step raises the body over a low riser without moving its position directly.
        const stepVelocity = Math.sqrt(2 * gravity * (rise + 0.035));
        body.applyImpulse({ x: 0, y: pedestrianMass * Math.max(0, stepVelocity - velocity.y), z: 0 }, true);
      }
    }
    const lift = recover ? clamp(gravity + (pedestrianHalfHeight - ground.timeOfImpact) * 25 - velocity.y * 7, 0, 18) : 0;
    const advance = recover ? 0 : 17;
    const supportDrive = p.grounded && pace > 0.1 ? 3.4 / pace : 0;
    const accelerateX = (p.target.x - velocity.x) * 40 + p.target.x * supportDrive;
    const accelerateZ = (p.target.z - velocity.z) * 40 + p.target.z * supportDrive;
    body.applyImpulse({ x: rigidStep * pedestrianMass * clamp(accelerateX, -advance, advance),
      y: rigidStep * pedestrianMass * lift,
      z: rigidStep * pedestrianMass * clamp(accelerateZ, -advance, advance) }, true);
    if (recover && upright.y > 0.987 && Math.abs(pedestrianHalfHeight - ground.timeOfImpact) < 0.08 && Math.abs(velocity.y) < 0.45) {
      p.mode = 'standing';
      p.age = 0;
    }
  }

  private solve() {
    for (const vehicle of this.vehicles) this.drive(vehicle);
    for (const pedestrian of this.pedestrians) this.balance(pedestrian);
    this.world.step(this.contacts);
    this.ticks++;
    this.contacts.drainContactForceEvents(event => {
      const a = this.owners.get(event.collider1()), b = this.owners.get(event.collider2());
      if (a === b) return;
      const impulse = event.totalForceMagnitude() * rigidStep;
      for (const actor of [a, b]) {
        if (!actor) continue;
        actor.impactImpulse = Math.max(actor.impactImpulse, impulse);
        actor.contactImpulse = Math.max(actor.contactImpulse, impulse);
        if (!('mode' in actor) || actor.mode === 'falling' || impulse <= 44) continue;
        const other = actor === a ? b : a;
        if (!other || !('profile' in other)) continue;
        const speed = magnitude(other.body.linvel()), swing = magnitude(other.body.angvel()) * other.profile.length / 2;
        if (Math.max(speed, swing) < 1.1) continue;
        actor.mode = 'falling';
        actor.age = actor.quiet = 0;
      }
    });
    for (const p of this.pedestrians) {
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
    while (this.remainder + 1e-10 >= rigidStep) {
      this.remainder = Math.max(0, this.remainder - rigidStep);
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
  return { ...rigidPose(car.body), brake: car.input.brake,
    wheels: car.wheelMounts.map((mount, i) => ({
      x: mount.x, z: mount.z, y: mount.y - (controller.wheelSuspensionLength(i) ?? profile.suspension),
      steering: controller.wheelSteering(i) ?? 0, roll: controller.wheelRotation(i) ?? 0,
      planted: controller.wheelIsInContact(i), load: controller.wheelSuspensionForce(i) ?? 0,
    })) };
}

export type RigidVehicleFrame = ReturnType<typeof rigidVehicleFrame>;

export function rigidSpeed(car: RigidVehicle) {
  return dot(car.body.linvel(), rotate(car.body.rotation(), forward));
}
