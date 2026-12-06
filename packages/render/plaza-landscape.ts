import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Point, type Square } from '../world/area';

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
  // Granite curb frame around the central floral parterre (2022 panorama 08).
  slab(cement, central, .065, .20);
  slab(iron, part(central, .009, .991, .035, .965), .255, .022);
  slab(grass, part(central, .018, .982, .065, .935), .245, .068);
  for (const [start, end, material] of [
    [.085, .255, flower], [.265, .415, red], [.435, .595, flower],
    [.615, .775, red], [.795, .91, flower],
  ] as const) {
    slab(material, part(central, .035, .965, start, end), .305, .060);
  }
  for (const [u, v] of [[.146,.35],[.494,.675],[.73,.32]]) {
    const [x,z] = mix(mix(central[0], central[1], u), mix(central[3], central[2], u), v);
    add(cement, new THREE.CylinderGeometry(1.52, 1.56, .08, 22).translate(x, .33, z));
    add(grass, new THREE.CylinderGeometry(1.40, 1.46, .09, 22).translate(x, .38, z));
    add(accent, new THREE.CylinderGeometry(.92, 1.02, .08, 18).translate(x, .43, z));
  }

  const rows = [[.006,.22],[.255,.515],[.553,.793],[.835,.987]];
  for (const array of [measured.northArray, measured.southArray]) {
    for (const [v0,v1] of rows) {
      for (const [u0,u1,material] of [[.025,.165,flower],[.315,.61,grass],[.713,.965,red]] as const) {
        slab(cement, part(array, u0,u1,v0,v1), .048, .068);
        slab(material, part(array, u0+.012,u1-.012,v0+.007,v1-.007), .110, .056);
      }
    }
  }

  // Stepped cylindrical concrete litter bins beside Theatre Square benches (2022 panorama 04).
  const litterBin = (center: Point) => {
    add(cement, new THREE.CylinderGeometry(.24, .26, .10, 12).translate(center[0], .12, center[1]));
    add(cement, new THREE.CylinderGeometry(.22, .23, .48, 12).translate(center[0], .40, center[1]));
    add(cement, new THREE.CylinderGeometry(.245, .245, .06, 12).translate(center[0], .65, center[1]));
    add(iron, new THREE.CylinderGeometry(.17, .17, .05, 10).translate(center[0], .67, center[1]));
  };

  for (const [rowIdx, endpoints] of [measured.northBenches, measured.southBenches].entries()) {
    const [a,b] = endpoints;
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const yaw = Math.atan2(a[1]-b[1],b[0]-a[0]);
    const backSign = rowIdx === 0 ? -1 : 1;
    const modules = 5;
    const span = length / modules;
    for (let i = 0; i < modules; i++) {
      const at = mix(a,b,(i+.5)/modules);
      box(cement,at,.085,span-.26,.17,1.18,yaw);
      // Multi-slat bench seat and angled backrest with cast-iron end frames/armrests.
      const benchW = span - .78;
      for (const s of [-.14, 0, .14]) {
        const slat: Point = [at[0]+s*backSign*Math.sin(yaw), at[1]+s*backSign*Math.cos(yaw)];
        box(wood,slat,.49,benchW,.048,.115,yaw);
      }
      for (const [by, bz] of [[.67, .20], [.80, .23]] as const) {
        const back: Point = [at[0]+bz*backSign*Math.sin(yaw),at[1]+bz*backSign*Math.cos(yaw)];
        box(wood,back,by,benchW,.095,.045,yaw);
      }
      for (const t of [.20,.50,.80]) {
        const leg = mix(a,b,(i+t)/modules);
        box(iron,leg,.28,.075,.39,.44,yaw);
        const post: Point = [leg[0]+.21*backSign*Math.sin(yaw),leg[1]+.21*backSign*Math.cos(yaw)];
        box(iron,post,.66,.065,.42,.07,yaw);
      }
      for (const side of [-1, 1]) {
        const arm: Point = [
          at[0] + side * (benchW / 2 + .03) * Math.cos(yaw),
          at[1] - side * (benchW / 2 + .03) * Math.sin(yaw),
        ];
        box(iron, arm, .62, .055, .045, .44, yaw);
      }
      // Cylindrical stone litter bin at the end of alternating bench modules (panorama 04).
      if (i % 2 === 0 || i === modules - 1) {
        const binPos = mix(a, b, (i + .91) / modules);
        litterBin(binPos);
      }
    }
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
