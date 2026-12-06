import { photoLighting } from './photo-window-lighting';
import * as T from 'three';
import { cooperativeRoof, cooperativeUpperRings } from '../world/cooperative-roof';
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
  chamber: { ...centerFrontages.chamber, wall: 0xdcd3be, trim: 0xebe3d0 },
  bulgarianTower: { id:'way/164581843', address:'Ordzhonikidze 23', stories:9, height:28.8, atticHeight:2.5,
    wall:0xd6d5c9, trim:0xeae8db, mainEdges:[[-105.07,-232.625],[-95.255,-237.505]], source:'https://nsk.novosibdom.ru/node/2186' },
  bulgarianWing: { id:'way/164581838', address:'Ordzhonikidze 23', stories:7, height:22.4, atticHeight:1.6,
    wall:0xdbd9cd, trim:0xebe9de, mainEdges:[[-149.705,-248.16],[-113.65,-235.61]], source:'https://nsk.novosibdom.ru/node/2186' },
  bulgarianCourt: { id:'way/164581840', address:'Ordzhonikidze 23', stories:6, height:19.2, atticHeight:1.6,
    wall:0xd8d8cd, trim:0xeae8db, mainEdges:[[-89.215,-253.71],[-79.355,-263.595]], source:'https://nsk.novosibdom.ru/node/2186' },
  bankWing:{id:'way/45311830',address:'Lenina 2',stories:3,height:14.1,atticHeight:.7,wall:0x994235,
    trim:0xad5547,mainEdges:[[-96.69,-105.095]],source:'https://heritage-institute.ru/wp-content/uploads/2020/03/Петрова-Е.-С._Памятники-конструктивизма.pdf'},
  leninaFour:{id:'way/45311829',address:'Lenina 4',stories:5,height:16,atticHeight:.7,wall:0xbcb5a3,
    trim:0xd6cfbe,mainEdges:[[-136.99,-94.85]],source:'https://commons.wikimedia.org/wiki/File:Lenin_Street,_Novosibirsk_11.jpg'},
  textile:{id:'way/45311828',address:'Lenina 6 / Sovetskaya 18',stories:4,height:14.2,atticHeight:.8,
    wall:0x575a54,trim:0xdad7ce,mainEdges:[[-182.19,-84.19],[-213.54,-99.695],[-208.15,-90.50]],
    source:'https://nsk.novosibdom.ru/node/340'},
  sovetskaya:{id:'way/29109914',address:'Sovetskaya Street',stories:4,height:12.8,atticHeight:.7,
    wall:0x5c5f59,trim:0xd7d4cb,mainEdges:[[-219.945,-134.09]],source:'https://commons.wikimedia.org/wiki/File:Улица_Советская,_Новосибирск_3.jpg'},
};
export const perimeterCoverage = (Object.keys(labels) as Key[]).map(key => ({
  id: profiles[key].id, label: labels[key], kind: 'modeled' as const, source: profiles[key].source,
  evidence: 'Public footprint and calibrated facade anchors, photographic architecture study, estimated roof and relief dimensions.',
}));

type PaintFn = (color: number, roughness?: number) => T.MeshStandardMaterial;
function makePainter(): PaintFn {
  const cache = new Map<string, T.MeshStandardMaterial>();
  return (color: number, roughness = .9) => {
    const key = `${color}:${roughness}`;
    let mat = cache.get(key);
    if (!mat) {
      mat = new T.MeshStandardMaterial({ color, roughness });
      cache.set(key, mat);
    }
    return mat;
  };
}
function shell(rings: Point[][], depth: number) {
  const loop = (r: Point[]) => r.map(([x, z]) => new T.Vector2(x, -z));
  const shape = new T.Shape(loop(rings[0]));
  shape.holes = rings.slice(1).map(r => new T.Path(loop(r)));
  return new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function raisedCooperativeRoof(building:Building,base:number,height:number,mass:DetailBatch,wall:T.Material,roof:T.Material){
  for(const outline of cooperativeUpperRings(building)){
    mass.add(wall,shell(outline,height-base),[0,base+building.baseHeight,0]);
    mass.add(roof,shell(outline,cooperativeRoof.upperSlab),[0,height+building.baseHeight,0]);
  }
}
function allBuildingEdges(building: Building) {
  const ring = building.rings[0];
  const sign = Math.sign(ring.slice(1).reduce((s, p, i) => s + ring[i][0] * p[1] - p[0] * ring[i][1], 0));
  return ring.slice(1).map(([bx, bz], i) => {
    const [ax, az] = ring[i], span = Math.hypot(bx - ax, bz - az);
    const nx = sign * (bz - az) / span, nz = sign * (ax - bx) / span;
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    return {
      span, cx, cz, yaw: Math.atan2(nx, nz),
      at: (u: number, y: number, p: number): [number, number, number] =>
        [cx + nz * u + nx * p, y + building.baseHeight, cz - nx * u + nz * p]
    };
  }).filter(f => f.span > .5);
}
function faces(building: Building, spec: CenterFrontage) {
  const all = allBuildingEdges(building);
  return spec.mainEdges.flatMap(([x, z]) => {
    const edge = all.reduce((a, b) => Math.hypot(a.cx - x, a.cz - z) < Math.hypot(b.cx - x, b.cz - z) ? a : b);
    // The legacy P1 extract clips some features along its west boundary.
    return Math.hypot(edge.cx - x, edge.cz - z) < 1 ? [edge] : [];
  });
}
function extraFaces(building: Building, primary: Face[], minSpan = 8.0) {
  return allBuildingEdges(building).filter(edge => edge.span >= minSpan &&
    !primary.some(p => Math.hypot(p.cx - edge.cx, p.cz - edge.cz) < .35));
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
const materials = (spec: CenterFrontage, paint: PaintFn, photo: T.Material, glazing: ReturnType<typeof makeGlazing>, universitySign: T.Material) => ({
  wall: paint(spec.wall), trim: paint(spec.trim), glass: paint(0x58666a, .42),
  glassLight: paint(0x7d8886, .44), steel: paint(0x575c5b), frame: paint(0xc7c7bd),
  base: paint(0x817e77), roof: paint(0x747b77), photo, glazing, universitySign,
});
type Palette = ReturnType<typeof materials>;
type Work = { mass: DetailBatch; detail: DetailBatch; m: Palette; h: number; centre:(name:string)=>T.MeshStandardMaterial; paint: PaintFn };

function window(w: Work, f: Face, u: number, y: number, width: number, height: number, p = .075, bars = 1) {
  panel(w.mass, f, w.m.glazing.regular[bars], u, y, p, width, height);
}

function row(w: Work, f: Face, count: number, y: number, height: number, widthFraction: number, p = .075) {
  const step = f.span / count;
  for (let i = 0; i < count; i++) window(w, f, (i + .5) * step - f.span / 2, y, step * widthFraction, height, p);
}

function business(w: Work, [front, side, ...wings]: Face[]) {
  const { mass, detail, m, h, paint } = w;
  const darkFascia = paint(0x4c4e50, .82), bronzeDoor = paint(0x423833, .64);
  const span = front.span, shop = span * .655;
  // Corner constructivist staircase risalits rising 1.85 m above main parapet (2016–2018 refs 61..65).
  for (const dir of [-1, 1]) {
    const ru = dir * span * .40, rw = span * .195;
    solid(mass, front, m.wall, ru, h + .02, -1.35, rw, 1.96, 2.8);
    solid(detail, front, m.trim, ru, h + .98, -1.35, rw + .16, .14, 2.94);
    for (const s of [-1, 0, 1]) {
      window(w, front, ru + s * 1.16, h - .28, .66, .92, .08, 0);
    }
  }
  const y = h * .474, wh = h * .358;
  const pitch = shop / 5, glazedWidth = pitch * .87, pierWidth = pitch - glazedWidth;
  for (const sideDir of [-1, 1]) {
    solid(mass, front, m.trim, 0, y + sideDir * (wh / 2 + .275), .25, shop + .95, .55, .60);
    const outerWidth = .475 + pierWidth / 2;
    solid(mass, front, m.trim, sideDir * ((shop + .95) / 2 - outerWidth / 2), y, .25, outerWidth, wh, .60);
  }
  // Open steel pipe balustrades atop the ground gallery (y ~ 3.92) and central 5-bay risalit (y ~ 11.45),
  // kept completely clear of the 5 shopfront glazing panes (y = 4.84..10.71).
  for (const [ry, rw] of [[3.98, shop + 4.4], [y + wh / 2 + .78, shop + .82]] as const) {
    solid(detail, front, m.steel, 0, ry, .52, rw, .045, .045);
    solid(detail, front, m.steel, 0, ry - .22, .52, rw, .035, .035);
    const posts = Math.max(6, Math.round(rw / 2.2));
    for (let i = 0; i <= posts; i++) {
      solid(detail, front, m.steel, (i / posts - .5) * rw, ry - .19, .52, .04, .42, .04);
    }
  }
  for (let i = 0; i < 5; i++) {
    const u = (i - 2) * pitch;
    panel(mass, front, m.glazing.shop, u, y, .51, glazedWidth, wh);
    if (i < 4) solid(mass, front, m.trim, u + pitch / 2, y, .25, pierWidth, wh, .60);
    window(w, front, u, 1.75, pitch * .89, 3.17, .09);
  }
  // Outer ground entrance bays flanking the 5 shop bays.
  for (const dir of [-1, 1]) {
    const eu = dir * (shop / 2 + 2.35);
    solid(mass, front, m.trim, eu, 1.92, .22, 3.6, 3.84, .48);
    panel(mass, front, bronzeDoor, eu, 1.62, .47, 2.35, 3.05);
  }
  row(w, front, 13, h * .832, 1.36, .66);
  for (const dir of [-1, 1]) for (const v of [.34, .56, .72]) {
    window(w, front, dir * span * .352, h * v, 1.6, 1.39);
    solid(detail, front, m.trim, dir * span * .353, h * v - .75, .35, 2.72, .12, .64);
  }
  // Lenina Street (side) and Pervomaisky Square (wings) constructivist elevations.
  for (const wf of [side, ...wings]) {
    if (!wf) continue;
    const bays = Math.max(4, Math.round(wf.span / 3.45)), step = wf.span / bays;
    solid(detail, wf, darkFascia, 0, 1.98, .08, wf.span, 3.96, .18);
    solid(detail, wf, m.trim, 0, 4.08, .16, wf.span, .24, .36);
    solid(detail, wf, m.trim, 0, h - .22, .16, wf.span, .28, .42);
    for (let i = 0; i <= bays; i++) {
      solid(detail, wf, m.trim, (i - bays / 2) * step, 9.6, .10, .38, h - 4.4, .22);
      if (i < bays) {
        const u = (i + .5 - bays / 2) * step;
        window(w, wf, u, 1.95, step * .72, 2.85, .18, 2);
        for (const [yy, hh] of [[5.85, 2.25], [9.35, 1.85], [12.85, 1.82]]) {
          window(w, wf, u, yy, step * .66, hh, .09, 2);
        }
      }
    }
  }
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
  const { mass, detail, m, h, paint } = w, width = front.span;
  const oakDoor = paint(0x5a3e2b, .68), bronze = paint(0x7c643e, .52), grille = paint(0x6d706c, .65);
  const wingRoof = h - centerFrontages.chamber.atticHeight, hallDepth = 12.5;
  solid(mass, front, m.wall, 0, (h + wingRoof) / 2, -hallDepth / 2, width, h - wingRoof, hallDepth);
  solid(mass, front, m.roof, 0, h + .06, -hallDepth / 2, width, .12, hallDepth);
  const columns = 6, spacing = width * .78 / (columns - 1);
  // Corner pylons + 4 stepped obelisk finials on front and rear upper-hall corners (10_Дом Ленина.jpg).
  for (const dir of [-1, 1]) {
    solid(mass, front, m.trim, dir * width * .46, h * .50, .4, width * .11, h, .85);
    for (const pz of [.40, -hallDepth + .55]) {
      solid(mass, front, m.trim, dir * width * .46, h + .26, pz, width * .11, .52, .96);
      solid(detail, front, m.trim, dir * width * .46, h + .62, pz, .76, .22, .76);
      mass.add(m.trim, new T.ConeGeometry(.34, 1.18, 4), front.at(dir * width * .46, h + 1.32, pz), front.yaw + Math.PI / 4);
    }
    // Side roof balustrade connecting front and rear corner obelisks on the raised concert hall.
    solid(detail, front, m.trim, dir * width * .46, h + .14, -hallDepth / 2 + .48, .28, .12, hallDepth - 1.9);
    solid(detail, front, m.trim, dir * width * .46, h + .66, -hallDepth / 2 + .48, .32, .11, hallDepth - 1.9);
    for (let k = -3; k <= 3; k++) {
      solid(detail, front, m.trim, dir * width * .46, h + .40, -hallDepth / 2 + .48 + k * 1.35, .14, .42, .14);
    }
  }
  for (let i = 0; i < columns; i++) {
    const u = (i - (columns - 1) / 2) * spacing;
    mass.add(m.trim, new T.CylinderGeometry(.38, .52, 10.3, 12), front.at(u, 6, .48), front.yaw);
    for (const [yy, rr, hh] of [[.72, .61, .27], [11.16, .59, .27], [11.38, .69, .15]]) {
      detail.add(m.trim, new T.CylinderGeometry(rr, rr, hh, 12), front.at(u, yy, .48), front.yaw);
    }
    if (i < columns - 1) {
      const bu = u + spacing * .5;
      window(w, front, bu, 6.35, spacing * .52, 5.71, .08, 2);
      if (i === 2) {
        // Central carved oak double portal with glazed transom.
        solid(detail, front, m.trim, bu, 2.24, .10, spacing * .60, 2.96, .18);
        panel(mass, front, oakDoor, bu, 1.92, .20, spacing * .50, 2.28);
        window(w, front, bu, 3.38, spacing * .50, .54, .20, 2);
      } else {
        window(w, front, bu, 2.13, spacing * .51, 2.02, .08, 2);
        // Geometric iron security grilles on ground portico windows (phil.jpg).
        for (const gx of [-.32, 0, .32]) solid(detail, front, grille, bu + gx * spacing * .5, 2.13, .13, .035, 1.96, .03);
        for (const gy of [-.55, 0, .55]) solid(detail, front, grille, bu, 2.13 + gy, .13, spacing * .49, .035, .03);
      }
    }
  }
  solid(mass, front, m.trim, 0, 11.83, .54, width * .88, .77, 1.42);
  solid(mass, front, m.trim, 0, 12.70, .34, width * .88, .26, 1.12);
  // Continuous open stone vertical-baluster balustrade across the portico cornice (10_Дом Ленина.jpg).
  const balW = width * .80;
  solid(detail, front, m.trim, 0, 12.88, .78, balW, .11, .26);
  solid(detail, front, m.trim, 0, 13.46, .78, balW, .11, .30);
  const balCount = 26;
  for (let i = 0; i <= balCount; i++) {
    const bu = (i / balCount - .5) * (balW - .4);
    const post = i % 5 === 0;
    solid(detail, front, m.trim, bu, 13.17, .78, post ? .28 : .11, .48, post ? .28 : .12);
  }
  // 7 arched attic windows with raised cream archivolts, impost band, and keystones.
  solid(detail, front, m.trim, 0, 14.22, .11, width * .64, .10, .18);
  for (let i = 0; i < 7; i++) {
    const u = (i - 3) * width * .088, rw = width * .050;
    solid(detail, front, m.trim, u, 13.64, .09, rw + .22, 1.24, .14);
    window(w, front, u, 13.64, rw, 1.22, .17, 1);
    const archRing = new T.RingGeometry(rw * .48, rw * .48 + .12, 12, 1, 0, Math.PI);
    detail.add(m.trim, archRing, front.at(u, 14.23, .17), front.yaw);
    const arch = new T.CircleGeometry(rw * .5, 12, 0, Math.PI);
    mass.add(m.glass, arch, front.at(u, 14.23, .16), front.yaw);
    solid(detail, front, m.trim, u, 14.84, .19, .16, .22, .16);
  }
  // Bronze-toned frieze bar «КАМЕРНЫЙ ЗАЛ ФИЛАРМОНИИ» centered below pediment (no post-2022 banners).
  solid(detail, front, bronze, 0, 14.96, .20, width * .46, .20, .08);
  const pediment = new T.Shape([new T.Vector2(-width * .44, 0), new T.Vector2(width * .44, 0),
  new T.Vector2(width * .44, .36), new T.Vector2(0, 1.94), new T.Vector2(-width * .44, .36)]);
  mass.add(m.trim, new T.ExtrudeGeometry(pediment, { depth: .84, bevelEnabled: false }), front.at(0, 15.18, -.27), front.yaw);
  panel(mass, front, m.photo, 0, 16.01, .61, 1.91, 1.13, samples.lyre);
  // 7 granite entrance steps with flanking stone cheek blocks.
  for (let i = 0; i < 7; i++) solid(detail, front, m.base, 0, .06 + i * .10, .66 + (6 - i) * .26, width * .86, .12, .62);
  for (const dir of [-1, 1]) solid(detail, front, m.base, dir * width * .44, .44, 1.48, .56, .88, 2.26);
  // 3-storey pilastered side & rear wings with entablature cornice and paneled parapet (10_Дом Ленина.jpg).
  for (const f of wings) {
    const bays = Math.max(3, Math.round(f.span / 4.6)), step = f.span / bays;
    solid(detail, f, m.base, 0, .42, .08, f.span, .84, .20);
    solid(mass, f, m.trim, 0, wingRoof - 1.18, .18, f.span + .20, .30, .46);
    solid(mass, f, m.trim, 0, wingRoof - .14, .18, f.span + .24, .24, .48);
    for (let i = 0; i <= bays; i++) {
      solid(mass, f, m.trim, (i - bays / 2) * step, (wingRoof - 1.2) * .52, .12, .54, wingRoof - 2.1, .28);
      if (i < bays) {
        const bu = (i + .5 - bays / 2) * step;
        for (const [yy, hh] of [[2.35, 2.18], [5.75, 2.28], [9.15, 2.18]]) {
          window(w, f, bu, yy, Math.min(1.68, step * .46), hh, .09, 2);
        }
        solid(detail, f, m.trim, bu, wingRoof - .66, .08, step * .68, .52, .14);
      }
    }
  }
}

function residence(w: Work, fs: Face[], floors: number, mode: 'ordzh27' | 'ordzh25' | 'dep38') {
  const { mass, detail, m, h, paint } = w, floor = (h - .72) / floors;
  const podium = paint(0x636260, .84), shopGlass = paint(0x3f4c52, .34);
  const fascia = paint(0xd8d2c4, .76), coolTower = paint(0xb4b6b8, .86);
  for (const [side, f] of fs.entries()) {
    const isMain = side === 0 || (mode === 'ordzh25' && side === 1);
    if (!isMain) {
      const end = f.span < 20, bays = end ? 3 : Math.max(4, Math.round(f.span / 3.8));
      const modules = Math.max(1, Math.round(f.span / 20));
      solid(detail, f, podium, 0, floor * .52, .06, f.span, floor * 1.04, .16);
      for (let j = 0; j < floors; j++) {
        for (let i = 0; i < bays; i++) {
          const u = ((i + .5) / bays - .5) * f.span;
          const stair = !end && Math.floor(i * modules / bays) !== Math.floor((i - 1) * modules / bays);
          if (stair && j === 0) {
            panel(mass, f, m.steel, u, 1.18, .16, 1.32, 2.28);
            solid(detail, f, m.trim, u, 2.44, .57, 1.98, .15, 1.28);
          } else {
            window(w, f, u, (j + (stair ? .22 : .53)) * floor, stair ? .92 : 1.48,
              floor * (stair ? .48 : .55), .16);
          }
        }
      }
      solid(mass, f, m.trim, 0, h - .24, .16, f.span, .28, .44);
      continue;
    }
    const pitchTarget = mode === 'ordzh27' ? 3.82 : mode === 'dep38' ? 3.75 : 3.35;
    const count = Math.max(4, Math.round(f.span / pitchTarget)), pitch = f.span / count;
    // Ground-floor dark stone pilastered commercial podium (89_Ordzhonikidze, 94_Deputatskaya).
    const podiumH = floor * 1.12;
    solid(mass, f, podium, 0, podiumH * .5, .09, f.span, podiumH, .22);
    solid(detail, f, m.trim, 0, podiumH + .12, .20, f.span + .16, .26, .52);
    // Belt course above 2nd floor on Ordzhonikidze 27/25 and Deputatskaya 38.
    solid(detail, f, m.trim, 0, floor * 2.08, .15, f.span + .12, .20, .38);

    // Deputatskaya 38 east ~20 m cool light-grey 7F section (PastVu 2404804 & 2022 photo 32).
    const eastSplitIdx = mode === 'dep38' ? count - 5 : count;
    if (mode === 'dep38' && count >= 18) {
      const eastW = 5 * pitch, eastU = f.span / 2 - eastW / 2;
      solid(mass, f, coolTower, eastU, (h + podiumH) / 2, .05, eastW, h - podiumH, .12);
    }

    for (let i = 0; i < count; i++) {
      const u = (i + .5) * pitch - f.span / 2;
      // Ground shopfront glazing, piers, and discrete fascia lintel.
      solid(detail, f, podium, u - pitch / 2, podiumH * .5, .16, .46, podiumH, .32);
      const isArchway = (mode === 'dep38' && i === count - 6) || (mode === 'ordzh25' && side === 1 && i === count - 1);
      if (isArchway) {
        solid(mass, f, paint(0x2a2c2e, .92), u, 1.85, .14, pitch * .82, 3.70, .24);
      } else {
        panel(mass, f, shopGlass, u, podiumH * .43, .22, pitch * .76, podiumH * .68);
        if (i % 3 === 1) solid(detail, f, fascia, u, podiumH * .85, .25, pitch * 2.4, .44, .12);
      }
      const stairCol = mode === 'ordzh27' ? (i === 3 || i === 8 || i === 13 || i === 18 || i === 23)
        : mode === 'dep38' ? (i === eastSplitIdx + 2) : false;
      const balconyCol = mode === 'ordzh27' ? (i % 3 === 1 && !stairCol)
        : mode === 'ordzh25' ? (i === 1 || i === count - 2)
        : (i < eastSplitIdx ? (i % 4 === 1 || i % 4 === 3) : (i === count - 1));

      if (mode === 'dep38' && i < eastSplitIdx && i % 2 === 0 && i > 0) {
        // Subtle vertical pilaster strips dividing paired window bays on Deputatskaya 38 west section.
        solid(detail, f, m.trim, u - pitch / 2, (h + podiumH * 2) / 2, .08, .28, h - podiumH * 2 - .8, .18);
      }

      for (let j = 1; j < floors; j++) {
        const isTopFrieze = mode === 'dep38' && j === floors - 1 && i < eastSplitIdx;
        const y = (j + .52) * floor;
        const hasBalcony = balconyCol && j >= 2 && j < floors - 1;
        const winW = stairCol ? pitch * .44 : pitch * (hasBalcony ? .68 : .50);
        const winH = floor * (isTopFrieze ? .44 : stairCol ? .72 : .57);
        window(w, f, u, stairCol ? y - floor * .14 : y, winW, winH, .14, hasBalcony ? 2 : 1);
        if (hasBalcony) {
          solid(mass, f, m.trim, u, y - floor * .29, .42, pitch * .88, .13, .86);
          solid(mass, f, m.wall, u, y - .46, .82, pitch * .88, .58, .09);
          solid(detail, f, m.steel, u, y - .12, .82, pitch * .88, .06, .08);
          for (const s of [-1, 1]) solid(detail, f, m.trim, u + s * pitch * .41, y - .46, .44, .085, .58, .76);
        }
      }
      if (mode === 'dep38' && i === eastSplitIdx + 2) {
        // Rounded-arch crown on the east stairwell strip of Deputatskaya 38.
        const arch = new T.CircleGeometry(pitch * .24, 10, 0, Math.PI);
        mass.add(m.glass, arch, f.at(u, h - 1.15, .15), f.yaw);
      }
    }
    for (const yy of [h - .68, h - .16]) solid(mass, f, m.trim, 0, yy, .18, f.span + .20, .20, .52);
  }
}

function leninaBankWing(w: Work, fs: Face[]) {
  const { mass, detail, m, h, paint } = w;
  const socle = paint(0x56524e, .88), downspout = paint(0x4b4744, .65);
  for (const f of fs) {
    const bays = Math.max(3, Math.round(f.span / 4.15)), step = f.span / bays;
    const floor = (h - 1.1) / 3;
    solid(detail, f, socle, 0, .48, .07, f.span, .96, .18);
    solid(mass, f, m.trim, 0, h - .32, .16, f.span + .12, .28, .44);
    for (let i = 0; i <= bays; i++) {
      const pu = (i - bays / 2) * step;
      solid(detail, f, m.trim, pu, h * .50, .06, .34, h - 1.3, .14);
      if (i % 4 === 0) solid(detail, f, downspout, pu + .20, h * .48, .13, .06, h - .6, .06);
      if (i < bays) {
        const u = (i + .5 - bays / 2) * step;
        const isStairSlot = f.span > 25 && i === bays - 1;
        if (isStairSlot) {
          // Full-height vertical multi-pane stairwell glazing slot near east Gosbank junction (48_Lenin Street 11.jpg).
          window(w, f, u, h * .54, step * .52, h * .68, .09, 2);
          panel(mass, f, socle, u, 1.35, .12, 1.38, 2.40);
        } else {
          for (let j = 0; j < 3; j++) {
            const y = 1.05 + (j + .5) * floor;
            window(w, f, u, y, step * .56, floor * .58, .09, 2);
            solid(detail, f, m.trim, u, y - floor * .31, .12, step * .62, .10, .20);
          }
        }
      }
    }
  }
}

function leninaFourElevation(w: Work, fs: Face[]) {
  const { mass, detail, m, h, paint } = w;
  const rusticated = paint(0x6b6f72, .86), belt = paint(0xdad6c8, .78), canopy = paint(0xc6c9cc, .62);
  const shopFrame = paint(0x2e3236, .68), roofMetal = paint(bankRoofMaterials.silver, .72);
  for (const f of fs) {
    const bays = Math.max(3, Math.round(f.span / 3.45)), step = f.span / bays;
    const baseH = 6.55, upperFloor = (h - baseH - .55) / 3;
    // 2-storey dark-grey horizontally rusticated stone base + projecting white stone belt cornice (48_Lenin Street 11.jpg).
    solid(mass, f, rusticated, 0, baseH * .5, .08, f.span, baseH, .18);
    for (const ry of [1.15, 2.25, 3.35, 4.55, 5.65]) {
      solid(detail, f, paint(0x585c5f, .9), 0, ry, .17, f.span, .05, .04);
    }
    solid(mass, f, belt, 0, baseH + .16, .22, f.span + .24, .32, .56);
    solid(mass, f, belt, 0, h - .24, .20, f.span + .24, .30, .52);
    for (let i = 0; i < bays; i++) {
      const u = (i + .5 - bays / 2) * step;
      // Ground shopfront portals & projecting retail entrance canopies (44..47_Lenin Street).
      panel(mass, f, shopFrame, u, 1.62, .20, step * .68, 2.85);
      window(w, f, u, 1.72, step * .58, 2.45, .22, 2);
      if (f.span > 25 && (i === 2 || i === 7)) {
        solid(detail, f, canopy, u, 3.24, .68, step * 1.18, .28, 1.18);
      }
      // 2nd-floor tall windows inside rusticated base.
      window(w, f, u, 4.92, step * .54, 2.05, .20, 2);
      // 3rd–5th floor warm grey-olive stucco windows with white sills.
      for (let j = 0; j < 3; j++) {
        const y = baseH + .36 + (j + .5) * upperFloor;
        window(w, f, u, y, step * .52, upperFloor * .58, .09, 2);
        solid(detail, f, belt, u, y - upperFloor * .31, .13, step * .58, .09, .22);
      }
    }
    // 2 arched/curved roof dormers facing Lenina Street (dossier 2.5, bank2.jpg).
    if (f.span > 25) {
      for (const du of [-f.span * .22, f.span * .22]) {
        solid(mass, f, belt, du, h + .62, -.95, 2.15, .96, 1.35);
        mass.add(roofMetal, new T.CylinderGeometry(1.12, 1.12, 1.42, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2),
          f.at(du, h + 1.10, -.95), f.yaw);
        window(w, f, du, h + .62, 1.18, .68, -.26, 1);
      }
    }
  }
}

function textileElevation(w: Work, fs: Face[]) {
  const { mass, detail, m, h, paint } = w;
  const darkBase = paint(0x3a3d3b, .86), shopGlass = paint(0x465459, .36);
  for (const f of fs) {
    // Bevelled corner stairwell bay (~4–9 m) vs Lenina (4F) vs Sovetskaya (3F tall constructivist).
    if (f.span < 11) {
      solid(detail, f, darkBase, 0, 1.85, .08, f.span, 3.70, .18);
      window(w, f, 0, h * .58, Math.min(2.4, f.span * .58), h * .56, .12, 2);
      solid(mass, f, m.trim, 0, h + .32, -.45, f.span * .88, .85, 1.2);
      continue;
    }
    const isSovetskaya = Math.abs(Math.cos(f.yaw)) < .55;
    const floors = isSovetskaya ? 3 : 4;
    const bays = Math.max(4, Math.round(f.span / 3.55)), step = f.span / bays;
    const baseH = 3.65, upperFloor = (h - baseH - .48) / (floors - 1);
    solid(mass, f, darkBase, 0, baseH * .5, .07, f.span, baseH, .16);
    solid(detail, f, m.trim, 0, baseH + .08, .15, f.span + .14, .18, .36);
    solid(mass, f, m.trim, 0, h - .22, .18, f.span + .20, .28, .48);
    for (let i = 0; i < bays; i++) {
      const u = (i + .5 - bays / 2) * step;
      panel(mass, f, shopGlass, u, 1.68, .17, step * .68, 2.56);
      solid(detail, f, darkBase, u - step / 2, baseH * .5, .13, .38, baseH, .24);
      const hasBalcony = isSovetskaya && (i === 2 || i === bays - 3);
      for (let j = 0; j < floors - 1; j++) {
        const y = baseH + .24 + (j + .5) * upperFloor;
        const ww = step * .52, wh = upperFloor * .60;
        // Crisp white Constructivist window architrave surrounds (104_Улица Советская 3.jpg).
        solid(detail, f, m.trim, u, y, .07, ww + .26, wh + .26, .12);
        window(w, f, u, y, ww, wh, .15, 2);
        if (hasBalcony) {
          solid(mass, f, m.trim, u, y - upperFloor * .32, .44, step * .88, .14, .86);
          solid(mass, f, m.wall, u, y - upperFloor * .14, .82, step * .88, .56, .10);
          solid(detail, f, m.trim, u, y + upperFloor * .04, .83, step * .90, .08, .14);
        }
      }
    }
  }
}

function sovetskayaElevation(w: Work, fs: Face[]) {
  const { mass, detail, m, h, paint } = w;
  const darkBase = paint(0x3d403e, .86);
  for (const f of fs) {
    const bays = Math.max(4, Math.round(f.span / 3.45)), step = f.span / bays;
    const baseH = 3.35, upperFloor = (h - baseH - .42) / 3;
    solid(mass, f, darkBase, 0, baseH * .5, .07, f.span, baseH, .16);
    solid(detail, f, m.trim, 0, baseH + .08, .14, f.span + .12, .16, .32);
    solid(mass, f, m.trim, 0, h - .20, .17, f.span + .16, .26, .44);
    for (let i = 0; i < bays; i++) {
      const u = (i + .5 - bays / 2) * step;
      window(w, f, u, 1.65, step * .62, 2.25, .17, 2);
      for (let j = 0; j < 3; j++) {
        const y = baseH + .20 + (j + .5) * upperFloor;
        const ww = step * .50, wh = upperFloor * .58;
        solid(detail, f, m.trim, u, y, .07, ww + .24, wh + .24, .11);
        window(w, f, u, y, ww, wh, .14, 2);
      }
    }
  }
}

function bulgarianHouse(w: Work, fs: Face[], tower: boolean) {
  const { mass, detail, m, h, paint } = w;
  const sage = paint(0x8f9d83), green = paint(0x4b6158), stone = paint(0xa5ada9);
  for (const f of fs) {
    const bays = tower ? 3 : Math.max(1, Math.round(f.span / 3.6));
    const pitch = f.span / bays, floors = Math.round(h / 3.2);
    solid(mass, f, stone, 0, 2, .07, f.span, 4, .18);
    // Horizontal rustication joints across the 4 m stone ground base (2022 photo 24).
    for (const ry of [.95, 1.95, 2.95]) solid(detail, f, paint(0x88908c, .88), 0, ry, .17, f.span, .045, .04);
    solid(detail, f, m.trim, 0, 4.08, .18, f.span + .20, .20, .42);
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
        const wideLoggia = i === 3 || i === bays - 4;
        const archR = wideLoggia ? .92 : .54;
        const top = new T.Shape();
        top.moveTo(-archR,0); top.lineTo(archR,0); top.lineTo(archR,.59);
        top.absarc(0,.59,archR,0,Math.PI,false); top.closePath();
        mass.add(wideLoggia ? m.glass : sage,new T.ShapeGeometry(top),f.at(u,h-1.62,.15),f.yaw);
        if (i % 7 === 3) {
          const pediment = new T.Shape();
          pediment.moveTo(-2.65,0); pediment.lineTo(2.65,0); pediment.lineTo(0,1.68); pediment.closePath();
          mass.add(m.trim,new T.ExtrudeGeometry(pediment,{depth:.48,bevelEnabled:false}),
            f.at(u,h+.05,-.8),f.yaw);
          for (const offset of [-.68,.68]) window(w,f,u+offset,h+.56,.60,.67,-.26);
        }
      }
      // Alternating wider paired-sash vs narrower single-sash rhythm along the avenue wing (2022 photo 24).
      const wideBay = !tower && (i % 5 === 1 || i % 5 === 3);
      for (let j = 1; j < floors; j++) {
        const y = 4 + (j-.5)*(h-4)/(floors-1);
        window(w, f, u, y, Math.min(1.92, pitch * (wideBay ? .68 : .48)), 1.68, .26, wideBay ? 2 : 1);
        if(tower && i===1){
          towerBalcony(w,f,u,y,pitch*.75);
        } else if (!tower && f.span > 35 && (i % 7 === 3 || i % 7 === 5) && j < floors-1) {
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
  northResidence: (w, fs) => residence(w, fs, 9, 'ordzh27'), northLink: (w, fs) => residence(w, fs, 9, 'ordzh25'),
  southResidence: (w, fs) => residence(w, fs, 7, 'dep38'), telecom:telecomElevation,
  bankWing:leninaBankWing,leninaFour:leninaFourElevation,textile:textileElevation,sovetskaya:sovetskayaElevation,
};

export function makeSquarePerimeter(world: Square, loader: T.TextureLoader) {
  const mapped = (Object.keys(labels) as Key[]).flatMap(key => {
    const spec = profiles[key], building = world.buildings.find(b => b.id === spec.id);
    return building ? [{ key, spec, building }] : [];
  });
  if (!mapped.length) return [];
  const paint = makePainter();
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
      photoLighting(material,name);
      centreArt.set(name,material);
    }
    return material;
  };
  const steelRoof = paint(bankRoofMaterials.silver,.72), redRoof = paint(bankRoofMaterials.burgundy,.72);
  const sageRoof = paint(0x506359, .78);
  return mapped.map(({ key, spec, building }) => {
    const mass = new DetailBatch(), detail = new DetailBatch(), m = materials(spec, paint, photo, glazing, universitySign);
    const mainHeight = key === 'chamber' ? spec.height - spec.atticHeight : key==='cooperative' ? cooperativeRoof.eave : spec.height;
    const bankFrame=key==='bank'?bankRoofFrame(building):undefined;
    if(!bankFrame)mass.add(m.wall, shell(building.rings, mainHeight), [0, building.baseHeight, 0]);
    const warmRoof = ['bank','bankWing','textile','sovetskaya','northResidence','southResidence'].includes(key);
    if(bankFrame)addBankRoofs(building,bankFrame,mass,m.wall);
    if(!bankFrame)mass.add(warmRoof ? redRoof : m.roof, shell(building.rings, key==='cooperative' ? cooperativeRoof.lowerSlab : .12), [0, building.baseHeight + mainHeight, 0]);
    const streetFaces = faces(building, spec);
    const minimumFaces = key === 'cooperative' ? 2 : ['northResidence','southResidence','bulgarianWing','textile'].includes(key) ? 1 : spec.mainEdges.length;
    if (streetFaces.length >= minimumFaces) {
      const renderFaces = ['cityHall','chamber','business'].includes(key)
        ? [...streetFaces, ...extraFaces(building, streetFaces, 8.5)]
        : streetFaces;
      renderers[key]({ mass, detail, m, h: spec.height, centre, paint }, renderFaces);
      const f=streetFaces[0];
      if(key==='bulgarianWing' || key==='bulgarianCourt') {
        addHipRoof(mass,sageRoof,building,f,roofBounds(building,f),spec.height+.10,2.1);
      }
      if(key==='northResidence' || key==='northLink' || key==='southResidence') {
        const rb = roofBounds(building, f);
        addHipRoof(mass, key==='northLink' ? steelRoof : redRoof, building, f, rb, spec.height + .12, key==='southResidence' ? 1.85 : 2.15);
        if (key !== 'northLink') {
          const stacks = key === 'southResidence' ? 5 : 6;
          for (let s = 0; s < stacks; s++) {
            const su = rb[0] + (s + .5) * (rb[1] - rb[0]) / stacks;
            solid(detail, f, m.wall, su, spec.height + 1.55, (rb[2] + rb[3]) * .5, 1.05, 1.35, .72);
          }
        }
      }
      if(key==='cooperative')raisedCooperativeRoof(building,mainHeight,spec.height,mass,m.wall,m.roof);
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
