import type { Building, Point, Square } from './area';
import { streetLevels } from './street-levels';

export const mainRailwayStationId = 'way/25643412';
export const suburbanRailwayStationId = 'way/52078520';

// Axis fitted to the square-facing wall of way/25643412. U runs southeast
// along the facade and V runs out towards the square.
export const stationAxis = { x: -1518.1, z: -709.5, ux: .4374921, uz: .8992223 };
export function stationWorld(u: number, v: number): Point {
  return [stationAxis.x + u * stationAxis.ux + v * stationAxis.uz,
    stationAxis.z + u * stationAxis.uz - v * stationAxis.ux];
}
export function stationLocal(x: number, z: number): Point {
  const dx = x - stationAxis.x, dz = z - stationAxis.z;
  return [dx * stationAxis.ux + dz * stationAxis.uz, dx * stationAxis.uz - dz * stationAxis.ux];
}

export const stationCourtDimensions = {
  left: 4.72, right: 36.54, near: .03, far: 43.36,
  floor: -4.0, top: streetLevels.paving,
  stairStart: 28.44, rampStart: 4.0, leftRampEnd: 8.0, rightRampStart: 33.26, treads: 24,
};

export const stationCourtCut: Point[] = [
  stationWorld(stationCourtDimensions.left, stationCourtDimensions.near),
  stationWorld(stationCourtDimensions.right, stationCourtDimensions.near),
  stationWorld(stationCourtDimensions.right, stationCourtDimensions.far),
  stationWorld(stationCourtDimensions.left, stationCourtDimensions.far),
  stationWorld(stationCourtDimensions.left, stationCourtDimensions.near),
];

type Deck = { u0: number; u1: number; v0: number; v1: number; h0: number; h1: number };
const { left, right, near, far, floor, top, stairStart, rampStart, leftRampEnd, rightRampStart, treads } = stationCourtDimensions;
const tread = (far - stairStart) / treads;
const rise = (top - floor) / treads;
export const stationCourtDeck: readonly Deck[] = [
  { u0: leftRampEnd, u1: rightRampStart, v0: near, v1: stairStart, h0: floor, h1: floor },
  ...Array.from({ length: treads }, (_, i) => ({ u0: leftRampEnd, u1: rightRampStart,
    v0: stairStart + i * tread, v1: stairStart + (i + 1) * tread, h0: floor + (i + 1) * rise, h1: floor + (i + 1) * rise })),
  ...([[left, leftRampEnd], [rightRampStart, right]] as const).flatMap(([u0, u1]) => [
    { u0, u1, v0: near, v1: rampStart, h0: floor, h1: floor },
    { u0, u1, v0: rampStart, v1: far, h0: floor, h1: top },
  ]),
];

export function hasStationCorridor(world: Pick<Square, 'buildings'>) {
  return world.buildings.some(building => building.id === mainRailwayStationId);
}

export function stationCourtHeight(x: number, z: number): number | undefined {
  if (x < -1520 || x > -1455 || z < -735 || z > -670) return;
  const [u, v] = stationLocal(x, z);
  if (u < left || u > right || v < near || v > far) return;
  const deck = stationCourtDeck.find(s => u >= s.u0 && u <= s.u1 && v >= s.v0 && v <= s.v1);
  if (deck) return deck.h0 + (deck.h1 - deck.h0) * (v - deck.v0) / (deck.v1 - deck.v0);
}

export type StationVector = [number, number, number];
type CourtQuad = { points: [StationVector, StationVector, StationVector, StationVector]; kind: 'paving' | 'riser' | 'retaining' };
export function stationCourtQuads(): CourtQuad[] {
  const faces: CourtQuad[] = [];
  const point = (u: number, v: number, y: number): StationVector => {
    const [x, z] = stationWorld(u, v);
    return [x, y, z];
  };
  const add = (kind: CourtQuad['kind'], a: StationVector, b: StationVector, c: StationVector, d: StationVector) =>
    faces.push({ kind, points: [a, b, c, d] });
  for (const s of stationCourtDeck) {
    add('paving', point(s.u0, s.v0, s.h0), point(s.u1, s.v0, s.h0),
      point(s.u1, s.v1, s.h1), point(s.u0, s.v1, s.h1));
    if (s.u0 === leftRampEnd && s.v0 >= stairStart)
      add('riser', point(s.u0, s.v0, s.h0 - rise), point(s.u1, s.v0, s.h0 - rise),
        point(s.u1, s.v0, s.h0), point(s.u0, s.v0, s.h0));
    if (s.u0 === leftRampEnd && s.v1 > rampStart) {
      const v0=Math.max(s.v0,rampStart), v1=s.v1;
      const rampY=(v:number)=>floor+(top-floor)*(v-rampStart)/(far-rampStart);
      for (const u of [leftRampEnd,rightRampStart])
        add('retaining',point(u,v0,s.h0),point(u,v1,s.h1),point(u,v1,rampY(v1)),point(u,v0,rampY(v0)));
    }
    for (const edge of [left, right]) if (s.u0 === edge || s.u1 === edge) {
      const a = point(edge, s.v0, s.h0), b = point(edge, s.v1, s.h1);
      const c = point(edge, s.v1, top), d = point(edge, s.v0, top);
      if (edge === left) add('retaining', a, b, c, d);
      else add('retaining', b, a, d, c);
    }
  }
  // Granite front of the lower station level. Decorative doorway panels sit on this plane.
  add('retaining', point(left, near, floor), point(right, near, floor),
    point(right, near, top), point(left, near, top));
  return faces;
}

export const vokzalRoadLanes = new Map<string, number>([
  ['way/138362441', 8], ['way/172805396', 8], ['way/172805394', 8],
  ['way/172805395', 8], ['way/172805393', 8], ['way/132903876', 8], ['way/132903879', 8],
  ['way/1130684495', 8], ['way/132905065', 8], ['way/25657592', 8], ['way/389191733', 8],
  ['way/26004804', 6], ['way/1026597864', 6], ['way/448085386', 6], ['way/306633437', 6],
]);

export const stationParkingIds = new Set([
  'way/121153942', 'way/529348517', 'way/364282206', 'way/364282207', 'way/364282208', 'way/529351065',
]);

export const stationCourtRailLines = [
  {u:left-.04,v0:near,v1:far,y:top},
  {u:right+.04,v0:near,v1:far,y:top},
];
export const stationPlazaRailLines = [
  { u0:-62.2,u1:-34.5,v:27.5,y:top }, { u0:-31.4,u1:-9.2,v:27.5,y:top },
  { u0:42.1,u1:62.2,v:27.5,y:top }, { u0:65.6,u1:84.2,v:27.5,y:top },
];
export const stationRampInnerRail = {
  lines:[leftRampEnd-.038,rightRampStart+.038], v0:rampStart+.95, v1:far,
  floorAt:(v:number)=>floor+(top-floor)*(v-rampStart)/(far-rampStart),
};

export function stationCourtRailQuads(): [StationVector, StationVector, StationVector, StationVector][] {
  const outer = stationCourtRailLines.map(({u,v0,v1,y}): [StationVector,StationVector,StationVector,StationVector] => {
    const [a,b]=stationWorld(u,v0),[c,d]=stationWorld(u,v1);
    return [[a,y,b],[a,y+.91,b],[c,y+.91,d],[c,y,d]];
  });
  const { lines,v0,v1,floorAt }=stationRampInnerRail;
  const inner=lines.map((u): [StationVector,StationVector,StationVector,StationVector]=>{
    const [a,b]=stationWorld(u,v0),[c,d]=stationWorld(u,v1);
    return [[a,floorAt(v0),b],[a,floorAt(v0)+.91,b],[c,floorAt(v1)+.91,d],[c,floorAt(v1),d]];
  });
  const plaza=stationPlazaRailLines.map(({u0,u1,v,y}): [StationVector,StationVector,StationVector,StationVector]=>{
    const [a,b]=stationWorld(u0,v),[c,d]=stationWorld(u1,v);
    return [[a,y,b],[a,y+.91,b],[c,y+.91,d],[c,y,d]];
  });
  return [...outer,...inner,...plaza];
}

// The source records for these walls had an 8 m fallback. Floor counts are
// read from the public fronts in references 32–35 and projected at 3.2 m/floor.
const correctedStoreys = new Map([['way/124087636', 7], ['way/52078722', 6], ['way/476207207', 6],
  ['way/476207208', 6]]);

export function stationBuildingEnvelope(building: Building): Building {
  const levels = correctedStoreys.get(building.id);
  return levels && building.heightSource === 'default-estimate' ?
    { ...building, levels, height: levels * 3.2, heightSource: 'station-reference-levels-estimate' } : building;
}
