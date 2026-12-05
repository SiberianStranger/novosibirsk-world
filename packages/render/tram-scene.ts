import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';
import { tramSeatBack, tramSeatTop } from './tram-seat';
import { tramBoarding, tramModels, tramOccupiedSeats, tramRouteForCar, tramSeats,
  type TramFrame, type TramRideFrame } from '../simulation/tram';
import { tramGauge, tramPoint, tramRailHead, tramRailHalfWidth, tramLocal, tramPhysicalEdges,
  tramServiceRoutes, tramWireHeight } from '../world/tram-track';
import type { StreetMap } from '../world/area';
import { ktm5PantographAnchor, type Ktm5Asset } from './ktm5';

const matte = (color: number) => new T.MeshStandardMaterial({ color, roughness: .85 });
const rail = new T.MeshStandardMaterial({ color: 0x73716d, roughness: .53, metalness: .45 });
rail.name = 'Tram rail steel';
const wire = new T.MeshBasicMaterial({ color: 0x383a33 });
const sleeper = matte(0x554d43);
const support = matte(0x79766d);
const board = matte(0x19434b);
const grey = matte(0x3b3836), tire = matte(0x241f1c), undercarriage = matte(0x34333a);
const rubber = matte(0x182329), cream = matte(0xd9d0aa), red = matte(0xb82b2d);
const blue = matte(0x315a9a), pale = matte(0xe4e5e6);
const floor = matte(0x595853), wall = matte(0xb9b8a7), seat = matte(0x704443), handrail = matte(0xdbb754);
const glass = new T.MeshStandardMaterial({ color: 0xb7d2db, side: T.DoubleSide, transparent: true,
  opacity: .19, depthWrite: false, roughness: .24 });
const lamp = new T.MeshStandardMaterial({ color: 0xffedbb, emissive: 0xf4cf87, emissiveIntensity: .42 });
const tail = new T.MeshStandardMaterial({ color: 0xb33c2b, emissive: 0x9f241d, emissiveIntensity: .28 });

export function tramCameraOpen(frames: readonly TramFrame[], x: number, y: number, z: number, radius: number) {
  for (const frame of frames) {
    const spec = tramModels[frame.model];
    const [side, along] = tramLocal(frame,x,z);
    if (Math.abs(along) > spec.length / 2 + radius) continue;
    const jamb = frame.doors && frame.model === '71-619K' && side < -spec.width / 2 &&
      side > -spec.width / 2 - spec.doorWidth / 2 - radius - .07 &&
      spec.doors.some(door => Math.abs(Math.abs(along-door) - spec.doorWidth/2) < .16 + radius);
    if (!jamb && Math.abs(side) > spec.width / 2 + radius + .065) continue;
    const floorY = frame.y + Math.tan(frame.grade) * along;
    if (y > floorY + .23 - radius && y < floorY + spec.roof + radius + .14) return false;
  }
  return true;
}

class Parts {
  readonly entries = new Map<T.Material, T.BufferGeometry[]>();
  add(material: T.Material, geometry: T.BufferGeometry) {
    const list = this.entries.get(material) ?? [];
    if (!list.length) this.entries.set(material, list);
    list.push(geometry);
  }
  box(mat: T.Material, x: number, y: number, z: number, w: number, h: number, l: number) {
    if (w <= 0 || h <= 0 || l <= 0) return;
    this.add(mat, new T.BoxGeometry(w, h, l).translate(x, y, z));
  }
  pane(x: number, y: number, z: number, width: number, height: number, side = false) {
    const geometry = new T.PlaneGeometry(width, height);
    if (side) geometry.rotateY(Math.PI / 2);
    this.add(glass, geometry.translate(x, y, z));
  }
  rod(mat: T.Material, a: number[], b: number[], radius: number, segments = 5) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b), delta = end.clone().sub(start), length = delta.length();
    if (length < .01) return;
    const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize());
    const matrix = new T.Matrix4().compose(start.lerp(end, .5), rotation, new T.Vector3(1, 1, 1));
    this.add(mat, new T.CylinderGeometry(radius, radius, length, segments).applyMatrix4(matrix));
  }
  railHead(a: TrackPose, ay: number, b: TrackPose, by: number, lateral: number) {
    const edges = [lateral - tramRailHalfWidth, lateral + tramRailHalfWidth];
    const [a0, a1] = edges.map(offset => tramPoint(a, offset, 0));
    const [b0, b1] = edges.map(offset => tramPoint(b, offset, 0));
    const top = [a0, a1, b0, b1].map(([x, z], i) => [x, i < 2 ? ay : by, z]);
    const bottom = top.map(([x, y, z]) => [x, y - .056, z]);
    const vertices = [...top, ...bottom];
    const geometry = new T.BufferGeometry();
    const indices = [0, 2, 1, 1, 2, 3, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    geometry.setAttribute('position', new T.Float32BufferAttribute(indices.flatMap(i => vertices[i]), 3));
    geometry.computeVertexNormals();
    this.add(rail, geometry);
  }
  finish(parent: T.Group) {
    for (const [material, parts] of this.entries) {
      const geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      if (!geometry) continue;
      const mesh = new T.Mesh(geometry, material);
      mesh.receiveShadow = material !== wire && material !== glass;
      parent.add(mesh);
    }
  }
}

function plate(text: string, color: string, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 384, 64);
  context.fillStyle = '#fff0bd';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 39px sans-serif';
  context.fillText(text, 192, 34, 367);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map: texture });
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), material);
  return { mesh, set(label: string) {
    if (label === text) return;
    text = label;
    context.fillStyle = color; context.fillRect(0, 0, 384, 64);
    context.fillStyle = '#fff0bd'; context.fillText(text, 192, 34, 367);
    texture.needsUpdate = true;
  } };
}

function modelOf(entry: TramFrame, driver: T.Group, passenger: T.Group, ktm: Ktm5Asset) {
  const spec = tramModels[entry.model], early = entry.model === '71-605';
  const shell = new T.Group(), carrier = new T.Group(), inside = new T.Group();
  const outer = early ? red : blue, upper = early ? cream : pale;
  const hw = spec.width / 2, hl = spec.length / 2;
  const parts = new Parts(), cabin = new Parts();
  const trucks = [new T.Group(), new T.Group()];
  const wheelLayers: T.Group[][] = [];
  carrier.add(shell, ...trucks);
  shell.add(inside);
  if (!early) parts.box(grey, 0, .54, 0, spec.width - .18, .18, spec.length - .28);
  parts.box(floor, 0, spec.floor - .06, 0, spec.width - .1, .12, spec.length - .16);
  const headY = early ? 2.84 : 2.85;
  if (!early) {
    parts.box(upper, 0, spec.roof - .12, 0, spec.width, .21, spec.length - .045);
    parts.box(upper, 0, spec.roof - .04, 0, spec.width - .39, .08, spec.length - .12);
    parts.box(undercarriage, 0, spec.roof + .05, -1.8, 1.34, .13, 2.18);
    parts.box(early ? cream : blue, 0, .60, 0, spec.width - .29, .31, 4.3);
    for (const end of [-1, 1]) {
      const z = hl * end;
      parts.box(outer, 0, 1.05, z, spec.width, 1.17, .13);
      parts.box(upper, 0, headY, z, spec.width, .28, .13);
      parts.box(rubber, 0, 2.12, z, .074, 1.20, .12);
      for (const x of [-hw + .07, hw - .07]) parts.box(upper, x, 2.10, z, .14, 1.25, .15);
      for (const x of [-hw / 2, hw / 2]) parts.pane(x * .94, 2.11, z + end * .043, hw - .19, 1.10);
      parts.box(tire, 0, .55, z + end * .085, spec.width - .09, .16, .25);
      for (const x of [-.88, .88]) {
        if (early) parts.rod(end > 0 ? lamp : tail, [x, .93, z], [x, .93, z + end * .093], .12, 12);
        else parts.box(end > 0 ? lamp : tail, x, .99, z + end * .083, .36, .17, .045);
        parts.box(tail, x, 1.26, z + end * .08, .14, .07, .05);
      }
    }
  }
  if (early) shell.add(ktm.body.clone(true));
  const sign = plate(entry.route, '#1d2c30', early ? 1.36 : 1.69, .245);
  sign.mesh.position.set(0, headY, hl + .073);
  shell.add(sign.mesh);
  const number = plate(entry.number, early ? '#b82b2d' : '#315a9a', .53, .16);
  number.mesh.position.set(-hw - .014, 1.29, 4.8);
  number.mesh.rotation.y = -Math.PI / 2;
  shell.add(number.mesh);
  const rearSign = plate(entry.route, '#1d2c30', .45, .22);
  rearSign.mesh.position.set(0, headY, -hl - .073);
  rearSign.mesh.rotation.y = Math.PI;
  shell.add(rearSign.mesh);

  const doors: { group: T.Group; center: number; half: number; sign: number; pivot: number }[] = [];
  if (!early) for (const side of [-1, 1]) {
    const x = hw * side;
    const bounds = side < 0 ? [-hl, ...spec.doors.flatMap(d => [d - spec.doorWidth / 2, d + spec.doorWidth / 2]), hl]
      : [-hl, hl];
    for (let i = 1; i < bounds.length; i += 2) {
      const a = bounds[i-1], b = bounds[i], span = b - a, center = (a+b)/2;
      parts.box(outer, x, 1.13, center, .105, 1.04, span);
      parts.box(upper, x, 2.84, center, .11, .27, span);
      parts.box(upper, x, .63, center, .14, .25, span);
      if (early) for (let y = .87; y < 1.58; y += .107)
        parts.box(outer, x + side * .064, y, center, .026, .023, Math.max(0, span - .07));
      const count = Math.max(1, Math.round(span / 1.27));
      for (let j = 0; j <= count; ++j) {
        const z = a + j * span / count;
        parts.box(upper, x, 2.16, z, .115, 1.24, .078);
        if (j === count) continue;
        const next = a + (j+.5) * span / count, width = span / count - .088;
        if (width > .06) {
          parts.pane(x, 2.17, next, width, 1.12, true);
          parts.box(rubber, x + side * .012, 2.54, next, .043, .038, width);
        }
      }
    }
  }
  for (const center of spec.doors) {
    const half = spec.doorWidth / 2, width = half - .022;
    if (!early) parts.box(upper, -hw, 2.8, center, .15, .18, spec.doorWidth);
    if (!early) for (const factor of [-1, 1]) {
      const group = new T.Group(), panel = new Parts();
      const pivot = center + factor * half;
      group.position.set(-hw - .043, 0, pivot);
      const z = -factor * width / 2;
      panel.box(outer, 0, 1.24, z, .091, .76, width);
      panel.box(upper, 0, 2.62, z, .091, .10, width);
      panel.box(rubber, 0, 2.14, z - width * .46, .09, .89, .038);
      panel.box(rubber, 0, 2.14, z + width * .46, .09, .89, .038);
      panel.pane(0, 2.14, z, width - .067, .88, true);
      panel.finish(group);
      doors.push({ group, center, half, sign: factor, pivot });
      shell.add(group);
    }
    for (const [x, y] of [[-hw+.062, spec.firstStep], [-hw+.30, .49], [-hw+.55, .69]]) {
      parts.box(grey, x, y-.036, center, .25, .072, spec.doorWidth);
    }
  }
  if (early) for (const leaf of ktm.leaves) {
    const group = leaf.group.clone(true);
    group.position.z = leaf.center;
    doors.push({ group, center: leaf.center, half: spec.doorWidth / 2, sign: leaf.sign, pivot: leaf.center });
    shell.add(group);
  }
  parts.finish(shell);
  cabin.box(wall, 0, spec.floor+.07, hl-1.1, spec.width-.17, .15, .24);
  cabin.box(grey, 0, spec.floor + .53, hl-.62, spec.width - .18, .17, .62);
  cabin.box(wall, 0, spec.roof-.31, 0, spec.width-.23, .08, spec.length-.26);
  for (const row of tramSeats(entry.model)) {
    cabin.box(seat, row.x, spec.floor+tramSeatTop-.045, row.z-.018, .46, .09, .48);
    cabin.box(seat, row.x, spec.floor+tramSeatTop+.23, row.z+tramSeatBack-.043, .46, .46, .086);
    cabin.box(grey, row.x, spec.floor+.19, row.z-.075, .09, .365, .093);
  }
  for (const x of [-.48, .48]) {
    cabin.rod(handrail, [x, 2.52, -hl+.55], [x, 2.52, hl-1.55], .024);
    for (let z = -5.6; z < 6; z += 2.05) cabin.rod(handrail, [x, spec.floor+.07, z], [x, 2.56, z], .023);
  }
  cabin.finish(inside);
  for (const rider of tramOccupiedSeats(entry.model)) {
    const npc = passenger.clone(true);
    npc.position.set(rider.x, spec.floor, rider.z);
    inside.add(npc);
  }
  const operator = driver.clone(true);
  operator.position.set(.41,spec.floor,hl-1.4);
  inside.add(operator);
  for (const [i, truck] of trucks.entries()) {
    if (early) {
      truck.add(ktm.trucks[i].clone(true));
      wheelLayers.push([]);
      continue;
    }
    const machinery = new Parts();
    machinery.box(undercarriage, 0, .36, 0, spec.width - .17, .31, spec.truckBase+1.02);
    machinery.box(grey, 0, .49, 0, 1.27, .27, .82);
    const wheels: T.Group[] = [];
    for (const z of [-spec.truckBase/2,spec.truckBase/2]) {
      const group = new T.Group(), wheelsParts = new Parts();
      for (const x of [-tramGauge/2, tramGauge/2]) {
        wheelsParts.rod(tire, [x-.10,0,0], [x+.10,0,0], spec.wheelRadius, 14);
        wheelsParts.rod(rail, [x-.11,0,0], [x+.11,0,0], .245, 14);
        wheelsParts.rod(grey, [x-.13,0,0], [x+.13,0,0], .088, 10);
        wheelsParts.box(rail, x, .14, .14, .13, .031, .036);
      }
      wheelsParts.finish(group);
      group.position.set(0,spec.wheelRadius,z);
      truck.add(group);
      wheels.push(group);
    }
    machinery.finish(truck);
    wheelLayers.push(wheels);
  }
  const panto = new T.Group();
  const carbon = new T.Mesh(new T.BoxGeometry(1.45,.045,.09), rubber);
  const linkGeometry = new T.CylinderGeometry(.044,.044,1,6);
  const arms = Array.from({length: 8}, () => new T.Mesh(linkGeometry, grey));
  const sourcePantograph = early ? ktm.pantograph.clone(true) : undefined;
  if (sourcePantograph) {
    sourcePantograph.matrixAutoUpdate = false;
    panto.add(sourcePantograph);
  } else {
    panto.add(...arms, carbon);
  }
  carrier.add(panto);
  const link = (mesh: T.Mesh, a: T.Vector3, b: T.Vector3) => {
    const vec = b.clone().sub(a);
    mesh.position.copy(a).lerp(b,.5);
    mesh.scale.y=vec.length();
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),vec.normalize());
  };
  let angle = 0, opened = 0;
  return { carrier, shell, update(frame: TramFrame, dt: number, close: boolean, usable: readonly number[],
                                  height: (x: number,z: number) => number) {
    shell.position.set(frame.x, frame.y + frame.heave, frame.z);
    shell.rotation.set(-frame.grade + frame.pitch, frame.yaw, frame.roll, 'YXZ');
    inside.visible = close;
    sign.set(`${frame.route}   ${frame.destination}`);
    angle += frame.speed * dt / spec.wheelRadius;
    [frame.front,frame.rear].forEach((bogie,i) => {
      trucks[i].position.set(bogie.x,bogie.y,bogie.z);
      trucks[i].rotation.set(-frame.grade, bogie.yaw, 0, 'YXZ');
      for (const group of wheelLayers[i]) group.rotation.x=-angle;
    });
    opened += Math.sign(Number(usable.length>0)-opened) * Math.min(Math.abs(Number(usable.length>0)-opened),dt*2.4);
    for (const item of doors) {
      const progress=usable.includes(item.center)||!frame.doors ? opened : 0;
      item.group.position.z=item.pivot+(early ? item.sign*item.half*progress : 0);
      if (early) item.group.position.x = -.045 * Math.min(1, progress * 4);
      item.group.rotation.y=early ? 0 : item.sign*progress*1.42;
    }
    const anchor = early ? ktm5PantographAnchor : -1.8;
    const contact=tramRouteForCar(frame.id).sample(frame.s + anchor);
    shell.updateMatrixWorld(true);
    panto.position.copy(shell.localToWorld(new T.Vector3(0, early ? spec.roof : 0, anchor)));
    panto.rotation.y=frame.yaw;
    const [cx,cz]=tramLocal({x:panto.position.x,z:panto.position.z,yaw:frame.yaw},contact.x,contact.z);
    const top=tramRailHead(height, contact)+tramWireHeight-panto.position.y;
    if (sourcePantograph) {
      const height = ktm.pantographHeight;
      sourcePantograph.matrix.set(
        1, cx / height, 0, 0,
        0, top / height, 0, 0,
        0, cz / height, .78, 0,
        0, 0, 0, 1,
      );
      sourcePantograph.matrixWorldNeedsUpdate = true;
      return;
    }
    const middle=(spec.roof+top)/2;
    for (const [i,side] of [-1,1].entries()) {
      const x=side*.53;
      link(arms[i*4],new T.Vector3(x,spec.roof+.06,-.65),new T.Vector3(x+cx/2,middle,.84+cz/2));
      link(arms[i*4+1],new T.Vector3(x,spec.roof+.06,.65),new T.Vector3(x+cx/2,middle,-.84+cz/2));
      link(arms[i*4+2],new T.Vector3(x+cx/2,middle,.84+cz/2),new T.Vector3(x+cx,top,cz));
      link(arms[i*4+3],new T.Vector3(x+cx/2,middle,-.84+cz/2),new T.Vector3(x+cx,top,cz));
    }
    carbon.position.set(cx,top,cz);
  } };
}

type TrackPose = { x: number; z: number; yaw: number };
type Segment = { start: TrackPose; end: TrackPose; sleepers: TrackPose[]; poles: TrackPose[] };
type Chunk = { x: number; z: number; segments: Segment[]; signs: TrackPose[]; group?: T.Group; ready?: string;
  revision?: number };
const chunkSize = 192;
const keyOf = (x: number, z: number) => `${Math.floor(x/chunkSize)}/${Math.floor(z/chunkSize)}`;

export function createTramScene(map: StreetMap, driver: T.Group, passenger: T.Group, ktm: Ktm5Asset) {
  const root = new T.Group();
  root.name = 'January 2022 tram tracks and cars';
  const chunks = new Map<string, Chunk>(), models = new Map<string, ReturnType<typeof modelOf>>();
  const ground = { height: (x: number,z: number) => map.elevation(x,z),
    covered: (x:number,z:number) => map.covered(x,z), open: (x:number,z:number,radius:number) => map.open(x,z,radius) };
  const chunkAt = (x: number,z: number) => {
    const key = keyOf(x,z);
    let chunk=chunks.get(key);
    if (!chunk) {
      chunk = { x: (Math.floor(x/chunkSize)+.5)*chunkSize, z: (Math.floor(z/chunkSize)+.5)*chunkSize,
        segments:[],signs:[] };
      chunks.set(key,chunk);
    }
    return chunk;
  };
  const emittedEdges = new Set<string>();
  const wayDistance = new Map<number, number>();
  for (const { id, way, points: [[ax, az], [bx, bz]] } of tramPhysicalEdges) {
    const length = Math.hypot(bx - ax, bz - az);
    if (length <= .02 || emittedEdges.has(id)) continue;
    emittedEdges.add(id);
    const chainage = wayDistance.get(way.id) ?? 0;
    const yaw = Math.atan2(bx - ax, bz - az);
    const point = (at: number): TrackPose => ({
      x: ax + (bx - ax) * at / length, z: az + (bz - az) * at / length, yaw,
    });
    const spaced = (start: number, end: number, gap: number) => {
      const positions: TrackPose[] = [];
      for (let at = Math.ceil((chainage + start) / gap) * gap; at < chainage + end; at += gap)
        positions.push(point(at - chainage));
      return positions;
    };
    const count = Math.ceil(length / 3);
    for (let j = 0; j < count; ++j) {
      const from = j * length / count, to = (j + 1) * length / count;
      const mid = point((from + to) / 2);
      chunkAt(mid.x,mid.z).segments.push({
        start: point(from), end: point(to), sleepers: spaced(from, to, 2.4),
        poles: way.service ? [] : spaced(from + .01, to, 42),
      });
    }
    wayDistance.set(way.id, chainage + length);
  }
  const stopIds = new Set<string>();
  for (const route of tramServiceRoutes.values()) for (const stop of route.stops) {
    if (stopIds.has(stop.id)) continue;
    stopIds.add(stop.id);
    const pose = route.sample(stop.distance);
    chunkAt(pose.x, pose.z).signs.push(pose);
  }
  function prepare(chunk: Chunk) {
    const revision = map.regional?.revision ?? 0;
    if (chunk.revision === revision) return;
    chunk.revision = revision;
    const active = chunk.segments.filter(({ start, end }) =>
      map.covered(start.x, start.z) && map.covered(end.x, end.z));
    const key = active.map(({ start }) => `${start.x}/${start.z}`).join('|');
    if (chunk.ready === key) return;
    if (chunk.group) {
      root.remove(chunk.group);
      chunk.group.traverse(item => { if (item instanceof T.Mesh) item.geometry.dispose(); });
      chunk.group = undefined;
    }
    chunk.ready = key;
    if (!active.length) return;
    const parts = new Parts();
    const head = (pose: TrackPose) => tramRailHead(ground.height, pose);
    function layRail(a: TrackPose, ay: number, b: TrackPose, by: number, depth = 0) {
      const midpoint = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: a.yaw };
      const y = head(midpoint);
      if (depth < 4 && Math.abs(y - (ay + by) / 2) > .009) {
        layRail(a, ay, midpoint, y, depth + 1);
        layRail(midpoint, y, b, by, depth + 1);
        return;
      }
      for (const side of [-1, 1]) parts.railHead(a, ay, b, by, side * tramGauge / 2);
      parts.rod(wire, [a.x, ay + tramWireHeight, a.z], [b.x, by + tramWireHeight, b.z], .017, 4);
    }
    for (const { start, end, sleepers, poles } of active) {
      layRail(start, head(start), end, head(end));
      for (const p of sleepers) {
        if (map.ground(p.x, p.z) === 'asphalt') continue;
        const [x1,z1] = tramPoint(p,-1.14,0), [x2,z2] = tramPoint(p,1.14,0), y = head(p);
        parts.rod(sleeper,[x1,y-.065,z1],[x2,y-.065,z2],.075,4);
      }
      for (const p of poles) {
        const [x,z] = tramPoint(p,2.45,0);
        if (!map.open(x,z,.21)) continue;
        const y = ground.height(x,z), top = head(p) + tramWireHeight;
        parts.rod(support,[x,y,z],[x,top+.55,z],.099,7);
        parts.rod(support,[x,top+.4,z],[p.x,top+.13,p.z],.037);
        parts.rod(wire,[p.x,top+.13,p.z],[p.x,top,p.z],.018);
      }
    }
    for (const pose of chunk.signs) {
      const [x,z] = tramPoint(pose,-2.66,2);
      if (!map.covered(x,z) || !map.open(x,z,.21)) continue;
      const y = ground.height(x,z);
      parts.rod(support,[x,y,z],[x,y+2.55,z],.052,7);
      parts.box(board,x,y+2.42,z,.36,.32,.06);
    }
    chunk.group = new T.Group();
    parts.finish(chunk.group);
    root.add(chunk.group);
  }
  function update(focus: {x:number;z:number}, frames: readonly TramFrame[], dt: number) {
    const visible = new Set<string>(frames.map(frame => frame.id));
    for (const [id, model] of models) model.carrier.visible=visible.has(id);
    for (const frame of frames) {
      let model=models.get(frame.id);
      if (!model){model=modelOf(frame,driver,passenger,ktm);models.set(frame.id,model);root.add(model.carrier);}
      model.carrier.visible=true;
      const distance=Math.hypot(frame.x-focus.x,frame.z-focus.z);
      model.update(frame,dt,distance<110,tramBoarding(frame,ground).map(place=>place.door),ground.height);
    }
    for (const chunk of chunks.values()) {
      const distance=Math.hypot(chunk.x-focus.x,chunk.z-focus.z);
      if (distance<545) prepare(chunk);
      if (chunk.group) chunk.group.visible=distance<545;
      if (chunk.group && distance>740) {
        root.remove(chunk.group);
        chunk.group.traverse(item => {if (item instanceof T.Mesh)item.geometry.dispose();});
        chunk.group=undefined;
        chunk.ready=undefined;
        chunk.revision=undefined;
      }
    }
  }
  function view(ride: TramRideFrame, orbit: PassengerOrbit) {
    const {frame,cab}=ride;
    const spec=tramModels[frame.model];
    const group=models.get(frame.id)?.shell;
    if (!group) return null;
    group.updateMatrixWorld(true);
    const eye=cab.seat===undefined ? cab.squatting ? .95 : 1.54 : 1.29;
    const view=passengerCamera(cab.x,spec.floor,cab.z,cab.yaw,orbit,0,
      (x,y,z)=>Math.abs(x)<spec.width/2-.075 && y>spec.floor && y<spec.roof-.25 && Math.abs(z)<spec.length/2-.24,eye);
    const actorRotation=group.getWorldQuaternion(new T.Quaternion())
      .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),cab.yaw));
    return {...view, position:group.localToWorld(view.position), target:group.localToWorld(view.target),
      actor:group.localToWorld(view.actor), actorRotation, yaw:frame.yaw+cab.yaw};
  }
  return {root,update,view, emissiveMaterials: [lamp, tail, ...ktm.lamps],
    passengerSeat:passenger.userData.tramSeat as unknown};
}
