import * as THREE from 'three';
import {academyParking,academyIslandWidth,academyIslandTop} from '../world/academy-parking';
import { insideSurface, type Point, type Square, type Way } from '../world/area';
import { makeCrossingPaint } from '../world/pedestrian-crossings';
import { DetailBatch } from './district-batch';
import { withFilteredRoadPaint } from './street-ground-material';

type Axis = 0 | 1;
type Section = { id: string; axis: Axis; range: [number, number]; lanes: number; twoWay?: boolean };
type Vec = [number, number, number];
type Arrow = 'left' | 'forward' | 'right';

const southbound = ['91833465', '1026597862', '173302579'];
const northbound = ['173152688', '1026597859', '173152691'];
const sections: Section[] = [
  { id: southbound[0], axis: 1, range: [-328, -230], lanes: 3 },
  { id: southbound[1], axis: 1, range: [-195, -109], lanes: 5 },
  { id: southbound[2], axis: 1, range: [-109, 186], lanes: 5 },
  { id: northbound[0], axis: 1, range: [-328, -229], lanes: 3 },
  { id: northbound[1], axis: 1, range: [-203, -56], lanes: 3 },
  { id: northbound[2], axis: 1, range: [-56, 182], lanes: 3 },
  { id: '173152696', axis: 1, range: [-195, -60], lanes: 2 },
  { id: '25657620', axis: 0, range: [-70, -15], lanes: 2, twoWay: true },
  { id: '54179104', axis: 0, range: [46, 239], lanes: 2, twoWay: true },
  { id: '138362440', axis: 0, range: [-182, -89], lanes: 8, twoWay: true },
  { id: '1106504813', axis: 0, range: [-210, -52], lanes: 1 },
];

const marksByWay = new Map(sections.map((section) => [`way/${section.id}`, section]));
export function hasCentralLaneMarkings(way: Way, point: Point): boolean {
  const section = marksByWay.get(way.id);
  return !!section && point[section.axis] >= section.range[0] && point[section.axis] <= section.range[1];
}

function roadIndex(world: Pick<Square, 'roads'>) {
  return new Map(world.roads.map((way) => [way.id, way]));
}

function roadAt(way: Way | undefined, axis: Axis, station: number, lateral = 0): Point | undefined {
  if (!way) return undefined;
  for (let i = 1; i < way.points.length; i++) {
    const a = way.points[i - 1], b = way.points[i];
    if (station < Math.min(a[axis], b[axis]) || station > Math.max(a[axis], b[axis]) || a[axis] === b[axis]) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const t = (station - a[axis]) / (b[axis] - a[axis]);
    return [a[0] + dx * t - dz / length * lateral, a[1] + dz * t + dx / length * lateral];
  }
  return undefined;
}

function avenueAt(roads: ReturnType<typeof roadIndex>, ids: string[], z: number, lateral = 0) {
  for (const id of ids) {
    const point = roadAt(roads.get(`way/${id}`), 1, z, lateral);
    if (point) return point;
  }
  return undefined;
}

/** Connected asphalt in the open intersection and along the two centerline ribbons. */
export function centralAvenuePavement(world: Pick<Square, 'roads'>): Point[] {
  const roads = roadIndex(world);
  const west: Point[] = [], east: Point[] = [];
  for (let z = -220; z <= 184; z += 4) {
    const a = avenueAt(roads, southbound, z);
    const b = avenueAt(roads, northbound, z, 9.1);
    if (a && b) {
      west.push(a);
      east.push(b);
    }
  }
  return [...west, ...east.reverse()];
}

class Paint {
  private vertices: number[] = [];
  private widths: number[] = [];
  constructor(private readonly color: number, private readonly y: number) {}

  triangle(a: Point, b: Point, c: Point, width = .65) {
    const [u, v] = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? [c, b] : [b, c];
    for (const [x, z] of [a, u, v]) {
      this.vertices.push(x, this.y, z);
      this.widths.push(width);
    }
  }

  stripe(a: Point, b: Point, width: number) {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (length < 1e-4) return;
    const x = dz * width / (2 * length), z = -dx * width / (2 * length);
    const p: Point = [a[0] + x, a[1] + z], q: Point = [b[0] + x, b[1] + z];
    const r: Point = [b[0] - x, b[1] - z], s: Point = [a[0] - x, a[1] - z];
    this.triangle(p, q, r,width);
    this.triangle(p, r, s,width);
  }

  mesh(name: string) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    geometry.setAttribute('roadPaintWidth',new THREE.Float32BufferAttribute(this.widths,1));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, withFilteredRoadPaint(new THREE.MeshLambertMaterial({ color: this.color })));
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function line(paint: Paint, track: (s: number) => Point | undefined, range: [number, number],
  dash: number, gap: number, width: number) {
  const [start, end] = range;
  for (let station = start; station < end; station += dash + gap) {
    const a = track(station), b = track(Math.min(station + dash, end));
    if (a && b) paint.stripe(a, b, width);
  }
}

const arrows: Record<Arrow, Point[]> = {
  forward: [[-0.06,-0.32],[0.06,-0.32],[0.06,0.10],[0.17,0.10],[0,0.33],[-0.17,0.10],[-0.06,0.10]],
  left: [[0.09,-0.32],[0.22,-0.32],[0.22,0.12],[0.16,0.22],[-0.08,0.22],[-0.08,0.33],[-0.34,0.15],[-0.08,-0.02],[-0.08,0.10],[0.07,0.10],[0.09,0.05]],
  right: [],
};
arrows.right = arrows.left.map(([x, y]) => [-x, y]);

function roadArrow(paint: Paint, center: Point, kind: Arrow, turn: number) {
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const project = ([x, y]: Point): Point => [center[0] + cos * x * 1.4 + sin * y * 4.8,
    center[1] + sin * x * 1.4 - cos * y * 4.8];
  const contour = arrows[kind].map(([x, y]) => new THREE.Vector2(x, y));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, []))
    paint.triangle(...([a, b, c].map((index) => project(arrows[kind][index])) as [Point, Point, Point]));
}

function paintRoads(root: THREE.Group, world: Square, roads: ReturnType<typeof roadIndex>) {
  const gray = new Paint(0xbdbcae, 0.069);
  const amber = new Paint(0xb29856, 0.070);
  const parking = new Paint(0xa6a79f, 0.057);
  const zebra = new Paint(0xd6d3c4, 0.073);
  for (const { stripes } of makeCrossingPaint(world))
    for (const { a, b, width } of stripes) zebra.stripe(a, b, width);
  for (const section of sections) {
    const way = roads.get(`way/${section.id}`);
    if (!way) continue;
    const lane = way.width / section.lanes;
    const mark = (offset: number, dash: number, gap: number, width = 0.13) =>
      line(gray, (s) => roadAt(way, section.axis, s, offset), section.range, dash, gap, width);
    for (let i = 1; i < section.lanes; i++) {
      const offset = (i - section.lanes / 2) * lane;
      if (section.twoWay && offset === 0) {
        mark(-0.13, 3, 5, 0.10);
        mark(0.13, 3, 5, 0.10);
      } else mark(offset, 3, 6);
    }
    if (section.axis === 1 || section.lanes === 1) {
      mark(-way.width / 2 + 0.28, 5, 0, 0.12);
      mark(way.width / 2 - 0.28, 5, 0, 0.12);
    }
  }
  for (const offset of [1.75, 3.25, 4.18])
    line(amber, (z) => avenueAt(roads, northbound, z, offset), [-168, -75], 0.84, 0.96, 0.115);
  const paintIsland = (a: Point, b: Point, tip: Point) => {
    gray.stripe(a, b, 0.16);
    gray.stripe(a, tip, 0.16);
    gray.stripe(b, tip, 0.16);
    for (let t = 0.14; t < 0.91; t += 0.10) {
      const along = (p: Point, s: number): Point => [THREE.MathUtils.lerp(p[0], tip[0], s), THREE.MathUtils.lerp(p[1], tip[1], s)];
      gray.stripe(along(a, t), along(b, t + 0.08), 0.16);
    }
  };
  paintIsland([26.4,-114.0], [30.0,-114.0], [15.6,-181.0]);
  for (const z of [-178, -153]) {
    for (const offset of [-3.2, 0, 3.2]) {
      const position = avenueAt(roads, northbound, z, offset);
      if (position) roadArrow(gray, position, offset > 0 && z === -178 ? 'right' : 'forward', -0.16);
    }
    const branch = roadAt(roads.get('way/173152696'), 1, z);
    if (branch) roadArrow(gray, branch, 'left', -0.20);
  }

  const forecourt = world.surfaces.find((surface) => surface.id === 'way/25657586');
  if (forecourt) {
    const parkingRows: [Point, Point, number][] = [
      [[-30.1,-102.0], [-21.0,-37.5], 1],
      [[-14.7,-110.5], [-3.7,-36.5], 1],
      [[4.5,-107.0], [16.6,-36.2], -1],
    ];
    for (const [a, b, side] of parkingRows) {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      const lateral: Point = [side * dz / len, -side * dx / len];
      for (let d = 0; d <= len; d += 2.55) {
        const p: Point = [a[0] + dx / len * d, a[1] + dz / len * d];
        const q: Point = [p[0] + lateral[0] * 4.85, p[1] + lateral[1] * 4.85];
        if (insideSurface(...p, forecourt) && insideSurface(...q, forecourt)) parking.stripe(p, q, 0.12);
      }
    }
  }
  const academy=academyParking(world.surfaces);
  if(academy){
    const center=academy.at((academy.start+academy.end)/2,0), base=.029;
    const strip=new THREE.Mesh(new THREE.BoxGeometry(academyIslandWidth,academyIslandTop-base,academy.end-academy.start),
      new THREE.MeshStandardMaterial({color:0xaaa7a0,roughness:.96}));
    strip.name='Academy parking raised paved median';strip.position.set(center[0],(academyIslandTop+base)/2,center[1]);
    strip.rotation.y=academy.yaw;root.add(strip);
    const blue=new Paint(0x6790ac,.058),white=new Paint(0xc7c5b9,.059);
    for(const side of [-1,1]){
      const inside=academyIslandWidth/2+.20, outside=academy.halfWidth-.28;
      const advance=(outside-inside)/Math.tan(75*Math.PI/180);
      for(let s=academy.start+4;s<academy.end-3;s+=2.65){
        white.stripe(academy.at(s,side*inside),academy.at(s+side*advance,side*outside),.11);
      }
      blue.stripe(academy.at(academy.start+3,side*outside),academy.at(academy.end-2,side*outside),.095);
    }
    root.add(white.mesh('Academy angled parking bays'),blue.mesh('Academy blue parking boundaries'));
  }
  root.add(gray.mesh('Avenue, Ordzhonikidze and Lenina lane markings'), amber.mesh('Plaza-side amber dashes'), parking.mesh('Marked parking stalls'));
  root.add(zebra.mesh('Mapped pedestrian crossing paint'));
}

const atHeight = ([x, z]: Point, y: number): Vec => [x, y, z];
const mix = (a: Vec, b: Vec, t: number): Vec => [
  THREE.MathUtils.lerp(a[0], b[0], t), THREE.MathUtils.lerp(a[1], b[1], t), THREE.MathUtils.lerp(a[2], b[2], t),
];

export function makeRoadscape(world: Square, addLamp?: (lamp: import('./weather/night-lights').StreetLamp) => void) {
  const roads = roadIndex(world);
  const root = new THREE.Group();
  root.name = 'Central roadscape';
  paintRoads(root, world, roads);
  const structures = new DetailBatch(), wiring = new DetailBatch();
  const pole = new THREE.MeshStandardMaterial({ color: 0x8a8e88, roughness: 0.86 });
  const footing = new THREE.MeshStandardMaterial({ color: 0xc0c0b4, roughness: 0.98 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xe4ddca, roughness: 0.49, emissive: 0xffbb64, emissiveIntensity: 0 });
  lamp.userData.nightEmission = 2.0;
  function lampLens(position: Vec, size: Vec) {
    structures.box(lamp, position, size);
    addLamp?.({ position: [position[0], position[1] - size[1] / 2 - .07, position[2]] });
  }
  const blue = new THREE.MeshBasicMaterial({ color: 0x265c91 });
  const white = new THREE.MeshBasicMaterial({ color: 0xe5e6d9 });
  const cable = new THREE.MeshBasicMaterial({ color: 0x444944 });
  const garland = new THREE.MeshBasicMaterial({ color: 0x6b6251 });
  const globe = new THREE.MeshBasicMaterial({ color: 0xd5c7a8 });

  function rod(batch: DetailBatch, material: THREE.Material, a: Vec, b: Vec, radius: number, top = radius, sides = 5) {
    const direction = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
    const length = direction.length();
    if (length < 1e-4) return;
    const isCable = batch === wiring;
    const cylinder = new THREE.CylinderGeometry(top, radius, length, isCable ? 4 : sides, 1, isCable);
    cylinder.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    batch.add(material, cylinder, mix(a, b, 0.5));
  }

  function hang(material: THREE.Material, a: Vec, b: Vec, sag: number, radius: number, pieces: number) {
    const point = (t: number): Vec => {
      const v = mix(a, b, t);
      v[1] -= 4 * sag * t * (1 - t);
      return v;
    };
    for (let i = 0; i < pieces; i++) rod(wiring, material, point(i / pieces), point((i + 1) / pieces), radius);
    return point;
  }

  function mast(point: Point, height: number, arm: number) {
    rod(structures, footing, atHeight(point, 0.045), atHeight(point, 0.92), 0.19, 0.15, 8);
    rod(structures, pole, atHeight(point, 0.92), atHeight(point, height), 0.12, 0.07, 8);
    if (arm === 0) return;
    const [x, z] = point;
    const elbow: Vec = [x + arm * 0.41, height + 0.54, z];
    const tip: Vec = [x + arm, height + 0.67, z];
    rod(structures, pole, atHeight(point, height - 0.72), elbow, 0.064, 0.049);
    rod(structures, pole, elbow, tip, 0.049, 0.032);
    structures.box(pole, tip, [0.55, 0.105, 0.23]);
    lampLens([tip[0], tip[1] - 0.062, tip[2]], [0.41, 0.028, 0.17]);
  }

  const supports = [-283,-232,-187,-144,-101,-55,-12,32,78,125,171];
  let previous: Vec[] = [];
  const plazaGarland: Point[] = [];
  for (const [index, z] of supports.entries()) {
    const west = avenueAt(roads, southbound, z, index < 2 ? 6.8 : 10.0);
    const east = avenueAt(roads, northbound, z, 10.55);
    if (!west || !east) continue;
    mast(west, index % 2 === 0 ? 9.2 : 7.9, index % 2 === 0 ? 2.05 : 0);
    mast(east, index % 2 === 1 ? 9.6 : 7.95, index % 2 === 1 ? -2.4 : 0);
    const span = hang(cable, atHeight(west, 7.72), atHeight(east, 7.74), 0.38, 0.009, 7);
    const contact: Vec[] = [];
    for (const route of [southbound, northbound]) for (const lateral of [2.89, 3.51]) {
      const track = avenueAt(roads, route, z, lateral);
      if (!track) continue;
      const point = atHeight(track, 6.04);
      contact.push(point);
      const t = THREE.MathUtils.clamp((track[0] - west[0]) / (east[0] - west[0]), 0, 1);
      rod(wiring, cable, span(t), point, 0.006);
    }
    if (contact.length === 4 && previous.length === 4)
      contact.forEach((point, i) => hang(cable, previous[i], point, 0.20, 0.010, 10));
    previous = contact;
    if (index >= 2 && index <= 5) plazaGarland.push(east);
  }

  for (let i = 1; i < plazaGarland.length; i++) {
    const a = plazaGarland[i - 1], b = plazaGarland[i];
    const strand = hang(garland, atHeight(a, 7.03), atHeight(b, 7.03), 0.42, 0.010, 12);
    hang(garland, atHeight(a, 6.77), atHeight(b, 6.77), 0.46, 0.007, 12);
    for (let bulb = 1; bulb <= 23; bulb++) {
      const top = strand(bulb / 24);
      const bottom: Vec = [top[0], top[1] - (bulb % 3 === 1 ? 0.48 : 0.76), top[2]];
      rod(wiring, garland, top, bottom, 0.005);
      if (bulb % 3 !== 1) wiring.add(globe, new THREE.SphereGeometry(0.056, 6, 4), bottom);
    }
  }

  function signalPlate(point: Point, y: number, kind: Arrow, face: number) {
    const [x, z] = point;
    structures.box(pole, [x, y, z], [1.06, 1.06, 0.065], face);
    const front = (u: number, v: number, d: number): Vec => [x + Math.cos(face) * u + Math.sin(face) * d,
      y + v, z - Math.sin(face) * u + Math.cos(face) * d];
    structures.add(blue, new THREE.PlaneGeometry(0.98, 0.98), front(0, 0, 0.034), face);
    const shape = new THREE.Shape(arrows[kind].map(([u, v]) => new THREE.Vector2(u, v)));
    structures.add(white, new THREE.ShapeGeometry(shape), front(0, 0.025, 0.036), face);
    for (const u of [-0.37, 0.37]) for (const v of [-0.32,-0.20,-0.08])
      structures.add(white, new THREE.PlaneGeometry(0.033, 0.063), front(u, v, 0.036), face);
  }

  const signRows: [Point, Point, number, [number, Arrow][]][] = [
    [[-8,-177], [49,-184], 0.16, [[15.9,'left'],[19.0,'left'],[22.1,'left'],[25.2,'forward'],[28.3,'forward'],[31.4,'forward'],[34.5,'right']]],
    [[-19,-241], [33,-248], Math.PI + 0.18, [[-10.1,'right'],[-6.9,'forward'],[-3.7,'forward']]],
  ];
  for (const [start, end, face, signs] of signRows) {
    const span = hang(cable, atHeight(start, 7.22), atHeight(end, 7.22), 0.22, 0.013, 10);
    mast(start, 7.35, 0);
    mast(end, 7.35, 0);
    for (const [x, kind] of signs) {
      const suspension = span((x - start[0]) / (end[0] - start[0]));
      const point: Point = [x, suspension[2]];
      rod(wiring, cable, suspension, atHeight(point, suspension[1] - 0.19), 0.014);
      signalPlate(point, suspension[1] - 0.72, kind, face);
    }
  }

  for (const point of [[-34,-100],[-33,-180],[50,-181]] as Point[]) {
    mast(point, 15.1, 0);
    const [x, z] = point;
    for (const direction of [-1, 1]) {
      const tip: Vec = [x + direction * 0.75, 14.9, z];
      rod(structures, pole, atHeight(point, 14.9), tip, 0.048);
      structures.box(pole, tip, [0.44, 0.14, 0.39]);
      lampLens([tip[0], tip[1] - 0.08, tip[2]], [0.37, 0.03, 0.30]);
    }
  }
  for (const [id, axis, stations, side] of [
    ['1106504813', 0, [-186,-143,-99,-59], 1],
    ['25657620', 0, [-61,-29], 1],
    ['54179104', 0, [66,111,158,205,248], 1],
  ] as [string, Axis, number[], number][]) {
    for (const station of stations) {
      const way = roads.get(`way/${id}`);
      if (!way) continue;
      const base = roadAt(way, axis, station, side * (way.width / 2 + 2));
      const head = roadAt(way, axis, station, side * (way.width / 2 - 0.35));
      if (!base || !head) continue;
      mast(base, 7.6, 0);
      rod(structures, pole, atHeight(base, 7.18), atHeight(head, 8.03), 0.056, 0.038);
      structures.box(pole, atHeight(head, 8.03), [0.21,0.11,0.55]);
      lampLens(atHeight(head, 7.96), [0.16,0.03,0.42]);
    }
  }
  const aerial = wiring.finish('Trolley contact lines, spans and separate plaza garlands');
  aerial.traverse((part) => {
    part.castShadow = false;
    part.receiveShadow = false;
  });
  root.add(structures.finish('Signal plates and street lighting'), aerial);
  return root;
}
