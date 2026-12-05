import type { Point } from './area';
import { TILE_SIZE, type RegionalTile, type RegionWay } from './regional-tile';

type GroundWays = { roads: RegionWay[]; paths: RegionWay[] };
const onGround = (way: RegionWay) => !way.tunnel && (way.layer ?? 0) >= 0 && !way.bridge;
const samePoint = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const sourceId = (way: RegionWay) => way.id.split('@', 1)[0];
const area2 = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const minimumArea2 = 1e-7;

export function periodRoadName(way: RegionWay): RegionWay {
  // OSM versions 92409494/4 and 93057744/11 carry this name through January 2022.
  return ['way/92409494', 'way/93057744'].includes(sourceId(way))
    ? { ...way, name: 'Бердское шоссе' } : way;
}

export function roadContext(tile: RegionalTile, resident: ReadonlyMap<string, RegionalTile>) {
  const { minX, minZ } = tile.data.bounds;
  const x = minX / TILE_SIZE, z = minZ / TILE_SIZE;
  const neighbors: RegionalTile[] = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const candidate = resident.get('r' + (x + dx) + '_' + (z + dz));
    if (candidate) neighbors.push(candidate);
  }
  return neighbors;
}

/** Render each ribbon from source vertices on both sides of the crop. */
export function regionalGroundWays(tile: RegionalTile, neighbors: readonly RegionalTile[]): GroundWays {
  const bounds = tile.data.bounds;
  const spans: GroundWays = { roads: [], paths: [] };
  for (const kind of ['roads', 'paths'] as const) {
    const groups = new Map<string, RegionWay[]>();
    for (const source of [tile, ...neighbors]) for (const way of source.data[kind]) {
      if (!onGround(way) || way.points.length < 2) continue;
      if (source !== tile) {
        // The capped miter in roadStrips never reaches beyond one source width.
        const m = way.width;
        if (!way.points.some(([x, z], i) => {
          const [px, pz] = way.points[Math.max(0, i - 1)];
          return Math.min(x, px) <= bounds.maxX + m && Math.max(x, px) >= bounds.minX - m &&
            Math.min(z, pz) <= bounds.maxZ + m && Math.max(z, pz) >= bounds.minZ - m;
        })) continue;
      }
      const key = JSON.stringify([sourceId(way), way.kind, way.width, way.lanes, way.oneway, way.surface, way.layer ?? 0]);
      const group = groups.get(key);
      if (group) group.push(way);
      else groups.set(key, [way]);
    }
    for (const group of groups.values()) {
      const pending = new Set(group.sort((a, b) => a.id.localeCompare(b.id)));
      while (pending.size) {
        const first = pending.values().next().value!;
        pending.delete(first);
        let points = first.points;
        const directed = first.kind === 'motorway' || ['yes', 'true', '1', '-1'].includes(first.oneway ?? '');
        for (const append of [true, false]) {
          for (;;) {
            const endpoint = append ? points.at(-1)! : points[0];
            if (samePoint(points[0], points.at(-1)!)) break;
            const links = [...pending].flatMap(way => {
              const candidate = append ? way.points[0] : way.points.at(-1)!;
              if (samePoint(endpoint, candidate)) return [{ way, points: way.points }];
              const otherEnd = append ? way.points.at(-1)! : way.points[0];
              return !directed && samePoint(endpoint, otherEnd) ? [{ way, points: [...way.points].reverse() }] : [];
            });
            if (links.length !== 1) break;
            const link = links[0];
            pending.delete(link.way);
            points = append ? [...points, ...link.points.slice(1)] : [...link.points.slice(0, -1), ...points];
          }
        }
        spans[kind].push(points === first.points ? first : { ...first, points });
      }
    }
  }
  return spans;
}

// Clip the road outline to each ground triangle. Every resulting face then lies
// on the same plane as the ground, even across the diagonal of a steep cell.
function clip(points: Point[], distance: (point: Point) => number) {
  const output: Point[] = [];
  let a = points[points.length - 1];
  if (!a) return output;
  let da = distance(a);
  for (const b of points) {
    const db = distance(b);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      output.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (db >= 0) output.push(b);
    a = b; da = db;
  }
  return output;
}

export function* roadStrips(way: RegionWay) {
  if (!onGround(way)) return;
  const points = way.points.filter((p, i, all) => !i || !samePoint(p, all[i-1]));
  if (points.length < 2) return;
  const normals = points.slice(1).map(([x,z], i) => {
    const dx=x-points[i][0], dz=z-points[i][1], len=Math.hypot(dx,dz);
    return [-dz/len, dx/len] as Point;
  });
  const sides = points.map(([x,z], i) => {
    const a=normals[Math.max(0,i-1)], b=normals[Math.min(i,normals.length-1)];
    const scale=way.width/2/Math.max(.5,1+a[0]*b[0]+a[1]*b[1]);
    const dx=(a[0]+b[0])*scale, dz=(a[1]+b[1])*scale;
    return [[x+dx,z+dz],[x-dx,z-dz]] as [Point,Point];
  });
  let distance=0;
  for (let i=1;i<sides.length;i++) {
    const [ax,az]=points[i-1], [bx,bz]=points[i],length=Math.hypot(bx-ax,bz-az);
    const [nx,nz]=normals[i-1],start=distance;
    const uv=(x:number,z:number):Point=>[.5+((x-ax)*nx+(z-az)*nz)/way.width,
      (start+(x-ax)*nz-(z-az)*nx)/12];
    distance+=length;
    yield { quad: [sides[i-1][0],sides[i][0],sides[i][1],sides[i-1][1]], uv };
  }
}

export function roadFaces(tile: RegionalTile, way: RegionWay, emit: (polygon: Point[], uv:(x:number,z:number)=>Point) => void) {
  const {bounds}=tile.data, step=tile.spacing;
  for (const { quad, uv } of roadStrips(way)) {
    const xs=quad.map(p=>p[0]-bounds.minX), zs=quad.map(p=>p[1]-bounds.minZ);
    const startX=Math.max(0,Math.floor(Math.min(...xs)/step)), startZ=Math.max(0,Math.floor(Math.min(...zs)/step));
    const endX=Math.min(tile.nodes-2,Math.floor(Math.max(...xs)/step)), endZ=Math.min(tile.nodes-2,Math.floor(Math.max(...zs)/step));
    for (let row=startZ;row<=endZ;row++) for (let col=startX;col<=endX;col++) {
      const x=bounds.minX+col*step, z=bounds.minZ+row*step;
      let patch=clip(quad,p=>p[0]-x);
      patch=clip(patch,p=>x+step-p[0]);
      patch=clip(patch,p=>p[1]-z);
      patch=clip(patch,p=>z+step-p[1]);
      if (patch.length<3) continue;
      const diagonal=(p:Point)=>x+z+step-p[0]-p[1];
      for (const polygon of [clip(patch,diagonal),clip(patch,p=>-diagonal(p))]) {
        for (let i = polygon.length - 1; i >= 0 && polygon.length >= 3; i--) {
          const previous = polygon[(i + polygon.length - 1) % polygon.length];
          const next = polygon[(i + 1) % polygon.length];
          if (Math.abs(area2(previous,polygon[i],next)) < minimumArea2) polygon.splice(i, 1);
        }
        if (polygon.length < 3) continue;
        const a = polygon[0];
        const fans = polygon.slice(2).map((c, i) => area2(a,polygon[i + 1],c) < -minimumArea2);
        if (fans.every(Boolean)) emit(polygon,uv);
        else for (let i = 0; i < fans.length; i++) if (fans[i]) emit([a,polygon[i + 1],polygon[i + 2]],uv);
      }
    }
  }
}
