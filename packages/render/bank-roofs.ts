import * as T from 'three';
import type { Building, Point } from '../world/area';
import { DetailBatch } from './district-batch';

type Rect = [number, number, number, number];
type V2 = [number, number];
type Plane = [number, number, number];
type Frame = {
  yaw: number; cx: number; cz: number; span: number;
  at(u: number, y: number, depth: number): [number, number, number];
};

// Intersect each original footprint triangle with the rectangular roof section
// and the four sloping planes. This also retains courtyard holes and chamfers.
function clip(ring: V2[], [a, b, c]: Plane): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c;
    if (dp >= 0) out.push(p);
    if ((dp >= 0) !== (dq >= 0)) {
      const t = dp / (dp - dq);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  }
  return out;
}

export function addHipRoof(batch: DetailBatch, material: T.Material, building: Building, frame: Frame,
  rect: Rect, eave: number, rise: number) {
  const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw);
  const local = ([x, z]: Point) => new T.Vector2(
    (x - frame.cx) * c - (z - frame.cz) * s, (x - frame.cx) * s + (z - frame.cz) * c);
  const rings = building.rings.map(r => r.slice(0, -1).map(local));
  const triangles = T.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
  const verts = rings.flat(), [u0, u1, v0, v1] = rect;
  const run = Math.min(u1 - u0, v1 - v0) * .5;
  const sides: Plane[] = [[1, 0, -u0], [-1, 0, u1], [0, 1, -v0], [0, -1, v1]];
  const pts: number[] = [], uv: number[] = [];
  for (const indices of triangles) {
    const triangle = indices.map(i => [verts[i].x, verts[i].y] as V2);
    const base = sides.reduce((p, side) => clip(p, side), triangle);
    for (const plane of sides) {
      let face = base;
      for (const other of sides) {
        if (other === plane) continue;
        face = clip(face, [other[0] - plane[0], other[1] - plane[1], other[2] - plane[2]]);
      }
      for (let i = 1; i + 1 < face.length; i++) {
        const [a, b, d] = [face[0], face[i], face[i + 1]];
        const area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
        if (Math.abs(area) < 1e-7) continue;
        for (const [x, z] of area < 0 ? [a, b, d] : [a, d, b]) {
          const y = eave + rise * (plane[0] * x + plane[1] * z + plane[2]) / run;
          pts.push(...frame.at(x, y, z)); uv.push(x, z);
        }
      }
    }
  }
  if (!pts.length) return;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  batch.add(material, geometry, [0, 0, 0]);
}

export const bankRoofMaterials = {
  burgundy: 0x874652, weathered: 0x985765, silver: 0xa7adab,
};

export function roofBounds(building: Building, frame: Frame, ringIndex = 0): Rect {
  const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw);
  const points = building.rings[ringIndex].map(([x,z]) => {
    const dx = x-frame.cx, dz = z-frame.cz;
    return [dx*c-dz*s, dx*s+dz*c];
  });
  return [Math.min(...points.map(p=>p[0])),Math.max(...points.map(p=>p[0])),
    Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[1]))];
}

export function addBusinessRoof(building: Building, front: Frame, batch: DetailBatch, material: T.Material, height: number) {
  if(building.rings.length<2)return;
  const [u0,u1,v0,v1] = roofBounds(building,front);
  const [a,b,c,d] = roofBounds(building,front,1);
  // Four separate roof runs encircle the mapped open hotel courtyard.
  for(const rect of [[u0,a,v0,v1],[b,u1,v0,v1],[a,b,v0,c],[a,b,d,v1]] as Rect[]) {
    addHipRoof(batch,material,building,front,rect,height+.14,1.26);
  }
}

export const bankConnectorEave = 10.35;

export function addBankRoofs(b: Building, f: Frame, shell: DetailBatch, wall: T.Material, total: number) {
  const metal = new T.MeshStandardMaterial({ color: bankRoofMaterials.burgundy, roughness: .72 });
  const wing = new T.MeshStandardMaterial({ color: bankRoofMaterials.weathered, roughness: .75 });
  const half = f.span / 2, depth = 22.27, low = bankConnectorEave, eave = total - .82;
  // The recorded 56 × 22 m banking hall is taller than either return.
  shell.box(wall, f.at(0, (low + eave) / 2, -depth / 2), [f.span, eave - low, depth], f.yaw);
  addHipRoof(shell, metal, b, f, [-half-.08, half+.08, -depth-.08, .08], eave, 1.04);
  addHipRoof(shell, wing, b, f, [18.95, 34.78, -41.25, -depth], low+.13, 1.12);
  addHipRoof(shell, metal, b, f, [half-.08, 34.78, -depth, .08], low+.14, .67);
  shell.box(wall, f.at(0, total-.42, -.13), [f.span, .84, .29], f.yaw);
}
