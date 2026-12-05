import type { Point } from './area';
import type { RegionalTile, RegionWay } from './regional-tile';

// Clip the road outline to each ground triangle. Every resulting face then lies
// on the same plane as the ground, even across the diagonal of a steep cell.
function clip(points: Point[], distance: (point: Point) => number) {
  const output: Point[] = [];
  let a = points[points.length - 1];
  if (!a) return output;
  let da = distance(a);
  for (const b of points) {
    const db = distance(b);
    if ((da < 0) !== (db < 0)) {
      const t = da / (da - db);
      output.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (db >= 0) output.push(b);
    a = b; da = db;
  }
  return output;
}

export function roadFaces(tile: RegionalTile, way: RegionWay, emit: (polygon: Point[], uv:(x:number,z:number)=>Point) => void,
  omitGroundCell?: (x:number,z:number)=>boolean) {
  if (way.tunnel || (way.layer ?? 0) < 0 || way.bridge) return;
  const points = way.points.filter((p, i, all) => !i || p[0] !== all[i-1][0] || p[1] !== all[i-1][1]);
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
  const {bounds}=tile.data, step=tile.spacing;
  let distance=0;
  for (let i=1;i<sides.length;i++) {
    const [ax,az]=points[i-1], [bx,bz]=points[i],length=Math.hypot(bx-ax,bz-az);
    const [nx,nz]=normals[i-1],start=distance;
    const uv=(x:number,z:number):Point=>[.5+((x-ax)*nx+(z-az)*nz)/way.width,
      (start+(x-ax)*nz-(z-az)*nx)/12];
    distance+=length;
    const quad=[sides[i-1][0],sides[i][0],sides[i][1],sides[i-1][1]];
    const xs=quad.map(p=>p[0]-bounds.minX), zs=quad.map(p=>p[1]-bounds.minZ);
    const startX=Math.max(0,Math.floor(Math.min(...xs)/step)), startZ=Math.max(0,Math.floor(Math.min(...zs)/step));
    const endX=Math.min(tile.nodes-2,Math.floor(Math.max(...xs)/step)), endZ=Math.min(tile.nodes-2,Math.floor(Math.max(...zs)/step));
    for (let row=startZ;row<=endZ;row++) for (let col=startX;col<=endX;col++) {
      const x=bounds.minX+col*step, z=bounds.minZ+row*step;
      if (omitGroundCell?.(x+step/2,z+step/2)) continue;
      let patch=clip(quad,p=>p[0]-x);
      patch=clip(patch,p=>x+step-p[0]);
      patch=clip(patch,p=>p[1]-z);
      patch=clip(patch,p=>z+step-p[1]);
      if (patch.length<3) continue;
      const diagonal=(p:Point)=>x+z+step-p[0]-p[1];
      for (const triangle of [clip(patch,diagonal),clip(patch,p=>-diagonal(p))]) {
        if (triangle.length>=3) emit(triangle,uv);
      }
    }
  }
}
