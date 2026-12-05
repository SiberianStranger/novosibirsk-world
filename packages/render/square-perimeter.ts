import * as T from 'three';
import polygonClipping from 'polygon-clipping';
import {bankRoofFrame} from '../world/bank-structure';
import {gosbankElevation, telecomElevation, towerPilasters, towerBalcony, towerCrown} from './centre-elevations';
import {hallElevation, universityElevation} from './centre-stone-facades';
import {cooperativeElevation} from './centre-cooperative';
import { centerFrontages, type CenterFrontage } from '../world/center-frontages';
import type { Building, Point, Square } from '../world/area';
import { DetailBatch } from './district-batch';
import { makeGlazing } from './frontage-glazing';
import { addBankRoofs, addBusinessRoof, addHipRoof, bankRoofMaterials, roofBounds } from './bank-roofs';

const labels = {
  bank: 'Gosbank', business: 'Business House', cooperative: 'Oblpotrebsoyuz',
  university: 'Building of State Institutions', cityHall: 'Prombank / City Hall', chamber: 'Lenin House',
  northResidence: 'Ordzhonikidze 27', northLink: 'Ordzhonikidze 25', southResidence: 'Deputatskaya 38',
  bulgarianTower: 'Bulgarian House corner tower and pedestrian arcade',
  bulgarianWing: 'Bulgarian House avenue wing', bulgarianCourt: 'Bulgarian House courtyard wing',
  telecom: 'Rostelecom, Ordzhonikidze 18', bankWing: 'State Bank, Lenina Street wing',
  leninaFour: 'Lenina 4', textile: 'Textile Syndicate, Lenina 6', sovetskaya: 'Sovetskaya Street continuation'
};
type Key = keyof typeof labels;
const profiles: Record<Key, CenterFrontage> = {
  ...centerFrontages,
  bulgarianTower: { id:'way/164581843', address:'Ordzhonikidze 23', stories:9, height:28.8, atticHeight:2.5,
    wall:0xd6d5c9, trim:0xeae8db, mainEdges:[[-105.07,-232.625],[-95.255,-237.505]], source:'https://nsk.novosibdom.ru/node/2186' },
  bulgarianWing: { id:'way/164581838', address:'Ordzhonikidze 23', stories:7, height:22.4, atticHeight:1.6,
    wall:0xdbd9cd, trim:0xebe9de, mainEdges:[[-149.705,-248.16],[-113.65,-235.61]], source:'https://nsk.novosibdom.ru/node/2186' },
  bulgarianCourt: { id:'way/164581840', address:'Ordzhonikidze 23', stories:6, height:19.2, atticHeight:1.6,
    wall:0xd8d8cd, trim:0xeae8db, mainEdges:[[-89.215,-253.71],[-79.355,-263.595]], source:'https://nsk.novosibdom.ru/node/2186' },
  bankWing:{id:'way/45311830',address:'Lenina 2',stories:4,height:14.1,atticHeight:.7,wall:0xa15a4e,
    trim:0xb06a5e,mainEdges:[[-96.69,-105.095]],source:'https://heritage-institute.ru/wp-content/uploads/2020/03/Петрова-Е.-С._Памятники-конструктивизма.pdf'},
  leninaFour:{id:'way/45311829',address:'Lenina 4',stories:4,height:16,atticHeight:.7,wall:0xc0b8a9,
    trim:0xd2c9b7,mainEdges:[[-136.99,-94.85]],source:'https://www.openstreetmap.org/way/45311829'},
  textile:{id:'way/45311828',address:'Lenina 6 / Sovetskaya 18',stories:4,height:14.2,atticHeight:.8,
    wall:0xb7a58d,trim:0xcbbb9f,mainEdges:[[-182.19,-84.19],[-213.54,-99.695]],
    source:'https://nsk.novosibdom.ru/node/340'},
  sovetskaya:{id:'way/29109914',address:'Sovetskaya Street',stories:4,height:12.8,atticHeight:.7,
    wall:0xac9d89,trim:0xc4b49d,mainEdges:[[-219.945,-134.09]],source:'https://www.openstreetmap.org/way/29109914'},
};
export const perimeterCoverage = (Object.keys(labels) as Key[]).map(key => ({
  id: profiles[key].id, label: labels[key], kind: 'modeled' as const, source: profiles[key].source,
  evidence: 'Public footprint and calibrated facade anchors, photographic architecture study, estimated roof and relief dimensions.',
}));

const paint = (color: number, roughness = .9) => new T.MeshStandardMaterial({ color, roughness });
function shell(rings: Point[][], depth: number) {
  const loop = (r: Point[]) => r.map(([x, z]) => new T.Vector2(x, -z));
  const shape = new T.Shape(loop(rings[0]));
  shape.holes = rings.slice(1).map(r => new T.Path(loop(r)));
  return new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function raisedCooperativeRoof(building:Building,fs:Face[],base:number,height:number,mass:DetailBatch,wall:T.Material,roof:T.Material){
  const strip=(f:Face,left:number,right:number,depth:number):Point[][]=>{
    const p=(u:number,d:number):Point=>{const [x,,z]=f.at((u-.5)*f.span,0,d);return [x,z];};
    return [[p(left,.02),p(right,.02),p(right,-depth),p(left,-depth),p(left,.02)]];
  };
  const wings=polygonClipping.union(strip(fs[0],.171,.835,19),strip(fs[1],.089,.849,19));
  for(const outline of polygonClipping.intersection(building.rings,wings)){
    mass.add(wall,shell(outline,height-base),[0,base+building.baseHeight,0]);
    mass.add(roof,shell(outline,.08),[0,height+building.baseHeight,0]);
  }
}
function faces(building: Building, spec: CenterFrontage) {
  const ring = building.rings[0];
  const sign = Math.sign(ring.slice(1).reduce((s, p, i) => s + ring[i][0] * p[1] - p[0] * ring[i][1], 0));
  const all = ring.slice(1).map(([bx, bz], i) => {
    const [ax, az] = ring[i], span = Math.hypot(bx - ax, bz - az);
    const nx = sign * (bz - az) / span, nz = sign * (ax - bx) / span;
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    return {
      span, cx, cz, yaw: Math.atan2(nx, nz),
      at: (u: number, y: number, p: number): [number, number, number] =>
        [cx + nz * u + nx * p, y + building.baseHeight, cz - nx * u + nz * p]
    };
  }).filter(f => f.span > .5);
  return spec.mainEdges.flatMap(([x, z]) => {
    const edge = all.reduce((a, b) => Math.hypot(a.cx - x, a.cz - z) < Math.hypot(b.cx - x, b.cz - z) ? a : b);
    // The legacy P1 extract clips some features along its west boundary.
    return Math.hypot(edge.cx - x, edge.cz - z) < 1 ? [edge] : [];
  });
}
type Face = ReturnType<typeof faces>[number];
const solid = (batch: DetailBatch, f: Face, mat: T.Material, u: number, y: number, p: number,
  w: number, h: number, d: number) => batch.box(mat, f.at(u, y, p), [w, h, d], f.yaw);
function panel(batch: DetailBatch, f: Face, mat: T.Material, u: number, y: number, p: number, w: number, h: number,
  crop?: readonly [number, number, number, number]) {
  const geom = new T.PlaneGeometry(w, h);
  if (crop) {
    const [x0, y0, x1, y1] = crop, uv = geom.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / 768, 1 - (y1 - uv.getY(i) * (y1 - y0)) / 256);
  }
  batch.add(mat, geom, f.at(u, y, p), f.yaw);
}
const samples = {
  bank: [122, 3, 190, 57], coop: [2, 144, 248, 187],
  cityCrest: [346, 1, 463, 40], lyre: [343, 56, 442, 114]
} as const;
const materials = (spec: CenterFrontage, photo: T.Material, glazing: ReturnType<typeof makeGlazing>, universitySign: T.Material) => ({
  wall: paint(spec.wall), trim: paint(spec.trim), glass: paint(0x58666a, .42),
  glassLight: paint(0x7d8886, .44), steel: paint(0x575c5b), frame: paint(0xc7c7bd),
  base: paint(0x817e77), roof: paint(0x747b77), photo, glazing, universitySign,
});
type Palette = ReturnType<typeof materials>;
type Work = { mass: DetailBatch; detail: DetailBatch; m: Palette; h: number; centre:(name:string)=>T.MeshStandardMaterial };

function window(w: Work, f: Face, u: number, y: number, width: number, height: number, p = .075, bars = 1) {
  panel(w.mass, f, w.m.glazing.regular[bars], u, y, p, width, height);
}

function row(w: Work, f: Face, count: number, y: number, height: number, widthFraction: number, p = .075) {
  const step = f.span / count;
  for (let i = 0; i < count; i++) window(w, f, (i + .5) * step - f.span / 2, y, step * widthFraction, height, p);
}

function business(w: Work, [front, side]: Face[]) {
  const { mass, detail, m, h } = w;
  const span = front.span, shop = span * .655;
  for (const u of [-.40, .40]) solid(mass, front, m.wall, span * u, h - .05, -1.35, span * .195, 1.9, 2.8);
  const y = h * .474, wh = h * .358;
  const pitch = shop / 5, glazedWidth = pitch * .87, pierWidth = pitch - glazedWidth;
  for (const side of [-1, 1]) {
    solid(mass, front, m.trim, 0, y + side * (wh / 2 + .275), .25, shop + .95, .55, .60);
    const outerWidth = .475 + pierWidth / 2;
    solid(mass, front, m.trim, side * ((shop + .95) / 2 - outerWidth / 2), y, .25, outerWidth, wh, .60);
  }
  for (let i = 0; i < 5; i++) {
    const u = (i - 2) * pitch;
    panel(mass, front, m.glazing.shop, u, y, .51, glazedWidth, wh);
    if (i < 4) solid(mass, front, m.trim, u + pitch / 2, y, .25, pierWidth, wh, .60);
    window(w, front, u, 1.75, pitch * .89, 3.17, .09);
  }
  row(w, front, 13, h * .832, 1.36, .66);
  for (const dir of [-1, 1]) for (const v of [.34, .56, .72]) {
    window(w, front, dir * span * .352, h * v, 1.6, 1.39);
    solid(detail, front, m.trim, dir * span * .353, h * v - .75, .35, 2.72, .12, .64);
  }
  for (const [yy, hh] of [[2.05, 3.56], [5.7, 2.25], [9.2, 1.8], [12.8, 1.85]]) row(w, side, 14, yy, hh, .69);
  // Light open roof sign frame visible in the frontal street photograph.
  for (const yy of [h + .34, h + 1.73]) solid(detail, front, m.steel, 0, yy, -1.5, span * .67, .065, .06);
  for (let i = 0; i <= 11; i++) solid(detail, front, m.steel, span * .67 * (i / 11 - .5), h + .98, -1.5, .065, 1.49, .06);
}

function cooperative(w: Work, [avenue, square, north, ...court]: Face[]) {
  cooperativeElevation(w,avenue,true);
  cooperativeElevation(w,square,false);
  for(const face of [north,...court]){
    if(!face)continue;
    const count=Math.max(2,Math.round(face.span/3.65));
    for(const y of [.17,.49,.77])row(w,face,count,w.h*y,w.h*.17,.48);
    solid(w.detail,face,w.m.base,0,.28,.04,face.span,.53,.12);
  }
}

function chamber(w: Work, [front, ...wings]: Face[]) {
  const { mass, detail, m, h } = w, width = front.span;
  const wingRoof = h - centerFrontages.chamber.atticHeight, hallDepth = 12.5;
  solid(mass, front, m.wall, 0, (h + wingRoof) / 2, -hallDepth / 2, width, h - wingRoof, hallDepth);
  solid(mass, front, m.roof, 0, h + .06, -hallDepth / 2, width, .12, hallDepth);
  const columns = 6, spacing = width * .78 / (columns - 1);
  for (const dir of [-1, 1]) {
    solid(mass, front, m.trim, dir * width * .46, h * .50, .4, width * .11, h, .85);
    solid(mass, front, m.trim, dir * width * .46, h + .26, .37, width * .12, .52, 1.0);
    mass.add(m.trim, new T.ConeGeometry(.36, 1.14, 4), front.at(dir * width * .46, h + 1.09, .40), front.yaw);
  }
  for (let i = 0; i < columns; i++) {
    const u = (i - (columns - 1) / 2) * spacing;
    mass.add(m.trim, new T.CylinderGeometry(.38, .52, 10.3, 12), front.at(u, 6, .48), front.yaw);
    for (const [yy, rr, hh] of [[.72, .61, .27], [11.16, .59, .27], [11.38, .69, .15]]) {
      detail.add(m.trim, new T.CylinderGeometry(rr, rr, hh, 12), front.at(u, yy, .48), front.yaw);
    }
    if (i < columns - 1) {
      window(w, front, u + spacing * .5, 6.35, spacing * .52, 5.71, .08);
      window(w, front, u + spacing * .5, 2.13, spacing * .51, 2.02, .08);
    }
  }
  solid(mass, front, m.trim, 0, 11.83, .54, width * .88, .77, 1.42);
  solid(mass, front, m.trim, 0, 12.70, .34, width * .88, .26, 1.12);
  for (let i = 0; i < 7; i++) {
    const u = (i - 3) * width * .088;
    window(w, front, u, 13.64, width * .050, 1.22, .12);
    const arch = new T.CircleGeometry(width * .025, 12, 0, Math.PI);
    mass.add(m.glass, arch, front.at(u, 14.23, .14), front.yaw);
  }
  const pediment = new T.Shape([new T.Vector2(-width * .44, 0), new T.Vector2(width * .44, 0),
  new T.Vector2(width * .44, .36), new T.Vector2(0, 1.94), new T.Vector2(-width * .44, .36)]);
  mass.add(m.trim, new T.ExtrudeGeometry(pediment, { depth: .84, bevelEnabled: false }), front.at(0, 15.18, -.27), front.yaw);
  panel(mass, front, m.photo, 0, 16.01, .61, 1.91, 1.13, samples.lyre);
  for (let i = 0; i < 5; i++) solid(detail, front, m.base, 0, .08 + i * .12, .74 + (4 - i) * .28, width * .89, .13, .82);
  for (const f of wings) for (const y of [3.2, 8.3]) row(w, f, 4, y, 2.65, .48);
}

function residence(w: Work, fs: Face[], floors: number, corner: boolean) {
  const { mass, detail, m, h } = w, floor = (h - .72) / floors;
  for (const [side, f] of fs.entries()) {
    if (!corner && side > 0) {
      const end = f.span < 20, bays = end ? 2 : Math.round(f.span / 3.65);
      const modules = Math.max(1, Math.round(f.span / 24));
      for (let j = 0; j < floors; j++) {
        for (let i = 0; i < bays; i++) {
          const u = ((i + .5) / bays - .5) * f.span;
          const stair = !end && Math.floor(i * modules / bays) !== Math.floor((i - 1) * modules / bays);
          if (stair && j === 0) {
            panel(mass, f, m.steel, u, 1.12, .08, 1.28, 2.2);
            solid(detail, f, m.trim, u, 2.36, .57, 1.92, .14, 1.28);
          } else {
            window(w, f, u, (j + (stair ? .20 : .53)) * floor, stair ? .88 : 1.54,
              floor * (stair ? .47 : .55));
          }
        }
      }
      solid(mass, f, m.trim, 0, h - .28, .14, f.span, .26, .40);
      continue;
    }
    const count = Math.max(3, Math.round(f.span / 3.65)), pitch = f.span / count;
    row(w, f, count, floor * .53, floor * .73, .79);
    solid(mass, f, m.trim, 0, floor + .12, .18, f.span, .27, .52);
    for (let j = 1; j < floors; j++) {
      for (let i = 0; i < count; i++) {
        const u = (i + .5) * pitch - f.span / 2, y = (j + .49) * floor;
        const balcony = corner ? i === 1 : (i % 6 === 1 || i % 6 === 4) && j < floors - 1;
        window(w, f, u, y, pitch * (balcony ? .76 : .52), floor * .57);
        if (balcony) {
          solid(mass, f, m.trim, u, y - floor * .28, .35, pitch * .91, .13, .82);
          solid(mass, f, m.wall, u, y - .46, .76, pitch * .91, .59, .10);
          for (const side of [-1, 1]) solid(detail, f, m.trim, u + side * pitch * .43, y - .46, .38, .085, .59, .72);
        }
      }
    }
    for (const yy of [h - .67, h - .16]) solid(mass, f, m.trim, 0, yy, .16, f.span, .19, .45);
    if (corner) for (const u of [-f.span * .485, f.span * .485]) solid(mass, f, m.trim, u, h * .51, .12, .36, h - .76, .36);
  }
}

function leninaWall(w: Work, fs: Face[]) {
  for(const f of fs) {
    const bays=Math.max(3,Math.round(f.span/3.6)), floor=(w.h-.6)/4;
    for(let j=0;j<4;j++) row(w,f,bays,.35+(j+.5)*floor,floor*(j===0?.68:.59),j===0?.70:.55);
    solid(w.mass,f,w.m.trim,0,w.h-.39,.13,f.span,.22,.39);
    solid(w.detail,f,w.m.base,0,.31,.05,f.span,.57,.19);
  }
}

function bulgarianHouse(w: Work, fs: Face[], tower: boolean) {
  const sage = paint(0x8f9d83), green = paint(0x4b6158), stone = paint(0xa5ada9);
  const { mass, detail, m, h } = w;
  for (const f of fs) {
    const bays = tower ? 3 : Math.max(1, Math.round(f.span / 3.6));
    const pitch = f.span / bays, floors = Math.round(h / 3.2);
    solid(mass, f, stone, 0, 2, .07, f.span, 4, .18);
    for (let i = 0; i < bays; i++) {
      const u = (i + .5) * pitch - f.span / 2;
      if (tower) solid(mass, f, sage, u, (h+4)/2, .10, pitch * .74, h-4, .24);
      const width = Math.min(pitch*.62, 2.35), arch = new T.Shape();
      arch.moveTo(-width/2,0); arch.lineTo(width/2,0); arch.lineTo(width/2,2.15);
      arch.absarc(0,2.15,width/2,0,Math.PI,false); arch.closePath();
      mass.add(m.glass,new T.ShapeGeometry(arch),f.at(u,.15,.19),f.yaw);
      solid(detail,f,m.frame,u,1.60,.24,.065,2.84,.06);
      solid(detail,f,m.frame,u,2.25,.24,width,.07,.06);
      if (!tower && f.span > 35) {
        const top = new T.Shape();
        top.moveTo(-.54,0); top.lineTo(.54,0); top.lineTo(.54,.59);
        top.absarc(0,.59,.54,0,Math.PI,false); top.closePath();
        mass.add(sage,new T.ShapeGeometry(top),f.at(u,h-1.54,.14),f.yaw);
        if (i % 7 === 3) {
          const pediment = new T.Shape();
          pediment.moveTo(-2.65,0); pediment.lineTo(2.65,0); pediment.lineTo(0,1.68); pediment.closePath();
          mass.add(m.trim,new T.ExtrudeGeometry(pediment,{depth:.48,bevelEnabled:false}),
            f.at(u,h+.05,-.8),f.yaw);
          for (const offset of [-.68,.68]) window(w,f,u+offset,h+.56,.60,.67,-.26);
        }
      }
      for (let j = 1; j < floors; j++) {
        const y = 4 + (j-.5)*(h-4)/(floors-1);
        window(w, f, u, y, Math.min(1.8, pitch*.61), 1.68, .26);
        if(tower && i===1){
          towerBalcony(w,f,u,y,pitch*.75);
        } else if (!tower && f.span > 35 && i % 7 === 3 && j < floors-1) {
          solid(mass, f, m.trim, u, y-.72, .54, pitch*.76, .86, .8);
          solid(detail, f, sage, u, y-.23, .92, pitch*.76, .09, .10);
        }
      }
    }
    solid(mass, f, m.trim, 0, h-.19, .27, f.span+.35, .38, .72);
  }
  if (!tower) return;
  towerPilasters(w,fs[0]);
  const f = fs[0], depth = 15.68;
  solid(mass, f, m.trim, 0,h+.18,-depth/2,f.span+.95,.42,depth+.85);
  const roof = new T.CylinderGeometry(4.7, 9.25, 2.8, 4).rotateY(Math.PI/4);
  mass.add(green,roof,f.at(0,h+1.75,-depth/2),f.yaw);
  towerCrown(w,fs);
  // The low arcade connects the tower to the co-operative alongside the pedestrian terrace.
  // Align a bay centre to the mapped footway 138363307 crossing of this frontage.
  const start: Point = [-97.84,-230.11], finish: Point = [-60.05,-216.68];
  const dx = finish[0]-start[0], dz = finish[1]-start[1], length = Math.hypot(dx,dz);
  const angle = Math.atan2(-dz,dx);
  const onArcade = (fraction: number, height: number, depth: number): [number, number, number] =>
    [start[0] + dx * fraction + Math.sin(angle) * depth, f.at(0, height, 0)[1],
      start[1] + dz * fraction + Math.cos(angle) * depth];
  const breaks = [0, 3.30, 9.98, 16.67, 23.36, 30.05, 36.74, length];
  const ashlar = w.centre('arcade-ashlar');
  if (ashlar.map) ashlar.map.wrapS = ashlar.map.wrapT = T.RepeatWrapping;
  for (let i=1;i<breaks.length;i++) {
    const bay = breaks[i]-breaks[i-1];
    const wall = new T.Shape(), half = bay/2, clear = half-.47, spring = 2.20;
    wall.moveTo(-half,0); wall.lineTo(-clear,0); wall.lineTo(-clear,spring);
    wall.bezierCurveTo(-clear,spring+1.42,-clear*.48,3.64,0,3.65);
    wall.bezierCurveTo(clear*.48,3.64,clear,spring+1.42,clear,spring);
    wall.lineTo(clear,0); wall.lineTo(half,0); wall.lineTo(half,4.24); wall.lineTo(-half,4.24); wall.closePath();
    const t=(breaks[i]+breaks[i-1])/(2*length);
    const geometry = new T.ExtrudeGeometry(wall,{depth:.56,curveSegments:12,bevelEnabled:false});
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
    for (let j = 0; j < uv.count; j++) {
      const u = Math.abs(n.getX(j)) > .65 ? p.getZ(j) : p.getX(j);
      const v = Math.abs(n.getY(j)) > .65 ? p.getZ(j) : p.getY(j);
      uv.setXY(j, (t * length + u) / 2.8, v / 1.9);
    }
    mass.add(ashlar, geometry, onArcade(t,0,0),angle);
  }
  const rail = paint(0x5f6669, .66), paintedPanel = paint(0xd2d0c5, .61);
  mass.box(rail,onArcade(.5,4.29,.575),[length+.10,.700,.16],angle);
  mass.box(m.trim,onArcade(.5,3.94,.36),[length+.18,.105,.70],angle);
  mass.box(m.trim,onArcade(.5,4.65,.37),[length+.16,.09,.68],angle);
  for (const [fraction, name, width] of [[.43,'arcade-clinic-letters.png',11.55],[.805,'arcade-studio-letters.png',10.85]] as const) {
    const depth = .672;
    mass.box(paintedPanel,onArcade(fraction,4.29,depth),[width,.696,.045],angle);
    const letters = w.centre(name);
    letters.alphaTest = .28;
    letters.alphaToCoverage = true;
    letters.roughness = .72;
    mass.add(letters,new T.PlaneGeometry(width,.684),onArcade(fraction,4.29,depth+.024),angle);
  }
}

const renderers: Record<Key, (w: Work, fs: Face[]) => void> = {
  bulgarianTower:(w,fs)=>bulgarianHouse(w,fs,true), bulgarianWing:(w,fs)=>bulgarianHouse(w,fs,false),
  bulgarianCourt:(w,fs)=>bulgarianHouse(w,fs,false),
  bank:gosbankElevation, business, cooperative, university:universityElevation, cityHall:hallElevation, chamber,
  northResidence: (w, fs) => residence(w, fs, 9, false), northLink: (w, fs) => residence(w, fs, 9, true),
  southResidence: (w, fs) => residence(w, fs, 7, false), telecom:telecomElevation,
  bankWing:leninaWall,leninaFour:leninaWall,textile:leninaWall,sovetskaya:leninaWall,
};

export function makeSquarePerimeter(world: Square, loader: T.TextureLoader) {
  const mapped = (Object.keys(labels) as Key[]).flatMap(key => {
    const spec = profiles[key], building = world.buildings.find(b => b.id === spec.id);
    return building ? [{ key, spec, building }] : [];
  });
  if (!mapped.length) return [];
  const map = loader.load((import.meta.env?.BASE_URL ?? './') + 'scenery/square-facades.webp');
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const photo = new T.MeshStandardMaterial({ map, roughness: .91 });
  const glazing = makeGlazing();
  const signMap = loader.load((import.meta.env?.BASE_URL ?? './') + 'scenery/university-sign.webp');
  signMap.colorSpace = T.SRGBColorSpace;
  signMap.anisotropy = 8;
  const universitySign = new T.MeshStandardMaterial({ name: 'University entrance inscription', map: signMap, roughness: .83,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const centreArt=new Map<string,T.MeshStandardMaterial>();
  const centre=(name:string)=>{
    let material=centreArt.get(name);
    if(!material){
      const file=name.includes('.')?name:name+'.jpg';
      const map=loader.load((import.meta.env?.BASE_URL??'./')+'scenery/centre/'+file);
      map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
      material=new T.MeshStandardMaterial({name:'Centre elevation: '+name,map,roughness:.86});
      centreArt.set(name,material);
    }
    return material;
  };
  return mapped.map(({ key, spec, building }) => {
    const mass = new DetailBatch(), detail = new DetailBatch(), m = materials(spec, photo, glazing, universitySign);
    const mainHeight = key === 'chamber' ? spec.height - spec.atticHeight : key==='cooperative' ? spec.height*.84 : spec.height;
    const bankFrame=key==='bank'?bankRoofFrame(building):undefined;
    if(!bankFrame)mass.add(m.wall, shell(building.rings, mainHeight), [0, building.baseHeight, 0]);
    const steelRoof = paint(bankRoofMaterials.silver,.72), redRoof = paint(bankRoofMaterials.burgundy,.72);
    const warmRoof = ['bank','bankWing','textile','sovetskaya'].includes(key);
    if(bankFrame)addBankRoofs(building,bankFrame,mass,m.wall);
    if(!bankFrame)mass.add(warmRoof ? redRoof : m.roof, shell(building.rings, .12), [0, building.baseHeight + mainHeight, 0]);
    const streetFaces = faces(building, spec);
    const minimumFaces = key === 'cooperative' ? 2 : ['northResidence','southResidence','bulgarianWing'].includes(key) ? 1 : spec.mainEdges.length;
    if (streetFaces.length >= minimumFaces) {
      renderers[key]({ mass, detail, m, h: spec.height, centre }, streetFaces);
      const f=streetFaces[0];
      if(key==='bulgarianWing' || key==='bulgarianCourt') {
        addHipRoof(mass,paint(0x506359),building,f,roofBounds(building,f),spec.height+.10,2.1);
      }
      if(key==='cooperative')raisedCooperativeRoof(building,streetFaces,mainHeight,spec.height,mass,m.wall,m.roof);
      if(key==='business') addBusinessRoof(building,f,mass,steelRoof,spec.height);
      if(['bankWing','leninaFour','textile','sovetskaya'].includes(key)) {
        const r=roofBounds(building,f);
        if(key==='textile') {
          addHipRoof(mass,redRoof,building,f,[r[0],r[1],-16.8,r[3]],spec.height+.14,1.7);
          addHipRoof(mass,redRoof,building,f,[r[0],r[1],r[2],-16.8],spec.height+.14,1.35);
        } else if(key==='bankWing') {
          const breakAt=r[0]+(r[1]-r[0])*.30;
          addHipRoof(mass,redRoof,building,f,[r[0],breakAt,r[2],r[3]],spec.height+.14,.68);
          addHipRoof(mass,redRoof,building,f,[breakAt,r[1],r[2],r[3]],spec.height+.14,1.42);
        } else addHipRoof(mass,key==='leninaFour'?steelRoof:redRoof,building,f,r,spec.height+.14,1.35);
      }
    }
    return { id: spec.id, mass: mass.finish(spec.id + ':mass'), detail: detail.finish(spec.id + ':detail') };
  });
}
