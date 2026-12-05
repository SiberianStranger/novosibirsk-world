export type RailXZ = { x: number; z: number };
export type RailPoint = RailXZ & { s: number };
export type RailSample = RailPoint & { y: number; dx: number; dz: number };
export type RailGround = (x: number, z: number) => number;
export type RailBridge = (wayId: number, x: number, z: number) => number | undefined;
export type RailWay = {
  id: number;
  nodes: readonly number[];
  points: readonly RailPoint[];
  length: number;
  gauge: number;
  electric: 'contact' | 'third-rail' | 'none' | 'unknown';
  voltage: number | null;
  structure: 'ground' | 'bridge' | 'tunnel';
  layer: number;
};
export type RailBerth = { wayId: number; from: number; to: number; side: -1 | 1; offset: number };
export type RailRamp = { near: readonly [RailXZ, RailXZ]; far: readonly [RailXZ, RailXZ] };
export type RailPlatform = {
  id: string;
  stationId: string | null;
  name: string | null;
  ref: string | null;
  polygon: readonly RailXZ[];
  berths: readonly RailBerth[];
  height: number;
  heightSource: 'mapped' | 'estimated';
  shelter: boolean;
  access: readonly RailXZ[];
  ramp?: RailRamp;
};
export type RailCrossing = {
  id: number;
  point: RailXZ;
  kind: 'level_crossing' | 'crossing';
  barrier: string | null;
  ways: readonly number[];
};
export type RailSpan = { way: RailWay; from: number; to: number };
export type RailNetworkData = {
  schemaVersion: 1;
  epoch: string;
  nodes: Record<string, [number, number]>;
  ways: [number, number, RailWay['electric'], number | null, RailWay['structure'], number, number[]][];
  platforms: [string, string | null, string | null, string | null, string | null, [number, number][]][];
  stations: [string, string | null, [number, number]][];
  switches: number[];
  crossings: [number, RailCrossing['kind'], string | null][];
  profiles?: Record<string, (number | null)[]>;
};

export const railTileSize = 256;
export const railTileKey = (x: number, z: number) => `${Math.floor(x / railTileSize)},${Math.floor(z / railTileSize)}`;
const point = ([x, z]: [number, number]): RailXZ => ({ x, z });
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const distance = (a: RailXZ, b: RailXZ) => Math.hypot(a.x - b.x, a.z - b.z);
const rise = (way: RailWay) => way.structure === 'bridge' ? Math.max(1, way.layer) * 5.8
  : way.structure === 'tunnel' ? Math.min(-1, way.layer) * 6.2 : way.layer * 4.5;

function project(a: RailPoint, b: RailPoint, x: number, z: number) {
  const length = b.s - a.s;
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
  const u = clamp((x - a.x) * dx + (z - a.z) * dz, 0, length);
  const px = a.x + dx * u, pz = a.z + dz * u;
  return { s: a.s + u, distance: Math.hypot(x - px, z - pz), offset: (z - pz) * dx - (x - px) * dz, dx, dz };
}

function splitTiles(a: RailPoint, b: RailPoint, add: (key: string, from: number, to: number) => void) {
  const ends = [0, 1];
  for (const axis of ['x', 'z'] as const) {
    const lo = Math.min(a[axis], b[axis]), hi = Math.max(a[axis], b[axis]);
    for (let cut = (Math.floor(lo / railTileSize) + 1) * railTileSize; cut < hi; cut += railTileSize) {
      ends.push((cut - a[axis]) / (b[axis] - a[axis]));
    }
  }
  ends.sort((x, y) => x - y);
  for (let i = 1; i < ends.length; i++) {
    const from = ends[i - 1], to = ends[i];
    if (to - from < 1e-10) continue;
    const mid = (from + to) / 2;
    add(railTileKey(lerp(a.x, b.x, mid), lerp(a.z, b.z, mid)), lerp(a.s, b.s, from), lerp(a.s, b.s, to));
  }
}

function contains(ring: readonly RailXZ[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)) inside = !inside;
  }
  return inside;
}

function platformOutline(path: readonly RailXZ[], tangent: RailXZ): RailXZ[] {
  if (path.length >= 4 && distance(path[0], path[path.length - 1]) < .01) return path.slice(0, -1);
  if (path.length === 1) {
    const p = path[0];
    path = [-14, 14].map(s => ({ x: p.x + tangent.x * s, z: p.z + tangent.z * s }));
  }
  const sides = [-1, 1].map(side => path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(i + 1, path.length - 1)];
    const len = distance(a, b) || 1;
    return { x: p.x - (b.z - a.z) / len * 1.35 * side, z: p.z + (b.x - a.x) / len * 1.35 * side };
  }));
  return sides[0].concat(sides[1].reverse());
}

function platformRamp(polygon: readonly RailXZ[], tangent: RailXZ): RailRamp | undefined {
  let end = Infinity;
  let edge: [RailXZ, RailXZ] | undefined;
  const run = (p: RailXZ) => p.x * tangent.x + p.z * tangent.z;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length], length = distance(a, b);
    if (length < 1.25 || Math.abs(run(a) - run(b)) > length * .48) continue;
    const at = (run(a) + run(b)) / 2;
    if (at >= end) continue;
    end = at;
    edge = [a, b];
  }
  if (!edge) return;
  const [a, b] = edge, half = .64 / distance(a, b);
  const sidePoint = (t: number) => ({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) });
  const near: [RailXZ, RailXZ] = [sidePoint(.5 - half), sidePoint(.5 + half)];
  const far: [RailXZ, RailXZ] = near.map(p => ({ x: p.x - tangent.x * 12, z: p.z - tangent.z * 12 })) as [RailXZ, RailXZ];
  return { near, far };
}

export class RailInfrastructure {
  readonly ways = new Map<number, RailWay>();
  readonly tiles = new Map<string, RailSpan[]>();
  readonly platforms = new Map<string, RailPlatform>();
  readonly platformTiles = new Map<string, RailPlatform[]>();
  readonly crossings = new Map<number, RailCrossing>();
  readonly junctions = new Map<number, readonly number[]>();
  readonly stationAnchors = new Map<string, RailXZ>();
  readonly switchRoutes = new Map<number, number>();
  readonly closedCrossings = new Set<number>();
  private readonly nodeWays = new Map<number, RailWay[]>();
  private readonly nodeRise = new Map<number, number>();
  private readonly berthWays = new Map<number, { platform: RailPlatform; berth: RailBerth }[]>();

  constructor(readonly data: RailNetworkData, private readonly groundAt: RailGround, readonly bridgeAt?: RailBridge) {
    if (data.schemaVersion !== 1) throw new Error('Unsupported railway geometry');
    for (const [id, gauge, electric, voltage, structure, layer, nodes] of data.ways) {
      let s = 0;
      const points = nodes.map((node, i) => {
        const p = point(data.nodes[node]);
        if (i) s += distance(p, point(data.nodes[nodes[i - 1]]));
        return { ...p, s };
      });
      const way: RailWay = { id, gauge: gauge / 1000, electric, voltage, structure, layer, nodes, length: s, points };
      this.ways.set(id, way);
      for (const node of nodes) {
        const adjacent = this.nodeWays.get(node) ?? [];
        if (!adjacent.includes(way)) adjacent.push(way);
        this.nodeWays.set(node, adjacent);
      }
      for (let i = 1; i < points.length; i++) {
        if (points[i].s === points[i - 1].s) continue;
        splitTiles(points[i - 1], points[i], (key, from, to) => {
          const spans = this.tiles.get(key) ?? [];
          const previous = spans.at(-1);
          if (previous?.way === way && Math.abs(previous.to - from) < 1e-7) previous.to = to;
          else spans.push({ way, from, to });
          this.tiles.set(key, spans);
        });
      }
    }
    for (const [node, ways] of this.nodeWays) {
      const offsets = ways.map(rise).filter(value => value !== 0);
      this.nodeRise.set(node, offsets.sort((a, b) => Math.abs(b) - Math.abs(a))[0] ?? 0);
    }
    for (const id of data.switches) {
      const ways = this.nodeWays.get(id)?.map(way => way.id) ?? [];
      this.junctions.set(id, ways);
    }
    for (const [id, kind, barrier] of data.crossings) {
      this.crossings.set(id, { id, kind, barrier, point: point(data.nodes[id]), ways: this.nodeWays.get(id)?.map(way => way.id) ?? [] });
    }
    for (const [id, , location] of data.stations) this.stationAnchors.set(id, point(location));
    for (const raw of data.platforms) this.addPlatform(raw);
  }

  private nearby(x: number, z: number, radius: number) {
    const spans: RailSpan[] = [];
    const step = railTileSize;
    for (let ix = Math.floor((x - radius) / step); ix <= Math.floor((x + radius) / step); ix++) {
      for (let iz = Math.floor((z - radius) / step); iz <= Math.floor((z + radius) / step); iz++) {
        spans.push(...(this.tiles.get(`${ix},${iz}`) ?? []));
      }
    }
    return spans;
  }

  private segment(way: RailWay, s: number) {
    let first = 0, last = way.points.length - 1;
    while (last - first > 1) {
      const mid = (first + last) >> 1;
      if (way.points[mid].s <= s) first = mid;
      else last = mid;
    }
    while (first > 0 && way.points[first].s === way.points[last].s) first--;
    while (last < way.points.length - 1 && way.points[first].s === way.points[last].s) last++;
    return { first, last, a: way.points[first], b: way.points[last] };
  }

  private terrainProfile(way: RailWay, s: number) {
    const profile = this.data.profiles?.[way.id];
    if (!profile?.length) return;
    const cm = s * 100;
    let lo = 0, hi = profile.length / 2 - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (profile[mid * 2]! <= cm) lo = mid;
      else hi = mid;
    }
    const a = profile[lo * 2]!, b = profile[hi * 2]!;
    const h0 = profile[lo * 2 + 1], h1 = profile[hi * 2 + 1];
    if (h0 !== null && Math.abs(cm - a) < 1) return h0 / 100;
    if (h1 !== null && Math.abs(cm - b) < 1) return h1 / 100;
    if (h0 !== null && h1 !== null && b > a) return lerp(h0, h1, clamp((cm - a) / (b - a), 0, 1)) / 100;
  }

  sample(wayId: number, distance: number): RailSample | undefined {
    const way = this.ways.get(wayId);
    if (!way?.length || !Number.isFinite(distance)) return;
    const s = clamp(distance, 0, way.length);
    const { first, last, a, b } = this.segment(way, s);
    const length = b.s - a.s, t = (s - a.s) / length;
    const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t);
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const profile = this.bridgeAt?.(wayId, x, z);
    if (profile !== undefined) return { x, y: profile, z, s, dx, dz };
    const endpoint = t < 1e-8 ? first : t > 1 - 1e-8 ? last : -1;
    if (endpoint !== -1) {
      for (const adjacent of this.nodeWays.get(way.nodes[endpoint]) ?? []) {
        const y = this.bridgeAt?.(adjacent.id, x, z);
        if (y !== undefined) return { x, y, z, s, dx, dz };
      }
    }
    const fitted = this.terrainProfile(way, s);
    if (fitted !== undefined) return { x, y: fitted + .32, z, s, dx, dz };
    const standard = rise(way);
    const approachA = 1 - clamp((s - a.s) / 145, 0, 1);
    const approachB = 1 - clamp((b.s - s) / 145, 0, 1);
    const offset = standard + ((this.nodeRise.get(way.nodes[first])! - standard) * approachA * (1 - t)
      + (this.nodeRise.get(way.nodes[last])! - standard) * approachB * t);
    const terrain = this.groundAt(x, z);
    const base = Number.isFinite(terrain) ? terrain : 0;
    return { x, y: base + .32 + offset, z, s, dx, dz };
  }

  /** Direction is averaged at a vertex for continuous inside and outside rail offsets. */
  frame(wayId: number, s: number) {
    const p = this.sample(wayId, s);
    if (!p) return;
    const a = this.sample(wayId, s - .035)!, b = this.sample(wayId, s + .035)!;
    const len = distance(a, b);
    return len > 0 ? { ...p, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len } : p;
  }

  project(way: RailWay, x: number, z: number) {
    let nearest: ReturnType<typeof project> | undefined;
    for (let i = 1; i < way.points.length; i++) {
      if (way.points[i - 1].s === way.points[i].s) continue;
      const hit = project(way.points[i - 1], way.points[i], x, z);
      if (!nearest || hit.distance < nearest.distance) nearest = hit;
    }
    return nearest;
  }

  private addPlatform([id, name, ref, rawHeight, shelter, coordinates]: RailNetworkData['platforms'][number]) {
    const path = coordinates.map(point);
    const center = { x: path.reduce((n, p) => n + p.x, 0) / path.length, z: path.reduce((n, p) => n + p.z, 0) / path.length };
    const extent = Math.max(16, ...path.map(p => distance(p, center)));
    const ways = new Set(this.nearby(center.x, center.z, extent + 12).map(span => span.way));
    let tangent = { x: 1, z: 0 }, best = Infinity;
    for (const way of ways) {
      if (way.structure === 'tunnel') continue;
      const hit = this.project(way, center.x, center.z);
      if (hit && hit.distance < best) { best = hit.distance; tangent = { x: hit.dx, z: hit.dz }; }
    }
    const polygon = platformOutline(path, tangent);
    const berths: RailBerth[] = [];
    for (const way of ways) {
      if (way.structure === 'tunnel' || way.gauge < 1.4) continue;
      const hits = polygon.map(p => this.project(way, p.x, p.z)).filter((hit): hit is NonNullable<typeof hit> => !!hit);
      const close = hits.filter(p => p.distance <= 9);
      if (close.length < 2) continue;
      const from = Math.min(...close.map(p => p.s)), to = Math.max(...close.map(p => p.s));
      if (to - from < 4) continue;
      const test = this.sample(way.id, (from + to) / 2)!;
      if (contains(polygon, test.x, test.z)) continue;
      const nearest = close.sort((a, b) => a.distance - b.distance)[0];
      if (nearest.distance > 4.4 || nearest.distance < .95) continue;
      berths.push({ wayId: way.id, from, to, side: nearest.offset < 0 ? -1 : 1, offset: nearest.distance });
    }
    let stationId: string | null = null, stationDistance = 450;
    for (const [key, station] of this.stationAnchors) {
      const separation = distance(station, center);
      if (separation < stationDistance) { stationId = key; stationDistance = separation; }
    }
    const parsedHeight = parseFloat(rawHeight?.replace(',', '.') ?? '');
    const mapped = Number.isFinite(parsedHeight) && parsedHeight > .1 && parsedHeight <= 1.8;
    const ramp = platformRamp(polygon, tangent);
    const access = ramp ? [...ramp.near, ramp.far[1], ramp.far[0]] : [];
    const platform: RailPlatform = { id, stationId, name, ref, polygon, berths, height: mapped ? parsedHeight : .8,
      heightSource: mapped ? 'mapped' : 'estimated', shelter: shelter === 'yes', access, ramp };
    this.platforms.set(id, platform);
    for (const berth of berths) {
      const entries = this.berthWays.get(berth.wayId) ?? [];
      entries.push({ platform, berth });
      this.berthWays.set(berth.wayId, entries);
    }
    const outline = polygon.concat(access);
    const minX = Math.min(...outline.map(p => p.x)), maxX = Math.max(...outline.map(p => p.x));
    const minZ = Math.min(...outline.map(p => p.z)), maxZ = Math.max(...outline.map(p => p.z));
    for (let ix = Math.floor(minX / railTileSize); ix <= Math.floor(maxX / railTileSize); ix++) {
      for (let iz = Math.floor(minZ / railTileSize); iz <= Math.floor(maxZ / railTileSize); iz++) {
        const key = `${ix},${iz}`, entries = this.platformTiles.get(key) ?? [];
        entries.push(platform);
        this.platformTiles.set(key, entries);
      }
    }
  }

  platformHeight(platform: RailPlatform, x: number, z: number) {
    const ground = this.groundAt(x, z);
    let closest = Infinity, top = (Number.isFinite(ground) ? ground : 0) + platform.height;
    for (const berth of platform.berths) {
      const p = this.project(this.ways.get(berth.wayId)!, x, z);
      if (!p || p.distance >= closest) continue;
      closest = p.distance;
      top = this.sample(berth.wayId, clamp(p.s, berth.from, berth.to))!.y + platform.height;
    }
    return top;
  }

  platformAt(x: number, z: number, feetLimit = Infinity) {
    let best: { platform: RailPlatform; y: number } | undefined;
    for (const platform of this.platformTiles.get(railTileKey(x, z)) ?? []) {
      let y: number;
      if (contains(platform.polygon, x, z)) y = this.platformHeight(platform, x, z);
      else if (platform.ramp && contains(platform.access, x, z)) {
        const { near, far } = platform.ramp;
        const vx = far[0].x - near[0].x, vz = far[0].z - near[0].z;
        const t = clamp(((x - near[0].x) * vx + (z - near[0].z) * vz) / (vx * vx + vz * vz), 0, 1);
        const nx = x - vx * t, nz = z - vz * t;
        const deck = this.platformHeight(platform, nx, nz);
        const ground = this.groundAt(nx + vx, nz + vz);
        y = lerp(deck, Number.isFinite(ground) ? ground + .015 : deck - platform.height, t);
      } else continue;
      if (y <= feetLimit && (!best || y > best.y)) best = { platform, y };
    }
    return best;
  }

  rampVertices(platform: RailPlatform) {
    if (!platform.ramp) return;
    const { near, far } = platform.ramp;
    const top = near.map(p => [p.x, this.platformHeight(platform, p.x, p.z), p.z]);
    const foot = far.map((p, i) => {
      const ground = this.groundAt(p.x, p.z);
      return [p.x, Number.isFinite(ground) ? ground + .015 : top[i][1] - platform.height, p.z];
    });
    return [top, foot] as [[number[], number[]], [number[], number[]]];
  }

  boardingPlatform(wayId: number, s: number, side: -1 | 1) {
    const p = this.frame(wayId, s);
    if (!p) return;
    let best: { platform: RailPlatform; berth: RailBerth; x: number; y: number; z: number; gap: number } | undefined;
    for (const { platform, berth } of this.berthWays.get(wayId) ?? []) {
      if (berth.side !== side || s < berth.from || s > berth.to) continue;
      for (let gap = 1.2; gap <= 4.5 && (!best || gap < best.gap); gap += .05) {
        const x = p.x - p.dz * gap * side, z = p.z + p.dx * gap * side;
        if (!contains(platform.polygon, x, z)) continue;
        best = { platform, berth, x, z, y: this.platformHeight(platform, x, z), gap };
        break;
      }
    }
    return best;
  }

  setSwitchRoute(nodeId: number, viaWayId: number) {
    if (!this.junctions.get(nodeId)?.includes(viaWayId)) return false;
    this.switchRoutes.set(nodeId, viaWayId);
    return true;
  }

  setCrossingClosed(nodeId: number, closed: boolean) {
    if (!this.crossings.has(nodeId)) return false;
    if (closed) this.closedCrossings.add(nodeId);
    else this.closedCrossings.delete(nodeId);
    return true;
  }
}

export async function loadRailInfrastructure(baseUrl: string, groundAt: RailGround, bridgeAt?: RailBridge) {
  const response = await fetch(new URL('world/rail-058/network.json.gz', baseUrl));
  if (!response.ok || !response.body) throw new Error(`Railway infrastructure HTTP ${response.status}`);
  const unpacked = new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
  return new RailInfrastructure(await unpacked.json() as RailNetworkData, groundAt, bridgeAt);
}
