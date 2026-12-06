import * as T from 'three';
import { segmentDistance, type Point, type Square, type StreetMap } from '../world/area';
import { streetLevels } from '../world/street-levels';
import { DetailBatch } from './district-batch';

// Mapped pedestrian crossings around Opera House, Lenin Square, Ordzhonikidze, Deputatskaya, and Gorky.
const crossings = [
  'way/350621290', 'way/350621300', 'way/77790910',
  'way/99863860', 'way/130618730', 'way/350617611', 'way/1456850848',
];

// Silver tubular curbside pedestrian guardrails visible in 2017–early-2022 street references (53, 85, 19, 32).
const rails: [Point, Point][] = [
  [[231.3, -240.1], [245.1, -242.4]],
  [[259.4, -245.2], [272.8, -247.4]],
  [[96.0, -238.5], [142.0, -246.2]],
  [[158.0, -248.8], [204.0, -256.4]],
  [[-19.2, -282.0], [-11.8, -242.0]],
  [[78.5, 14.0], [88.2, 72.0]],
  [[96.5, 96.0], [104.2, 138.0]],
  [[109.0, -4.8], [136.0, -9.6]],
  [[146.5, -11.4], [186.0, -18.4]],
];

const bollards: Point[] = [
  [224.5, -264.4], [226.3, -264.7], [228.1, -265.0], [229.9, -265.4],
];

// Single-head grey tapered park post lanterns along Theatre Square grove walks (yandex-photo.jpg).
const parkLamps: Point[] = [
  [156, -172], [174, -175], [192, -178], [210, -181],
  [156, -132], [174, -129], [192, -126], [210, -123],
];

// 4 white-canopy vertical exhibition stands along the SW Theatre Square promenade (live-02-east-turn.webp).
const photoStands: Point[] = [
  [148, -120], [152, -112], [156, -104], [160, -96],
];

// Blue conical-roof cylindrical poster pillars (афишные тумбы) at central corners (28, 101).
const posterPillars: Point[] = [
  [145.5, -240.5], [114.5, -3.5], [-40.5, -53.5], [99.5, 88.5],
];

export function makeOperaStreetDetails(world: Square, map: StreetMap) {
  const batch = new DetailBatch();
  const steel = new T.MeshStandardMaterial({ name: 'Central guardrail steel', color: 0x8a9294, roughness: .68, metalness: .18 });
  const castIron = new T.MeshStandardMaterial({ name: 'Central ornate cast iron', color: 0x2c3032, roughness: .64, metalness: .22 });
  const lens = new T.MeshStandardMaterial({ name: 'Central dark stone and iron', color: 0x34383a, roughness: .62 });
  const enamel = new T.MeshStandardMaterial({ name: 'Central blue sign enamel', color: 0x345c90, roughness: .73 });
  const cream = new T.MeshStandardMaterial({ name: 'Central cream architectural trim', color: 0xe6e4da, roughness: .82 });
  const paint = new T.MeshStandardMaterial({ name: 'Central crossing paint', color: 0xd6d3c6, roughness: .98 });
  const granite = new T.MeshStandardMaterial({ name: 'Central curb granite', color: 0x807d78, roughness: .84 });
  const wood = new T.MeshStandardMaterial({ name: 'Central bench slats', color: 0x8f6642, roughness: .78 });
  const floral = new T.MeshStandardMaterial({ name: 'Central floral bed', color: 0x8e3238, roughness: .92 });
  const hedge = new T.MeshStandardMaterial({ name: 'Central clipped hedge', color: 0x3f5e3b, roughness: .92 });
  const lanternGlow = new T.MeshStandardMaterial({ name: 'Central park post lamp glass', color: 0xeee6d0, roughness: .32 });
  lanternGlow.emissive.setHex(0xffcf8a);
  lanternGlow.emissiveIntensity = 0;
  lanternGlow.userData.nightEmission = 1.55;

  const surface = (x: number, z: number) => map.elevation(x, z);
  const box = (m: T.Material, x: number, y: number, z: number, size: [number, number, number], yaw = 0) =>
    batch.box(m, [x, surface(x, z) + y, z], size, yaw);
  const clearOfPaths = (x: number, z: number, margin: number) =>
    !world.paths.some(p => p.points.slice(1).some((q, i) => segmentDistance(x, z, p.points[i], q) < margin));
  const validSidewalk = (x: number, z: number, r = .18) =>
    map.open(x, z, r) && map.ground(x, z) !== 'asphalt';

  // 1. Silver tubular curbside pedestrian guardrails with vertical pickets (split around any mapped footpath).
  for (const [[ax, az], [bx, bz]] of rails) {
    const dx = bx - ax, dz = bz - az, total = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
    const sections = Math.max(1, Math.round(total / 2.05));
    for (let s = 0; s < sections; s++) {
      const t0 = s / sections, t1 = (s + 1) / sections, tm = (t0 + t1) / 2;
      const mx = ax + dx * tm, mz = az + dz * tm;
      if (!validSidewalk(mx, mz, .14) || !clearOfPaths(mx, mz, 1.35)) continue;
      const segLen = total / sections;
      for (const h of [.28, .86, .96]) box(steel, mx, h, mz, [segLen, .034, .046], yaw);
      box(steel, ax + dx * t0, .50, az + dz * t0, [.062, 1.00, .062], yaw);
      if (s === sections - 1) box(steel, bx, .50, bz, [.062, 1.00, .062], yaw);
      for (const pFrac of [-.32, -.11, .11, .32]) {
        box(steel, mx + (dx / sections) * pFrac, .57, mz + (dz / sections) * pFrac, [.024, .56, .024], yaw);
      }
    }
  }

  // 2. Entry bollards at Marriott porte-cochere.
  for (const [x, z] of bollards) {
    if (!validSidewalk(x, z, .15)) continue;
    batch.add(lens, new T.CylinderGeometry(.073, .088, .71, 8), [x, surface(x, z) + .355, z]);
    batch.add(steel, new T.CylinderGeometry(.075, .075, .065, 8), [x, surface(x, z) + .665, z]);
  }

  // 3. Theatre Square single-head tapered park lanterns (yandex-photo.jpg).
  for (const [x, z] of parkLamps) {
    if (!validSidewalk(x, z, .30) || !clearOfPaths(x, z, 1.4)) continue;
    box(granite, x, .22, z, [.44, .44, .44]);
    batch.add(steel, new T.CylinderGeometry(.055, .095, 3.6, 8), [x, surface(x, z) + 2.24, z]);
    box(castIron, x, 4.08, z, [.38, .08, .38]);
    batch.add(lanternGlow, new T.CylinderGeometry(.21, .14, .42, 4), [x, surface(x, z) + 4.33, z], Math.PI / 4);
    batch.add(castIron, new T.ConeGeometry(.27, .18, 4), [x, surface(x, z) + 4.62, z], Math.PI / 4);
  }

  // 4. Low black ornate cast-iron lawn borders behind Theatre Square central benches (02_...jpg).
  for (const zLawn of [-167.2, -142.8]) {
    for (let x = 164; x <= 188; x += 2.4) {
      if (!validSidewalk(x, zLawn, .15) || !clearOfPaths(x, zLawn, 1.2)) continue;
      box(castIron, x, .24, zLawn, [2.36, .03, .03]);
      box(castIron, x, .46, zLawn, [2.36, .035, .035]);
      box(castIron, x - 1.18, .26, zLawn, [.055, .52, .055]);
      for (const px of [-.75, -.25, .25, .75]) box(castIron, x + px, .25, zLawn, [.025, .44, .025]);
    }
  }

  // 5. Four white-canopy vertical exhibition photo stands on SW Theatre Square promenade (live-02-east-turn.webp).
  for (const [x, z] of photoStands) {
    if (!validSidewalk(x, z, .55) || !clearOfPaths(x, z, 1.6)) continue;
    const yaw = 0.46;
    box(granite, x, .09, z, [2.35, .18, .72], yaw);
    for (const sx of [-1.02, 0, 1.02]) box(cream, x + Math.cos(yaw) * sx, 1.32, z - Math.sin(yaw) * sx, [.07, 2.28, .07], yaw);
    box(cream, x, 2.48, z, [2.46, .12, .86], yaw);
    box(cream, x, 1.38, z, [2.02, 1.48, .06], yaw);
    box(enamel, x, 1.38, z, [1.86, 1.32, .08], yaw);
  }

  // 6. South Circular "Harp / Arfa" Plaza ([258, -85], satellite-06.png & 01_OperaTheatre.jpg):
  // 6 radial alternating floral/stone wedges around a stepped white cylindrical pedestal + classical muse sculpture + 3 benches.
  const [hx, hz] = [258, -85];
  if (validSidewalk(hx, hz, 1.2)) {
    const hy = surface(hx, hz);
    batch.add(granite, new T.CylinderGeometry(6.6, 6.7, .08, 24), [hx, hy + .04, hz]);
    batch.add(cream, new T.CylinderGeometry(5.9, 5.9, .095, 24), [hx, hy + .05, hz]);
    for (let w = 0; w < 6; w++) {
      const a0 = w * Math.PI / 3, aMid = a0 + Math.PI / 6;
      if (w % 2 === 0) {
        batch.box(floral, [hx + Math.cos(aMid) * 3.5, hy + .11, hz + Math.sin(aMid) * 3.5], [3.2, .08, 1.55], -aMid);
      }
    }
    batch.add(cream, new T.CylinderGeometry(1.25, 1.42, .32, 16), [hx, hy + .22, hz]);
    batch.add(cream, new T.CylinderGeometry(.72, .82, 1.55, 16), [hx, hy + 1.15, hz]);
    batch.add(cream, new T.CylinderGeometry(.84, .76, .16, 16), [hx, hy + 1.98, hz]);
    // Classical draped muse + harp silhouette in white stone.
    batch.add(cream, new T.CylinderGeometry(.22, .30, 1.42, 10), [hx, hy + 2.77, hz]);
    batch.add(cream, new T.SphereGeometry(.17, 10, 8), [hx, hy + 3.62, hz]);
    batch.box(cream, [hx + .24, hy + 2.98, hz + .06], [.08, .64, .34], .25);
    for (const bAng of [0.4, 2.5, 4.6]) {
      const bx = hx + Math.cos(bAng) * 5.2, bz = hz + Math.sin(bAng) * 5.2;
      if (!validSidewalk(bx, bz, .5)) continue;
      const byaw = -bAng + Math.PI / 2;
      box(wood, bx, .44, bz, [1.68, .06, .42], byaw);
      box(wood, bx - Math.sin(byaw) * .18, .72, bz - Math.cos(byaw) * .18, [1.68, .30, .06], byaw);
      for (const s of [-.68, .68]) {
        box(castIron, bx + Math.cos(byaw) * s, .24, bz - Math.sin(byaw) * s, [.08, .48, .44], byaw);
      }
    }
  }

  // 7. North Square Octagonal Park Pavilion ([244, -221], satellite-01/03.png).
  const [px, pz] = [244, -221];
  if (validSidewalk(px, pz, 1.2)) {
    const py = surface(px, pz);
    batch.add(granite, new T.CylinderGeometry(3.15, 3.30, .20, 8), [px, py + .10, pz]);
    for (let c = 0; c < 8; c++) {
      const a = (c + .5) * Math.PI / 4;
      batch.add(cream, new T.CylinderGeometry(.13, .15, 2.55, 8), [px + 2.65 * Math.cos(a), py + 1.48, pz + 2.65 * Math.sin(a)]);
    }
    batch.add(cream, new T.CylinderGeometry(2.95, 2.95, .24, 8), [px, py + 2.86, pz]);
    batch.add(castIron, new T.ConeGeometry(3.25, 1.35, 8), [px, py + 3.65, pz]);
    batch.add(cream, new T.ConeGeometry(.14, .48, 8), [px, py + 4.52, pz]);
  }

  // 8. Opera East Service Perimeter Fence on Stucco Piers + Clipped Hedge along Michurina St (satellite-09.png).
  for (let i = 0; i < 12; i++) {
    const t0 = i / 12, t1 = (i + 1) / 12, tm = (t0 + t1) / 2;
    const ax = 378.5 + t0 * 8.4, az = -190.0 + t0 * 66.0;
    const mx = 378.5 + tm * 8.4, mz = -190.0 + tm * 66.0;
    if (!validSidewalk(mx, mz, .35) || !clearOfPaths(mx, mz, 1.5)) continue;
    const yaw = Math.atan2(-66.0, 8.4);
    box(cream, ax, .88, az, [.48, 1.76, .48], yaw);
    box(granite, ax, 1.80, az, [.56, .09, .56], yaw);
    box(castIron, mx, 1.48, mz, [5.4, .04, .04], yaw);
    box(castIron, mx, .42, mz, [5.4, .04, .04], yaw);
    box(hedge, mx + .55, .45, mz - .07, [.68, .90, 5.2], yaw + Math.PI / 2);
  }

  // 9. Lenin House Forecourt: 2 white 4-bay columned exhibition pavilions + SW «ГОРОДСКАЯ ДОСКА ПОЧЁТА» (10_Дом Ленина.jpg).
  const leninYaw = 0.174 + Math.PI / 2;
  for (const [ex, ez, bays] of [[113.5, 105.5, 3], [116.8, 127.5, 4]] as const) {
    if (!validSidewalk(ex, ez, .65) || !clearOfPaths(ex, ez, 1.4)) continue;
    const totalW = bays * 1.45;
    box(granite, ex, .14, ez, [totalW + .44, .28, .86], leninYaw);
    box(cream, ex, 2.48, ez, [totalW + .56, .22, .98], leninYaw);
    for (let k = 0; k <= bays; k++) {
      const u = (k - bays / 2) * 1.45;
      const cx = ex + Math.cos(leninYaw) * u, cz = ez - Math.sin(leninYaw) * u;
      batch.add(cream, new T.CylinderGeometry(.09, .105, 2.10, 8), [cx, surface(ex, ez) + 1.32, cz]);
      if (k < bays) {
        const mu = u + .725;
        const px2 = ex + Math.cos(leninYaw) * mu, pz2 = ez - Math.sin(leninYaw) * mu;
        box(cream, px2, 1.32, pz2, [1.14, 1.54, .08], leninYaw);
        box(enamel, px2, 1.32, pz2, [.96, 1.28, .10], leninYaw);
      }
    }
  }
  const [hbx, hbz] = [109.5, 96.5];
  if (validSidewalk(hbx, hbz, .75) && clearOfPaths(hbx, hbz, 1.5)) {
    // «ГОРОДСКАЯ ДОСКА ПОЧЁТА» dark crest pylon + silver portrait gallery board on twin pedestals.
    const pyaw = leninYaw;
    box(castIron, hbx - Math.cos(pyaw) * 2.9, 1.72, hbz + Math.sin(pyaw) * 2.9, [1.45, 3.44, .48], pyaw);
    box(cream, hbx - Math.cos(pyaw) * 2.9, 2.55, hbz + Math.sin(pyaw) * 2.9, [.68, .78, .52], pyaw);
    box(steel, hbx + Math.cos(pyaw) * .85, 1.78, hbz - Math.sin(pyaw) * .85, [5.8, 2.05, .28], pyaw);
    box(cream, hbx + Math.cos(pyaw) * .85, 1.78, hbz - Math.sin(pyaw) * .85, [5.4, 1.72, .31], pyaw);
    for (const s of [-1.2, 2.8]) {
      box(castIron, hbx + Math.cos(pyaw) * s, .38, hbz - Math.sin(pyaw) * s, [.48, .76, .36], pyaw);
    }
  }

  // 10. Cylindrical blue conical-roof theatre/concert poster pillars (афишные тумбы).
  for (const [tx, tz] of posterPillars) {
    if (!validSidewalk(tx, tz, .45) || !clearOfPaths(tx, tz, 1.5)) continue;
    const ty = surface(tx, tz);
    batch.add(granite, new T.CylinderGeometry(.62, .68, .32, 12), [tx, ty + .16, tz]);
    batch.add(cream, new T.CylinderGeometry(.54, .54, 2.25, 12), [tx, ty + 1.44, tz]);
    batch.add(enamel, new T.CylinderGeometry(.58, .58, .22, 12), [tx, ty + 2.66, tz]);
    batch.add(enamel, new T.ConeGeometry(.74, .56, 12), [tx, ty + 3.04, tz]);
    batch.add(steel, new T.SphereGeometry(.08, 8, 6), [tx, ty + 3.36, tz]);
  }

  // 11. Mapped central zebra crossings & double-sided blue pedestrian crossing signs.
  for (const way of world.paths.filter(p => crossings.includes(p.id))) {
    const [ax, az] = way.points[0], [bx, bz] = way.points.at(-1)!;
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
    const eligible = (x: number, z: number) => map.ground(x, z) === 'asphalt' && surface(x, z) >= streetLevels.road - .005;
    for (let run = .6; run < length - .45; run += .73) {
      const x = ax + (run / length) * dx, z = az + (run / length) * dz;
      const sideX = dz / length * 1.32, sideZ = -dx / length * 1.32;
      if (!eligible(x, z) || !eligible(x + sideX, z + sideZ) || !eligible(x - sideX, z - sideZ)) continue;
      box(paint, x, .012, z, [2.65, .004, .39], yaw);
    }
    for (const [x, z, y] of [[ax + dz / length * 1.8, az - dx / length * 1.8, yaw], [bx - dz / length * 1.8, bz + dx / length * 1.8, yaw + Math.PI]]) {
      if (!validSidewalk(x, z, .12)) continue;
      box(steel, x, 1.45, z, [.055, 2.9, .055]);
      box(enamel, x, 2.67, z, [.59, .59, .052], y);
      const triangle = new T.Shape([new T.Vector2(-.223, -.173), new T.Vector2(.223, -.173), new T.Vector2(0, .234)]);
      const at = (d: number, h: number) => [x + Math.sin(y) * d, surface(x, z) + 2.67 + h, z + Math.cos(y) * d] as [number, number, number];
      batch.add(cream, new T.ShapeGeometry(triangle), at(.030, 0), y);
      batch.add(lens, new T.CircleGeometry(.035, 8), at(.034, .066), y);
      batch.add(lens, new T.PlaneGeometry(.036, .107), at(.033, -.021), y + .02);
      batch.box(lens, at(.034, -.107), [.123, .024, .014], y);
      for (const step of [-.117, 0, .117]) {
        const stripe = at(.034, -.145);
        stripe[0] += Math.cos(y) * step; stripe[2] -= Math.sin(y) * step;
        batch.box(lens, stripe, [.054, .014, .016], y);
      }
    }
  }

  const group = batch.finish('Opera perimeter period street fittings');
  for (const child of group.children) {
    if ((child as T.Mesh).material === paint) child.castShadow = false;
  }
  return group;
}
