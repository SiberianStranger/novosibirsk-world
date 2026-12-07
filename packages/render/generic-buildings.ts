import { windowSeed } from './weather/window-occupancy';
import polygonClipping from 'polygon-clipping';
import { insideRing, insideSurface, OPERA_ID, polyBounds, type Building, type Point } from '../world/area';
import { metroBuildingOpenings, metroStationOpeningEdge } from '../world/metro-entrances';
import {
  resolveBuildingArchetype,
  type EnrichedBuilding,
  type ResolvedBuildingArchetype,
} from '../world/housing-series';
type Bounds = ReturnType<typeof polyBounds>;
type Volume = {
  building: EnrichedBuilding;
  archetype: ResolvedBuildingArchetype;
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
  archetype?: ResolvedBuildingArchetype;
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
  const volumes: Volume[] = buildings.map((building, index) => {
    const enriched = building as EnrichedBuilding;
    const archetype = resolveBuildingArchetype(enriched);
    const parapet = enriched.seriesGroup ? archetype.parapetM : .17;
    return {
      building: enriched, archetype, index, rings: building.rings, box: polyBounds(building.rings[0]),
      area: floorArea(building.rings), low: building.baseHeight, height: building.height,
      top: building.height + (archetype.roofShape === 'flat' ? parapet : 0), rank: 0
    };
  });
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
        low:sill, top, base: owner.low, height: owner.height, archetype: owner.archetype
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
    archetype?: ResolvedBuildingArchetype;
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
        roofs.push({ rings, height: p.top, index: p.index, archetype: p.archetype });
    yield;
  }
  return { walls, roofs };
}
export function facadeBands(w: WallStrip) {
  const arch = w.archetype;
  const hasSeries = Boolean(arch?.series);
  const plinthTarget = hasSeries ? arch!.plinthM : (w.kind === 'garage' || windowSeed(w.id) < .2 ? .82 : 0);
  const plinth = plinthTarget > 0 && w.base === 0 ? Math.min(plinthTarget, w.height) : w.base;
  const corniceDrop = arch?.series === 'stalinka' ? .48 : .35;
  const cornice = Math.max(plinth, w.height - corniceDrop);
  const bayWidth = arch?.bayWidthM ?? 3.15;
  const wallU = Math.max(.25, Math.round(w.length / bayWidth) / 4);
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
  add('trim', cornice, w.top, 1, 1);
  return bands;
}

export type Point3 = readonly [number, number, number];
export type ProceduralQuad = {
  readonly corners: readonly [Point3, Point3, Point3, Point3];
  readonly tint: readonly [number, number, number];
};

/** Generate pitched roof triangles (and gable wall triangles when gabled) for a single polygon footprint. */
export function pitchedRoofGeometry(
  rings: readonly Point[][],
  eaveY: number,
  ridgeRise: number,
  shape: 'gabled' | 'hipped' | 'pyramidal',
) {
  const roofTris: [Point3, Point3, Point3][] = [];
  const gableTris: [Point3, Point3, Point3][] = [];
  if (rings.length !== 1 || ridgeRise <= .05) return { roofTris, gableTris };
  const raw = rings[0];
  const pts = raw.length > 2 && raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1]
    ? raw.slice(0, -1)
    : raw;
  if (pts.length < 3) return { roofTris, gableTris };
  const peakY = eaveY + ridgeRise;

  if (pts.length === 4 && (shape === 'gabled' || shape === 'hipped')) {
    const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const span01 = dist(pts[0], pts[1]) + dist(pts[2], pts[3]);
    const span12 = dist(pts[1], pts[2]) + dist(pts[3], pts[0]);
    const start = span01 < span12 ? 0 : 1;
    const c0 = pts[start], c1 = pts[(start + 1) % 4], c2 = pts[(start + 2) % 4], c3 = pts[(start + 3) % 4];
    const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let r0 = mid(c0, c1), r1 = mid(c2, c3);
    if (shape === 'hipped') {
      const rdx = r1[0] - r0[0], rdz = r1[1] - r0[1], rlen = Math.hypot(rdx, rdz);
      const shortSpan = Math.min(dist(c0, c1), dist(c2, c3));
      const inset = Math.min(rlen * 0.35, shortSpan * 0.42);
      if (rlen > inset * 2.2) {
        const ux = rdx / rlen, uz = rdz / rlen;
        r0 = [r0[0] + ux * inset, r0[1] + uz * inset];
        r1 = [r1[0] - ux * inset, r1[1] - uz * inset];
      }
    }
    const p0: Point3 = [c0[0], eaveY, c0[1]];
    const p1: Point3 = [c1[0], eaveY, c1[1]];
    const p2: Point3 = [c2[0], eaveY, c2[1]];
    const p3: Point3 = [c3[0], eaveY, c3[1]];
    const m0: Point3 = [r0[0], peakY, r0[1]];
    const m1: Point3 = [r1[0], peakY, r1[1]];
    roofTris.push([p0, m0, m1], [p0, m1, p3], [p1, p2, m1], [p1, m1, m0]);
    if (shape === 'gabled') {
      gableTris.push([p0, p1, m0], [p2, p3, m1]);
    } else {
      roofTris.push([p0, p1, m0], [p2, p3, m1]);
    }
    return { roofTris, gableTris };
  }

  let cx = 0, cz = 0;
  for (const [x, z] of pts) { cx += x; cz += z; }
  const apex: Point3 = [cx / pts.length, peakY, cz / pts.length];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    roofTris.push([[a[0], eaveY, a[1]], [b[0], eaveY, b[1]], apex]);
  }
  return { roofTris, gableTris };
}

/** Generate lightweight batched procedural details (balconies, stair cores, entry visors, parapets) for Soviet housing series. */
export function seriesFacadeDetails(
  building: EnrichedBuilding,
  archetype: ResolvedBuildingArchetype,
  baseY: number,
  topY: number,
): ProceduralQuad[] {
  const quads: ProceduralQuad[] = [];
  if (building.part || building.baseHeight > 0 || !archetype.series || building.rings.length === 0) return quads;
  const raw = building.rings[0];
  const pts = raw.length > 2 && raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1]
    ? raw.slice(0, -1)
    : raw;
  if (pts.length < 3) return quads;

  const height = Math.max(0.5, topY - baseY);
  const floors = Math.max(1, building.levels ?? Math.round(height / 2.85));
  const floorH = height / floors;
  const trim = archetype.trimTint;
  const balconyColor: readonly [number, number, number] = [trim[0] * 0.94, trim[1] * 0.94, trim[2] * 0.94];
  const visorColor: readonly [number, number, number] = [0.45, 0.47, 0.49];

  const pushBox = (cx: number, y0: number, cz: number, tx: number, tz: number, nx: number, nz: number,
    halfW: number, h: number, depth: number, tint: readonly [number, number, number]) => {
    const a: Point = [cx - tx * halfW, cz - tz * halfW];
    const b: Point = [cx + tx * halfW, cz + tz * halfW];
    const ao: Point = [a[0] + nx * depth, a[1] + nz * depth];
    const bo: Point = [b[0] + nx * depth, b[1] + nz * depth];
    const y1 = y0 + h;
    // Front face, left, right, top, bottom (skip back against wall)
    quads.push(
      { corners: [[ao[0], y0, ao[1]], [bo[0], y0, bo[1]], [bo[0], y1, bo[1]], [ao[0], y1, ao[1]]], tint },
      { corners: [[a[0], y0, a[1]], [ao[0], y0, ao[1]], [ao[0], y1, ao[1]], [a[0], y1, a[1]]], tint },
      { corners: [[bo[0], y0, bo[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [bo[0], y1, bo[1]]], tint },
      { corners: [[ao[0], y1, ao[1]], [bo[0], y1, bo[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], tint },
      { corners: [[a[0], y0, a[1]], [b[0], y0, b[1]], [bo[0], y0, bo[1]], [ao[0], y0, ao[1]]], tint },
    );
  };

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 4) continue;
    const tx = dx / len, tz = dz / len;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const sign = insideSurface(mx + tz * 0.15, mz - tx * 0.15, building) ? -1 : 1;
    const nx = tz * sign, nz = -tx * sign;

    // Flat roof parapet collar
    if (archetype.roofShape === 'flat' && archetype.parapetM > 0.2 && height >= 6) {
      const p0: Point3 = [a[0], topY, a[1]], p1: Point3 = [b[0], topY, b[1]];
      const p2: Point3 = [b[0], topY + archetype.parapetM, b[1]], p3: Point3 = [a[0], topY + archetype.parapetM, a[1]];
      quads.push({ corners: [p0, p1, p2, p3], tint: trim });
    }

    // Stair-core vertical pilasters + entrance canopies on long facade walls (>= 18 m)
    if (archetype.stairCore && floors >= 4 && len >= 18) {
      const sections = Math.max(1, Math.min(6, Math.round(len / 18)));
      for (let s = 0; s < sections; s++) {
        const u = ((s + 0.5) / sections) * len;
        const px = a[0] + tx * u, pz = a[1] + tz * u;
        pushBox(px, baseY + Math.min(2.75, floorH * 0.92), pz, tx, tz, nx, nz, 1.35, 0.16, 1.15, visorColor);
        pushBox(px, baseY + floorH, pz, tx, tz, nx, nz, 0.95, height - floorH - 0.3, 0.12, trim);
      }
    }

    // Balcony/loggia bays on floors 2..floors for residential facades >= 9 m
    if (archetype.balconyPattern !== 'none' && archetype.balconyDepthM > 0 && floors >= 3 && len >= 9) {
      const bays = Math.min(16, Math.floor((len - 2) / archetype.bayWidthM));
      for (let bay = 0; bay < bays; bay++) {
        const place =
          archetype.balconyPattern === 'alternating' ? bay % 2 === 1 :
          archetype.balconyPattern === 'paired' ? bay % 4 === 1 || bay % 4 === 2 :
          archetype.balconyPattern === 'grouped' ? bay % 3 !== 0 :
          archetype.balconyPattern === 'classic' ? bay % 3 === 1 :
          bay % 2 === 0;
        if (!place) continue;
        const u = 1.5 + (bay + 0.5) * ((len - 3) / Math.max(1, bays));
        const bx = a[0] + tx * u, bz = a[1] + tz * u;
        const halfW = archetype.balconyPattern === 'loggia' ? 1.28 : 1.05;
        for (let fl = 1; fl < floors; fl++) {
          const fy = baseY + fl * floorH + 0.05;
          pushBox(bx, fy, bz, tx, tz, nx, nz, halfW, 0.92, archetype.balconyDepthM, balconyColor);
        }
      }
    }
  }
  return quads;
}
