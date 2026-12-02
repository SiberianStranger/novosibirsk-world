import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { PedestrianFall } from '../simulation/pedestrian-contact';
import { civilianSeatSample, createCivilianSeatFit, type CivilianSeatPose } from './civilian-seat';
import { createPedestrianFallPose } from './pedestrian-fall';

const height = 1.72;
const shirtColors = [0x657680, 0x74836b, 0x9a7166, 0xb3a68d];
const assetPath = `${import.meta.env.BASE_URL}people/civilian.glb`;
let template: Promise<GLTF> | undefined;

function smoothNormals(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const groups = new Map<string, number[]>();
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 10_000)},${Math.round(position.getY(i) * 10_000)},${Math.round(position.getZ(i) * 10_000)}`;
    const group = groups.get(key);
    if (group) group.push(i);
    else groups.set(key, [i]);
  }
  const current = new THREE.Vector3();
  const candidate = new THREE.Vector3();
  // The source splits vertices at faceted edges. Keep sharper seams intact.
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const smoothed = group.map((i) => {
      current.fromBufferAttribute(normal, i);
      const sum = new THREE.Vector3();
      for (const j of group) {
        candidate.fromBufferAttribute(normal, j);
        if (current.dot(candidate) > 0.45) sum.add(candidate);
      }
      return sum.normalize();
    });
    group.forEach((i, index) => {
      const { x, y, z } = smoothed[index];
      normal.setXYZ(i, x, y, z);
    });
  }
  normal.needsUpdate = true;
}

function loadModel(): Promise<GLTF> {
  template ??= new GLTFLoader().loadAsync(assetPath)
    .then((gltf) => {
      const geometries = new Set<THREE.BufferGeometry>();
      gltf.scene.traverse((object) => {
        if (object instanceof THREE.SkinnedMesh) geometries.add(object.geometry);
      });
      for (const geometry of geometries) smoothNormals(geometry);
      return gltf;
    })
    .catch((error: unknown) => {
      template = undefined;
      throw error;
    });
  return template;
}

export { loadModel as loadCivilianModel };

export interface Pedestrian {
  root: THREE.Group;
  /** Advance the visual pose by dt seconds at speed metres per second. */
  update(dt: number, speed: number): void;
  setFall(fall?: PedestrianFall): void;
  dispose(): void;
}

export interface CivilianPedestrian extends Pedestrian {
  update(dt: number, speed: number, seat?: CivilianSeatPose): void;
  setClothing(variant: number): void;
}

export async function createPedestrian(variant = 0, canSit = false): Promise<CivilianPedestrian> {
  const { scene, animations } = await loadModel();
  const root = new THREE.Group();
  root.name = 'Pedestrian';
  const model = clone(scene);
  root.add(model);

  const materials = new Map<THREE.Material, THREE.Material>();
  const skeletons = new Set<THREE.Skeleton>();
  const colorIndex = Number.isFinite(variant) ? Math.abs(Math.trunc(variant)) % shirtColors.length : 0;
  function surface(source: THREE.Material): THREE.Material {
    let material = materials.get(source);
    if (material) return material;
    material = source.clone();
    if (material instanceof THREE.MeshStandardMaterial) {
      material.metalness = 0;
      material.roughness = 0.88;
      if (source.name === 'Shirt') material.color.setHex(shirtColors[colorIndex]);
    }
    materials.set(source, material);
    return material;
  }

  model.traverse((object) => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    skeletons.add(object.skeleton);
    object.material = Array.isArray(object.material) ? object.material.map(surface) : surface(object.material);
    object.castShadow = true;
  });

  const mixer = new THREE.AnimationMixer(model);
  function action(name: string): THREE.AnimationAction {
    const clip = THREE.AnimationClip.findByName(animations, name);
    if (!clip) throw new Error(`Pedestrian animation missing: ${name}`);
    return mixer.clipAction(clip).play();
  }
  const idle = action('Idle');
  const sit = canSit ? action('Sitting').setLoop(THREE.LoopOnce,1).setEffectiveWeight(0) : undefined;
  if (sit) sit.paused=true;
  const walk = action('Walk').setEffectiveWeight(0);
  const run = action('Run').setEffectiveWeight(0);
  mixer.update(0);

  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model, true);
  const scale = height / (bounds.max.y - bounds.min.y);
  model.scale.setScalar(scale);
  model.position.y = -bounds.min.y * scale;
  root.updateMatrixWorld(true);
  const worldScale = new THREE.Vector3();
  model.traverse((object) => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    object.computeBoundingSphere();
    object.getWorldScale(worldScale);
    // Keep culling conservative over the full range of limb motion.
    object.boundingSphere!.radius += 0.75 / Math.min(worldScale.x, worldScale.y, worldScale.z);
  });

  const contact = createPedestrianFallPose(root, model);
  const fitSeat = sit && createCivilianSeatFit(root,model);
  let pace = 0;
  let fall: PedestrianFall | undefined;
  return {
    root,
    setFall(next) {
      contact.reset();
      fall = next;
      if (fall) contact.apply(fall);
    },
    setClothing(variant) {
      for (const [source, material] of materials)
        if (source.name === 'Shirt' && material instanceof THREE.MeshStandardMaterial)
          material.color.setHex(shirtColors[variant%shirtColors.length]);
    },
    update(dt, speed, seat) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      if (fall) return;
      const step = Math.min(dt, 0.1);
      const target = Number.isFinite(speed) ? Math.abs(speed) : 0;
      pace = THREE.MathUtils.damp(pace, target, 12, step);
      const moving = THREE.MathUtils.smoothstep(pace, 0.04, 0.48);
      const running = THREE.MathUtils.smoothstep(pace, 1.65, 3.1);
      const seated = sit && seat?.motion ? seat.weight : 0;
      idle.setEffectiveWeight((1-moving)*(1-seated));
      walk.setEffectiveWeight(moving*(1-running)*(1-seated));
      run.setEffectiveWeight(moving*running*(1-seated));
      if (sit) {
        sit.setEffectiveWeight(seated);
        if (seat?.motion) sit.time=civilianSeatSample(seat,sit.getClip().duration);
      }
      walk.setEffectiveTimeScale(THREE.MathUtils.clamp(pace / 1.4, 0.35, 1.7));
      run.setEffectiveTimeScale(THREE.MathUtils.clamp(pace / 3.3, 0.65, 1.6));
      fitSeat?.reset();
      mixer.update(step);
      if (seat?.motion && sit) fitSeat?.apply(seat,sit.time);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      for (const material of materials.values()) material.dispose();
      for (const skeleton of skeletons) skeleton.dispose();
      root.removeFromParent();
    },
  };
}
