import Rapier, { type RigidBody } from 'rapier-rigid';
import type { StreetMap } from '../world/area';
import { obDeckAt } from '../world/ob-bridges';
import { tramModels, type TramFrame } from './tram';
import { railStock } from '../world/rail-stock';
import type { RailCarFrame } from './rail-service';
import { CityPhysicalTerrain } from './city-physical-terrain';
import { clamp, type DrivingSurface } from './car-physics';
import type { DriveInput, DrivePose } from './driving';
import type { RigidCheckpoint } from './rigid-checkpoint';
import { JUMP_APEX, walkerFeetHeight, walkerVerticalSpeed, type Walker } from './walk';
import { bailoutDirections, bailoutOrientations, ragdollDirections, ragdollLocalPose, ragdollOrientations } from './human-ragdoll';
import type { BailoutPose } from './bailout';
import { RigidWorld, rigidBus, rigidSedan, rigidVazProfiles, pedestrianHalfHeight, rigidVehicleFrame, rotate, zeroDrive,
  type Quaternion, type RigidPedestrian, type RigidVehicle, type RigidVehicleFrame, type Vector3 } from './rigid-world';
import type { VazModel } from './vaz-profiles';
import { streetCharacterBudget, type StreetCharacterFrame, type StreetCharacterIntent } from './street-character';
import { computeEffectiveWheelGrip, type GripClimateInput } from './weather-coupling';

type TerrainOptions = ConstructorParameters<typeof CityPhysicalTerrain>;
type Registration = DrivePose & { speed: number; sideways?: number; yawRate?: number; rigid?: RigidCheckpoint; model?: VazModel; occupied?: boolean };
type TrafficGoal = { x: number; z: number; speed: number };
type StreetFurnitureBox = {
  x: number; z: number; width: number; depth: number; yaw: number; bottom: number; top: number;
};
type CityRigidVehicleFrame = RigidVehicleFrame & {
  id: string; impactRecovery: number; steering: number; impact: number;
  yaw: number; speed: number; lateralSpeed: number;
};
export type CityRigidFrame = CityRigidVehicleFrame | undefined;
export const rigidTrafficRadius = 86;
const rebaseDistance = 256;
const gateRaisedLift = 2.35;
const vector = (x: number, y: number, z: number) => ({ x, y, z });
type RailKinematicMotion = {
  body: RigidBody;
  prevPos: Vector3;
  prevRot: Quaternion;
  targetPos: Vector3;
  targetRot: Quaternion;
};
type GateColliderState = {
  box: StreetFurnitureBox;
  closed: boolean;
  progress: number;
  collider: ReturnType<RigidWorld['addGround']>;
};
function lerpQuaternion(a: Quaternion, b: Quaternion, t: number): Quaternion {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = a.x + (b.x * sign - a.x) * t;
  const y = a.y + (b.y * sign - a.y) * t;
  const z = a.z + (b.z * sign - a.z) * t;
  const w = a.w + (b.w * sign - a.w) * t;
  const len = Math.hypot(x, y, z, w) || 1;
  return { x: x / len, y: y / len, z: z / len, w: w / len };
}
const gateKey = (b: StreetFurnitureBox) => `${Math.round(b.x * 50)}:${Math.round(b.z * 50)}:${Math.round(b.yaw * 1000)}`;

/** One world for all interactive traffic. Route and seat code supplies intent. */
export class CityRigidPhysics {
  readonly engine = new RigidWorld();
  readonly terrain: CityPhysicalTerrain;
  private readonly vehicles = new Map<string, RigidVehicle>();
  private readonly railBodies = new Map<string, RigidBody>();
  private readonly railMotions = new Map<string, RailKinematicMotion>();
  private origin = vector(0, 0, 0);
  private focus?: Vector3;
  private aircraftCollider?: ReturnType<RigidWorld['addGround']>;
  private aircraftPlacement?: {x:number;y:number;z:number;yaw:number};
  private streetFurniture: readonly StreetFurnitureBox[] = [];
  private railwayGates: readonly StreetFurnitureBox[] = [];
  private readonly gateStates = new Map<string, GateColliderState>();
  private readonly furnitureColliders = new Map<StreetFurnitureBox, ReturnType<RigidWorld['addGround']>>();
  private person?: RigidPedestrian;
  private readonly streetCharacters = new Map<string, { actor: RigidPedestrian; held: number }>();
  private streetFrames = new Map<string, StreetCharacterFrame>();
  private present = new Set<string>();
  private frameCache = new Map<string, CityRigidVehicleFrame>();
  private climate?: GripClimateInput;
  private lastGripWetness = 0;
  readonly stats = { promotions: 0, evictions: 0, rebases: 0, peakVehicles: 0 };

  constructor(private map: StreetMap, legacy: TerrainOptions[2], private region: TerrainOptions[3],
    surface: (x: number, z: number) => DrivingSurface) {
    this.terrain = new CityPhysicalTerrain(this.engine, map, legacy, region);
    this.engine.wheelGrip = point => {
      const state = this.absolute(point);
      const grip = surface(state.x, state.z);
      const dry = grip === 'asphalt' ? 0.96 : grip === 'paving' ? 0.77 : 0.53;
      return this.climate && ((this.climate.wetness ?? 0) > 0 || (this.climate.snowCover ?? 0) > 0 || (this.climate.roadIce ?? 0) > 0)
        ? computeEffectiveWheelGrip(dry, this.climate, grip)
        : dry;
    };
    this.engine.waterLevel = point => {
      const state = this.absolute(point);
      const level = this.terrain.waterLevelAt(state.x, state.z);
      return level === undefined ? undefined : level - this.origin.y;
    };
    this.engine.beforeSubstep = (substep, total) => {
      if (!this.railMotions.size) return;
      const alpha = substep / total;
      for (const { body, prevPos, prevRot, targetPos, targetRot } of this.railMotions.values()) {
        body.setNextKinematicTranslation({
          x: prevPos.x + (targetPos.x - prevPos.x) * alpha,
          y: prevPos.y + (targetPos.y - prevPos.y) * alpha,
          z: prevPos.z + (targetPos.z - prevPos.z) * alpha,
        });
        body.setNextKinematicRotation(lerpQuaternion(prevRot, targetRot, alpha));
      }
    };
  }

  setClimate(climate?: GripClimateInput) {
    this.climate = climate;
    const wetness = (climate?.wetness ?? 0) + (climate?.snowCover ?? 0) + (climate?.roadIce ?? 0);
    if (Math.abs(wetness - this.lastGripWetness) >= 0.015) {
      this.lastGripWetness = wetness;
      for (const car of this.vehicles.values()) car.wheelGripCache = undefined;
    }
  }

  private local(position: Vector3) { return vector(position.x - this.origin.x, position.y - this.origin.y, position.z - this.origin.z); }
  private absolute(position: Vector3) { return vector(position.x + this.origin.x, position.y + this.origin.y, position.z + this.origin.z); }

  /** Optical query in axle/world coordinates. The ray parameter is the
   * forward distance, including for the non-unit rays at the edge of a fan. */
  lightRay(origin:Vector3,direction:Vector3,range:number,vehicle?:string){
    if (!this.focus) return range;
    const exclude=vehicle ? this.vehicles.get(vehicle)?.body : undefined;
    const hit=this.engine.world.castRay(new Rapier.Ray(this.local(origin),direction),range,true,
      vehicle ? Rapier.QueryFilterFlags.EXCLUDE_SENSORS : Rapier.QueryFilterFlags.ONLY_FIXED,
      undefined,undefined,exclude);
    return hit ? Math.max(0,hit.timeOfImpact-.14) : range;
  }

  begin({ x, z }: { x: number; z: number }) {
    const y = this.map.elevation(x, z);
    if (!this.focus || Math.hypot(x - this.origin.x, z - this.origin.z) > rebaseDistance || Math.abs(y - this.origin.y) > 96) {
      const next = vector(Math.round(x / 32) * 32, Math.round(y / 32) * 32, Math.round(z / 32) * 32);
      const dx = this.origin.x - next.x, dy = this.origin.y - next.y, dz = this.origin.z - next.z;
      // Translate all native frames together. Velocities, local orientations, and contact manifolds remain invariant.
      const bodies = [...this.engine.vehicles.map(car => car.body), ...this.railBodies.values()];
      for (const car of this.engine.vehicles) {
        const anchor = car.parkingAnchor?.position;
        if (anchor) {
          anchor.x += dx;
          anchor.y += dy;
          anchor.z += dz;
        }
        if (car.lastDryPose) {
          car.lastDryPose.x += dx;
          car.lastDryPose.y += dy;
          car.lastDryPose.z += dz;
        }
        if (car.wheelGripCache) {
          for (const entry of car.wheelGripCache) {
            entry.x += dx;
            entry.z += dz;
          }
        }
      }
      for (const motion of this.railMotions.values()) {
        motion.prevPos = vector(motion.prevPos.x + dx, motion.prevPos.y + dy, motion.prevPos.z + dz);
        motion.targetPos = vector(motion.targetPos.x + dx, motion.targetPos.y + dy, motion.targetPos.z + dz);
      }
      for (const person of this.engine.pedestrians) {
        if (person.jumpStart) person.jumpStart.y += dy;
        if (person.mantle) for (const pt of [person.mantle.start,person.mantle.edge,person.mantle.landing]) {
          pt.x += dx; pt.y += dy; pt.z += dz;
        }
        if (person.recoveryFloor !== undefined) person.recoveryFloor += dy;
        if (person.escape) person.escape = vector(person.escape.x + dx, person.escape.y + dy, person.escape.z + dz);
        if (person.pinnedOrigin) person.pinnedOrigin = vector(person.pinnedOrigin.x + dx, person.pinnedOrigin.y + dy, person.pinnedOrigin.z + dz);
        if (person.interruptedAt) person.interruptedAt = vector(person.interruptedAt.x + dx, person.interruptedAt.y + dy, person.interruptedAt.z + dz);
        if (person.lastDryPose) {
          person.lastDryPose.x += dx;
          person.lastDryPose.y += dy;
          person.lastDryPose.z += dz;
        }
        if (person.getUp) {
          const { x: ax, y: ay, z: az } = person.getUp.anchor;
          person.getUp.anchor = vector(ax + dx, ay + dy, az + dz);
        }
        if (person.ragdoll) bodies.push(person.ragdoll.capsule, ...person.ragdoll.bodies.values(), ...person.ragdoll.frames);
        else bodies.push(person.body);
      }
      for (const body of bodies) {
        const previous = this.absolute(body.translation());
        body.setTranslation(vector(previous.x - next.x, previous.y - next.y, previous.z - next.z), false);
      }
      if (this.aircraftCollider) {
        const t = this.aircraftCollider.translation();
        this.aircraftCollider.setTranslation(vector(t.x + dx, t.y + dy, t.z + dz));
      }
      this.origin = next;
      this.frameCache.clear();
      this.terrain.rebase(vector(dx, dy, dz));
      for (const collider of this.furnitureColliders.values()) {
        const t = collider.translation();
        collider.setTranslation(vector(t.x + dx, t.y + dy, t.z + dz));
      }
      for (const gate of this.gateStates.values()) {
        const t = gate.collider.translation();
        gate.collider.setTranslation(vector(t.x + dx, t.y + dy, t.z + dz));
      }
      this.stats.rebases++;
    }
    this.focus = vector(x, y, z);
    const positions: Vector3[] = [];
    const streamer = this.region as (typeof this.region & { update?(x: number, z: number): void }) | undefined;
    for (const car of this.vehicles.values()) {
      const pos = this.absolute(car.body.translation());
      positions.push(pos);
      const vel = car.body.linvel(), speed = Math.hypot(vel.x, vel.z);
      if (speed > 15) {
        const lookTime = Math.min(1.4, 84 / speed);
        const ahead = vector(pos.x + vel.x * lookTime, pos.y, pos.z + vel.z * lookTime);
        positions.push(ahead);
        streamer?.update?.(ahead.x, ahead.z);
      }
    }
    this.terrain.sync(this.focus, this.origin, positions);
    this.present.clear();
  }

  setParkedAircraft(pose: {x:number;y:number;z:number;yaw:number} | undefined) {
    // The aircraft has a single stationary cabin collider only while nearby on the ground.
    const before=this.aircraftPlacement;
    if (before && pose && before.x===pose.x && before.y===pose.y && before.z===pose.z && before.yaw===pose.yaw) return;
    if (this.aircraftCollider) this.engine.removeTerrain(this.aircraftCollider);
    this.aircraftCollider=undefined;
    this.aircraftPlacement=undefined;
    if (!pose) return;
    this.aircraftPlacement={x:pose.x,y:pose.y,z:pose.z,yaw:pose.yaw};
    this.aircraftCollider=this.engine.addGround({
      center:this.local(vector(pose.x,pose.y+1.55,pose.z)),size:vector(2.27,2.1,4.45),
      rotation:{x:0,y:Math.sin(pose.yaw/2),z:0,w:Math.cos(pose.yaw/2)},
    });
  }

  syncTrams(frames: readonly TramFrame[], railCars: readonly RailCarFrame[] = []) {
    if (!frames.length && !railCars.length && !this.railBodies.size) return;
    const active = [
      ...frames.filter(frame => this.near(frame)).map(frame => ({ ...frame,
        ...tramModels[frame.model], pitch: 0 })),
      ...railCars.filter(car => this.near(car)).map(car => ({
        ...car, width: railStock[car.model].bodyWidthM, length: railStock[car.model].bodyLengthM,
        roof: railStock[car.model].interior ? railStock[car.model].interior!.ceilingY + .20 : 4.25,
      })),
    ];
    const ids = new Set<string>(active.map(frame => frame.id));
    for (const [id, body] of this.railBodies) {
      if (ids.has(id)) continue;
      this.engine.world.removeRigidBody(body);
      this.railBodies.delete(id);
      this.railMotions.delete(id);
    }
    for (const frame of active) {
      const pose = this.local(vector(frame.x, frame.y, frame.z));
      const sy = Math.sin(frame.yaw / 2), cy = Math.cos(frame.yaw / 2);
      const sp = Math.sin(-frame.pitch / 2), cp = Math.cos(frame.pitch / 2);
      const rotation = { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
      let body = this.railBodies.get(frame.id);
      const existingMotion = this.railMotions.get(frame.id);
      if (!body || !existingMotion) {
        body = this.engine.world.createRigidBody(Rapier.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(pose.x,pose.y,pose.z).setRotation(rotation));
        this.engine.world.createCollider(Rapier.ColliderDesc.cuboid(frame.width / 2 - .035,
          (frame.roof - .32) / 2, frame.length / 2 - .07).setTranslation(0, (frame.roof + .32) / 2, 0)
          .setFriction(.51).setRestitution(.05),body);
        this.railBodies.set(frame.id,body);
        this.railMotions.set(frame.id, {
          body,
          prevPos: { ...pose },
          prevRot: { ...rotation },
          targetPos: { ...pose },
          targetRot: { ...rotation },
        });
        body.setNextKinematicTranslation(pose);
        body.setNextKinematicRotation(rotation);
      } else {
        const curPos = body.translation(), curRot = body.rotation();
        existingMotion.prevPos = vector(curPos.x, curPos.y, curPos.z);
        existingMotion.prevRot = { x: curRot.x, y: curRot.y, z: curRot.z, w: curRot.w };
        existingMotion.targetPos = { ...pose };
        existingMotion.targetRot = { ...rotation };
      }
    }
  }

  private hasNearbyDynamicActor(x: number, z: number, radius = 18) {
    for (const car of this.vehicles.values()) {
      const p = this.absolute(car.body.translation());
      if (Math.hypot(p.x - x, p.z - z) <= radius) return true;
    }
    if (this.person) {
      const p = this.absolute(this.person.body.translation());
      if (Math.hypot(p.x - x, p.z - z) <= radius) return true;
    }
    for (const { actor } of this.streetCharacters.values()) {
      const p = this.absolute(actor.body.translation());
      if (Math.hypot(p.x - x, p.z - z) <= radius) return true;
    }
    return false;
  }

  private gateZoneOccupied(box: StreetFurnitureBox) {
    const center = this.local(vector(box.x, box.bottom + 0.65, box.z));
    const rot = { x: 0, y: Math.sin(box.yaw / 2), z: 0, w: Math.cos(box.yaw / 2) };
    const probe = new Rapier.Cuboid(box.width / 2 + 0.14, 0.85, box.depth / 2 + 0.30);
    return Boolean(this.engine.world.intersectionWithShape(center, rot, probe, Rapier.QueryFilterFlags.ONLY_DYNAMIC));
  }

  private advanceRailwayGates(dt: number) {
    if (!this.gateStates.size || !Number.isFinite(dt) || dt <= 0) return;
    for (const [key, state] of [...this.gateStates]) {
      const prev = state.progress;
      if (state.closed) {
        const cap = state.progress < 0.35 && this.gateZoneOccupied(state.box) ? 0.22 : 1;
        state.progress = Math.min(cap, state.progress + dt / 1.8);
      } else {
        state.progress = Math.max(0, state.progress - dt / 1.1);
      }
      if (state.progress <= 0 && !state.closed) {
        this.engine.removeTerrain(state.collider);
        this.gateStates.delete(key);
        continue;
      }
      if (Math.abs(state.progress - prev) > 1e-5) {
        const lift = (1 - state.progress) * gateRaisedLift;
        const b = state.box;
        state.collider.setTranslation(this.local(vector(b.x, (b.top + b.bottom) / 2 + lift, b.z)));
      }
    }
  }

  syncRailwayGates(boxes: readonly StreetFurnitureBox[]) {
    if (boxes.length === this.railwayGates.length && boxes.every((b, i) => {
      const prev = this.railwayGates[i];
      return prev.x === b.x && prev.z === b.z && prev.width === b.width && prev.depth === b.depth &&
        prev.yaw === b.yaw && prev.bottom === b.bottom && prev.top === b.top;
    })) return;
    this.railwayGates = boxes;
    const wanted = new Map<string, StreetFurnitureBox>();
    for (const box of boxes) wanted.set(gateKey(box), box);
    for (const [key, state] of [...this.gateStates]) {
      if (!wanted.has(key)) {
        if (!this.hasNearbyDynamicActor(state.box.x, state.box.z)) {
          this.engine.removeTerrain(state.collider);
          this.gateStates.delete(key);
        } else {
          state.closed = false;
        }
      }
    }
    for (const [key, box] of wanted) {
      const existing = this.gateStates.get(key);
      if (existing) {
        existing.box = box;
        existing.closed = true;
        const lift = (1 - existing.progress) * gateRaisedLift;
        existing.collider.setTranslation(this.local(vector(box.x, (box.top + box.bottom) / 2 + lift, box.z)));
        continue;
      }
      const animate = this.hasNearbyDynamicActor(box.x, box.z);
      const progress = animate ? 0.05 : 1;
      const lift = (1 - progress) * gateRaisedLift;
      const collider = this.engine.addGround({
        center: this.local(vector(box.x, (box.top + box.bottom) / 2 + lift, box.z)),
        size: vector(box.width, box.top - box.bottom, box.depth),
        rotation: { x: 0, y: Math.sin(box.yaw / 2), z: 0, w: Math.cos(box.yaw / 2) },
      });
      this.gateStates.set(key, { box, closed: true, progress, collider });
    }
  }

  syncStreetFurniture(boxes: readonly StreetFurnitureBox[]) {
    this.streetFurniture = boxes;
    const current = new Set(boxes);
    for (const [box, collider] of this.furnitureColliders) {
      if (current.has(box)) continue;
      this.engine.removeTerrain(collider);
      this.furnitureColliders.delete(box);
    }
    for (const box of current) {
      if (this.furnitureColliders.has(box)) continue;
      const collider = this.engine.addGround({
        center: this.local(vector(box.x, (box.top + box.bottom) / 2, box.z)),
        size: vector(box.width, box.top - box.bottom, box.depth),
        rotation: { x: 0, y: Math.sin(box.yaw / 2), z: 0, w: Math.cos(box.yaw / 2) },
      });
      this.furnitureColliders.set(box, collider);
    }
  }

  near({ x, z }: { x: number; z: number }) {
    return !!this.focus && Math.hypot(x - this.focus.x, z - this.focus.z) <= rigidTrafficRadius;
  }

  demote(id: string) {
    const car = this.vehicles.get(id), focus = this.focus;
    if (!car || !focus) return false;
    const pos = this.absolute(car.body.translation());
    if (Math.hypot(pos.x - focus.x, pos.z - focus.z) < 108) return false;
    const frame = this.frame(id);
    if (!frame || frame.upright < 0.985 || Math.abs(frame.velocity.y) > 0.16 || Math.hypot(frame.spin.x, frame.spin.z) > 0.22 ||
        frame.wheels.filter(wheel => wheel.planted).length < 3) return false;
    this.remove(id);
    this.stats.evictions++;
    return true;
  }

  clearVehicleExit(id: string, landing: {x:number;z:number;feet?:number}, door: {x:number;z:number;feet?:number}) {
    const car=this.vehicles.get(id);
    if (!car) return true;
    const point=(p:typeof landing)=>this.local(vector(p.x,p.feet ?? this.map.supportElevation(p.x,p.z,this.absolute(car.body.translation()).y),p.z));
    return this.engine.clearVehicleExit(car,point(landing),point(door),landing.feet !== undefined);
  }

  vehiclePointVelocity(id: string, local: Vector3) {
    const body = this.vehicles.get(id)?.body;
    if (!body) return;
    const center = body.translation(), offset = rotate(body.rotation(), local);
    return body.velocityAtPoint(vector(center.x + offset.x, center.y + offset.y, center.z + offset.z));
  }

  private rightingTarget(point: {x:number;z:number}) {
    const person=this.person;
    if (!person || person.mode!=='standing' || !person.grounded) return;
    const position=person.body.translation(), worldPosition=this.absolute(position);
    if (Math.hypot(worldPosition.x-point.x,worldPosition.z-point.z)>.65) return;
    const candidates=[...this.vehicles.values()].filter(c=>c.profile.kind==='car' &&
      Math.hypot(c.body.translation().x-position.x,c.body.translation().z-position.z)<4.4);
    candidates.sort((a,b)=>Math.hypot(a.body.translation().x-position.x,a.body.translation().z-position.z)-
      Math.hypot(b.body.translation().x-position.x,b.body.translation().z-position.z));
    const car = candidates.find(candidate => this.engine.canPushOverturnedCar(candidate, position));
    return car && { car, position };
  }

  canRightOverturnedCar(point: { x: number; z: number }) {
    return !!this.rightingTarget(point);
  }

  rightOverturnedCar(point: { x: number; z: number }) {
    const target = this.rightingTarget(point);
    const ok = target ? this.engine.pushOverturnedCar(target.car, target.position) : false;
    if (ok && target) this.frameCache.delete(target.car.id);
    return ok;
  }

  hibernateParked(id: string) {
    const car = this.vehicles.get(id), focus = this.focus;
    if (!car || !focus) return false;
    const p = this.absolute(car.body.translation());
    if (Math.hypot(p.x - focus.x, p.z - focus.z) < 103 || !car.body.isSleeping()) return false;
    this.remove(id);
    this.stats.evictions++;
    return true;
  }

  private ready(id: string, value: Registration, kind: 'sedan' | 'bus') {
    const current = this.vehicles.get(id);
    if (current) return current;
    if (!this.map.covered(value.x, value.z)) return undefined;
    const profile = kind === 'bus' ? rigidBus : value.model === undefined ? rigidSedan : rigidVazProfiles[value.model];
    const supportHint=value.rigid?value.rigid.y-profile.centerHeight+.24:Infinity;
    const ground=this.map.supportElevation(value.x,value.z,supportHint);
    let y = value.rigid ? value.rigid.y - profile.centerHeight : ground;
    // A legacy checkpoint can contain a stationary, upright chassis buried below the city road.
    // Only repair that unsupported pose on a flat, driveable legacy footprint.
    if (value.rigid && value.rigid.y < ground + 0.10 && rotate(value.rigid.orientation, vector(0, 1, 0)).y > 0.98 &&
        Math.hypot(value.rigid.velocity.x, value.rigid.velocity.y, value.rigid.velocity.z) < 0.35 &&
        this.map.legacyCovered(value.x, value.z, profile.length / 2) && this.map.drivingOpen(value.x, value.z, profile.width / 2)) {
      const sin = Math.sin(value.yaw), cos = Math.cos(value.yaw);
      const supports = [-profile.wheelbase / 2, profile.wheelbase / 2].flatMap(z => [-profile.track / 2, profile.track / 2]
        .map(x => this.map.supportElevation(value.x + x * cos + z * sin, value.z - x * sin + z * cos,supportHint)));
      if (supports.every(height => Math.abs(height - ground) < 0.075)) y = ground;
    }
    const car = this.engine.addVehicle(id, { ...this.local(vector(value.x, y, value.z)), yaw: value.yaw }, profile);
    if (value.rigid) {
      car.body.setRotation(value.rigid.orientation, true);
      car.body.setLinvel(value.rigid.velocity, true);
      car.body.setAngvel(value.rigid.angularVelocity, true);
      car.steering = value.rigid.steering;
    } else {
      const sin = Math.sin(value.yaw), cos = Math.cos(value.yaw), slip = value.sideways ?? 0;
      car.body.setLinvel(vector(sin * value.speed + cos * slip, 0, cos * value.speed - sin * slip), true);
      car.body.setAngvel(vector(0, value.yawRate ?? 0, 0), true);
    }
    this.vehicles.set(id, car);
    this.frameCache.delete(id);
    this.stats.promotions++;
    this.stats.peakVehicles = Math.max(this.stats.peakVehicles, this.vehicles.size);
    return car;
  }

  drive(id: string, state: Registration, input: DriveInput, kind: 'sedan' | 'bus' = 'sedan', force?: number, autonomous=false,
    parkingBrake = false) {
    this.present.add(id);
    const car = this.ready(id, state, kind);
    if (car) {
      this.engine.setVehicleDriver(car, state.occupied ?? id.startsWith('ambient/'));
      car.input = input;
      car.propulsion = force;
      car.autonomous = autonomous;
      car.parkingBrake = parkingBrake;
    }
    return car;
  }

  guide(id: string, state: Registration, goal: TrafficGoal | undefined, kind: 'sedan' | 'bus' = 'sedan') {
    const body = this.vehicles.get(id);
    if (!body && !this.near(state)) return;
    if (!goal) return this.drive(id, state, zeroDrive, kind, undefined, true, id.startsWith('parked/'));
    this.present.add(id);
    const car = this.ready(id, state, kind);
    if (!car) return;
    this.engine.setVehicleDriver(car, state.occupied ?? id.startsWith('ambient/'));
    car.autonomous=true;
    car.parkingBrake = false;
    car.propulsion = undefined;
    const pose = this.absolute(car.body.translation()), forward = rotate(car.body.rotation(), vector(0, 0, 1));
    const yaw = Math.atan2(forward.x, forward.z), dx = goal.x - pose.x, dz = goal.z - pose.z;
    const direction = Math.atan2(dx, dz) - yaw;
    const turn = Math.atan2(Math.sin(direction), Math.cos(direction));
    const velocity = car.body.linvel(), speed = velocity.x * forward.x + velocity.z * forward.z + velocity.y * forward.y;
    const desired = goal.speed * Math.max(0.12, 1 - Math.abs(turn) / 2.65);
    car.input = { steer: Math.hypot(dx, dz) > 0.05 ? clamp(turn * 1.75, -1, 1) : 0,
      throttle: clamp((desired - speed) * 0.45, 0, 0.76), brake: clamp((speed - desired) * 0.42, 0, 0.95) };
    return car;
  }

  pedestrian(position: DrivePose & Partial<Pick<Walker, 'rigidWalker' | 'jumpElapsed' | 'jumpOrigin' | 'flightBase' | 'dropping' |
    'velocityX' | 'velocityZ' | 'rigidFeet'>>, velocity: Vector3, jump: boolean, priorFlight = position.jumpElapsed ?? 0) {
    if (!this.person) {
      const saved = position.rigidWalker;
      const legacyFlight = { jumpElapsed: priorFlight, jumpOrigin: position.jumpOrigin, flightBase: position.flightBase, dropping: position.dropping };
      const oldExtent = saved?.mode === 'standing'
        ? 0.28 + Math.abs(rotate(saved.orientation, vector(0, 1, 0)).y) * (pedestrianHalfHeight - 0.28) : pedestrianHalfHeight;
      const height = saved ? saved.y - oldExtent : position.rigidFeet ??
        walkerFeetHeight(legacyFlight, this.map.supportElevation(position.x, position.z, Infinity));
      // A saved seeded ragdoll reports the pelvis centre. Its first
      // reconstruction adds the same ten-centimetre offset to the capsule.
      const pelvisOffset = saved && !saved.joints && (saved.mode === 'falling' && (saved.bailout || saved.age > 0) || saved.mode === 'rising')
        ? rotate(saved.orientation, vector(0, .10, 0)) : vector(0, 0, 0);
      this.person = this.engine.addPedestrian('player', {
        ...this.local(vector(position.x - pelvisOffset.x, height - pelvisOffset.y, position.z - pelvisOffset.z)), yaw: position.yaw,
      });
      if (saved) {
        this.person.body.setLinvel(saved.velocity, true);
        if (saved.mode !== 'standing') {
          this.person.body.lockRotations(false, true);
          this.person.body.setRotation(saved.orientation, true);
          this.person.body.setAngvel(saved.angularVelocity, true);
        }
        this.person.mode = saved.mode === 'rising' ? 'falling' : saved.mode;
        this.person.restoredJoints = saved.joints;
        this.person.age = saved.age;
        if (saved.mode === 'falling') this.person.bailoutSeed = saved.bailout;
      } else {
        this.person.body.setLinvel(vector(position.velocityX ?? 0, walkerVerticalSpeed(legacyFlight), position.velocityZ ?? 0), true);
        this.person.grounded = priorFlight === 0;
      }
      this.person.airborne = priorFlight > 0 && this.person.mode === 'standing';
      this.person.launched = this.person.airborne;
    }
    const actor = this.person;
    actor.target = velocity;
    actor.yaw = position.yaw;
    if (jump) this.engine.jumpPedestrian(actor, JUMP_APEX);
    return actor;
  }

  placeSeatedPedestrian(x: number, z: number, yaw: number, feetY = this.map.elevation(x,z)) {
    const person = this.person;
    if (!person || person.mode !== 'standing') return false;
    const center = this.local(vector(x,feetY + pedestrianHalfHeight,z));
    person.body.setTranslation(center,true);
    person.body.setLinvel(vector(0,0,0),true);
    person.body.setRotation({ x: 0, y: Math.sin(yaw/2), z: 0, w: Math.cos(yaw/2) },true);
    person.yaw = person.heading = yaw;
    person.target = vector(0,0,0);
    return true;
  }

  removePedestrian() {
    if (this.person) this.engine.remove(this.person);
    this.person = undefined;
  }

  pedestrianFrame(bailout?: BailoutPose) {
    return this.person && this.characterFrame(this.person, bailout);
  }

  private characterFrame(person: RigidPedestrian, bailout?: BailoutPose) {
    const { body, mode, age, contactImpulse, grounded, airborne } = person;
    const position = this.absolute(body.translation()), rotation = body.rotation();
    const foot = rotate(rotation, vector(0, person.ragdoll ? -.92 : -pedestrianHalfHeight, 0));
    const climb = person.mantle;
    const mantle = climb && { ...climb, start:this.absolute(climb.start),edge:this.absolute(climb.edge),landing:this.absolute(climb.landing) };
    return { position, rotation, mantle, foot: vector(position.x + foot.x, position.y + foot.y, position.z + foot.z),
      recoveryFloor: person.recoveryFloor === undefined ? undefined : this.origin.y + person.recoveryFloor,
      directions: person.ragdoll ? ragdollDirections(person.ragdoll) :
        bailout ? bailoutDirections(rotation, bailout) : person.lastDirections,
      orientations: person.ragdoll ? ragdollOrientations(person.ragdoll) :
        bailout ? bailoutOrientations(rotation, bailout) : undefined,
      joints: person === this.person && person.ragdoll ? ragdollLocalPose(person.ragdoll) : undefined,
      yaw: person.yaw,
      velocity: body.linvel(), angularVelocity: body.angvel(), mode, age, contactImpulse, grounded, airborne,
      bailoutSeed: person.bailoutSeed };
  }

  registerStreetCharacters(candidates: readonly StreetCharacterIntent[], dt: number) {
    const active = new Map(candidates.map(person => [person.id, person]));
    for (const [id, slot] of this.streetCharacters) {
      const pose = active.get(id);
      slot.held -= dt;
      if (!pose || !this.near(pose) || slot.actor.mode === 'standing' && slot.held <= 0) {
        this.engine.remove(slot.actor);
        this.streetCharacters.delete(id);
      } else if (slot.actor.mode === 'standing') {
        slot.actor.yaw = pose.yaw;
        slot.actor.target = vector(Math.sin(pose.yaw) * pose.speed, 0, Math.cos(pose.yaw) * pose.speed);
      }
    }
    if (this.streetCharacters.size >= streetCharacterBudget) return;
    const moving = Array.from(this.vehicles.values()).flatMap(car => {
      const velocity = car.body.linvel();
      const speed = Math.hypot(velocity.x, velocity.z);
      return speed < 2 ? [] : [{ car, velocity, speed, position: this.absolute(car.body.translation()) }];
    });
    const risks = candidates.flatMap(person => {
      if (this.streetCharacters.has(person.id) || !this.near(person)) return [];
      const y = person.y ?? this.map.elevation(person.x,person.z);
      let eta = Infinity;
      for (const { car, position, velocity, speed } of moving) {
        const dx = person.x - position.x, dz = person.z - position.z;
        if (Math.abs(position.y - y) > 2.4 || Math.hypot(dx,dz) > 24) continue;
        const along = (dx * velocity.x + dz * velocity.z) / speed;
        const across = Math.abs(dx * velocity.z - dz * velocity.x) / speed;
        const half = car.profile.length / 2;
        if (along < -half || across > car.profile.width * .5 + .74) continue;
        eta = Math.min(eta, Math.max(0, (along - half) / speed));
      }
      return eta < .48 ? [{ person, y, eta }] : [];
    }).sort((a,b) => a.eta - b.eta || a.person.id.localeCompare(b.person.id));
    for (const { person, y } of risks.slice(0, streetCharacterBudget - this.streetCharacters.size)) {
      const pose = this.local(vector(person.x, y, person.z));
      const actor = this.engine.addPedestrian(person.id, { ...pose, yaw: person.yaw });
      actor.target = vector(Math.sin(person.yaw) * person.speed, 0, Math.cos(person.yaw) * person.speed);
      actor.body.setLinvel(actor.target, true);
      this.streetCharacters.set(person.id, { actor, held: 1.05 });
    }
  }

  streetCharacterFrames() { return this.streetFrames; }

  pedestrianSupportedBy(id: string) {
    const capsule = this.person?.body.collider(0), vehicle = this.vehicles.get(id);
    if (!capsule || !vehicle) return false;
    const { world } = this.engine;
    let supported = false;
    world.contactPairsWith(capsule, collider => {
      if (supported || collider.parent()?.handle !== vehicle.body.handle) return;
      world.contactPair(capsule, collider, (contact, flipped) => {
        const normal = contact.normal();
        if ((flipped ? normal.y : -normal.y) > 0.55 && contact.numSolverContacts() > 0) supported = true;
      });
    });
    return supported;
  }

  step(dt: number) {
    const streamer = this.region as (typeof this.region & { update?(x: number, z: number): void }) | undefined;
    for (const [id, car] of this.vehicles) {
      const position = this.absolute(car.body.translation());
      if (position.y < -350) {
        const safeY = Math.max(-200, this.map.elevation(position.x, position.z)) + car.profile.centerHeight;
        car.body.setTranslation(this.local(vector(position.x, safeY, position.z)), true);
        const vel = car.body.linvel();
        car.body.setLinvel(vector(vel.x * 0.25, Math.max(0, vel.y), vel.z * 0.25), true);
      }
      if (!this.present.has(id)) {
        if (car.body.isSleeping() && !this.near(position)) {
          this.engine.remove(car);
          this.vehicles.delete(id);
          this.stats.evictions++;
          continue;
        }
        car.input = zeroDrive;
        car.propulsion = undefined;
      }
      const vel = car.body.linvel(), speed = Math.hypot(vel.x, vel.z);
      if (speed > 20 && (this.map.covered(position.x, position.z) || Boolean(obDeckAt(position.x, position.z)))) {
        const aheadX = position.x + vel.x * 0.65, aheadZ = position.z + vel.z * 0.65;
        if (!this.map.covered(aheadX, aheadZ) && !obDeckAt(aheadX, aheadZ)) {
          streamer?.update?.(aheadX, aheadZ);
          car.input = { ...car.input, throttle: 0, brake: 1 };
          car.propulsion = 0;
          const nearX = position.x + vel.x * 0.22, nearZ = position.z + vel.z * 0.22;
          if (!this.map.covered(nearX, nearZ) && !obDeckAt(nearX, nearZ)) {
            car.body.setLinvel(vector(vel.x * 0.35, vel.y, vel.z * 0.35), true);
          }
        }
      }
    }
    if (this.person) {
      const pPos = this.absolute(this.person.body.translation());
      if (pPos.y < -350) {
        const safeY = Math.max(-200, this.map.elevation(pPos.x, pPos.z)) + pedestrianHalfHeight + 0.05;
        this.person.body.setTranslation(this.local(vector(pPos.x, safeY, pPos.z)), true);
        this.person.body.setLinvel(vector(0, 0, 0), true);
      }
    }
    this.advanceRailwayGates(dt);
    this.engine.step(dt);
    this.frameCache.clear();
    this.streetFrames = new Map([...this.streetCharacters].map(([id, { actor }]) => {
      const p = this.characterFrame(actor);
      const fall = p.mode !== 'standing' ? { direction: p.yaw, age: p.age, speed: Math.hypot(p.velocity.x, p.velocity.z),
        bodyDriven: true as const, orientations: p.orientations, directions: p.directions,
        ...(p.mode === 'rising' ? { recovering: true as const } : {}) } : undefined;
      return [id, { ...p.foot, yaw: p.yaw, rotation: p.rotation, fall }];
    }));
  }

  hasVehicle(id: string) { return this.vehicles.has(id); }
  vehicleWheelContacts(id: string) {
    const car = this.vehicles.get(id);
    if (!car?.suspensionSolved) return [];
    const { body, controller } = car, center = body.translation();
    return car.wheelMounts.map((mount, index) => {
      const offset = rotate(body.rotation(), mount);
      const origin = this.absolute(vector(center.x + offset.x, center.y + offset.y, center.z + offset.z));
      const point = controller.wheelContactPoint(index);
      const collider = controller.wheelGroundObject(index);
      return { origin, planted: controller.wheelIsInContact(index), point: point && this.absolute(point),
        normal: controller.wheelContactNormal(index), collider: collider?.handle,
        load: controller.wheelSuspensionForce(index), sideImpulse: controller.wheelSideImpulse(index),
        forwardImpulse: controller.wheelForwardImpulse(index) };
    });
  }


  frame(id: string): CityRigidFrame {
    const car = this.vehicles.get(id);
    if (!car) return;
    const cached = this.frameCache.get(id);
    if (cached && cached.steering === car.steering && cached.brake === car.input.brake) {
      const p = car.body.translation(), v = car.body.linvel(), a = car.body.angvel();
      if (p.x + this.origin.x === cached.position.x && p.y + this.origin.y === cached.position.y && p.z + this.origin.z === cached.position.z &&
          v.x === cached.velocity.x && v.y === cached.velocity.y && v.z === cached.velocity.z &&
          a.x === cached.spin.x && a.y === cached.spin.y && a.z === cached.spin.z)
        return cached;
    }
    const physical = rigidVehicleFrame(car), position = this.absolute(physical.position);
    const forward = rotate(physical.rotation, vector(0, 0, 1));
    const sideways = rotate(physical.rotation, vector(1, 0, 0));
    const result = { id, ...physical, impactRecovery:car.impactRecovery, position, steering: car.steering, impact: car.contactImpulse / car.profile.mass,
      yaw: Math.atan2(forward.x, forward.z),
      speed: forward.x * physical.velocity.x + forward.y * physical.velocity.y + forward.z * physical.velocity.z,
      lateralSpeed: sideways.x * physical.velocity.x + sideways.y * physical.velocity.y + sideways.z * physical.velocity.z };
    this.frameCache.set(id, result);
    return result;
  }

  remove(id: string) {
    const car = this.vehicles.get(id);
    if (car) this.engine.remove(car);
    this.vehicles.delete(id);
    this.frameCache.delete(id);
  }

  report() {
    return { ticks: this.engine.ticks, origin: this.origin, actors: this.vehicles.size,
      terrain: { ...this.terrain.stats }, ...this.stats, vehicles: [...this.vehicles].map(([id, entry]) => ({
        mass: entry.body.mass(), sleeping: entry.body.isSleeping(), parkingBrake: !!entry.parkingBrake,
        impulse: entry.impactImpulse, ...this.frame(id), id,
      })) };
  }

  reset() {
    this.setParkedAircraft(undefined);
    this.syncTrams([]);
    this.syncRailwayGates([]);
    for (const state of this.gateStates.values()) this.engine.removeTerrain(state.collider);
    this.gateStates.clear();
    for (const id of this.vehicles.keys()) this.remove(id);
    this.removePedestrian();
    for (const { actor } of this.streetCharacters.values()) this.engine.remove(actor);
    this.streetCharacters.clear();
    this.streetFrames.clear();
    this.frameCache.clear();
    this.focus = undefined;
  }
}
