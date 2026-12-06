import * as THREE from 'three';
import { createMantlePose } from './mantle-pose';
import type { Mantle } from '../simulation/ledge-mantle';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { SeatedPose } from '../simulation/seating';
import type { Pedestrian } from './pedestrian';
import { createMatureLocomotion, decodeMatureLocomotion } from './mature-locomotion';
import type { PedestrianFall } from '../simulation/pedestrian-contact';
import { createPedestrianFallPose } from './pedestrian-fall';
import { fitSolesToTerrain, soleSamples } from './sole-support';
import { createMatureVehiclePose, type VehicleSeatPose } from './mature-vehicle-pose';

const directory = `${import.meta.env.BASE_URL}people/mature/`;

function bodyOf(model: THREE.Object3D): THREE.SkinnedMesh {
  let body: THREE.SkinnedMesh | undefined;
  model.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) body = object;
  });
  if (!body) throw new Error('The mature pedestrian asset has no skinned body.');
  return body;
}

async function loadStreetModels() {
  const loader = new GLTFLoader();
  let atlas: Promise<THREE.Texture> | undefined;
  loader.register((parser) => ({
    name: 'MaturePedestrianAtlas',
    loadTexture(index) {
      const source = parser.json.textures[index].source;
      if (parser.json.images[source]?.uri !== 'street-atlas.jpg') return null;
      atlas ??= parser.loadTexture(index);
      return atlas;
    },
  }));
  const [models, motion] = await Promise.all([
    Promise.all([0, 1, 2].map(lod => loader.loadAsync(`${directory}street-lod${lod}.glb`))),
    new THREE.FileLoader().setResponseType('json').loadAsync(`${directory}locomotion.json`),
  ]);
  const geometry = models.map((model) => bodyOf(model.scene).geometry);
  const soles = models.map(model => {
    model.scene.updateMatrixWorld(true);
    return soleSamples(bodyOf(model.scene));
  });
  // Only the first model supplies a runtime skeleton, animation set and atlas material.
  for (const model of models.slice(1)) {
    const body = bodyOf(model.scene);
    body.skeleton.dispose();
    const materials = Array.isArray(body.material) ? body.material : [body.material];
    for (const material of materials) material.dispose();
  }
  const idle = THREE.AnimationClip.findByName(models[0].animations, 'Idle');
  if (!idle) throw new Error('The mature pedestrian asset has no idle animation.');
  return { template: models[0], geometry, soles, idle, captures: decodeMatureLocomotion(motion) };
}

let cached: ReturnType<typeof loadStreetModels> | undefined;

export interface MaturePedestrian extends Pedestrian {
  /** Camera distance in world metres. Can be called less frequently than update(). */
  setDistance(distance: number): void;
  reachForDoor(target?: THREE.Vector3, weight?: number, side?: 'left' | 'right'): void;
  fitSoles(ground: (x: number, z: number) => number, support: number): void;
  cockpitErrors(renderedCarrier?: THREE.Matrix4): ReturnType<ReturnType<typeof createMatureVehiclePose>['measure']> | undefined;
  fallPose(): { age: number; staged: boolean; elbows: number[]; knees: number[]; armSpread: number[] } | undefined;
  update(dt: number, speed: number, jumpElapsed?: number, yaw?: number, squatting?: boolean, seat?: SeatedPose, mantle?: Mantle,
    vehicle?: VehicleSeatPose): void;
}

/** The actor faces local +Z. Movement and world translation belong to the simulation. */
export async function createMaturePedestrian(): Promise<MaturePedestrian> {
  cached ??= loadStreetModels().catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  const { template, geometry, soles, idle, captures } = await cached;
  const root = new THREE.Group();
  root.name = 'Player';
  const model = clone(template.scene);
  root.add(model);
  const body = bodyOf(model);
  body.castShadow = true;
  // The source is in centimetres. Keep the extended sprint and landing poses in view.
  body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 82), 116);
  const locomotion = createMatureLocomotion(model, idle, captures);
  const mantlePose = createMantlePose(model);
  const contact = createPedestrianFallPose(root, model, true);
  const driver = createMatureVehiclePose(root, model);
  const drivingSeat: SeatedPose = { kind: 'bus', motion: 'seatedIdle', time: 0, x: 0, z: 0, yaw: 0, speed: 0, weight: 1 };
  const releaseBones: { bone: THREE.Object3D; rotation: THREE.Quaternion }[] = [];
  model.traverse(bone => {
    if (bone instanceof THREE.Bone) releaseBones.push({ bone, rotation: new THREE.Quaternion() });
  });
  const hip = model.getObjectByName('Hip')!;
  const releaseHip = new THREE.Vector3();
  let leavingVehicleSeat = false;
  let vehicleSeat: VehicleSeatPose | undefined;
  let fall: PedestrianFall | undefined;
  let level = 0;
  const arm = (side: 'L' | 'R') => ({
    shoulder: model.getObjectByName(side + '_Upperarm'),
    elbow: model.getObjectByName(side + '_Forearm'),
    hand: model.getObjectByName(side + '_Hand'),
  });
  const arms = { left: arm('L'), right: arm('R') };
  const original = [new THREE.Quaternion(), new THREE.Quaternion()];
  const pivot = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), parent = new THREE.Quaternion(), identity = new THREE.Quaternion();
  let reaching: { shoulder: THREE.Object3D; elbow: THREE.Object3D } | undefined;
  function resetReach() {
    if (!reaching) return;
    reaching.shoulder.quaternion.copy(original[0]);
    reaching.elbow.quaternion.copy(original[1]);
    reaching = undefined;
  }
  function aim(joint: THREE.Object3D, tip: THREE.Object3D, target: THREE.Vector3, gain: number) {
    joint.getWorldPosition(pivot);
    tip.getWorldPosition(from);
    from.sub(pivot).normalize();
    to.copy(target).sub(pivot).normalize();
    if (from.lengthSq() < 0.5 || to.lengthSq() < 0.5 || !joint.parent) return;
    joint.parent.getWorldQuaternion(parent).invert();
    rotation.setFromUnitVectors(from.applyQuaternion(parent), to.applyQuaternion(parent));
    rotation.slerp(identity, 1 - gain);
    joint.quaternion.premultiply(rotation);
    joint.updateMatrixWorld(true);
  }
  return {
    root,
    setFall(next) {
      fall = next;
    },
    reachForDoor(target, weight = 0, side = 'right') {
      resetReach();
      const { shoulder, elbow, hand } = arms[side];
      if (!target || !shoulder || !elbow || !hand || weight <= 0) return;
      original[0].copy(shoulder.quaternion);
      original[1].copy(elbow.quaternion);
      reaching = { shoulder, elbow };
      aim(shoulder, hand, target, weight * 0.86);
      aim(elbow, hand, target, weight * 0.68);
    },
    setDistance(distance) {
      if (!Number.isFinite(distance)) return;
      const near = level === 0 ? 12 : 10;
      const far = level === 2 ? 27 : 31;
      const next = distance < near ? 0 : distance < far ? 1 : 2;
      if (next !== level) body.geometry = geometry[level = next];
    },
    fitSoles(ground, support) {
      if (!fall) fitSolesToTerrain(root, body, soles[level], ground, support);
    },
    cockpitErrors(renderedCarrier) {
      return vehicleSeat && driver.measure(renderedCarrier ? { ...vehicleSeat, carrier:renderedCarrier } : vehicleSeat);
    },
    fallPose() {
      if (!fall) return undefined;
      const position = (name: string) => model.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      const flex = (a: string, b: string, c: string) =>
        position(b).sub(position(a)).angleTo(position(c).sub(position(b)));
      const down = position('Pelvis').sub(position('NeckTwist01')).normalize();
      const sides = ['L', 'R'];
      return {
        age: fall.age, staged: fall.airborneBailout === true,
        elbows: sides.map(side => flex(side + '_Upperarm', side + '_Forearm', side + '_Hand')),
        knees: sides.map(side => flex(side + '_Thigh', side + '_Calf', side + '_Foot')),
        armSpread: sides.map(side => position(side + '_Forearm').sub(position(side + '_Upperarm')).angleTo(down)),
      };
    },
    update(dt, speed, jumpElapsed = 0, yaw, squatting = false, seat, mantle, vehicle) {
      vehicleSeat = vehicle;
      driver.reset();
      mantlePose.reset();
      resetReach();
      contact.reset();
      if (vehicle) {
        drivingSeat.time += dt;
        locomotion.update(dt, 0, 0, yaw, false, drivingSeat);
        driver.apply(vehicle);
        // Publish the complete fitted skeleton in the same frame as the hull instance.
        root.updateMatrixWorld(true);
        body.skeleton.update();
        leavingVehicleSeat = true;
        for (const { bone, rotation } of releaseBones) rotation.copy(bone.quaternion);
        releaseHip.copy(hip.position);
      } else if (fall) {
        if ('bodyDriven' in fall && fall.bodyDriven === true) locomotion.update(dt, 0, 0, yaw);
        if (fall.airborneBailout && leavingVehicleSeat) {
          const seated = 1 - THREE.MathUtils.smoothstep(fall.age, 0, .23);
          for (const { bone, rotation } of releaseBones) bone.quaternion.slerp(rotation, seated);
          hip.position.lerp(releaseHip, seated);
        } else leavingVehicleSeat = false;
        contact.apply(fall);
      } else {
        leavingVehicleSeat = false;
        locomotion.update(dt, mantle ? 0 : speed, mantle ? 0 : jumpElapsed, yaw, squatting, seat);
        if (mantle) mantlePose.apply(mantle);
      }
    },
    dispose() {
      locomotion.dispose();
      body.skeleton.dispose();
      root.removeFromParent();
    },
  };
}
