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
import { bakeSteeringPose } from './bus-driver';
import { fitSolesToTerrain, soleSamples } from './sole-support';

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
  setClothing(variant: number): void;
  reachForDoor(target?: THREE.Vector3, weight?: number, side?: 'left' | 'right'): void;
  bakeDrivingPose(grips: readonly [THREE.Vector3, THREE.Vector3]): THREE.Mesh;
  fitSoles(ground: (x: number, z: number) => number, support: number): void;
  update(dt: number, speed: number, jumpElapsed?: number, yaw?: number, squatting?: boolean, seat?: SeatedPose, mantle?: Mantle): void;
}

/** The actor faces local +Z. Movement and world translation belong to the simulation. */
export async function createMaturePedestrian(commuter = false): Promise<MaturePedestrian> {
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
  const clothTint = {value:new THREE.Vector3()};
  let wardrobe: THREE.Material | undefined;
  if (commuter && !Array.isArray(body.material)) {
    wardrobe = body.material.clone();
    wardrobe.customProgramCacheKey = () => 'commuter-shirt-atlas';
    wardrobe.onBeforeCompile = shader => {
      shader.uniforms.commuterClothTint = clothTint;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
        `#include <common>
uniform vec3 commuterClothTint;`).replace('#include <map_fragment>', `
          #include <map_fragment>
          #ifdef USE_MAP
            float shirt = step(0.665, vMapUv.x) * (1.0 - step(0.501, vMapUv.y));
            float shade = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = mix(diffuseColor.rgb, shade * commuterClothTint, shirt);
          #endif
        `);
    };
    body.material = wardrobe;
  }
  body.castShadow = true;
  // The source is in centimetres. Keep the extended sprint and landing poses in view.
  body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 82), 116);
  const locomotion = createMatureLocomotion(model, idle, captures);
  const mantlePose = createMantlePose(model);
  const contact = createPedestrianFallPose(root, model, true);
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
    bakeDrivingPose(grips) {
      resetReach();
      body.geometry = geometry[2];
      locomotion.update(0, 0, 0, 0, false, {
        x: 0, z: 0, yaw: 0, kind: 'bus', motion: 'seatedIdle', time: .13, weight: 1, speed: 0,
      });
      root.updateMatrixWorld(true);
      const driver = bakeSteeringPose(model, body, grips);
      body.geometry = geometry[level];
      locomotion.update(0, 0, 0);
      return driver;
    },
    setClothing(variant) {
      // Multipliers relative to the original navy fabric luminance.
      const shirts = [[2.9,1.18,1.04],[1.62,2.48,1.32],[3.35,2.85,2.11],[1.25,2.07,2.38]];
      clothTint.value.fromArray(shirts[variant % shirts.length]);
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
    update(dt, speed, jumpElapsed = 0, yaw, squatting = false, seat, mantle) {
      mantlePose.reset();
      resetReach();
      contact.reset();
      if (fall) {
        if ('bodyDriven' in fall && fall.bodyDriven === true) locomotion.update(dt, 0, 0, yaw);
        contact.apply(fall);
      } else {
        locomotion.update(dt, mantle ? 0 : speed, mantle ? 0 : jumpElapsed, yaw, squatting, seat);
        if (mantle) mantlePose.apply(mantle);
      }
    },
    dispose() {
      locomotion.dispose();
      body.skeleton.dispose();
      wardrobe?.dispose();
      root.removeFromParent();
    },
  };
}
