import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sedan } from '../simulation/car-ground';

type Point = [number, number];

export function sedanShell(profile: Point[], halfWidth: number, sill: number,
    axles: readonly [number, number], wheelRadius: number, compression: number, inner: number) {
  const bevel = sedan.shellBevel;
  const archRadius = wheelRadius + 0.09;
  const archCenter = wheelRadius + compression + 0.016;
  const archSegments = 16;
  const arches = axles.map((z) => {
    const arc: Point[] = Array.from({ length: archSegments + 1 }, (_, index) => {
      const angle = Math.PI * index / archSegments;
      return [z + Math.cos(angle) * archRadius, archCenter + Math.sin(angle) * archRadius];
    });
    return [[z + archRadius, sill], ...arc, [z - archRadius, sill]] as Point[];
  });
  const sideProfile: Point[] = [...profile, [profile.at(-1)![0], sill], ...arches.flat(), [profile[0][0], sill]];
  const centralProfile: Point[] = [...profile, [profile.at(-1)![0], sill], [profile[0][0], sill]];
  const faces = [
    profileGeometry(centralProfile, 2 * (inner + 0.012), 0, 0),
    ...[-1, 1].map((side) => profileGeometry(sideProfile, halfWidth - inner - bevel, side * (halfWidth + inner - bevel) / 2, bevel)),
  ];
  const paint = mergeGeometries(faces)!;
  faces.forEach((face) => face.dispose());

  const liners: number[] = [];
  for (const side of [-1, 1]) {
    const inside = side * (inner + 0.018), outside = side * (halfWidth - 0.052);
    axles.forEach((axle, index) => {
      const points = arches[index].map(([z, y]) => [axle + (z - axle) * 0.94, y > sill ? archCenter + (y - archCenter) * 0.94 : sill]);
      for (let i = 1; i < points.length; i++) {
        const [z0, y0] = points[i - 1], [z1, y1] = points[i];
        const a = [inside, y0, z0], b = [outside, y0, z0], c = [outside, y1, z1], d = [inside, y1, z1];
        liners.push(...(side > 0 ? [...a, ...c, ...b, ...a, ...d, ...c] : [...a, ...b, ...c, ...a, ...c, ...d]));
        liners.push(...(side > 0 ? [inside, sill, axle, ...d, ...a] : [inside, sill, axle, ...a, ...d]));
      }
    });
  }
  const wheels = new THREE.BufferGeometry();
  wheels.setAttribute('position', new THREE.Float32BufferAttribute(liners, 3));
  wheels.computeVertexNormals();
  return { paint, wells: wheels };
}

function profileGeometry(points: Point[], width: number, x: number, bevel: number) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: bevel > 0,
    bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1 })
    .translate(0, 0, -width / 2).rotateY(-Math.PI / 2).translate(x, 0, 0);
}
