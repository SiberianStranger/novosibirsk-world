import * as T from 'three';
import type { Building, Point } from './area';
import { centerFrontages } from './center-frontages';

export type RoofRect = [number, number, number, number];
type V2 = [number, number];
type Plane = [number, number, number];
export type RoofFrame = {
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

export function hipRoofGeometry(building: Building, frame: RoofFrame,
  rect: RoofRect, eave: number, rise: number) {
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
  return geometry;
}


export const bankConnectorEave = 10.35;

export function bankRoofFrame(b:Building):RoofFrame|undefined {
  const ring=b.rings[0], [x,z]=centerFrontages.bank.mainEdges[0];
  const sign=Math.sign(ring.slice(1).reduce((n,p,i)=>n+ring[i][0]*p[1]-p[0]*ring[i][1],0));
  for(let i=1;i<ring.length;i++){
    const [ax,az]=ring[i-1],[bx,bz]=ring[i],cx=(ax+bx)/2,cz=(az+bz)/2;
    if(Math.hypot(cx-x,cz-z)>1)continue;
    const span=Math.hypot(bx-ax,bz-az),nx=sign*(bz-az)/span,nz=sign*(ax-bx)/span;
    return {cx,cz,span,yaw:Math.atan2(nx,nz),at:(u,y,d)=>[cx+nz*u+nx*d,b.baseHeight+y,cz-nx*u+nz*d]};
  }
}
type Part={surface:'wall'|'metal'|'wing';geometry:T.BufferGeometry;position:[number,number,number];yaw:number};

export function bankStructuralParts(b:Building, f:RoofFrame) {
  const parts:Part[]=[], total=centerFrontages.bank.height, half=f.span/2, depth=22.27, low=bankConnectorEave, eave=total-.82;
  const loop=(r:Point[])=>r.map(([x,z])=>new T.Vector2(x,-z));
  const shape=new T.Shape(loop(b.rings[0]));shape.holes=b.rings.slice(1).map(r=>new T.Path(loop(r)));
  const slab=(surface:Part['surface'],bottom:number,height:number)=>parts.push({surface,
    geometry:new T.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false}).rotateX(-Math.PI/2),position:[0,b.baseHeight+bottom,0],yaw:0});
  slab('wall',0,low);slab('metal',low,.12);
  const box=(size:[number,number,number],position:[number,number,number])=>parts.push({surface:'wall',geometry:new T.BoxGeometry(...size),position,yaw:f.yaw});
  const roof=(surface:Part['surface'],r:RoofRect,y:number,rise:number)=>{
    const geometry=hipRoofGeometry(b,f,r,y,rise);
    if(geometry)parts.push({surface,geometry,position:[0,0,0],yaw:0});
  };
  box([f.span,eave-low,depth],f.at(0,(low+eave)/2,-depth/2));
  roof('metal',[-half-.08,half+.08,-depth-.08,.08],eave,1.04);
  roof('wing',[18.95,34.78,-41.25,-depth],low+.13,1.12);
  roof('metal',[half-.08,34.78,-depth,.08],low+.14,.67);
  box([f.span,.84,.29],f.at(0,total-.42,-.13));
  return parts;
}
