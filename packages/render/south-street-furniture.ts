import * as T from 'three';
import network from '../simulation/south-bus-network.json';
import { DetailBatch } from './district-batch';
import { TILE_SIZE, type RegionalTile } from '../world/regional-tile';

const stopsByTile = new Map<string, typeof network.stops>();
const seen = new Set<string>();
for (const stop of network.stops) {
  if (stop.kind !== 'platform') continue;
  const [x, z] = stop.position;
  if (z < 1900) continue;
  const position = Math.round(x / 6) + '/' + Math.round(z / 6);
  if (seen.has(position)) continue;
  seen.add(position);
  const key = 'r' + Math.floor(x / TILE_SIZE) + '_' + Math.floor(z / TILE_SIZE);
  const list = stopsByTile.get(key);
  if (list) list.push(stop);
  else stopsByTile.set(key, [stop]);
}

function stopSigns(stops: typeof network.stops) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 48 * stops.length;
  const ctx = canvas.getContext('2d')!;
  for (const [i, stop] of stops.entries()) {
    const y = i * 48;
    ctx.fillStyle = '#e3e7e5'; ctx.fillRect(0, y, 256, 48);
    ctx.fillStyle = '#1e5086'; ctx.fillRect(3, y + 3, 42, 42);
    ctx.fillStyle = '#eef2ee'; ctx.fillRect(12, y + 12, 24, 19);
    ctx.fillRect(14, y + 31, 5, 4); ctx.fillRect(29, y + 31, 5, 4);
    ctx.fillStyle = '#1e5086'; ctx.fillRect(15, y + 15, 18, 8);
    ctx.fillStyle = '#202928'; ctx.font = 'bold 19px Arial'; ctx.textBaseline = 'middle';
    ctx.fillText(stop.name, 51, y + 25, 199);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshLambertMaterial({ map, side: T.DoubleSide });
}

export function southStreetFurniture(tile: RegionalTile) {
  const stops = stopsByTile.get(tile.id);
  if (!stops) return;
  const signs = stopSigns(stops);
  const metal = new T.MeshLambertMaterial({ color: 0x6e7473 });
  const shelter = new T.MeshLambertMaterial({ color: 0x637375 });
  const batch = new DetailBatch();
  const { minX, minZ } = tile.data.bounds;
  for (const [index, stop] of stops.entries()) {
    const [x, z] = stop.position;
    const datum = tile.terrain(x, z);
    const originX = x - minX, originZ = z - minZ;
    const nearest = tile.data.roads.flatMap(road => road.points.slice(1).flatMap((b, i) => {
      const a = road.points[i], dx = b[0] - a[0], dz = b[1] - a[1], length = dx * dx + dz * dz;
      if (length < 1) return [];
      const q = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length));
      const d = Math.hypot(x - a[0] - dx * q, z - a[1] - dz * q);
      return d < 30 ? [{ d, yaw: Math.atan2(-dz, dx) }] : [];
    })).sort((a, b) => a.d - b.d)[0];
    if (!nearest) continue;
    const yaw = nearest.yaw;
    batch.box(metal, [originX, datum + 1.0, originZ], [.065, 2, .065], yaw);
    const sign = new T.PlaneGeometry(.92, .172);
    const uv = sign.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (index + 1 - uv.getY(i)) / stops.length);
    batch.add(signs, sign, [originX, datum + 1.94, originZ], yaw);
    // The stop register distinguishes a shelter from a plain platform.
    if (stop.shelter !== true) continue;
    const dx = Math.cos(yaw), dz = -Math.sin(yaw);
    const along = (offset: number, y: number): [number, number, number] => [originX + dx * offset, datum + y, originZ + dz * offset];
    for (const u of [-.7, -3.1]) batch.box(shelter, along(u, 1.02), [.08, 2.04, .08], yaw);
    batch.box(shelter, along(-1.9, 2.05), [2.62, .12, 1.06], yaw);
    batch.box(shelter, along(-1.9, .48), [1.71, .11, .30], yaw);
  }
  return batch.finish('south-platforms/' + tile.id);
}
