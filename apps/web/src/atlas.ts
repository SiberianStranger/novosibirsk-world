import { goal, polyBounds, type PlaceId, type Square, type Point, type Way } from '../../../packages/world/area';
import type { SaveLocale } from '../../../packages/simulation/save';
import { metroTrip, type PassengerNetwork, type PassengerPresentation } from '../../../packages/simulation/passenger';
import type { RegionalWorld } from '../../../packages/world/regional-world';
import { dzerzhinskayaId, metroBerthSide, metroStationKind, transferNodes } from '../../../packages/world/metro-dzerzhinskaya';
import { metroLayout, metroTrackZ } from '../../../packages/world/metro-layout';
import type { PublicTransitNetwork } from '../../../packages/simulation/network-bus-routes';
import { paintStreetLabels, type StreetLabelPins } from './map-street-labels';
import { TransitMapLayer } from './transit-map';
export const places: PlaceId[] = ['monument', 'novat', 'metro'];
export type MapMarker = { id: string; point: Point; label: string };
const minimapPins = new WeakMap<HTMLCanvasElement, { zoom: number; locale: SaveLocale; pins: StreetLabelPins }>();
type MarkerPose = { x: number; z: number; yaw: number };
export const names = {
  ru: { monument: 'Памятник Ленину', novat: 'Оперный театр', metro: 'Вход № 2 в метро' },
  en: { monument: 'Lenin Monument', novat: 'Opera House', metro: 'Metro entrance 2' },
};
const featureBounds = new WeakMap<Point[], ReturnType<typeof polyBounds>>();

function inView(points: Point[], x: number, z: number, halfWidth: number, halfHeight: number) {
  let bounds = featureBounds.get(points);
  if (!bounds) {
    bounds = polyBounds(points);
    featureBounds.set(points, bounds);
  }
  return bounds.maxX >= x - halfWidth && bounds.minX <= x + halfWidth &&
    bounds.maxZ >= z - halfHeight && bounds.minZ <= z + halfHeight;
}

type MapGeometry = Pick<Square, 'surfaces' | 'roads' | 'paths' | 'buildings'>;
function drawBase(c: CanvasRenderingContext2D, world: MapGeometry, xy: (point: Point) => Point,
  scale: number, visible: (points: Point[]) => boolean, labelRoads?: Way[], detail = true) {
  const line = (points: Point[], close = false) => {
    points.forEach((v, i) => {
      const [x, y] = xy(v);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    if (close) c.closePath();
  };
  for (const s of world.surfaces) {
    if (!s.rings.some(visible)) continue;
    c.fillStyle = s.kind === 'water' ? '#375f72' : ['wood', 'grass', 'park'].includes(s.kind) ? '#405545' : '#38403a';
    c.beginPath();
    for (const r of s.rings) line(r, true);
    c.fill('evenodd');
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const ways of detail ? [world.paths, world.roads] : [world.roads]) {
    c.strokeStyle = ways === world.roads ? '#7a8173' : '#667260';
    for (const way of ways) {
      if ((!detail && !['motorway', 'trunk', 'primary', 'secondary'].includes(way.kind)) || !visible(way.points)) continue;
      if (ways === world.roads && way.name) labelRoads?.push(way);
      c.lineWidth = Math.max(1, way.width * scale * 0.88);
      c.beginPath();
      line(way.points);
      c.stroke();
    }
  }
  c.fillStyle = '#545f56';
  c.strokeStyle = '#657064';
  c.lineWidth = 0.7;
  for (const building of detail ? world.buildings : []) {
    if (!building.rings.some(visible)) continue;
    c.beginPath();
    for (const r of building.rings) line(r, true);
    c.fill('evenodd');
    c.stroke();
  }
}

export function paintMinimap(
  canvas: HTMLCanvasElement,
  world: Square,
  pose: MarkerPose,
  selected: string | null,
  zoom = 1,
  markers: readonly MapMarker[] = places.map((id) => ({ id, point: goal(world, id), label: names.ru[id] })),
  locale: SaveLocale = 'ru',
) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvas;
  const centerX = width / 2, centerY = height / 2;
  const scale = 1.28 * zoom;
  const project = ([x, z]: Point): Point => [(x - pose.x) * scale + centerX, (z - pose.z) * scale + centerY];
  context.fillStyle = '#29332e';
  context.fillRect(0, 0, width, height);
  const labelRoads: Way[] = [];
  drawBase(context, world, project, scale,
    (points) => inView(points, pose.x, pose.z, centerX / scale + 25, centerY / scale + 25), labelRoads);
  const markerPoints = markers.map(({ point }) => project(point));
  if (labelRoads.length) {
    let labels = minimapPins.get(canvas);
    if (!labels || Math.abs(labels.zoom - zoom) > labels.zoom * .1 || labels.locale !== locale) {
      labels = { zoom, locale, pins: new Map() };
      minimapPins.set(canvas, labels);
    }
    paintStreetLabels(context, labelRoads, project, [centerX, centerY], markerPoints, width, height, scale, locale, labels.pins);
  }
  for (const [index, [x, y]] of markerPoints.entries()) {
    context.fillStyle = markers[index].id === selected ? '#eade8a' : '#cad3bb';
    context.beginPath();
    context.arc(x, y, 4, 0, Math.PI * 2);
    context.fill();
  }
  paintPlayer(context, centerX, centerY, pose.yaw);
  context.fillStyle = '#efefe0';
  context.font = 'bold 12px sans-serif';
  context.textAlign = 'right';
  context.fillText('N ↑', width - 9, 18);
}

export class AtlasViewport {
  center: Point;
  zoom = 1;

  constructor(readonly bounds: Square['bounds'], readonly width: number, readonly height: number) {
    this.center = this.midpoint();
  }

  private midpoint(): Point {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    return [(minX + maxX) / 2, (minZ + maxZ) / 2];
  }

  reset() {
    this.zoom = 1;
    this.center = this.midpoint();
  }

  get scale() {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    return this.zoom * Math.min((this.width - 40) / (maxX - minX), (this.height - 40) / (maxZ - minZ));
  }

  project = ([x, z]: Point): Point =>
    [(x - this.center[0]) * this.scale + this.width / 2, (z - this.center[1]) * this.scale + this.height / 2];

  unproject([x, y]: Point): Point {
    return [this.center[0] + (x - this.width / 2) / this.scale, this.center[1] + (y - this.height / 2) / this.scale];
  }

  pan(dx: number, dy: number) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    this.center = [
      Math.max(minX, Math.min(maxX, this.center[0] - dx / this.scale)),
      Math.max(minZ, Math.min(maxZ, this.center[1] - dy / this.scale)),
    ];
  }

  zoomAt(factor: number, point: Point = [this.width / 2, this.height / 2]) {
    const before = this.unproject(point);
    this.zoom = Math.max(1, Math.min(1 / this.scale * this.zoom * 1.7, this.zoom * factor));
    if (this.zoom === 1) {
      this.reset();
      return;
    }
    const after = this.project(before);
    this.pan(point[0] - after[0], point[1] - after[1]);
  }
}

export function easeMinimapScale(current: number, speed: number, seconds: number) {
  const faster = Math.max(0, Math.min(1, (Math.abs(speed) - 2) / 27));
  const target = 1 - 0.55 * faster * faster * (3 - 2 * faster);
  if (Math.abs(current - target) < 0.012) return current;
  return current + (target - current) * (1 - Math.exp(-seconds / (target < current ? 0.45 : 0.72)));
}

type Coverage = { canvas: HTMLCanvasElement; from: Point; to: Point };

function buildCoverage(document: Document, region: RegionalWorld): Coverage | undefined {
  const catalog = region.oblast?.catalog;
  if (!catalog) return;
  const { tileSize, pageSpan, pages } = catalog;
  const { minX, maxX, minZ, maxZ } = catalog.bounds;
  const left = Math.floor(minX / tileSize), top = Math.floor(minZ / tileSize);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(maxX / tileSize) - left;
  canvas.height = Math.ceil(maxZ / tileSize) - top;
  const context = canvas.getContext('2d');
  if (!context) return;
  const coverage = context.createImageData(canvas.width, canvas.height);
  for (const [px, pz, encoded] of pages) {
    const mask = BigInt('0x' + encoded);
    for (let slot = 0; slot < pageSpan * pageSpan; slot++) {
      if (!(mask & (1n << BigInt(slot)))) continue;
      const x = px * pageSpan + slot % pageSpan - left, y = pz * pageSpan + Math.floor(slot / pageSpan) - top;
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
      const at = 4 * (y * canvas.width + x);
      coverage.data[at] = 67;
      coverage.data[at + 1] = 87;
      coverage.data[at + 2] = 73;
      coverage.data[at + 3] = 255;
    }
  }
  context.putImageData(coverage, 0, 0);
  return { canvas, from: [left * tileSize, top * tileSize],
    to: [(left + canvas.width) * tileSize, (top + canvas.height) * tileSize] };
}

export class RegionalAtlas {
  readonly view: AtlasViewport;
  private coverage?: Coverage;
  private transit?: TransitMapLayer;
  private showBusRoutes = false;
  private readonly streetPins: StreetLabelPins = new Map();
  private lastFrame?: { center: Point; zoom: number; x: number; z: number; yaw: number; revision: number;
    locale: SaveLocale; selected: string | null; markers: string; pocket?: Square };

  constructor(private canvas: HTMLCanvasElement, private region: RegionalWorld, network?: PublicTransitNetwork) {
    this.view = new AtlasViewport(region.manifest.bounds, canvas.width, canvas.height);
    if (network?.schemaVersion === 1 && network.crs === 'EPSG:32644' &&
      network.origin.easting === 622720 && network.origin.northing === 6099712) {
      this.transit = new TransitMapLayer(network);
    }
  }

  get hasBusRoutes() { return this.transit?.available ?? false; }
  get busRoutesVisible() { return this.showBusRoutes; }
  setBusRoutesVisible(visible: boolean) {
    const show = this.hasBusRoutes && visible;
    if (this.showBusRoutes === show) return;
    this.showBusRoutes = show;
    this.invalidate();
  }

  invalidate() { this.lastFrame = undefined; }

  paint(pose: MarkerPose, selected: string | null, markers: readonly MapMarker[], locale: SaveLocale, pocket?: Square) {
    const context = this.canvas.getContext('2d');
    if (!context) return;
    const { view, region } = this;
    const { width, height, center, project, scale, zoom } = view;
    const markerKey = markers.map(({ id, point }) => id + ':' + point.join(',')).join('|');
    const last = this.lastFrame;
    if (last && (last.zoom !== zoom || last.locale !== locale)) this.streetPins.clear();
    if (last && last.center === center && last.zoom === zoom && last.revision === region.revision &&
      last.locale === locale && last.selected === selected && last.markers === markerKey && last.pocket === pocket &&
      Math.hypot(last.x - pose.x, last.z - pose.z) * scale < 0.5 && Math.abs(last.yaw - pose.yaw) < 0.025) return;
    this.lastFrame = { center, zoom, revision: region.revision, locale, selected, markers: markerKey, pocket,
      x: pose.x, z: pose.z, yaw: pose.yaw };
    context.fillStyle = '#26322e';
    context.fillRect(0, 0, width, height);
    const coverage = this.coverage ??= buildCoverage(this.canvas.ownerDocument, region);
    if (coverage) {
      const [x, y] = project(coverage.from), [right, bottom] = project(coverage.to);
      context.imageSmoothingEnabled = scale * region.manifest.tileSize < 6;
      context.drawImage(coverage.canvas, x, y, right - x, bottom - y);
    }
    const player = project([pose.x, pose.z]);
    const visible = (points: Point[]) => inView(points, center[0], center[1], width / (2 * scale), height / (2 * scale));
    const worlds = [region.legacy.data, ...Array.from(region.resident.values(), tile => tile.data), ...(pocket ? [pocket] : [])];
    const labelRoads: Way[] | undefined = scale >= 0.45 ? [] : undefined;
    for (const world of worlds) {
      const { minX, maxX, minZ, maxZ } = world.bounds;
      const [x, y] = project([minX, minZ]), [right, bottom] = project([maxX, maxZ]);
      if (x > width || y > height || right < 0 || bottom < 0) continue;
      if (scale < 0.008) continue;
      drawBase(context, world, project, scale, visible, labelRoads, scale >= 0.06);
    }
    const visibleMarkers = markers.map((marker) => project(marker.point));
    if (labelRoads?.length) paintStreetLabels(context, labelRoads, project, player, visibleMarkers, width, height, scale, locale,
      this.streetPins);
    if (this.showBusRoutes) this.transit?.paint(context, view, [player, ...visibleMarkers]);
    if (scale < 0.06) this.paintPlaces(context, player, locale);
    else for (const [index, point] of visibleMarkers.entries()) {
      const [x, y] = point;
      if (x < -8 || y < -8 || x > width + 8 || y > height + 8) continue;
      context.fillStyle = markers[index].id === selected ? '#eade8a' : '#cad3bb';
      context.beginPath();
      context.arc(x, y, 8, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#27322f';
      context.font = 'bold 10px sans-serif';
      context.textAlign = 'center';
      context.fillText(String(index + 1), x, y + 3.5);
    }
    paintPlayer(context, ...player, pose.yaw);
    context.fillStyle = '#efefe0';
    context.font = 'bold 12px sans-serif';
    context.textAlign = 'right';
    context.fillText('N ↑', width - 9, 18);
    const distance = 10 ** Math.floor(Math.log10(105 / scale));
    context.textAlign = 'left';
    context.fillText(distance >= 1000 ? `${distance / 1000} ${locale === 'ru' ? 'км' : 'km'}`
      : `${distance} ${locale === 'ru' ? 'м' : 'm'}`, 12, height - 17);
    context.fillRect(12, height - 13, distance * scale, 2);
  }

  private paintPlaces(context: CanvasRenderingContext2D, player: Point, locale: SaveLocale) {
    const { width, height, project, scale } = this.view;
    const places = this.region.oblast?.catalog.anchors ?? [];
    const occupied: [number, number, number][] = [[player[0] - 13, player[1], player[0] + 13]];
    context.font = '600 11px sans-serif';
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    for (const place of places) {
      const [x, y] = project(place.position);
      if (x < 7 || y < 15 || x > width - 15 || y > height - 25) continue;
      context.fillStyle = '#d1d6c7';
      context.fillRect(x - 1.5, y - 1.5, 3, 3);
      const name = place[locale], end = x + 5 + context.measureText(name).width;
      if (end > width || occupied.some(([left, row, right]) => Math.abs(row - y) < 13 && x < right && end > left)) continue;
      if (width - x < 45 && y < 26) continue;
      context.lineWidth = 3;
      context.strokeStyle = '#29332e';
      context.strokeText(name, x + 5, y + 3);
      context.fillText(name, x + 5, y + 3);
      occupied.push([x, y, end + (scale < 0.002 ? 6 : 2)]);
    }
  }
}

export function paintInteriorMap(canvas: HTMLCanvasElement, passenger: PassengerPresentation, zoom: number, network?:PassengerNetwork) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const { width, height } = canvas;
  const p = passenger.state, station = passenger.scene === 'station', bus = passenger.scene === 'bus';
  if(station&&network&&(p.routeId===dzerzhinskayaId||p.metroTransfer)) {
    const scale=Math.min(width/43,height/54)*zoom;
    const x=(value:number)=>width/2-(value-p.x)*scale,y=(value:number)=>height/2-(value-p.z)*scale;
    const kind=metroStationKind(p.routeId,p.station);
    c.fillStyle='#29332e';
    c.fillRect(0,0,width,height);
    c.fillStyle='#667260';
    c.fillRect(x(5),y(metroLayout.hallEnd),10*scale,100*scale);
    const stop=metroTrip(network,p.routeId).stops[p.station];
    const paths=stop.portals?.map(portal=>portal.corridor)??[];
    if(kind==='krasny'||kind==='sibirskaya') {
      paths.push(transferNodes('central',kind),transferNodes('vestibule',kind));
    }
    c.strokeStyle='#667260';
    c.lineWidth=Math.max(2,4.4*scale);
    c.lineJoin='round';c.lineCap='round';
    for(const path of paths) {
      c.beginPath();
      const [[a,b],...nodes]=path;
      c.moveTo(x(a),y(b));
      for(const [a,b] of nodes)c.lineTo(x(a),y(b));
      c.stroke();
    }
    if(!p.metroTransfer){
      const side=metroBerthSide(p.routeId,p.station,p.station);
      c.fillStyle=passenger.doorsOpen?'#eade8a':'#969b6a';
      for(let i=0;i<metroLayout.carCount;i++)for(const door of metroLayout.doorOffsets){
        const z=metroTrackZ(metroLayout.firstCarZ+i*metroLayout.carPitch+door,side);
        c.fillRect(x(side*4.42)-1,y(z)-1,2,2);
      }
    }
    paintPlayer(c,width/2,height/2,Math.PI+p.yaw);
    return;
  }
  const scale = Math.min(width / (station ? 12 : 5), height / (station ? 38 : bus ? 9 : 16));
  const centerZ = station ? 17.5 : 0;
  const x = (value: number) => width / 2 - (p.x + (value - p.x) * zoom) * scale;
  const y = (value: number) => height / 2 + (centerZ - p.z - (value - p.z) * zoom) * scale;
  const floor = (left: number, right: number, from: number, to: number) =>
    c.fillRect(x(right), y(to), x(left) - x(right), y(from) - y(to));
  c.fillStyle = '#29332e';
  c.fillRect(0, 0, width, height);
  c.fillStyle = '#667260';
  if (station) {
    floor(-1.27, 1.27, 0.2, 15);
    floor(-4.25, 4.25, 15, 34.8);
    c.fillStyle = '#eade8a';
    if (p.station === 0) floor(2.7, 3.5, 25.35, 26.25);
    floor(-0.6, 0.6, 0.2, 0.65);
  } else {
    floor(-1.1, 1.1, bus ? -3.45 : -6.7, bus ? 3.4 : 6.7);
    c.fillStyle = passenger.doorsOpen ? '#eade8a' : '#8a8b77';
    floor(0.85, 1.1, -1.42, 1.42);
  }
  paintPlayer(c, x(p.x), y(p.z), Math.PI + p.yaw);
}

function paintPlayer(c: CanvasRenderingContext2D, x: number, y: number, yaw: number) {
  c.save();
  c.translate(x, y);
  // The marker follows the body even while the camera orbits independently.
  c.rotate(Math.PI - yaw);
  c.fillStyle = '#fff3b6';
  c.strokeStyle = '#172b23';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, -10);
  c.lineTo(6, 7);
  c.lineTo(0, 4);
  c.lineTo(-6, 7);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}
