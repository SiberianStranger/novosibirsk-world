import { segmentDistance, type Point } from './area';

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

/** Break the wall exactly where the ground plane changes under it. */
export function foundationEdge(a:Point,b:Point,spacing:number):Point[]{
  const dx=b[0]-a[0],dz=b[1]-a[1],cuts:number[]=[];
  for(const [start,delta] of [[a[0],dx],[a[1],dz],[a[0]+a[1],dx+dz]]){
    const end=start+delta,first=Math.floor(Math.min(start,end)/spacing)+1;
    for(let k=first;k*spacing<Math.max(start,end);k++)cuts.push((k*spacing-start)/delta);
  }
  cuts.sort((a,b)=>a-b);
  const points:Point[]=[a];
  for(let i=0;i<cuts.length;i++){
    if(i && cuts[i]-cuts[i-1]<1e-8)continue;
    points.push([a[0]+cuts[i]*dx,a[1]+cuts[i]*dz]);
  }
  points.push(b);return points;
}

/** Horizontal floor at the uphill wall, with foundations extending to the local ground. */
export function buildingDatum(ring:readonly Point[],elevation:(x:number,z:number)=>number,spacing:number,buildingId?:string){
  let base=-Infinity;
  for(let i=0;i<ring.length;i++)for(const p of foundationEdge(ring[i],ring[(i+1)%ring.length],spacing))
    base=Math.max(base,elevation(...p));
  // The palace entrance sits on the forecourt side of a sloping parcel.
  // Keep its datum at the entrance rather than the uphill rear wall.
  return buildingId === 'way/48119768' ? Math.min(base,elevation(1963.65,-5124.95)) : base;
}

type Position3 = [number,number,number];
type Quad = (a:Position3,b:Position3,c:Position3,d:Position3)=>void;

/** Side girders, handrails and land-side piers of a raised pedestrian deck. */
export function footbridgeStructure(way:BridgeWay, elevation:(i:number,t:number,x:number,z:number)=>number,
  terrain:(x:number,z:number)=>number, roads:readonly BridgeWay[], face:Quad) {
  const beam=(a:Position3,b:Position3,width:number,height:number)=>{
    const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);
    if(!len) return;
    const nx=-dz/len*width/2,nz=dx/len*width/2;
    const corners=(p:Position3):Position3[]=>[
      [p[0]+nx,p[1],p[2]+nz],[p[0]-nx,p[1],p[2]-nz],
      [p[0]-nx,p[1]+height,p[2]-nz],[p[0]+nx,p[1]+height,p[2]+nz]];
    const l=corners(a),r=corners(b);
    for(let i=0;i<4;i++){const j=(i+1)%4;face(l[i],r[i],r[j],l[j]);}
    face(l[3],l[2],l[1],l[0]);face(r[0],r[1],r[2],r[3]);
  };
  let previous:Position3[]=[];
  bridgeSections(way,elevation,(x,y,z,nx,nz,j)=>{
    const ends:Position3[]=[[x+nx,y,z+nz],[x-nx,y,z-nz]];
    if(j) {
      beam([previous[0][0],previous[0][1]-.24,previous[0][2]],
        [ends[0][0],y-.24,ends[0][2]],.13,.24);
      beam([previous[1][0],previous[1][1]-.24,previous[1][2]],
        [ends[1][0],y-.24,ends[1][2]],.13,.24);
      for(const side of [0,1]){
        const a=previous[side],b=ends[side];
        for(const h of [.54,1.0]) beam([a[0],a[1]+h,a[2]],[b[0],b[1]+h,b[2]],.055,.065);
        const count=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[2]-a[2])/2));
        for(let n=0;n<count;n++){
          const t=n/count,px=a[0]+t*(b[0]-a[0]),py=a[1]+t*(b[1]-a[1]),pz=a[2]+t*(b[2]-a[2]);
          beam([px-.027,py,pz],[px+.027,py,pz],.054,1.04);
        }
      }
    }
    previous=ends;
  });
  for(const i of [0,way.points.length-1]){
    const [x,z]=way.points[i],ground=terrain(x,z);
    const height=elevation(i===0?1:i,i===0?0:1,x,z)-ground-.2;
    const onRoad=roads.some(road=>road.points.some((b,i)=>i>0 && segmentDistance(x,z,road.points[i-1],b)<road.width/2+.5));
    if(height>1.2 && !onRoad) beam([x-.27,ground-.1,z],[x+.27,ground-.1,z],.54,height+.1);
  }
}
