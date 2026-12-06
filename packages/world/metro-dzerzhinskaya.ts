import type { MetroPortal, PassengerTrip } from '../simulation/passenger';
import { entranceRuns, garinaSecondStreetSpawn, streetMetroGate, streetMetroMouths } from './metro-entrances';
import { metroLayout as layout, metroTrackSide } from './metro-layout';

export const dzerzhinskayaId = 'metro-dzerzhinskaya-west';
export const metroStationNames = {
  sibirskaya: 'Сибирская',
  garina: 'Площадь Гарина-Михайловского',
};

export type MetroStationKind = 'lenin' | 'krasny' | 'sibirskaya' | 'garina';
export type MetroTransferId = 'central' | 'vestibule';
export type MetroNode = [x: number, z: number, y: number];
type Point = [x: number, z: number];

export const metroStationKind = (routeId: string | null, station: 0 | 1): MetroStationKind =>
  routeId === dzerzhinskayaId ? station === 0 ? 'sibirskaya' : 'garina' : station === 0 ? 'lenin' : 'krasny';
export const metroBerthSide = (routeId:string|null,station:0|1,origin:0|1) =>
  metroStationKind(routeId,station)==='garina' ? -1 : metroTrackSide(station,origin);

export function metroStationY(kind: MetroStationKind) {
  switch (kind) {
    case 'sibirskaya': return -14.6;
    case 'garina': return -8.2;
    default: return -6.1;
  }
}

function stationFrame(center: Point, axis: Point) {
  const yaw = Math.atan2(axis[0], axis[1]);
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const mid = (layout.hallStart + layout.hallEnd) / 2;
  const origin: Point = [center[0] - s * mid, center[1] - c * mid];
  return {
    yaw, origin,
    world: (x: number, z: number): Point => [origin[0] + c*x + s*z, origin[1] - s*x + c*z],
    local: (x: number, z: number): Point => {
      const dx = x - origin[0], dz = z - origin[1];
      return [c*dx - s*dz, s*dx + c*dz];
    },
  };
}

// Mean of the surveyed track centres; axis points from the existing save origin into each hall.
export const metroFrames = {
  krasny: stationFrame([-204.16,-1379.36],[-.182,-.983]),
  sibirskaya: stationFrame([-120.09,-1471.34],[.985,-.176]),
  garina: stationFrame([-1369.42,-666.66],[-.429,.904]),
};

const plaza = {
  'sibirskaya-1': 'Улица Мичурина, нечётная сторона улицы Гоголя',
  'sibirskaya-2': 'Центральный рынок, чётная сторона улицы Гоголя',
  'garina-1': 'Улица Челюскинцев, привокзальная площадь',
  'garina-2': 'Вокзальная магистраль, гостиница «Новосибирск»',
  'garina-3': 'Площадь Гарина-Михайловского, пригородный вокзал',
  'garina-4': 'Улицы Ленина и Дмитрия Шамшурина, пригородный вокзал',
} as const;

function portal(id: keyof typeof plaza, hall: MetroStationKind, continuation: MetroNode[]): MetroPortal {
  const mouth = streetMetroMouths.find(site => site.id === id)!;
  const p = mouth.line[0];
  const frame = hall === 'sibirskaya' ? metroFrames.sibirskaya : metroFrames.garina;
  const first = entranceRuns(mouth)[0];
  const spawn: Point = first ? [p[0] - 2*first.tx,p[1] - 2*first.tz] : garinaSecondStreetSpawn;
  const gate = streetMetroGate(id,p,spawn)!;
  const [x,z] = frame.local(gate.x,gate.z);
  const yaw = gate.yaw - frame.yaw;
  const collar = 3.2;
  return { id, number: mouth.number, label: plaza[id], position: p, streetSpawn: spawn,
    corridor: [[x,z,gate.height],[x+Math.sin(yaw)*collar,z+Math.cos(yaw)*collar,gate.height],...continuation] };
}

const sibi1 = portal('sibirskaya-1','sibirskaya',[
  [43.6,158,-3.5],[43.6,151,-4.6],[0,151,-4.6],[0,144,-4.6],[0,121,-14.6],[0,114,-14.6],
]);
const sibi2 = portal('sibirskaya-2','sibirskaya',[
  [-36.9,158,-3.5],[-36.9,151,-4.6],[0,151,-4.6],[0,144,-4.6],[0,121,-14.6],[0,114,-14.6],
]);

const garina1 = portal('garina-1','garina',[
  [-30,-54,-2.85],[-23,-54,-3.5],[-23,-24,-3.5],[0,-19,-3.5],[0,-9,-3.5],[0,9,-8.2],[0,14,-8.2],
]);
const garina2 = portal('garina-2','garina',[
  [23,-36,0],[28,-35,-1.55],[28,-21,-3.5],[0,-19,-3.5],[0,-9,-3.5],[0,9,-8.2],[0,14,-8.2],
]);
const garina3 = portal('garina-3','garina',[
  [-16,141,-3.5],[-16,149,-4.0],[0,149,-4.0],[0,135,-4.0],[0,119,-8.2],[0,114,-8.2],
]);
const garina4 = portal('garina-4','garina',[
  [24,149,-3.5],[15,149,-4.0],[0,149,-4.0],[0,135,-4.0],[0,119,-8.2],[0,114,-8.2],
]);

export const dzerzhinskaya: PassengerTrip = {
  id: dzerzhinskayaId,
  route: 'Дзержинская линия',
  direction: metroStationNames.garina,
  reverseDirection: metroStationNames.sibirskaya,
  stops: [
    { label: metroStationNames.sibirskaya, position: sibi2.position, portals: [sibi1,sibi2] },
    { label: metroStationNames.garina, position: garina4.position, portals: [garina1,garina2,garina3,garina4] },
  ],
  // OSM ways 37523193 / 1428123009 (I) and 1428123010 / 806953603 (II).
  path: [[-121.06,-1476.79],[-236.40,-1455.99],[-378.28,-1431.07],[-461.06,-1416.71],
    [-472.77,-1414.71],[-519.44,-1402.55],[-536.49,-1397.46],[-549.74,-1391.10],
    [-587.14,-1369.19],[-1144.95,-1009.19],[-1164.49,-995.26],[-1189.40,-975.75],
    [-1213.42,-955.80],[-1238.94,-931.29],[-1256.05,-909.52],[-1274.74,-875.84],
    [-1286.28,-853.35],[-1322.89,-777.25],[-1374.72,-668.54]],
  reversePath: [[-1374.72,-668.54],[-1322.89,-777.25],[-1277.28,-850.25],[-1267.49,-869.23],
    [-1250.75,-898.89],[-1232.60,-923.70],[-1207.43,-948.51],[-1180.03,-971.55],
    [-1158.79,-987.94],[-1139.32,-1001.59],[-544.85,-1382.24],[-532.05,-1388.12],
    [-516.41,-1392.58],[-482.38,-1400.68],[-470.71,-1403.87],[-458.61,-1405.88],
    [-376.34,-1420.30],[-234.14,-1445.18],[-119.12,-1465.89]],
  headway: 105, dwell: 16, travelSeconds: 135,
};

const at = (kind: 'krasny' | 'sibirskaya', x: number, z: number, y: number): MetroNode =>
  [...metroFrames[kind].world(x,z),y];

type Transfer = {
  nodes: MetroNode[];
  widths: number[];
};

// Both courses run from Krasny Prospekt to Sibirskaya. The central tunnel
// passes under the red track and crosses above the green track at its stairs.
export const metroTransfers: Record<MetroTransferId, Transfer> = {
  central: {
    nodes: [
      at('krasny',0,layout.transferEnd-.32,-7.885),
      at('krasny',0,90,-11.1),at('krasny',0,94,-11.1),at('krasny',-11,94,-11.1),
      [-193,-1421,-11.1],[-193,-1433,-11.0],[-148,-1433,-10.7],
      at('sibirskaya',-17,74,-10.6),at('sibirskaya',0,74,-10.6),
      at('sibirskaya',0,57,-14.6),
    ],
    widths: [1.05,1.05,1.05,1.9,1.9,1.9,1.9,1.9,1.75,1.75],
  },
  vestibule: {
    nodes: [
      at('krasny',0,114,-6.1),at('krasny',0,125,-3.15),at('krasny',0,140,-3.15),
      [-211,-1454.7,-3.15],[-207,-1455.2,-3.15],at('sibirskaya',0,-22,-3.15),
      at('sibirskaya',0,-17,-3.15),at('sibirskaya',0,9,-14.6),at('sibirskaya',0,14,-14.6),
    ],
    widths: [2.2,2.2,3.4,4.2,4.2,3.6,3.2,2.2,2.2],
  },
};
export const metroTransferDividerSegments=[4,5,6] as const;

const localTransferNodes=new Map<string,MetroNode[]>();
export function transferNodes(id: MetroTransferId, kind: 'krasny' | 'sibirskaya'): MetroNode[] {
  const key=kind+'/'+id;
  let nodes=localTransferNodes.get(key);
  if(!nodes){
    nodes=metroTransfers[id].nodes.map(([x,z,y]) => [...metroFrames[kind].local(x,z),y]);
    localTransferNodes.set(key,nodes);
  }
  return nodes;
}

/** Shared walk surface for the station passages and the two transfer routes. */
export function metroPassageLevel(x: number, z: number, nodes: readonly MetroNode[],
  widths?: readonly number[], margin = .2, extendEnds = false) {
  let closest = Infinity;
  let floor: number | undefined;
  for (let i=1;i<nodes.length;i++){
    const [ax,az,ay]=nodes[i-1], [bx,bz,by]=nodes[i];
    const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);
    if (len < .001) continue;
    const u=((x-ax)*dx+(z-az)*dz)/(len*len);
    const t=Math.max(0,Math.min(1,u));
    if (!extendEnds && (i===1 && u<0 || i===nodes.length-1 && u>1)) continue;
    const distance=Math.hypot(x-ax-t*dx,z-az-t*dz);
    const width = widths ? widths[i-1]+(widths[i]-widths[i-1])*t : layout.passageWidth/2;
    if(distance<=width-margin && distance<closest){
      floor=ay+(by-ay)*t;
      closest=distance;
    }
  }
  return floor;
}

export function metroTransferOpen(id:MetroTransferId,kind:'krasny'|'sibirskaya',x:number,z:number) {
  const nodes=transferNodes(id,kind);
  if(metroPassageLevel(x,z,nodes,metroTransfers[id].widths)===undefined)return false;
  if(id==='vestibule')return true;
  return !metroTransferDividerSegments.some(i=>{
    const [ax,az]=nodes[i],[bx,bz]=nodes[i+1];
    const dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    return Math.hypot(x-ax-t*dx,z-az-t*dz)<.26;
  });
}

export const dzerzhinskyBenchZ = { sibirskaya: [32,91], garina: [40,70,94] };
const columnZ = {
  garina:Array.from({length:17},(_,i)=>16+i*6),
  sibirskaya:Array.from({length:22},(_,i)=>16.75+i*4.5),
};
export const dzerzhinskyColumnZ = (kind: 'garina' | 'sibirskaya') => columnZ[kind];
export const dzerzhinskyColumnX = 2.85;
