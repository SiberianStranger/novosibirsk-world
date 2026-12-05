import { polyBounds, type Point, type Square, type Way } from '../world/area';
import { curbExtraWidth } from '../world/street-levels';
import { nearbyFeatures } from './nearby-features';

const mappedPaving = new Set(['paving_stones', 'sett', 'cobblestone', 'concrete', 'concrete:plates', 'bricks']);
const mappedSoil = new Set(['ground', 'earth', 'dirt', 'sand', 'unpaved', 'compacted', 'gravel', 'fine_gravel']);
export function wayCover(way: Way, pedestrian: boolean) {
  const surface = way.surface;
  if (surface === 'asphalt') return 'asphalt';
  if (surface === 'grass') return 'grass';
  if (surface && mappedPaving.has(surface)) return 'paving';
  if (surface && mappedSoil.has(surface)) return 'soil';
  if (way.kind === 'track' || way.kind === 'path') return 'soil';
  return pedestrian && way.kind !== 'cycleway' ? 'paving' : 'asphalt';
}

type Segment = { a: Point; b: Point; width: number };
function waysNear(ways: Way[], margin: number) {
  const segments = ways.flatMap(way => way.points.slice(1).map((b, i): Segment => ({
    a: way.points[i], b, width: way.width,
  })));
  return nearbyFeatures(segments, ({ a,b,width }) => {
    const m = margin + width/2;
    return { minX: Math.min(a[0],b[0])-m, minZ: Math.min(a[1],b[1])-m,
      maxX: Math.max(a[0],b[0])+m, maxZ: Math.max(a[1],b[1])+m };
  });
}

/** Estimate the paving at street-facing walls from a mapped paved walk and road.
 * Mapped surfaces are drawn above these strips, so garden boundaries remain authoritative. */
export function* frontagePaving(world: Pick<Square,'roads'|'paths'|'buildings'>): Generator<Point[][]> {
  const onGround = (way: Way) => (way.layer ?? 0) === 0 && !way.bridge;
  const paths = waysNear(world.paths.filter(way => onGround(way) && way.kind !== 'steps' &&
    way.footway !== 'crossing' && ['paving','asphalt'].includes(wayCover(way,true))), 10);
  const roads = waysNear(world.roads.filter(way => onGround(way) && way.name &&
    !['track','service'].includes(way.kind)), 16);
  for (const building of world.buildings) {
    const patches: Point[][] = [];
    const ring = building.rings[0];
    if (ring?.length >= 3 && !building.part && !building.baseHeight) {
      const b = polyBounds(ring);
      // No candidate way is close enough to reach the whole footprint.
      if (Math.max(b.maxX-b.minX,b.maxZ-b.minZ) >= 6) {
        const winding = Math.sign(ring.reduce((sum,[x,z],i) => {
          const [qx,qz] = ring[(i+1)%ring.length];
          return sum + x*qz-qx*z;
        },0));
        for (let i=0;i<ring.length;i++) {
          const a=ring[i], q=ring[(i+1)%ring.length];
          const length=Math.hypot(q[0]-a[0],q[1]-a[1]);
          if (length < 4 || !winding) continue;
          const dx=(q[0]-a[0])/length, dz=(q[1]-a[1])/length;
          const nx=dz*winding, nz=-dx*winding;
          const project=([x,z]:Point):Point => [(x-a[0])*dx+(z-a[1])*dz,(x-a[0])*nx+(z-a[1])*nz];
          const place=(along:number,side:number):Point => [a[0]+along*dx+side*nx,a[1]+along*dz+side*nz];
          const aligned=(s:Segment) => {
            const u=project(s.a),v=project(s.b);
            const run=v[0]-u[0], across=v[1]-u[1];
            if (Math.abs(run) < Math.max(2,Math.abs(across)*2.4)) return;
            return { min:Math.min(u[0],v[0]),max:Math.max(u[0],v[0]), width:s.width,
              at:(t:number)=>u[1]+across*(t-u[0])/run };
          };
          // Bound the spatial query for very long façades without changing their endpoints.
          const slices=Math.ceil(length/16);
          for (let k=0;k<slices;k++) {
            const lo=k*length/slices,hi=(k+1)*length/slices,mid=(lo+hi)/2;
            const [x,z]=place(mid,0);
            const candidates=roads(x,z).map(aligned).filter(s=>s!==undefined);
            if (!candidates.length) continue;
            for (const segment of paths(x,z)) {
              const walk=aligned(segment);
              if (!walk) continue;
              const start=Math.max(lo,walk.min), end=Math.min(hi,walk.max);
              if (end-start < 1) continue;
              const middle=(start+end)/2;
              const walkStart=walk.at(start),walkEnd=walk.at(end);
              if (Math.min(walkStart,walkEnd)<.7 || Math.max(walkStart,walkEnd)>9) continue;
              const road=candidates.find(r=>{
                if (r.min>start || r.max<end) return false;
                const curb=r.at(middle)-(r.width+curbExtraWidth)/2;
                return curb >= walk.at(middle)-.5 && curb <= walk.at(middle)+14;
              });
              if (!road) continue;
              const edge=(t:number)=>road.at(t)-(road.width+curbExtraWidth)/2;
              const curbStart=edge(start),curbEnd=edge(end);
              const reachCurb=Math.min(curbStart,curbEnd)>=1 && Math.max(curbStart,curbEnd)<=12 &&
                Math.min(curbStart-walkStart,curbEnd-walkEnd)>=-.5 &&
                Math.max(curbStart-walkStart,curbEnd-walkEnd)<=walk.width/2+3;
              const [d1,d2]=reachCurb ? [curbStart,curbEnd] : [walkStart,walkEnd];
              patches.push([place(start,0),place(end,0),place(end,d2),place(start,d1)]);
            }
          }
        }
      }
    }
    yield patches;
  }
}
