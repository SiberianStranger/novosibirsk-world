import { polyBounds, type Point } from './area';

export type ObBridgeId = 'oktyabrsky' | 'dimitrovsky' | 'bugrinsky' | 'metro' | 'transsib' |
  'rechnoi-north-on' | 'rechnoi-north-off' | 'rechnoi-south-on' | 'rechnoi-south-off' |
  'voskhod-on' | 'voskhod-off' | 'zyryanovskaya-on' | 'zyryanovskaya-off';
type Node = [x: number, z: number, height: number];
export type BridgeSection = { x:number; z:number; y:number; nx:number; nz:number; s:number };
export type BridgePier = { s:number; width:number; depth:number; foot:number };
export type BridgeRoad = {
  readonly id:ObBridgeId; readonly name:string; readonly width:number; readonly lanes:number;
  readonly carriageway:number; readonly line:readonly Node[]; readonly abutments:readonly [number,number];
  readonly piers:readonly BridgePier[]; readonly girderDepth:number;
  readonly arch?:readonly [number,number]; readonly median?:number;
  readonly ramp?:boolean;
  readonly surfaceRange?:readonly [number,number];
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
      [1214.83,2088.77,7.4],[1238.39,2056.73,3.82],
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
      [-204.38,3924.29,-33.1],[-171.5,3899.5,-31.9],[-115.91,3855.43,-28.5],
      [-72.72,3818.79,-25.7],[-35.19,3777.38,-22.6],[129.10,3575.04,-11.8],
      [322.95,3335.91,1.9],[516.48,3097.88,15.1],[594,3002.4,21.2],[676,2898.6,24.1],
      [918.85,2592.96,25.7],[1078.96,2397.81,24.8],[1166.76,2291.86,21.6],
      [1238.51,2205.62,14.9],[1310.5,2117.8,7.1],[1355.39,2062.06,1.2],
      [1372.8,2033.73,-1.26],[1392.96,1993.14,-4.78],
    ],
    abutments:[7,13],supports:[0,128,256,384,512,640,768,896,929,962,995,1028,1061],footing:-9,
    columnWidth:7.7,columnDepth:4.2,
  },
  {
    id:'transsib',name:'Железнодорожный мост через Обь',width:6.5,lanes:0,carriageway:0,girderDepth:1.7,
    // Plan from OSM 25770565 v17 and adjoining ways. The vertical profile is
    // calculated from stationing once the two abutments are registered.
    line:[
      [-497.53,2825.42],[-387.71,2663.05],[-303.29,2536.50],[-289.22,2513.02],
      [-136.8,2279.51],[-68.5,2174.90],[-12.4,2088.94],[93.4,1926.86],[175.49,1801.11],
      [208.71,1750.35],[215.79,1735.50],[220.66,1722.97],[226.08,1706.92],
      [230.81,1689.34],[233.23,1676.17],[235.65,1659.63],[238.66,1627.13],
    ].map(([x,z]):Node=>[x,z,0]),
    abutments:[3,8],supports:[0,74.9,174.9,274.9,374.9,474.9,574.9,674.9,774.9,850.05],
    footing:-54,columnWidth:10.65,columnDepth:5.15,
  },
];

function riverRamp(id:ObBridgeId,name:string,width:number,line:Node[]):BaseBridge {
  return {id,name,line,width,carriageway:width,lanes:1,ramp:true,girderDepth:.78,
    abutments:[0,line.length-1],supports:[],footing:0,columnWidth:0,columnDepth:0};
}

// Signed direction follows the original one-way OSM records. The recessed
// Bolshevistskaya through lanes stay on the terrain underneath these profiles.
definitions.push(
  riverRamp('rechnoi-north-on','Северный спуск: въезд',8.3,[
    // Keep the lower carriageway and the ramp level across their mapped merge.
    [797.02,2084.51,.055],[833.01,2093.59,.055],[861.60,2099.87,.055],[892.03,2106.56,1.25],[1001.3,2132.3,5.1],
    [1058.96,2145.36,8.4],[1082.14,2156.11,10.7],[1112.3,2177.83,14.7],
    [1118.9,2184.82,15.75],[1125.19,2205.72,17.48],[1118.99,2218.05,18.34],
  ]),
  riverRamp('rechnoi-north-off','Северный спуск: съезд',8.3,[
    [1186.16,2121.57,11.58],[1167.73,2136.3,12.85],[1156.84,2144.01,12.60],
    [1146.62,2146.81,12.08],[1129.82,2147.14,11.04],[1107.97,2144.68,9.74],
    [1080.42,2139.82,8.17],[961.33,2112.49,1.85],[954.95,2111.03,1.52],
    [911.42,2102.19,.45],[893.49,2098.55,.20],[819.5,2082.27,.055],
  ]),
  riverRamp('rechnoi-south-off','Южный спуск: съезд',7.7,[
    [1137.64,2206.27,17.23],[1163.5,2190.57,14.84],[1172.4,2188.52,14.0],
    [1181.15,2188.66,12.92],[1191.46,2190.68,11.88],[1200.41,2193.73,10.82],
    [1213.99,2202.97,8.88],[1216.24,2205.1,8.48],[1227.1,2215.4,6.90],
    [1232.96,2221.21,6.15],[1255.27,2236.39,4.77],[1271.7,2255.3,2.28],[1289.44,2275.67,.055],
  ]),
  riverRamp('rechnoi-south-on','Южный спуск: въезд',7.7,[
    [1255.27,2236.39,4.77],[1243.97,2221.88,6.09],
    [1239.23,2214.28,6.73],[1225.26,2190.25,8.11],[1215.93,2169.17,9.25],
    [1210.61,2153.92,10.18],[1208.8,2139.54,10.25],[1209.25,2127.38,9.92],[1211.73,2103.91,8.70],
  ]),
  riverRamp('voskhod-on','Восход: въезд на мост',10.5,[
    [1260.59,1998.12,.055],[1253.98,2009.36,.055],[1251.24,2019.49,.055],
    [1248.43,2025.21,.56],[1246.64,2028.84,.92],[1234.37,2053.76,3.68],
    [1210.43,2085.95,7.42],[1197.87,2104.38,9.05],[1186.16,2121.57,10.70],
  ]),
  riverRamp('voskhod-off','Восход: съезд с моста',10.5,[
    [1190.23,2135.49,12.30],[1211.73,2103.91,8.72],[1219.23,2091.59,7.57],
    [1242.41,2059.7,3.97],[1260.03,2045.65,1.53],[1265.30,2041.10,.90],
    [1268.45,2038.38,.51],[1273.36,2034.14,.055],[1284.77,2025.39,.055],
  ]),
  riverRamp('zyryanovskaya-on','Зыряновская: въезд на мост',7.4,[
    [1303.83,2054.66,.055],[1281.73,2039.77,.055],[1273.36,2034.14,.055],
    [1261.60,2026.41,.055],[1251.24,2019.49,.055],[1248.43,2025.21,.56],[1246.64,2028.84,.92],
  ]),
  riverRamp('zyryanovskaya-off','Зыряновская: съезд с моста',7.4,[
    [1242.41,2059.7,3.97],[1260.03,2045.65,1.53],[1270.26,2052.71,.98],
    [1282.9,2061.45,.39],[1293.57,2068.81,.055],
  ]),
);

const routeOsmIds: Readonly<Record<string, ObBridgeId>> = {
  'way/23523374':'oktyabrsky','way/245938154':'oktyabrsky',
  'way/23363923':'voskhod-off','way/245938152':'voskhod-on',
  'way/23523364':'oktyabrsky','way/245938153':'oktyabrsky',
  'way/92875816':'oktyabrsky','way/92875856':'oktyabrsky',
  'way/23329634':'dimitrovsky','way/245939299':'dimitrovsky',
  'way/412895608':'dimitrovsky','way/412895612':'dimitrovsky',
  'way/71504524':'bugrinsky','way/306815411':'bugrinsky',
  'way/1285409372':'bugrinsky','way/1285409375':'bugrinsky','way/1285409376':'bugrinsky',
  'way/1285409377':'bugrinsky','way/1285409378':'bugrinsky',
  'way/25673074':'metro','way/807109415':'metro',
  'way/25673079':'metro','way/807109416':'metro',
  'way/25770565':'transsib','way/25770563':'transsib','way/26026821':'transsib',
  'way/23363918':'rechnoi-north-on','way/245938151':'rechnoi-north-off',
  'way/23363919':'rechnoi-south-off','way/23363920':'rechnoi-south-on',
  'way/23363922':'voskhod-off','way/23363926':'voskhod-off','way/42015788':'voskhod-on',
  'way/42015786':'zyryanovskaya-on',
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

export const transsibWestGrade=.0168;
export const transsibEastGrade=-.014;

/** Integral of a linear change in gradient across the vertical curve. */
function verticalCurve(s:number,start:number,length:number) {
  const d=Math.max(0,s-start),curved=Math.min(d,length);
  return curved*curved/(2*length)+Math.max(0,d-length);
}

function transsibDeckHeight(s:number,west:number,east:number) {
  const river=s-west;
  return 6.30+transsibWestGrade*(river-550-verticalCurve(river,550,258))
    +transsibEastGrade*verticalCurve(s,east-40,216);
}

// The street crosses this viaduct below its track. A regular pier cannot
// occupy either ninety-degree road crossing. Reserve a longer clear span
// using the centre lines of the two independently surveyed carriageways.
const bolshewThroughLanes:readonly (readonly [Point,Point])[]=[
  [[1105.98,2294.39],[1153.71,2324.99]],
  [[1195.92,2338.67],[1108.01,2280.28]],
];
function inBolshevistskayaClearance(config:BaseBridge,along:number[],s:number) {
  if(config.id!=='metro')return false;
  const i=along.findIndex((end,index)=>index>0&&end>=s);
  if(i<1)return false;
  const a=config.line[i-1],b=config.line[i],t=(s-along[i-1])/(along[i]-along[i-1]);
  const x=a[0]+t*(b[0]-a[0]),z=a[1]+t*(b[1]-a[1]);
  return bolshewThroughLanes.some(([[ax,az],[bx,bz]])=>{
    const dx=bx-ax,dz=bz-az,l=dx*dx+dz*dz;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/l));
    return Math.hypot(x-ax-t*dx,z-az-t*dz)<10.1;
  });
}

function approachProfile(config:BaseBridge) {
  const {abutments,arch,supports,footing,columnWidth,columnDepth,...rest}=config;
  const s=stationing(config.line), west=s[abutments[0]], east=s[abutments[1]];
  const piers=supports.flatMap((offset,i) => {
    const at=west+offset;
    if(at>east+22||inBolshevistskayaClearance(config,s,at))return [];
    const edge=i===0||i===supports.length-1;
    return [{s:at,width:edge?config.width-1.2:columnWidth,depth:edge?columnDepth*1.25:columnDepth,foot:footing}];
  });
  if(config.id==='transsib')for(let at=19;at<west-26;at+=39) {
    piers.push({s:at,width:4.1,depth:2.55,foot:footing});
  }
  if(config.id==='oktyabrsky'||config.id==='metro'){
    const spacing=config.id==='metro'?33:45;
    for(let at=east+22;at<Math.min(s.at(-1)!-65,east+235);at+=spacing)
      if(!inBolshevistskayaClearance(config,s,at))
        piers.push({s:at,width:config.id==='metro'?6.1:9.1,depth:2.58,foot:-.55});
  }
  // Directed paths continue through the common pavement without adding a
  // second deck collider over the same lane.
  const surfaceRange:readonly [number,number]|undefined = config.id==='zyryanovskaya-on'?[s[0],s[4]]:
    config.id==='zyryanovskaya-off'?[s[1],s.at(-1)!]:
    config.id==='voskhod-on'?[s[0],s[5]]:
    config.id==='voskhod-off'?[s[2],s.at(-1)!]:undefined;
  const line=config.id==='transsib' ? rest.line.map(([x,z],i):Node=>[x,z,transsibDeckHeight(s[i],west,east)]) : rest.line;
  return { ...rest,line,abutments:[west,east] as const,piers,surfaceRange,arch:arch&&[west+arch[0],west+arch[1]] as const };
}
export const obBridges: readonly BridgeRoad[]=definitions.map(approachProfile);
export const obRoadBridges=obBridges.filter(bridge=>bridge.lanes>0&&!bridge.ramp);
const obRampDecks=obBridges.filter(bridge=>bridge.ramp);
const obDriveDecks=[...obRoadBridges,...obRampDecks];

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
    if(bridge.id==='oktyabrsky'&&b===undefined)return a;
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
  if(bridge.id==='transsib')return transsibDeckHeight(domain.along[i]+t*dx,...bridge.abutments);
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

export function obDeckAt(x:number,z:number,radius=0,feetLimit=Infinity) {
  let deck:{bridge:BridgeRoad;section:BridgeSection;lateral:number;road:boolean}|undefined;
  for(const bridge of obDriveDecks){
    const probe=obBridgeProbe(bridge,x,z);
    if(!probe||probe.distance>bridge.width/2-radius+.005)continue;
    if(bridge.surfaceRange&&(probe.s<bridge.surfaceRange[0]||probe.s>bridge.surfaceRange[1]))continue;
    const section=obBridgeSection(bridge,probe.s);
    if(bridge.ramp)section.y=obRampHeight(x,z,section.y);
    if(section.y>feetLimit+.33||deck&&section.y<=deck.section.y)continue;
    deck={bridge,section,lateral:probe.lateral,road:Math.abs(probe.lateral)+radius<=bridge.carriageway/2+.005};
  }
  return deck;
}

export function bridgeWalkDeck(x:number,z:number,feet:number,radius=0) {
  return obDeckAt(x,z,radius,feet);
}

const oktyabrsky=obRoadBridges.find(bridge=>bridge.id==='oktyabrsky')!;
export function obRampHeight(x:number,z:number,height:number) {
  if(x>1227&&x<1262&&z>2215&&z<=2236.39&&height>4.4&&height<7.8){
    const t=Math.min(1,(z-2215)/5);
    const shared=4.77+(2236.39-z)*.091;
    height+=(shared-height)*t*t*(3-2*t);
  }
  // Share the last main deck height before easing both divided ramps into
  // their own vertical profiles beyond the concrete seam.
  const joinLength=16;
  const main=obBridgeProbe(oktyabrsky,x,z,joinLength);
  if(!main||main.distance>=oktyabrsky.carriageway/2+6)return height;
  const road=obBridgeSection(oktyabrsky,main.s).y;
  if(Math.abs(road-height)>3.2)return height;
  const t=Math.max(0,Math.min(1,1-(main.distance-oktyabrsky.carriageway/2)/6));
  const beyond=Math.max(0,-main.s,main.s-obBridgeLength(oktyabrsky));
  const reach=1-beyond/joinLength;
  const weight=t*t*(3-2*t)*reach*reach*(3-2*reach);
  return height+weight*(road-height);
}

export const obDeckHeight = (deck:NonNullable<ReturnType<typeof obDeckAt>>) =>
  deck.section.y+(Math.abs(deck.lateral)>deck.bridge.carriageway/2?.115:0);

export function obSideOpening(bridge:BridgeRoad,p:BridgeSection,side:number) {
  if(bridge.id!=='oktyabrsky')return false;
  for(const ramp of obRampDecks){
    const x=p.x+side*p.nx*bridge.width/2,z=p.z+side*p.nz*bridge.width/2;
    const probe=obBridgeProbe(ramp,x,z,2.5);
    if(probe&&ramp.surfaceRange&&(probe.s<ramp.surfaceRange[0]-2.5||probe.s>ramp.surfaceRange[1]+2.5))continue;
    if(probe&&probe.distance<ramp.width/2+2.0&&Math.abs(obBridgeSection(ramp,probe.s).y-p.y)<3.2)
      return true;
  }
  return false;
}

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
  if(bridge.lanes&&!bridge.ramp&&from===0)samples.unshift(...landApron(bridge,0,-1).reverse());
  if(bridge.lanes&&!bridge.ramp&&bridge.id!=='oktyabrsky'&&to===domain.length)samples.push(...landApron(bridge,to,1));
  return samples;
}

// The west approach passes through the grass heightfield between the buried
// tube and the open incline. Keep the terrain outside the gallery walls.
const metroWest = obBridges.find(bridge=>bridge.id==='metro')!;
const metroWestSections = obBridgeSamples(metroWest,24,54,3);
const metroSide = (p:BridgeSection, side:number):Point =>
  [p.x+p.nx*side*5.12,p.z+p.nz*side*5.12];
const metroWestRing = [
  ...metroWestSections.map(p=>metroSide(p,-1)),
  ...metroWestSections.slice().reverse().map(p=>metroSide(p,1)),
  metroSide(metroWestSections[0],-1),
];
export const obMetroPortalCut = {ring:metroWestRing,bounds:polyBounds(metroWestRing)};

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
