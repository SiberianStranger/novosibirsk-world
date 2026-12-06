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

export type SuburbanPlatformStair = {
  readonly id: string;
  readonly platformRef: string;
  readonly uStart: number;
  readonly dir: -1 | 1;
  readonly vCenter: number;
  readonly width: number;
};

export const suburbanStationLayout = {
  plazaY: streetLevels.paving,
  skybridgeSoffitY: 4.20,
  skybridgeDeckY: 4.65,
  skybridgeRoofY: 8.05,
  concourseDeckY: 6.60,
  concourseSoffitY: 6.20,
  platformY: 1.12,
  // Upper-level entrance pavilion & approach stairs (way/1255699241 + 1255699242).
  pavilionU0: 139.30,
  pavilionU1: 154.95,
  pavilionV0: 23.95,
  pavilionV1: 36.80,
  porchV1: 39.50,
  stairU0: 143.50,
  stairU1: 152.00,
  stairVStart: 48.20,
  stairVEnd: 39.50,
  stairTreads: 28,
  leftRampU0: 133.80,
  rightRampU1: 160.60,
  rampV0: 37.10,
  rampV1: 39.40,
  doorU0: 144.40,
  doorU1: 151.10,
  // Elevated glass skybridge over way/457378033 driveway (way/1255699240).
  bridgeOuterU0: 142.85,
  bridgeOuterU1: 152.35,
  bridgeInnerU0: 143.40,
  bridgeInnerU1: 151.90,
  bridgeV0: 0.50,
  bridgeV1: 23.95,
  bridgeClearV0: 3.80,
  bridgeClearV1: 23.60,
  // Main Suburban Station hall (way/1255699239) & indoor concourse transition.
  hallU0: 122.20,
  hallU1: 155.25,
  hallV0: -41.20,
  hallV1: 0.50,
  hallEaveY: 13.85,
  hallRidgeY: 18.20,
  indoorU0: 141.40,
  indoorU1: 149.80,
  indoorRampVStart: -5.50,
  indoorRampVEnd: -19.50,
  westDoorU0: 141.60,
  westDoorU1: 149.40,
  // Open-air pedestrian overpass concourse bridge (way/26744523 + 453032362 + 453032358).
  overpassWideU0: 139.80,
  overpassWideU1: 151.00,
  overpassWideVEnd: -98.00,
  overpassNarrowU0: 141.60,
  overpassNarrowU1: 148.00,
  overpassVEnd: -178.00,
  stairRunHalf: 7.40,
  stairMidLanding: 1.40,
  stairFlightTreads: 16,
  platformStairs: [
    { id: 'platform-1-nw', platformRef: '1', uStart: 139.80, dir: -1, vCenter: -68.75, width: 3.20 },
    { id: 'platform-2-nw', platformRef: '2–3', uStart: 139.80, dir: -1, vCenter: -91.75, width: 3.20 },
    { id: 'platform-2-se', platformRef: '2–3', uStart: 151.00, dir: 1, vCenter: -91.75, width: 3.20 },
    { id: 'platform-3-nw', platformRef: '4–5', uStart: 141.60, dir: -1, vCenter: -114.25, width: 2.60 },
    { id: 'platform-3-se', platformRef: '4–5', uStart: 148.00, dir: 1, vCenter: -108.15, width: 2.10 },
    { id: 'platform-4-se', platformRef: '6–7', uStart: 148.00, dir: 1, vCenter: -128.00, width: 2.60 },
    { id: 'platform-5-se', platformRef: '8–9', uStart: 148.00, dir: 1, vCenter: -142.75, width: 2.40 },
    { id: 'platform-6-nw', platformRef: '10–11', uStart: 141.60, dir: -1, vCenter: -159.75, width: 3.00 },
    { id: 'platform-7-nw', platformRef: '12–13', uStart: 141.60, dir: -1, vCenter: -175.75, width: 2.80 },
  ] as readonly SuburbanPlatformStair[],
} as const;

export type StairStepBox = {
  u0: number; u1: number; v0: number; v1: number; yBottom: number; yTop: number;
};

export function suburbanApproachSteps(): StairStepBox[] {
  const S = suburbanStationLayout;
  const steps: StairStepBox[] = [];
  const dv = (S.stairVStart - S.stairVEnd) / S.stairTreads;
  const dy = (S.skybridgeDeckY - S.plazaY) / S.stairTreads;
  for (let i = 0; i < S.stairTreads; i++) {
    const v1 = S.stairVStart - i * dv;
    const v0 = v1 - dv;
    const yTop = S.plazaY + (i + 1) * dy;
    steps.push({ u0: S.stairU0, u1: S.stairU1, v0, v1, yBottom: yTop - dy, yTop });
  }
  return steps;
}

export function suburbanPlatformStairSteps(stair: SuburbanPlatformStair): StairStepBox[] {
  const S = suburbanStationLayout;
  const steps: StairStepBox[] = [];
  const halfW = stair.width / 2;
  const v0 = stair.vCenter - halfW, v1 = stair.vCenter + halfW;
  const totalDrop = S.concourseDeckY - S.platformY;
  const flightDrop = totalDrop / 2;
  const du = S.stairRunHalf / S.stairFlightTreads;
  const dy = flightDrop / S.stairFlightTreads;
  const midY = S.concourseDeckY - flightDrop;
  const addSpan = (a: number, b: number, yBottom: number, yTop: number) => {
    steps.push({ u0: Math.min(a, b), u1: Math.max(a, b), v0, v1, yBottom, yTop });
  };
  // Upper flight from concourse deck down to mid-landing.
  for (let i = 0; i < S.stairFlightTreads; i++) {
    const a = stair.uStart + stair.dir * (i * du);
    const b = a + stair.dir * du;
    const yTop = S.concourseDeckY - (i + 1) * dy;
    addSpan(a, b, yTop - 0.18, yTop);
  }
  // Mid-landing slab.
  const midStart = stair.uStart + stair.dir * S.stairRunHalf;
  const midEnd = midStart + stair.dir * S.stairMidLanding;
  addSpan(midStart, midEnd, midY - 0.20, midY);
  // Lower flight from mid-landing down to platform surface.
  for (let i = 0; i < S.stairFlightTreads; i++) {
    const a = midEnd + stair.dir * (i * du);
    const b = a + stair.dir * du;
    const yTop = midY - (i + 1) * dy;
    addSpan(a, b, yTop - 0.18, yTop);
  }
  return steps;
}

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
type CourtQuad = { points: [StationVector, StationVector, StationVector, StationVector]; kind: 'paving' | 'riser' | 'retaining' | 'suburban' };

function openIntervals(lo: number, hi: number, gaps: readonly [number, number][]): [number, number][] {
  const sorted = [...gaps].filter(([a, b]) => b > lo && a < hi).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cursor = lo;
  for (const [a, b] of sorted) {
    if (a > cursor + 0.02) out.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < hi - 0.02) out.push([cursor, hi]);
  return out;
}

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

  // Suburban Station 3D physical colliders: approach stairs & side ramps, upper pavilion,
  // elevated skybridge (with open roadway underneath), indoor concourse, overpass deck, and platform stairs.
  const S = suburbanStationLayout;
  const subDeck = (u0: number, u1: number, v0: number, v1: number, y0: number, y1 = y0) =>
    add('suburban', point(u0, v0, y0), point(u1, v0, y0), point(u1, v1, y1), point(u0, v1, y1));
  const subWallU = (u: number, v0: number, v1: number, y0: number, y1: number) =>
    add('suburban', point(u, v0, y0), point(u, v1, y0), point(u, v1, y1), point(u, v0, y1));
  const subWallV = (u0: number, u1: number, v: number, y0: number, y1: number) =>
    add('suburban', point(u0, v, y0), point(u1, v, y0), point(u1, v, y1), point(u0, v, y1));

  // 1. Approach stairs, porch landing, and lateral wheelchair ramps.
  for (const s of suburbanApproachSteps()) {
    subDeck(s.u0, s.u1, s.v0, s.v1, s.yTop);
    subWallV(s.u0, s.u1, s.v1, s.yBottom, s.yTop);
  }
  subDeck(142.20, 153.30, S.pavilionV1, S.porchV1, S.skybridgeDeckY);
  // Lateral wheelchair ramps rising from plazaY to skybridgeDeckY onto the porch landing.
  add('suburban', point(S.leftRampU0, S.rampV0, S.plazaY), point(142.20, S.rampV0, S.skybridgeDeckY),
    point(142.20, S.rampV1, S.skybridgeDeckY), point(S.leftRampU0, S.rampV1, S.plazaY));
  add('suburban', point(153.30, S.rampV0, S.skybridgeDeckY), point(S.rightRampU1, S.rampV0, S.plazaY),
    point(S.rightRampU1, S.rampV1, S.plazaY), point(153.30, S.rampV1, S.skybridgeDeckY));
  // Stair cheek walls and ramp guardrails.
  for (const u of [S.stairU0, S.stairU1]) subWallU(u, S.stairVEnd, S.stairVStart, 0, S.skybridgeDeckY + 0.95);
  for (const v of [S.rampV0, S.rampV1]) {
    add('suburban', point(S.leftRampU0, v, S.plazaY), point(142.20, v, S.skybridgeDeckY),
      point(142.20, v, S.skybridgeDeckY + 0.95), point(S.leftRampU0, v, S.plazaY + 0.95));
    add('suburban', point(153.30, v, S.skybridgeDeckY), point(S.rightRampU1, v, S.plazaY),
      point(S.rightRampU1, v, S.plazaY + 0.95), point(153.30, v, S.skybridgeDeckY + 0.95));
  }
  subWallV(142.20, S.stairU0, S.porchV1, 0, S.skybridgeDeckY + 0.95);
  subWallV(S.stairU1, 153.30, S.porchV1, 0, S.skybridgeDeckY + 0.95);

  // 2. Upper Entrance Pavilion concourse & outer walls (leaving 6.7 m doorway open at v = pavilionV1).
  subDeck(S.pavilionU0, S.pavilionU1, S.pavilionV0, S.pavilionV1, S.skybridgeDeckY);
  subDeck(S.pavilionU0, S.pavilionU1, S.pavilionV0, S.porchV1, 9.60);
  subWallU(S.pavilionU0, S.pavilionV0, S.pavilionV1, 0, 9.60);
  subWallU(S.pavilionU1, S.pavilionV0, S.pavilionV1, 0, 9.60);
  subWallV(S.pavilionU0, S.doorU0, S.pavilionV1, 0, 9.60);
  subWallV(S.doorU1, S.pavilionU1, S.pavilionV1, 0, 9.60);
  subWallV(S.doorU0, S.doorU1, S.pavilionV1, 7.15, 9.60);
  subWallV(S.pavilionU0, S.bridgeInnerU0, S.pavilionV0, 0, 9.60);
  subWallV(S.bridgeInnerU1, S.pavilionU1, S.pavilionV0, 0, 9.60);

  // 3. Elevated Glass Skybridge (soffit at 4.20 m clearing way/457378033 roadway below).
  subDeck(S.bridgeInnerU0, S.bridgeInnerU1, S.bridgeV0, S.bridgeV1, S.skybridgeDeckY);
  subDeck(S.bridgeOuterU0, S.bridgeOuterU1, S.bridgeClearV0, S.bridgeClearV1, S.skybridgeSoffitY);
  subDeck(S.bridgeOuterU0, S.bridgeOuterU1, S.bridgeV0, S.bridgeV1, S.skybridgeRoofY);
  subWallU(S.bridgeInnerU0, S.bridgeV0, S.bridgeV1, S.skybridgeDeckY, S.skybridgeRoofY);
  subWallU(S.bridgeInnerU1, S.bridgeV0, S.bridgeV1, S.skybridgeDeckY, S.skybridgeRoofY);
  // Lower structural piers outside the roadway (west pier at v = 0.50..3.80, east pier at v = 23.60..26.40).
  for (const [u0, u1] of [[S.bridgeOuterU0, 144.10], [151.10, S.bridgeOuterU1]] as const) {
    subWallU(u0, S.bridgeV0, S.bridgeClearV0, 0, S.skybridgeSoffitY);
    subWallU(u1, S.bridgeV0, S.bridgeClearV0, 0, S.skybridgeSoffitY);
    subWallV(u0, u1, S.bridgeClearV0, 0, S.skybridgeSoffitY);
  }

  // 4. Main Suburban Station Hall outer shell & indoor concourse corridor.
  subWallU(S.hallU0, S.hallV0, S.hallV1, 0, S.hallEaveY);
  subWallU(S.hallU1, S.hallV0, S.hallV1, 0, S.hallEaveY);
  subWallV(S.hallU0, S.bridgeInnerU0, S.hallV1, 0, S.hallEaveY);
  subWallV(S.bridgeInnerU1, S.hallU1, S.hallV1, 0, S.hallEaveY);
  subWallV(S.bridgeInnerU0, S.bridgeInnerU1, S.hallV1, 0, S.skybridgeDeckY);
  subWallV(S.bridgeInnerU0, S.bridgeInnerU1, S.hallV1, S.skybridgeRoofY, S.hallEaveY);
  subWallV(S.hallU0, S.westDoorU0, S.hallV0, 0, S.hallEaveY);
  subWallV(S.westDoorU1, S.hallU1, S.hallV0, 0, S.hallEaveY);
  subWallV(S.westDoorU0, S.westDoorU1, S.hallV0, 0, S.concourseDeckY);
  subWallV(S.westDoorU0, S.westDoorU1, S.hallV0, 9.60, S.hallEaveY);
  subDeck(S.hallU0, S.hallU1, S.hallV0, S.hallV1, S.hallEaveY);
  // Rounded north turret (way/1255699238) outer drum collision.
  for (let i = 0; i < 8; i++) {
    const a0 = -Math.PI / 2 + i * Math.PI / 8, a1 = -Math.PI / 2 + (i + 1) * Math.PI / 8;
    const u0 = 122.20 - Math.cos(a0) * 4.42, v0 = -20.10 + Math.sin(a0) * 4.12;
    const u1 = 122.20 - Math.cos(a1) * 4.42, v1 = -20.10 + Math.sin(a1) * 4.12;
    add('suburban', point(u0, v0, 0), point(u1, v1, 0), point(u1, v1, 14.80), point(u0, v0, 14.80));
  }
  // Indoor walkable concourse from Skybridge (y=4.65) to West Concourse Doors (y=6.60).
  subDeck(S.indoorU0, S.bridgeInnerU1, S.indoorRampVStart, S.hallV1, S.skybridgeDeckY);
  subDeck(S.indoorU0, S.indoorU1, S.indoorRampVEnd, S.indoorRampVStart, S.concourseDeckY, S.skybridgeDeckY);
  subDeck(S.indoorU0, S.indoorU1, S.hallV0, S.indoorRampVEnd, S.concourseDeckY);
  subWallU(S.indoorU0, S.hallV0, S.hallV1, S.skybridgeDeckY, 10.20);
  subWallU(S.bridgeInnerU1, S.indoorRampVStart, S.hallV1, S.skybridgeDeckY, 10.20);
  subWallV(S.indoorU1, S.bridgeInnerU1, S.indoorRampVStart, S.skybridgeDeckY, 10.20);
  subWallU(S.indoorU1, S.hallV0, S.indoorRampVStart, S.skybridgeDeckY, 10.20);

  // 5. Open-air pedestrian overpass concourse bridge & descending platform stairways.
  subDeck(S.overpassWideU0, S.overpassWideU1, S.overpassWideVEnd, S.hallV0, S.concourseDeckY);
  subDeck(S.overpassWideU0, S.overpassWideU1, S.overpassWideVEnd, S.hallV0, S.concourseSoffitY);
  subDeck(S.overpassNarrowU0, S.overpassNarrowU1, S.overpassVEnd, S.overpassWideVEnd, S.concourseDeckY);
  subDeck(S.overpassNarrowU0, S.overpassNarrowU1, S.overpassVEnd, S.overpassWideVEnd, S.concourseSoffitY);

  // Overpass deck side guardrails, leaving openings only at each descending platform stairway mouth.
  const wideNWGaps = S.platformStairs.filter(s => s.uStart === S.overpassWideU0)
    .map((s): [number, number] => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]);
  const wideSEGaps = S.platformStairs.filter(s => s.uStart === S.overpassWideU1)
    .map((s): [number, number] => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]);
  const narrowNWGaps = S.platformStairs.filter(s => s.uStart === S.overpassNarrowU0)
    .map((s): [number, number] => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]);
  const narrowSEGaps = S.platformStairs.filter(s => s.uStart === S.overpassNarrowU1)
    .map((s): [number, number] => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]);

  for (const [v0, v1] of openIntervals(S.overpassWideVEnd, S.hallV0, wideNWGaps))
    subWallU(S.overpassWideU0, v0, v1, S.concourseDeckY, S.concourseDeckY + 1.08);
  for (const [v0, v1] of openIntervals(S.overpassWideVEnd, S.hallV0, wideSEGaps))
    subWallU(S.overpassWideU1, v0, v1, S.concourseDeckY, S.concourseDeckY + 1.08);
  for (const [v0, v1] of openIntervals(S.overpassVEnd, S.overpassWideVEnd, narrowNWGaps))
    subWallU(S.overpassNarrowU0, v0, v1, S.concourseDeckY, S.concourseDeckY + 1.08);
  for (const [v0, v1] of openIntervals(S.overpassVEnd, S.overpassWideVEnd, narrowSEGaps))
    subWallU(S.overpassNarrowU1, v0, v1, S.concourseDeckY, S.concourseDeckY + 1.08);
  // Transition step shoulders at v = overpassWideVEnd and west end cap at v = overpassVEnd.
  subWallV(S.overpassWideU0, S.overpassNarrowU0, S.overpassWideVEnd, S.concourseDeckY, S.concourseDeckY + 1.08);
  subWallV(S.overpassNarrowU1, S.overpassWideU1, S.overpassWideVEnd, S.concourseDeckY, S.concourseDeckY + 1.08);
  subWallV(S.overpassNarrowU0, S.overpassNarrowU1, S.overpassVEnd, S.concourseDeckY, S.concourseDeckY + 1.08);
  subWallV(S.overpassWideU0, S.westDoorU0, S.hallV0, S.concourseDeckY, S.concourseDeckY + 1.08);
  subWallV(S.westDoorU1, S.overpassWideU1, S.hallV0, S.concourseDeckY, S.concourseDeckY + 1.08);

  // Descending stairways onto Platforms 1–7 (with two flights, mid-landing, risers, and side guardrails).
  for (const stair of S.platformStairs) {
    for (const step of suburbanPlatformStairSteps(stair)) {
      subDeck(step.u0, step.u1, step.v0, step.v1, step.yTop);
      const riserU = stair.dir > 0 ? step.u0 : step.u1;
      subWallU(riserU, step.v0, step.v1, step.yBottom, step.yTop);
    }
    const midStart = stair.uStart + stair.dir * S.stairRunHalf;
    const midEnd = midStart + stair.dir * S.stairMidLanding;
    const endU = midEnd + stair.dir * S.stairRunHalf;
    const midY = (S.concourseDeckY + S.platformY) / 2;
    for (const v of [stair.vCenter - stair.width / 2, stair.vCenter + stair.width / 2]) {
      add('suburban', point(stair.uStart, v, S.concourseDeckY), point(midStart, v, midY),
        point(midStart, v, midY + 1.02), point(stair.uStart, v, S.concourseDeckY + 1.02));
      subWallV(Math.min(midStart, midEnd), Math.max(midStart, midEnd), v, midY, midY + 1.02);
      add('suburban', point(midEnd, v, midY), point(endU, v, S.platformY),
        point(endU, v, S.platformY + 1.02), point(midEnd, v, midY + 1.02));
    }
  }
  // Upper terrace balustrade collider along the lower parking loop (u = 87.3..139.3, v = 24.8).
  subWallV(87.30, S.pavilionU0, 24.80, 0, 1.08);
  subWallU(87.30, 0.20, 24.80, 0, 1.08);
  subWallV(S.pavilionU1, 173.50, 24.80, 0, 1.08);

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
  if (building.id === suburbanRailwayStationId || building.id === 'way/1255699240') {
    return { ...building, baseHeight: suburbanStationLayout.skybridgeSoffitY, height: suburbanStationLayout.skybridgeRoofY };
  }
  const levels = correctedStoreys.get(building.id);
  return levels && building.heightSource === 'default-estimate' ?
    { ...building, levels, height: levels * 3.2, heightSource: 'station-reference-levels-estimate' } : building;
}
