import * as T from 'three';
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
const materials = (spec: CenterFrontage, photo: T.Material, glazing: ReturnType<typeof makeGlazing>, universitySign: T.Material, hallDetails: T.Material) => ({
  wall: paint(spec.wall), trim: paint(spec.trim), glass: paint(0x58666a, .42),
  glassLight: paint(0x7d8886, .44), steel: paint(0x575c5b), frame: paint(0xc7c7bd),
  base: paint(0x817e77), roof: paint(0x747b77), photo, glazing, universitySign, hallDetails,
});
type Palette = ReturnType<typeof materials>;
type Work = { mass: DetailBatch; detail: DetailBatch; m: Palette; h: number; cooperativePhotos?: {light:T.Material; door:T.Material} };

function window(w: Work, f: Face, u: number, y: number, width: number, height: number, p = .075, bars = 1) {
  panel(w.mass, f, w.m.glazing.regular[bars], u, y, p, width, height);
}

function row(w: Work, f: Face, count: number, y: number, height: number, widthFraction: number, p = .075) {
  const step = f.span / count;
  for (let i = 0; i < count; i++) window(w, f, (i + .5) * step - f.span / 2, y, step * widthFraction, height, p);
}

function bank(w: Work, [front, end]: Face[]) {
  const { mass, detail, m, h } = w;
  const extent = front.span;
  // The southern fifth is occupied by a blank stair wall, beside nine deep punched bays.
  const bay = extent * .79 / 9;
  for (let i = 0; i < 9; i++) {
    const u = -extent * .29 + (i + .5) * bay;
    for (const [y, wh] of [[3.35, 4.9], [10.2, 4.9], [16.13, 4.55]]) {
      panel(mass, front, m.photo, u, y, .09, bay * .70, wh, samples.bank);
      panel(detail, front, m.frame, u, y - wh / 2, .13, bay * .74, .11);
    }
    if (i % 2 === 1) panel(mass, front, m.steel, u, h - 1.68, .08, bay * .37, .64);
  }
  solid(mass, front, m.wall, -extent * .393, h * .51, .28, extent * .205, h * 1.02, .62);
  for (const y of [9.5, 15.6]) window(w, front, -extent * .303, y, .74, 3.8, .62, 0);
  for (const u of [-extent * .391, extent * .416]) {
    window(w, front, u, 1.9, 3.9, 3.55, .68, 1);
    solid(mass, front, m.wall, u, 4.03, 1.13, 8.3, .42, 2.32);
  }
  for (let i = 0; i < 4; i++) {
    const u = (i - 1.5) * end.span * .21;
    for (const y of [4.45, 10.22, 16.04]) window(w, end, u, y, 2.1, 3.42, .08);
  }
  const stair = end.span * .34;
  window(w, end, stair, 11.2, 2.95, 16.4, .10, 2);
  for (let y = 4; y < 19; y += 1.73) panel(detail, end, m.frame, stair, y, .15, 2.88, .10);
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
  const { mass, detail, m, h } = w;
  for (const [f, bays] of [[avenue, 16], [square, 9], [north, 9]] as const) {
    if (!f) continue;
    const main = f === avenue, pitch = f.span / bays;
    const oriels = main ? [2, bays - 3] : f === square ? [1,bays-2] : [Math.floor(bays / 2)];
    if (main) {
      const width = pitch * (bays - 4);
      solid(mass, f, m.wall, 0, (h + .92) / 2, .12, width, h + .92, .25);
      solid(mass, f, m.trim, 0, h + .91, .17, width + .22, .18, .47);
    }
    for (let i = 0; i < bays; i++) {
      const u = (i + .5) * pitch - f.span / 2;
      const oriel = oriels.includes(i);
      const offset = main && i >= 2 && i <= bays - 3 ? .25 : 0;
      if (oriel) {
        const width = pitch * .96, depth = .85, bottom = main ? h * .30 : .12;
        const section = new T.Shape([new T.Vector2(-width / 2, 0), new T.Vector2(-width * .32, -depth),
          new T.Vector2(width * .32, -depth), new T.Vector2(width / 2, 0)]);
        const geom = new T.ExtrudeGeometry(section, { depth: h * .92 - bottom, bevelEnabled: false }).rotateX(-Math.PI / 2);
        mass.add(m.trim, geom, f.at(u, bottom, offset), f.yaw);
        const doorPlane = offset + (main ? .08 : depth + .03);
        solid(detail, f, m.base, u, .12, doorPlane + .19, width * .83, .24, .55);
        if(f === square && i === 1 && w.cooperativePhotos) {
          // Door and lettering are at different depths. Each samples its own rectified plane.
          solid(detail,f,m.frame,u,1.31,doorPlane,1.04,2.15,.06);
          panel(mass,f,w.cooperativePhotos.door,u,1.55,doorPlane+.045,1.00,1.45,[144,3.49,624,138.47]);
          panel(detail,f,m.glass,u,.56,doorPlane+.044,.87,.46);
          solid(detail,f,m.steel,u+.28,1.16,doorPlane+.085,.035,.26,.055);
          panel(mass,f,w.cooperativePhotos.door,u,3.20,doorPlane+.07,1.85,.46,[0,212.95,768,250.18]);
          panel(detail,f,m.glazing.regular[0],u,2.72,doorPlane,1.00,.56);
          for(const side of [-1,1])panel(detail,f,m.glazing.regular[0],u+side*.84,1.64,doorPlane,.48,2.68);
        } else {
          panel(mass, f, m.steel, u, 1.74, doorPlane, width * .62, 3.05);
        for (const side of [-1, 1]) {
          panel(detail, f, m.glass, u + side * width * .146, 1.91, doorPlane + .025, width * .25, 1.95);
          }
        }
      } else window(w, f, u, h * .165, pitch * .72, h * .276, offset + .075);
      for (const yy of [.473, .748]) {
        const width=pitch * (oriel ? .57 : .61), depth = offset + (oriel ? .89 : .09);
        if (f===square && w.cooperativePhotos) {
          const apertureHeight=h*.238;
          panel(mass,f,w.cooperativePhotos.light,u,h*yy,depth,apertureHeight*2/3,apertureHeight);
          if(oriel){
            const projection=.85,orielWidth=pitch*.96,run=orielWidth*.18;
            for(const side of [-1,1]){
              const rotation=side*Math.atan2(projection,run);
              const centre=f.at(u+side*orielWidth*.41+.035*Math.sin(rotation),h*yy,offset+projection*.5+.035*Math.cos(rotation));
              mass.add(m.glazing.regular[0],new T.PlaneGeometry(Math.hypot(run,projection)*.67,apertureHeight),centre,f.yaw+rotation);
            }
          }
        }
        else window(w,f,u,h*yy,width,h*.238,depth);
      }
    }
    if (main) {
      for (let i = 3; i < bays - 2; i++) {
        const u = i * pitch - f.span / 2;
        const pier = new T.CylinderGeometry(.23, .30, h * .55, 10);
        detail.add(m.trim, pier, f.at(u, h * .593, .29), f.yaw);
      }
    }
    solid(detail, f, m.trim, 0, h * .304, .24, f.span, .17, .56);
  }
  for (const f of court) {
    const bays = Math.max(2, Math.round(f.span / 3.65));
    for (const level of [.17, .49, .77]) row(w, f, bays, level * h, h * .17, .48);
    solid(detail, f, m.base, 0, .28, .04, f.span, .53, .12);
  }
  panel(mass, square, m.photo, 0, h * .936, .12, 11.0, .86, samples.coop);
}

function cityHall(w: Work, faces: Face[]) {
  const { mass, detail, m, h } = w;
  const cornice = h - 3.4, floor = (cornice - .55) / 5;
  for (const [side, f] of faces.entries()) {
    const front = side === 0, bays = front ? 13 : Math.max(3, Math.round(f.span / 4.1));
    const pitch = f.span / bays;
    for (let i = 0; i < bays; i++) {
      const u = (i + .5) * pitch - f.span / 2;
      const central = front && i >= 3 && i < 10;
      for (let j = 0; j < 5; j++) {
        if (front && j === 0 && i >= 5 && i <= 7) continue;
        const y = .47 + floor * (j + .5);
        const width = pitch * (central ? .55 : .43), height = floor * (j === 4 ? .49 : .64);
        const tile = central ? (i+j)%2 : 2;
        panel(mass, f, m.hallDetails, u, y, .09, width, height, [tile*192+2,2,(tile+1)*192-2,254]);
        solid(detail, f, m.trim, u, y-height/2-.04, .16, width+.18, .12, .36);
      }
    }
    solid(mass, f, m.base, 0, .32, .08, f.span, .64, .22);
    for (const [offset, thickness, depth] of [[-.39,.15,.53],[-.13,.27,.82],[.12,.17,1.05]]) {
      solid(mass, f, m.trim, 0, cornice+offset, depth*.32, f.span+.25, thickness, depth);
    }
    if (front) {
      for (let edge=3; edge<=10; edge++) {
        const u = (edge/bays-.5)*f.span;
        solid(mass,f,m.wall,u,cornice*.49,.20,pitch*.30,cornice*.92,.50);
        solid(detail,f,m.trim,u,cornice-2.06,.32,pitch*.40,.24,.70);
        panel(mass,f,m.hallDetails,u,cornice-1.27,.49,pitch*.42,1.35,[578,2,766,254]);
      }
      for (const sign of [-1,1]) {
        const wingWidth = 3*pitch, mid = sign*(f.span-wingWidth)/2;
        solid(mass,f,m.trim,mid,.55+floor*2.1,.22,wingWidth,.40,.57);
      }
      for (const u of [-pitch,0,pitch]) {
        window(w,f,u,1.56,1.86,2.92,.15);
        solid(mass,f,m.trim,u,3.74,.60,2.94,.38,1.31);
        for (const sign of [-1,1]) solid(detail,f,m.base,u+sign*1.04,1.81,.18,.16,3.16,.42);
      }
      panel(mass,f,m.photo,0,h-1.60,.23,5.4,1.72,samples.cityCrest);
    }
  }
}

function classical(w: Work, fs: Face[], university: boolean) {
  const { mass, detail, m, h } = w;
  const parapet = university ? 2.3 : 3.4, cornice = h - parapet;
  for (const [k, f] of fs.entries()) {
    const count = Math.max(3, Math.round(f.span / (university ? 3.65 : 4.05)));
    const pitch = f.span / count, floor = (cornice - .6) / 5;
    const entranceFace = university && k === 2;
    if (university && k === 4) {
      // The northern return is visible with the main entrance in the oblique avenue photograph.
      for (let j = 0; j < 5; j++) row(w, f, count, .47 + floor * (j + .5), floor * .72, .68);
      solid(mass, f, m.trim, 0, cornice - .13, .22, f.span + .34, .36, .59);
      solid(mass, f, m.base, 0, .25, .03, f.span, .50, .21);
      continue;
    }
    for (let j = 0; j < 5; j++) {
      const y = .47 + floor * (j + .5);
      if (entranceFace && j === 0) {
        for (let i = 1; i < count; i++) window(w, f, (i + .5) * pitch - f.span / 2, y, pitch * .68, floor * .76);
      } else if (university) row(w, f, count, y, floor * .71, .66);
      else row(w, f, count, y, floor * (j === 4 ? .52 : .64), j === 0 ? .65 : .57);
    }
    solid(mass, f, m.trim, 0, cornice - .13, .22, f.span + .34, .36, .59);
    solid(detail, f, m.trim, 0, cornice + .17, .32, f.span + .42, .16, .70);
    solid(mass, f, m.base, 0, .25, .03, f.span, .50, .21);
    const gap = university ? 1 : 2;
    for (let i = 1; i < count; i += gap) {
      const u = (i / count - .5) * f.span;
      const width = university ? .51 : .67;
      if (entranceFace) {
        const top = cornice * .96;
        solid(mass, f, m.trim, u, (4.13 + top) / 2, .16, width, top - 4.13, .42);
        solid(mass, f, m.trim, u, 2.10, .16, width, 2.56, .42);
      } else solid(mass, f, m.trim, u, cornice * .52, .16, width, cornice * .88, .42);
      solid(detail, f, m.trim, u, cornice * .943, .28, width + .45, .49, .61);
      solid(detail, f, m.trim, u, cornice * .962, .30, width + .68, .13, .66);
      if (university && (k === 0 || entranceFace)) for (let n = 0; n < 3; n++) solid(detail, f, m.wall, u, 1 + n * 1.01, .30, width + .45, .68, .31);
    }
    for (const u of [-.415, 0, .415]) solid(detail, f, m.trim, u * f.span, h - parapet / 2, .075, .22, parapet - .24, .24);
    if (entranceFace) {
      // The northern end of the recessed avenue facade touches main entrance node 3575334614.
      const north = -f.span / 2, door = north + pitch / 2, signWidth = 13.1;
      const signStart = north + .9, signMid = signStart + signWidth / 2;
      solid(mass, f, m.trim, north + .45, 3.76, .18, .9, .73, .47);
      const remainder = f.span - .9 - signWidth;
      solid(mass, f, m.trim, signStart + signWidth + remainder / 2, 3.76, .18, remainder, .73, .47);
      for (const edge of [-1, 1]) solid(mass, f, m.trim, signMid, 3.76 + edge * .335, .18, signWidth, .06, .47);
      panel(mass, f, m.universitySign, signMid, 3.76, .415, signWidth, .61);
      const jamb = paint(0x5d4438);
      for (const side of [-1, 1]) solid(mass, f, jamb, door + side * 1.08, 1.75, .12, .15, 3.16, .24);
      solid(mass, f, jamb, door, 3.28, .12, 2.31, .15, .24);
      window(w, f, door, 1.77, 2.01, 2.97, .115);
      solid(mass, f, m.base, door, .14, .55, 3.0, .28, 1.15);
      solid(detail, f, m.base, door, .065, 1.30, 3.08, .13, .45);
    }
    if (k === 0 && !university) {
      panel(mass, f, m.photo, 0, h - parapet * .5, .245, 5.4, 1.72, samples.cityCrest);
      for (const u of [-pitch, 0, pitch]) {
        window(w, f, u, 1.48, 1.71, 2.78, .21);
        solid(detail, f, m.trim, u, 3.19, .64, 2.78, .14, 1.22);
      }
    }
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

function telecom(w: Work, fs: Face[]) {
  const { mass, detail, m, h } = w;
  const stories = centerFrontages.telecom.stories;
  const azure = paint(0x32688a, .55), glazing = paint(0x55849a, .36), aluminium = paint(0xc0c5c2, .71);
  for (const [k, f] of fs.entries()) {
    const bays = Math.max(4, Math.round(f.span / 3.4)), pitch = f.span / bays, floor = (h - .6) / stories;
    panel(mass, f, azure, 0, h * .5, .04, f.span, h);
    for (let j = 0; j < stories; j++) {
      const yy = .30 + (j + .5) * floor;
      for (let i = 0; i < bays; i++) {
        const u = (i + .5) * pitch - f.span / 2;
        if (j >= 2 && j <= 5 && (i % 6 === 1 || i % 6 === 2 || i % 6 === 3)) {
          panel(mass, f, aluminium, u, yy, .071, pitch, floor + .015);
        }
        const glassWidth = pitch * (j === 0 ? .90 : .56), glassHeight = floor * (j === 6 ? .53 : .76);
        panel(mass, f, glazing, u, yy, .092, glassWidth, glassHeight);
        panel(detail, f, m.steel, u, yy + .20 * glassHeight, .102, glassWidth, .072);
        panel(detail, f, m.steel, u, yy, .103, .062, glassHeight);
      }
      if (j === 1 || j === 5) solid(detail, f, m.trim, 0, yy + floor * .47, .08, f.span - .18, .12, .22);
    }
    for (const u of [-f.span * .48, f.span * .48]) solid(mass, f, m.wall, u, h * .5, .17, .84, h, .45);
    solid(mass, f, m.trim, 0, h - .25, .17, f.span, .25, .42);
    if (k === 0) solid(mass, f, m.steel, 0, 1.85, .28, f.span * .63, 3.7, .64);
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
        if ((tower && i === 1) || (!tower && f.span > 35 && i % 7 === 3 && j < floors-1)) {
          solid(mass, f, m.trim, u, y-.72, .54, pitch*.76, .86, .8);
          solid(detail, f, sage, u, y-.23, .92, pitch*.76, .09, .10);
        }
      }
    }
    solid(mass, f, m.trim, 0, h-.19, .27, f.span+.35, .38, .72);
  }
  if (!tower) return;
  const f = fs[0], depth = 15.68;
  solid(mass, f, m.trim, 0,h+.18,-depth/2,f.span+.95,.42,depth+.85);
  const roof = new T.CylinderGeometry(4.7, 9.25, 2.8, 4).rotateY(Math.PI/4);
  mass.add(green,roof,f.at(0,h+1.75,-depth/2),f.yaw);
  for (const face of fs) {
    solid(mass,face,m.trim,0,h+1.17,-1.42,4.7,1.98,.45);
    const arch = new T.Shape();
    arch.moveTo(-1.35,0); arch.absarc(0,0,1.35,Math.PI,0,true); arch.lineTo(-1.35,0);
    mass.add(green,new T.ShapeGeometry(arch),face.at(0,h+.82,-1.15),face.yaw);
  }
  // The low arcade connects the tower to the co-operative alongside the pedestrian terrace.
  // Align a bay centre to the mapped footway 138363307 crossing of this frontage.
  const start: Point = [-97.84,-230.11], finish: Point = [-60.05,-216.68];
  const dx = finish[0]-start[0], dz = finish[1]-start[1], length = Math.hypot(dx,dz);
  const angle = Math.atan2(-dz,dx);
  const breaks = [0, 3.30, 9.98, 16.67, 23.36, 30.05, 36.74, length];
  for (let i=1;i<breaks.length;i++) {
    const bay = breaks[i]-breaks[i-1];
    const wall = new T.Shape(), half = bay/2, clear = half-.47, spring = 2.20;
    wall.moveTo(-half,0); wall.lineTo(-clear,0); wall.lineTo(-clear,spring);
    wall.bezierCurveTo(-clear,spring+1.42,-clear*.48,3.64,0,3.65);
    wall.bezierCurveTo(clear*.48,3.64,clear,spring+1.42,clear,spring);
    wall.lineTo(clear,0); wall.lineTo(half,0); wall.lineTo(half,4.24); wall.lineTo(-half,4.24); wall.closePath();
    const t=(breaks[i]+breaks[i-1])/(2*length);
    mass.add(stone,new T.ExtrudeGeometry(wall,{depth:.56,curveSegments:8,bevelEnabled:false}),
      [start[0]+dx*t,f.at(0,0,0)[1],start[1]+dz*t],angle);
  }
  const mid: [number,number,number]=[(start[0]+finish[0])/2,f.at(0,4.35,0)[1],(start[1]+finish[1])/2];
  mass.box(m.trim,mid,[length+.18,.22,.92],angle);
}

const renderers: Record<Key, (w: Work, fs: Face[]) => void> = {
  bulgarianTower:(w,fs)=>bulgarianHouse(w,fs,true), bulgarianWing:(w,fs)=>bulgarianHouse(w,fs,false),
  bulgarianCourt:(w,fs)=>bulgarianHouse(w,fs,false),
  bank, business, cooperative, university: (w, fs) => classical(w, fs, true), cityHall, chamber,
  northResidence: (w, fs) => residence(w, fs, 9, false), northLink: (w, fs) => residence(w, fs, 9, true),
  southResidence: (w, fs) => residence(w, fs, 7, false), telecom,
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
  const hallTexture = (name: string) => {
    const texture = loader.load((import.meta.env?.BASE_URL ?? './') + 'scenery/city-hall-' + name + '.webp');
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  };
  const hasHall = mapped.some(({key}) => key === 'cityHall');
  const hallDetails = hasHall ? new T.MeshStandardMaterial({ map: hallTexture('details'), roughness: .70 }) : photo;
  const hallStone = hasHall ? hallTexture('stone') : undefined;
  if (hallStone) {
    hallStone.wrapS = hallStone.wrapT = T.RepeatWrapping;
    hallStone.repeat.set(1/4.8,1/2.4);
  }
  return mapped.map(({ key, spec, building }) => {
    const mass = new DetailBatch(), detail = new DetailBatch(), m = materials(spec, photo, glazing, universitySign, hallDetails);
    if (key === 'cityHall' && hallStone) { m.wall.map = hallStone; m.wall.color.setHex(0xffffff); }
    const mainHeight = key === 'chamber' ? spec.height - spec.atticHeight : key === 'bank' ? 13 : spec.height;
    mass.add(m.wall, shell(building.rings, mainHeight), [0, building.baseHeight, 0]);
    const steelRoof = paint(bankRoofMaterials.silver,.72), redRoof = paint(bankRoofMaterials.burgundy,.72);
    const warmRoof = ['bank','bankWing','textile','sovetskaya'].includes(key);
    mass.add(warmRoof ? redRoof : m.roof, shell(building.rings, .12), [0, building.baseHeight + mainHeight, 0]);
    const streetFaces = faces(building, spec);
    const minimumFaces = key === 'cooperative' ? 2 : ['northResidence','southResidence','bulgarianWing'].includes(key) ? 1 : spec.mainEdges.length;
    if (streetFaces.length >= minimumFaces) {
      const photoMaterial=(file:string)=>{
        const texture=loader.load((import.meta.env?.BASE_URL??'./')+'scenery/'+file);
        texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=8;
        return new T.MeshStandardMaterial({name:file,map:texture,roughness:.78});
      };
      const cooperativePhotos=key==='cooperative' ? {light:photoMaterial('coop-tall-light.jpg'),door:photoMaterial('coop-pharmacy-door.jpg')} : undefined;
      renderers[key]({ mass, detail, m, h: spec.height, cooperativePhotos }, streetFaces);
      const f=streetFaces[0];
      if(key==='bulgarianWing' || key==='bulgarianCourt') {
        addHipRoof(mass,paint(0x506359),building,f,roofBounds(building,f),spec.height+.10,2.1);
      }
      if(key==='bank') addBankRoofs(building,f,mass,m.wall,spec.height);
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
