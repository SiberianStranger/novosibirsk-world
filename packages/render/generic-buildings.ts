import { windowSeed } from './weather/window-occupancy';
import polygonClipping from 'polygon-clipping';
import { insideRing, insideSurface, OPERA_ID, polyBounds, type Building, type Point } from '../world/area';
import { metroBuildingOpenings, metroStationOpeningEdge } from '../world/metro-entrances';
type Bounds = ReturnType<typeof polyBounds>;
type Volume = {
  building: Building;
  index: number;
  rings: Point[][];
  box: Bounds;
  area: number;
  low: number;
  height: number;
  top: number;
  rank: number;
};
export type WallStrip = {
  index: number;
  id: string;
  part: boolean;
  kind: string;
  a: Point;
  b: Point;
  length: number;
  start: number;
  end: number;
  low: number;
  top: number;
  base: number;
  height: number;
};
const tolerance = .025; // P2 coordinates are rounded to centimetres.
const tiny = .000001;
const area = (ring: Point[]) => ring.slice(1).reduce((s, p, i) => s + ring[i][0] * p[1] - p[0] * ring[i][1], 0) / 2;
const floorArea = (rings: Point[][]) => Math.abs(area(rings[0])) -
  rings.slice(1).reduce((total, r) => total + Math.abs(area(r)), 0);
const overlap = (a: Bounds, b: Bounds, pad = 0) => a.minX <= b.maxX + pad && b.minX <= a.maxX + pad &&
  a.minZ <= b.maxZ + pad && b.minZ <= a.maxZ + pad;
const cross = (x: number, z: number, u: number, v: number) => x * v - z * u;
export function hiddenGenericBuildingIds(buildings: Building[], replacements: ReadonlySet<string>) {
  const hidden = new Set(replacements);
  hidden.add(OPERA_ID);
  const theatre = buildings.find(b => b.id === OPERA_ID);
  if (theatre) {
    const bounds = polyBounds(theatre.rings[0]);
    for (const b of buildings)
      if (overlap(bounds, polyBounds(b.rings[0])) &&
        b.rings[0].filter(point => insideSurface(...point, theatre)).length > b.rings[0].length * .5)
        hidden.add(b.id);
  }
  return hidden;
}
// Most houses have no intersecting neighbour. The same bins serve wall, roof and parent queries.
class SpatialIndex {
  private bins = new Map<string, Volume[]>();
  private keys(b: Bounds) {
    const keys: string[] = [];
    for (let x = Math.floor((b.minX - tolerance) / 48); x <= Math.floor((b.maxX + tolerance) / 48); x++)
      for (let z = Math.floor((b.minZ - tolerance) / 48); z <= Math.floor((b.maxZ + tolerance) / 48); z++)
        keys.push(x + ',' + z);
    return keys;
  }
  constructor(volumes: Volume[]) {
    for (const v of volumes)
      for (const key of this.keys(v.box)) {
        let bin = this.bins.get(key);
        if (!bin)
          this.bins.set(key, bin = []);
        bin.push(v);
      }
  }
  find(box: Bounds) {
    const matches = new Set<Volume>();
    for (const key of this.keys(box))
      for (const v of this.bins.get(key) ?? [])
        if (overlap(box, v.box, tolerance))
          matches.add(v);
    return [...matches];
  }
}
function priority(a: Volume, b: Volume) {
  const part = Number(!!b.building.part) - Number(!!a.building.part);
  return part || a.area - b.area || (a.building.id < b.building.id ? -1 : a.building.id > b.building.id ? 1 : 0);
}
function getVolumes(buildings: Building[], hidden: ReadonlySet<string>) {
  const volumes: Volume[] = buildings.map((building, index) => ({
    building, index, rings: building.rings, box: polyBounds(building.rings[0]),
    area: floorArea(building.rings), low: building.baseHeight, height: building.height, top: building.height + .17, rank: 0
  }));
  const outlines = new SpatialIndex(volumes.filter(v => !v.building.part));
  const parts = new Map<Volume, Volume[]>(), hiddenParts = new Set<Volume>();
  for (const v of volumes.filter(v => v.building.part)) {
    const parents = outlines.find(v.box).filter(p => p.area + 0.05 >= v.area &&
      p.box.minX <= v.box.minX + tolerance && p.box.maxX >= v.box.maxX - tolerance &&
      p.box.minZ <= v.box.minZ + tolerance && p.box.maxZ >= v.box.maxZ - tolerance).sort(priority);
    const parent = parents.find(p => polygonClipping.difference(v.rings, p.rings)
      .reduce((s, r) => s + floorArea(r), 0) <= Math.max(.02, v.area * .00002));
    if (!parent)
      continue;
    if (hidden.has(parent.building.id))
      hiddenParts.add(v);
    const entries = parts.get(parent) ?? [];
    entries.push(v);
    parts.set(parent, entries);
    if (parent.building.heightSource === 'osm-height' && v.building.heightSource === 'osm-levels-estimate' &&
      v.building.levels && v.building.levels === parent.building.levels) {
      v.height = parent.height;
      v.top = parent.top;
    }
  }
  const pieces: Volume[] = [];
  for (const v of volumes) {
    if (hidden.has(v.building.id) || hiddenParts.has(v))
      continue;
    const children = parts.get(v);
    if (!children) {
      pieces.push(v);
      continue;
    }
    // Parts supply their own roof levels and raised bases. Only the unmodeled remainder inherits the outline.
    for (const rings of polygonClipping.difference(v.rings, ...children.map(p => p.rings))) {
      const a = floorArea(rings);
      if (a > tiny)
        pieces.push({ ...v, rings, area: a, box: polyBounds(rings[0]) });
    }
  }
  [...pieces].sort(priority).forEach((p, i) => p.rank = i);
  return pieces;
}
type Cover = {
  start: number;
  end: number;
  low: number;
  top: number;
};
function clippedWalls(owner: Volume, a: Point, b: Point, sign: number, ringIndex: number, edgeIndex: number, neighbours: Volume[], out: WallStrip[]) {
  const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
  if (length < tiny)
    return;
  const tx = dx / length, tz = dz / length, nx = tz * sign, nz = -tx * sign;
  const covers: Cover[] = [];
  for (const other of neighbours) {
    const low = Math.max(owner.low, other.low), top = Math.min(owner.top, other.top);
    if (top - low < tiny)
      continue;
    const cuts = [0, length], px = a[0] + nx * tolerance, pz = a[1] + nz * tolerance;
    for (const [j, ring] of other.rings.entries()) {
      const otherSign = Math.sign(area(ring)) * (j === 0 ? 1 : -1);
      for (let i = 1; i < ring.length; i++) {
        if (other === owner && j === ringIndex && i === edgeIndex)
          continue;
        const c = ring[i - 1], d = ring[i], sx = d[0] - c[0], sz = d[1] - c[1], span = Math.hypot(sx, sz);
        if (span < tiny)
          continue;
        const det = cross(tx, tz, sx, sz);
        if (Math.abs(det) > tiny) {
          const cx = c[0] - px, cz = c[1] - pz;
          const along = cross(cx, cz, sx, sz) / det, t = cross(cx, cz, tx, tz) / det;
          if (along > 0 && along < length && t >= 0 && t <= 1)
            cuts.push(along);
        }
        const u = (c[0] - a[0]) * tx + (c[1] - a[1]) * tz, v = (d[0] - a[0]) * tx + (d[1] - a[1]) * tz;
        let start = Math.max(0, Math.min(u, v)), end = Math.min(length, Math.max(u, v));
        if (end - start < tiny || Math.abs(v - u) < tiny || Math.abs(det / span) > .005)
          continue;
        const dist = (t: number) => ((c[0] - a[0]) + (t - u) / (v - u) * sx) * nx + ((c[1] - a[1]) + (t - u) / (v - u) * sz) * nz;
        const left = dist(start), right = dist(end), slope = (right - left) / (end - start);
        if (Math.abs(slope) > 1e-9) {
          const t0 = start + (-tolerance - left) / slope, t1 = start + (tolerance - left) / slope;
          start = Math.max(start, Math.min(t0, t1));
          end = Math.min(end, Math.max(t0, t1));
          if (end - start < tiny)
            continue;
        }
        else if (Math.abs(left) > tolerance)
          continue;
        const opposite = otherSign * (nx * sz - nz * sx) / span < 0;
        const earlierSelfEdge = other === owner && (j < ringIndex || j === ringIndex && i < edgeIndex);
        if (opposite || other.rank < owner.rank || earlierSelfEdge)
          covers.push({ start, end, low, top });
      }
    }
    if (other === owner)
      continue;
    cuts.sort((x, y) => x - y);
    for (let i = 1; i < cuts.length; i++) {
      const start = cuts[i - 1], end = cuts[i], mid = (start + end) / 2;
      const x = px + tx * mid, z = pz + tz * mid;
      if (end - start > tiny && insideRing(x, z, other.rings[0]) && !other.rings.some((r, j) => j > 0 && insideRing(x, z, r)))
        covers.push({ start, end, low, top });
    }
  }
  const stops = [...new Set([0, length, ...covers.flatMap(c => [c.start, c.end])])].sort((x, y) => x - y);
  const entrance=metroBuildingOpenings.get(owner.building.id);
  const segments=entrance&&metroStationOpeningEdge(entrance,a,b);
  const emit = (start: number, end: number, low: number, top: number) => {
    for(const segment of segments??[{from:0,to:1,arch:false}]){
      const from=Math.max(start/length,segment.from),to=Math.min(end/length,segment.to);
      const sill=segment.arch?Math.max(low,entrance!.top):low;
      if(to-from<=tiny||top-sill<=tiny)continue;
      out.push({
        index: owner.index, id: owner.building.id, part: Boolean(owner.building.part), kind: owner.building.kind, a, b, length, start: from, end: to,
        low:sill, top, base: owner.low, height: owner.height
      });
    }
  };
  for (let i = 1; i < stops.length; i++) {
    const start = stops[i - 1], end = stops[i];
    if (end - start < tiny)
      continue;
    const mid = (start + end) / 2;
    const masks = covers.filter(c => c.start <= mid && c.end >= mid).sort((l, r) => l.low - r.low);
    let lo = owner.low;
    for (const c of masks) {
      emit(start, end, lo, c.low);
      lo = Math.max(lo, c.top);
    }
    emit(start, end, lo, owner.top);
  }
}
/** Resolve visible surfaces only; source IDs, ground collision and the atlas retain the public features. */
export function genericBuildingSurfaces(buildings: Building[], hidden: ReadonlySet<string> = new Set()) {
  const work = buildGenericSurfaces(buildings, hidden);
  let item = work.next();
  while (!item.done) item = work.next();
  return item.value;
}
export function* buildGenericSurfaces(buildings: Building[], hidden: ReadonlySet<string>) {
  const pieces = getVolumes(buildings, hidden), index = new SpatialIndex(pieces), walls: WallStrip[] = [];
  const roofs: {
    rings: Point[][];
    height: number;
    index: number;
  }[] = [];
  for (const p of pieces) {
    const nearby = index.find(p.box).filter(q => q !== p);
    for (const [j, ring] of p.rings.entries()) {
      const sign = Math.sign(area(ring)) * (j === 0 ? 1 : -1);
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1], b = ring[i], box = polyBounds([a, b]);
        clippedWalls(p, a, b, sign, j, i, [p, ...nearby.filter(q => overlap(q.box, box, tolerance))], walls);
      }
    }
    const masks = nearby.filter(q => q.low < p.top - tiny && (q.top > p.top + tolerance ||
      Math.abs(q.top - p.top) <= tolerance && q.rank < p.rank) &&
      Math.min(p.box.maxX, q.box.maxX) - Math.max(p.box.minX, q.box.minX) > tiny &&
      Math.min(p.box.maxZ, q.box.maxZ) - Math.max(p.box.minZ, q.box.minZ) > tiny);
    const faces = masks.length ? polygonClipping.difference(p.rings, ...masks.map(q => q.rings)) : [p.rings];
    for (const rings of faces)
      if (floorArea(rings) > tiny)
        roofs.push({ rings, height: p.top, index: p.index });
    yield;
  }
  return { walls, roofs };
}
export function facadeBands(w: WallStrip) {
  const plinth = (w.kind === 'garage' || windowSeed(w.id) < .2) && w.base === 0 ? Math.min(.82, w.height) : w.base;
  const cornice = Math.max(plinth, w.height - .35);
  const wallU = Math.max(.25, Math.round(w.length / 3.15) / 4);
  const wallV = Math.max(.5, (w.height - w.base) / 6.4) / Math.max(tiny, w.height - plinth);
  const bands: {
    kind: 'brick' | 'wall' | 'trim';
    lo: number;
    hi: number;
    u0: number;
    u1: number;
    v0: number;
    v1: number;
  }[] = [];
  const add = (kind: 'brick' | 'wall' | 'trim', a: number, b: number, u: number, v: number) => {
    const lo = Math.max(w.low, a), hi = Math.min(w.top, b);
    if (hi > lo + tiny)
      bands.push({ kind, lo, hi, u0: w.start * u, u1: w.end * u, v0: (lo - a) * v, v1: (hi - a) * v });
  };
  add('brick', w.base, plinth, w.length / 2.6, 1 / 2.6);
  add('wall', plinth, cornice, wallU, wallV);
  add('trim', cornice, w.height + .17, 1, 1);
  return bands;
}
