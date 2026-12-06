import * as T from 'three';
import { insideSurface, type Building, type Point } from '../world/area';
import { DetailBatch } from './district-batch';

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
  // Upper gallery below the cupola and paired operable lights in the glass.
  f.panel(dark,0,32.37,9.05,2.10,10.82);
  for(let i=-3;i<=3;i++){
    f.panel(glass,i*1.24,32.32,1.14,1.87,10.85);
    f.panel(bronze,i*1.24,31.67,1.14,.25,10.87);
  }
  for(const u of [x(310),x(433)]) for(const v of [y(568),y(607),y(647)]){
    f.panel(dark,u,v,.61,.81,10.87);
    f.panel(glass,u,v,.48,.67,10.89);
  }
  f.panel(signMaterial(), 0, 4.57, 7.3, 1.65, 29.7);
  for (const u of [-3.4, 3.4]) f.box(bronze, u, 1.83, 28.6, .32, 3.65, .38);
  f.box(glass, 0, 3.72, 27.15, 7.6, .26, 5.0);
  const gable = new T.CylinderGeometry(0, 3.14, 1.28, 4, 1).rotateY(Math.PI / 4);
  batch.add(glass, gable, f.at(0, 4.44, 27.28));
  for (let step = 0; step < 5; step++)
    f.box(stone, 0, .085 + step * .16, 30.4 - step * .20, 8.45, .17, 2.35 - step * .35);
}

// Photo 21 (990 x 660). At the entrance axis the eave and landing are
// y=257 and 511. The pairs at x=432/470, 513/547, 588/620, 659/689
// converge towards the right. End groups behind the pines are inferred.
const oldEntry: Point = [11687.08, 20364.35];
const oldNormal: Point = [.321, .94708];
const oldCourses = [[287,322], [344,379], [404,437], [459,492]] as const;

function oldEntrance(batch: DetailBatch, origin: Point, datum: number, roof: number, ground: number,
  stone: T.Material, bronze: T.Material, glass: T.Material, dark: T.Material) {
  const [x,z] = oldEntry, [nx,nz] = oldNormal;
  const width = 56.34, pitch = width / 15;
  const f = frame([x-nz*width/2,z+nx*width/2], [x+nz*width/2,z-nx*width/2], ground, origin, oldNormal, batch);
  const top = datum + roof - ground;
  const y = (pixel: number) => .44 + (511-pixel) * (top-.44) / 254;
  const tile = new T.MeshLambertMaterial({ color: 0xdfd7bd });
  // The OSM outline has a vertex precisely where the approach footway ends.
  // One continuous frontage spans both edges. The masonry overlaps the
  // existing sloped plinth without moving the terrain or the roof.
  f.panel(tile, 0, top/2, width, top, .085);
  f.panel(bronze, 0, .51, width, 1.02, .092);
  f.box(stone, 0, top-.16, .29, width+.65, .32, .86);
  f.box(dark, 0, top-.38, .20, width+.40, .10, .54);
  f.box(bronze, 0, top-.57, .135, width+.2, .18, .25);
  for (let pair=-7;pair<=7;pair++) {
    const u=pair*pitch;
    for (const [row,[head,sill]] of oldCourses.entries()) {
      if (row===3 && pair===0) continue;
      const hi=y(head), lo=y(sill), mid=(hi+lo)/2;
      for(const side of [-1,1]) {
        const center=u+side*pitch*.224, w=pitch*.312;
        f.panel(dark,center,mid,w+.12,hi-lo+.12,.105);
        f.panel(glass,center,mid,w,hi-lo,.118);
        f.panel(tile,center,hi-(hi-lo)*.23,w,.054,.135);
        f.panel(stone,center-w*.25,mid,.046,hi-lo,.136);
        f.box(tile,center,lo-.057,.19,w+.20,.095,.29);
      }
      if(row<3){
        const bandY=lo-.50;
        f.panel(bronze,u,bandY,pitch*.836,.59,.105);
        for(let j=-8;j<=8;j++) f.panel(tile,u+j*pitch*.047,bandY,.056,.59,.124);
        f.panel(tile,u,bandY,pitch*.836,.052,.128);
      }
    }
    if(pair<7) f.box(tile,u+pitch*.5,top*.494,.23,pitch*.185,top-.94,.35);
    f.box(stone,u,(top+1)/2,.147,.197,top-1.19,.14);
  }
  // Two recessed door pairs, shallow lintel, central pier, apron and handrails.
  f.box(tile,0,2.03,.235,4.22,3.29,.36);
  for(const side of [-1,1]){
    glazing(f,glass,dark,side*1.00-.76,side*1.00+.76,.46,2.93,2,1,.432);
    f.panel(stone,side,2.57,1.53,.072,.455);
    f.panel(bronze,side*2.48,1.89,.56,.75,.29);
  }
  f.box(stone,0,3.14,.56,4.54,.27,1.08);
  f.box(bronze,0,3.37,.29,4.17,.28,.24);
  f.box(dark,0,3.59,.52,4.68,.10,1.04);
  const fascia=document.createElement('canvas');
  fascia.width=768; fascia.height=64;
  const ctx=fascia.getContext('2d')!;
  ctx.fillStyle='#d3c8ae'; ctx.fillRect(0,0,768,64);
  ctx.fillStyle='#312f27'; ctx.font='bold 26px Arial'; ctx.textAlign='center';
  ctx.fillText('НОВОСИБИРСКИЙ ГОСУДАРСТВЕННЫЙ УНИВЕРСИТЕТ',384,43,750);
  const map=new T.CanvasTexture(fascia); map.colorSpace=T.SRGBColorSpace;
  f.panel(new T.MeshLambertMaterial({map}),0,3.38,4.17,.32,.431);
  for(const u of [-1.09,-.91,.91,1.09]) f.box(bronze,u,1.56,.49,.036,.42,.08);
  // The central and right-hand units are visible below the sills in photo 21.
  for(const [u,row] of [[.12,0],[.67,0],[1.85,0],[2.28,0],[2.60,0],[.81,2],[1.30,2],[2.36,2],[2.59,2]]){
    const v=y(oldCourses[row][1])-.64;
    f.box(stone,u*pitch,v,.41,.77,.48,.47);
    f.panel(bronze,u*pitch-.095,v,.40,.36,.653);
    for(let j=-2;j<=2;j++) f.panel(tile,u*pitch-.095,v+j*.063,.40,.021,.657);
  }
  for(let j=0;j<3;j++) f.box(stone,0,.074+j*.146,1.95-j*.20,10.6,.148,3.9-j*.40);
  for(const u of [-5.12,5.12]){
    f.box(dark,u,.77,1.92,.048,.054,3.18);
    for(const d of [.40,1.88,3.44]) f.box(dark,u,.447,d,.05,.66,.05);
  }
}

// The side curtain wall is carried by the outer fins (851/852). Glazing
// on the recessed tower itself would be hidden by these 3 m deep parts.
function rectorSide(f: ReturnType<typeof frame>, stone:T.Material, bronze:T.Material,
  glass:T.Material, dark:T.Material) {
  const w=f.width;
  f.box(bronze,0,17.58,.09,w,35.12,.17);
  for(const [low,high] of [[2.13,15.13],[18.46,31.32]]) {
    glazing(f,glass,dark,-w*.411,w*.411,low,high,8,7,.203);
    for(let i=-3;i<=3;i++) f.box(dark,i*w*.822/8,(low+high)/2,.243,.063,high-low,.10);
  }
  for(const u of [-.333,-.111,.111,.333]){
    f.panel(dark,w*u,16.78,1.14,1.14,.206);
    f.panel(glass,w*u,16.78,.94,.94,.216);
    f.panel(dark,w*u,32.97,.54,.76,.206);
  }
  for(const u of [-.46,.46]) f.box(stone,w*u,17.66,.185,w*.078,34.46,.19);
  f.box(stone,0,35.05,.19,w+.2,.26,.44);
  f.panel(dark,0,.62,w,1.24,.206);
}

function rectorPier(f: ReturnType<typeof frame>, sign:number, bronze:T.Material, glass:T.Material, dark:T.Material) {
  const w=f.width;
  f.panel(bronze,0,33.8,w,2.78,.05);
  for(const side of [-1,1]){
    const u=side*sign*w*.225;
    f.panel(dark,u,33.82,.72,.50,.074);
    for(const y of [30.99,28.64,26.29,23.94,21.59]) {
      f.panel(bronze,u,y,1.25,1.53,.074);
      f.panel(glass,u,y,1.05,1.31,.088);
    }
    if(side<0) for(const y of [18.28,14.93,11.59,8.23,4.88]){
      f.panel(bronze,u,y,1.23,1.59,.074);
      f.panel(glass,u,y,1.03,1.37,.088);
    }
    else glazing(f,glass,dark,u-.60,u+.60,3.15,18.83,1,8,.086);
  }
  f.panel(dark,0,.59,w,1.18,.061);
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
  batch.add(stone, new T.ExtrudeGeometry(arch, { depth: .45, bevelEnabled: false }), f.at(0, 4.35, 4.35), Math.PI / 2);
  batch.add(glass, new T.ShapeGeometry(glazed), f.at(0, 4.5, 4.82), Math.PI / 2);
  for (const u of [-2.42, -1.21, 0, 1.21, 2.42]) {
    const h = 5.28 + Math.sqrt(3.68 ** 2 - u ** 2);
    f.panel(stone, u, 4.50 + h / 2, .084, h, 4.84);
  }
  for (const y of [5.46, 7.05, 8.58, 10.12]) f.panel(stone, 0, y, 7.20, .08, 4.85);
  f.box(stone, 0, 4.20, 5.45, 9.0, .42, 3.9);
  for (const u of [-3.7, 3.7]) f.box(brick, u, 2.0, 6.2, .75, 3.8, .72);
  glazing(f, glass, dark, -3.35, 3.35, .51, 3.97, 6, 2, 4.85);
  for (let tread = 0; tread < 3; tread++)
    f.box(stone, 0, .08 + tread * .135, 6.28 - tread * .30, 9.2, .16, 2.32 - tread * .34);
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

export function southArchitecture(building: Building, datum: number, origin: Point, ground?: (x:number,z:number)=>number) {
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
    // Alternating gold and dark glazing segments as seen from above in image 19.
    for(let j=0;j<16;j++) for(let k=1;k<6;k++) {
      if((j*7+k*3)%11>3)continue;
      const sector=new T.SphereGeometry(radius+.021,4,2,j*Math.PI/8,Math.PI/8,k*.25,.25).scale(1,.86,1);
      batch.add(glass,sector,[x-origin[0],base+2.8,z-origin[1]]);
    }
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
    // The photographed gallery has exposed posts and a tricolour above the dome.
    for(let i=0;i<16;i++){
      const a=i*Math.PI/8;
      batch.box(bronze,[x-origin[0]+7.61*Math.cos(a),base+1.55,z-origin[1]+7.61*Math.sin(a)],[.18,2.22,.18],a);
    }
    for(const [i,color] of [0xffffff,0x214d9a,0xc12d37].entries()){
      const flag = new T.MeshLambertMaterial({color,side:T.DoubleSide});
      batch.add(flag,new T.PlaneGeometry(1.26,.28),[x-origin[0]-.60,base+11.64-i*.28,z-origin[1]],-.18);
    }
    return batch.finish(id);
  }
  if (rectorateParts.has(id)) {
    // Preserve the surveyed front building parts under the measured glazing.
    const trim = id === 'way/474129854' ? glass : id === 'way/474129855' ? bronze : stone;
    batch.add(trim, shell(building, origin, height), [0, datum + building.baseHeight, 0]);
    if (!['way/474129851','way/474129852','way/474129858'].includes(id)) return batch.finish(id);
  }
  else batch.add(blueDorms.has(id) ? blue : stone, shell(building, origin, height), [0, datum + building.baseHeight, 0]);
  if (id === oldMain) oldEntrance(batch,origin,datum,height,ground?.(...oldEntry) ?? datum,stone,bronze,glass,dark);
  if (id === tower) rectorFront(batch, origin, datum, stone, bronze, glass, dark);
  for (const loop of building.rings) for (let index = 1; index < loop.length; index++) {
    const a = loop[index - 1], b = loop[index];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (span < 4.4) continue;
    let nx = (b[1] - a[1]) / span, nz = (a[0] - b[0]) / span;
    if (insideSurface((a[0] + b[0]) / 2 + nx * .25, (a[1] + b[1]) / 2 + nz * .25, building)) { nx = -nx; nz = -nz; }
    const f = frame(a, b, datum + building.baseHeight, origin, [nx, nz], batch);
    const lateral = nx * towerAxes.east[1] - nz * towerAxes.east[0];
    if (rectorateParts.has(id)) {
      if (id==='way/474129858') {
        if (Math.abs(lateral)>.98 && span>5.6 && span<6.2 &&
            ((a[0]+b[0])/2-towerAxes.center[0])*.898+((a[1]+b[1])/2-towerAxes.center[1])*.44>16) {
          glazing(f,glass,dark,-span/2+.04,span/2-.04,.72,16.94,6,12,.068);
          f.panel(bronze,0,18.05,span,2.12,.071);
          f.panel(dark,0,18.23,.90,.85,.088);
        }
      } else if (span>12 && (id==='way/474129851' ? lateral>.98 : lateral<-.98)) {
        rectorSide(f,stone,bronze,glass,dark);
      }
      continue;
    }
    if (id === oldMain && nz>.93 && nx>.30 && nx<.34 && span>27 && span<29) continue;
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
      if (Math.abs(lateral)>.98 && span>5.6 && span<6.1) {
        rectorPier(f,lateral<0?1:-1,bronze,glass,dark);
        continue;
      }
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
