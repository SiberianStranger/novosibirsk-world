import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { insideSurface, polyBounds, segmentDistance, type Building, type Point, type Square } from '../world/area';
import type { DistrictZone, FeatureLayer } from '../world/streamed-square';

const IDs = {
  museum: 'way/25657749', bank: 'way/77790917', cityHall: 'way/29160127',
  chapel: 'way/25657846', chamber: 'way/25643039', garden: 'way/25642999',
} as const;

export const districtCoverage = [
  { id: IDs.museum, label: 'City Trading House', kind: 'modeled', source: 'https://novo-sibirsk.ru/about/for-visitors/attractions/763/', evidence: 'Footprint pinned to tiles; brick, cream trim and north gable observed from the avenue; vertical dimensions estimated.' },
  { id: IDs.bank, label: 'State Bank', kind: 'modeled', source: 'https://novo-sibirsk.ru/about/for-visitors/attractions/779/', evidence: 'Tile shell and public street face; dark earth-colored introductory block is stylized and its summer tone is unverified.' },
  { id: IDs.cityHall, label: 'City Hall / Prombank', kind: 'modeled', source: 'https://novo-sibirsk.ru/about/for-visitors/attractions/765/', evidence: 'Tile shell, avenue-facing vertical bays, neutral stone tones; recess depths estimated.' },
  { id: IDs.chapel, label: 'St Nicholas Chapel', kind: 'modeled', source: 'https://novo-sibirsk.ru/about/for-visitors/attractions/', evidence: 'Mapped cruciform outline and viewed public silhouette; tiers and gilded dome scaled approximately.' },
  { id: IDs.chamber, label: 'Lenin House / Chamber Hall', kind: 'modeled', source: 'https://phil-nsk.ru/zaly/25/', evidence: 'Tile shell and public chamber hall association; simplified window spacing and upper cornice.' },
  { id: IDs.garden, label: 'Pervomaysky garden', kind: 'dressed', source: 'https://www.novo-sibirsk.ru/about/for-visitors/attractions/790/', evidence: 'Mapped park and paths preserved; tree and bench positions are estimates.' },
  { id: 'way/51255370', label: 'Park cascade fountain', kind: 'dressed', source: 'https://www.novo-sibirsk.ru/about/for-visitors/attractions/790/', evidence: 'Public OSM fountain outline retained from importer snapshot; water level and basins are approximations.' },
  { id: 'node/1829831870', label: 'Bear fountain', kind: 'dressed', source: 'https://www.openstreetmap.org/node/1829831870', evidence: 'Public OSM coordinate; represented by a low ornamental basin.' },
] as const;

type V3 = [number, number, number];
const mat = (color: number, roughness = 0.85, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
const plain = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

class DetailBatch {
  private readonly batch = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(material: THREE.Material, geometry: THREE.BufferGeometry, [x, y, z]: V3, rotation = 0) {
    if (!geometry.index) {
      geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
    }
    geometry.rotateY(rotation).translate(x, y, z);
    const collection = this.batch.get(material) ?? [];
    collection.push(geometry);
    this.batch.set(material, collection);
  }
  box(material: THREE.Material, center: V3, size: V3, rotation = 0) {
    this.add(material, plain(...size), center, rotation);
  }
  finish(id: string) {
    const group = new THREE.Group();
    group.name = id;
    for (const [material, parts] of this.batch) {
      const geometry = mergeGeometries(parts);
      parts.forEach(part => part.dispose());
      if (!geometry) throw new Error('Invalid district mesh ' + id);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

function extrude(rings: Point[][], height: number) {
  const boundary = (points: Point[]) => points.map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(boundary(rings[0]));
  shape.holes = rings.slice(1).map(ring => new THREE.Path(boundary(ring)));
  return new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function brickTexture() {
  const width = 64, height = 64;
  const colors = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const row = Math.floor(y / 8);
      const brickX = (x + 8 * (row & 1)) % 16;
      const joint = y % 8 === 0 || brickX === 0;
      const shade = (x * 11 + y * 7) % 11 + (row * 13 + Math.floor((x + 8 * (row & 1)) / 16) * 9) % 15;
      colors.set(joint ? [151, 119, 96, 255] : [126 + shade, 63 + shade, 46 + shade, 255], (y * width + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(colors, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function facadeEdge(building: Building, a: Point, b: Point) {
  const bounds = polyBounds(building.rings[0]);
  const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
  const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tx = (b[0] - a[0]) / span, tz = (b[1] - a[1]) / span;
  const sign = tz * (x - (bounds.minX + bounds.maxX) / 2) - tx * (z - (bounds.minZ + bounds.maxZ) / 2) > 0 ? 1 : -1;
  const nx = tz * sign, nz = -tx * sign;
  return { span, rotation: Math.atan2(-tz, tx), position: (along: number, y: number, projection: number): V3 =>
    [x + tx * along + nx * projection, y, z + tz * along + nz * projection] };
}

type FacadeStyle = {
  wall: THREE.Material; trim: THREE.Material; stories: number; height: number; rhythm: number;
  pilasters: boolean; rustBase?: THREE.Material;
};

function streetFacade(detail: DetailBatch, b: Building, a: Point, end: Point, style: FacadeStyle, glass: THREE.Material) {
  const { span, rotation, position } = facadeEdge(b, a, end);
  const { trim, stories, height, rhythm } = style;
  const floor = (height - 1.35) / stories;
  const bays = Math.max(2, Math.round(span / rhythm));
  const interval = span / bays;
  if (style.rustBase) detail.box(style.rustBase, position(0, 3.6, 0.17), [span, 7.2, 0.25], rotation);
  for (const y of [0.45, height - 0.85, height - 0.35]) {
    detail.box(trim, position(0, y, 0.17), [span + 0.12, y < 1 ? 0.7 : 0.25, 0.46], rotation);
  }
  for (let i = 0; i < bays; i++) {
    const center = (i + 0.5) * interval - span / 2;
    if (style.pilasters) {
      detail.box(trim, position(center - interval / 2, height * 0.51, 0.16), [0.54, height - 1.6, 0.5], rotation);
    }
    for (let k = 0; k < stories; k++) {
      const y = 0.95 + floor * (k + 0.5);
      const w = Math.min(interval * 0.64, 2.5), h = floor * 0.66;
      detail.box(trim, position(center, y, 0.27), [w + 0.26, h + 0.24, 0.18], rotation);
      detail.box(glass, position(center, y, 0.38), [w, h, 0.08], rotation);
      detail.box(trim, position(center, y, 0.45), [0.075, h, 0.06], rotation);
      detail.box(trim, position(center, y - h / 2 - 0.12, 0.29), [w + 0.52, 0.13, 0.33], rotation);
    }
  }
}

function lowShell(b: Building, style: FacadeStyle, roofing: THREE.Material) {
  const low = new DetailBatch();
  low.add(style.wall, extrude(b.rings, style.height), [0, b.baseHeight, 0]);
  low.add(roofing, extrude(b.rings, 0.12), [0, b.baseHeight + style.height, 0]);
  return low.finish(b.id + ':mass');
}

function gable(detail: DetailBatch, b: Building, a: Point, end: Point, y: number, material: THREE.Material, roof: THREE.Material) {
  const { span, rotation, position } = facadeEdge(b, a, end);
  const width = Math.min(10, span * 0.72);
  for (const tier of [0, 1, 2]) {
    const segment = width - tier * 2.65;
    detail.box(material, position(0, y + 0.57 + tier * 0.85, -0.35), [segment, 1.05, 1.25], rotation);
    detail.box(roof, position(0, y + 1.1 + tier * 0.85, -0.35), [segment + 0.2, 0.18, 1.46], rotation);
  }
  for (const direction of [-1, 1]) {
    detail.box(material, position(direction * span * 0.38, y + 1.12, -0.3), [1.35, 2.3, 1.75], rotation);
    detail.add(roof, new THREE.ConeGeometry(1.05, 0.95, 4).rotateY(Math.PI / 4), position(direction * span * 0.38, y + 2.55, -0.3), rotation);
  }
}

function chapelModel(b: Building) {
  const group = new DetailBatch();
  const wall = mat(0xe8dcc4), trim = mat(0xf0e3ca), stone = mat(0x908273);
  const roof = mat(0x42716f, 0.6, 0.25), gold = mat(0xcf9f46, 0.32, 0.57);
  const dark = mat(0x263336);
  const bounds = polyBounds(b.rings[0]);
  const x = (bounds.minX + bounds.maxX) / 2, z = (bounds.minZ + bounds.maxZ) / 2;
  const theta = 0.18;
  group.add(stone, extrude(b.rings, 0.45), [0, 0, 0]);
  group.add(wall, extrude(b.rings, 6.15), [0, 0.45, 0]);
  group.box(trim, [x, 6.2, z], [5.3, 0.48, 5.3], theta);
  group.add(roof, new THREE.CylinderGeometry(2.13, 3.28, 2.5, 4).rotateY(Math.PI / 4), [x, 7.68, z], theta);
  group.add(wall, new THREE.CylinderGeometry(1.21, 1.21, 2.85, 12), [x, 10.06, z], theta);
  group.add(gold, new THREE.LatheGeometry([
    new THREE.Vector2(0.9, 0), new THREE.Vector2(1.45, 0.52), new THREE.Vector2(1.65, 1.05),
    new THREE.Vector2(1.52, 1.54), new THREE.Vector2(0.95, 2.05), new THREE.Vector2(0.43, 2.52),
    new THREE.Vector2(0.1, 3.27),
  ], 30), [x, 11.43, z]);
  group.box(gold, [x, 15.5, z], [0.105, 1.92, 0.105], theta);
  group.box(gold, [x, 15.76, z], [0.95, 0.105, 0.105], theta);
  for (let i = 0; i < 4; i++) {
    const a = theta + i * Math.PI / 2;
    const sx = Math.sin(a), sz = Math.cos(a);
    group.box(trim, [x + sx * 4.05, 2.65, z + sz * 4.05], [1.7, 4.25, 0.24], a);
    group.box(dark, [x + sx * 4.2, 2.64, z + sz * 4.2], [0.98, 3.65, 0.12], a);
    group.box(dark, [x + sx * 1.19, 10.13, z + sz * 1.19], [0.27, 1.35, 0.08], a);
  }
  return group.finish(IDs.chapel + ':mass');
}

const cascade: Point[] = [[38.64,136.26],[35.62,137.43],[32.24,139.77],[29.76,142.32],[27.83,146.23],[26.97,150.38],
  [27.55,154.88],[28.17,158.7],[30.35,162.23],[34.32,165.64],[39.16,167.86],[43.28,168.25],
  [47.3,167.85],[51.78,166.99],[46.71,134.3],[42.15,135.23]];

function gardenProps(world: Square) {
  const park = world.surfaces.find(s => s.id === IDs.garden);
  if (!park) return undefined;
  const parts = new DetailBatch();
  const bark = mat(0x514637), leaf = [mat(0x3a613c), mat(0x537347), mat(0x63794b)];
  const granite = mat(0xac9a91), water = mat(0x639c9c, 0.24, 0.16), metal = mat(0x393b37, 0.67, 0.19);
  const wood = mat(0x9e724c);
  parts.add(granite, extrude([cascade], 0.54), [0, 0, 0]);
  const inner = cascade.map(([x, z]): Point => [40 + (x - 40) * 0.92, 151 + (z - 151) * 0.92]);
  parts.add(water, extrude([inner], 0.565), [0, 0, 0]);
  for (const [radius, height] of [[3.4, 0.67], [1.15, 0.96]]) {
    parts.add(granite, new THREE.CylinderGeometry(radius, radius, height, 24), [-83.47, height / 2, 123.08]);
  }
  parts.add(water, new THREE.CylinderGeometry(3.06, 3.06, 0.025, 24), [-83.47, 0.684, 123.08]);
  const bounds = polyBounds(park.rings[0]);
  const ways = [...world.paths, ...world.roads].filter(way => {
    const b = polyBounds(way.points);
    return b.minX <= bounds.maxX && bounds.minX <= b.maxX && b.minZ <= bounds.maxZ && bounds.minZ <= b.maxZ;
  });
  const clear = (x: number, z: number, gap: number) => insideSurface(x, z, park) &&
    !insideSurface(x, z, { id: 'cascade', kind: 'water', rings: [cascade] }) &&
    Math.hypot(x + 83.47, z - 123.08) > 8 &&
    !world.buildings.some(b => insideSurface(x, z, b)) &&
    !world.points.some(p => Math.hypot(x - p.position[0], z - p.position[1]) < 5) &&
    !ways.some(w => w.points.slice(1).some((p, i) => segmentDistance(x, z, w.points[i], p) < w.width / 2 + gap));
  for (let row = 0; row < 12; row++) {
    for (let column = 0; column < 12; column++) {
      const x = bounds.minX + 13 + column * 20.4 + Math.sin(row * 3 + column * 5) * 4.5;
      const z = bounds.minZ + 13 + row * 21 + Math.cos(row * 7 - column * 3) * 4.3;
      if (!clear(x, z, 3.3)) continue;
      const j = (row + column * 2) % 3, h = 5.2 + j * 1.05;
      parts.add(bark, new THREE.CylinderGeometry(0.11, 0.23, h, 6), [x, h / 2, z]);
      parts.add(leaf[j], new THREE.IcosahedronGeometry(1, 1).scale(2.15 + j * 0.25, 2.2 + j * 0.35, 2.35), [x, h - 0.6, z]);
      parts.add(leaf[(j + 1) % 3], new THREE.IcosahedronGeometry(1, 0).scale(1.5, 1.75, 1.65), [x + 0.7, h + 0.5, z - 0.5]);
    }
  }
  const benches: Point[] = [];
  for (const w of ways.filter(way => way.kind === 'footway')) {
    const a = w.points[0], b = w.points[1];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (span < 7 || benches.length >= 12) continue;
    const x = (a[0] + b[0]) / 2 + (b[1] - a[1]) * 3.5 / span;
    const z = (a[1] + b[1]) / 2 - (b[0] - a[0]) * 3.5 / span;
    if (!clear(x, z, 0.8) || benches.some(p => Math.hypot(p[0] - x, p[1] - z) < 11)) continue;
    const angle = Math.atan2(a[1] - b[1], b[0] - a[0]);
    benches.push([x, z]);
    parts.box(wood, [x, 0.48, z], [1.72, 0.105, 0.46], angle);
    parts.box(wood, [x + 0.19 * Math.sin(angle), 0.76, z + 0.19 * Math.cos(angle)], [1.72, 0.28, 0.075], angle);
    for (const side of [-1, 1]) {
      parts.box(metal, [x + side * 0.66 * Math.cos(angle), 0.23, z - side * 0.66 * Math.sin(angle)], [0.11, 0.46, 0.35], angle);
    }
  }
  return parts.finish(IDs.garden + ':detail');
}

export function makeDistrictDetail(world: Square) {
  const root = new THREE.Group();
  root.name = 'P2 public district landmarks';
  const replacedIds = new Set<string>();
  const detailGroups = new Map<string, { layer: FeatureLayer; group: THREE.Group }>();
  const glass = mat(0x34454a, 0.29, 0.12), roof = mat(0x696963), pale = mat(0xd9c6a1);
  const museumBrick = mat(0xffffff);
  museumBrick.map = brickTexture();
  const styles = [
    { id: IDs.museum, style: { wall: museumBrick, trim: pale, stories: 2, height: 10.8, rhythm: 7.6, pilasters: true }, edges: [[0, 2], [2, 3], [3, 4], [4, 0]], gables: [[4, 0], [2, 3]] },
    { id: IDs.bank, style: { wall: mat(0xaca99a), trim: mat(0xc2bbab), stories: 4, height: 15.2, rhythm: 4.1, pilasters: true, rustBase: mat(0xa86350) }, edges: [[7, 8], [8, 9]], gables: [] },
    { id: IDs.cityHall, style: { wall: mat(0xb5b1a2), trim: mat(0xcac7b9), stories: 6, height: 21.4, rhythm: 4.2, pilasters: true }, edges: [[14, 0], [0, 1]], gables: [] },
    { id: IDs.chamber, style: { wall: mat(0xb6a893), trim: mat(0xcfbea5), stories: 3, height: 16, rhythm: 4.6, pilasters: true }, edges: [[19, 20], [21, 22], [23, 24], [24, 25]], gables: [] },
  ];
  for (const { id, style, edges, gables } of styles) {
    const feature = world.buildings.find(b => b.id === id);
    if (!feature) continue;
    const facade = new DetailBatch();
    for (const [a, b] of edges) streetFacade(facade, feature, feature.rings[0][a], feature.rings[0][b], style, glass);
    for (const [a, b] of gables) gable(facade, feature, feature.rings[0][a], feature.rings[0][b], style.height, style.trim, roof);
    const details = facade.finish(id + ':detail');
    root.add(lowShell(feature, style, roof), details);
    detailGroups.set(id, { layer: 'buildings', group: details });
    replacedIds.add(id);
  }
  const chapel = world.buildings.find(b => b.id === IDs.chapel);
  if (chapel) {
    root.add(chapelModel(chapel));
    replacedIds.add(IDs.chapel);
  }
  const props = gardenProps(world);
  if (props) {
    root.add(props);
    detailGroups.set(IDs.garden, { layer: 'surfaces', group: props });
  }
  const coverage = districtCoverage.map(entry => {
    const footprint = world.buildings.find(b => b.id === entry.id)?.rings[0] ??
      world.surfaces.find(s => s.id === entry.id)?.rings[0];
    const bounds = footprint ? polyBounds(footprint) :
      props && entry.id === 'way/51255370' ? polyBounds(cascade) :
      props && entry.id === 'node/1829831870' ? polyBounds([[-83.47, 123.08]]) : undefined;
    return { ...entry, bounds, available: bounds !== undefined };
  });
  return { root, replacedIds, coverage, detailGroups };
}

export type DistrictDetail = ReturnType<typeof makeDistrictDetail>;

/** Simplified masses stay in place as the cell's facade/prop detail is shown or hidden. */
export function setDistrictDetailVisibility(detail: DistrictDetail, zone: DistrictZone, featureCells: (layer: FeatureLayer, id: string) => readonly string[]) {
  const nearby = new Set(zone.visible);
  for (const [id, entry] of detail.detailGroups) {
    entry.group.visible = featureCells(entry.layer, id).some(cell => nearby.has(cell));
  }
}
