import { goal, polyBounds, type PlaceId, type Square, type Point, type Way } from '../../../packages/world/area';
import type { SaveLocale } from '../../../packages/simulation/save';
import type { PassengerPresentation } from '../../../packages/simulation/passenger';
import { paintStreetLabels } from './map-street-labels';
export const places: PlaceId[] = ['monument', 'novat', 'metro'];
export type MapMarker = { id: string; point: Point; label: string };
type MarkerPose = { x: number; z: number; yaw: number };
export const names = {
  ru: { monument: 'Памятник Ленину', novat: 'Оперный театр', metro: 'Вход № 2 в метро' },
  en: { monument: 'Lenin Monument', novat: 'Opera House', metro: 'Metro entrance 2' },
};
const atlasBases = new WeakMap<Square, HTMLCanvasElement>();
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

function drawBase(c: CanvasRenderingContext2D, world: Square, xy: (point: Point) => Point,
  scale: number, wide: boolean, visible: (points: Point[]) => boolean, labelRoads?: Way[]) {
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
  for (const ways of [world.paths, world.roads]) {
    c.strokeStyle = ways === world.roads ? '#7a8173' : '#667260';
    for (const way of ways) {
      if (!visible(way.points)) continue;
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
  for (const building of world.buildings) {
    if (!building.rings.some(visible)) continue;
    c.beginPath();
    for (const r of building.rings) line(r, true);
    c.fill('evenodd');
    c.stroke();
  }
  if (wide && world.playableCells) {
    const { size, ids } = world.playableCells;
    const covered = new Set(ids);
    c.beginPath();
    c.strokeStyle = '#c0c7a8';
    c.lineWidth = 1.2;
    for (const id of ids) {
      const [ix, iz] = id.slice(1).split('_').map(Number);
      const x = ix * size, z = iz * size;
      if (!covered.has(`c${ix - 1}_${iz}`)) line([[x, z], [x, z + size]]);
      if (!covered.has(`c${ix + 1}_${iz}`)) line([[x + size, z], [x + size, z + size]]);
      if (!covered.has(`c${ix}_${iz - 1}`)) line([[x, z], [x + size, z]]);
      if (!covered.has(`c${ix}_${iz + 1}`)) line([[x, z + size], [x + size, z + size]]);
    }
    c.stroke();
  }
}

export function prepareAtlas(canvas: HTMLCanvasElement, world: Square) {
  const { width, height } = canvas;
  const resolution = 2;
  let base = atlasBases.get(world);
  if (base?.width === width * resolution && base.height === height * resolution) return base;
  base = canvas.ownerDocument?.createElement('canvas');
  if (!base) return;
  base.width = width * resolution;
  base.height = height * resolution;
  const context = base.getContext('2d');
  if (!context) return;
  const { minX, maxX, minZ, maxZ } = world.bounds;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const scale = Math.min((width - 34) / (maxX - minX), (height - 28) / (maxZ - minZ));
  context.scale(resolution, resolution);
  drawBase(context, world, ([x, z]) => [(x - cx) * scale + width / 2, (z - cz) * scale + height / 2],
    scale, true, () => true);
  atlasBases.set(world, base);
  return base;
}
export function paintMap(
  canvas: HTMLCanvasElement,
  world: Square,
  p: MarkerPose,
  wide: boolean,
  selected: string | null,
  zoom = 1,
  markers: readonly MapMarker[] = places.map((id) => ({ id, point: goal(world, id), label: names.ru[id] })),
  locale: SaveLocale = 'ru',
) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const W = canvas.width,
    H = canvas.height;
  const b = world.bounds,
    baseScale = wide ? Math.min((W - 34) / (b.maxX - b.minX), (H - 28) / (b.maxZ - b.minZ)) : 1.28;
  const cx = wide ? (b.minX + b.maxX) / 2 : p.x,
    cz = wide ? (b.minZ + b.maxZ) / 2 : p.z;
  const scale = baseScale * zoom;
  const playerX = (p.x - cx) * baseScale + W / 2,
    playerY = (p.z - cz) * baseScale + H / 2;
  const xy = ([x, z]: Point): Point => [(x - p.x) * scale + playerX, (z - p.z) * scale + playerY];
  c.fillStyle = '#29332e';
  c.fillRect(0, 0, W, H);
  const base = wide ? prepareAtlas(canvas, world) : undefined;
  const labelRoads: Way[] | undefined = wide ? undefined : [];
  if (base) c.drawImage(base, playerX * (1 - zoom), playerY * (1 - zoom), W * zoom, H * zoom);
  else drawBase(c, world, xy, scale, wide, (points) => wide || inView(points, cx, cz, W / (2 * scale) + 25, H / (2 * scale) + 25), labelRoads);
  if (labelRoads?.length)
    paintStreetLabels(c, labelRoads, xy, [playerX, playerY], markers.map(({ point }) => xy(point)), W, H, scale, locale);
  for (const [i, { id, point }] of markers.entries()) {
    const [x, y] = xy(point);
    c.fillStyle = id === selected ? '#eade8a' : '#cad3bb';
    c.beginPath();
    c.arc(x, y, wide ? 8 : 4, 0, Math.PI * 2);
    c.fill();
    if (wide) {
      c.fillStyle = '#27322f';
      c.font = 'bold 10px sans-serif';
      c.textAlign = 'center';
      c.fillText(String(i + 1), x, y + 3.5);
    }
  }
  const [x, y] = xy([p.x, p.z]);
  paintPlayer(c, x, y, p.yaw);
  c.fillStyle = '#efefe0';
  c.font = 'bold 12px sans-serif';
  c.textAlign = 'right';
  c.fillText('N ↑', W - 9, 18);
}

export function paintInteriorMap(canvas: HTMLCanvasElement, passenger: PassengerPresentation, zoom: number) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const { width, height } = canvas;
  const p = passenger.state, station = passenger.scene === 'station', bus = passenger.scene === 'bus';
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
