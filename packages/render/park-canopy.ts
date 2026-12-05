import * as T from 'three';
import { theatreGardenPaths } from '../world/theatre-paths';
import { insideSurface, polyBounds, segmentDistance, type Point, type Square } from '../world/area';

export const parkIds = { north: 'way/1134456694', south: 'way/1134456695', garden: 'way/25642999' };
export type Crown = { x: number; z: number; h: number; diameter: number; variant: number; shade: number };
type Fir = [number, number, number];

// Approximate groups from a street-level and aerial comparison. Heights are visual estimates.
const firSites: Fir[] = [
  [62,-175,12.6],[65,-171,11.4],[62,-156,13.4],[68,-158,14.8],[72,-154,11.7],[76,-155,12.4],
  [71,-76,15.0],[76,-67,13.6],[72,-61,14.8],[80,-52,13.4],
  [99,-151,15.7],[148,-149,17.2],[115,-115,16.4],[154,-121,14.0],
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

/** Leaf sprays overlap the photographic crown from the lower boughs to the leader. */
export function makeCrownCaps(crowns: Crown[], texture: T.Texture) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const tau = Math.PI * 2;
  function bough(start: T.Vector3, end: T.Vector3, r0: number, r1: number) {
    const axis = end.clone().sub(start).normalize();
    const across = new T.Vector3(0,0,1).cross(axis).normalize();
    const up = axis.clone().cross(across);
    const base = positions.length / 3;
    if (r0 < .02) {
      for (const [point, radius] of [[start,r0],[end,r1]] as const) {
        for (const sign of [-1,1]) {
          const p = point.clone().addScaledVector(up, sign*radius);
          positions.push(p.x,p.y,p.z); uv.push(.5,.025);
        }
      }
      indices.push(base,base+1,base+2,base+1,base+3,base+2);
      return;
    }
    for (const [point, radius] of [[start,r0],[end,r1]] as const) {
      for (let i=0; i<5; i++) {
        const t = i*tau/5;
        const p = point.clone().addScaledVector(across, radius*Math.cos(t)).addScaledVector(up, radius*Math.sin(t));
        positions.push(p.x,p.y,p.z); uv.push(.5,.025);
      }
    }
    for (let i=0; i<5; i++) {
      const a=base+i,b=base+(i+1)%5;
      indices.push(a,b,b+5,a,b+5,a+5);
    }
  }
  const fork = new T.Vector3(.016,.37,-.015);
  bough(new T.Vector3(),fork,.046,.031);
  bough(fork,new T.Vector3(-.04,.79,.02),.031,.008);
  for (let level = 0; level < 4; level++) {
    const count = [7, 9, 7, 4][level];
    for (let branch = 0; branch < count; branch++) {
      const seed = (salt: number) => hash(level, branch, salt);
      const angle = tau * (branch + seed(3) * .55) / count + level * 2.40;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const sweep = (seed(5) - .5) * .25;
      const rise = [.085, .10, .13, .12][level];
      const length = [.76, .91, .77, .43][level] * (.85 + .20 * seed(6));
      const start = [.43, .55, .66, .76][level] + .055 * seed(8);
      const tile = Math.floor(seed(9) * 3);
      const joint = new T.Vector3(dx*length*.24, start+.015, dz*length*.24);
      bough(new T.Vector3(0,start-.12,0),joint,.013,.008);
      bough(joint,new T.Vector3(dx*length*.77,start+rise*.9,dz*length*.77),.008,.002);
      const base = positions.length / 3;
      for (let row = 0; row < 3; row++) {
        const t = row / 2;
        const radius = level === 3 ? -.25 + length * 1.60 * t : .09 + length * t;
        const y = start + rise * t + .05 * Math.sin(Math.PI * t);
        const width = [.08, .34, .28][row] * (.8 + .32 * seed(11));
        for (const side of [-1, 1]) {
          const cross = width * side + sweep * t * t;
          positions.push(dx * radius - dz * cross, y + side * width * (.09 + seed(4) * .24), dz * radius + dx * cross);
          uv.push((tile + (side < 0 ? .004 : .996)) / 3, .099 + t * .897);
        }
      }
      for (const offset of [0, 2]) {
        const a = base + offset;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new T.MeshBasicMaterial({ map: texture, alphaTest: .38, side: T.DoubleSide, userData: { nightTint: true } });
  const mesh = new T.InstancedMesh(geometry, material, crowns.length);
  const transform = new T.Object3D();
  mesh.name = 'Park upper crowns';
  crowns.forEach((tree, i) => {
    transform.position.set(tree.x, .08, tree.z);
    transform.rotation.y = i * 2.39996;
    transform.scale.set(tree.diameter * .5, tree.h, tree.diameter * (.44 + .035 * (i % 3)));
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    mesh.setColorAt(i, new T.Color().setScalar(tree.shade));
  });
  return mesh;
}
