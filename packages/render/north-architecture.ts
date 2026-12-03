import * as T from 'three';
import { insideSurface, type Building, type Point } from '../world/area';
import { DetailBatch } from './district-batch';

const heritageHouses = new Set(['way/48119795', 'way/51871633', 'way/53454462', 'way/51993183']);
export const northUniversity = 'way/52498754';
const university = northUniversity, icePalace = 'way/48119781', pool = 'way/53145573';
const palace = 'way/48119768', school = 'way/53454472';
const sectorHomes = new Set(['way/51916582','way/51916584']);
const sectorAnnex = 'way/281553262';
const landmarkIds = new Set([university, icePalace, pool, palace, school, sectorAnnex, ...heritageHouses, ...sectorHomes]);
const color = (value: number, roughness = .82) => new T.MeshStandardMaterial({ color: value, roughness });

function footprint(building: Building, height: number) {
  const ring = (points: Point[]) => points.map(([x, z]) => new T.Vector2(x, -z));
  const shape = new T.Shape(ring(building.rings[0]));
  shape.holes = building.rings.slice(1).map(points => new T.Path(ring(points)));
  return new T.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function frontage(house: Building, a: Point, b: Point, origin: Point, base: number, batch: DetailBatch) {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let dx = (b[0] - a[0]) / w, dz = (b[1] - a[1]) / w;
  const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
  if (insideSurface(x - dz * .25, z + dx * .25, house)) { dx = -dx; dz = -dz; }
  const yaw = Math.atan2(-dz, dx);
  const at = (u: number, y: number, d: number): [number, number, number] =>
    [x - origin[0] + u * dx - d * dz, y + base, z - origin[1] + u * dz + d * dx];
  return {
    width: w, at, yaw,
    box: (m: T.Material, u: number, y: number, d: number, width: number, height: number, depth: number) =>
      batch.box(m, at(u, y, d), [width, height, depth], yaw),
    panel: (m: T.Material, u: number, y: number, d: number, width: number, height: number) =>
      batch.add(m, new T.PlaneGeometry(width, height), at(u, y, d), yaw),
  };
}

function portico(batch: DetailBatch, f: ReturnType<typeof frontage>, height: number,
  stone: T.Material, trim: T.Material, dark: T.Material, columns: number) {
  const width = f.width * .97, entablature = height * .85;
  const projection = columns === 10 ? 2.65 : 1.8;
  for (let step = 0; step < 3; step++) {
    const depth = projection + 1.42 - step * .32;
    f.box(stone, 0, step * .13 + .07, depth / 2, width + 1.1 - step * .25, .14, depth);
  }
  for (let i = 0; i < columns; i++) {
    const u = width * (.90 * i / (columns - 1) - .45);
    const shaft = entablature - .7;
    const radius = columns === 10 ? .46 : .57;
    f.box(trim, u, .49, projection, radius * 2.55, .23, radius * 2.55);
    batch.add(stone, new T.CylinderGeometry(radius * .84, radius, shaft, 10), f.at(u, .58 + shaft / 2, projection));
    f.box(trim, u, entablature - .09, projection, radius * 2.6, .37, radius * 2.55);
  }
  f.box(trim, 0, entablature + .20, projection / 2, width, .54, projection + .9);
  f.box(stone, 0, entablature + .52, projection / 2, width + .24, .15, projection + 1.1);
  const pediment = new T.Shape();
  pediment.moveTo(-width / 2, 0); pediment.lineTo(width / 2, 0);
  pediment.lineTo(0, width * .095); pediment.closePath();
  batch.add(trim, new T.ExtrudeGeometry(pediment, { depth: projection + .69, bevelEnabled: false }),
    f.at(0, entablature + .59, -.32), f.yaw);
  for (const u of [-1, 0, 1]) f.box(dark, u * 2.37, 1.64, .08, 1.67, 2.72, .16);
}

function fountain(batch: DetailBatch, f: ReturnType<typeof frontage>, ground: (x: number,z: number) => number,
  origin: Point, stone: T.Material) {
  const [x, , z] = f.at(0, 0, 11.25);
  const y = ground(x + origin[0], z + origin[1]);
  const water = color(0x628d94, .35), bronze = color(0x5e523c, .62);
  const cylinder = (m: T.Material, top: number, bottom: number, center: number, height: number, sides = 12) =>
    batch.add(m, new T.CylinderGeometry(top, bottom, height, sides), [x, y + center, z]);
  cylinder(stone, 3.6, 3.65, .29, .58);
  cylinder(water, 3.23, 3.23, .594, .018);
  cylinder(bronze, .52, 1.05, .70, .27);
  cylinder(bronze, .27, .48, 1.13, .88);
  cylinder(bronze, 1.13, .44, 1.67, .30);
  cylinder(water, .95, .95, 1.825, .022);
}

export function northArchitecture(house: Building, base: number, origin: Point,
  ground: (x: number, z: number) => number, foundationHeight = .42) {
  if (!landmarkIds.has(house.id)) return;
  const height = house.height;
  const batch = new DetailBatch();
  const isSports = house.id === icePalace || house.id === pool;
  const sectorHome = sectorHomes.has(house.id), sectorShop = house.id === sectorAnnex;
  const plaster = color(house.id === palace ? 0xd2b98e : house.id === university ? 0xb7a894 :
    house.id === school ? 0xbbc8aa : isSports ? 0x707e83 : sectorHome ? 0x969086 : 0xb9b290);
  const trim = color(isSports ? 0xc3c8c7 : 0xded3bb);
  const stone = color(isSports ? 0x596569 : 0x928477);
  const dark = color(isSports ? 0x334d56 : 0x484f4d, .48);
  const roof = color(isSports ? 0x6a7170 : 0x777976);
  const teal = sectorHome || sectorShop ? color(0x43777a) : trim;
  const balconyPanels = sectorHome ? [color(0x758b83), color(0xa6a381), color(0x818988)] : [];
  const ring = house.rings[0];
  batch.add(plaster, footprint(house, height - foundationHeight), [-origin[0], base + foundationHeight, -origin[1]]);
  batch.add(roof, footprint(house, .18), [-origin[0], base + height, -origin[1]]);

  for (let i = 0; i < ring.length - 1; i++) {
    if (Math.hypot(ring[i][0] - ring[i + 1][0], ring[i][1] - ring[i + 1][1]) < 5) continue;
    const f = frontage(house, ring[i], ring[i + 1], origin, base, batch);
    const w = f.width;
    f.box(sectorHome ? teal : stone, 0, .46, .025, w, .88, .13);
    if (sectorShop) {
      f.box(teal, 0, height - .29, .14, w, .57, .41);
      if (w > 9) f.box(dark, 0, 1.15, .04, w * .46, 1.6, .14);
      continue;
    }
    f.box(trim, 0, height - .16, .065, w + .08, .30, .23);
    if (isSports) {
      const street = house.id === icePalace ? i === 2 : i === 3;
      if (street) {
        const tiers = house.id === icePalace ? [.23,.51,.77] : [.51];
        for (const tier of tiers) {
          const h = height * tier;
          const paneHeight = tiers.length === 1 ? height * .69 : height * .158;
          f.box(dark, 0, h, .07, w - 1.2, paneHeight, .11);
          f.box(trim, 0, h + paneHeight / 2, .17, w - 1.1, .16, .18);
          const bays = Math.floor(w / 2.2);
          for (let k = 1; k < bays; k++) f.box(trim, w * (k / bays - .5), h, .15, .065, paneHeight, .078);
        }
        for (const t of [-.34, -.23, .20, .31]) f.box(dark, w * t, 1.09, .13, 2.47, 2.06, .17);
      }
      continue;
    }
    const floors = Math.max(2, house.levels ?? Math.round(height / 3.15));
    const band = (height - .72) / floors, bays = Math.max(2, Math.round(w / 3.25));
    const frontageWidth = w / bays;
    for (let row = 0; row < floors; row++) {
      const y = .46 + (row + .56) * band;
      for (let k = 0; k < bays; k++) {
        const u = (k + .5) * frontageWidth - w / 2;
        const windowWidth = Math.min(1.36, frontageWidth * .43);
        f.panel(trim, u, y, .078, windowWidth + .18, band * .63);
        f.panel(dark, u, y + .015, .087, windowWidth, band * .53);
        f.panel(trim, u, y, .098, .063, band * .51);
        if (sectorHome && w > 12 && row > 0 && k % 3 === 1) {
          const bw = Math.min(2.5, frontageWidth * .82);
          f.box(trim, u, y - .78, .44, bw, .14, .90);
          f.panel(balconyPanels[(row + k) % 3], u, y - .42, .942, bw, .59);
          f.panel(dark, u, y + .34, .948, bw, .94);
          f.box(trim, u, y + .85, .83, bw, .10, .23);
          for (const t of [-.47, -.17, .17, .47]) f.panel(trim, u + t * bw, y + .34, .96, .07, .97);
        }
        if (heritageHouses.has(house.id) && w > 16 && row > 0 && k % 3 === 1) {
          f.box(stone, u, y - .82, .48, windowWidth + .63, .13, 1.05);
          f.box(trim, u, y - .49, .95, windowWidth + .63, .52, .10);
        }
      }
    }
  }
  if (sectorHome) {
    const f = house.id === 'way/51916584'
      ? frontage(house, [2233.66,-7306.76], [2248.8,-7281.0], origin, base, batch)
      : frontage(house, [2218.64,-7423.77], [2222.04,-7417.78], origin, base, batch);
    f.box(dark, 0, 1.17, .06, 1.44, 2.2, .14);
    f.box(teal, 0, 2.27, .68, 2.38, .20, 1.45);
    for (const side of [-1, 1]) {
      f.box(stone, side * 2.2, .23, .49, 1.62, .42, .96);
      const slopedCover = new T.BoxGeometry(1.68, .07, 1.18).rotateX(.30);
      batch.add(teal, slopedCover, f.at(side * 2.2, .46, .63), f.yaw);
    }
  } else if (house.id === university) {
    const face = frontage(house, [328.08, -4095.05], [366.92, -4123.05], origin, base, batch);
    portico(batch, face, height, stone, trim, dark, 8);
  } else if (house.id === palace) {
    const face = frontage(house, [1954.23, -5106.48], [1982.47, -5134.06], origin, base, batch);
    portico(batch, face, height * 1.12, plaster, trim, dark, 10);
    fountain(batch, face, ground, origin, stone);
  } else if (house.id === school) {
    const face = frontage(house, [1923.25,-5210.75], [1881.89,-5171.58], origin, base, batch);
    face.box(stone, 0, .15, .63, 5.65, .29, 1.40);
    for (const u of [-1.25, 1.25]) face.box(dark, u, 1.35, .085, 1.86, 2.25, .17);
    face.box(trim, 0, 2.58, .63, 5.65, .30, 1.44);
  }
  return batch.finish('Northern frontage ' + house.id);
}
