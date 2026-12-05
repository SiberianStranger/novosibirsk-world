import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';
import { polyBounds, type Point, type Way } from '../world/area';

type Bounds = ReturnType<typeof polyBounds>;
export const legacyWaterY = 0;
export const intersects = (a: Bounds, b: Bounds) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;

export function groundRectangle(minX:number,minZ:number,maxX:number,maxZ:number): Polygon {
  return [[[minX,minZ],[minX,maxZ],[maxX,maxZ],[maxX,minZ],[minX,minZ]]];
}

export function roadStripRing(a:Point,b:Point,width:number): Point[] | undefined {
  const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
  if (length < .01) return;
  const x=-dz*width/(2*length),z=dx*width/(2*length);
  return [[a[0]+x,a[1]+z],[b[0]+x,b[1]+z],[b[0]-x,b[1]-z],[a[0]-x,a[1]-z]];
}

export function roadJointRing(x:number,z:number,r:number):Point[] {
  return Array.from({length:10}, (_, i) => [
    x+r*Math.cos(i*Math.PI/5), z+r*Math.sin(i*Math.PI/5),
  ]);
}

/** Only the open part of the junction needs infill. The visible roadway owns
 * its exact strips and bend caps, including where an approach crosses the infill. */
export function avenueInfill(avenue:Point[],roads:Way[]): MultiPolygon {
  if (avenue.length<3) return [];
  const bounds=polyBounds(avenue);
  let unpaved:MultiPolygon=[[avenue]];
  const subtract=(ring:Point[])=>{
    if (intersects(bounds,polyBounds(ring))) unpaved=polygonClipping.difference(unpaved,[ring]);
  };
  for (const way of roads) {
    if ((way.layer??0)<0 || !intersects(bounds,expand(polyBounds(way.points),way.width/2))) continue;
    for (let i=1;i<way.points.length;i++) {
      const ring=roadStripRing(way.points[i-1],way.points[i],way.width);
      if (ring) subtract(ring);
    }
    for (const [x,z] of way.points.slice(1,-1)) subtract(roadJointRing(x,z,way.width/2));
  }
  return unpaved;
}

function expand(bounds:Bounds,margin:number):Bounds {
  return { minX:bounds.minX-margin,minZ:bounds.minZ-margin,maxX:bounds.maxX+margin,maxZ:bounds.maxZ+margin };
}
