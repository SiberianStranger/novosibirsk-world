import * as T from 'three';
import { theatreGardenPaths } from '../world/theatre-paths';
import { insideSurface, polyBounds, segmentDistance, type Point, type Square } from '../world/area';

export const parkIds = { north: 'way/1134456694', south: 'way/1134456695', garden: 'way/25642999' };
export type Crown = { x: number; z: number; h: number; diameter: number; variant: number; shade: number };
type Fir = [number, number, number];

// Approximate groups from a street-level and aerial comparison. Heights are visual estimates.
const firSites: Fir[] = [
  [62,-175,6.6],[65,-171,6.0],[62,-156,7.0],[68,-158,7.8],[72,-154,6.0],[76,-155,6.4],
  [71,-76,7.5],[76,-67,6.8],[72,-61,7.4],[80,-52,6.7],
  [99,-151,8.0],[148,-149,8.7],[115,-115,8.5],[154,-121,7.0],
  [-21,-4,11],[-23,10,9],[-20,24,10],[-16,37,12],[-17,48,9],[-14,61,11],
  [-11,76,10],[-10,88,9],[-11,101,9],[-24,112,10],[-37,117,9],[-47,124,10],
];

const northBelts: [Point,Point,number][] = [
  [[74,-199],[145,-213],10], [[144,-211],[151,-183],9], [[79,-196],[92,-162],7.5],
  [[139,-204],[123,-149],7.0], [[99,-151],[139,-149],7], [[153,-174],[152,-154],6.5],
  [[95,-189],[115,-191],8.0],
];
const southBelts: [Point,Point,number][] = [
  [[100,-46],[174,-59],10],[[168,-103],[178,-61],8],[[110,-109],[119,-75],8],
  [[117,-107],[152,-118],7],[[158,-99],[132,-59],7],[[101,-63],[115,-58],7],
];
const alongBelt = (x:number,z:number,belts:typeof northBelts) =>
  belts.some(([a,b,r]) => segmentDistance(x,z,a,b) < r);
const hash = (a:number,b:number,salt:number) => {
  let h=Math.imul(a+387,73856093)^Math.imul(b+193,19349663)^Math.imul(salt,83492791);
  h=Math.imul(h^(h>>>16),0x45d9f3b);
  return ((h^(h>>>16))>>>0)/4294967296;
};

export function parkPlanting(world: Square) {
  const sites = [parkIds.north,parkIds.south,parkIds.garden].map(id=>world.surfaces.find(s=>s.id===id));
  const crowns: Crown[] = [], firs: Fir[] = [];
  const polygons = [...world.buildings,...world.surfaces.filter(s=>['paving','parking','memorial','water'].includes(s.kind))]
    .map(p=>({p,b:polyBounds(p.rings[0])})).filter(({b})=>b.maxX>-210&&b.minX<190&&b.maxZ> -235&&b.minZ<240);
  const segments = [...world.paths,...theatreGardenPaths(world),...world.roads].filter(w=>(w.layer??0)>=0)
    .flatMap(w=>w.points.slice(1).map((b,i)=>({a:w.points[i],b,gap:w.width*.5+.85})))
    .filter(({a,b})=>Math.max(a[0],b[0])>-215&&Math.min(a[0],b[0])<192&&Math.max(a[1],b[1])>-240&&Math.min(a[1],b[1])<243);
  const clear=(x:number,z:number)=> !polygons.some(({p,b})=>x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ&&insideSurface(x,z,p)) &&
    !segments.some(({a,b,gap})=> x>Math.min(a[0],b[0])-gap&&x<Math.max(a[0],b[0])+gap&&
      z>Math.min(a[1],b[1])-gap&&z<Math.max(a[1],b[1])+gap&&segmentDistance(x,z,a,b)<gap) &&
    Math.hypot(x+83.47,z-123.08)>6.5;
  const parks = [world.surfaces.find(s => s.id === 'way/25642995'),sites[2]];
  for(const [i,site] of firSites.entries()) {
    const [x,z,h]=site;
    const offsets:Point[]=i<6 ? [[0,0]] : [[0,0],[-2,0],[2,0],[0,2],[0,-2],[-4,-1],[3.5,2],[-5,2]];
    for(const [dx,dz] of offsets) {
      const tx=x+dx,tz=z+dz;
      if(!parks.some(p=>p&&insideSurface(tx,tz,p))||!clear(tx,tz)||firs.some(f=>Math.hypot(tx-f[0],tz-f[1])<3.2))continue;
      firs.push([tx,tz,h]);break;
    }
  }
  for(const [index,site] of sites.entries()) {
    if(!site)continue;
    const box=polyBounds(site.rings[0]), spacing=index===2?9.5:7.7;
    for(let i=Math.floor(box.minX/spacing);i<=Math.ceil(box.maxX/spacing);i++) {
      for(let j=Math.floor(box.minZ/spacing);j<=Math.ceil(box.maxZ/spacing);j++) {
        const x=(i+.18+hash(i,j,1)*.64)*spacing,z=(j+.18+hash(i,j,2)*.64)*spacing;
        if(!insideSurface(x,z,site)||!clear(x,z)||firs.some(f=>Math.hypot(f[0]-x,f[1]-z)<3.7))continue;
        if(index<2&&!alongBelt(x,z,index===0?northBelts:southBelts))continue;
        // Retain the open west lawn and the public promenade alongside the museum.
        if(index===0&&x<79&&z>-190)continue;
        if(index===2&&x>-15+.18*z&&z>-18&&z<100)continue;
        const crown=hash(i,j,3), tone=hash(i,j,4);
        crowns.push({x,z,h:(index===2?8.8:7.8)+crown*5.8,diameter:index===2 ? 6.5+crown*3.8 : 6.1+crown*4.3,
          variant:tone>.5?1:0,shade:.60+hash(i,j,5)*.26});
      }
    }
  }
  return {crowns,firs};
}

/** A shallow three-dimensional crown complements the eye-level photographic tree cards. */
export function makeCrownCaps(crowns: Crown[], texture:T.Texture) {
  const vertex:number[]=[],uv:number[]=[],indices:number[]=[];
  const sectors=12, rings=[[.012,.21],[.49,.16],[.85,.045],[1,-.10]];
  for(let r=0;r<rings.length;r++)for(let i=0;i<=sectors;i++){
    const theta=i/sectors*Math.PI*2, radius=rings[r][0]*(1+.046*Math.sin(3*theta+.4)+.04*Math.cos(5*theta));
    const x=Math.cos(theta)*radius,z=Math.sin(theta)*radius;
    vertex.push(x,rings[r][1],z);uv.push(.5+x*.45,.5+z*.45);
    if(r&&i){const a=r*(sectors+1)+i,b=a-sectors-1;indices.push(b-1,b,a,b-1,a,a-1);}
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertex,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  const mat=new T.MeshLambertMaterial({map:texture,alphaTest:.37,side:T.DoubleSide});
  const mesh=new T.InstancedMesh(g,mat,crowns.length),dummy=new T.Object3D();
  mesh.name='Park upper crowns';mesh.receiveShadow=true;
  crowns.forEach((p,i)=>{
    dummy.position.set(p.x,p.h*.86,p.z);dummy.rotation.y=(i*2.39996)%(2*Math.PI);
    dummy.scale.set(p.diameter*.5,p.h*.59,p.diameter*(.44+.07*(i%3)/2));
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    mesh.setColorAt(i,new T.Color().setRGB(p.shade*.90,p.shade,p.shade*.87));
  });
  return mesh;
}
