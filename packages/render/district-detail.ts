import * as THREE from 'three';
import {makePodorozhnik} from './podorozhnik-kiosk';
import { DetailBatch } from './district-batch';
import { kalininaCoverage, makeKalininaIsland, makeKalininaLandmarks } from './kalinina-landmarks';
import { makeTradeHouse } from './trade-house';
import { northArchitecture, northUniversity } from './north-architecture';
import { makeSquarePerimeter, perimeterCoverage } from './square-perimeter';
import { makeOperaFrontages } from './opera-frontages';
import { insideSurface, polyBounds, segmentDistance, type Building, type Point, type Square } from '../world/area';
import type { DistrictZone, FeatureLayer } from '../world/streamed-square';

const IDs = {
  museum: 'way/25657749',
  chapel: 'way/25657846', garden: 'way/25642999',
} as const;

export const districtCoverage = [
  ...perimeterCoverage,
  ...kalininaCoverage,
  { id: IDs.museum, label: 'City Trading House', kind: 'modeled', source: 'https://novo-sibirsk.ru/about/for-visitors/attractions/763/', evidence: 'Mapped footprint, photographic avenue elevation, metro doors, three projecting bays, metal roofs and restored fire lookout. Park-side arch, oriels, stepped terrace and gallery entrance observed. Heights and projections estimated.' },
  { id: IDs.chapel, label: 'St Nicholas Chapel', kind: 'modeled', source: 'https://novo-sibirsk.ru/about/for-visitors/attractions/', evidence: 'Mapped cruciform outline and viewed public silhouette; tiers and gilded dome scaled approximately.' },
  { id: IDs.garden, label: 'Pervomaysky garden', kind: 'dressed', source: 'https://www.novo-sibirsk.ru/about/for-visitors/attractions/790/', evidence: 'Mapped park and paths preserved; tree and bench positions are estimates.' },
  { id: 'way/51255370', label: 'Park cascade fountain', kind: 'dressed', source: 'https://www.novo-sibirsk.ru/about/for-visitors/attractions/790/', evidence: 'Public OSM fountain outline retained from importer snapshot; water level and basins are approximations.' },
  { id: 'node/1829831870', label: 'Bear fountain', kind: 'dressed', source: 'https://www.openstreetmap.org/node/1829831870', evidence: 'Public OSM coordinate; represented by a low ornamental basin.' },
] as const;

const mat = (color: number, roughness = 0.85, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
function extrude(rings: Point[][], height: number) {
  const boundary = (points: Point[]) => points.map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(boundary(rings[0]));
  shape.holes = rings.slice(1).map(ring => new THREE.Path(boundary(ring)));
  return new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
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

export function makeDistrictDetail(world: Square, loader: THREE.TextureLoader) {
  const root = new THREE.Group();
  root.name = 'P2 public district landmarks';
  const replacedIds = new Set<string>();
  const detailGroups = new Map<string, { layer: FeatureLayer; group: THREE.Group }>();
  const museum = world.buildings.find(b => b.id === IDs.museum);
  if (museum) {
    const { mass, detail } = makeTradeHouse(museum, loader);
    root.add(mass, detail);
    detailGroups.set(museum.id, { layer: 'buildings', group: detail });
    replacedIds.add(museum.id);
  }
  for (const { id, mass, detail } of [...makeSquarePerimeter(world, loader), ...makeKalininaLandmarks(world, loader)]) {
    root.add(mass, detail);
    detailGroups.set(id, { layer: 'buildings', group: detail });
    replacedIds.add(id);
  }
  for (const { id, ids, mass, detail } of makeOperaFrontages(world, loader)) {
    root.add(mass, detail);
    detailGroups.set(id, { layer: 'buildings', group: detail });
    ids.forEach(claimed => replacedIds.add(claimed));
  }
  if(world.buildings.some(b=>b.id==='way/164581843'))root.add(makePodorozhnik(loader));
  const chapel = world.buildings.find(b => b.id === IDs.chapel);
  if (chapel) {
    root.add(chapelModel(chapel));
    replacedIds.add(IDs.chapel);
  }
  const university = world.buildings.find(building => building.id === northUniversity);
  if (university) {
    const model = northArchitecture(university, 0, [0, 0], () => 0, 0)!;
    root.add(model);
    replacedIds.add(university.id);
  }
  const island = makeKalininaIsland(world);
  if (island) root.add(island);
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
