import type { Point } from './area';

export const streetLevels = {
  base: -0.05, park: 0.002, wood: 0.012, grass: 0.023, parking: 0.029,
  paving: 0.035, path: 0.04, curb: 0.043, avenue: 0.049, road: 0.052, plaza: 0.079,
} as const;
export const curbExtraWidth = 0.44;
export const plazaPavingId = 'relation/6656337';

export const operaPlacement = { x: 288.6633, y: 0.08, z: -155.0322, yaw: 0.154 };
export const memorialPlacement = { x: 78.2491, y: 0.08, z: -115.3351, yaw: 0.176 };

export interface GroundBox {
  x: number; z: number; width: number; depth: number; height: number;
}

export const operaApproach = { x: -89.025, z: 1.1, width: 2.92, depth: 74, height: 0.074 };
export const operaTreads: GroundBox[] = Array.from({ length: 5 }, (_, i) => ({
  x: -87.34 + i * 0.45, z: 1.1, width: 0.45, depth: 74, height: (i + 1) * 0.157,
}));
export const operaLanding: GroundBox = { x: -82.5, z: 1.1, width: 5.75, depth: 74, height: 0.9 };
export const operaDoorWallX = -79.625;
export const operaLampPlinths: GroundBox[] = [-23, 25.2].map((z) => ({
  x: -86.1, z, width: 1.42, depth: 1.47, height: 1.375,
}));
export const operaPierPlinths: GroundBox[] = [
  ...Array.from({ length: 12 }, (_, i) => [-84.95, 1.1 + (i - 5.5) * 4.73]),
  ...[-5.5, -4.5, 4.5, 5.5].map((i) => [-81.32, 1.1 + i * 4.73]),
].map(([x, z]) => ({ x, z, width: 2.19, depth: 2.25, height: 1.8 }));

export const memorialApron: Point[] = [
  [-11.66, 3.34], [-11.69, -20.73], [5.34, -20.75], [5.34, -8.11],
  [11.64, -8.12], [11.69, 20.74], [-1, 20.75], [-1.03, 3.34],
];
export const memorialApronHeight = 0.2;
export const memorialDais: GroundBox = { x: 0, z: -0.7, width: 9.2, depth: 39.5, height: 0.42 };
export const memorialDaisNosing: GroundBox = { x: 0.17, z: -0.7, width: 8.83, depth: 39.2, height: 0.55 };
export const memorialPedestals: GroundBox[] = [
  { x: 0.25, z: 0, width: 6.37, depth: 8.82, height: 0.89 },
  { x: 0.43, z: -13.2, width: 5.62, depth: 13.16, height: 1.75 },
  { x: 0.43, z: 13.15, width: 5.62, depth: 11.96, height: 1.75 },
];

// Top elevations of the three stacked solids that form the central plinth.
export const memorialUpperTiers = [
  { x: .35, z: 0, width: 5.95, depth: 8.45, height: 3.65, bottom: .55 },
  { x: .37, z: 0, width: 5.65, depth: 7.86, height: 4.15, bottom: 3.53 },
  { x: .34, z: 0, width: 5.9, depth: 8.06, height: 4.28, bottom: 4.10 },
];
export const memorialSurfaces = [memorialDais, memorialDaisNosing, ...memorialPedestals, ...memorialUpperTiers];

export const memorialSolids = [
  { ...memorialDais,bottom:0 }, { ...memorialDaisNosing,bottom:memorialDais.height },
  ...memorialUpperTiers, { ...memorialPedestals[0],bottom:.55 },
  ...memorialPedestals.slice(1).flatMap(cap => [
    { x:.47,z:cap.z,width:5.4,depth:cap.depth-.16,height:1.61,bottom:.55 },
    { ...cap,bottom:1.59 },
  ]),
];

export const memorialRaisedSolids = memorialSolids.slice(2);

// Separate shoe/leg volumes leave the space between the bronze figures traversable.
// Fractions and figure turns follow trousersAndShoes in the visible sculpture.
export const memorialFigureSolids = [
      [.2,0,4.28,6.5,-.16,.073,.077], [0,-17.3,1.75,5.3,-.16,.093,.087],
      [.65,-13.2,1.75,5.85,.08,-.072,.077], [0,-9.4,1.75,5.15,.30,.053,.092],
      [0,10.45,1.75,5.55,-.22,-.098,.087], [.65,15.8,1.75,5.2,.24,.067,.070],
    ].flatMap(([x,z,base,height,turn,stride,spread]) => {
      const boxes: (GroundBox & {bottom:number})[]=[];
      const angle = turn-Math.PI/2, top = base;
      for (const sign of [-1,1]) {
        const sx=sign*spread*height, sz=(sign*stride+.018)*height;
        const legX=x+sx*Math.cos(angle)+sz*Math.sin(angle), legZ=z-sx*Math.sin(angle)+sz*Math.cos(angle);
        boxes.push({x:legX,z:legZ,width:.14*height,depth:.088*height,height:top+.46*height,bottom:top});
      }
      boxes.push({x,z,width:.17*height,depth:.25*height,height:top+.94*height,bottom:top+.43*height});
      return boxes;
    });

export function landmarkLocal(placement: typeof operaPlacement, x: number, z: number) {
  const dx = x - placement.x, dz = z - placement.z;
  const c = Math.cos(placement.yaw), s = Math.sin(placement.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

export function landmarkWorld(placement: typeof operaPlacement, x: number, z: number): Point {
  const c = Math.cos(placement.yaw), s = Math.sin(placement.yaw);
  return [placement.x + x * c + z * s, placement.z - x * s + z * c];
}

export const operaApproachRing = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) =>
  landmarkWorld(operaPlacement, operaApproach.x + x * operaApproach.width / 2, operaApproach.z + z * operaApproach.depth / 2));

export function containsGroundBox(box: GroundBox, x: number, z: number, margin = 0) {
  return Math.abs(x - box.x) <= box.width / 2 + margin && Math.abs(z - box.z) <= box.depth / 2 + margin;
}

const operaGround = [...operaTreads, operaLanding, ...operaLampPlinths, ...operaPierPlinths];

export function operaPavement(x: number, z: number) {
  if (x < 190 || x > 225 || z < -192 || z > -94) return -Infinity;
  const local = landmarkLocal(operaPlacement, x, z);
  let height = containsGroundBox(operaApproach, local.x, local.z) ? operaApproach.height : -Infinity;
  for (const box of operaGround) {
    if (containsGroundBox(box, local.x, local.z)) height = Math.max(height, operaPlacement.y + box.height);
  }
  return height;
}
