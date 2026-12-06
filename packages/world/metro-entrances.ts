import type { Point } from './area';

/** The clear side of OSM footway 570435290 beside the reconstructed entrance 2 parapet. */
export const plazaEntranceWalk:Point[]=[
  [51.65,-146.35],[42.11,-198.94],[40.50,-208.59],[41.05,-209.86],
];

/** Numbered public street mouths. #1 has two mapped branches, #3 is a building doorway. */
export const streetMetroMouths: {
  id:string;number:string;station:0|1;kind:'stair'|'building';line:Point[];width:number;
  dzerzhinsky?:boolean; facade?:'granite'|'dark-granite'|'silver-pavilion'|'marble-pavilion'|'station-glass';
  entry?:'stone-pavilion'|'glazed-pavilion'|'stone-doorway'; drop?:number;
}[]=[
  {id:'lenin-1-bank',number:'1',station:0,kind:'stair',line:[[-58.48,-156.49],[-59.74,-164.18]],width:3.05},
  {id:'lenin-1-west',number:'1',station:0,kind:'stair',line:[[-81.68,-176.53],[-74.74,-174.51]],width:2.85},
  {id:'lenin-2',number:'2',station:0,kind:'stair',line:[[51.5,-202.91],[44.21,-201.95],[42.98,-207.8]],width:3.05},
  {id:'lenin-3',number:'3',station:0,kind:'building',line:[[22.73,-21.91]],width:2.9},
  {id:'lenin-4',number:'4',station:0,kind:'stair',line:[[85.2,-34.66],[77.23,-33.23],[78.46,-26.35]],width:3.05},
  {id:'krasny-1',number:'1',station:1,kind:'stair',line:[[-245.95,-1470.64],[-252.11,-1469.61]],width:3.30,entry:'stone-pavilion',drop:2.55},
  {id:'krasny-2-south',number:'2',station:1,kind:'stair',line:[[-180.54,-1500.40],[-182.22,-1508.36]],width:3.20,entry:'glazed-pavilion',drop:2.55},
  {id:'krasny-2-west',number:'2',station:1,kind:'stair',line:[[-198.93,-1508.17],[-188.96,-1509.55]],width:3.20,entry:'glazed-pavilion',drop:2.55},
  {id:'krasny-3',number:'3',station:1,kind:'stair',line:[[-243.41,-1416.23],[-248.18,-1415.39],[-247.58,-1411.51]],width:3.0,drop:2.25},
  {id:'krasny-4',number:'4',station:1,kind:'stair',line:[[-183.83,-1412.05],[-171.47,-1414.25]],width:3.60,entry:'stone-pavilion'},
  {id:'krasny-5',number:'5',station:1,kind:'stair',line:[[-211.22,-1250.35],[-212.78,-1258.98]],width:3.40,entry:'stone-doorway',drop:2.70},
  {id:'krasny-6',number:'6',station:1,kind:'stair',line:[[-148.43,-1258.94],[-150.07,-1267.86]],width:3.40,entry:'stone-doorway',drop:2.70},
  {id:'krasny-6-corner',number:'6',station:1,kind:'stair',line:[[-154.43,-1261.88],[-151.40,-1262.44]],width:2.0,entry:'stone-doorway',drop:.90},
  {id:'sibirskaya-1',number:'1',station:0,kind:'stair',line:[[-5.73,-1535.91],[-24.44,-1532.70]],width:3.5,dzerzhinsky:true},
  {id:'sibirskaya-2',number:'2',station:0,kind:'stair',line:[[13.10,-1457.44],[-10.74,-1453.34]],width:3.5,dzerzhinsky:true},
  {id:'garina-1',number:'1',station:1,kind:'stair',line:[[-1360.71,-776.20],[-1352.66,-781.38]],width:4.8,dzerzhinsky:true,facade:'granite'},
  {id:'garina-2',number:'2',station:1,kind:'building',line:[[-1314.32,-742.60]],width:4.6,dzerzhinsky:true,facade:'station-glass'},
  {id:'garina-3',number:'3',station:1,kind:'stair',line:[[-1427.42,-625.96],[-1421.44,-613.77]],width:5.2,dzerzhinsky:true,facade:'dark-granite'},
  {id:'garina-4',number:'4',station:1,kind:'stair',line:[[-1362.57,-586.87],[-1376.77,-579.49]],width:5.0,dzerzhinsky:true,facade:'marble-pavilion'},
];
export type StreetMouth=typeof streetMetroMouths[number];
export type MetroStreetGate = { x: number; z: number; yaw: number; height: number; halfWidth: number };
export const metroDoorSpan=(site:StreetMouth)=>site.entry==='stone-doorway'?1.88:site.width;
// Footprints represented by walkable stair/pavilion or multi-level concourse models rather than blind extruded boxes.
export const metroRebuiltBuildingIds = new Set([
  'way/332226838','way/453519252','way/91275219',
  'way/52078520','way/1255699239','way/1255699240','way/1255699241','way/1255699242','way/453032359',
]);

export const garinaSecondStreetSpawn: Point = [-1322.02, -737.49];
const plazaMouth = streetMetroMouths.find(site => site.id === 'garina-2')!;
const plazaOrigin = plazaMouth.line[0];
const plazaApproach = entranceRuns({ ...plazaMouth, line: [garinaSecondStreetSpawn, plazaOrigin] })[0];
type BuildingOpening = { origin: Point; tx: number; tz: number; from: number; to: number; halfWidth: number; top: number;
  alternate?:BuildingOpening };
function krasnyOpening(id:string):BuildingOpening {
  const site=streetMetroMouths.find(mouth=>mouth.id===id)!;
  const [{a,tx,tz,length}]=entranceRuns(site);
  return {origin:a,tx,tz,from:-1.45,to:length+.4,halfWidth:metroDoorSpan(site)/2,top:2.42};
}
export const metroBuildingOpenings: ReadonlyMap<string, BuildingOpening> = new Map([
  ['way/226082645', { origin: plazaOrigin, tx: plazaApproach.tx, tz: plazaApproach.tz,
    from: -1.6, to: 2.8, halfWidth: plazaMouth.width / 2, top: 2.75 }],
  ...([
    ['way/347504186','krasny-1'],['way/54256635','krasny-2-south'],
    ['way/347504192','krasny-4'],['way/29314282','krasny-5'],['way/29188099','krasny-6'],
  ] as const).map(([building,id]):[string,BuildingOpening]=>{
    const opening=krasnyOpening(id);
    if(id==='krasny-2-south')opening.alternate=krasnyOpening('krasny-2-west');
    if(id==='krasny-6')opening.alternate=krasnyOpening('krasny-6-corner');
    return [building,opening];
  }),
]);

// Survey outlines retained even where the district's building pack omits
// small station structures. Entry apertures use the same geometry above.
export const metroPavilions: ReadonlyMap<string,{buildingId:string;ring:Point[];height:number}> = new Map([
  ['krasny-4',{buildingId:'way/347504192',ring:[
    [-184.13,-1413.49],[-183.53,-1410.61],[-181.49,-1408.44],[-159.01,-1412.33],
    [-157.93,-1415.22],[-158.30,-1417.30],[-160.26,-1419.99],[-182.88,-1416.28],[-184.13,-1413.49],
  ],height:3.52}],
  ['krasny-2-south',{buildingId:'way/54256635',ring:[
    [-171.73,-1502.00],[-172.19,-1506.25],[-174.60,-1520.64],[-178.37,-1523.33],
    [-185.36,-1522.29],[-200.72,-1519.59],[-197.56,-1503.43],[-189.26,-1498.41],[-171.73,-1502.00],
  ],height:7.75}],
]);

function openingLocal({ origin: [a,b], tx, tz }: BuildingOpening, x: number, z: number): Point {
  return [(x-a)*tx+(z-b)*tz, -(x-a)*tz+(z-b)*tx];
}
export function metroStationOpening(opening: BuildingOpening, x: number, z: number, radius = 0):boolean {
  const [u,v] = openingLocal(opening, x, z);
  return u > opening.from && u < opening.to && Math.abs(v) < opening.halfWidth-radius ||
    Boolean(opening.alternate&&metroStationOpening(opening.alternate,x,z,radius));
}

export function metroStationOpeningEdge(opening: BuildingOpening, a: Point, b: Point) {
  const breaks=[0,1];
  for(const arch of opening.alternate?[opening,opening.alternate]:[opening]){
    const p=openingLocal(arch,...a),q=openingLocal(arch,...b);
    for(const [axis,edges] of [[0,[arch.from,arch.to]],[1,[-arch.halfWidth,arch.halfWidth]]] as const){
      for(const edge of edges){
        const span=q[axis]-p[axis];
        const t=(edge-p[axis])/span;
        if(t>0&&t<1)breaks.push(t);
      }
    }
  }
  breaks.sort((u,v)=>u-v);
  const sample=(t:number):Point=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  return breaks.slice(1).map((to,i)=>({ from:breaks[i],to,
    arch:metroStationOpening(opening,...sample((breaks[i]+to)/2))}));
}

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
  const length=last.offset+last.length,stepCount=Math.round((site.drop??3)/.15);
  if(runs.length===2){
    const joint=runs[0].length,w=site.width/2,[cx,cz]=site.line[1];
    const xx=x-cx,zz=z-cz,dx=runs[0].tx,dz=runs[0].tz;
    if(Math.abs(xx*dx+zz*dz)<=w&&Math.abs(-xx*dz+zz*dx)<=w)travel=joint;
    else if(!Number.isFinite(best))return;
    const progress=travel<joint-w?travel:travel>joint+w?travel-2*w:joint-w;
    const landing=site.facade==='silver-pavilion'?1.68:.18;
    return -.15*Math.min(stepCount,Math.floor(Math.max(0,progress-landing)/(length-2*w-landing)*stepCount));
  }
  if(!Number.isFinite(best))return;
  const landing=site.entry?1.05:site.facade==='marble-pavilion'?1.85:.18;
  return -.15*Math.min(stepCount,Math.floor(Math.max(0,travel-landing)/(length-landing)*stepCount));
}

export function metroEntrancePosts(site:StreetMouth) {
  const [run]=entranceRuns(site);
  const enclosed=site.facade==='silver-pavilion'||site.facade==='marble-pavilion'||site.id.startsWith('sibirskaya-');
  if(!run||!site.id.startsWith('krasny-')&&!enclosed)return [];
  const half=metroDoorSpan(site)/2;
  const frame=Boolean(site.entry||enclosed);
  const depthOffset=site.facade==='marble-pavilion'?.55:-.20;
  const centers=site.entry==='stone-doorway'?[-.60,.60]:site.width>4.5?[-half+.14,-1.74,-.60,.60,1.74,half-.14]:
    frame?[-half+.13,-.59,.59,half-.13]:[-half+.03,-.64,.64,half-.03];
  return centers.map(offset=>({x:run.a[0]-run.tz*offset+run.tx*depthOffset,
    z:run.a[1]+run.tx*offset+run.tz*depthOffset,y:frame?1.18:.49,
    width:frame?.17:.18,height:frame?2.36:.98,depth:frame?.30:.22,
    yaw:Math.atan2(run.tx,run.tz)}));
}

export function metroDoorShaftEnd(site:StreetMouth) {
  if(site.entry!=='stone-doorway')return;
  const run=entranceRuns(site).at(-1)!;
  const [x,z]=run.b;
  return {x:x+run.tx*.10,z:z+run.tz*.10,y:(streetStairHeight(site,x,z)??0)+1.14,
    width:site.width+.24,height:2.8,depth:.19,yaw:Math.atan2(run.tx,run.tz)};
}

export function metroStreetStair(x:number,z:number){
  for(const site of streetMetroMouths){
    const [a,b]=site.line[0];if(Math.abs(x-a)>28||Math.abs(z-b)>28)continue;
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
  if(site.facade==='marble-pavilion'&&runs[0]){
    const {a,tx,tz}=runs[0];
    const p=(u:number,v:number):Point=>[a[0]+tx*u-tz*v,a[1]+tz*u+tx*v];
    const w=6.18,l=23.75;
    walls.push({a:p(-.12,-w),b:p(l,-w)},{a:p(-.12,w),b:p(l,w)},{a:p(l,-w),b:p(l,w)},
      {a:p(-.12,-w),b:p(-.12,-(hw+.13))},{a:p(-.12,hw+.13),b:p(-.12,w)});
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
