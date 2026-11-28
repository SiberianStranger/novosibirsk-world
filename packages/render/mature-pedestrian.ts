import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Pedestrian } from './pedestrian';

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
  const models = await Promise.all([0, 1, 2].map((lod) => loader.loadAsync(`${directory}street-lod${lod}.glb`)));
  const geometry = models.map((model) => bodyOf(model.scene).geometry);
  // Only the first model supplies a runtime skeleton, animation set and atlas material.
  for (const model of models.slice(1)) {
    const body = bodyOf(model.scene);
    body.skeleton.dispose();
    const materials = Array.isArray(body.material) ? body.material : [body.material];
    for (const material of materials) material.dispose();
  }
  return { template: models[0], geometry };
}

let cached: ReturnType<typeof loadStreetModels> | undefined;

export interface MaturePedestrian extends Pedestrian {
  /** Camera distance in world metres. Can be called less frequently than update(). */
  setDistance(distance: number): void;
}

/** The actor faces local +Z. Movement and world translation belong to the simulation. */
export async function createMaturePedestrian(): Promise<MaturePedestrian> {
  cached ??= loadStreetModels().catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  const { template, geometry } = await cached;
  const root = new THREE.Group();
  root.name = 'Mature summer pedestrian';
  const model = clone(template.scene);
  root.add(model);
  const body = bodyOf(model);
  body.castShadow = true;
  // The source is in centimetres. This bound covers the authored idle and walking poses.
  body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 82), 108);
  const mixer = new THREE.AnimationMixer(model);
  const idleClip = THREE.AnimationClip.findByName(template.animations, 'Idle');
  const walkClip = THREE.AnimationClip.findByName(template.animations, 'Walk');
  if (!idleClip || !walkClip) throw new Error('Mature pedestrian animation clips are incomplete.');
  const idle = mixer.clipAction(idleClip).play();
  const walk = mixer.clipAction(walkClip).setEffectiveWeight(0).play();
  let level = 0;
  let pace = 0;
  return {
    root,
    setDistance(distance) {
      if (!Number.isFinite(distance)) return;
      const near = level === 0 ? 12 : 10;
      const far = level === 2 ? 27 : 31;
      level = distance < near ? 0 : distance < far ? 1 : 2;
      body.geometry = geometry[level];
    },
    update(dt, speed) {
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      const step = Math.min(dt, 0.1);
      pace = THREE.MathUtils.damp(pace, Number.isFinite(speed) ? Math.abs(speed) : 0, 10, step);
      const moving = THREE.MathUtils.smoothstep(pace, 0.03, 0.45);
      idle.setEffectiveWeight(1 - moving);
      walk.setEffectiveWeight(moving);
      walk.setEffectiveTimeScale(THREE.MathUtils.clamp(pace / 1.25, 0.32, 1.6));
      mixer.update(step);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      body.skeleton.dispose();
      root.remove(model);
    },
  };
}
