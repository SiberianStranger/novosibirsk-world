import * as T from 'three';
import { box, hallFlags, panel, quad, steps, type CentreFace, type CentreWork } from './centre-elevations';

export type FacadeRect = readonly [left: number, top: number, right: number, bottom: number];
type Rect = FacadeRect;
export type FacadeOpening = { bounds: Rect; art?: Rect; door?: boolean; material?: T.Material; void?: boolean };
type Opening = FacadeOpening;
type Column = readonly [left: number, right: number];
type Course = readonly [top: number, bottom: number];
const sash = new T.MeshStandardMaterial({name:'Recessed sash frames', color:0x8b8a80, roughness:.68});
const balconyStone = new T.MeshStandardMaterial({name:'Carved balcony stone', color:0xaaa598, roughness:.87});
const hallClockHousing = new T.MeshStandardMaterial({name:'City Hall digital clock housing', color:0x232629, roughness:.52});
const hallClockDigits = new T.MeshStandardMaterial({
  name:'City Hall digital clock display', color:0xb83828, emissive:0xff3b24, emissiveIntensity:.55, roughness:.40,
  userData:{nightEmission:1.35},
});

// Pixel coordinates describe the elevations in the material passport. Every face
// converts its own horizontal run to metres, including the two recessed corners.
export class StoneFacade {
  constructor(
    readonly work: CentreWork, readonly face: CentreFace,
    readonly stone: T.MeshStandardMaterial, readonly art: T.MeshStandardMaterial,
    readonly size: readonly [number, number], readonly run: Column = [0, size[0]],
    readonly front = .27,
  ) {}

  u(x: number) { return ((x - this.run[0]) / (this.run[1] - this.run[0]) - .5) * this.face.span; }
  y(v: number) { return (1 - v / this.size[1]) * this.work.h; }

  patch(bounds: Rect, art: Rect, depth: number) {
    const [a, t, b, s] = bounds, [l, top, r, bottom] = art, [width, height] = this.size;
    const f = this.face;
    quad(this.work.mass, this.art, [f.at(this.u(a), this.y(t), depth), f.at(this.u(b), this.y(t), depth),
      f.at(this.u(a), this.y(s), depth), f.at(this.u(b), this.y(s), depth)],
    [l / width, 1 - top / height, r / width, 1 - top / height, l / width, 1 - bottom / height, r / width, 1 - bottom / height],
    this.art.name==='Centre elevation: university-end' ? [f.cx.toFixed(2),f.cz.toFixed(2),a,t,b,s].join('/') : undefined);
  }

  block(bounds: Rect, near: number, far: number, material: T.Material = this.stone, silhouette = false) {
    const [a, t, b, s] = bounds;
    const width = this.u(b) - this.u(a), height = this.y(t) - this.y(s), depth = far - near;
    const geometry = new T.BoxGeometry(width, height, depth);
    if (material === this.stone) {
      const uv = geometry.getAttribute('uv'), p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
      const u = (this.u(a) + this.u(b)) / 2, y = (this.y(t) + this.y(s)) / 2;
      for (let i = 0; i < uv.count; i++) {
        const horizontal = n.getX(i) === 0 ? p.getX(i) + u : p.getZ(i) + u;
        const vertical = n.getY(i) === 0 ? p.getY(i) + y : p.getZ(i);
        uv.setXY(i, horizontal / 2.8, vertical / 1.9);
      }
    }
    const center = this.face.at((this.u(a) + this.u(b)) / 2, (this.y(t) + this.y(s)) / 2, (near + far) / 2);
    (silhouette ? this.work.mass : this.work.detail).add(material, geometry, center, this.face.yaw);
  }

  wall(openings: readonly Opening[], top = 0, bottom = this.size[1]) {
    const [left, right] = this.run;
    const visible = openings.filter(({bounds: [a, t, b, s]}) => a >= left && b <= right && t >= top && s <= bottom);
    const rows = [...new Set([top, bottom, ...visible.flatMap(({bounds}) => [bounds[1], bounds[3]])])].sort((a, b) => a - b);
    const stone = (a: number, t: number, b: number, s: number) => {
      const u = this.u(a), v = this.u(b), y = this.y(t), z = this.y(s), f = this.face;
      quad(this.work.mass, this.stone, [f.at(u, y, this.front), f.at(v, y, this.front), f.at(u, z, this.front), f.at(v, z, this.front)],
        [u / 2.8, y / 1.9, v / 2.8, y / 1.9, u / 2.8, z / 1.9, v / 2.8, z / 1.9]);
    };
    for (let i = 1; i < rows.length; i++) {
      const t = rows[i - 1], s = rows[i];
      let start = left;
      const slots = visible.filter(({bounds}) => bounds[1] <= t && bounds[3] >= s).sort((a, b) => a.bounds[0] - b.bounds[0]);
      for (const {bounds: [a, , b]} of slots) {
        if (a > start) stone(start, t, a, s);
        start = b;
      }
      if (start < right) stone(start, t, right, s);
    }
    for (const [x, outside] of [[left, true], [right, false]] as const) {
      const f = this.face, u = this.u(x), high = this.y(top), low = this.y(bottom);
      const a = outside ? 0 : this.front, b = outside ? this.front : 0;
      quad(this.work.mass, this.stone, [f.at(u, high, a), f.at(u, high, b), f.at(u, low, a), f.at(u, low, b)],
        [0, high / 1.9, this.front / 2.8, high / 1.9, 0, low / 1.9, this.front / 2.8, low / 1.9]);
    }
    for (const {bounds, art = bounds, door, material, void: empty} of visible) {
      if (empty) continue;
      const [a, t, b, s] = bounds, f = this.face, d = this.front, back = .026;
      const p = (x: number, y: number, depth: number) => f.at(this.u(x), this.y(y), depth);
      const sideUV = [0, this.y(t) / 1.9, (d - back) / 2.8, this.y(t) / 1.9,
        0, this.y(s) / 1.9, (d - back) / 2.8, this.y(s) / 1.9];
      const flatUV = [this.u(a) / 2.8, 0, this.u(b) / 2.8, 0,
        this.u(a) / 2.8, (d - back) / 1.9, this.u(b) / 2.8, (d - back) / 1.9];
      quad(this.work.mass, this.stone, [p(a, t, d), p(a, t, back), p(a, s, d), p(a, s, back)], sideUV);
      quad(this.work.mass, this.stone, [p(b, t, back), p(b, t, d), p(b, s, back), p(b, s, d)], sideUV);
      quad(this.work.mass, this.stone, [p(a, t, d), p(b, t, d), p(a, t, back), p(b, t, back)], flatUV);
      quad(this.work.mass, this.stone, [p(a, s, back), p(b, s, back), p(a, s, d), p(b, s, d)], flatUV);
      if (material) {
        quad(this.work.mass, material, [p(a,t,back),p(b,t,back),p(a,s,back),p(b,s,back)]);
      } else this.patch(bounds, art, back);
      if (!door) {
        const left = this.u(a), right = this.u(b), top = this.y(t), bottom = this.y(s), rim = .050;
        const frame = (x0: number, x1: number, y0: number, y1: number) => {
          quad(this.work.detail, sash, [f.at(x0,y1,.059), f.at(x1,y1,.059), f.at(x0,y0,.059), f.at(x1,y0,.059)]);
        };
        frame(left,right,top-rim,top);
        frame(left,right,bottom,bottom+rim);
        frame(left,left+rim,bottom+rim,top-rim);
        frame(right-rim,right,bottom+rim,top-rim);
        this.block([a - .65, s, b + .65, s + 1.55], back, d + .065, this.stone, true);
      }
    }
  }

  belt(t: number, s: number, depth: number, left = this.run[0], right = this.run[1]) {
    this.block([left, t, right, s], this.front - .075, this.front + depth, this.stone, true);
  }

  pier(a: number, b: number, top: number, bottom: number, depth: number) {
    this.block([a, top, b, bottom], this.front - .012, depth, this.stone, true);
    this.block([a - 1.7, top - 2.5, b + 1.7, top + 1], this.front, depth + .06, this.stone, true);
    this.block([a - 2.0, bottom - 3.2, b + 2.0, bottom], this.front, depth + .09, this.stone, true);
  }
}

function cornerCourse(a: StoneFacade, b: StoneFacade, top: number, bottom: number, depth: number) {
  const [x,y,z] = a.face.at(-a.face.span / 2, a.y(bottom), 0);
  const left = new T.Vector2(Math.sin(a.face.yaw), Math.cos(a.face.yaw));
  const right = new T.Vector2(Math.sin(b.face.yaw), Math.cos(b.face.yaw));
  const outer = left.clone().add(right).multiplyScalar(depth / (1 + left.dot(right)));
  const outline = new T.Shape([new T.Vector2(), left.multiplyScalar(depth), outer, right.multiplyScalar(depth)]
    .map(point => new T.Vector2(point.x, -point.y)));
  const geometry = new T.ExtrudeGeometry(outline, {depth: a.y(top) - a.y(bottom), bevelEnabled: false}).rotateX(-Math.PI / 2);
  const p = geometry.getAttribute('position'), uv = geometry.getAttribute('uv'), n = geometry.getAttribute('normal');
  for(let i = 0; i < uv.count; i++) {
    const u = Math.abs(n.getX(i)) > .65 ? p.getZ(i) : p.getX(i);
    const v = Math.abs(n.getY(i)) > .65 ? p.getZ(i) : p.getY(i) + a.y(bottom);
    uv.setXY(i, u / 2.8, v / 1.9);
  }
  a.work.mass.add(a.stone, geometry, [x,y,z]);
}

function openings(columns: readonly Column[], courses: readonly Course[]): Opening[] {
  return courses.flatMap(([t, s]) => columns.map(([a, b]) => ({bounds: [a, t, b, s]})));
}

function ashlar(work: CentreWork, name: string) {
  const material = work.centre(name);
  if (material.map) material.map.wrapS = material.map.wrapT = T.RepeatWrapping;
  material.roughness = .94;
  return material;
}

// The top and base rails attach to the wall. Midsections read through at
// street level and the box rails remain visible when small details are culled.
function balcony(w: CentreWork, f: CentreFace, u: number, y: number, width: number, depth: number) {
  const stone = balconyStone, front = .23 + depth;
  const slab = (rise: number, spread: number, h: number, end: number) => {
    w.mass.box(stone, f.at(u, y + rise, end / 2), [width + spread, h, end], f.yaw);
  };
  slab(-.036, .23, .15, front + .16);
  slab(-.155, .11, .11, front + .095);
  slab(-.254, -.01, .085, front + .024);
  for (const side of [-1, 1]) {
    const x = u + side * width * .358;
    box(w, f, stone, x, y - .34, .51, .24, .38, .66);
    box(w, f, stone, x, y - .48, .36, .19, .18, .42);
  }
  const rail = (height: number, thickness: number, inset: number) => {
    w.mass.box(stone, f.at(u, y + height, front), [width + .12 - inset, thickness, .18], f.yaw);
    for (const side of [-1, 1]) {
      w.mass.box(stone, f.at(u + side * (width / 2 - .075), y + height, (.22 + front) / 2),
        [.17, thickness, front - .22], f.yaw);
    }
  };
  rail(.10, .15, .04);
  rail(.77, .12, 0);
  const profile = [[.065, 0], [.063, .09], [.044, .18], [.071, .28], [.073, .33], [.049, .43], [.051, .52], [.067, .59]];
  const baluster = new T.LatheGeometry(profile.map(([r, h]) => new T.Vector2(r, h)), 6);
  const count = Math.max(5, Math.round(width / .29));
  for (let i = 0; i < count; i++) {
    const x = u + (i / (count - 1) - .5) * (width - .27);
    w.detail.add(stone, baluster.clone(), f.at(x, y + .13, front), f.yaw);
  }
  for (const side of [-1, 1]) {
    const x = u + side * (width / 2 - .075);
    for (const fraction of [.27, .57, .83]) {
      w.detail.add(stone, baluster.clone(), f.at(x, y + .13, .24 + fraction * depth), f.yaw);
    }
  }
  baluster.dispose();
}

const hallCentre: Column[] = [[251,290],[330,370],[419,449],[492,534],[579,609],[659,699],[742,781]];
const hallEnds: Column[] = [[66,87],[109,129],[152,173],[838,860],[888,911],[940,961]];

export function hallElevation(w: CentreWork, [front, side, ...rearWings]: CentreFace[]) {
  const stone = ashlar(w, 'hall-ashlar');
  const main = new StoneFacade(w, front, stone, w.centre('hall-front'), [1024, 448]);
  const citySide = new StoneFacade(w, side, stone, w.centre('hall-side'), [576, 443]);
  const doors = [[421,370,448,437],[501,370,526,437],[581,370,607,437]] as const;
  main.wall([
    ...openings(hallCentre, [[94,119],[149,177],[217,253],[291,343]]),
    ...openings(hallEnds, [[94,119],[150,177],[216,253],[292,343],[372,420]]),
    ...openings(hallCentre.filter((_, i) => i < 2 || i > 4), [[371,421]]),
    ...doors.map(bounds => ({bounds, door: true})),
  ]);
  const sideColumns: Column[] = [[120,149],[199,228],[277,306],[355,384],[433,461]];
  citySide.wall([
    ...openings(sideColumns, [[90,117],[148,176],[216,253],[293,345]]),
    ...openings(sideColumns.filter((_, i) => i !== 2), [[377,431]]),
    {bounds: [277,377,305,441], door: true},
  ]);
  for (const [facade, piers, capitalTop, capitalBottom, pierBottom, plinth, cornice] of [
    [main, [[4,31],[213,242],[293,325],[374,410],[457,487],[541,572],[617,651],[704,736],[789,817],[984,1018]], 86, 126, 438, 439, [61, 69, 79, 86]],
    [citySide, [[72,113],[153,194],[232,272],[309,350],[389,429],[468,506]], 82, 125, 434, 434.1,
      [61, 69, 79, 86].map(y => y * 443 / 448)],
  ] as const) {
    // Only the front of a capital carries its sculpted image. The stone sides
    // and the projecting courses have metric UVs shared with the wall.
    for (const [a, b] of piers) {
      facade.pier(a, b, capitalBottom + 2, pierBottom, .56);
      facade.block([a - 1, capitalTop, b + 1, capitalBottom], .25, .66, stone, true);
      facade.patch([a, capitalTop, b, capitalBottom], [a, capitalTop, b, capitalBottom], .668);
    }
    facade.belt(cornice[0], cornice[1], .72);
    facade.belt(cornice[1], cornice[2], .61);
    facade.belt(cornice[2], cornice[3], .43);
    facade.belt(plinth, facade.size[1], .18);
  }
  for (const [top, bottom, depth] of [[0, 61, .27], [61, 69, .99], [69, 79, .88], [79, 86, .70],
    [86, 439, .27], [439, 448, .45]]) cornerCourse(main, citySide, top, bottom, depth);
  for (const [a, b] of [[36,210],[823,981]]) {
    main.belt(255, 267, .22, a, b);
    main.belt(269, 279, .145, a, b);
  }
  for (const [a, t, b] of doors) {
    const u = (main.u(a) + main.u(b)) / 2;
    steps(w, front, u, main.u(b) - main.u(a) + .78);
    balcony(w, front, u, main.y(t) + .15, main.u(b) - main.u(a) + .68, .80);
  }
  steps(w, side, citySide.u(291), 2.2);
  const crest = [458, 10, 567, 54] as const;
  main.block(crest, main.front, .37, stone, true);
  main.patch(crest, crest, .376);
  const plaques = new T.MeshStandardMaterial({color: 0xa43929, roughness: .67});
  for (const x of [470, 557, 636]) main.block([x - 6, 382, x + 6, 391], .26, .34, plaques);
  // Corner pilaster LED clock/thermometer & memorial plaque on Deputatskaya side (2022 photo 32, rect 37, hall-pair).
  citySide.block([490, 353, 569, 381], .26, .39, hallClockHousing, true);
  for (const dx of [504, 520, 538, 554]) {
    citySide.block([dx - 5, 360, dx + 5, 374], .385, .402, hallClockDigits);
  }
  citySide.block([500, 392, 522, 412], .26, .31, hallClockHousing);

  // Dress City Hall's visible south & eastern courtyard wings (hall-pair.jpg) with matching stone courses, pilasters & 5 window rows.
  for (const wing of rearWings) {
    if (!wing || wing.span < 7.5) continue;
    const cols = Math.max(2, Math.round(wing.span / 3.9));
    const wingFacade = new StoneFacade(w, wing, stone, w.centre('hall-side'), [576, 443], [0, 576], .22);
    const colSpans: Column[] = Array.from({length: cols}, (_, i) => {
      const mid = (i + .5) * 576 / cols;
      return [mid - 14, mid + 14] as const;
    });
    const rearGlass = w.m.glazing?.regular[1] ?? w.m.glass;
    wingFacade.wall(openings(colSpans, [[92,118],[149,176],[217,252],[294,344],[378,428]]).map(({bounds}) => ({
      bounds, material: rearGlass,
    })));
    for (let i = 0; i <= cols; i++) {
      const px = i * 576 / cols;
      const a = Math.max(2, px - 14), b = Math.min(574, px + 14);
      if (b - a > 10) wingFacade.block([a, 88, b, 434], .21, .42, stone, true);
    }
    wingFacade.belt(61, 70, .52);
    wingFacade.belt(70, 82, .34);
    wingFacade.belt(352, 362, .16);
    wingFacade.belt(434, 443, .14);
  }
  hallFlags(w, front);
}

const universityCentre: Column[] = [[241,285],[312,342],[361,390],[414,456],[487,527],[559,600],[627,656],[683,712],[742,784]];
const universityWings: Column[] = [[23,39],[75,149],[186,203],[819,834],[875,948],[986,1002]];
const universityDoors = [[239,430,281,520],[745,430,786,520]] as const;

function universityBay(facade: StoneFacade) {
  const stops = [[484,.20],[496,.53],[518,.53],[531,.20]] as const;
  const wall = facade.face;
  for(let i=1; i<stops.length; i++) {
    const [a, back] = stops[i-1], [b, front] = stops[i];
    const [ax,,az] = wall.at(facade.u(a), 0, back);
    const [bx,,bz] = wall.at(facade.u(b), 0, front);
    const dx = bx-ax, dz = bz-az, span = Math.hypot(dx,dz);
    const cx = (ax+bx)/2, cz = (az+bz)/2, yaw = Math.atan2(-dz,dx);
    const face: CentreFace = {
      cx, cz, span, yaw,
      at: (u,y,d) => [cx+(dx*u-dz*d)/span, wall.at(0,y,0)[1], cz+(dz*u+dx*d)/span],
    };
    const facet = new StoneFacade(facade.work, face, facade.stone, facade.art, facade.size, [a,b], .12);
    const glass = [a+1.7,b-1.7] as const;
    const panes = openings([glass], [[346,403],[432,507]]);
    for(const pane of panes) {
      const [,t,,s] = pane.bounds;
      pane.art = [glass[0]+1,t+1,glass[1]-1,s-1];
    }
    facet.wall(panes, 326);
    facet.belt(324, 328, .09);
    facet.belt(404, 411, .38);
    facet.belt(411, 425, .22);
    facet.belt(510, 522, .10);
  }
}

export function universityElevation(w: CentreWork, faces: CentreFace[]) {
  const [end, right, centre, left, back, southStep, northJoin, northStep] = faces;
  const stone = ashlar(w, 'university-ashlar'), broad = w.centre('university-front'), narrow = w.centre('university-end');
  // These two consecutive footprint segments belong to one avenue wall.
  const join = northJoin?.span ?? 0;
  const middle = {...centre, span: centre.span + join, at: (u: number, y: number, d: number) => centre.at(u - join / 2, y, d)};
  const centralOpenings = [
    ...openings(universityCentre, [[114,164],[194,241],[270,314]]),
    ...openings(universityCentre.filter((_, i) => i !== 4), [[345,402]]),
    ...openings(universityCentre.filter((_, i) => i > 0 && i !== 4 && i < 8), [[432,505]]),
    ...universityDoors.map(bounds => ({bounds, door: true})),
  ];
  const wingOpenings = [
    ...openings(universityWings, [[101,155],[187,239],[267,311],[433,506]]),
    ...openings([[23,39],[75,89],[103,123],[135,149],[186,203],
      [819,834],[875,892],[902,922],[931,948],[986,1002]], [[350,402]]),
  ];
  for (const opening of wingOpenings) {
    const [a, t, b, s] = opening.bounds;
    if (t !== 267 || b - a > 20) continue;
    // The balcony rail hides the lower end of the original sash. Extend the
    // unobstructed pane to the slab and keep the rail entirely in geometry.
    opening.bounds = [a, t, b, s + 23];
    opening.art = [a + 1, 267, b - 1, 307];
  }
  // Balcony door heads in the photograph are covered by the slab's underside.
  // Sample only the clear lower window so the old slab never reappears on it.
  for (const opening of wingOpenings) {
    const [a, t, b, s] = opening.bounds;
    if (t === 350 && b - a < 20 && universityWings.some(([l,r]) => a === l && b === r)) {
      opening.art = [a + 1, t + 7, b - 1, s - 1];
    }
  }
  for (const [face, range, apertures, cornice, piers] of [
    [left, [0,223], wingOpenings, 64, [[4,21],[45,68],[154,177],[205,220]]],
    [middle, [223,798], centralOpenings, 77, [[224,239],[286,308],[344,359],[392,412],[459,483],[530,554],[601,624],[658,679],[714,738],[786,798]]],
    [right, [798,1024], wingOpenings, 64, [[801,817],[842,868],[954,979],[1007,1022]]],
  ] as const) {
    const facade = new StoneFacade(w, face, stone, broad, [1024, 522], range, .21);
    facade.wall(apertures);
    facade.belt(cornice, cornice + 6, .43);
    facade.belt(cornice + 6, cornice + 13, .31);
    facade.belt(cornice + 13, cornice + 22, .19);
    facade.belt(404, 412, .38);
    facade.belt(412, 425, .22);
    facade.belt(510, 522, .10);
    const atticPanels = face === middle ? [[244,279],[305,339],[365,396],[422,595],[628,650],[678,710],[736,773]] :
      face === left ? [[64,153]] : [[865,956]];
    for (const [a,b] of atticPanels) {
      const t = face === middle ? 33 : 16, s = face === middle ? 59 : 46;
      for (const border of [[a,t,b,t+2],[a,s-2,b,s],[a,t+2,a+2,s-2],[b-2,t+2,b,s-2]] as const) {
        facade.block(border, facade.front - .01, facade.front + .045, stone, true);
      }
    }
    for (const [a, b] of piers) {
      facade.pier(a + 1, b - 1, 184, 403, .43);
      facade.block([a, 164, b, 184], .20, .50, stone, true);
      if (face === middle && a > 224 && b < 798) {
        facade.patch([a, 165, b, 181], [a+1, 167, b-1, 180], .505);
      }
      if (face !== middle) {
        for (const y of [433, 456, 479]) facade.block([a, y, b, y + 17], .21, .40, stone, true);
      }
    }
    if (face === middle) {
      universityBay(facade);
      for (const [a, , b] of universityDoors) steps(w, face, (facade.u(a) + facade.u(b)) / 2, 2.55);
    } else {
      const positions = face === left ? [29, 190] : [827, 997];
      for (const x of positions) balcony(w, face, facade.u(x), facade.y(334), 2.54, .91);
    }
  }
  for (const face of [southStep, northStep]) {
    if (!face) continue;
    const side = new StoneFacade(w, face, stone, broad, [1024, 522], [0, 33], .21);
    side.wall([]);
    for (const [t, s, p] of [[64, 79, .27], [79, 92, .17], [404, 412, .38], [412, 425, .22], [510, 522, .10]]) {
      side.belt(t, s, p);
    }
  }
  const endWall = new StoneFacade(w, end, stone, narrow, [576, 450], [0,576], .21);
  const endCols: Column[] = [[26,52],[86,174],[211,238],[281,326],[355,398],[429,473],[504,544]];
  const upperEnd = openings(endCols, [[87,132],[158,202],[226,270],[294,343]]);
  for (const item of upperEnd) {
    const [a, t, b, s] = item.bounds;
    if (a !== 86 || t !== 294) continue;
    item.bounds = [86, t, 126, s];
  }
  endWall.wall([
    ...upperEnd, ...openings([[137,174]], [[294,343]]),
    ...openings([[26,52],[86,174],[211,238],[355,398],[429,473]], [[367,430]]),
    {bounds: [281,367,325,450], door: true}, {bounds: [502,367,547,450], door: true},
  ]);
  for (const [a,b] of [[1,24],[53,84],[175,210],[241,278],[328,353],[400,427],[475,502],[547,575]] as const) {
    endWall.pier(a + 1, b - 1, 153, 343, .43);
    endWall.block([a, 135, b, 153], .21, .50, stone, true);
    endWall.patch([a, 136, b, 150], [a+1, 136, b-1, 150], .505);
  }
  endWall.belt(58, 66, .43);
  endWall.belt(66, 77, .30);
  endWall.belt(77, 83, .18);
  endWall.belt(344, 352, .38);
  endWall.belt(352, 365, .22);
  endWall.belt(432, 450, .12);
  if (back) {
    const yard = new StoneFacade(w, back, stone, narrow, [576,450]);
    const columns: Column[] = [[31,56],[108,133],[185,210],[262,287],[339,364],[416,441],[493,518]];
    yard.wall(openings(columns, [[92,133],[160,201],[229,270],[298,339],[367,408]])
      .map(({bounds: [a,t,b,s]}) => ({bounds:[a,t,b,s], art:[28, t, 50, s]})));
    yard.belt(61, 78, .31);
    yard.belt(345, 361, .24);
  }
  const signMid = -centre.span / 2 + .9 + 13.1 / 2;
  panel(w, centre, w.m.universitySign, signMid, 3.76, .65, 13.1, .61);
}
