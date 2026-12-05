import * as T from 'three';
import { insideSurface, type Building, type Point } from '../world/area';
import { DetailBatch } from './district-batch';

export const campusAggregate = 'relation/6836799';
const tower = 'way/474129853';
const cupola = 'way/474129857';
const oldMain = 'way/463266525';
const seyatel = 'way/48175090';
const clinic = 'way/48180073';
const teachingWings = new Set(['way/474129844', 'way/474129845', 'way/474129846',
  'way/474129848', 'way/474129849', 'way/474337659']);
const glazedWings = new Set(['way/474377233', 'way/474377234', 'way/474377235',
  'way/474377236', 'way/474377237', 'way/474377238']);
const rectorateParts = new Set(['way/474129851', 'way/474129852', 'way/474129854',
  'way/474129855', 'way/474129856', 'way/474129858', 'way/474129859']);
const blueDorms = new Set(['way/79883844', 'way/141914493']);
const landmarkIds = new Set([tower, cupola, oldMain, seyatel, clinic, ...teachingWings, ...glazedWings, ...blueDorms, ...rectorateParts]);

// Positions and edges refer to the projected OSM building parts, before tile-local translation.
const towerAxes = { center: [11547.86, 20392.54] as Point, east: [.898, .44] as Point };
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
  for (const [band, depth] of [[photo.upper, 10.78], [photo.lower, 22.61]] as const)
    glazing(f, glass, dark, x(band.left), x(band.right), y(band.bottom), y(band.top), band.columns, band.rows, depth);
  for (const [band, depth] of [[photo.middle, 22.63], [photo.attic, 10.77]] as const) {
    const w = x(band.width) - x(0), h = y(band.top) - y(band.bottom);
    for (const u of band.centers) {
      f.panel(dark, x(u), y((band.top + band.bottom) / 2), w + .10, h + .10, depth);
      f.panel(glass, x(u), y((band.top + band.bottom) / 2), w, h, depth + .01);
    }
  }
  for (const u of [-9.45, 9.45]) {
    f.panel(stone, u, 15.65, 5.6, 30.1, 16.66);
    f.box(bronze, u, 33.34, 15.38, 5.7, 3.72, 2.6);
    for (let row = 1; row < 50; row++) f.panel(bronze, u, row * .60, 5.52, .012, 16.675);
  }
  f.box(bronze, 0, 18.95, 22.57, 12.65, 2.45, .15);
  for (const u of photo.middle.centers) {
    f.panel(dark, x(u), y(720), 1.46, 1.31, 22.66);
    f.panel(glass, x(u), y(720), 1.32, 1.16, 22.68);
  }
  f.panel(signMaterial(), 0, 4.57, 7.3, 1.65, 29.7);
  for (const u of [-3.4, 3.4]) f.box(bronze, u, 1.83, 28.6, .32, 3.65, .38);
  f.box(glass, 0, 3.72, 27.15, 7.6, .26, 5.0);
  const gable = new T.CylinderGeometry(0, 3.14, 1.28, 4, 1).rotateY(Math.PI / 4);
  batch.add(glass, gable, f.at(0, 4.44, 27.28));
  for (let step = 0; step < 5; step++)
    f.box(stone, 0, .085 + step * .16, 30.4 - step * .20, 8.45, .17, 2.35 - step * .35);
}

function station(batch: DetailBatch, origin: Point, datum: number, stone: T.Material,
  glass: T.Material, dark: T.Material, outline: Building) {
  const brick = new T.MeshLambertMaterial({ color: 0x9e492d });
  const tile = new T.MeshLambertMaterial({ color: 0x94373b });
  const f = frame([10611.45, 17557.03], [10611.29, 17592.78], datum, origin, [1, 0], batch);
  batch.add(brick, shell(outline, origin, 10.25), [0, datum, 0]);
  f.box(stone, 0, 9.60, .055, 35.8, .34, .32);
  f.box(stone, 0, 10.24, .055, 35.8, .24, .46);
  for (const u of [-15.1, -11.8, -8.5, 8.5, 11.8, 15.1]) {
    glazing(f, glass, dark, u - 1.20, u + 1.20, .70, 9.35, 2, 4, .05);
    f.box(brick, u + 1.55, 4.95, .17, .74, 9.2, .34);
  }
  const top = new T.Shape();
  top.moveTo(-17.9, 0); top.lineTo(17.9, 0); top.lineTo(16.3, 1.95);
  top.lineTo(8.7, 1.95); top.lineTo(5.7, 3.28); top.lineTo(-5.7, 3.28);
  top.lineTo(-8.7, 1.95); top.lineTo(-16.3, 1.95); top.closePath();
  batch.add(tile, new T.ExtrudeGeometry(top, { depth: 12.7, bevelEnabled: false }),
    f.at(0, 10.24, -12.6), Math.PI / 2);
  const arch = new T.Shape();
  arch.moveTo(-4.5, 0); arch.lineTo(4.5, 0); arch.lineTo(4.5, 5.32);
  arch.absarc(0, 5.32, 4.5, 0, Math.PI, false); arch.closePath();
  const glazed = new T.Shape();
  glazed.moveTo(-3.68, 0); glazed.lineTo(3.68, 0); glazed.lineTo(3.68, 5.32);
  glazed.absarc(0, 5.32, 3.68, 0, Math.PI, false); glazed.closePath();
  batch.add(stone, new T.ExtrudeGeometry(arch, { depth: .45, bevelEnabled: false }), f.at(0, 4.35, 1.35), Math.PI / 2);
  batch.add(glass, new T.ShapeGeometry(glazed), f.at(0, 4.5, 1.82), Math.PI / 2);
  for (const u of [-2.42, -1.21, 0, 1.21, 2.42]) {
    const h = 5.28 + Math.sqrt(3.68 ** 2 - u ** 2);
    f.panel(stone, u, 4.50 + h / 2, .084, h, 1.84);
  }
  for (const y of [5.46, 7.05, 8.58, 10.12]) f.panel(stone, 0, y, 7.20, .08, 1.85);
  f.box(stone, 0, 4.20, 2.45, 9.0, .42, 3.9);
  for (const u of [-3.7, 3.7]) f.box(brick, u, 2.0, 3.9, .75, 3.8, .72);
  glazing(f, glass, dark, -3.35, 3.35, .51, 3.97, 6, 2, 1.85);
  for (let tread = 0; tread < 3; tread++)
    f.box(stone, 0, .08 + tread * .135, 4.28 - tread * .30, 9.2, .16, 2.32 - tread * .34);
}

function hospitalBand(f: ReturnType<typeof frame>, glass: T.Material, dark: T.Material,
  blue: T.Material, stone: T.Material, height: number) {
  const width = f.width;
  f.panel(blue, -width * .40, height / 2, width * .19, height - .38, .050);
  // The 2020 oblique frame shows the curtain wall above regular paired sashes.
  glazing(f, glass, dark, -width * .12, width * .33, height * .73, height * .95, 7, 4, .082);
  for (let floor = 0; floor < 7; floor++) {
    const y = 1.5 + floor * height * .102;
    for (let bay = 0; bay < 9; bay++) {
      const x = width * (-.245 + .078 * bay);
      f.panel(stone, x, y, 1.45, 1.66, .075);
      f.panel(glass, x, y, 1.27, 1.48, .085);
      f.panel(dark, x, y, .045, 1.48, .095);
    }
    f.panel(glass, -width * .39, y + .3, .69, 1.09, .085);
  }
}

export function southArchitecture(building: Building, datum: number, origin: Point) {
  const id = building.id;
  if (!landmarkIds.has(id)) return;
  const batch = new DetailBatch();
  const stone = new T.MeshLambertMaterial({ color: 0xc5baa0 });
  const bronze = new T.MeshLambertMaterial({ color: 0x766453 });
  const dark = new T.MeshLambertMaterial({ color: 0x232927 });
  const glass = new T.MeshStandardMaterial({ color: 0x50666b, metalness: .27, roughness: .28 });
  const gold = new T.MeshStandardMaterial({ color: 0x9b811d, metalness: .34, roughness: .3 });
  const blue = new T.MeshLambertMaterial({ color: 0x3275a2 });
  const height = building.height - building.baseHeight;
  if (id === seyatel) {
    station(batch, origin, datum, stone, glass, dark, building);
    return batch.finish(id);
  }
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
  if (rectorateParts.has(id)) {
    // Preserve the surveyed front building parts under the measured glazing.
    const trim = id === 'way/474129855' || id === 'way/474129854' ? bronze : stone;
    batch.add(trim, shell(building, origin, height), [0, datum + building.baseHeight, 0]);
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
    if (id === clinic) {
      if (span >= 38 && (nx > .55 || nz > .70)) hospitalBand(f, glass, dark, blue, stone, height);
      else if (span >= 9) for (let floor = 0; floor < 8; floor++) {
        const pairs = Math.max(2, Math.round(span / 3.7));
        for (let bay = 0; bay < pairs; bay++)
          f.panel(glass, span * ((bay + .5) / pairs - .5), height * ((floor + .65) / 9), 1.36, 1.57);
      }
      continue;
    }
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
    if (old) {
      f.box(stone, 0, height - .09, .205, span, .29, .56);
      f.box(bronze, 0, height - .33, .18, span, .13, .38);
    }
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
        if (old) {
          f.box(stone, u + pitch * .48, y, .07, .19, v + .01, .22);
          if (floor > 0) {
            f.panel(bronze, u, y - 1.22, w, .42, .083);
            for (let bar = 0; bar < 7; bar++) f.panel(stone, u + w * ((bar + .5) / 7 - .5), y - 1.22, .058, .40, .088);
          }
        }
      }
    }
  }
  return batch.finish(id);
}
