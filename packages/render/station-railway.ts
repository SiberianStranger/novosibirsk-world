import type { Building, Point } from '../world/area';
import {
  mainRailwayStationId, stationLocal, stationWorld,
  suburbanApproachSteps, suburbanPlatformStairSteps, suburbanStationLayout as S,
  type StationVector,
} from '../world/station-corridor';
import type { WallStrip } from './generic-buildings';
import { StationLettering, StationMesh, wallRect, type FaceProject } from './station-mesh';

const white = 0xe2dfd0, highlight = 0xf0ecdd, dark = 0x263d43;
const subMint = 0x67bfb2, subMintDeep = 0x4ca498, subStrut = 0x5cc4a9;
const subWhite = 0xefede4, subTrim = 0xdfddd0;
const plinthDark = 0x363b3e, plinthJoint = 0x494f53, graniteStep = 0x5b6063, graniteRiser = 0x45494c;
const roofEmerald = 0x2e6d5b, roofDark = 0x235647;
const skyGlass = 0x2d587a, skyGlassLight = 0x3d7096, hallGlass = 0x273a42;
const doorBurgundy = 0x5c2624, ledBg = 0x281315, ledRed = 0xd63b2f, cupolaBlue = 0x2f548c;
const bridgeDeck = 0xbab9b1, bridgeGirder = 0x8e918c, steelGrey = 0x9aa1a2, railRed = 0xb93c32;

export const railwayProject: FaceProject = (u, y, v) => {
  const [x, z] = stationWorld(u, v);
  return [x, y, z];
};

// Local planar face projector in (u, y, v) station space:
// x runs from (u0, v0) to (u1, v1), y is world elevation, and offset pushes outward along normal.
function stationFace(u0: number, v0: number, u1: number, v1: number, outSign = 1): FaceProject {
  const len = Math.hypot(u1 - u0, v1 - v0) || 1;
  const du = (u1 - u0) / len, dv = (v1 - v0) / len;
  const nu = dv * outSign, nv = -du * outSign;
  return (x, y, off) => railwayProject(u0 + du * x + nu * off, y, v0 + dv * x + nv * off);
}

function beam(mesh: StationMesh, a: StationVector, b: StationVector, halfW: number, color: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  let ux = -dz, uz = dx;
  const hLen = Math.hypot(ux, uz);
  if (hLen < 1e-4) { ux = 1; uz = 0; } else { ux /= hLen; uz /= hLen; }
  const vx = (dy * uz) / len, vy = (dz * ux - dx * uz) / len, vz = (-dy * ux) / len;
  const pt = (p: StationVector, su: number, sv: number): StationVector => [
    p[0] + (ux * su + vx * sv) * halfW,
    p[1] + sv * vy * halfW,
    p[2] + (uz * su + vz * sv) * halfW,
  ];
  const c: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [u0, v0] = c[i], [u1, v1] = c[(i + 1) % 4];
    mesh.face([pt(a, u0, v0), pt(a, u1, v1), pt(b, u1, v1), pt(b, u0, v0)], color);
  }
}

export function archWindow(body: StationMesh, p: FaceProject, u: number, foot: number,
  width: number, shoulder: number, rise: number, depth: number, casing: number, bays: number) {
  const halves = 12, radius = width / 2;
  const inner = (a: number) => [u + radius * Math.cos(a), shoulder + rise * Math.sin(a)] as const;
  const outer = (a: number) => [u + (radius + casing) * Math.cos(a), shoulder + (rise + casing) * Math.sin(a)] as const;
  const glazingTop = (x: number) => shoulder + rise * Math.sqrt(Math.max(0, 1 - ((x - u) / radius) ** 2));
  wallRect(body, p, u - radius, foot, u + radius, shoulder, depth, dark);
  for (let i = 0; i < halves; i++) {
    const a = Math.PI * i / halves, b = Math.PI * (i + 1) / halves, i0 = inner(a), i1 = inner(b), o0 = outer(a), o1 = outer(b);
    body.face([p(u, shoulder, depth), p(i0[0], i0[1], depth), p(i1[0], i1[1], depth)], i % 4 === 1 ? 0x304951 : dark);
    body.face([p(i0[0], i0[1], depth + .115), p(o0[0], o0[1], depth + .115), p(o1[0], o1[1], depth + .115), p(i1[0], i1[1], depth + .115)], white);
    body.face([p(i0[0], i0[1], depth), p(i0[0], i0[1], depth + .115), p(i1[0], i1[1], depth + .115), p(i1[0], i1[1], depth)], 0xc4c3b9);
  }
  for (const side of [-1, 1]) {
    body.box(p, u + side * (radius + casing * .5), (foot + shoulder) / 2, depth + .065, casing, shoulder - foot, .17, white);
    body.box(p, u + side * (radius + casing * .5), shoulder, depth + .10, casing + .13, .25, .22, highlight);
  }
  for (let j = 1; j < bays; j++) {
    const x = u - radius + width * j / bays;
    wallRect(body, p, x - .047, foot, x + .047, glazingTop(x) - .015, depth + .014, 0x171c20);
  }
  for (let y = foot + .7; y < shoulder + rise - .08; y += Math.max(.54, width / 13)) {
    const half = y < shoulder ? radius : radius * Math.sqrt(Math.max(0, 1 - ((y - shoulder) / rise) ** 2));
    wallRect(body, p, u - half, y - .042, u + half, y + .042, depth + .016, 0x1c292e);
  }
}

function cresting(near: StationMesh, p: FaceProject, x0: number, x1: number, y: number, offset: number, height = .48) {
  wallRect(near, p, x0, y, x1, y + .045, offset, 0xd8dad6);
  wallRect(near, p, x0, y + height, x1, y + height + .04, offset, 0xd8dad6);
  const count = Math.max(2, Math.round((x1 - x0) / .85));
  const step = (x1 - x0) / count;
  for (let i = 0; i <= count; i++) {
    const x = x0 + i * step;
    wallRect(near, p, x - .028, y, x + .028, y + height + .08, offset, 0xe4e5de);
    if (i < count) {
      const mx = x + step * .5;
      near.face([p(x + .06, y + .05, offset), p(mx, y + height - .04, offset), p(mx, y + height - .13, offset)], 0xcfd2cc);
      near.face([p(x + step - .06, y + .05, offset), p(mx, y + height - .13, offset), p(mx, y + height - .04, offset)], 0xcfd2cc);
    }
  }
}

function curvedGable(mesh: StationMesh, p: FaceProject, x0: number, x1: number, baseY: number, riseY: number,
  depth: number, color: number, rimColor = roofEmerald, segments = 16) {
  const mid = (x0 + x1) / 2, half = (x1 - x0) / 2;
  for (let i = 0; i < segments; i++) {
    const t0 = -1 + 2 * i / segments, t1 = -1 + 2 * (i + 1) / segments;
    const xa = mid + half * t0, xb = mid + half * t1;
    const ya = baseY + riseY * Math.sqrt(Math.max(0, 1 - t0 * t0 * .88));
    const yb = baseY + riseY * Math.sqrt(Math.max(0, 1 - t1 * t1 * .88));
    mesh.face([p(xa, baseY, depth), p(xb, baseY, depth), p(xb, yb, depth), p(xa, ya, depth)], color);
    mesh.face([p(xa, ya, 0), p(xa, ya, depth + .08), p(xb, yb, depth + .08), p(xb, yb, 0)], rimColor);
    mesh.face([p(xa, ya, depth + .08), p(xb, yb, depth + .08), p(xb, yb - .16, depth + .08), p(xa, ya - .16, depth + .08)], highlight);
  }
}

function horseshoePortal(body: StationMesh, p: FaceProject, center: number, footY: number, archSpringY: number,
  crownY: number, outerW: number, winW: number, depth = .24) {
  // Characteristic white curved horseshoe-arch frame of Novosibirsk Suburban Station (photos #5, #6, #13, #14, #16).
  const halfOuter = outerW / 2, halfWin = winW / 2;
  const rise = crownY - archSpringY;
  // Tapered white cheek piers flanking the tall arched window.
  for (const side of [-1, 1]) {
    const in0 = center + side * halfWin, in1 = center + side * (halfWin + .18);
    const out0 = center + side * (halfOuter - .32), out1 = center + side * halfOuter;
    body.face([p(in0, footY, depth), p(out0, footY, depth), p(out1, archSpringY, depth), p(in1, archSpringY, depth)], subWhite);
    body.face([p(out0, footY, 0), p(out0, footY, depth), p(out1, archSpringY, depth), p(out1, archSpringY, 0)], subTrim);
  }
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI * i / segs, a1 = Math.PI * (i + 1) / segs;
    const ix0 = center + halfWin * Math.cos(a0), iy0 = archSpringY + (rise - 1.15) * Math.sin(a0);
    const ix1 = center + halfWin * Math.cos(a1), iy1 = archSpringY + (rise - 1.15) * Math.sin(a1);
    const ox0 = center + (halfOuter + .22 * Math.sin(a0)) * Math.cos(a0), oy0 = archSpringY + rise * Math.sin(a0);
    const ox1 = center + (halfOuter + .22 * Math.sin(a1)) * Math.cos(a1), oy1 = archSpringY + rise * Math.sin(a1);
    body.face([p(ix0, iy0, depth), p(ox0, oy0, depth), p(ox1, oy1, depth), p(ix1, iy1, depth)], subWhite);
    body.face([p(ox0, oy0, -.15), p(ox0, oy0, depth + .06), p(ox1, oy1, depth + .06), p(ox1, oy1, -.15)], roofEmerald);
  }
  archWindow(body, p, center, footY, winW, archSpringY - .25, rise - 1.05, .06, .16, 4);
}

function oculusSquare(body: StationMesh, distant: StationMesh, p: FaceProject, x: number, y: number, size = .74) {
  const h = size / 2;
  wallRect(body, p, x - h, y - h, x + h, y + h, .055, subWhite);
  wallRect(body, p, x - h + .14, y - h + .14, x + h - .14, y + h - .14, .068, subMintDeep);
  wallRect(distant, p, x - h + .12, y - h + .12, x + h - .12, y + h - .12, .02, subMintDeep);
}

function rusticatedPlinth(skin: StationMesh, near: StationMesh, p: FaceProject, x0: number, x1: number,
  y0: number, y1: number, courses = 6) {
  wallRect(skin, p, x0, y0, x1, y1, 0, plinthDark);
  const step = (y1 - y0) / courses;
  for (let i = 1; i < courses; i++) {
    const y = y0 + i * step;
    wallRect(near, p, x0, y - .022, x1, y + .022, .018, plinthJoint);
  }
  bodyCornice(skin, p, x0, x1, y1, .16, .12, subWhite);
}

function bodyCornice(mesh: StationMesh, p: FaceProject, x0: number, x1: number, y: number, h: number, d: number, color: number) {
  mesh.box(p, (x0 + x1) / 2, y, d / 2, x1 - x0, h, d, color);
}

function mainPortal(body: StationMesh, near: StationMesh, lettering: StationLettering, grade: number) {
  const p = railwayProject, center = 20.16;
  // Owner frame 49 registers the opening against the four corners of its
  // 42.10 m portal. The glazing occupies about 30% of that width.
  archWindow(body, p, center, grade + 2.76, 12.9, grade + 8.34, 7.38, .074, 1.85, 14);
  for (const [u, direction] of [[.72, -1], [36.7, 1]]) {
    body.box(p, u, grade + 12.35, .13, 2.0, 23.94, .45, white);
    body.box(p, u + direction * 1.8, grade + 12.1, .10, 1.05, 23.8, .27, 0xd7d8cf);
    body.box(p, u, grade + 22.2, .35, 4.95, .26, .86, highlight);
    body.box(p, u, grade + 24.25, .25, 5.45, .42, .7, white);
    body.box(p, u, grade + 27.9, .23, 5.8, .24, .66, highlight);
    wallRect(body, p, u - .48, grade + 25.03, u + .48, grade + 27.68, .47, 0xe6e5db);
    near.box(p, u + direction * .86, grade + 29.67, .01, .05, 2.15, .05, 0x7c8180);
  }
  for (const u of [1.95, 33.95]) {
    archWindow(body, p, u, grade + 2.53, 3.86, grade + 4.92, 1.29, .072, .42, 5);
    for (let d = -1; d <= 1; d++) wallRect(body, p, u + d * .83 - .31, grade + 6.10, u + d * .83 + .31, grade + 7.07, .079, 0x5d7677);
  }
  for (const y of [grade + .56, grade + 1.18, grade + 24.64, grade + 26.57, grade + 27.1])
    body.box(p, 18.53, y, .18, 39.35, .24, .46, white);
  for (let u = 4; u < 34; u += 1.78) wallRect(body, p, u - .48, grade + 25.67, u + .48, grade + 26.21, .07, 0x488b84);
  for (const [u, w] of [[-34, 53], [52.2, 25]]) {
    body.box(p, u, grade + 18.37, .29, w, .32, .63, highlight);
    body.box(p, u, grade + 17.94, .2, w, .15, .31, white);
    body.box(p, u, grade + 1.1, .2, w, .22, .34, white);
    for (let v = u - w / 2; v < u + w / 2; v += 4) near.box(p, v, grade + 19.56, .02, .05, .70, .055, 0x656e6a);
  }
  lettering.place('ВОКЗАЛ', '#2d4245', p, 51.4, grade + 19.76, 16.4, 1.57, .12, '700 41px Georgia');
  lettering.place('НОВОСИБИРСК-ГЛАВНЫЙ', '#243d40', p, -35, grade + 19.76, 35, 1.50, .12, '700 34px Georgia');
  body.box(p, center, grade + 28.74, .13, 4.5, 1.02, .26, 0x26353c);
  lettering.place('16:32', '#d7e6ec', p, center, grade + 28.72, 3.2, .95, .273, '700 39px monospace');

  // Three large arched lower court windows only.
  const lower: FaceProject = (u, y, v) => railwayProject(u, y, v + .045);
  for (const u of [15.55, 20.25, 24.85]) archWindow(body, lower, u, -3.98, 2.9, -1.84, 1.03, .035, .21, 5);

  const shorterWing = [41.1, 43.4, 45.75, 49.62, 52.2, 54.75, 57.4, 62.9];
  const longerWing = [-64.2, -62.3, -59.9, -57.8, -54.9, -52.7, -50.55, -48.3, -46.1, -43.94,
    -40.1, -37.95, -35.8, -33.7, -31.55, -29.37, -27.15, -23.55, -21.35, -19.15, -17.02, -14.8,
    -12.64, -9.3, -7.15, -5.0];
  for (const axis of [...shorterWing, ...longerWing]) {
    for (const [bottom, height, width] of [[1.28, 1.10, .73], [3.28, 4.67, 1.30], [9.34, 3.81, 1.29], [16.18, .77, .83]]) {
      wallRect(body, p, axis - width / 2 - .13, grade + bottom - .09, axis + width / 2 + .13, grade + bottom + height + .10, .025, white);
      wallRect(body, p, axis - width / 2, grade + bottom, axis + width / 2, grade + bottom + height, .040, dark);
      if (height < 2) continue;
      wallRect(body, p, axis - .025, grade + bottom, axis + .025, grade + bottom + height, .046, 0x647477);
      for (const row of [.21, .43, .65, .84]) {
        const y = grade + bottom + height * row;
        wallRect(body, p, axis - width / 2, y - .022, axis + width / 2, y + .022, .047, 0x586668);
      }
      if (bottom < 9) body.box(p, axis + width / 2 + .35, grade + 9, .14, .41, 11.3, .29, white);
    }
  }
  for (const axis of [47.7, 60.4, -56.4, -42.0, -25.3, -10.9]) {
    wallRect(body, p, axis - .40, grade + 10.04, axis + .40, grade + 12.94, .045, dark);
    wallRect(body, p, axis - .34, grade + 1.37, axis + .34, grade + 2.41, .042, dark);
  }
}

export function buildSuburbanStationComplex(
  skin: StationMesh, body: StationMesh, near: StationMesh, top: StationMesh, distant: StationMesh,
  lettering: StationLettering,
) {
  const P = railwayProject;
  const deckY = S.skybridgeDeckY, concourseY = S.concourseDeckY;

  // =========================================================================
  // 1. UPPER-LEVEL ENTRANCE PAVILION, APPROACH STAIRS & RAMPS (Images #6,#7,#9,#11,#14)
  // =========================================================================
  const frontW = S.pavilionU1 - S.pavilionU0; // 15.65 m
  const sideLen = S.pavilionV1 - S.pavilionV0; // 12.85 m
  const pavFront = stationFace(S.pavilionU0, S.pavilionV1, S.pavilionU1, S.pavilionV1, -1); // faces +V
  const pavNW = stationFace(S.pavilionU0, S.pavilionV0, S.pavilionU0, S.pavilionV1, -1); // faces -U
  const pavSE = stationFace(S.pavilionU1, S.pavilionV1, S.pavilionU1, S.pavilionV0, -1); // faces +U
  const pavRear = stationFace(S.pavilionU1, S.pavilionV0, S.pavilionU0, S.pavilionV0, -1); // faces -V

  // Granite approach stairs (28 treads) & cheek walls.
  const approach = suburbanApproachSteps();
  for (const [i, s] of approach.entries()) {
    body.face([P(s.u0, s.yTop, s.v0), P(s.u1, s.yTop, s.v0), P(s.u1, s.yTop, s.v1), P(s.u0, s.yTop, s.v1)], graniteStep);
    body.face([P(s.u0, s.yBottom, s.v1), P(s.u1, s.yBottom, s.v1), P(s.u1, s.yTop, s.v1), P(s.u0, s.yTop, s.v1)], graniteRiser);
    if (i === 0 || i === approach.length - 1) {
      near.face([P(s.u0 + .15, s.yTop + .005, s.v1 - .09), P(s.u1 - .15, s.yTop + .005, s.v1 - .09),
        P(s.u1 - .15, s.yTop + .005, s.v1 - .02), P(s.u0 + .15, s.yTop + .005, s.v1 - .02)], 0xd5b34c);
    }
  }
  // Porch landing & pavilion interior floor.
  skin.face([P(142.20, deckY, S.pavilionV1), P(153.30, deckY, S.pavilionV1),
    P(153.30, deckY, S.porchV1), P(142.20, deckY, S.porchV1)], graniteStep);
  skin.face([P(S.pavilionU0, deckY, S.pavilionV0), P(S.pavilionU1, deckY, S.pavilionV0),
    P(S.pavilionU1, deckY, S.pavilionV1), P(S.pavilionU0, deckY, S.pavilionV1)], 0x9b9b94);
  // Central stainless stair handrail & dark-granite cheek parapets.
  const midStairU = (S.stairU0 + S.stairU1) / 2;
  beam(near, P(midStairU, S.plazaY + .92, S.stairVStart), P(midStairU, deckY + .92, S.stairVEnd), .032, steelGrey);
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const v = S.stairVStart + (S.stairVEnd - S.stairVStart) * t;
    const y = S.plazaY + (deckY - S.plazaY) * t;
    beam(near, P(midStairU, y, v), P(midStairU, y + .92, v), .026, steelGrey);
  }
  for (const u of [S.stairU0 - .14, S.stairU1 + .14]) {
    body.face([P(u, 0, S.stairVEnd), P(u, 0, S.stairVStart),
      P(u, S.plazaY + .72, S.stairVStart), P(u, deckY + .72, S.stairVEnd)], plinthDark);
    beam(near, P(u, S.plazaY + .95, S.stairVStart), P(u, deckY + .95, S.stairVEnd), .034, steelGrey);
  }
  // Lateral wheelchair ramps (left & right of portico, Images #6, #7, #14).
  for (const [uFoot, uTop] of [[S.leftRampU0, 142.20], [S.rightRampU1, 153.30]] as const) {
    const uMin = Math.min(uFoot, uTop), uMax = Math.max(uFoot, uTop);
    const y0 = uFoot < uTop ? S.plazaY : deckY, y1 = uFoot < uTop ? deckY : S.plazaY;
    body.face([P(uMin, y0, S.rampV0), P(uMax, y1, S.rampV0), P(uMax, y1, S.rampV1), P(uMin, y0, S.rampV1)], graniteStep);
    for (const v of [S.rampV0, S.rampV1]) {
      skin.face([P(uMin, 0, v), P(uMax, 0, v), P(uMax, y1, v), P(uMin, y0, v)], plinthDark);
      beam(near, P(uMin, y0 + .92, v), P(uMax, y1 + .92, v), .03, steelGrey);
      beam(near, P(uMin, y0 + .48, v), P(uMax, y1 + .48, v), .02, steelGrey);
      for (let k = 0; k <= 5; k++) {
        const t = k / 5, u = uMin + (uMax - uMin) * t, y = y0 + (y1 - y0) * t;
        beam(near, P(u, y, v), P(u, y + .92, v), .024, steelGrey);
      }
    }
  }
  // Solid plinth under the porch landing.
  for (const [u0, u1] of [[142.20, S.stairU0], [S.stairU1, 153.30]] as const) {
    const f = stationFace(u0, S.porchV1, u1, S.porchV1, -1);
    rusticatedPlinth(skin, near, f, 0, u1 - u0, 0, deckY, 6);
  }

  // Pavilion side facades (NW & SE) with dark-grey rusticated base, 6 turquoise panels, and barrel-vault gable.
  for (const f of [pavNW, pavSE]) {
    rusticatedPlinth(skin, near, f, 0, sideLen, 0, deckY, 7);
    wallRect(skin, f, 0, deckY, sideLen, 7.42, 0, subMint);
    for (let i = 0; i <= 6; i++) {
      const x = .35 + i * ((sideLen - .70) / 6);
      body.box(f, x, (deckY + 7.35) / 2, .06, .34, 7.35 - deckY, .14, subWhite);
    }
    bodyCornice(body, f, -.15, sideLen + .15, 7.44, .24, .28, subWhite);
    curvedGable(body, f, .15, sideLen - .15, 7.52, 2.98, .12, subWhite, roofEmerald, 16);
    // Hexagonal attic medallion visible on side barrel gables (Images #5, #6, #11).
    const hex = Array.from({ length: 6 }, (_, k) => {
      const a = k * Math.PI / 3 + Math.PI / 6;
      return f(sideLen / 2 + Math.cos(a) * .58, 9.02 + Math.sin(a) * .58, .16);
    });
    body.face(hex, plinthJoint);
  }

  // Pavilion rear wall (facing -V into Skybridge).
  const rearLeftW = S.pavilionU1 - S.bridgeOuterU1, rearRightW = S.bridgeOuterU0 - S.pavilionU0;
  rusticatedPlinth(skin, near, pavRear, 0, rearLeftW, 0, deckY, 7);
  rusticatedPlinth(skin, near, pavRear, frontW - rearRightW, frontW, 0, deckY, 7);
  wallRect(skin, pavRear, 0, deckY, rearLeftW, 7.42, 0, subMint);
  wallRect(skin, pavRear, frontW - rearRightW, deckY, frontW, 7.42, 0, subMint);
  curvedGable(body, pavRear, .15, frontW - .15, 7.52, 2.95, .10, subWhite, roofEmerald, 14);

  // Pavilion front wall (v = pavilionV1), side wings, two portico columns, and stepped RZD gable (Image #7).
  const dL = S.doorU0 - S.pavilionU0, dR = S.doorU1 - S.pavilionU0;
  rusticatedPlinth(skin, near, pavFront, 0, dL, 0, deckY, 6);
  rusticatedPlinth(skin, near, pavFront, dR, frontW, 0, deckY, 6);
  wallRect(skin, pavFront, 0, deckY, dL, 7.38, 0, subMint);
  wallRect(skin, pavFront, dR, deckY, frontW, 7.38, 0, subMint);
  wallRect(skin, pavFront, dL, 7.15, dR, 7.45, 0, subWhite);
  // Side pavilion framed turquoise panels, green mini-roofs, cresting, and white corner pinnacles.
  for (const [x0, x1] of [[.35, 3.55], [frontW - 3.55, frontW - .35]] as const) {
    wallRect(body, pavFront, x0, deckY + .35, x1, 6.95, .04, subWhite);
    wallRect(body, pavFront, x0 + .22, deckY + .57, x1 - .22, 6.73, .06, subMintDeep);
    cresting(near, pavFront, x0 - .2, x1 + .2, 7.48, .12, .42);
    const pinX = x0 < 5 ? .55 : frontW - .55;
    body.box(pavFront, pinX, 7.75, .14, .68, .62, .68, subWhite);
    near.box(pavFront, pinX, 8.38, .14, .18, .72, .18, subWhite);
  }
  // Recessed entrance transom & side door glazing (central 5.0 m left physically open for walking!).
  wallRect(body, pavFront, dL, deckY, dL + .85, 7.15, .03, doorBurgundy);
  wallRect(body, pavFront, dR - .85, deckY, dR, 7.15, .03, doorBurgundy);
  wallRect(body, pavFront, dL + .12, deckY + .15, dL + .73, 6.95, .05, hallGlass);
  wallRect(body, pavFront, dR - .73, deckY + .15, dR - .12, 6.95, .05, hallGlass);
  wallRect(body, pavFront, dL + .85, 6.45, dR - .85, 7.15, .04, hallGlass);

  // Portico columns, coffered soffit, and stepped curved front gable at v = porchV1 - 0.35.
  const portico = stationFace(S.pavilionU0, S.porchV1 - .35, S.pavilionU1, S.porchV1 - .35, -1);
  for (const colU of [4.55, frontW - 4.55]) {
    body.box(portico, colU, deckY + .55, 0, .92, 1.10, .92, plinthDark);
    body.box(portico, colU, deckY + 1.95, 0, .74, 1.75, .74, subWhite);
    body.box(portico, colU, 7.22, 0, 1.04, .26, 1.04, subWhite);
  }
  // Portico soffit ceiling & vaulted pavilion roof.
  body.face([P(143.15, 7.20, S.pavilionV1), P(152.40, 7.20, S.pavilionV1),
    P(152.40, 7.20, S.porchV1), P(143.15, 7.20, S.porchV1)], subWhite);
  top.face([P(S.pavilionU0, 7.50, S.pavilionV0), P(S.pavilionU1, 7.50, S.pavilionV0),
    P(S.pavilionU1, 7.50, S.porchV1 - .3), P(S.pavilionU0, 7.50, S.porchV1 - .3)], roofEmerald);
  // Barrel roof over pavilion core.
  for (let i = 0; i < 12; i++) {
    const t0 = -1 + 2 * i / 12, t1 = -1 + 2 * (i + 1) / 12;
    const u0 = 147.12 + 4.9 * t0, u1 = 147.12 + 4.9 * t1;
    const y0 = 7.52 + 2.95 * Math.sqrt(Math.max(0, 1 - t0 * t0 * .88));
    const y1 = 7.52 + 2.95 * Math.sqrt(Math.max(0, 1 - t1 * t1 * .88));
    top.face([P(u0, y0, S.pavilionV0), P(u1, y1, S.pavilionV0), P(u1, y1, S.porchV1 - .35), P(u0, y0, S.porchV1 - .35)], roofEmerald);
  }
  // Stepped white front attic parapet with curved central crown («ПРИГОРОДНЫЙ ВОКЗАЛ» + «РЖД»).
  const gL = 3.85, gR = frontW - 3.85, gMid = frontW / 2;
  body.box(portico, gMid, 8.42, -.12, gR - gL, 2.38, .44, subWhite);
  curvedGable(body, portico, gL + 1.35, gR - 1.35, 9.58, 1.05, .14, subWhite, plinthDark, 12);
  bodyCornice(body, portico, gL - .18, gR + .18, 7.36, .22, .56, subWhite);
  bodyCornice(body, portico, gL - .12, gR + .12, 8.15, .14, .52, subTrim);
  lettering.place('ПРИГОРОДНЫЙ ВОКЗАЛ', '#1f5a49', portico, gMid, 7.82, 8.10, .62, .16, '700 36px Arial');
  lettering.place('РЖД', '#c6312a', portico, gMid, 9.02, 2.35, .78, .16, '700 44px Arial');
  wallRect(distant, portico, gL, 7.30, gR, 10.20, .05, subWhite);

  // Plaza freestanding boards flanking the Upper Pavilion (Image #7 & #14).
  const leftScreen = stationFace(135.2, 41.2, 139.6, 39.8, -1);
  body.box(leftScreen, 2.2, 1.65, 0, .54, 3.30, .54, bridgeGirder);
  body.box(leftScreen, 2.2, 4.95, 0, 4.50, 3.45, .36, 0xcfd2cf);
  wallRect(body, leftScreen, .18, 3.40, 4.22, 6.48, .20, 0x1d2226);
  const rightBoard = stationFace(155.2, 39.0, 161.4, 38.8, -1);
  for (const x of [1.1, 5.1]) body.box(rightBoard, x, 1.35, 0, .18, 2.70, .18, plinthDark);
  body.box(rightBoard, 3.1, 3.15, 0, 6.20, 1.48, .28, ledBg);
  for (const y of [2.72, 3.12, 3.52]) wallRect(near, rightBoard, .35, y, 5.85, y + .16, .16, ledRed);

  // =========================================================================
  // 2. ELEVATED GLASS SKYBRIDGE OVER LOWER DRIVEWAY (Images #5,#8,#9,#10,#11)
  // =========================================================================
  const bSpan = S.bridgeV1 - S.bridgeV0; // 23.45 m
  const bWidth = S.bridgeOuterU1 - S.bridgeOuterU0; // 9.50 m
  const bridgeNW = stationFace(S.bridgeOuterU0, S.bridgeV0, S.bridgeOuterU0, S.bridgeV1, -1); // faces -U
  const bridgeSE = stationFace(S.bridgeOuterU1, S.bridgeV1, S.bridgeOuterU1, S.bridgeV0, -1); // faces +U

  // White paneled soffit (y = 4.20 m), walkable interior floor (y = 4.65 m), ceiling, and roof.
  body.face([P(S.bridgeOuterU0, S.skybridgeSoffitY, S.bridgeV0), P(S.bridgeOuterU1, S.skybridgeSoffitY, S.bridgeV0),
    P(S.bridgeOuterU1, S.skybridgeSoffitY, S.bridgeV1), P(S.bridgeOuterU0, S.skybridgeSoffitY, S.bridgeV1)], subWhite);
  for (let v = S.bridgeClearV0; v <= S.bridgeClearV1; v += 2.45) {
    near.face([P(S.bridgeOuterU0, S.skybridgeSoffitY - .012, v - .03), P(S.bridgeOuterU1, S.skybridgeSoffitY - .012, v - .03),
      P(S.bridgeOuterU1, S.skybridgeSoffitY - .012, v + .03), P(S.bridgeOuterU0, S.skybridgeSoffitY - .012, v + .03)], 0xc6c8c2);
  }
  skin.face([P(S.bridgeInnerU0, deckY, S.bridgeV0), P(S.bridgeInnerU1, deckY, S.bridgeV0),
    P(S.bridgeInnerU1, deckY, S.bridgeV1), P(S.bridgeInnerU0, deckY, S.bridgeV1)], 0xa8a79f);
  body.face([P(S.bridgeInnerU0, 7.72, S.bridgeV0), P(S.bridgeInnerU1, 7.72, S.bridgeV0),
    P(S.bridgeInnerU1, 7.72, S.bridgeV1), P(S.bridgeInnerU0, 7.72, S.bridgeV1)], subWhite);
  top.face([P(S.bridgeOuterU0, S.skybridgeRoofY, S.bridgeV0), P(S.bridgeOuterU1, S.skybridgeRoofY, S.bridgeV0),
    P(S.bridgeOuterU1, S.skybridgeRoofY, S.bridgeV1), P(S.bridgeOuterU0, S.skybridgeRoofY, S.bridgeV1)], roofEmerald);

  // NW & SE Skybridge elevations: composite white fascias + 8 reflective blue glass bays + roof cresting.
  for (const f of [bridgeNW, bridgeSE]) {
    wallRect(body, f, 0, S.skybridgeSoffitY, bSpan, 5.15, 0, subWhite);
    wallRect(body, f, 0, 7.22, bSpan, S.skybridgeRoofY, 0, subWhite);
    bodyCornice(body, f, 0, bSpan, 5.12, .12, .14, subTrim);
    bodyCornice(body, f, 0, bSpan, 7.94, .18, .22, subWhite);
    wallRect(distant, f, .4, 5.15, bSpan - .4, 7.22, .02, skyGlass);
    const bays = 8, bayW = (bSpan - 1.2) / bays;
    for (let i = 0; i < bays; i++) {
      const x0 = .6 + i * bayW, x1 = x0 + bayW;
      wallRect(body, f, x0 + .06, 5.16, x1 - .06, 7.20, .02, i % 2 === 0 ? skyGlass : skyGlassLight);
      wallRect(near, f, x0 - .04, 5.15, x0 + .04, 7.22, .04, 0x3b2c2a);
      if (i % 3 === 1) wallRect(near, f, x0 + .06, 5.62, x1 - .06, 5.70, .045, doorBurgundy);
    }
    cresting(near, f, .4, bSpan - .4, S.skybridgeRoofY, .05, .44);
  }

  // Lower dark-grey rusticated piers, mint-green diagonal V-struts, and lower-level glass doors (Images #8, #9, #10).
  for (const [vPier, outDir] of [[S.bridgeClearV0, 1], [S.bridgeClearV1, -1]] as const) {
    const pierFace = stationFace(S.bridgeOuterU0, vPier, S.bridgeOuterU1, vPier, -outDir);
    for (const px of [.65, bWidth - .65]) {
      body.box(pierFace, px, 1.42, -.65, 1.32, 2.84, 1.35, plinthDark);
      body.box(pierFace, px, 2.88, -.65, 1.44, .14, 1.46, subTrim);
      body.box(pierFace, px, 3.55, -.65, 1.08, 1.30, 1.10, subMint);
    }
    // Mint-green tubular steel diagonal V-struts supporting the bridge soffit.
    beam(near, pierFace(.95, 2.92, -.55), pierFace(bWidth * .36, S.skybridgeSoffitY, -.55), .075, subStrut);
    beam(near, pierFace(bWidth - .95, 2.92, -.55), pierFace(bWidth * .64, S.skybridgeSoffitY, -.55), .075, subStrut);
    beam(near, pierFace(.95, 3.95, -.55), pierFace(bWidth - .95, 3.95, -.55), .065, subStrut);
    // Lower-level burgundy-framed glazed entrance portals under the Skybridge.
    const vDoor = vPier - outDir * 1.45;
    const doorFace = stationFace(S.bridgeOuterU0, vDoor, S.bridgeOuterU1, vDoor, -outDir);
    wallRect(body, doorFace, 1.45, .05, bWidth - 1.45, 2.85, 0, doorBurgundy);
    for (let d = 0; d < 4; d++) {
      const dx = 1.65 + d * ((bWidth - 3.30) / 4);
      wallRect(body, doorFace, dx + .08, .14, dx + (bWidth - 3.30) / 4 - .08, 2.42, .03, hallGlass);
    }
    body.box(doorFace, bWidth / 2, 2.66, .06, 3.60, .32, .10, 0x262b2e);
    lettering.place('Пригородный вокзал', '#e8e6dc', doorFace, bWidth / 2, 2.66, 3.20, .24, .12, '700 28px Arial');
  }

  // =========================================================================
  // 3. MAIN SUBURBAN STATION HALL (Images #5,#6,#8,#10,#11,#13,#14,#16)
  // =========================================================================
  const hallW = S.hallU1 - S.hallU0; // 33.05 m
  const hallD = S.hallV1 - S.hallV0; // 41.70 m
  const eastF = stationFace(S.hallU0, S.hallV1, S.hallU1, S.hallV1, -1); // faces +V (square/parking)
  const westF = stationFace(S.hallU1, S.hallV0, S.hallU0, S.hallV0, -1); // faces -V (tracks/concourse)
  const northF = stationFace(S.hallU0, S.hallV0, S.hallU0, S.hallV1, -1); // faces -U (fountain/Main Station)
  const southF = stationFace(S.hallU1, S.hallV1, S.hallU1, S.hallV0, -1); // faces +U (Shamshurina)

  // --- 3A. EAST FACADE (facing lower parking & Garin-Mikhailovsky Square) ---
  const bE0 = S.bridgeInnerU0 - S.hallU0, bE1 = S.bridgeInnerU1 - S.hallU0;
  rusticatedPlinth(skin, near, eastF, 0, bE0, 0, 3.35, 6);
  rusticatedPlinth(skin, near, eastF, bE1, hallW, 0, 3.35, 6);
  wallRect(skin, eastF, 0, 3.35, bE0, S.hallEaveY, 0, subMint);
  wallRect(skin, eastF, bE1, 3.35, hallW, S.hallEaveY, 0, subMint);
  wallRect(skin, eastF, bE0, S.skybridgeRoofY, bE1, S.hallEaveY, 0, subMint);
  wallRect(skin, eastF, bE0, 0, bE1, deckY, 0, plinthDark);
  for (const cy of [6.35, 6.92, S.hallEaveY - .15]) bodyCornice(body, eastF, 0, hallW, cy, .22, .26, subWhite);

  // Bay E1 (NW Clock-Tower Risalit, x = 0..6.0 m): 2nd-floor window + monumental white horseshoe arch.
  wallRect(body, eastF, 2.05, 4.25, 3.95, 5.55, .04, subWhite);
  wallRect(body, eastF, 2.22, 4.40, 3.78, 5.40, .06, hallGlass);
  horseshoePortal(body, eastF, 3.00, 7.02, 13.05, 15.85, 5.85, 3.56, .24);
  wallRect(distant, eastF, 1.22, 7.02, 4.78, 14.50, .03, hallGlass);

  // Bay E2 (Central 4-axis arcade, u = 130.1, 133.5, 136.9, 140.3 -> x = 7.9, 11.3, 14.7, 18.1).
  for (const ax of [7.90, 11.30, 14.70, 18.10]) {
    // 2nd-floor window in curved white rounded-flank frame (Image #10).
    curvedGable(body, eastF, ax - 1.15, ax + 1.15, 4.02, .42, .05, subWhite, subWhite, 8);
    wallRect(body, eastF, ax - 1.12, 4.02, ax + 1.12, 5.62, .05, subWhite);
    wallRect(body, eastF, ax - .76, 4.18, ax + .76, 5.46, .07, hallGlass);
    wallRect(near, eastF, ax - .03, 4.18, ax + .03, 5.46, .085, 0x5c3e33);
    // Tall round-arched hall window (1.52 m × 5.55 m) + square attic oculus above.
    archWindow(body, eastF, ax, 7.05, 1.52, 11.82, .78, .05, .20, 2);
    oculusSquare(body, distant, eastF, ax, 13.20, .72);
    wallRect(distant, eastF, ax - .76, 7.05, ax + .76, 12.50, .025, hallGlass);
    body.box(eastF, ax + 1.70, 9.85, .08, .38, 5.65, .18, subWhite);
  }
  cresting(near, eastF, 6.2, bE0 - .4, S.hallEaveY, .08, .50);
  // Ground poster lightboxes & exterior metal stair next to Skybridge (Image #8 & #10).
  for (const px of [8.2, 10.6, 13.0]) {
    wallRect(body, eastF, px - .95, .65, px + .95, 1.75, .04, subWhite);
    wallRect(near, eastF, px - .85, .75, px + .85, 1.65, .055, 0x9c6e5c);
  }
  // Bay E3 (Broad white curved segmental gable above Skybridge + inspection ladder, Images #6, #10, #14).
  curvedGable(body, eastF, bE0 - 1.1, hallW - .6, S.skybridgeRoofY, 6.75, .14, subWhite, roofEmerald, 16);
  for (const lx of [25.15, 25.65]) beam(near, eastF(lx, S.skybridgeRoofY + .2, .22), eastF(lx, 15.1, .22), .024, steelGrey);
  for (let ly = 8.5; ly < 15.0; ly += .42) beam(near, eastF(25.15, ly, .22), eastF(25.65, ly, .22), .018, steelGrey);

  // --- 3B. CLOCK TOWER & CUPOLA SPIRE (way/1255699243 + 1255699244, Images #5,#6,#11,#13,#14,#16) ---
  const tU = 125.20, tV = -2.95, tHalf = 2.82;
  // Pyramidal white tower waist (y = 15.60..17.60 m).
  for (let i = 0; i < 4; i++) {
    const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const [su0, sv0] = corners[i], [su1, sv1] = corners[(i + 1) % 4];
    body.face([
      P(tU + su0 * 3.15, 13.85, tV + sv0 * 3.25), P(tU + su1 * 3.15, 13.85, tV + sv1 * 3.25),
      P(tU + su1 * tHalf, 17.60, tV + sv1 * tHalf), P(tU + su0 * tHalf, 17.60, tV + sv0 * tHalf),
    ], subWhite);
  }
  const towerFaces: { f: FaceProject; led: boolean }[] = [
    { f: stationFace(tU - tHalf, tV + tHalf, tU + tHalf, tV + tHalf, -1), led: true },  // +V (Square)
    { f: stationFace(tU - tHalf, tV - tHalf, tU - tHalf, tV + tHalf, -1), led: true },  // -U (Main Station)
    { f: stationFace(tU + tHalf, tV + tHalf, tU + tHalf, tV - tHalf, -1), led: false }, // +U (Shamshurina)
    { f: stationFace(tU + tHalf, tV - tHalf, tU - tHalf, tV - tHalf, -1), led: false }, // -V (Tracks)
  ];
  const tW = tHalf * 2;
  for (const { f, led } of towerFaces) {
    wallRect(skin, f, 0, 17.60, tW, 26.85, 0, subMint);
    for (const px of [.32, tW - .32]) body.box(f, px, 22.22, .08, .64, 9.25, .20, subWhite);
    bodyCornice(body, f, -.55, tW + .55, 26.95, .36, .68, subWhite);
    bodyCornice(body, f, -.35, tW + .35, 23.38, .18, .32, subWhite);
    // Clock dial (y = 23.62..26.18 m).
    const cx = tW / 2, cy = 24.90, cr = 1.18;
    body.box(f, cx, cy, .09, 2.68, 2.68, .16, subWhite);
    wallRect(distant, f, cx - 1.25, cy - 1.25, cx + 1.25, cy + 1.25, .03, subWhite);
    const dial = Array.from({ length: 24 }, (_, j) => {
      const a = j * Math.PI / 12;
      return f(cx + cr * Math.cos(a), cy + cr * Math.sin(a), .19);
    });
    body.face(dial, 0xf4f2e8);
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6;
      near.box(f, cx + cr * .83 * Math.cos(a), cy + cr * .83 * Math.sin(a), .21, .09, .15, .03, 0x282c30);
    }
    near.face([f(cx - .06, cy, .23), f(cx + .06, cy, .23), f(cx - cr * .45, cy + cr * .42, .23)], 0x202428);
    near.face([f(cx, cy - .06, .235), f(cx, cy + .06, .235), f(cx + cr * .62, cy - cr * .52, .235)], 0x202428);

    // Lower tower shaft: red 4-line LED matrix on square/north faces, blue curtain glazing on south/west faces.
    if (led) {
      wallRect(body, f, cx - 1.42, 21.65, cx + 1.42, 23.18, .05, hallGlass);
      wallRect(near, f, cx - .03, 21.65, cx + .03, 23.18, .07, subWhite);
      wallRect(body, f, cx - 1.42, 18.05, cx + 1.42, 21.55, .05, ledBg);
      for (const ly of [18.35, 19.15, 19.95, 20.75]) {
        wallRect(near, f, cx - 1.22, ly, cx + 1.22, ly + .34, .07, ledRed);
      }
    } else {
      wallRect(body, f, cx - 1.42, 18.05, cx + 1.42, 23.18, .05, skyGlass);
      for (const mx of [-.48, .48]) wallRect(near, f, cx + mx - .03, 18.05, cx + mx + .03, 23.18, .07, subWhite);
    }
  }
  // Tower overhanging emerald cornice hood, upper lantern turret, and cobalt-blue open cupola + spire.
  for (let i = 0; i < 4; i++) {
    const c: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const [a0, b0] = c[i], [a1, b1] = c[(i + 1) % 4];
    top.face([
      P(tU + a0 * 3.45, 27.15, tV + b0 * 3.45), P(tU + a1 * 3.45, 27.15, tV + b1 * 3.45),
      P(tU + a1 * 1.45, 28.05, tV + b1 * 1.45), P(tU + a0 * 1.45, 28.05, tV + b0 * 1.45),
    ], roofEmerald);
  }
  const lHalf = 1.28;
  for (const lf of [
    stationFace(tU - lHalf, tV + lHalf, tU + lHalf, tV + lHalf, -1),
    stationFace(tU - lHalf, tV - lHalf, tU - lHalf, tV + lHalf, -1),
    stationFace(tU + lHalf, tV + lHalf, tU + lHalf, tV - lHalf, -1),
    stationFace(tU + lHalf, tV - lHalf, tU - lHalf, tV - lHalf, -1),
  ]) {
    wallRect(skin, lf, 0, 28.05, lHalf * 2, 31.15, 0, subMint);
    for (const px of [.22, lHalf * 2 - .22]) body.box(lf, px, 29.60, .05, .36, 3.10, .12, subWhite);
    wallRect(body, lf, lHalf - .38, 28.35, lHalf + .38, 30.85, .04, hallGlass);
    bodyCornice(body, lf, -.22, lHalf * 2 + .22, 31.20, .20, .28, subWhite);
  }
  // Curved cobalt-blue cupola ribs & spire needle up to y = 34.50 m (Image #14).
  for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    let prev = P(tU + su * 1.18, 31.28, tV + sv * 1.18);
    for (let s = 1; s <= 5; s++) {
      const t = s / 5;
      const r = 1.18 * Math.cos(t * Math.PI / 2);
      const next = P(tU + su * r, 31.28 + 2.05 * Math.sin(t * Math.PI / 2), tV + sv * r);
      beam(body, prev, next, .095, cupolaBlue);
      prev = next;
    }
  }
  beam(near, P(tU, 31.25, tV), P(tU, 34.55, tV), .048, steelGrey);

  // --- 3C. NORTH FACADE (Fountain Square side) + ROUNDED TURRET (way/1255699238) + NW BAROQUE TOWER ---
  // North F runs from hallV0 (-41.20, x=0) to hallV1 (+0.50, x=41.70).
  // Turret spans v = -24.20..-16.00 -> x = 17.00..25.20.
  rusticatedPlinth(skin, near, northF, 0, 17.00, 0, 3.35, 6);
  rusticatedPlinth(skin, near, northF, 25.20, hallD, 0, 3.35, 6);
  wallRect(skin, northF, 0, 3.35, 17.00, S.hallEaveY, 0, subMint);
  wallRect(skin, northF, 25.20, 3.35, hallD, S.hallEaveY, 0, subMint);
  for (const cy of [6.35, 6.92, S.hallEaveY - .15]) bodyCornice(body, northF, 0, hallD, cy, .22, .26, subWhite);
  // Green plinth ledge roof on NE Clock-Tower return (Image #13).
  top.face([P(S.hallU0 - .55, 3.35, -6.5), P(S.hallU0, 3.65, -6.5),
    P(S.hallU0, 3.65, S.hallV1), P(S.hallU0 - .55, 3.35, S.hallV1)], roofEmerald);
  // North face of Clock-Tower Risalit (x = hallD - 3.25 = 38.45, Image #13).
  wallRect(body, northF, 37.50, 1.30, 39.10, 2.35, .04, hallGlass);
  wallRect(body, northF, 37.35, 4.35, 39.25, 5.50, .05, subWhite);
  wallRect(body, northF, 37.50, 4.48, 39.10, 5.38, .07, hallGlass);
  horseshoePortal(body, northF, 38.35, 7.02, 13.05, 15.85, 5.85, 3.56, .24);
  // Flanking north hall tall windows (3 east of turret, 3 west of turret).
  for (const nx of [8.4, 11.4, 14.4, 27.4, 30.4, 33.4]) {
    wallRect(body, northF, nx - .72, 4.20, nx + .72, 5.50, .04, subWhite);
    wallRect(body, northF, nx - .58, 4.34, nx + .58, 5.36, .06, hallGlass);
    archWindow(body, northF, nx, 7.05, 1.42, 11.82, .72, .05, .18, 2);
  }
  // Semi-circular rounded north turret (center u = 122.20, v = -20.10, radius = 4.38 m, Image #5).
  const turSegs = 12;
  const turTopPts: StationVector[] = [P(S.hallU0, 14.85, -20.10)];
  for (let i = 0; i < turSegs; i++) {
    const a0 = -Math.PI / 2 + i * Math.PI / turSegs, a1 = -Math.PI / 2 + (i + 1) * Math.PI / turSegs;
    const u0 = S.hallU0 - Math.cos(a0) * 4.38, v0 = -20.10 + Math.sin(a0) * 4.12;
    const u1 = S.hallU0 - Math.cos(a1) * 4.38, v1 = -20.10 + Math.sin(a1) * 4.12;
    turTopPts.push(P(u0, 14.85, v0));
    if (i === turSegs - 1) turTopPts.push(P(u1, 14.85, v1));
    const tf = stationFace(u0, v0, u1, v1, -1);
    const segW = Math.hypot(u1 - u0, v1 - v0);
    rusticatedPlinth(skin, near, tf, 0, segW, 0, 3.35, 5);
    wallRect(skin, tf, 0, 3.35, segW, 14.85, 0, subMint);
    if (i >= 2 && i <= 9) {
      wallRect(body, tf, .14, 3.65, segW - .14, 12.45, .03, skyGlass);
      wallRect(distant, tf, .14, 3.65, segW - .14, 12.45, .02, skyGlass);
      for (const gy of [6.40, 9.40]) wallRect(near, tf, .14, gy, segW - .14, gy + .12, .05, subMint);
    }
    wallRect(body, tf, 0, 13.55, segW, 14.85, .04, subWhite);
  }
  for (let i = 1; i < turTopPts.length - 1; i++) top.face([turTopPts[0], turTopPts[i + 1], turTopPts[i]], roofEmerald);

  // NW Corner Baroque Tower (way/1255699639, u = 122.20..128.60, v = -41.20..-34.75, Images #5, #16).
  const nwU0 = 122.20, nwU1 = 128.60, nwV0 = -41.20, nwV1 = -34.75;
  for (const nf of [
    stationFace(nwU1, nwV0, nwU0, nwV0, -1), // West face (seen in Image #16!)
    stationFace(nwU0, nwV0, nwU0, nwV1, -1), // North face
    stationFace(nwU1, nwV1, nwU1, nwV0, -1), // South return
    stationFace(nwU0, nwV1, nwU1, nwV1, -1), // East return
  ]) {
    const w = 6.42;
    wallRect(skin, nf, 0, S.hallEaveY, w, 17.20, 0, subMint);
    bodyCornice(body, nf, -.18, w + .18, 17.22, .22, .28, subWhite);
    curvedGable(body, nf, .85, w - .85, 17.25, 1.55, .10, subMint, subWhite, 10);
    oculusSquare(body, distant, nf, w / 2, 16.35, .86);
  }
  top.face([P(nwU0, 17.30, nwV0), P(nwU1, 17.30, nwV0), P(nwU1, 17.30, nwV1), P(nwU0, 17.30, nwV1)], roofEmerald);
  beam(near, P(125.40, 17.30, -38.00), P(125.40, 24.40, -38.00), .042, steelGrey);

  // --- 3D. SOUTH FACADE (facing Shamshurina / Parking, Image #11) ---
  // southF runs from hallV1 (+0.50, x=0) to hallV0 (-41.20, x=41.70).
  rusticatedPlinth(skin, near, southF, 0, hallD, 0, 3.35, 6);
  wallRect(skin, southF, 0, 3.35, hallD, S.hallEaveY, 0, subMint);
  wallRect(body, southF, 0, 11.45, hallD, S.hallEaveY, .03, subWhite);
  bodyCornice(body, southF, 0, hallD, S.hallEaveY - .15, .24, .30, subWhite);
  cresting(near, southF, 1.0, hallD - 1.0, S.hallEaveY, .08, .50);
  // 3 narrow vertical windows near Skybridge (x = 2.6, 5.0, 7.4, Image #11).
  for (const sx of [2.6, 5.0, 7.4]) {
    wallRect(body, southF, sx - .52, 5.20, sx + .52, 11.20, .04, subWhite);
    wallRect(body, southF, sx - .38, 5.35, sx + .38, 11.05, .06, hallGlass);
  }
  // 2 wide multi-pane hall windows + 2x4 square attic oculi + 2 arched ground shopfronts (Image #11).
  for (const [wx0, wx1] of [[11.2, 19.8], [23.6, 32.2]] as const) {
    const mid = (wx0 + wx1) / 2;
    wallRect(body, southF, wx0 - .22, 5.35, wx1 + .22, 11.15, .04, subWhite);
    wallRect(body, southF, wx0, 5.55, wx1, 10.95, .06, hallGlass);
    wallRect(distant, southF, wx0, 5.55, wx1, 10.95, .025, hallGlass);
    for (let m = 1; m < 5; m++) {
      const mx = wx0 + (wx1 - wx0) * m / 5;
      wallRect(near, southF, mx - .04, 5.55, mx + .04, 10.95, .08, 0x4b3b34);
    }
    for (let k = 0; k < 4; k++) {
      oculusSquare(body, distant, southF, wx0 + 1.05 + k * 2.15, 12.35, .76);
    }
    // Sloped turquoise buttress pier between the wide bays + segment-arched ground portal.
    body.box(southF, wx0 - 1.1, 7.2, .16, .95, 7.7, .34, subMint);
    archWindow(body, southF, mid, .35, 5.20, 3.15, .95, .05, .28, 4);
  }
  for (const px of [9.8, 17.8, 25.8, 33.8, 40.4]) {
    near.box(southF, px, S.hallEaveY + .42, .12, .28, .84, .28, subWhite);
  }

  // --- 3E. WEST CONCOURSE FACADE (facing Overpass & Tracks, Image #16) ---
  // westF runs from hallU1 (155.25, x=0) to hallU0 (122.20, x=33.05).
  const wDoorL = S.hallU1 - S.westDoorU1, wDoorR = S.hallU1 - S.westDoorU0; // 5.85 .. 13.65
  rusticatedPlinth(skin, near, westF, 0, hallW, 0, concourseY, 8);
  wallRect(skin, westF, 0, concourseY, wDoorL, S.hallEaveY, 0, subMint);
  wallRect(skin, westF, wDoorR, concourseY, hallW, S.hallEaveY, 0, subMint);
  wallRect(skin, westF, wDoorL, 9.60, wDoorR, S.hallEaveY, 0, subMint);
  bodyCornice(body, westF, 15.0, hallW, S.hallEaveY - .15, .22, .26, subWhite);
  cresting(near, westF, 15.2, hallW - 6.6, S.hallEaveY, .08, .48);

  // Right/South Concourse Entrance Bay (x = 0.4..15.0): sweeping white curved gable + turquoise arch + canopy (Image #16).
  curvedGable(body, westF, .45, 15.05, 11.20, 4.45, .14, subWhite, roofDark, 16);
  curvedGable(body, westF, 1.65, 13.85, 9.55, 2.95, .18, subMint, subWhite, 14);
  // Projecting curved entrance canopy with 7 white ribs above burgundy concourse doorway.
  body.face([westF(1.8, 9.55, .15), westF(13.7, 9.55, .15), westF(13.7, 9.35, 1.45), westF(1.8, 9.35, 1.45)], subMintDeep);
  for (let r = 0; r < 7; r++) {
    const rx = 2.6 + r * 1.72;
    beam(near, westF(rx, 9.05, .10), westF(rx, 9.35, 1.42), .045, subWhite);
  }
  // Burgundy-framed side door glazing flanking the 7.8 m open concourse threshold.
  for (const [dx0, dx1] of [[2.1, wDoorL], [wDoorR, 15.1]] as const) {
    wallRect(body, westF, dx0, concourseY, dx1, 9.55, .03, doorBurgundy);
    wallRect(body, westF, dx0 + .16, concourseY + .18, dx1 - .16, 9.25, .05, hallGlass);
  }
  wallRect(body, westF, wDoorL, 9.05, wDoorR, 9.60, .03, doorBurgundy);
  body.box(westF, (wDoorL + wDoorR) / 2, 9.32, .12, 3.80, .36, .10, 0x25282b);
  lettering.place('Пригородный вокзал', '#eceae0', westF, (wDoorL + wDoorR) / 2, 9.32, 3.45, .26, .18, '700 28px Arial');

  // Middle 4 arched hall windows + 4 square oculi (x = 16.5, 19.4, 22.3, 25.2, Image #16).
  for (const wx of [16.50, 19.40, 22.30, 25.20]) {
    archWindow(body, westF, wx, concourseY + .25, 1.48, 10.95, .74, .05, .18, 2);
    oculusSquare(body, distant, westF, wx, 12.35, .72);
    wallRect(distant, westF, wx - .74, concourseY + .25, wx + .74, 11.55, .025, hallGlass);
  }
  // Left NW Tower horseshoe-arch tall window down to concourse deck (x = 29.85, Image #16 left).
  horseshoePortal(body, westF, 29.85, concourseY + .05, 11.95, 14.35, 5.45, 3.30, .22);

  // --- 3F. MAIN HALL SLOPED EMERALD ROOF & INDOOR WALKABLE CONCOURSE ---
  const ridgeU0 = S.hallU0 + 7.2, ridgeU1 = S.hallU1 - 6.5, ridgeV = (S.hallV0 + S.hallV1) / 2;
  const rNW = P(S.hallU0, S.hallEaveY, S.hallV0), rNE = P(S.hallU0, S.hallEaveY, S.hallV1);
  const rSE = P(S.hallU1, S.hallEaveY, S.hallV1), rSW = P(S.hallU1, S.hallEaveY, S.hallV0);
  const topN = P(ridgeU0, S.hallRidgeY, ridgeV), topS = P(ridgeU1, S.hallRidgeY, ridgeV);
  top.face([rNE, rSE, topS, topN], roofEmerald);
  top.face([rSW, rNW, topN, topS], roofEmerald);
  top.face([rNW, rNE, topN], roofDark);
  top.face([rSE, rSW, topS], roofDark);

  // Indoor walkable concourse (floor, sloped ramp, ticket walls, ceiling lights).
  skin.face([P(S.indoorU0, deckY, S.indoorRampVStart), P(S.bridgeInnerU1, deckY, S.indoorRampVStart),
    P(S.bridgeInnerU1, deckY, S.hallV1), P(S.indoorU0, deckY, S.hallV1)], 0xb4b1a6);
  skin.face([P(S.indoorU0, concourseY, S.indoorRampVEnd), P(S.indoorU1, concourseY, S.indoorRampVEnd),
    P(S.indoorU1, deckY, S.indoorRampVStart), P(S.indoorU0, deckY, S.indoorRampVStart)], 0xa8a59b);
  skin.face([P(S.indoorU0, concourseY, S.hallV0), P(S.indoorU1, concourseY, S.hallV0),
    P(S.indoorU1, concourseY, S.indoorRampVEnd), P(S.indoorU0, concourseY, S.indoorRampVEnd)], 0xb4b1a6);
  body.face([P(S.indoorU0, 10.15, S.hallV0), P(S.bridgeInnerU1, 10.15, S.hallV0),
    P(S.bridgeInnerU1, 10.15, S.hallV1), P(S.indoorU0, 10.15, S.hallV1)], subWhite);
  const inNW = stationFace(S.indoorU0, S.hallV1, S.indoorU0, S.hallV0, -1); // faces +U into concourse
  const inSE = stationFace(S.indoorU1, S.hallV0, S.indoorU1, S.indoorRampVStart, -1); // faces -U into concourse
  wallRect(skin, inNW, 0, deckY, hallD, 10.15, 0, 0xe4e2d6);
  wallRect(skin, inSE, 0, deckY, S.indoorRampVStart - S.hallV0, 10.15, 0, 0xe4e2d6);
  // Indoor ticket windows («Пригородные кассы») along concourse wall.
  for (let k = 0; k < 4; k++) {
    const kx = 24.5 + k * 3.4;
    wallRect(body, inNW, kx, concourseY + .95, kx + 2.2, concourseY + 2.45, .04, subMintDeep);
    wallRect(body, inNW, kx + .12, concourseY + 1.07, kx + 2.08, concourseY + 2.33, .06, hallGlass);
  }
  lettering.place('ПРИГОРОДНЫЕ КАССЫ', '#23594a', inNW, 30.2, concourseY + 2.85, 8.2, .45, .08, '700 32px Arial');

  // =========================================================================
  // 4. OPEN-AIR PEDESTRIAN OVERPASS CONCOURSE & PLATFORM STAIRS (Images #15,#16)
  // =========================================================================
  const addBridgeSpan = (u0: number, u1: number, v0: number, v1: number) => {
    skin.face([P(u0, concourseY, v0), P(u1, concourseY, v0), P(u1, concourseY, v1), P(u0, concourseY, v1)], bridgeDeck);
    body.face([P(u0, S.concourseSoffitY, v0), P(u1, S.concourseSoffitY, v0),
      P(u1, S.concourseSoffitY, v1), P(u0, S.concourseSoffitY, v1)], bridgeGirder);
    const leftG = stationFace(u0, v0, u0, v1, -1);
    const rightG = stationFace(u1, v1, u1, v0, -1);
    wallRect(body, leftG, 0, S.concourseSoffitY, v1 - v0, concourseY, 0, bridgeGirder);
    wallRect(body, rightG, 0, S.concourseSoffitY, v1 - v0, concourseY, 0, bridgeGirder);
  };
  addBridgeSpan(S.overpassWideU0, S.overpassWideU1, S.overpassWideVEnd, S.hallV0);
  addBridgeSpan(S.overpassNarrowU0, S.overpassNarrowU1, S.overpassVEnd, S.overpassWideVEnd);

  // Concrete portal piers located strictly on the railway platforms (never fouling tracks!).
  for (const [vPier, u0, u1] of [
    [-68.75, 140.4, 150.4], [-91.75, 140.4, 150.4], [-113.50, 142.0, 147.6],
    [-128.00, 142.0, 147.6], [-142.75, 142.0, 147.6], [-159.75, 142.0, 147.6], [-175.75, 142.0, 147.6],
  ] as const) {
    const pf = stationFace(u0, vPier, u1, vPier, -1);
    const span = u1 - u0;
    for (const px of [.45, span - .45]) {
      body.box(pf, px, (S.platformY + S.concourseSoffitY) / 2, 0, .82, S.concourseSoffitY - S.platformY, .88, bridgeGirder);
    }
    body.box(pf, span / 2, S.concourseSoffitY - .26, 0, span + .4, .52, 1.05, bridgeGirder);
  }

  // Steel picket guardrails with characteristic red top rail (Images #15, #16) along overpass edges.
  const drawBridgeRail = (u: number, v0: number, v1: number, gaps: readonly [number, number][]) => {
    const sorted = [...gaps].filter(([a, b]) => b > v0 && a < v1).sort((a, b) => a[0] - b[0]);
    let cur = v0;
    const segs: [number, number][] = [];
    for (const [a, b] of sorted) { if (a > cur + .05) segs.push([cur, a]); cur = Math.max(cur, b); }
    if (cur < v1 - .05) segs.push([cur, v1]);
    for (const [a, b] of segs) {
      beam(body, P(u, concourseY + 1.04, a), P(u, concourseY + 1.04, b), .036, railRed);
      beam(near, P(u, concourseY + .52, a), P(u, concourseY + .52, b), .020, steelGrey);
      beam(near, P(u, concourseY + .12, a), P(u, concourseY + .12, b), .020, steelGrey);
      const posts = Math.max(1, Math.round((b - a) / 1.85));
      for (let i = 0; i <= posts; i++) {
        const v = a + (b - a) * i / posts;
        beam(near, P(u, concourseY, v), P(u, concourseY + 1.04, v), .026, steelGrey);
      }
    }
  };
  drawBridgeRail(S.overpassWideU0, S.overpassWideVEnd, S.hallV0,
    S.platformStairs.filter(s => s.uStart === S.overpassWideU0).map(s => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]));
  drawBridgeRail(S.overpassWideU1, S.overpassWideVEnd, S.hallV0,
    S.platformStairs.filter(s => s.uStart === S.overpassWideU1).map(s => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]));
  drawBridgeRail(S.overpassNarrowU0, S.overpassVEnd, S.overpassWideVEnd,
    S.platformStairs.filter(s => s.uStart === S.overpassNarrowU0).map(s => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]));
  drawBridgeRail(S.overpassNarrowU1, S.overpassVEnd, S.overpassWideVEnd,
    S.platformStairs.filter(s => s.uStart === S.overpassNarrowU1).map(s => [s.vCenter - s.width / 2, s.vCenter + s.width / 2]));
  // End and shoulder rails.
  for (const [ua, ub, v] of [
    [S.overpassWideU0, S.overpassNarrowU0, S.overpassWideVEnd],
    [S.overpassNarrowU1, S.overpassWideU1, S.overpassWideVEnd],
    [S.overpassNarrowU0, S.overpassNarrowU1, S.overpassVEnd],
  ] as const) {
    beam(body, P(ua, concourseY + 1.04, v), P(ub, concourseY + 1.04, v), .036, railRed);
    beam(near, P(ua, concourseY + .52, v), P(ub, concourseY + .52, v), .022, steelGrey);
  }
  // Spherical globe lamps along wide concourse (Image #16).
  for (const vLamp of [-50, -64, -78, -92]) {
    for (const uLamp of [S.overpassWideU0 + .25, S.overpassWideU1 - .25]) {
      beam(near, P(uLamp, concourseY, vLamp), P(uLamp, concourseY + 2.85, vLamp), .038, steelGrey);
      near.box(P, uLamp, concourseY + 3.02, vLamp, .32, .32, .32, 0xf2efe2);
    }
  }

  // Descending two-flight platform stairways + track signs + turquoise platform pavilions (Images #15, #16).
  for (const stair of S.platformStairs) {
    for (const s of suburbanPlatformStairSteps(stair)) {
      body.face([P(s.u0, s.yTop, s.v0), P(s.u1, s.yTop, s.v0), P(s.u1, s.yTop, s.v1), P(s.u0, s.yTop, s.v1)], graniteStep);
      const ru = stair.dir > 0 ? s.u0 : s.u1;
      body.face([P(ru, s.yBottom, s.v0), P(ru, s.yBottom, s.v1), P(ru, s.yTop, s.v1), P(ru, s.yTop, s.v0)], graniteRiser);
    }
    const midStart = stair.uStart + stair.dir * S.stairRunHalf;
    const midEnd = midStart + stair.dir * S.stairMidLanding;
    const endU = midEnd + stair.dir * S.stairRunHalf;
    const midY = (concourseY + S.platformY) / 2;
    for (const v of [stair.vCenter - stair.width / 2, stair.vCenter + stair.width / 2]) {
      // Inclined steel stringer beams & red handrails.
      beam(body, P(stair.uStart, concourseY - .18, v), P(midStart, midY - .18, v), .085, bridgeGirder);
      beam(body, P(midEnd, midY - .18, v), P(endU, S.platformY - .08, v), .085, bridgeGirder);
      beam(body, P(stair.uStart, concourseY + .98, v), P(midStart, midY + .98, v), .032, railRed);
      beam(body, P(midStart, midY + .98, v), P(midEnd, midY + .98, v), .032, railRed);
      beam(body, P(midEnd, midY + .98, v), P(endU, S.platformY + .98, v), .032, railRed);
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        beam(near, P(stair.uStart + (midStart - stair.uStart) * t, concourseY + (midY - concourseY) * t, v),
          P(stair.uStart + (midStart - stair.uStart) * t, concourseY + (midY - concourseY) * t + .98, v), .022, steelGrey);
        beam(near, P(midEnd + (endU - midEnd) * t, midY + (S.platformY - midY) * t, v),
          P(midEnd + (endU - midEnd) * t, midY + (S.platformY - midY) * t + .98, v), .022, steelGrey);
      }
      // Mid-landing support posts down to platform.
      beam(body, P(midStart, S.platformY, v), P(midStart, midY - .15, v), .09, bridgeGirder);
    }
    // Track / platform indicator board at stair head (Image #16: dark grey + red stripe «2–3 Пути»).
    const signV = stair.vCenter - stair.width / 2 - .25;
    const sf = stationFace(stair.uStart - .6, signV, stair.uStart + .6, signV, -1);
    beam(near, P(stair.uStart, concourseY, signV), P(stair.uStart, concourseY + 2.95, signV), .035, plinthDark);
    body.box(sf, .6, concourseY + 2.55, 0, 1.15, .68, .08, 0x26292c);
    wallRect(near, sf, .05, concourseY + 2.24, 1.15, concourseY + 2.38, .05, railRed);
    lettering.place(stair.platformRef, '#f4f2ea', sf, .6, concourseY + 2.64, .95, .36, .06, '700 34px Arial');
  }

  // Turquoise-and-emerald platform pavilions & canopies on Platforms 1, 2, 3 (seen clearly in Image #15).
  for (const [uP, vP, wU, wV] of [
    [118.0, -68.75, 5.2, 4.4], [116.5, -91.75, 6.4, 5.4], [104.0, -91.75, 4.4, 3.8],
    [118.0, -114.25, 4.8, 3.6], [118.0, -128.00, 4.8, 3.6],
  ] as const) {
    const pf = stationFace(uP - wU / 2, vP + wV / 2, uP + wU / 2, vP + wV / 2, -1);
    body.box(pf, wU / 2, S.platformY + 1.45, -wV / 2, wU, 2.90, wV, subMint);
    body.box(pf, wU / 2, S.platformY + 1.35, -wV / 2, wU - .6, 1.90, wV + .08, hallGlass);
    top.box(pf, wU / 2, S.platformY + 3.05, -wV / 2, wU + .85, .36, wV + .85, roofEmerald);
  }

  // West Bridge Pavilion (way/453032359 at u = 138.2..150.8, v = -161.2..-174.0) with open passage along u = 141.6..148.0.
  for (const [u0, u1] of [[138.2, 141.5], [148.1, 150.8]] as const) {
    const wf = stationFace(u0, -161.2, u1, -161.2, -1);
    body.box(wf, (u1 - u0) / 2, (S.platformY + 9.4) / 2, -6.4, u1 - u0, 9.4 - S.platformY, 12.8, subMint);
  }
  top.face([P(138.0, 9.65, -174.2), P(151.0, 9.65, -174.2), P(151.0, 9.65, -161.0), P(138.0, 9.65, -161.0)], roofEmerald);

  // Enclosed Main Station Concourse Bridge in background (u = 54.0..62.4, v = -44.0..-163.0, Image #15!).
  const mU0 = 54.2, mU1 = 62.2, mV0 = -163.0, mV1 = -44.0, mSoffit = 6.35, mTop = 9.95;
  body.face([P(mU0, mSoffit, mV0), P(mU1, mSoffit, mV0), P(mU1, mSoffit, mV1), P(mU0, mSoffit, mV1)], subWhite);
  top.face([P(mU0 - .25, mTop + .15, mV0), P(mU1 + .25, mTop + .15, mV0),
    P(mU1 + .25, mTop + .15, mV1), P(mU0 - .25, mTop + .15, mV1)], roofEmerald);
  const mainConcSE = stationFace(mU1, mV1, mU1, mV0, -1); // faces +U toward Suburban Overpass (Image #15!)
  const mainConcNW = stationFace(mU0, mV0, mU0, mV1, -1);
  const mcLen = mV1 - mV0;
  for (const mf of [mainConcSE, mainConcNW]) {
    wallRect(skin, mf, 0, mSoffit, mcLen, mTop, 0, subMint);
    bodyCornice(body, mf, 0, mcLen, mSoffit + .12, .22, .16, subWhite);
    bodyCornice(body, mf, 0, mcLen, mTop - .14, .26, .22, subWhite);
    for (let x = 3.5; x < mcLen - 3.5; x += 6.8) {
      wallRect(body, mf, x - 1.7, mSoffit + .85, x + 1.7, mTop - .75, .03, subWhite);
      for (const pane of [-1.05, 0, 1.05]) {
        wallRect(body, mf, x + pane - .42, mSoffit + 1.02, x + pane + .42, mTop - .92, .05, hallGlass);
      }
      wallRect(distant, mf, x - 1.5, mSoffit + .95, x + 1.5, mTop - .85, .02, hallGlass);
    }
  }
  // Rooftop red LED clock sign on Main Concourse Bridge & supporting platform piers (Image #15).
  body.box(mainConcSE, 42.0, mTop + .78, -.4, 4.6, 1.15, .28, ledBg);
  wallRect(near, mainConcSE, 40.0, mTop + .45, 44.0, mTop + 1.05, -.24, ledRed);
  for (const vp of [-68.75, -91.75, -114.0, -128.0, -142.75, -159.75]) {
    const mpf = stationFace(mU0 + .5, vp, mU1 - .5, vp, -1);
    for (const px of [.5, mU1 - mU0 - 1.5]) {
      body.box(mpf, px, (S.platformY + mSoffit) / 2, 0, .95, mSoffit - S.platformY, .95, plinthDark);
    }
  }

  // =========================================================================
  // 5. «ПАРОВОЗ ПРОВОРНЫЙ» PAVILION & HEXAGONAL KIOSK (way/457377350, Images #13,#15)
  // =========================================================================
  const pvU0 = 76.5, pvU1 = 86.2, pvV0 = -40.8, pvV1 = -31.0;
  // Twin curved green barrel-vaulted glass-arch locomotive shelter (Images #13, #15).
  for (const [b0, b1] of [[pvU0, 81.35], [81.35, pvU1]] as const) {
    const bw = b1 - b0;
    const front = stationFace(b0, pvV1, b1, pvV1, -1);
    const back = stationFace(b1, pvV0, b0, pvV0, -1);
    for (const pf of [front, back]) {
      curvedGable(body, pf, .1, bw - .1, 3.60, 1.65, .12, subWhite, roofEmerald, 10);
      archWindow(body, pf, bw / 2, .15, bw - .75, 3.45, 1.35, .04, .18, 4);
    }
    for (let i = 0; i < 10; i++) {
      const t0 = -1 + 2 * i / 10, t1 = -1 + 2 * (i + 1) / 10;
      const u0 = (b0 + b1) / 2 + (bw / 2) * t0, u1 = (b0 + b1) / 2 + (bw / 2) * t1;
      const y0 = 3.62 + 1.65 * Math.sqrt(Math.max(0, 1 - t0 * t0 * .9));
      const y1 = 3.62 + 1.65 * Math.sqrt(Math.max(0, 1 - t1 * t1 * .9));
      top.face([P(u0, y0, pvV0), P(u1, y1, pvV0), P(u1, y1, pvV1), P(u0, y0, pvV1)], roofEmerald);
    }
  }
  // Turquoise-and-white hexagonal kiosk beside the locomotive pavilion (Image #13 left & Image #15 right).
  const kU = 88.2, kV = -37.2, kR = 1.95;
  for (let i = 0; i < 6; i++) {
    const a0 = i * Math.PI / 3, a1 = (i + 1) * Math.PI / 3;
    const u0 = kU + Math.cos(a0) * kR, v0 = kV + Math.sin(a0) * kR;
    const u1 = kU + Math.cos(a1) * kR, v1 = kV + Math.sin(a1) * kR;
    const kf = stationFace(u0, v0, u1, v1, -1);
    const kw = Math.hypot(u1 - u0, v1 - v0);
    wallRect(skin, kf, 0, 0, kw, 3.45, 0, subMint);
    wallRect(body, kf, .22, 1.25, kw - .22, 2.75, .04, subWhite);
    bodyCornice(body, kf, -.1, kw + .1, 3.48, .18, .22, subWhite);
    top.face([P(u0, 3.55, v0), P(u1, 3.55, v1), P(kU, 4.45, kV)], roofEmerald);
  }
}

export function makeRailwayArchitecture(body: StationMesh, near: StationMesh, lettering: StationLettering,
  b: Building, grade: number) {
  if (b.id === mainRailwayStationId) mainPortal(body, near, lettering, grade);
}

export function railStationFront(body: StationMesh, near: StationMesh, _lettering: StationLettering,
  p: FaceProject, b: Building, w: WallStrip, grade: number, mid: Point, _courtSide: boolean, main: boolean) {
  if (!main) return;
  const l = w.start * w.length, r = w.end * w.length, width = r - l, y = grade + w.top;
  const [u, v] = stationLocal(...mid);
  if (Math.abs(v) < .08 && u > -67 && u < 67) return;
  if (width < 1.5) return;
  const bays = Math.max(1, Math.round(w.length / 3.75)), spacing = w.length / bays, head = b.height - .85;
  if (w.top >= b.height - .06) {
    body.box(p, (l + r) / 2, y - .30, .105, width, .28, .27, highlight);
    body.box(p, (l + r) / 2, y - .65, .07, width, .16, .22, white);
  }
  for (let i = 0; i < bays; i++) {
    const center = spacing * (i + .5), window = spacing * .48;
    if (center - window / 2 < l || center + window / 2 > r) continue;
    if (w.top > 9 && w.low < 13) {
      for (const [base, height] of [[1.72, 2.02], [5.07, 4.8], [11.02, 4.73], [16.56, 1.00]]) {
        if (base < w.low || base + height > w.top) continue;
        wallRect(body, p, center - window / 2 - .12, grade + base - .11, center + window / 2 + .12, grade + base + height + .10, .018, white);
        wallRect(body, p, center - window / 2, grade + base, center + window / 2, grade + base + height, .031, dark);
        wallRect(body, p, center - .046, grade + base, center + .046, grade + base + height, .043, 0x576668);
        for (let j = base + .61; j < base + height - .12; j += .77) wallRect(body, p, center - window / 2, grade + j, center + window / 2, grade + j + .048, .045, 0x394b50);
      }
      if (i > 0 && center - spacing / 2 >= l) body.box(p, center - spacing / 2, grade + (head + 4.1) / 2, .12, .43, head - 4.1, .26, white);
    }
  }
  if (Math.abs(v) < 1.0 && width > 12 && (u < -38 || u > 46))
    near.box(p, (l + r) / 2, grade + 3.75, .10, width, .18, .26, white);
}
