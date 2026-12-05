import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { DDSLoader } from 'three/addons/loaders/DDSLoader.js';
import { TIFFLoader } from 'three/addons/loaders/TIFFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const modelFormats = new Set(['glb', 'gltf', 'fbx', 'obj', 'stl', 'ply']);

export function fileUrl(path) {
  if (typeof path !== 'string' || !path || /[:\\\0]/.test(path)) return null;
  const parts = path.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  return '/library/' + parts.map(encodeURIComponent).join('/');
}

function localManager() {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(value => {
    const url = new URL(value, window.location.origin);
    if (url.protocol === 'blob:' || url.protocol === 'data:') return url.href;
    if (url.origin === window.location.origin && url.pathname.startsWith('/library/')) return url.href;
    throw new Error('Asset resource is outside the local library');
  });
  return manager;
}

function collectResources(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Map();
  const skeletons = new Set();
  root.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    if (node.skeleton) skeletons.add(node.skeleton);
    for (const material of [node.material].flat().filter(Boolean)) {
      if (materials.has(material)) continue;
      materials.add(material);
      for (const [key, texture] of Object.entries(material)) {
        if (texture?.isTexture && !textures.has(texture)) textures.set(texture, key);
      }
    }
  });
  return { geometries, materials, textures, skeletons };
}

function dispose(resources, retainedSources = new Set()) {
  const sources = new Set();
  for (const geometry of resources.geometries) geometry.dispose();
  for (const material of resources.materials) material.dispose();
  for (const skeleton of resources.skeletons) skeleton.dispose();
  for (const texture of resources.textures.keys()) {
    sources.add(texture.source.data);
    texture.dispose();
  }
  for (const source of sources) {
    if (!retainedSources.has(source)) source?.close?.();
  }
}

function modelInfo(root, resources, bounds) {
  let triangles = 0;
  let vertices = 0;
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
    const geometry = mesh.geometry;
    const count = mesh.isInstancedMesh ? mesh.count : 1;
    vertices += geometry.attributes.position.count * count;
    triangles += Math.floor((geometry.index?.count ?? geometry.attributes.position.count) / 3) * count;
  });
  return {
    triangles, vertices, materials: resources.materials.size,
    size: bounds.getSize(new THREE.Vector3()).toArray(),
    textures: Array.from(resources.textures, ([texture, usage], index) => ({
      texture, usage, name: texture.name || `Текстура ${index + 1}`,
    })),
    animations: root.animations.map(clip => clip.name),
  };
}

function meshRoot(geometry) {
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xbcc4bf, roughness: .76, vertexColors: Boolean(geometry.attributes.color),
  }));
}

export class ModelViewer {
  constructor(container, onInfo) {
    this.container = container;
    this.onInfo = onInfo;
    this.sequence = 0;
    this.queue = Promise.resolve();
    this.visible = true;
    this.wireframe = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x242d34);
    this.camera = new THREE.PerspectiveCamera(38, 1, .02, 180);
    this.grid = new THREE.GridHelper(16, 32, 0x59675f, 0x3c474d);
    this.scene.add(this.grid);
    this.scene.add(new THREE.HemisphereLight(0xe5edf5, 0x717061, 1.35));
    const key = new THREE.DirectionalLight(0xfff1d8, 2);
    key.position.set(4, 7, 3);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xe2efff, 1.1);
    fill.position.set(-4, 2, -5);
    this.scene.add(fill);
  }

  initialize() {
    if (this.renderer) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute('aria-label', 'Трёхмерный вид модели');
    this.container.append(renderer.domElement);
    this.renderer = renderer;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, .05);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = .95;
    room.dispose();
    pmrem.dispose();
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.minDistance = .12;
    this.controls.maxDistance = 35;
    this.controls.addEventListener('change', () => this.draw());
    this.controls.listenToKeyEvents(renderer.domElement);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.visibilityListener = () => {
      if (document.hidden) this.draw();
      this.lastFrame = undefined;
    };
    document.addEventListener('visibilitychange', this.visibilityListener);
    this.resize();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width === 0 || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.draw();
  }

  draw() {
    if (this.renderer && this.visible) this.renderer.render(this.scene, this.camera);
  }

  setVisible(visible) {
    this.visible = visible;
    if (this.renderer) this.resize();
    this.updateAnimationLoop();
  }

  fitCamera() {
    if (!this.controls || !this.display) return;
    const vertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect);
    const distance = 1.1 * this.displayRadius / Math.sin(Math.min(vertical, horizontal));
    this.controls.maxDistance = Math.max(35, distance * 2);
    this.controls.target.set(0, this.displayHeight / 2, 0);
    this.camera.position.copy(this.controls.target).add(
      new THREE.Vector3(1, .58, 1.22).normalize().multiplyScalar(distance),
    );
    this.controls.update();
    this.draw();
  }

  setWireframe(enabled) {
    this.wireframe = enabled;
    for (const material of this.resources?.materials ?? []) {
      if ('wireframe' in material) material.wireframe = enabled;
    }
    this.draw();
  }

  updateAnimationLoop() {
    if (!this.renderer) return;
    this.lastFrame = undefined;
    this.renderer.setAnimationLoop(this.visible && this.action ? time => {
      if (this.lastFrame !== undefined) this.mixer.update(Math.min((time - this.lastFrame) / 1000, .1));
      this.lastFrame = time;
      this.draw();
    } : null);
  }

  playClip(index) {
    if (!this.mixer) return;
    this.mixer.stopAllAction();
    this.action = null;
    const clip = this.root.animations[index];
    if (clip) {
      this.action = this.mixer.clipAction(clip).reset().play();
      this.mixer.update(0);
    }
    this.updateAnimationLoop();
    this.draw();
  }

  clearModel() {
    if (!this.display) return;
    this.playClip(-1);
    this.mixer.uncacheRoot(this.root);
    this.scene.remove(this.display);
    dispose(this.resources);
    this.display = this.resources = this.root = this.mixer = null;
    this.renderer.renderLists.dispose();
    this.draw();
  }

  async decode(variant, signal) {
    const path = fileUrl(variant.path);
    if (!path || !modelFormats.has(variant.format)) throw new Error('Format has no 3D preview');
    const response = await fetch(path, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (signal.aborted) return null;
    const manager = localManager();
    manager.addHandler(/\.tga(?:\?|$)/i, new TGALoader(manager));
    manager.addHandler(/\.dds(?:\?|$)/i, new DDSLoader(manager));
    manager.addHandler(/\.tiff?(?:\?|$)/i, new TIFFLoader(manager));
    let resourceErrors = 0;
    manager.onError = () => { resourceErrors += 1; };
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    let root;
    let extraScenes = [];
    if (variant.format === 'glb' || variant.format === 'gltf') {
      const draco = new DRACOLoader().setDecoderPath('/three/examples/jsm/libs/draco/gltf/').setWorkerLimit(1);
      const ktx2 = new KTX2Loader().setTranscoderPath('/three/examples/jsm/libs/basis/').setWorkerLimit(1);
      try {
        ktx2.detectSupport(this.renderer);
        const loader = new GLTFLoader(manager).setDRACOLoader(draco)
          .setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
        const gltf = await loader.parseAsync(bytes, folder);
        root = gltf.scene ?? gltf.scenes[0];
        extraScenes = gltf.scenes.filter(scene => scene !== root);
        root.animations = gltf.animations;
      } finally {
        draco.dispose();
        ktx2.dispose();
      }
    } else if (variant.format === 'fbx') {
      root = new FBXLoader(manager).parse(bytes, folder);
    } else if (variant.format === 'obj') {
      const loader = new OBJLoader(manager);
      const mtlPath = fileUrl(variant.mtlPath);
      if (mtlPath) {
        const materials = await new MTLLoader(manager).loadAsync(mtlPath);
        materials.preload();
        loader.setMaterials(materials);
      }
      root = loader.parse(new TextDecoder().decode(bytes));
    } else {
      const loader = variant.format === 'stl' ? new STLLoader(manager) : new PLYLoader(manager);
      root = meshRoot(loader.parse(bytes));
    }
    const resources = collectResources(root);
    const retainedSources = new Set(Array.from(resources.textures.keys(), texture => texture.source.data));
    for (const scene of extraScenes) {
      const unused = collectResources(scene);
      for (const key of ['geometries', 'materials', 'skeletons', 'textures']) {
        for (const value of resources[key].keys()) unused[key].delete(value);
      }
      dispose(unused, retainedSources);
    }
    return { root, resources, resourceErrors, bytes: bytes.byteLength };
  }

  load(variant) {
    const sequence = ++this.sequence;
    this.abort?.abort();
    this.abort = new AbortController();
    const signal = this.abort.signal;
    this.clearModel();
    this.queue = this.queue.catch(() => {}).then(async () => {
      if (signal.aborted || !variant) return;
      this.initialize();
      const result = await this.decode(variant, signal);
      if (!result) return;
      const { root, resources, resourceErrors, bytes } = result;
      if (sequence !== this.sequence) {
        dispose(resources);
        return;
      }
      const bounds = new THREE.Box3().setFromObject(root);
      const size = bounds.getSize(new THREE.Vector3());
      const longest = Math.max(size.x, size.y, size.z);
      if (bounds.isEmpty() || !Number.isFinite(longest) || longest <= 0) {
        dispose(resources);
        throw new Error('Model has no measurable geometry');
      }
      const scale = 4 / longest;
      const center = bounds.getCenter(new THREE.Vector3());
      this.display = new THREE.Group();
      this.display.add(root);
      this.display.scale.setScalar(scale);
      this.display.position.set(-center.x * scale, -bounds.min.y * scale + .003, -center.z * scale);
      this.displayHeight = size.y * scale;
      this.displayRadius = size.length() * scale / 2;
      this.scene.add(this.display);
      this.root = root;
      this.resources = resources;
      this.mixer = new THREE.AnimationMixer(root);
      this.fitCamera();
      this.setWireframe(this.wireframe);
      const versionChanged = Number.isFinite(variant.bytes) && bytes !== variant.bytes;
      this.onInfo({ ...modelInfo(root, resources, bounds), resourceErrors, bytes, versionChanged });
    });
    return this.queue;
  }

  destroy() {
    this.abort?.abort();
    this.clearModel();
    if (!this.renderer) return;
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.visibilityListener);
    this.controls.dispose();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
