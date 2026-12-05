import { terrainTriangles, type TerrainGrid } from './physical-terrain';
import { railTileSize, type RailInfrastructure, type RailSample } from './rail-infrastructure';

export type RailTerrainGrid = TerrainGrid & { data: TerrainGrid['data'] & { bounds: { minX: number; minZ: number } } };
export type RailEarthwork = {
  triangles(omit: (x: number, z: number) => boolean): ReturnType<typeof terrainTriangles>;
  groundAt(x: number, z: number): number;
  divisionsAt(column: number, row: number): number;
  affectedCells: number;
};

type Cut = { a: RailSample; b: RailSample; bed: number; radius: number };
const groundCache = new WeakMap<TerrainGrid, WeakMap<RailInfrastructure, RailEarthwork>>();
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** The source terrain's diagonal and coordinate frame are retained in the cut mesh. */
export function railEarthwork(grid: RailTerrainGrid, rail: RailInfrastructure): RailEarthwork {
  let known = groundCache.get(grid);
  if (!known) { known = new WeakMap(); groundCache.set(grid, known); }
  const cached = known.get(rail);
  if (cached) return cached;

  const { minX, minZ } = grid.data.bounds;
  const n = grid.nodes - 1, step = grid.spacing;
  const maxX = minX + n * step, maxZ = minZ + n * step;
  const cells = new Map<number, Cut[]>();
  const intersections: { x: number; z: number; limit: number }[] = [];
  const radius = 11;
  const cellX = (x: number) => clamp(Math.floor((x - minX) / step), 0, n - 1);
  const cellZ = (z: number) => clamp(Math.floor((z - minZ) / step), 0, n - 1);
  const tileRange = (min: number, max: number) => Array.from({ length: Math.floor((max + radius) / railTileSize)
    - Math.floor((min - radius) / railTileSize) + 1 }, (_, i) => Math.floor((min - radius) / railTileSize) + i);

  const sourceAt = (x: number, z: number) => {
    const ix = cellX(x), iz = cellZ(z), index = iz * grid.nodes + ix;
    const u = clamp((x - minX) / step - ix, 0, 1), v = clamp((z - minZ) / step - iz, 0, 1);
    const h = grid.heights;
    if (u + v <= 1) return h[index] * (1 - u - v) + h[index + 1] * u + h[index + grid.nodes] * v;
    return h[index + grid.nodes + 1] * (u + v - 1) + h[index + grid.nodes] * (1 - u) + h[index + 1] * (1 - v);
  };
  for (const ix of tileRange(minX, maxX)) for (const iz of tileRange(minZ, maxZ)) {
    const key = `${ix},${iz}`;
    for (const crossing of rail.crossingTiles.get(key) ?? []) {
      intersections.push({ ...crossing.point, limit: crossing.kind === 'level_crossing' ? 7 : 3.2 });
    }
    for (const span of rail.tiles.get(key) ?? []) {
      if (span.way.structure !== 'ground' || span.way.layer > 0) continue;
      const samples = [span.from, span.to];
      for (const p of span.way.points) if (p.s > span.from && p.s < span.to) samples.push(p.s);
      for (let s = span.from + 5; s < span.to; s += 5) samples.push(s);
      samples.sort((a, b) => a - b);
      const bed = span.way.gauge / 2 + .94;
      let a = rail.sample(span.way.id, samples[0]);
      for (let i = 1; i < samples.length; i++) {
        const b = rail.sample(span.way.id, samples[i]);
        if (!a || !b || b.s - a.s < 1e-6) { a = b; continue; }
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        const z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z);
        if (x0 - radius > maxX || x1 + radius < minX || z0 - radius > maxZ || z1 + radius < minZ) { a = b; continue; }
        const probes = [a, b, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y: (a.y + b.y) / 2, dx: a.dx, dz: a.dz }];
        const depth = Math.max(...probes.flatMap(p => [-bed, 0, bed].map(d => sourceAt(p.x - p.dz * d, p.z + p.dx * d) - p.y)));
        if (depth < -.19) { a = b; continue; }
        const outer = Math.min(radius, bed + 1.5 + Math.max(0, depth) * 1.65);
        const cut = { a, b, bed, radius: outer };
        for (let cx = cellX(x0 - outer); cx <= cellX(x1 + outer); cx++) {
          for (let cz = cellZ(z0 - outer); cz <= cellZ(z1 + outer); cz++) {
            const index = cz * n + cx, group = cells.get(index) ?? [];
            group.push(cut);
            cells.set(index, group);
          }
        }
        a = b;
      }
    }
  }

  const groundAt = (x: number, z: number) => {
    const raw = sourceAt(x, z);
    if (x < minX || x > maxX || z < minZ || z > maxZ) return raw;
    const col = cellX(x), row = cellZ(z);
    const cuts = cells.get(row * n + col) ?? [];
    if (!cuts.length) return raw;
    let earth = raw;
    for (const { a, b, bed, radius } of cuts) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const distance = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (distance >= radius) continue;
      const floor = a.y + (b.y - a.y) * t - .39;
      const u = clamp((distance - bed) / (radius - bed), 0, 1);
      earth = Math.min(earth, floor + (raw - floor) * u);
    }
    if (earth === raw) return raw;
    for (const crossing of intersections) {
      const gap = Math.hypot(crossing.x - x, crossing.z - z);
      if (gap < crossing.limit + 6) {
        const t = clamp((gap - crossing.limit) / 6, 0, 1);
        earth = raw + (earth - raw) * t * t * (3 - 2 * t);
      }
    }
    return earth;
  };

  const detail = Math.min(48, Math.ceil(step / 1.35));
  const divisionsAt = (col: number, row: number) =>
    col >= 0 && col < n && row >= 0 && row < n && cells.has(row * n + col) ? detail : 1;

  function triangles(omit: (x: number, z: number) => boolean) {
    if (!cells.size) return terrainTriangles(grid, omit);
    const positions: number[] = [], indices: number[] = [];
    const subdivisions = detail * 3;
    const pointIndices = new Map<number, number>();
    const vertex = (col: number, row: number, i = 0, j = 0, divisions = 1) => {
      const gx = col * subdivisions + i * (subdivisions / divisions);
      const gz = row * subdivisions + j * (subdivisions / divisions);
      const key = gz * (n * subdivisions + 1) + gx;
      const previous = pointIndices.get(key);
      if (previous !== undefined) return previous;
      const index = positions.length / 3;
      const x = gx * step / subdivisions, z = gz * step / subdivisions;
      positions.push(x, groundAt(minX + x, minZ + z), z);
      pointIndices.set(key, index);
      return index;
    };
    const fan = (centre: number, ring: number[]) => {
      for (let i = 0; i < ring.length; i++) indices.push(centre, ring[i], ring[(i + 1) % ring.length]);
    };
    // Preserve the original sample indices for consumers clipping tile outlines.
    for (let row = 0; row <= n; row++) for (let col = 0; col <= n; col++) vertex(col, row);
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
      const divisions = divisionsAt(col,row);
      const pitch = step / divisions;
      if (divisions > 1) {
        for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
          if (omit(minX + col * step + (i + .5) * pitch, minZ + row * step + (j + .5) * pitch)) continue;
          const a = vertex(col,row,i,j,divisions), b = vertex(col,row,i,j+1,divisions);
          const c = vertex(col,row,i+1,j,divisions), d = vertex(col,row,i+1,j+1,divisions);
          indices.push(a,b,c,c,b,d);
        }
        continue;
      }
      if (omit(minX + (col+.5)*step,minZ + (row+.5)*step)) continue;
      const a = vertex(col,row), b = vertex(col,row+1);
      const c = vertex(col+1,row), d = vertex(col+1,row+1);
      const west = divisionsAt(col-1,row), north = divisionsAt(col,row-1);
      const south = divisionsAt(col,row+1), east = divisionsAt(col+1,row);
      // Subdivide only the borders shared with a fine cell. Leave the
      // original diagonal intact and weld both sides of each shared edge.
      if (west > 1 || north > 1) {
        const ring = [a];
        for (let j = 1; j <= west; j++) ring.push(vertex(col,row,0,j,west));
        ring.push(c);
        for (let i = north-1; i > 0; i--) ring.push(vertex(col,row,i,0,north));
        fan(vertex(col,row,1,1,3),ring);
      } else indices.push(a,b,c);
      if (south > 1 || east > 1) {
        const ring = [c,b];
        for (let i = 1; i <= south; i++) ring.push(vertex(col,row,i,south,south));
        for (let j = east-1; j > 0; j--) ring.push(vertex(col,row,east,j,east));
        fan(vertex(col,row,2,2,3),ring);
      } else {
        indices.push(c,b,d);
      }
    }
    return { vertices: Float32Array.from(positions), indices: Uint32Array.from(indices) };
  }

  const surface = { triangles, groundAt, divisionsAt, affectedCells: cells.size };
  known.set(rail, surface);
  return surface;
}
