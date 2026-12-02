import type { Point } from './area';

/** The clear side of OSM footway 570435290 beside the reconstructed entrance 2 parapet. */
export const plazaEntranceWalk:Point[]=[
  [51.65,-146.35],[42.11,-198.94],[40.50,-208.59],[41.05,-209.86],
];

/** Numbered public street mouths. #1 has two mapped branches, #3 is a building doorway. */
export const streetMetroMouths: {id:string;number:string;station:0|1;kind:'stair'|'building';line:Point[];width:number}[]=[
  {id:'lenin-1-bank',number:'1',station:0,kind:'stair',line:[[-58.48,-156.49],[-59.74,-164.18]],width:3.05},
  {id:'lenin-1-west',number:'1',station:0,kind:'stair',line:[[-81.68,-176.53],[-74.74,-174.51]],width:2.85},
  {id:'lenin-2',number:'2',station:0,kind:'stair',line:[[51.5,-202.91],[44.21,-201.95],[42.98,-207.8]],width:3.05},
  {id:'lenin-3',number:'3',station:0,kind:'building',line:[[22.73,-21.91]],width:2.9},
  {id:'lenin-4',number:'4',station:0,kind:'stair',line:[[85.2,-34.66],[77.23,-33.23],[78.46,-26.35]],width:3.05},
  {id:'krasny-6',number:'6',station:1,kind:'building',line:[[-148.43,-1258.94]],width:2.85},
];
export type StreetMouth=typeof streetMetroMouths[number];
export type MetroStreetGate = { x: number; z: number; yaw: number; height: number; halfWidth: number };

export function entranceRuns(site:StreetMouth){
  let distance=0;
  return site.line.slice(1).map((b,i)=>{
    const a=site.line[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),offset=distance;
    distance+=length;
    return {a,b,length,offset,tx:dx/length,tz:dz/length};
  });
}
export function mouthRings(site:StreetMouth):Point[][]{
  const rings:Point[][]=[];
  for(const run of entranceRuns(site)){
    const {a,b,tx,tz}=run,hw=site.width/2;
    const ring:Point[]=[[a[0]-tz*hw,a[1]+tx*hw],[b[0]-tz*hw,b[1]+tx*hw],
      [b[0]+tz*hw,b[1]-tx*hw],[a[0]+tz*hw,a[1]-tx*hw]];
    rings.push([...ring,ring[0]]);
  }
  if(site.line.length===3){
    const [x,z]=site.line[1],hw=site.width/2;
    const {tx,tz}=entranceRuns(site)[0];
    const point=(u:number,v:number):Point=>[x+tx*u-tz*v,z+tz*u+tx*v];
    const ring=[point(-hw,-hw),point(hw,-hw),point(hw,hw),point(-hw,hw)];rings.push([...ring,ring[0]]);
  }
  return rings;
}

export function streetStairHeight(site:StreetMouth,x:number,z:number){
  const runs=entranceRuns(site),last=runs.at(-1);
  if(!last)return;
  let best=Infinity,travel=0;
  for(const {a,tx,tz,length,offset} of runs){
    const u=(x-a[0])*tx+(z-a[1])*tz,v=-(x-a[0])*tz+(z-a[1])*tx;
    if(u<-.05||u>length+.05||Math.abs(v)>site.width/2)continue;
    if(Math.abs(v)<best){best=Math.abs(v);travel=offset+Math.max(0,Math.min(length,u));}
  }
  const length=last.offset+last.length;
  if(runs.length===2){
    const joint=runs[0].length,w=site.width/2,[cx,cz]=site.line[1];
    const xx=x-cx,zz=z-cz,dx=runs[0].tx,dz=runs[0].tz;
    if(Math.abs(xx*dx+zz*dz)<=w&&Math.abs(-xx*dz+zz*dx)<=w)travel=joint;
    else if(!Number.isFinite(best))return;
    const progress=travel<joint-w?travel:travel>joint+w?travel-2*w:joint-w;
    return -.15*Math.min(20,Math.floor(Math.max(0,progress-.18)/(length-2*w-.18)*20));
  }
  if(!Number.isFinite(best))return;
  return -.15*Math.min(20,Math.floor(Math.max(0,travel-.18)/(length-.18)*20));
}

export function metroStreetStair(x:number,z:number){
  for(const site of streetMetroMouths){
    const [a,b]=site.line[0];if(Math.abs(x-a)>13||Math.abs(z-b)>13)continue;
    const height=streetStairHeight(site,x,z);if(height!==undefined)return {id:site.id,height};
  }
}
export function metroStreetLevel(x:number,z:number){return metroStreetStair(x,z)?.height;}

export function streetMetroGate(id: string, point: Point, landing?: Point, minimumHeight = -Infinity):
  MetroStreetGate | undefined {
  const mouth = streetMetroMouths.find(site => site.id === id);
  if (!mouth) return;
  const runs = entranceRuns(mouth);
  if (runs.length) {
    // Use a full tread before the lower wall, or an earlier tread when
    // the corresponding underground branch joins another entrance first.
    for (const run of [...runs].reverse()) for (let distance = run.length - 0.62; distance >= 0.35; distance -= 0.12) {
      const x = run.a[0] + run.tx * distance, z = run.a[1] + run.tz * distance;
      const height = streetStairHeight(mouth, x, z);
      if (height !== undefined && height >= minimumHeight)
        return { x, z, yaw: Math.atan2(run.tx, run.tz), height, halfWidth: mouth.width / 2 - 0.28 };
    }
    return;
  }
  if (!landing) return;
  const dx = point[0] - landing[0], dz = point[1] - landing[1], length = Math.hypot(dx, dz);
  if (length <= 0.62) return;
  return { x: point[0] - 0.62 * dx / length, z: point[1] - 0.62 * dz / length,
    yaw: Math.atan2(dx, dz), height: 0, halfWidth: mouth.width / 2 - 0.28 };
}

export function metroStreetTreads(site: StreetMouth) {
  const radius = site.width / 2;
  const runs = entranceRuns(site);
  const steps = runs.flatMap(({ a, tx, tz, length }, i) => {
    const start = runs.length === 2 && i === 1 ? radius : 0;
    const end = runs.length === 2 && i === 0 ? length - radius : length;
    const count = Math.max(4, Math.round((end - start) / 0.33));
    const depth = (end - start) / count;
    return Array.from({ length: count }, (_, j) => {
      const distance = start + (j + 0.5) * depth;
      const x = a[0] + tx * distance, z = a[1] + tz * distance;
      return { x, z, y: streetStairHeight(site, x, z) ?? 0, yaw: Math.atan2(tx, tz),
        width: site.width, depth: depth + 0.012, marked: j === 0 || j === count - 1 };
    });
  });
  if (runs.length === 2) {
    const [x, z] = site.line[1];
    steps.push({ x, z, y: streetStairHeight(site, x, z) ?? -1.5, yaw: Math.atan2(runs[0].tx, runs[0].tz),
      width: site.width, depth: site.width, marked: false });
  }
  return steps;
}

export const metroParapets=streetMetroMouths.flatMap(site=>{
  const runs=entranceRuns(site),hw=site.width/2;
  const walls:{a:Point;b:Point;lintel?:boolean}[]=[];
  for(const [j,run] of runs.entries()){
    const {a,tx,tz,length}=run;
    const point=(u:number,v:number):Point=>[a[0]+tx*u-tz*v,a[1]+tz*u+tx*v];
    const turn=runs.length===2?Math.sign(runs[0].tx*runs[1].tz-runs[0].tz*runs[1].tx):0;
    for(const side of [-1,1]){
      const from=j>0&&turn===side?hw:0,to=j<runs.length-1&&turn===side?length-hw:length;
      walls.push({a:point(from,side*(hw+.13)),b:point(to,side*(hw+.13))});
    }
    if(j===runs.length-1)walls.push({a:point(length+.15,-hw),b:point(length+.15,hw),lintel:true});
  }
  return walls;
}).map(w=>({...w,minX:Math.min(w.a[0],w.b[0]),maxX:Math.max(w.a[0],w.b[0]),minZ:Math.min(w.a[1],w.b[1]),maxZ:Math.max(w.a[1],w.b[1])}));
const parapetBounds={minX:Math.min(...metroParapets.map(w=>w.minX)),maxX:Math.max(...metroParapets.map(w=>w.maxX)),
  minZ:Math.min(...metroParapets.map(w=>w.minZ)),maxZ:Math.max(...metroParapets.map(w=>w.maxZ))};

export function touchesMetroParapet(x:number,z:number,radius:number){
  const r=radius+.12;
  if(x<parapetBounds.minX-r||x>parapetBounds.maxX+r||z<parapetBounds.minZ-r||z>parapetBounds.maxZ+r)return false;
  return metroParapets.some(({a,b,minX,maxX,minZ,maxZ})=>{
    if(x<minX-r||x>maxX+r||z<minZ-r||z>maxZ+r)return false;
    const dx=b[0]-a[0],dz=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
    return (x-a[0]-t*dx)**2+(z-a[1]-t*dz)**2<r*r;
  });
}
