import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Pedestrian } from './pedestrian';
import { createMatureLocomotion, decodeMatureLocomotion } from './mature-locomotion';
import type { PedestrianFall } from '../simulation/pedestrian-contact';
import { createPedestrianFallPose } from './pedestrian-fall';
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
  fitSoles(ground: (x: number, z: number) => number, support: number): void;
  update(dt: number, speed: number, jumpElapsed?: number, yaw?: number, squatting?: boolean): void;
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
  const contact = createPedestrianFallPose(root, model, true);
  let fall: PedestrianFall | undefined;
  let level = 0;
  return {
    root,
    setFall(next) {
      fall = next;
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
    update(dt, speed, jumpElapsed = 0, yaw, squatting = false) {
      contact.reset();
      if (fall) {
        if ('bodyDriven' in fall && fall.bodyDriven === true) locomotion.update(dt, 0, 0, yaw);
        contact.apply(fall);
      } else {
        locomotion.update(dt, speed, jumpElapsed, yaw, squatting);
      }
    },
    dispose() {
      locomotion.dispose();
      body.skeleton.dispose();
      root.removeFromParent();
    },
  };
}
