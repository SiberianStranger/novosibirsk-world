import type { Point } from './area';

export type ObBridgeId = 'oktyabrsky' | 'dimitrovsky' | 'bugrinsky' | 'metro';
type Node = [x: number, z: number, height: number];
export type BridgeSection = { x:number; z:number; y:number; nx:number; nz:number; s:number };
export type BridgePier = { s:number; width:number; depth:number; foot:number };
export type BridgeRoad = {
  readonly id:ObBridgeId; readonly name:string; readonly width:number; readonly lanes:number;
  readonly carriageway:number; readonly line:readonly Node[]; readonly abutments:readonly [number,number];
  readonly piers:readonly BridgePier[]; readonly girderDepth:number;
  readonly arch?:readonly [number,number]; readonly median?:number;
};

type BaseBridge = Omit<BridgeRoad,'piers'|'abutments'|'arch'> & {
  abutments:[number,number]; arch?:[number,number]; supports:number[];
  footing:number; columnWidth:number; columnDepth:number;
};

// All heights are in the game's datum. Points on original carriageways and
// the survey approach anchors are EPSG:32644, with south-positive Z.
const definitions: BaseBridge[] = [
  {
    id:'oktyabrsky',name:'Октябрьский мост',width:24,lanes:6,carriageway:19.2,girderDepth:4.15,
    line:[
      [0,3611.07,-37.5],[73.2,3520.23,-31.4],[174.9,3394.52,-21.2],[284,3256,-9.3],
      [397.4,3120,.6],[456.725,3048.79,6.7],[571.6,2906.6,15.8],[667,2788.2,20.8],
      [801,2622.4,24.6],[952,2434.9,24.6],[1009,2363.7,23.55],[1073,2284.2,21.27],
      [1123.75,2221.305,18.35],[1134.6,2201.2,16.93],[1174.7,2147.6,13.2],
      [1214.83,2088.77,9.15],[1238.39,2056.73,7.25],
      [1262.18,2029.16,5.45],[1306.55,1978.18,2.65],[1353.7,1909.4,.055],
    ],
    abutments:[5,12],supports:[0,128,256,384,512,640,768,896,971,1020],footing:-8,
    columnWidth:15.9,columnDepth:4.1,
  },
  {
    id:'dimitrovsky',name:'Димитровский мост',width:30,lanes:6,carriageway:23.7,girderDepth:3.25,
    line:[
      [-2204,1505,-47.5],[-2140,1433,-44.55],[-2048,1328.865,-37.18],[-1991,1263,-31.8],
      [-1932.27,1197.46,-25.3],[-1857,1111,-17.6],[-1792,1035.52,-10.85],[-1718,950.1,-3.5],
      [-1642,862.8,4.05],[-1594,806.54,7.1],[-1558,765.2,7.38],[-1517,717.2,6.4],
      [-1472.015,666.185,4.25],[-1435.515,624.255,1.83],[-1393.6,576.2,.055],
    ],
    abutments:[4,12],supports:[0,93,203,329,455,566,701],footing:-45,
    columnWidth:20.3,columnDepth:5.2,
  },
  {
    id:'bugrinsky',name:'Бугринский мост',width:34.4,lanes:6,carriageway:27.4,median:2.0,girderDepth:3.9,
    line:[
      [2137.725,6406.29,-20.42],[2246.83,6353.155,-21.45],[2282.58,6336.12,-22.85],
      [2339.025,6305.615,-26.40],[2380,6280.2,-26.65],[2433.6,6246.95,-26.02],
      [2466.265,6226.3,-25.70],[2488,6212.44,-25.41],
      [2540.2,6179.16,-26.8],[2648.95,6103.735,-25.7],[2712.065,6061.385,-25.35],
      [2865.49,5959.82,-25.5],[3029.81,5851.155,-26.4],[3207.55,5733.78,-29.15],
      [3341.07,5645.625,-31.27],[3499.63,5540.94,-33.85],[3674.87,5425.23,-36.5],
      [3878.505,5287.26,-40.66],[4021.875,5171.975,-44.0],[4160.64,5057.14,-47.75],
      [4259.05,4975.4,-51.02],[4289.5,4949.6,-50.77],[4322,4922.4,-49.92],
      [4361,4889,-49.21],[4439.35,4820.2,-48.96],
    ],
    abutments:[6,19],arch:[296.33,677.19],
    supports:[0,65,138,216,296.33,677.19,721,769,816,861,905,949,997,1047,1102,1157,
      1202,1248,1296,1354,1410,1457,1501,1547,1593,1663,1760,1865,1956,2061],
    footing:-63,columnWidth:22.4,columnDepth:4.7,
  },
  {
    id:'metro',name:'Метромост',width:10.4,lanes:0,carriageway:0,girderDepth:2.8,
    line:[
      [325.11,3397.4,2.2],[517.7,3099.0,15.1],[594,3002.4,21.2],[676,2898.6,24.1],
      [937,2566.5,25.7],[1069,2398.8,24.8],[1190.3,2244.7,23.5],[1255.46,2161.94,22],
      [1310.5,2112.82,19.76],
    ],
    abutments:[1,7],supports:[0,128,256,384,512,640,768,896,933,966,999,1032],footing:-9,
    columnWidth:7.7,columnDepth:4.2,
  },
];

const routeOsmIds: Readonly<Record<string, ObBridgeId>> = {
  'way/23523374':'oktyabrsky','way/245938154':'oktyabrsky',
  'way/23363923':'oktyabrsky','way/245938152':'oktyabrsky',
  'way/92875816':'oktyabrsky','way/92875856':'oktyabrsky',
  'way/23329634':'dimitrovsky','way/245939299':'dimitrovsky',
  'way/412895608':'dimitrovsky','way/412895612':'dimitrovsky',
  'way/71504524':'bugrinsky','way/306815411':'bugrinsky',
  'way/1285409372':'bugrinsky','way/1285409375':'bugrinsky','way/1285409376':'bugrinsky',
  'way/1285409377':'bugrinsky','way/1285409378':'bugrinsky',
  'way/25673074':'metro','way/807109415':'metro',
};

const lateCrossing = new Set([
  // Main Ob crossing and its exclusively opened left-bank flyovers, 2025.
  'way/910048955','way/910048956','way/910048957','way/910048958','way/910048959','way/910048960',
  'way/1154117647','way/1421775622','way/1421775623','way/1421775624','way/1421775625',
  // Waterfront footbridges opened after the February 2022 cutoff.
  'way/1168584225','way/1169018575',
]);
const osmKey = (id:string) => id.split('@',1)[0].split('~',1)[0];
export const historicBridgeExcluded = (id:string) => lateCrossing.has(osmKey(id));
export const rebuiltObSpan = (id:string) => routeOsmIds[osmKey(id)];

// The later crossing occupied this strip in the main channel. The regional
// coverage has gaps in the inherited water polygons here, so removal of the
// road records alone leaves parts of the old ground traversable.
export function closedObCrossingWater(x:number,z:number,radius=0) {
  if(x< -380-radius||x>152+radius||z<2045-radius||z>2908+radius)return false;
  const a=-326.18,b=2904.94,dx=453.12,dz=-856.94,length=Math.hypot(dx,dz);
  const along=((x-a)*dx+(z-b)*dz)/length;
  const side=(-(x-a)*dz+(z-b)*dx)/length;
  return along>76-radius&&along<length-92+radius&&Math.abs(side)<26+radius;
}

function stationing(line:readonly Node[]) {
  const along=[0];
  for(let i=1;i<line.length;i++) {
    const [x,z]=line[i-1],[xx,zz]=line[i];
    along.push(along[i-1]+Math.hypot(xx-x,zz-z));
  }
  return along;
}

function approachProfile(config:BaseBridge) {
  const {abutments,arch,supports,footing,columnWidth,columnDepth,...rest}=config;
  const s=stationing(config.line), west=s[abutments[0]], east=s[abutments[1]];
  const piers=supports.flatMap((offset,i) => {
    const at=west+offset;
    if(at>east+22)return [];
    const edge=i===0||i===supports.length-1;
    return [{s:at,width:edge?config.width-1.2:columnWidth,depth:edge?columnDepth*1.25:columnDepth,foot:footing}];
  });
  if(config.id==='oktyabrsky'||config.id==='metro'){
    const spacing=config.id==='metro'?33:45;
    for(let at=east+22;at<Math.min(s.at(-1)!-65,east+235);at+=spacing)
      piers.push({s:at,width:config.id==='metro'?6.1:9.1,depth:2.58,foot:-.55});
  }
  return { ...rest,abutments:[west,east] as const,piers,arch:arch&&[west+arch[0],west+arch[1]] as const };
}
export const obBridges: readonly BridgeRoad[]=definitions.map(approachProfile);
export const obRoadBridges=obBridges.filter(bridge=>bridge.lanes>0);

type Domain = {
  along:number[]; length:number; bounds:{minX:number;minZ:number;maxX:number;maxZ:number};
  slopes:number[];
};
const domains = new Map<BridgeRoad,Domain>();
for(const bridge of obBridges) {
  const along=stationing(bridge.line),length=along.at(-1)!;
  const grades=bridge.line.slice(1).map((point,i)=>(point[2]-bridge.line[i][2])/(along[i+1]-along[i]));
  // A monotone endpoint-matched vertical curve; the same interpolation
  // appears in the sampled visual and collision triangles.
  const slopes=bridge.line.map((_,i)=>{
    const a=grades[i-1],b=grades[i];
    if(a===undefined||b===undefined||a*b<=0)return 0;
    return 2*a*b/(a+b);
  });
  const r=bridge.width/2+20,x=bridge.line.map(p=>p[0]),z=bridge.line.map(p=>p[1]);
  domains.set(bridge,{along,length,slopes,bounds:{minX:Math.min(...x)-r,maxX:Math.max(...x)+r,minZ:Math.min(...z)-r,maxZ:Math.max(...z)+r}});
}
export const obBridgeLength=(bridge:BridgeRoad)=>domains.get(bridge)!.length;
export const obBridgeBounds=(bridge:BridgeRoad)=>domains.get(bridge)!.bounds;

function heightAt(bridge:BridgeRoad, domain:Domain,i:number,t:number) {
  const a=bridge.line[i][2],b=bridge.line[i+1][2],dx=domain.along[i+1]-domain.along[i];
  const square=t*t,cube=square*t;
  return (2*cube-3*square+1)*a+(cube-2*square+t)*dx*domain.slopes[i]+
    (-2*cube+3*square)*b+(cube-square)*dx*domain.slopes[i+1];
}

function normal(line:readonly Node[],i:number) {
  const [x,z]=line[i],[xx,zz]=line[i+1],length=Math.hypot(xx-x,zz-z);
  return [(z-zz)/length,(xx-x)/length] as const;
}
function miter(line:readonly Node[],i:number) {
  if(i===0)return normal(line,0);
  if(i===line.length-1)return normal(line,i-1);
  const a=normal(line,i-1),b=normal(line,i);
  const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
  const div=Math.max(.65,x*b[0]+z*b[1]);
  return [x/div,z/div] as const;
}

export function obBridgeSection(bridge:BridgeRoad,distance:number):BridgeSection {
  const domain=domains.get(bridge)!;
  const s=Math.max(0,Math.min(domain.length,distance));
  let i=domain.along.findIndex((p,i)=>i>0&&p>s)-1;
  if(i<0)i=bridge.line.length-2;
  const a=bridge.line[i],b=bridge.line[i+1],m=miter(bridge.line,i),n=miter(bridge.line,i+1);
  const t=(s-domain.along[i])/(domain.along[i+1]-domain.along[i]);
  return {x:a[0]+(b[0]-a[0])*t,z:a[1]+(b[1]-a[1])*t,y:heightAt(bridge,domain,i,t),
    nx:m[0]+(n[0]-m[0])*t,nz:m[1]+(n[1]-m[1])*t,s};
}

export function obBridgeProbe(bridge:BridgeRoad,x:number,z:number,extension=0) {
  const domain=domains.get(bridge)!,b=domain.bounds;
  if(x<b.minX-extension||x>b.maxX+extension||z<b.minZ-extension||z>b.maxZ+extension)return;
  let best=Infinity,s=0,lateral=0,raw=0;
  for(let i=1;i<bridge.line.length;i++){
    const [ax,az]=bridge.line[i-1],[bx,bz]=bridge.line[i],dx=bx-ax,dz=bz-az;
    const span=domain.along[i]-domain.along[i-1],p=((x-ax)*dx+(z-az)*dz)/(span*span);
    const low=i===1?-extension/span:0,high=i===bridge.line.length-1?1+extension/span:1;
    if(i===1&&p<low||i===bridge.line.length-1&&p>high)continue;
    const t=Math.max(low,Math.min(high,p)),px=x-ax-dx*t,pz=z-az-dz*t,d=px*px+pz*pz;
    if(d<best){
      best=d;s=domain.along[i-1]+t*span;lateral=(-px*dz+pz*dx)/span;raw=Math.sqrt(best);
    }
  }
  return best<Infinity?{s,lateral,distance:raw}:undefined;
}

export function obDeckAt(x:number,z:number,radius=0) {
  for(const bridge of obRoadBridges){
    const probe=obBridgeProbe(bridge,x,z);
    if(!probe||probe.distance>bridge.width/2-radius+.005)continue;
    const section=obBridgeSection(bridge,probe.s);
    return {bridge,section,lateral:probe.lateral,road:Math.abs(probe.lateral)+radius<=bridge.carriageway/2+.005};
  }
}

export function bridgeWalkDeck(x:number,z:number,feet:number,radius=0) {
  const deck=obDeckAt(x,z,radius);
  return deck&&(!Number.isFinite(feet)||feet>=deck.section.y-.33)?deck:undefined;
}

export const obDeckHeight = (deck:NonNullable<ReturnType<typeof obDeckAt>>) =>
  deck.section.y+(Math.abs(deck.lateral)>deck.bridge.carriageway/2?.115:0);

export function obBridgeUnderside(bridge:BridgeRoad, s:number) {
  const [start,end]=bridge.abutments;
  const inside=s>=start&&s<=end;
  // The stone arches on the Oktayabrsky carry a full shallow girder plus
  // a deeper haunch near each river pier.
  if(bridge.id!=='oktyabrsky'||!inside)return inside?bridge.girderDepth:.77;
  const i=bridge.piers.findIndex(p=>p.s>s);
  const a=bridge.piers[i-1]?.s??start,b=bridge.piers[i]?.s??end;
  const t=Math.min(1,Math.max(0,(s-a)/Math.max(1,b-a)));
  return 1.12+4.11*(2*t-1)**2;
}

function landApron(bridge:BridgeRoad,end:number,direction:-1|1) {
  const p=obBridgeSection(bridge,end);
  return Array.from({length:8},(_,i)=>{
    const d=(i+1)*4;
    return {...p,s:end+direction*d,x:p.x+direction*p.nz*d,z:p.z-direction*p.nx*d,
      y:p.y-.56*(d/32)**1.48};
  });
}

/** Exact section breaks are included between regular samples and join both render and physics. */
export function obBridgeSamples(bridge:BridgeRoad,from=0,to=obBridgeLength(bridge),spacing=6) {
  const domain=domains.get(bridge)!;
  const count=Math.ceil((to-from)/spacing), breaks=domain.along.filter(s=>s>from&&s<to);
  for(let i=0;i<=count;i++)breaks.push(from+(to-from)*i/Math.max(1,count));
  const samples=[...new Set(breaks)].sort((a,b)=>a-b).map(s=>obBridgeSection(bridge,s));
  if(bridge.lanes&&from===0)samples.unshift(...landApron(bridge,0,-1).reverse());
  if(bridge.lanes&&to===domain.length)samples.push(...landApron(bridge,to,1));
  return samples;
}

export const obBridgeChunks=obBridges.flatMap(bridge=>{
  const span=obBridgeLength(bridge);
  return Array.from({length:Math.ceil(span/96)},(_,i)=>{
    const from=i*96,to=Math.min(span,from+96),sections=obBridgeSamples(bridge,from,to);
    const width=bridge.width/2+2;
    return {id:bridge.id+'/'+i,bridge,from,to,sections,bounds:{
      minX:Math.min(...sections.map(p=>p.x))-width,maxX:Math.max(...sections.map(p=>p.x))+width,
      minZ:Math.min(...sections.map(p=>p.z))-width,maxZ:Math.max(...sections.map(p=>p.z))+width,
    }};
  });
});

const bugrinsky=obRoadBridges.find(bridge=>bridge.id==='bugrinsky')!;

function bugrinskyRoadCut(x:number,z:number,ground:number,spacing:number) {
  const probe=obBridgeProbe(bugrinsky,x,z,52);
  if(!probe || probe.distance>bugrinsky.width/2+spacing*1.12 ||
      probe.s>bugrinsky.abutments[0]+52 && probe.s<bugrinsky.abutments[1]-14)return ground;
  const deck=obBridgeSection(bugrinsky,probe.s).y;
  const bank=Math.max(0,probe.distance-bugrinsky.carriageway/2-spacing*.62);
  const endBank=Math.max(0,-probe.s-12,probe.s-obBridgeLength(bugrinsky)-12);
  return Math.min(ground,deck-.30+bank*.24+endBank*.14);
}

export function bridgeApproachGround(x:number,z:number,ground:number,spacing:number) {
  ground=bugrinskyRoadCut(x,z,ground,spacing);
  for(const bridge of obRoadBridges){
    const extension=Math.max(54,spacing*2.65),probe=obBridgeProbe(bridge,x,z,extension);
    if(!probe)continue;
    const length=obBridgeLength(bridge),tail=Math.min(Math.abs(probe.s),Math.abs(length-probe.s));
    if(tail>extension||probe.distance>bridge.width/2+spacing*1.62)continue;
    const side=Math.max(0,Math.min(1,(probe.distance-bridge.width/2-spacing*.74)/(spacing*.88)));
    const end=Math.max(0,Math.min(1,(tail-spacing*1.28)/(extension-spacing*1.28)));
    const fade=Math.max(side,end),mix=1-fade*fade*(3-2*fade);
    const p=obBridgeSection(bridge,probe.s);
    // The grid leaves the underside unobstructed. The ordinary road
    // tapers to the deck at the exact seam shared by all four wheel rays.
    const inside=probe.s>0&&probe.s<length;
    return ground+(p.y-(inside?Math.min(.25,tail*.027):0)-ground)*mix;
  }
  return ground;
}

export const waterfrontBridgeCrossings = [
  { point:[977.07,2403.28] as Point, feet:4.0, clearWidth:12.7 },
  { point:[978.44,2401.58] as Point, feet:4.0, clearWidth:12.7 },
  { point:[1008.43,2364.37] as Point, feet:12.8, clearWidth:3.6 },
] as const;
