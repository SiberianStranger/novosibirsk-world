import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

async function loadFir(url: string) {
  const { scene } = await new GLTFLoader().loadAsync(url);
  return ['near', 'mid', 'far'].map((name) => {
    const level = scene.getObjectByName(name);
    if (!level) throw new Error(`Missing fir level: ${name}`);
    return level;
  });
}

export type FirPack = Awaited<ReturnType<typeof loadFir>>;

let cached: Promise<FirPack> | undefined;

/** Load the shared fir geometries and their single atlas. */
export function preloadFir(): Promise<FirPack> {
  const url = `${import.meta.env.BASE_URL}vegetation/fir.glb`;
  cached ??= loadFir(url).catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  return cached;
}

/** Y-up, with the ground foot at the origin. Instances share materials and geometry. */
export function makeFir(pack: FirPack, heightMetres = 8, crownWidthScale = 1) {
  const root = new THREE.LOD();
  root.name = 'Summer fir';
  const distanceScale = heightMetres / 8;
  root.scale.set(distanceScale * crownWidthScale, distanceScale, distanceScale * crownWidthScale);
  const ranges = [0, 26, 60];
  pack.forEach((template, index) => {
    const level = template.clone(true);
    root.addLevel(level, ranges[index] * distanceScale, 0.10);
  });
  return root;
}
