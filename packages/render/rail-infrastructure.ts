import * as T from 'three';
import { railTileKey, railTileSize, type RailInfrastructure, type RailPlatform, type RailSample, type RailSpan } from '../world/rail-infrastructure';

type XYZ = [number, number, number];
const rail = new T.MeshStandardMaterial({ color: 0x777879, roughness: .49, metalness: .44, side: T.DoubleSide });
const railWeb = new T.MeshStandardMaterial({ color: 0x554741, roughness: .82, side: T.DoubleSide });
const ballast = new T.MeshStandardMaterial({ color: 0x675d53, roughness: 1, side: T.DoubleSide });
const sleeper = new T.MeshStandardMaterial({ color: 0x908c81, roughness: .95 });
const concrete = new T.MeshStandardMaterial({ color: 0x9b9a93, roughness: .88, side: T.DoubleSide });
const platformAsphalt = new T.MeshStandardMaterial({ color: 0x64696a, roughness: .95, side: T.DoubleSide });
const platformEdge = new T.MeshStandardMaterial({ color: 0xd3c5a2, roughness: .87, side: T.DoubleSide });
const steel = new T.MeshStandardMaterial({ color: 0x676b61, metalness: .23, roughness: .75 });
const copper = new T.MeshStandardMaterial({ color: 0x493d34, roughness: .74 });
const whitePaint = new T.MeshStandardMaterial({ color: 0xe9e1d2 });
const redPaint = new T.MeshStandardMaterial({ color: 0xb63831 });
const bridgeSteel = new T.MeshStandardMaterial({ color: 0xb6bfc1, roughness: .69, metalness: .22 });
const unitBox = new T.BoxGeometry(1, 1, 1);
const unitTube = new T.CylinderGeometry(1, 1, 1, 5);
const matrix = new T.Matrix4(), rotation = new T.Quaternion(), origin = new T.Vector3(), scale = new T.Vector3();
const up = new T.Vector3(0, 1, 0), axis = new T.Vector3();

function boxMatrix(x: number, y: number, z: number, width: number, height: number, depth: number, yaw = 0) {
  origin.set(x, y, z);
  rotation.setFromAxisAngle(up, yaw);
  scale.set(width, height, depth);
  return matrix.compose(origin, rotation, scale).clone();
}

function tubeMatrix(a: XYZ, b: XYZ, width: number) {
  axis.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = axis.length();
  origin.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  rotation.setFromUnitVectors(up, axis.normalize());
  scale.set(width, length, width);
  return matrix.compose(origin, rotation, scale).clone();
}

function instances(group: T.Group, transforms: readonly T.Matrix4[], geometry: T.BufferGeometry, material: T.Material) {
  if (!transforms.length) return;
  const object = new T.InstancedMesh(geometry, material, transforms.length);
  transforms.forEach((transform, i) => object.setMatrixAt(i, transform));
  object.computeBoundingSphere();
  group.add(object);
  return object;
}

function sleeperBatches(group: T.Group, transforms: T.Matrix4[]) {
  // The two detailed tiles can contain a whole station throat and yard.
  // Smaller instance bounds let Three omit the ties behind the camera or
  // outside its view without removing ties from either track or LOD.
  const blocks = new Map<string, T.Matrix4[]>();
  if (transforms.length < 512) blocks.set('tile', transforms);
  else for (const transform of transforms) {
    const key = Math.floor(transform.elements[12] / 64) + '/' + Math.floor(transform.elements[14] / 64);
    const block = blocks.get(key);
    if (block) block.push(transform);
    else blocks.set(key, [transform]);
  }
  for (const block of blocks.values()) {
    const mesh = instances(group, block, unitBox, sleeper);
    if (mesh) mesh.name = 'Railway sleepers';
  }
}

type SwitchBlade = { node: number; ways: Map<number, T.Matrix4>; resting: T.Matrix4 };

class Surface {
  private readonly positions: number[] = [];
  constructor(private readonly x: number, private readonly z: number) {}

  triangle(...points: [XYZ, XYZ, XYZ]) {
    for (const p of points) this.positions.push(p[0] - this.x, p[1], p[2] - this.z);
  }

  quad(a: XYZ, b: XYZ, c: XYZ, d: XYZ) {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  addTo(group: T.Group, material: T.Material) {
    if (!this.positions.length) return;
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(this.x, 0, this.z);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

function cross(p: RailSample, side: number, y: number): XYZ {
  return [p.x - p.dz * side, p.y + y, p.z + p.dx * side];
}

function strip(surface: Surface, a: RailSample, b: RailSample, l: number, r: number, yl: number, yr = yl) {
  surface.quad(cross(a, l, yl), cross(a, r, yr), cross(b, r, yr), cross(b, l, yl));
}

function trackCuts(span: RailSpan, step: number) {
  const points = [span.from, span.to];
  const { from, to, way } = span;
  for (let s = (Math.floor(from / step) + 1) * step; s < to; s += step) points.push(s);
  let lo = 0, hi = way.points.length;
  while (lo < hi) {
    const mid = (hi + lo) >> 1;
    if (way.points[mid].s <= from) lo = mid + 1;
    else hi = mid;
  }
  while (lo < way.points.length && way.points[lo].s < to) points.push(way.points[lo++].s);
  return points.sort((a, b) => a - b).filter((s, i, cuts) => !i || s - cuts[i - 1] > 1e-6);
}

function platformGeometry(infra: RailInfrastructure, platform: RailPlatform, deck: Surface, wall: Surface, border: Surface) {
  const ring = platform.polygon;
  const heights = ring.map(p => infra.platformHeight(platform, p.x, p.z));
  const top = (i: number): XYZ => [ring[i].x, heights[i], ring[i].z];
  const { indices, vertices } = infra.platformTriangles(platform);
  const vertex = (i: number): XYZ => [vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]];
  for (let i = 0; i < indices.length; i += 3) deck.triangle(vertex(indices[i]), vertex(indices[i + 1]), vertex(indices[i + 2]));
  const ramp = infra.rampVertices(platform);
  if (ramp) {
    const [[a, b], [c, d]] = ramp as [[XYZ, XYZ], [XYZ, XYZ]];
    wall.quad(a, c, [c[0], c[1] - .3, c[2]], [a[0], a[1] - 1.35, a[2]]);
    wall.quad(b, d, [d[0], d[1] - .3, d[2]], [b[0], b[1] - 1.35, b[2]]);
  }
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const a = top(i), b = top(j);
    wall.quad(a, b, [b[0], b[1] - 1.35, b[2]], [a[0], a[1] - 1.35, a[2]]);
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const nx = (b[2] - a[2]) / len * .045, nz = (a[0] - b[0]) / len * .045;
    border.quad([a[0] - nx, a[1] + .012, a[2] - nz], [b[0] - nx, b[1] + .012, b[2] - nz],
      [b[0] + nx, b[1] + .012, b[2] + nz], [a[0] + nx, a[1] + .012, a[2] + nz]);
  }
}

function geometry(infra: RailInfrastructure, key: string, near: boolean, ownsTrack: (id: number, x: number, z: number) => boolean) {
  const [tx, tz] = key.split(',').map(Number);
  const group = new T.Group();
  const x = tx * railTileSize, z = tz * railTileSize;
  const head = new Surface(x, z), web = new Surface(x, z), bed = new Surface(x, z), deck = new Surface(x, z);
  const wall = new Surface(x, z), border = new Surface(x, z);
  const ties: T.Matrix4[] = [], poles: T.Matrix4[] = [], wire: T.Matrix4[] = [], shelters: T.Matrix4[] = [];
  const fencePosts: T.Matrix4[] = [], fenceRails: T.Matrix4[] = [], switches: SwitchBlade[] = [];
  const approachPiers: T.Matrix4[] = [];
  for (const span of infra.tiles.get(key) ?? []) {
    const { way } = span;
    if (way.structure === 'tunnel') continue;
    const sample = (s: number) => infra.frame(way.id, s)!;
    const approachLift = (p: RailSample) => {
      if(p.x < -3200 || p.x > 300 || p.z < 950 || p.z > 4400)return 0;
      const fitted=infra.fittedHeadAt(way.id,p.s);
      return fitted===undefined?0:p.y-fitted;
    };
    const cuts = trackCuts(span, near ? 3 : 10);
    let a = sample(cuts[0]);
    for (let i = 1; i < cuts.length; i++) {
      const b = sample(cuts[i]);
      if (ownsTrack(way.id, (a.x + b.x) / 2, (a.z + b.z) / 2)) {
        const halfGauge = way.gauge / 2;
        for (const side of [-halfGauge, halfGauge]) {
          const width = near ? .034 : .057;
          strip(head, a, b, side - width, side + width, 0);
          if (near) {
            strip(web, a, b, side - width, side - width, 0, -.13);
            strip(web, a, b, side + width, side + width, -.13, 0);
          }
        }
        const edge = halfGauge + .58, toe = edge + .44;
        strip(bed, a, b, -edge, edge, -.19);
        strip(bed, a, b, -toe, -edge, -.45, -.19);
        strip(bed, a, b, edge, toe, -.19, -.45);
        const raised = way.structure === 'bridge' || Math.min(approachLift(a),approachLift(b))>1.9;
        if (raised) {
          strip(wall, a, b, -edge, -edge, -.18, -.86);
          strip(wall, a, b, edge, edge, -.86, -.18);
          strip(wall, a, b, -edge, edge, -.86);
        }
      }
      a = b;
    }
    if(way.structure==='ground'){
      const interval=36;
      for(let i=Math.ceil(span.from/interval);i*interval<span.to;i++){
        const p=sample(i*interval),lift=approachLift(p);
        if(lift<2.3||!ownsTrack(way.id,p.x,p.z))continue;
        const ground=infra.terrainElevationAt(p.x,p.z);
        const foot=Number.isFinite(ground)?Math.min(ground-.4,p.y-2):p.y-lift-.45;
        const height=p.y-.76-foot;
        if(height<.4)continue;
        const yaw=Math.atan2(-p.dx,-p.dz);
        approachPiers.push(boxMatrix(p.x,foot+height/2,p.z,1.72,height,1.25,yaw),
          boxMatrix(p.x,p.y-.96,p.z,3.18,.41,1.75,yaw));
      }
    }
    if (near) {
      const spacing = way.gauge < 1 ? .68 : .60;
      for (let i = Math.ceil(span.from / spacing - 1e-6); i * spacing < span.to - 1e-6; i++) {
        const p = sample(i * spacing);
        if (ownsTrack(way.id, p.x, p.z)) ties.push(boxMatrix(p.x, p.y - .16, p.z, way.gauge + .9, .13, .23,
          Math.atan2(-p.dx, -p.dz)));
      }
    }
    if (way.electric !== 'contact') continue;
    const contact = way.voltage === 25000 ? 6.15 : 5.8;
    const phase = 12 + way.id % 17;
    const spacing = 53;
    const wireAt = (s: number) => {
      const p = sample(s), n = (s - phase) / spacing, t = n - Math.floor(n);
      const stagger = (Math.floor(n) % 2 ? -1 : 1) * (.18 - .36 * t);
      const contactPoint = cross(p, stagger, contact);
      return { p, contact: contactPoint, messenger: cross(p, stagger, contact + 1.08 - 2.7 * t * (1 - t)) };
    };
    for (let i = Math.ceil((span.from - phase) / spacing); phase + spacing * i < span.to; i++) {
      const s = phase + spacing * i, { p } = wireAt(s);
      if (!ownsTrack(way.id, p.x, p.z)) continue;
      const foot = cross(p, 2.8, -.44), postTop = cross(p, 2.8, contact + 1.48);
      poles.push(tubeMatrix(foot, postTop, .116), tubeMatrix(cross(p, -.44, contact + 1.03), postTop, .052));
      if (near) poles.push(tubeMatrix(cross(p, 2.8, contact - .6), cross(p, .07, contact + 1.03), .034));
    }
    const step = near ? spacing / 6 : spacing / 2;
    const wireCuts = trackCuts(span, near ? 13 : 26);
    if (near) for (let i = Math.ceil((span.from - phase) / step); phase + i * step < span.to; i++) {
      const s = phase + i * step, p = wireAt(s);
      wireCuts.push(s);
      if (ownsTrack(way.id, p.p.x, p.p.z)) wire.push(tubeMatrix(p.contact, p.messenger, .009));
    }
    wireCuts.sort((a, b) => a - b);
    let previous = wireAt(wireCuts[0]);
    for (let i = 1; i < wireCuts.length; i++) {
      if (wireCuts[i] - wireCuts[i - 1] < 1e-6) continue;
      const next = wireAt(wireCuts[i]);
      if (ownsTrack(way.id, (previous.p.x + next.p.x) / 2, (previous.p.z + next.p.z) / 2)) {
        wire.push(tubeMatrix(previous.contact, next.contact, near ? .016 : .034));
        if (near) wire.push(tubeMatrix(previous.messenger, next.messenger, .013));
      }
      previous = next;
    }
  }

  for (const platform of infra.platformTiles.get(key) ?? []) {
    const center = platform.polygon.reduce((p, v) => ({ x: p.x + v.x / platform.polygon.length, z: p.z + v.z / platform.polygon.length }), { x: 0, z: 0 });
    if (railTileKey(center.x, center.z) !== key && platform.polygon.every(p => railTileKey(p.x, p.z) !== key)) continue;
    if (railTileKey(platform.polygon[0].x, platform.polygon[0].z) !== key) continue;
    platformGeometry(infra, platform, deck, wall, border);
    if (platform.visualStyle === 'red-white-fence' && platform.berths[0]) {
      const { wayId } = platform.berths[0], track = infra.ways.get(wayId)!;
      for (let i = 0; i < platform.polygon.length; i++) {
        const a = platform.polygon[i], b = platform.polygon[(i + 1) % platform.polygon.length];
        const length = Math.hypot(a.x - b.x, a.z - b.z);
        if (length < 4) continue;
        const rear = infra.project(track, (a.x + b.x) / 2, (a.z + b.z) / 2);
        if (!rear || rear.distance < platform.berths[0].offset + 1.15) continue;
        const sections = Math.ceil(length / 1.8);
        const aY = infra.platformHeight(platform, a.x, a.z), bY = infra.platformHeight(platform, b.x, b.z);
        for (let j = 0; j < sections; j++) {
          const t = j / sections, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          fencePosts.push(boxMatrix(x, aY + (bY - aY) * t + .525, z, .063, 1.05, .063));
        }
        fenceRails.push(tubeMatrix([a.x, aY + 1.05, a.z], [b.x, bY + 1.05, b.z], .037));
        fenceRails.push(tubeMatrix([a.x, aY + .56, a.z], [b.x, bY + .56, b.z], .019));
      }
    }
    if (!platform.shelter) continue;
    const berth = platform.berths[0];
    const sample = berth && infra.frame(berth.wayId, (berth.from + berth.to) / 2);
    const y = infra.platformHeight(platform, center.x, center.z);
    const yaw = sample ? Math.atan2(sample.dx, sample.dz) : 0;
    shelters.push(boxMatrix(center.x, y + 2.62, center.z, 2.1, .14, 6, yaw));
    for (const along of [-2.45, 2.45]) {
      for (const across of [-.86, .86]) shelters.push(boxMatrix(
        center.x + Math.sin(yaw) * along + Math.cos(yaw) * across, y + 1.26,
        center.z + Math.cos(yaw) * along - Math.sin(yaw) * across, .1, 2.52, .1, yaw));
    }
  }
  if (near) for (const node of infra.junctionTiles.get(key) ?? []) {
    const states = new Map<number, T.Matrix4>();
    for (const id of infra.junctions.get(node) ?? []) {
      const way = infra.ways.get(id)!;
      if (way.structure === 'tunnel') continue;
      const chainage = way.points[way.nodes.indexOf(node)].s;
      const p = infra.sample(id, chainage), q = infra.sample(id, chainage + (chainage > way.length / 2 ? -5 : 5));
      if (!p || !q || !ownsTrack(id, p.x, p.z)) continue;
      states.set(id, tubeMatrix(cross(p, way.gauge / 2 - .035, -.065), cross(q, way.gauge / 2 - .035, -.065), .037));
      if (states.size === 1) {
        const side = cross(p, way.gauge / 2 + .87, -.035);
        shelters.push(boxMatrix(...side, .44, .34, .63, Math.atan2(-p.dz, p.dx)));
      }
    }
    const resting = states.values().next().value;
    if (resting) switches.push({ node, ways: states, resting });
  }
  for (const crossing of infra.crossingTiles.get(key) ?? []) {
    const way = infra.ways.get(crossing.ways[0]);
    const position = way && infra.project(way, crossing.point.x, crossing.point.z);
    const p = position && infra.frame(way.id, position.s);
    if (!p || !ownsTrack(way.id, p.x, p.z) || way.structure !== 'ground') continue;
    const width = crossing.kind === 'crossing' ? 1.65 : 5.4;
    const through = p.s + width / 2, before = p.s - width / 2;
    const a = infra.frame(way.id, before)!, b = infra.frame(way.id, through)!;
    const lane = way.gauge / 2;
    for (const [l, r] of [[-lane - .95, -lane - .08], [-lane + .11, lane - .11], [lane + .08, lane + .95]]) {
      strip(deck, a, b, l, r, -.023);
    }
    if (near && crossing.kind === 'level_crossing') for (const side of [-1, 1]) {
      const foot = cross(p, 4.1 * side, -.35), top = cross(p, 4.1 * side, 2.12);
      poles.push(tubeMatrix(foot, top, .053));
      for (const slant of [-1, 1]) {
        const low: XYZ = [top[0] - p.dx * .36, top[1] - .23 * slant, top[2] - p.dz * .36];
        const high: XYZ = [top[0] + p.dx * .36, top[1] + .23 * slant, top[2] + p.dz * .36];
        fencePosts.push(tubeMatrix(low, high, .047));
      }
    }
  }
  head.addTo(group, rail);
  web.addTo(group, railWeb);
  bed.addTo(group, ballast);
  wall.addTo(group, concrete);
  deck.addTo(group, platformAsphalt);
  border.addTo(group, platformEdge);
  sleeperBatches(group, ties);
  instances(group, poles, unitTube, steel);
  instances(group, wire, unitTube, copper);
  instances(group, shelters, unitBox, steel);
  instances(group, fencePosts, unitBox, whitePaint);
  instances(group, fenceRails, unitTube, redPaint);
  instances(group, approachPiers, unitBox, concrete);
  const blades = instances(group, switches.map(sw => sw.resting), unitTube, rail);
  const updateSwitches = () => {
    if (!blades) return;
    switches.forEach((sw, i) => blades.setMatrixAt(i, sw.ways.get(infra.switchRoutes.get(sw.node) ?? 0) ?? sw.resting));
    blades.instanceMatrix.needsUpdate = true;
  };
  return { group, updateSwitches };
}

function barrier() {
  const object = new T.Group(), pivot = new T.Group();
  const base = new T.Mesh(unitBox, concrete);
  base.scale.set(.6, .24, .55);
  base.position.y = .12;
  object.add(base);
  const mechanism = new T.Mesh(unitBox, redPaint);
  mechanism.position.y = .72;
  mechanism.scale.set(.31, 1.05, .34);
  object.add(mechanism);
  pivot.position.y = 1.15;
  for (let i = 0; i < 8; i++) {
    const slat = new T.Mesh(unitBox, i % 2 ? redPaint : whitePaint);
    slat.scale.set(.5, .12, .11);
    slat.position.x = (i + .5) * .5;
    pivot.add(slat);
  }
  object.add(pivot);
  return { object, pivot };
}

function makeKomsomolskyBridge(infra: RailInfrastructure) {
  const group = new T.Group();
  const outward = infra.ways.get(26703606), inward = infra.ways.get(100705117);
  if (!outward || !inward) return group;
  const lattice: T.Matrix4[] = [], supports: T.Matrix4[] = [];
  const section = (t: number): RailSample => {
    const a = infra.sample(outward.id, outward.length * t)!;
    const b = infra.sample(inward.id, inward.length * (1 - t))!;
    return { ...a, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y: (a.y + b.y) / 2 };
  };
  const spanEnds = Array.from({ length: 8 }, (_, i) => .155 + .829 * i / 7);
  for (const t of [.022, .053, .087, .12, ...spanEnds]) {
    const p = section(t), angle = Math.atan2(-p.dx, -p.dz);
    supports.push(boxMatrix(p.x, p.y - 7, p.z, 10.6, 12.9, 4.6, angle),
      boxMatrix(p.x, p.y - 1.28, p.z, 13.7, 1.45, 5.9, angle),
      boxMatrix(p.x, p.y - 13.3, p.z, 13.4, 2.2, 7.1, angle));
  }
  const beam = (a: XYZ, b: XYZ, width: number) => lattice.push(tubeMatrix(a, b, width));
  const bays = 11;
  for (let i = 1; i < spanEnds.length; i++) {
    const samples = Array.from({ length: bays + 1 }, (_, j) => section(spanEnds[i - 1] + (spanEnds[i] - spanEnds[i - 1]) * j / bays));
    const node = (j: number, side: number, upper: boolean) => {
      const t = j / bays;
      // Polygonal chord with a short horizontal crown in the dated side view.
      const chord = 6.68 + 4.22 * Math.min(1, t * 3.55, (1 - t) * 3.55);
      return cross(samples[j], side, upper ? chord : -.55);
    };
    for (let j = 0; j < bays; j++) {
      for (const side of [-6, 0, 6]) {
        beam(node(j, side, false), node(j + 1, side, false), .24);
        beam(node(j, side, true), node(j + 1, side, true), .23);
        beam(node(j, side, false), node(j, side, true), .19);
        beam(node(j, side, false), node(j + 1, side, true), .12);
        beam(node(j, side, true), node(j + 1, side, false), .10);
        if (j === bays - 1) beam(node(j + 1, side, false), node(j + 1, side, true), .19);
      }
      for (const side of [-6, 0]) {
        beam(node(j, side, true), node(j, side + 6, true), .17);
        beam(node(j, side, true), node(j + 1, side + 6, true), .098);
        beam(node(j, side, false), node(j, side + 6, false), .21);
      }
    }
  }
  instances(group, lattice, unitTube, bridgeSteel);
  instances(group, supports, unitBox, concrete);
  group.name = 'Komsomolsky railway bridge';
  return group;
}

export function makeRailInfrastructure(infra: RailInfrastructure,
  ownsTrack: (wayId: number, x: number, z: number) => boolean = () => true) {
  const root = new T.Group();
  const komsomolsky = makeKomsomolskyBridge(infra);
  komsomolsky.visible = false;
  root.add(komsomolsky);
  const tiles = new Map<string, ReturnType<typeof geometry> & { near: boolean }>();
  const gates = new Map<number, { object: T.Group; pivot: T.Group }[]>();
  const gateCrossings = [...infra.crossings.values()].filter(crossing => crossing.kind === 'level_crossing'
    && crossing.barrier !== null && crossing.barrier !== 'no');
  let previous = '', previousRevision: number | undefined;
  let previousSwitchRevision = -1;
  const dispose = (group: T.Group) => {
    group.traverse(node => {
      if (node instanceof T.InstancedMesh) node.dispose();
      else if (node instanceof T.Mesh) node.geometry.dispose();
    });
    root.remove(group);
  };

  function updateGates(x: number, z: number) {
    for (const crossing of gateCrossings) {
      const { id } = crossing;
      const near = Math.hypot(crossing.point.x - x, crossing.point.z - z) < 330;
      let pair = gates.get(id);
      if (!near) {
        if (pair) { for (const item of pair) root.remove(item.object); gates.delete(id); }
        continue;
      }
      if (!pair) {
        const way = infra.ways.get(crossing.ways[0]);
        const crossingS = way && infra.project(way, crossing.point.x, crossing.point.z);
        const p = crossingS && infra.sample(way.id, crossingS.s);
        if (!p) continue;
        pair = [-1, 1].map(side => {
          const item = barrier();
          item.object.position.set(...cross(p, 4.5 * side, -.28));
          item.object.rotation.y = Math.atan2(-p.dz, p.dx) + (side < 0 ? 0 : Math.PI);
          root.add(item.object);
          return item;
        });
        gates.set(id, pair);
      }
      for (const item of pair) item.pivot.rotation.z = infra.closedCrossings.has(id) ? 0 : Math.PI * .475;
    }
  }

  return {
    root,
    update(x: number, y: number, z: number, revision?: number) {
      updateGates(x, z);
      if (previousSwitchRevision !== infra.switchRevision) {
        for (const tile of tiles.values()) tile.updateSwitches();
        previousSwitchRevision = infra.switchRevision;
      }
      const ground = infra.terrainElevationAt(x, z);
      const altitude = Math.max(0, Number.isFinite(ground) ? y - ground : y);
      komsomolsky.visible = Math.hypot(x - 4380, z - 7399) < 1300 + Math.min(1300, altitude * 4);
      const anchor = `${Math.floor(x / 64)},${Math.floor(z / 64)},${Math.floor(altitude / 45)}`;
      if (anchor === previous && revision === previousRevision) return;
      if (revision !== previousRevision) {
        // Platform access can follow newly loaded ground. Track and
        // electrification already follow the fixed railway profile.
        for (const [key,tile] of tiles) if (infra.platformTiles.has(key)) {
          dispose(tile.group);
          tiles.delete(key);
        }
      }
      previous = anchor;
      previousRevision = revision;
      const step = railTileSize;
      const radius = Math.min(1760, 590 + altitude * 2);
      const wanted = new Map<string, boolean>();
      const detail: { key: string; distance: number }[] = [];
      for (let tx = Math.floor((x - radius) / step); tx <= Math.floor((x + radius) / step); tx++) {
        for (let tz = Math.floor((z - radius) / step); tz <= Math.floor((z + radius) / step); tz++) {
          const key = `${tx},${tz}`;
          if (!infra.tiles.has(key) && !infra.platformTiles.has(key)) continue;
          const ox = Math.max(0, tx * step - x, x - (tx + 1) * step);
          const oz = Math.max(0, tz * step - z, z - (tz + 1) * step);
          const distance = Math.hypot(ox, oz);
          if (distance > radius) continue;
          wanted.set(key, false);
          if (altitude <= 130 && distance <= 170) detail.push({ key, distance: Math.hypot((tx + .5) * step - x, (tz + .5) * step - z) });
        }
      }
      for (const tile of detail.sort((a, b) => a.distance - b.distance).slice(0, 2)) wanted.set(tile.key, true);
      for (const [key, tile] of tiles) {
        if (wanted.get(key) === tile.near) continue;
        dispose(tile.group);
        tiles.delete(key);
      }
      for (const [key, near] of wanted) {
        if (tiles.has(key)) continue;
        const tile = geometry(infra, key, near, ownsTrack);
        tile.updateSwitches();
        tiles.set(key, { ...tile, near });
        root.add(tile.group);
      }
    },
    stats: () => ({ tiles: tiles.size, near: [...tiles.values()].filter(tile => tile.near).length, gates: gates.size }),
    dispose() {
      for (const tile of tiles.values()) dispose(tile.group);
      tiles.clear();
      for (const pair of gates.values()) for (const item of pair) root.remove(item.object);
      gates.clear();
      komsomolsky.traverse(node => { if (node instanceof T.InstancedMesh) node.dispose(); });
      root.remove(komsomolsky);
      previous = '';
    },
  };
}
