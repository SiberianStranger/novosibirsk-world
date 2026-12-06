import polygonClipping from 'polygon-clipping';
import type { Building, Point } from './area';
import { centerFrontages } from './center-frontages';

const profile = centerFrontages.cooperative;
export const cooperativeRoof = { eave: profile.height * .84, lowerSlab: .12, upperSlab: .08 };

// Retain the two existing raised roof strips. Identify their outward normals
// from the footprint winding so a new starting vertex cannot move the roof.
export function cooperativeUpperRings(building: Building): Point[][][] {
  const ring = building.rings[0];
  const sign = Math.sign(ring.slice(1).reduce((s, [x,z], i) => s + ring[i][0]*z - x*ring[i][1], 0));
  const strips: Point[][][] = [];
  for (const [index, left, right] of [[0,.171,.835],[1,.089,.849]] as const) {
    const [cx,cz] = profile.mainEdges[index];
    const i = ring.findIndex(([x,z], j) => j+1 < ring.length &&
      Math.hypot((x+ring[j+1][0])/2-cx, (z+ring[j+1][1])/2-cz) < 1);
    if (i < 0) continue;
    const [x,z] = ring[i], dx = ring[i+1][0]-x, dz = ring[i+1][1]-z;
    const span = Math.hypot(dx,dz);
    const point = (u: number, depth: number): Point => [
      x + dx * (sign > 0 ? u : 1-u) + sign*dz*depth/span,
      z + dz * (sign > 0 ? u : 1-u) - sign*dx*depth/span,
    ];
    strips.push([[point(left,.02),point(right,.02),point(right,-19),point(left,-19),point(left,.02)]]);
  }
  if (strips.length !== 2) return [];
  return polygonClipping.intersection(building.rings, polygonClipping.union(strips[0], strips[1]));
}

// Disjoint footprints prevent a helicopter from landing on a hidden lower
// deck inside a raised wing. The returned heights include the visible slab.
export function* cooperativeVolumes(houses: Building[]): Generator<Building> {
  for (const house of houses) {
    if (house.id !== profile.id) { yield house; continue; }
    const upper = cooperativeUpperRings(house);
    const lower = upper.length ? polygonClipping.difference(house.rings, upper) : [house.rings];
    for (const rings of lower) yield { ...house, rings, height: house.baseHeight + cooperativeRoof.eave + cooperativeRoof.lowerSlab };
    for (const rings of upper) yield { ...house, rings, height: house.baseHeight + profile.height + cooperativeRoof.upperSlab };
  }
}
