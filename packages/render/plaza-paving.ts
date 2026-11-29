import * as THREE from 'three';
import type { Point, Surface } from '../world/area';
import { streetLevels } from '../world/street-levels';
export { plazaPavingId } from '../world/street-levels';
const camera: Point = [97.86, -121.29];
const east = new THREE.Vector2(1, -.174).normalize();
const bandStart = 2.2, bandEnd = 2.66, forecourt = 65;

type CutVertex = { x: number; z: number; along: number; across: number };

function transform([x, z]: Point): CutVertex {
  const dx = x - camera[0], dz = z - camera[1];
  return { x, z, along: dx * east.x + dz * east.y, across: -dx * east.y + dz * east.x };
}

function cut(polygon: CutVertex[], at: number, keepEast: boolean) {
  const result: CutVertex[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const insideA = keepEast ? a.along >= at : a.along <= at;
    const insideB = keepEast ? b.along >= at : b.along <= at;
    if (insideA) result.push(a);
    if (insideA !== insideB) {
      const t = (at - a.along) / (b.along - a.along);
      result.push({
        x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z), along: at,
        across: a.across + t * (b.across - a.across)
      });
    }
  }
  return result;
}

/** Split the mapped pedestrian area, including its monument hole, at the material changes. */
export function makePlazaPaving(surface: Surface, plain: THREE.Texture, bond: THREE.Texture, fan: THREE.Texture) {
  const zones = [
    { name: 'memorial slabs', lo: -Infinity, hi: bandStart, tex: plain, color: 0xffffff, repeat: 3.30 },
    { name: 'light stone band', lo: bandStart, hi: bandEnd, tex: plain, color: 0xffffff, repeat: 3.30 },
    { name: 'square and bar paving', lo: bandEnd, hi: forecourt, tex: bond, color: 0xffffff, repeat: 3.0 },
    { name: 'theatre quarter fans', lo: forecourt, hi: Infinity, tex: fan, color: 0xf3f1eb, repeat: 2.0 },
  ];
  const rings = surface.rings.map(ring => {
    const pts = ring.map(([x, z]) => new THREE.Vector2(x, z));
    if (pts[0].equals(pts[pts.length - 1])) pts.pop();
    return pts;
  });
  const indices = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
  const vertices = rings.flat().map(p => transform([p.x, p.y]));
  const group = new THREE.Group();
  group.name = 'Lenin Square paving';
  for (const zone of zones) {
    const pos: number[] = [], uv: number[] = [];
    const isBand = zone.lo === bandStart;
    for (const tri of indices) {
      let poly = tri.map(i => vertices[i]);
      if (Number.isFinite(zone.lo)) poly = cut(poly, zone.lo, true);
      if (Number.isFinite(zone.hi)) poly = cut(poly, zone.hi, false);
      for (let i = 1; i + 1 < poly.length; i++) {
        const a = poly[0], b = poly[i], c = poly[i + 1];
        const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
        if (Math.abs(cross) < 1e-8) continue;
        for (const p of cross < 0 ? [a, b, c] : [a, c, b]) {
          pos.push(p.x, streetLevels.plaza, p.z);
          // Fit one continuous stone across the band's width, with joints along its length.
          if (isBand) uv.push(.20 + .108 * (p.along - bandStart) / (bandEnd - bandStart), p.across / 4.8);
          else uv.push(p.along / zone.repeat, p.across / zone.repeat);
        }
      }
    }
    if (!pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const color = new THREE.Color(zone.color);
    if (isBand) color.multiplyScalar(1.65);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: zone.tex, color }));
    mesh.name = zone.name;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
