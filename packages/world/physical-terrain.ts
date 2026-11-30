import type { Point } from './area';

export interface TerrainGrid {
  readonly nodes: number;
  readonly spacing: number;
  readonly heights: Float32Array;
  readonly data: { bounds: { minX: number; minZ: number } };
}

export function terrainTriangles(grid: TerrainGrid, omit: (x: number, z: number) => boolean) {
  const { nodes, spacing, heights, data: { bounds } } = grid;
  const vertices = new Float32Array(nodes * nodes * 3);
  const indices: number[] = [];
  for (let row = 0; row < nodes; row++) for (let column = 0; column < nodes; column++) {
    const index = row * nodes + column;
    vertices[index * 3] = column * spacing;
    vertices[index * 3 + 1] = heights[index];
    vertices[index * 3 + 2] = row * spacing;
    if (row + 1 === nodes || column + 1 === nodes || omit(bounds.minX + (column + 0.5) * spacing,
      bounds.minZ + (row + 0.5) * spacing)) continue;
    // The same northeast/southwest triangle split used by RegionalTile.terrain.
    indices.push(index, index + nodes, index + 1, index + 1, index + nodes, index + nodes + 1);
  }
  return { vertices, indices: Uint32Array.from(indices) };
}

export interface BridgeWay {
  readonly points: readonly Point[];
  readonly width: number;
}

export function bridgeSections(way: BridgeWay, elevation: (segment: number, t: number, x: number, z: number) => number,
  section: (x: number, y: number, z: number, offsetX: number, offsetZ: number, index: number) => void) {
  for (let i = 1; i < way.points.length; i++) {
    const [a, b] = [way.points[i - 1], way.points[i]];
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (!length) continue;
    const xOffset = -dz / length * way.width / 2, zOffset = dx / length * way.width / 2;
    const count = Math.ceil(length / 8);
    for (let index = 0; index <= count; index++) {
      const t = index / count, x = a[0] + dx * t, z = a[1] + dz * t;
      section(x, elevation(i, t, x, z), z, xOffset, zOffset, index);
    }
  }
}

/** Horizontal building floor at the uphill wall, with foundations extending to the local ground. */
export function buildingDatum(ring: readonly Point[], elevation: (x: number,z: number)=>number) {
  let base=-Infinity;
  for (let i=0;i<ring.length;i++) {
    const a=ring[i], b=ring[(i+1)%ring.length];
    const sections=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/16));
    for(let j=0;j<sections;j++) {
      const t=j/sections;
      base=Math.max(base,elevation(a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])));
    }
  }
  return base;
}
