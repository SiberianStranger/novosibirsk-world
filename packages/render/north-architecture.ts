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
  const isPalace = columns === 10;
  const projection = isPalace ? 2.65 : 1.8;
  for (let step = 0; step < 3; step++) {
    const depth = projection + 1.42 - step * .32;
    f.box(stone, 0, step * .13 + .07, depth / 2, width + 1.1 - step * .25, .14, depth);
  }
  const capital = isPalace ? color(0xd5b27c) : trim;
  for (let i = 0; i < columns; i++) {
    const u = width * (.94 * i / (columns - 1) - .47);
    const shaft = entablature - .7;
    const radius = isPalace ? .50 : .57;
    f.box(capital, u, .49, projection, radius * 2.55, .23, radius * 2.55);
    batch.add(stone, new T.CylinderGeometry(radius * .84, radius, shaft, 12), f.at(u, .58 + shaft / 2, projection));
    if (isPalace) for (const [y, top, bottom, h] of [
      [entablature - .24, radius * .98, radius * .88, .16],
      [entablature - .06, radius * 1.26, radius * .92, .25],
    ]) batch.add(capital, new T.CylinderGeometry(top, bottom, h, 8), f.at(u, y, projection));
    f.box(capital, u, entablature + .055, projection, radius * 2.66, .16, radius * 2.66);
  }
  f.box(trim, 0, entablature + .28, projection / 2, width, .56, projection + .9);
  f.box(capital, 0, entablature + .57, projection / 2, width + .24, .14, projection + 1.1);
  const pediment = new T.Shape();
  const rise = width * .095;
  pediment.moveTo(-width / 2, 0); pediment.lineTo(width / 2, 0);
  pediment.lineTo(0, rise); pediment.closePath();
  batch.add(trim, new T.ExtrudeGeometry(pediment, { depth: projection + .69, bevelEnabled: false }),
    f.at(0, entablature + .60, -.32), f.yaw);
  if (isPalace) {
    const slope = Math.atan2(rise, width / 2);
    for (const side of [-1,1]) {
      const cornice = new T.BoxGeometry(Math.hypot(rise, width / 2) + .18, .21, .27).rotateZ(-side * slope);
      batch.add(capital, cornice, f.at(side * width / 4, entablature + .60 + rise / 2, projection + .43), f.yaw);
    }
    for (let u = -width / 2 + .20; u < width / 2; u += .53)
      f.box(capital, u, entablature + .44, projection + .43, .18, .14, .19);
    // Simplified medallion and balanced relief masses. Fine figures and lettering are not inferred.
    const badgeY = entablature + .6 + rise * .45;
    batch.add(capital, new T.CylinderGeometry(.84, .84, .10, 20).rotateX(Math.PI / 2),
      f.at(0, badgeY, projection + .43), f.yaw);
    batch.add(trim, new T.CylinderGeometry(.66, .66, .09, 20).rotateX(Math.PI / 2),
      f.at(0, badgeY, projection + .48), f.yaw);
    for (const side of [-1,1]) for (let i=0; i<4; i++) {
      const relief=new T.BoxGeometry(.37,.76-i*.12,.105).rotateZ(side * (i+1)*.13);
      batch.add(capital,relief,f.at(side*(1.03+i*.44),badgeY-.34-i*.10,projection+.45),f.yaw);
    }
  } else {
    for (const u of [-1, 0, 1]) f.box(dark, u * 2.37, 1.64, .08, 1.67, 2.72, .16);
  }
}

function palaceOpenings(batch: DetailBatch, f: ReturnType<typeof frontage>, trim: T.Material) {
  const frame = color(0xab8256), glazing = color(0x394f54, .32), wood = color(0x523428);
  const arch = (width: number, height: number) => {
    const shape = new T.Shape(), r = width / 2;
    shape.moveTo(-r, 0); shape.lineTo(r, 0); shape.lineTo(r, height - r);
    shape.absarc(0, height - r, r, 0, Math.PI, false); shape.closePath();
    return new T.ShapeGeometry(shape, 10);
  };
  for (const u of [-2.46, 0, 2.46]) {
    batch.add(trim, arch(1.96, 3.85), f.at(u, 4.03, .087), f.yaw);
    batch.add(glazing, arch(1.64, 3.56), f.at(u, 4.16, .104), f.yaw);
    f.panel(frame, u, 5.91, .116, .10, 3.48);
    for (const y of [4.89, 5.53, 6.19, 6.86]) f.panel(frame, u, y, .118, 1.64, .075);
    f.box(trim, u, 1.60, .10, 1.78, 2.72, .14);
    f.panel(wood, u, 1.63, .186, 1.33, 2.45);
    f.panel(frame, u, 1.58, .196, .06, 2.33);
    for (const side of [-1,1]) f.box(frame, u+side*.12, 1.45, .212, .035, .20, .055);
  }
  for (const y of [3.17, 3.40]) f.box(trim, 0, y, .22, 8.19, .15, .50);
  for (const u of [-3.85, -1.25, 1.25, 3.85]) f.box(trim, u, 1.69, .20, .34, 2.95, .29);
  // The flanking windows are paired at two levels under the colonnade.
  for (const u of [-14.2,-10.9,-7.6,7.6,10.9,14.2]) {
    for (const y of [1.72, 5.38]) {
      f.panel(trim, u, y, .077, 1.53, 1.84);
      f.panel(glazing, u, y, .093, 1.30, 1.58);
      f.panel(frame, u, y, .110, .065, 1.58);
      f.panel(frame, u, y+.24, .111, 1.30, .061);
      f.box(trim, u, y-.92, .13, 1.61, .12, .28);
    }
  }
}

function palaceForecourt(batch: DetailBatch, f: ReturnType<typeof frontage>,
  ground: (x: number,z: number) => number, origin: Point) {
  const terrainPoint = (u: number, d: number): [number,number,number] => {
    const [x, , z] = f.at(u, 0, d);
    return [x, ground(x + origin[0], z + origin[1]), z];
  };
  const paving = color(0xaaa5a0), edging = color(0x777879), water = color(0x458ba9, .24);
  const bronze = color(0x77674a, .52), waterJet = new T.MeshBasicMaterial({ color: 0xa3d3e3 });
  for (let u=-10; u<10; u+=2.5) for(let d=5;d<23;d+=2.25) {
    const vertices = [[u,d],[u+2.48,d],[u+2.48,d+2.23],[u,d+2.23]].map(([a,b]) => {
      const [x,y,z] = terrainPoint(a,b);
      return [x,y+.05,z];
    });
    const slab = new T.BufferGeometry();
    slab.setAttribute('position',new T.Float32BufferAttribute(vertices.flat(),3));
    slab.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));
    slab.setIndex([0,2,1,0,3,2]); slab.computeVertexNormals();
    batch.add(paving,slab,[0,0,0]);
  }
  const center = terrainPoint(2.1, 13.25);
  const profile = (material: T.Material, points: [number,number][], sides: number) =>
    batch.add(material,new T.LatheGeometry(points.map(([r,y])=>new T.Vector2(r,y)),sides),center);
  profile(edging,[[3.75,.025],[3.75,.50],[3.69,.57],[3.33,.57],[3.27,.49],[3.27,.16]],10);
  batch.add(water,new T.CylinderGeometry(3.30,3.30,.025,10),[center[0],center[1]+.445,center[2]]);
  profile(bronze,[[1.13,.44],[1.13,.51],[.76,.56],[.65,.67],[.70,.72],[.72,.82],[.44,.86],
    [.30,1.0],[.39,1.18],[.43,1.37],[.32,1.49],[.29,1.66],[.48,1.80],[.92,1.92],
    [1.17,2.11],[1.19,2.19],[1.13,2.22],[.93,2.19],[.86,2.07],[.33,1.98]],18);
  batch.add(water,new T.CylinderGeometry(1.10,1.10,.016,18),[center[0],center[1]+2.169,center[2]]);
  for(let i=0;i<6;i++) {
    const angle = i * Math.PI / 3, dx=Math.cos(angle), dz=Math.sin(angle);
    const points=Array.from({length:9},(_,k)=>{
      const t=k/8,r=1.12+1.05*t;
      return new T.Vector3(dx*r,2.17+.48*t-2.19*t*t,dz*r);
    });
    batch.add(waterJet,new T.TubeGeometry(new T.CatmullRomCurve3(points),8,.019,3,false),center);
  }

  const spruce = color(0x495e51), needles = color(0x5a6f5f), bark = color(0x6a5d4b);
  for(const [u,d,h,w] of [[-25.1,4.2,13.4,4.5],[-29.5,7.6,15.9,5.8],[-23.1,8.6,11.1,4.4],
    [23.8,6.3,14.2,4.6],[28.1,5.1,15.6,5.4],[24.3,10.6,10.8,4.3]]) {
    const [x,y,z]=terrainPoint(u,d);
    batch.add(bark,new T.CylinderGeometry(.15,.22,h*.66,7),[x,y+h*.33,z]);
    for(let i=0;i<5;i++) {
      const ratio=1-i*.155, height=h*(i===4?.33:.40);
      batch.add(i%2 ? needles : spruce,new T.CylinderGeometry(.025,w*ratio*.55,height,9),
        [x+Math.sin(i*2.7)*w*.05,y+h*(.42+i*.103),z+Math.cos(i*1.9)*w*.06],i*.42);
    }
  }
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
    if (house.id === palace && i === 0) continue;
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
    portico(batch, face, height * 1.12, color(0xe0d7c6), trim, dark, 10);
    palaceOpenings(batch, face, trim);
    palaceForecourt(batch, face, ground, origin);
  } else if (house.id === school) {
    const face = frontage(house, [1923.25,-5210.75], [1881.89,-5171.58], origin, base, batch);
    face.box(stone, 0, .15, .63, 5.65, .29, 1.40);
    for (const u of [-1.25, 1.25]) face.box(dark, u, 1.35, .085, 1.86, 2.25, .17);
    face.box(trim, 0, 2.58, .63, 5.65, .30, 1.44);
  }
  return batch.finish('Northern frontage ' + house.id);
}
