import { ShapeUtils, Vector2 } from 'three';

export type RailXZ = { x: number; z: number };
export type RailPoint = RailXZ & { s: number };
export type RailSample = RailPoint & { y: number; dx: number; dz: number };
export type RailGround = (x: number, z: number) => number;
export type RailBridge = (wayId: number, x: number, z: number, fittedHead?: number) => number | undefined;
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
  geometrySource: 'mapped' | 'period-corroborated';
  visualStyle?: 'red-white-fence';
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
  platforms: [string, string | null, string | null, string | null, string | null, [number, number][], string?, RailPlatform['visualStyle']?][];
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

function platformOutline(path: readonly RailXZ[], tangent: RailXZ): { polygon: RailXZ[]; strip: boolean } {
  if (path.length >= 4 && distance(path[0], path[path.length - 1]) < .01) return { polygon: path.slice(0, -1), strip: false };
  if (path.length === 1) {
    const p = path[0];
    path = [-14, 14].map(s => ({ x: p.x + tangent.x * s, z: p.z + tangent.z * s }));
  }
  const sides = [-1, 1].map(side => path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(i + 1, path.length - 1)];
    const len = distance(a, b) || 1;
    return { x: p.x - (b.z - a.z) / len * 1.35 * side, z: p.z + (b.x - a.x) / len * 1.35 * side };
  }));
  return { polygon: sides[0].concat(sides[1].reverse()), strip: true };
}

function triangulatePlatformStrip(polygon: readonly RailXZ[]): number[][] {
  const n = polygon.length / 2;
  const faces: number[][] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i, b = i + 1, c = 2 * n - 2 - i, d = 2 * n - 1 - i;
    const pa = polygon[a], pb = polygon[b], pd = polygon[d];
    const cross = (pb.x - pa.x) * (pd.z - pa.z) - (pb.z - pa.z) * (pd.x - pa.x);
    if (cross >= 0) faces.push([a, b, c], [a, c, d]);
    else faces.push([a, c, b], [a, d, c]);
  }
  return faces;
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
  readonly crossingTiles = new Map<string, RailCrossing[]>();
  readonly junctions = new Map<number, readonly number[]>();
  readonly junctionTiles = new Map<string, number[]>();
  readonly stationAnchors = new Map<string, RailXZ>();
  readonly switchRoutes = new Map<number, number>();
  readonly closedCrossings = new Set<number>();
  switchRevision = 0;
  private readonly nodeWays = new Map<number, RailWay[]>();
  private readonly nodeRise = new Map<number, number>();
  private readonly berthWays = new Map<number, { platform: RailPlatform; berth: RailBerth }[]>();
  private readonly platformFaces = new Map<string, number[][]>();

  constructor(readonly data: RailNetworkData, private readonly groundAt: RailGround, private bridgeAt?: RailBridge) {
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
      const [x, z] = data.nodes[id], key = railTileKey(x, z);
      const nodes = this.junctionTiles.get(key) ?? [];
      nodes.push(id);
      this.junctionTiles.set(key, nodes);
    }
    for (const [id, kind, barrier] of data.crossings) {
      const location = point(data.nodes[id]);
      const crossing = { id, kind, barrier, point: location, ways: this.nodeWays.get(id)?.map(way => way.id) ?? [] };
      this.crossings.set(id, crossing);
      const key = railTileKey(location.x, location.z), listed = this.crossingTiles.get(key) ?? [];
      listed.push(crossing);
      this.crossingTiles.set(key, listed);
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

  fittedHeadAt(wayId: number, s: number) {
    const way = this.ways.get(wayId);
    const profile = way && this.terrainProfile(way, clamp(s, 0, way.length));
    return profile === undefined ? undefined : profile + .32;
  }

  setBridgeProfile(profile: RailBridge) { this.bridgeAt = profile; }

  terrainElevationAt(x: number, z: number) { return this.groundAt(x, z); }

  sample(wayId: number, distance: number): RailSample | undefined {
    const way = this.ways.get(wayId);
    if (!way?.length || !Number.isFinite(distance)) return;
    const s = clamp(distance, 0, way.length);
    const { first, last, a, b } = this.segment(way, s);
    const length = b.s - a.s, t = (s - a.s) / length;
    const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t);
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const fitted = this.fittedHeadAt(wayId, s);
    const profile = this.bridgeAt?.(wayId, x, z, fitted);
    if (profile !== undefined) return { x, y: profile, z, s, dx, dz };
    const endpoint = t < 1e-8 ? first : t > 1 - 1e-8 ? last : -1;
    if (endpoint !== -1) {
      for (const adjacent of this.nodeWays.get(way.nodes[endpoint]) ?? []) {
        const y = this.bridgeAt?.(adjacent.id, x, z, fitted);
        if (y !== undefined) return { x, y, z, s, dx, dz };
      }
    }
    if (fitted !== undefined) return { x, y: fitted, z, s, dx, dz };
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

  private addPlatform([id, name, ref, rawHeight, shelter, coordinates, sourceStation, visualStyle]: RailNetworkData['platforms'][number]) {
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
    const { polygon, strip } = platformOutline(path, tangent);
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
    let stationId = sourceStation ?? null, stationDistance = 450;
    if (!sourceStation) for (const [key, station] of this.stationAnchors) {
      const separation = distance(station, center);
      if (separation < stationDistance) { stationId = key; stationDistance = separation; }
    }
    const parsedHeight = parseFloat(rawHeight?.replace(',', '.') ?? '');
    const mapped = Number.isFinite(parsedHeight) && parsedHeight > .1 && parsedHeight <= 1.8;
    const ramp = platformRamp(polygon, tangent);
    const access = ramp ? [...ramp.near, ramp.far[1], ramp.far[0]] : [];
    const platform: RailPlatform = { id, stationId, name, ref, polygon, berths, height: mapped ? parsedHeight : .8,
      heightSource: mapped ? 'mapped' : 'estimated', geometrySource: sourceStation ? 'period-corroborated' : 'mapped',
      visualStyle, shelter: shelter === 'yes', access, ramp };
    this.platforms.set(id, platform);
    this.platformFaces.set(id, strip && polygon.length >= 4
      ? triangulatePlatformStrip(polygon)
      : ShapeUtils.triangulateShape(polygon.map(p => new Vector2(p.x, p.z)), []));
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
      if (!contains(platform.polygon, x, z) && !contains(platform.access, x, z)) continue;
      const y = this.platformSurfaceAt(platform, x, z);
      if (y !== undefined && y <= feetLimit && (!best || y > best.y)) best = { platform, y };
    }
    return best;
  }

  platformTriangles(platform: RailPlatform) {
    const vertices = platform.polygon.flatMap(p => [p.x, this.platformHeight(platform, p.x, p.z), p.z]);
    const indices = (this.platformFaces.get(platform.id) ?? []).flatMap(([a, b, c]) => [c, b, a]);
    const ramp = this.rampVertices(platform), start = vertices.length / 3;
    if (ramp) {
      const [[a, b], [c, d]] = ramp;
      vertices.push(...a, ...b, ...c, ...d);
      const normal = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      const faces = normal > 0 ? [0, 1, 2, 1, 3, 2] : [2, 1, 0, 2, 3, 1];
      indices.push(...faces.map(i => i + start));
    }
    return { vertices, indices };
  }

  private platformSurfaceAt(platform: RailPlatform, x: number, z: number) {
    const { vertices: v, indices } = this.platformTriangles(platform);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      const ux = v[b] - v[a], uz = v[b + 2] - v[a + 2], vx = v[c] - v[a], vz = v[c + 2] - v[a + 2];
      const px = x - v[a], pz = z - v[a + 2], determinant = ux * vz - uz * vx;
      if (Math.abs(determinant) < 1e-8) continue;
      const u = (px * vz - pz * vx) / determinant, w = (ux * pz - uz * px) / determinant;
      if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) return v[a + 1] * (1 - u - w) + v[b + 1] * u + v[c + 1] * w;
    }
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
        const y = this.platformSurfaceAt(platform, x, z);
        if (y === undefined) continue;
        best = { platform, berth, x, z, y, gap };
        break;
      }
    }
    return best;
  }

  setSwitchRoute(nodeId: number, viaWayId: number) {
    if (!this.junctions.get(nodeId)?.includes(viaWayId)) return false;
    if (this.switchRoutes.get(nodeId) === viaWayId) return true;
    this.switchRoutes.set(nodeId, viaWayId);
    this.switchRevision++;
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
