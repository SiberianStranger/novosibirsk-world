import * as T from 'three';
import { insideSurface, type Building, type Point } from '../world/area';
import { DetailBatch } from './district-batch';

export const campusAggregate = 'relation/6836799';
const tower = 'way/474129853';
const cupola = 'way/474129857';
const oldMain = 'way/463266525';
const teachingWings = new Set(['way/474129844', 'way/474129845', 'way/474129846',
  'way/474129848', 'way/474129849', 'way/474337659']);
const glazedWings = new Set(['way/474377233', 'way/474377234', 'way/474377235',
  'way/474377236', 'way/474377237', 'way/474377238']);
const blueDorms = new Set(['way/79883844', 'way/141914493']);
const campusIds = new Set([tower, cupola, oldMain, ...teachingWings, ...glazedWings, ...blueDorms]);

// Positions and edges refer to the projected OSM building parts, before tile-local translation.
const towerAxes = { center: [11547.57, 20393.13] as Point, east: [.898, .44] as Point };
const photo = {
  left: 124, right: 619, roof: 381, base: 1100,
  upper: { left: 288, right: 455, top: 551, bottom: 675, columns: 9, rows: 6 },
  lower: { left: 248, right: 504, top: 750, bottom: 1097, columns: 12, rows: 12 },
  middle: { centers: [287, 347, 405, 467], top: 707, bottom: 733, width: 28 },
  attic: { centers: [311, 352, 390, 432], top: 519, bottom: 532, width: 7 },
};

function shell(building: Building, origin: Point, height: number) {
  const path = (loop: Point[]) => loop.map(([x, z]) => new T.Vector2(x - origin[0], origin[1] - z));
  const shape = new T.Shape(path(building.rings[0]));
  shape.holes = building.rings.slice(1).map(loop => new T.Path(path(loop)));
  return new T.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function frame(a: Point, b: Point, y: number, origin: Point, n: Point, batch: DetailBatch) {
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [nx, nz] = n;
  const tx = nz, tz = -nx, x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
  const at = (u: number, v: number, d: number): [number, number, number] =>
    [x - origin[0] + tx * u + nx * d, y + v, z - origin[1] + tz * u + nz * d];
  const yaw = Math.atan2(nx, nz);
  return { width, at, panel(m: T.Material, u: number, v: number, w: number, h: number, d = .035) {
    batch.add(m, new T.PlaneGeometry(w, h), at(u, v, d), yaw);
  }, box(m: T.Material, u: number, v: number, d: number, w: number, h: number, dep: number) {
    batch.box(m, at(u, v, d), [w, h, dep], yaw);
  } };
}

function glazing(f: ReturnType<typeof frame>, glass: T.Material, mullion: T.Material,
  left: number, right: number, bottom: number, top: number, columns: number, rows: number, d = .045) {
  const width = right - left, height = top - bottom, u = (left + right) / 2, y = (bottom + top) / 2;
  f.panel(glass, u, y, width, height, d);
  for (let i = 0; i <= columns; i++)
    f.panel(mullion, left + width * i / columns, y, .055, height, d + .01);
  for (let i = 0; i <= rows; i++)
    f.panel(mullion, u, bottom + height * i / rows, width, .052, d + .01);
}

function signMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const painter = canvas.getContext('2d')!;
  painter.fillStyle = '#1b2325'; painter.fillRect(0, 0, 512, 128);
  painter.fillStyle = '#38a9ca'; painter.fillRect(14, 12, 12, 104);
  painter.fillStyle = '#fff9e9'; painter.font = 'bold 27px Arial'; painter.textAlign = 'center';
  ['НОВОСИБИРСКИЙ', 'ГОСУДАРСТВЕННЫЙ', 'УНИВЕРСИТЕТ'].forEach((line, i) =>
    painter.fillText(line, 268, 37 + i * 35));
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshLambertMaterial({ map });
}

function rectorFront(batch: DetailBatch, origin: Point, datum: number, stone: T.Material, bronze: T.Material,
  glass: T.Material, dark: T.Material) {
  const { center, east: [nx, nz] } = towerAxes;
  const width = 24.2, f = frame([center[0] - nz * width / 2, center[1] + nx * width / 2],
    [center[0] + nz * width / 2, center[1] - nx * width / 2], datum, origin, [nx, nz], batch);
  const x = (p: number) => (p - (photo.left + photo.right) / 2) / (photo.right - photo.left) * width;
  const y = (p: number) => (photo.base - p) / (photo.base - photo.roof) * 35.2;
  for (const [band, depth] of [[photo.upper, 2.05], [photo.lower, 4.8]] as const)
    glazing(f, glass, dark, x(band.left), x(band.right), y(band.bottom), y(band.top), band.columns, band.rows, depth);
  for (const [band, depth] of [[photo.middle, 4.8], [photo.attic, 1.95]] as const) {
    const w = x(band.width) - x(0), h = y(band.top) - y(band.bottom);
    for (const u of band.centers) {
      f.panel(dark, x(u), y((band.top + band.bottom) / 2), w + .10, h + .10, depth);
      f.panel(glass, x(u), y((band.top + band.bottom) / 2), w, h, depth + .01);
    }
  }
  for (const u of [-8, 8]) {
    f.box(stone, u, 15.8, 3.6, 6.0, 31.4, 2.65);
    f.box(bronze, u, 33.1, 3.6, 6.0, 3.1, 2.7);
  }
  f.box(bronze, 0, 18.82, 4.72, 12.6, 2.3, .14);
  // Reapply the openings on the forward face of the narrow belt.
  for (const u of photo.middle.centers) f.panel(glass, x(u), y(720), 1.32, 1.16, 4.805);
  f.panel(signMaterial(), 0, 4.43, 7.3, 1.7, 4.87);
  for (const u of [-3.75, 3.75]) f.box(bronze, u, 1.75, 7.1, .30, 3.4, .32);
  f.box(glass, 0, 3.62, 6.7, 7.9, .25, 4.1);
  const gable = new T.CylinderGeometry(0, 3.25, 1.33, 4, 1).rotateY(Math.PI / 4);
  batch.add(glass, gable, f.at(0, 4.28, 6.6));
  for (let step = 0; step < 5; step++)
    f.box(stone, 0, .085 + step * .16, 9.2 - step * .20, 8.45, .17, 2.35 - step * .35);
}

export function campusArchitecture(building: Building, datum: number, origin: Point) {
  const id = building.id;
  if (!campusIds.has(id)) return;
  const batch = new DetailBatch();
  const stone = new T.MeshLambertMaterial({ color: 0xc5baa0 });
  const bronze = new T.MeshLambertMaterial({ color: 0x766453 });
  const dark = new T.MeshLambertMaterial({ color: 0x232927 });
  const glass = new T.MeshStandardMaterial({ color: 0x50666b, metalness: .27, roughness: .28 });
  const gold = new T.MeshStandardMaterial({ color: 0x9b811d, metalness: .34, roughness: .3 });
  const blue = new T.MeshLambertMaterial({ color: 0x3275a2 });
  const height = building.height - building.baseHeight;
  if (id === cupola) {
    const { 0: x, 1: z } = [11543.25, 20390.08];
    const base = datum + building.baseHeight;
    const radius = 7.6;
    batch.add(bronze, new T.CylinderGeometry(radius + 1.1, radius + 1.15, .44, 24), [x - origin[0], base + .23, z - origin[1]]);
    batch.add(dark, new T.CylinderGeometry(radius, radius, 2.3, 24), [x - origin[0], base + 1.58, z - origin[1]]);
    batch.add(gold, new T.SphereGeometry(radius, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .86, 1),
      [x - origin[0], base + 2.8, z - origin[1]]);
    for (const phi of [.25, .50, .75, 1, 1.25, 1.50]) {
      const band = new T.TorusGeometry(radius * Math.sin(phi) + .035, .036, 5, 32).rotateX(Math.PI / 2);
      batch.add(bronze, band, [x - origin[0], base + 2.8 + radius * .86 * Math.cos(phi), z - origin[1]]);
    }
    for (let meridian = 0; meridian < 16; meridian++) {
      const angle = meridian * Math.PI / 8;
      const points = Array.from({ length: 11 }, (_, i) => {
        const phi = i * Math.PI / 20;
        return new T.Vector3(Math.cos(angle) * (radius + .028) * Math.sin(phi),
          radius * .86 * Math.cos(phi), Math.sin(angle) * (radius + .028) * Math.sin(phi));
      });
      batch.add(bronze, new T.TubeGeometry(new T.CatmullRomCurve3(points), 10, .034, 4, false),
        [x - origin[0], base + 2.8, z - origin[1]]);
    }
    batch.add(bronze, new T.CylinderGeometry(.065, .10, 2.38, 8), [x - origin[0], base + 10.67, z - origin[1]]);
    return batch.finish(id);
  }
  batch.add(blueDorms.has(id) ? blue : stone, shell(building, origin, height), [0, datum + building.baseHeight, 0]);
  if (id === tower) rectorFront(batch, origin, datum, stone, bronze, glass, dark);
  for (const loop of building.rings) for (let index = 1; index < loop.length; index++) {
    const a = loop[index - 1], b = loop[index];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (span < 4.4) continue;
    let nx = (b[1] - a[1]) / span, nz = (a[0] - b[0]) / span;
    if (insideSurface((a[0] + b[0]) / 2 + nx * .25, (a[1] + b[1]) / 2 + nz * .25, building)) { nx = -nx; nz = -nz; }
    const f = frame(a, b, datum + building.baseHeight, origin, [nx, nz], batch);
    if (id === tower) {
      if (nx > .7 && nz > .25 || span < 10.0) continue;
      const side = span * .33;
      glazing(f, glass, dark, -side, side, 2.12, 13.75, 7, 7);
      glazing(f, glass, dark, -side, side, 18.25, 31.15, 7, 7);
      for (let i = 0; i < 4; i++) f.panel(glass, (i - 1.5) * span / 5, 16.2, .72, 1.0);
      continue;
    }
    if (glazedWings.has(id)) {
      glazing(f, glass, bronze, -span / 2 + .12, span / 2 - .12, .18, height - .35, Math.max(2, Math.round(span / 1.55)), 8);
      continue;
    }
    const dorm = blueDorms.has(id), old = id === oldMain;
    const floors = dorm ? 9 : old ? 4 : Math.round(height / 3.2);
    const spacing = dorm ? 2.25 : old ? 3.43 : 2.57;
    const bays = Math.max(1, Math.floor(span / spacing));
    const pitch = span / bays, v = (height - .5) / floors;
    for (let floor = 0; floor < floors; floor++) {
      const y = .35 + v * (floor + .50);
      if (dorm && span >= 25) f.panel(stone, 0, y - .27, span * .98, 1.48);
      for (let bay = 0; bay < bays; bay++) {
        const u = pitch * (bay + .5) - span / 2;
        const w = Math.min(pitch * (old ? .68 : dorm ? .67 : .58), old ? 2.14 : 1.48);
        const h = old ? 1.92 : dorm ? 1.08 : 1.2;
        f.panel(old ? stone : bronze, u, y, w + .12, h + .12, .062);
        f.panel(glass, u, y, w, h, .072);
        f.panel(dark, u, y, .052, h, .082);
        if (old) f.box(stone, u + pitch * .48, y, .07, .19, v + .01, .22);
      }
    }
  }
  return batch.finish(id);
}
