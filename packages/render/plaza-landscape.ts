import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { insideSurface, segmentDistance, type Point, type Square } from '../world/area';

// Approximate world coordinates from the local ground-controlled satellite QA.
// The contiguous arrays are subdivided in render code to leave the existing paths open.
const measured: Record<string, Point[]> = /* topdown-begin */ {
  "flowerBed": [[124.28,-131.61],[155.12,-137.39],[156.52,-129.48],[125.68,-123.71]],
  "northArray": [[158.51,-223.97],[174.35,-227.16],[183.16,-167.51],[167.89,-164.34]],
  "southArray": [[174.6,-108.03],[194.97,-111.96],[204.26,-55.18],[184.19,-50.97]],
  "northBenches": [[124.89,-139.03],[155.72,-145.09]],
  "southBenches": [[128.73,-117.57],[158.15,-123.29]],
  "northDiagonalWest": [[87.91,-180.78],[117.35,-177.4]],
  "northDiagonalEast": [[137.3,-172.85],[152.94,-160.34]],
  "southDiagonalWest": [[108.87,-64.18],[129.53,-76.38]],
  "southDiagonalEast": [[147.75,-85.96],[166.17,-96.32]]
} /* topdown-end */;

function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function part(q: Point[], u0: number, u1: number, v0: number, v1: number): Point[] {
  const at = (u: number, v: number) => mix(mix(q[0], q[1], u), mix(q[3], q[2], u), v);
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}

export function makePlazaLandscape(world: Square): THREE.Group {
  const root = new THREE.Group();
  root.name = 'NOVAT public plaza landscape';
  const park = world.surfaces.find(s => s.id === 'way/25642995');
  if (!park) return root;

  const cement = new THREE.MeshStandardMaterial({ color: 0xaaa196, roughness: .94 });
  const footpath = new THREE.MeshStandardMaterial({ color: 0xc9c0ad, roughness: .97 });
  const grass = new THREE.MeshStandardMaterial({ color: 0x547147, roughness: 1 });
  const red = new THREE.MeshStandardMaterial({ color: 0x875b40, roughness: 1 });
  const flower = new THREE.MeshStandardMaterial({ color: 0xb58831, roughness: .96 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xa6a14e, roughness: .96 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x825344, roughness: .86 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x4d4a43, roughness: .76, metalness: .15 });

  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry) => {
    if (!geometry.index) geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
    const prior = batches.get(material) ?? [];
    prior.push(geometry);
    batches.set(material, prior);
  };
  const slab = (material: THREE.Material, ring: Point[], base: number, height: number) => {
    const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    add(material, new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false })
      .rotateX(-Math.PI / 2).translate(0, base, 0));
  };
  const box = (material: THREE.Material, center: Point, y: number, w: number, h: number, d: number, yaw: number) =>
    add(material, new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(center[0], y, center[1]));

  const central = measured.flowerBed;
  slab(cement, central, .07, .18);
  slab(grass, part(central, .018, .982, .065, .935), .24, .065);
  for (const [start, end, material] of [
    [.085, .255, flower], [.265, .415, red], [.435, .595, flower],
    [.615, .775, red], [.795, .91, flower],
  ] as const) {
    slab(material, part(central, .035, .965, start, end), .30, .055);
  }
  for (const [u, v] of [[.146,.35],[.494,.675],[.73,.32]]) {
    const [x,z] = mix(mix(central[0], central[1], u), mix(central[3], central[2], u), v);
    add(grass, new THREE.CylinderGeometry(1.40, 1.46, .09, 22).translate(x, .37, z));
    add(accent, new THREE.CylinderGeometry(.92, 1.02, .07, 18).translate(x, .42, z));
  }

  const rows = [[.006,.22],[.255,.515],[.553,.793],[.835,.987]];
  for (const array of [measured.northArray, measured.southArray]) {
    for (const [v0,v1] of rows) {
      for (const [u0,u1,material] of [[.025,.165,flower],[.315,.61,grass],[.713,.965,red]] as const) {
        slab(cement, part(array, u0,u1,v0,v1), .049, .055);
        slab(material, part(array, u0+.009,u1-.009,v0+.004,v1-.004), .103, .055);
      }
    }
  }

  for (const endpoints of [measured.northBenches, measured.southBenches]) {
    const [a,b] = endpoints;
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const yaw = Math.atan2(a[1]-b[1],b[0]-a[0]);
    const modules = 5;
    const span = length / modules;
    for (let i = 0; i < modules; i++) {
      const at = mix(a,b,(i+.5)/modules);
      box(cement,at,.085,span-.26,.17,1.18,yaw);
      box(wood,at,.49,span-.62,.09,.48,yaw);
      const back: Point = [at[0]+.18*Math.sin(yaw),at[1]+.18*Math.cos(yaw)];
      box(wood,back,.77,span-.64,.20,.095,yaw);
      for (const t of [.23,.77]) {
        const leg = mix(a,b,(i+t)/modules);
        box(iron,leg,.28,.18,.39,.43,yaw);
      }
    }
  }

  // Only place gaps in the mapped path layer. These visible fragments are intentionally disconnected
  // under the tree canopies unless a world path already describes the continuation.
  for (const fragment of [measured.northDiagonalWest, measured.northDiagonalEast,
    measured.southDiagonalWest, measured.southDiagonalEast]) {
    const [a,b] = fragment;
    const m = mix(a,b,.5);
    if (!insideSurface(...m,park) || world.paths.some(w =>
      w.points.slice(1).some((q,i) => segmentDistance(...m,w.points[i],q) < w.width/2+1.4))) continue;
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const yaw = Math.atan2(a[1]-b[1],b[0]-a[0]);
    box(footpath,m,.061,length,.035,1.16,yaw);
  }

  for (const [material, items] of batches) {
    const geometry = mergeGeometries(items);
    for (const item of items) item.dispose();
    if (!geometry) throw new Error('Could not merge plaza landscape');
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = material === wood || material === iron;
    root.add(mesh);
  }
  return root;
}
