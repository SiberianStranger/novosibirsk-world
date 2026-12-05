import * as T from 'three';
import { insideSurface, type Building, type Point } from '../world/area';
import { DetailBatch } from './district-batch';
import { lettering } from './metro-mesh';
import { kosmosGlazing, neptuneFins, neptuneRails, neptuneSashes, palaceArches, palaceDoors,
  palaceWindows, schoolWindows, universityArches, universityWindows, type MeasuredOpening } from './north-measurements';

const heritageHouses = new Set(['way/48119795', 'way/51871633', 'way/53454462', 'way/51993183']);
export const northUniversity = 'way/52498754';
const university = northUniversity, icePalace = 'way/48119781', pool = 'way/53145573';
const palace = 'way/48119768', school = 'way/53454472';
const cinema = 'way/48119780', church = 'way/51871646';
const sectorHomes = new Set(['way/51916582','way/51916584']);
const sectorAnnex = 'way/281553262';
const landmarkIds = new Set([university, icePalace, pool, palace, school, cinema, church, sectorAnnex, ...heritageHouses, ...sectorHomes]);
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
  const projection = isPalace ? 3.46 : 4.42;
  for (let step = 0; step < 3; step++) {
    const depth = projection + 1.42 - step * .32;
    f.box(stone, 0, step * .13 + .07, depth / 2, width + 1.1 - step * .25, .14, depth);
  }
  const capital = isPalace ? color(0xd5b27c) : color(0x55534e);
  for (let i = 0; i < columns; i++) {
    const u = width * (.94 * i / (columns - 1) - .47);
    const shaft = entablature - .7;
    const radius = isPalace ? .68 : .88;
    f.box(capital, u, .49, projection, radius * 2.55, .23, radius * 2.55);
    const cylinder = new T.CylinderGeometry(radius * .84, radius, shaft, isPalace ? 24 : 48);
    if (!isPalace) {
      const vertices = cylinder.attributes.position;
      for (let j = 0; j < vertices.count; j++) {
        const x = vertices.getX(j), z = vertices.getZ(j);
        const angle = Math.atan2(x,z);
        const inset = Math.max(0,Math.cos(16 * angle)) * .044;
        vertices.setX(j, x * (1-inset));
        vertices.setZ(j, z * (1-inset));
      }
      cylinder.computeVertexNormals();
    }
    batch.add(stone, cylinder, f.at(u, .58 + shaft / 2, projection));
    for (const [y, top, bottom, h] of [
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
    f.box(stone, 0, entablature + .63, projection + .405, width + .16, .17, .20);
    for (let u = -width / 2 + .44; u < width / 2; u += .57)
      f.box(trim, u, entablature + .57, projection + .52, .22, .15, .24);
    batch.add(capital, new T.CylinderGeometry(.71,.71,.20,16).rotateX(Math.PI / 2),
      f.at(0,entablature + .65 + rise*.40,projection + .42),f.yaw);
    for (const u of [-.36,-.24,-.12,0,.12,.24,.36])
      f.box(capital, u * width, entablature + .26, projection + .48, .42,.35,.08);
  }
}

function drawnOpenings(batch: DetailBatch, f: ReturnType<typeof frontage>, openings: readonly MeasuredOpening[],
  trim: T.Material, fill: T.Material, shape: 'rect' | 'arch' | 'door' = 'rect') {
  for (const [u, y, width, h] of openings) {
    const x = f.width * u, w = f.width * width;
    if (shape === 'arch') {
      for (const [m, aw, ah, depth] of [[trim, w + .28, h + .24, .082], [fill, w, h, .102]] as const) {
        const outline = new T.Shape();
        const radius = aw / 2;
        outline.moveTo(-radius, 0);
        outline.lineTo(radius, 0);
        outline.lineTo(radius, ah - radius);
        outline.absarc(0, ah - radius, radius, 0, Math.PI, false);
        outline.closePath();
        batch.add(m, new T.ShapeGeometry(outline, 10), f.at(x, y - ah / 2, depth), f.yaw);
      }
      f.panel(trim, x, y - .33, .117, .062, h - .67);
      for (const dy of [-.29, -.07, .15, .28]) f.panel(trim, x, y + h * dy, .119, w, .050);
      continue;
    }
    f.box(trim, x, y, .07, w + .22, h + .20, .14);
    f.panel(fill, x, y, .148, w, h);
    f.panel(trim, x, y, .158, .048, h);
    if (shape === 'rect') {
      f.panel(trim, x, y + h * .17, .158, w, .053);
      f.box(trim, x, y - h / 2 - .06, .153, w + .46, .112, .18);
    }
  }
}

function northSign(f: ReturnType<typeof frontage>, name: string, label: string,
  x: number, y: number, depth: number, width: number, height: number, background: string, ink: string) {
  f.panel(lettering(name, label, background, ink, 512), x, y, depth, width, height);
}

function neptune(f: ReturnType<typeof frontage>, trim: T.Material, glass: T.Material) {
  glass.name = 'Neptune historic curtain wall';
  const w = f.width;
  for (let i = 1; i < neptuneFins.length; i++) {
    const a = w * neptuneFins[i - 1], b = w * neptuneFins[i];
    const centre = (a + b) / 2, width = b - a;
    f.box(glass, centre, 6.14, .09, width - .22, 10.36, .17);
    for (const u of neptuneSashes) {
      f.box(trim, a + width * u, 6.14, .21, .093, 10.36, .12);
    }
    for (const y of neptuneRails) {
      f.box(trim, centre, y, .22, width - .21, .093, .10);
    }
  }
  for (const u of neptuneFins) f.box(trim, w * u, 6.83, .32, .31, 12.58, .47);
  f.box(trim, 0, 12.29, .10, w, 1.91, .23);
  northSign(f, 'Historic Neptune lettering', 'НЕПТУН', w * .23, 13.69, .24, 15.5, 1.16, '#696d69', '#f0e9d9');
}

function kosmos(batch: DetailBatch, f: ReturnType<typeof frontage>, red: T.Material,
  trim: T.Material, glass: T.Material, canopy: T.Material) {
  const w = f.width;
  f.box(red, -.06 * w, 6.42, .065, .66 * w, 5.88, .15);
  f.box(canopy, 0, 3.57, .50, w, 1.06, 1.29);
  f.box(canopy, 0, 3.01, .66, w, .12, 1.53);
  f.box(glass, -.155 * w, 1.75, .10, .69 * w, 2.73, .185);
  for (const u of kosmosGlazing) f.box(trim, w * u, 1.75, .212, .083, 2.72, .088);
  for (const u of [-.469, -.405, -.341, .012, .077, .140]) {
    const brace = new T.BoxGeometry(.065, 2.97, .075);
    batch.add(trim, brace.clone().rotateZ(.39), f.at(w * u, 1.75, .235), f.yaw);
    batch.add(trim, brace.rotateZ(-.39), f.at(w * u, 1.75, .235), f.yaw);
  }
  drawnOpenings(batch, f, [[-.069, 1.61, .081, 2.61]], canopy, glass, 'door');
  northSign(f, 'Kosmos 2020 canopy', 'ВСЕЛЕННАЯ ХОККЕЯ И СПОРТА', -.105 * w, 3.57, 1.17, .75 * w, .86,
    '#25272a', '#eeeef1');
  northSign(f, 'Kosmos historic name', 'КОСМОС', -.04 * w, 9.48, .16, .47 * w, .79, '#8f3f35', '#efeee8');
  for (const [yaw, rx, ry] of [[-.30, .40, 1.37], [.54, .26, 1.55], [1.05, .31, 1.17]]) {
    const orbit = new T.TorusGeometry(1, .026, 5, 48);
    orbit.scale(w * rx, ry, .75).rotateZ(yaw * .25);
    batch.add(trim, orbit, f.at(-.015 * w, 6.40, .177), f.yaw);
  }
  const puck = new T.CylinderGeometry(.87, .87, .18, 20).rotateX(Math.PI / 2);
  batch.add(trim, puck, f.at(.075 * w, 6.14, .23), f.yaw);
}

function universityRear(batch: DetailBatch, origin: Point, grade: number, stone: T.Material, trim: T.Material, dark: T.Material) {
  const centre = [301.2 - origin[0], -4099.1 - origin[1]];
  const axis = 3.83;
  const radius = 13.65;
  for (let i = 0; i < 6; i++) {
    const a = axis + (i - 2.5) * .417;
    const x = centre[0] + Math.cos(a) * radius, z = centre[1] + Math.sin(a) * radius;
    batch.add(stone, new T.CylinderGeometry(.66, .78, 10.45, 16), [x, grade + 5.87, z]);
    batch.add(trim, new T.CylinderGeometry(.83, .96, .48, 16), [x, grade + .58, z]);
    batch.box(trim, [x, grade + 11.30, z], [1.87, .53, 1.70], -a);
  }
  const theta = -axis - 1.13;
  for (const [r, h, y, material] of [[14.54, .49, .28, trim], [14.56, 1.27, 12.0, stone], [14.78, .34, 12.75, trim]] as const) {
    batch.add(material, new T.CylinderGeometry(r, r, h, 28, 1, false, theta, 2.26), [centre[0], grade + y, centre[1]]);
  }
  const position = (r: number, y: number, a: number): [number, number, number] =>
    [centre[0] + Math.cos(a) * r, grade + y, centre[1] + Math.sin(a) * r];
  for (const delta of [-.266, 0, .266]) {
    const a = axis + delta, yaw = Math.PI / 2 - a;
    batch.box(dark, position(12.29, 1.56, a), [1.38, 2.29, .15], yaw);
    for (const y of [4.48, 7.49]) batch.box(dark, position(12.29, y, a), [1.35, 2.04, .13], yaw);
    batch.box(dark, position(12.29, 10.24, a), [1.35, 2.72, .13], yaw);
  }
}

function churchRoof(batch: DetailBatch, origin: Point, base: number, plaster: T.Material, trim: T.Material,
  ground: (x: number, z: number) => number) {
  const copper = new T.MeshStandardMaterial({ color: 0xb1b8b9, metalness: .29, roughness: .37 });
  const gold = color(0xc79543, .28), recess = color(0x182628);
  const dome = (x: number, z: number, grade: number, radius: number, drum: number, windows: number, crown = copper) => {
    const pos = (y: number): [number, number, number] => [x - origin[0], base + grade + y, z - origin[1]];
    batch.add(plaster, new T.CylinderGeometry(radius, radius, drum, 24), pos(drum / 2));
    for (const y of [.09, drum * .83, drum - .05]) {
      batch.add(trim, new T.CylinderGeometry(radius + .12, radius + .12, .18, 24), pos(y));
    }
    for (let i = 0; i < windows; i++) {
      const a = i * Math.PI * 2 / windows, p = pos(drum * .51);
      p[0] += Math.sin(a) * (radius + .045);
      p[2] += Math.cos(a) * (radius + .045);
      batch.box(recess, p, [radius * .224, drum * .53, .13], a);
    }
    const profile = [[.80, 0], [1.04, .28], [1.12, .61], [1.02, .97], [.75, 1.25], [.42, 1.54], [.13, 1.85], [.015, 1.98]];
    batch.add(crown, new T.LatheGeometry(profile.map(([r,h]) => new T.Vector2(r * radius, h * radius)), 24), pos(drum));
    const cross = drum + 1.97 * radius;
    batch.box(gold, pos(cross + .57), [.115, 1.24, .115]);
    batch.box(gold, pos(cross + .71), [.73, .10, .10]);
  };
  dome(2829.1, -5904.8, 10.48, 3.25, 7, 8);
  for (const x of [2824.80, 2833.46]) for (const z of [-5909.08, -5900.67]) dome(x,z,9.68,1.75,4,4);
  for (const [x, z, direction] of [[2820.85, -5905.2, Math.PI / 2], [2829.28, -5912.05, 0], [2829.24, -5897.02, 0]]) {
    batch.add(copper, new T.CylinderGeometry(0, 2.72, 1.62, 4).rotateY(Math.PI / 4 + direction),
      [x - origin[0], base + 5.75, z - origin[1]]);
    dome(x, z, 6.54, .63, .84, 0, copper);
  }
  const cornice = (cx: number, cz: number, angle: number) => {
    for (const u of [-4.57, 0, 4.57]) {
      const w = u === 0 ? 5.8 : 3.95, r = w / 2;
      const outline = new T.Shape();
      outline.moveTo(-r, 0);
      outline.absarc(0, 0, r, Math.PI, 0, true);
      outline.lineTo(-r, 0);
      const [x,z] = [cx + u * Math.cos(angle), cz - u * Math.sin(angle)];
      batch.add(trim, new T.ExtrudeGeometry(outline, { depth: .33, bevelEnabled: false }),
        [x - origin[0], base + 9.25, z - origin[1]], angle);
    }
  };
  cornice(2821.03, -5904.71, -Math.PI / 2);
  cornice(2829.4, -5911.63, Math.PI);
  cornice(2829.4, -5897.76, 0);

  // The three curved altar walls continue the east face.
  for (const z of [-5908.05, -5904.33, -5900.64]) {
    const p = (y: number): [number, number, number] => [2839.85 - origin[0], base + y, z - origin[1]];
    batch.add(plaster, new T.CylinderGeometry(1.84, 1.84, 6.88, 18), p(3.47));
    batch.add(copper, new T.SphereGeometry(1.89, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1,.49,1), p(6.92));
    batch.box(recess, [2841.72 - origin[0], base + 4.01, z - origin[1]], [.135, 2.46, .57]);
  }
  // Standalone eastern belfry, visible complete in the October 2019 survey.
  const tx = 2855, tz = -5926;
  const grade = ground(tx,tz);
  const position = (y: number, x = 0, z = 0): [number,number,number] =>
    [tx - origin[0] + x, grade + y, tz - origin[1] + z];
  for (const [y,w,h] of [[.45,8.4,.9], [8.05,8.12,15.2], [17.7,7.34,4.6], [24.0,6.64,7.6], [33.1,5.2,2.5]]) {
    batch.box(plaster,position(y),[w,h,w]);
    batch.box(trim,position(y+h/2),[w+.29,.29,w+.29]);
  }
  for (const a of [0, Math.PI/2, Math.PI, -Math.PI/2]) {
    for (const [y,w,h,d] of [[12.14,1.57,4.25,4.08], [18.1,1.38,2.48,3.70], [25.0,2.04,5.85,3.36]]) {
      const outline = new T.Shape(), r = w / 2;
      outline.moveTo(-r, 0); outline.lineTo(r,0); outline.lineTo(r,h-r);
      outline.absarc(0,h-r,r,0,Math.PI,false); outline.closePath();
      batch.add(recess,new T.ShapeGeometry(outline,10),position(y-h/2,Math.sin(a)*d,Math.cos(a)*d),a);
    }
  }
  batch.add(copper,new T.CylinderGeometry(2.23,4.05,4.43,8).rotateY(Math.PI/8),position(29.58));
  batch.add(copper,new T.CylinderGeometry(.92,2.68,6.11,8).rotateY(Math.PI/8),position(37.30));
  dome(tx,tz,grade - base + 40.35,2.01,3.34,0,gold);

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
  const height = house.id === pool ? 13.18 : house.id === church ? 9.62 :
    house.id === school ? 12.72 : house.id === cinema ? 9.36 : house.height;
  const batch = new DetailBatch();
  const isSports = house.id === icePalace || house.id === pool;
  const sectorHome = sectorHomes.has(house.id), sectorShop = house.id === sectorAnnex;
  const plaster = color(house.id === palace ? 0xd2b98e : house.id === university ? 0xb7a894 :
    house.id === school ? 0xc5bc9f : house.id === cinema ? 0xa14e41 :
    house.id === church ? 0xf3f1eb : house.id === pool ? 0xb8bdb5 : isSports ? 0x707e83 : sectorHome ? 0x969086 : 0xb9b290);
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
    if ((house.id === palace && i === 0) || (house.id === pool && i === 3)) continue;
    if (house.id === university && ring[i][0] === 366.92 && ring[i + 1][0] === 328.08) continue;
    f.box(sectorHome ? teal : stone, 0, .46, .025, w, .88, .13);
    if (sectorShop) {
      f.box(teal, 0, height - .29, .14, w, .57, .41);
      if (w > 9) f.box(dark, 0, 1.15, .04, w * .46, 1.6, .14);
      continue;
    }
    f.box(trim, 0, height - .16, .065, w + .08, .30, .23);
    if (isSports) {
      const street = house.id === icePalace && i === 2;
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
    if (house.id === church) {
      if (w > 6.2) {
        f.box(trim, 0, 7.86, .09, w, .24, .22);
        drawnOpenings(batch, f, [[-.22,4.94,.104,2.68],[.22,4.94,.104,2.68]], trim, dark, 'arch');
      }
      continue;
    }
    if (house.id === cinema || house.id === school || house.id === university && i >= 10 && i <= 26) continue;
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
    drawnOpenings(batch, face, universityArches, trim, dark, 'arch');
    drawnOpenings(batch, face, universityWindows, trim, dark);
    universityRear(batch, origin, base, plaster, stone, dark);
  } else if (house.id === palace) {
    const face = frontage(house, [1954.23, -5106.48], [1982.47, -5134.06], origin, base, batch);
    portico(batch, face, height * 1.12, color(0xe0d7c6), trim, dark, 10);
    drawnOpenings(batch, face, palaceArches, color(0x98714d), color(0x334957, .25), 'arch');
    drawnOpenings(batch, face, palaceDoors, trim, color(0x542c21), 'door');
    drawnOpenings(batch, face, palaceWindows, trim, dark);
    palaceForecourt(batch, face, ground, origin);
  } else if (house.id === school) {
    const face = frontage(house, [1923.25,-5210.75], [1881.89,-5171.58], origin, base, batch);
    drawnOpenings(batch, face, schoolWindows, trim, dark);
    for (const y of [.88, 3.70, 12.39, 12.62]) face.box(trim, 0, y, .15, face.width, .155, .26);
    face.box(stone, 0, .15, .63, 5.65, .29, 1.40);
    drawnOpenings(batch, face, [[0, 1.49, .061, 2.35]], trim, dark, 'door');
    face.box(trim, 0, 2.76, .63, 5.65, .22, 1.44);
    northSign(face, 'Gymnasium 12 entry', 'ГИМНАЗИЯ № 12', 0, 3.25, .16, 4.08, .38, '#baaf94', '#41372d');
  } else if (house.id === pool) {
    neptune(frontage(house, ring[3], ring[4], origin, base, batch), trim, color(0x61767c, .34));
  } else if (house.id === cinema) {
    kosmos(batch, frontage(house, ring[5], ring[6], origin, base, batch),
      color(0xa74235), trim, color(0x34464b, .25), color(0x28292c));
  } else if (house.id === church) {
    churchRoof(batch, origin, base, plaster, trim, ground);
  }
  return batch.finish('Northern frontage ' + house.id);
}
