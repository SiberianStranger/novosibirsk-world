import { cooperativeVolumes } from './cooperative-roof';
import { centerFrontages } from './center-frontages';
import { buildingDatum } from './physical-terrain';
import { insideSurface, polyBounds, segmentDistance, type Building, type StreetMap, type Surface } from './area';
import type { Airspace } from '../simulation/aircraft';

const binSize = 64;
type Column = { footprint: Surface; bottom: number; top: number };
type Features = { buildings: Building[]; surfaces: Surface[] };
// The pilot camera and controller inspect the same geometry. A tile can be
// collected immediately after eviction even if the aircraft remains airborne.
const indices = new WeakMap<Features, Map<string,Column[]>>();
function touches(s: Surface, x: number, z: number, radius: number) {
  return insideSurface(x,z,s) || radius > 0 && s.rings.some(r => r.some((pt,i) =>
    segmentDistance(x,z,pt,r[(i+1)%r.length]) <= radius));
}

export function cityAirspace(map: StreetMap): Airspace {
  function index(data: Features, tile?:{spacing:number;footprintHeight(x:number,z:number):number}) {
    let bins = indices.get(data);
    if (bins) return bins;
    bins = new Map();
    const solids = tile ? data.buildings : cooperativeVolumes(data.buildings);
    for (const footprint of [...solids, ...data.surfaces.filter(s => s.kind === 'water')]) {
      const building = 'height' in footprint ? footprint as Building : undefined;
      const base = building && tile ? buildingDatum(building.rings[0],(x,z)=>tile.footprintHeight(x,z),Math.min(32,tile.spacing),building.id) : 0;
      const col = { footprint, bottom: building ? base+building.baseHeight : -Infinity,
        top: building ? base+Math.max(building.height,building.baseHeight+.1)+(tile || building.id===centerFrontages.cooperative.id ? 0 : .17) : .05 };
      const box = polyBounds(footprint.rings[0]);
      for (let ix=Math.floor((box.minX-8)/binSize); ix<=Math.floor((box.maxX+8)/binSize); ix++)
        for (let iz=Math.floor((box.minZ-8)/binSize); iz<=Math.floor((box.maxZ+8)/binSize); iz++) {
          const key = ix+','+iz;
          const list = bins.get(key);
          if (list) list.push(col); else bins.set(key,[col]);
        }
    }
    indices.set(data,bins);
    return bins;
  }
  function columns(x: number, z: number) {
    const regional = map.regional as (typeof map.regional & {tileAt?(x:number,z:number): {data:Features;spacing:number;footprintHeight(x:number,z:number):number}|undefined});
    const legacy=map.legacyCovered(x,z), tile=legacy?undefined:regional?.tileAt?.(x,z);
    const data=legacy?map.data:tile?.data;
    return data && index(data,tile).get(Math.floor(x/binSize)+','+Math.floor(z/binSize));
  }
  const floor = (x:number,z:number) => map.elevation(x,z);
  return {
    floor, ready: (x,z,r) => map.covered(x,z,r),
    roof(x,z,r,ceiling) {
      let level:number|undefined;
      for(const col of columns(x,z)??[]) {
        if(col.footprint.kind==='water'||col.top>ceiling||col.top<=(level??-Infinity)) continue;
        if(insideSurface(x,z,col.footprint) && !col.footprint.rings.some(ring=>ring.some((p,i)=>
          segmentDistance(x,z,p,ring[(i+1)%ring.length])<r))) level=col.top;
      }
      return level;
    },
    blocked(x,z,y,r) {
      const above = y-floor(x,z);
      return above < -.1 || Boolean(columns(x,z)?.some(col => y >= col.bottom-.1 && y <= col.top+.1 &&
        touches(col.footprint,x,z,r)));
    },
    landable(x,z,r) {
      return map.covered(x,z,r) && map.open(x,z,r) &&
        !columns(x,z)?.some(col => col.footprint.kind === 'water' && touches(col.footprint,x,z,r)) &&
        [[r,0],[-r,0],[0,r],[0,-r]].every(([dx,dz])=>Math.abs(floor(x+dx,z+dz)-floor(x,z))<.38);
    },
  };
}
