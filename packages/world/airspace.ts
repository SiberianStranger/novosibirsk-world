import { cooperativeVolumes } from './cooperative-roof';
import { centerFrontages } from './center-frontages';
import { buildingDatum } from './physical-terrain';
import { insideSurface, polyBounds, segmentDistance, type Building, type StreetMap, type Surface } from './area';
import { obBridgeProbe, obBridgeSection, obBridgeUnderside, obBridges, obRampHeight } from './ob-bridges';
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

function bridgeBlocked(x: number, z: number, y: number, r: number): boolean {
  for (const bridge of obBridges) {
    const probe = obBridgeProbe(bridge, x, z, r);
    if (!probe || probe.distance > bridge.width / 2 + r) continue;
    if (bridge.surfaceRange && (probe.s < bridge.surfaceRange[0] - r || probe.s > bridge.surfaceRange[1] + r)) continue;
    const section = obBridgeSection(bridge, probe.s);
    const deckY = bridge.ramp ? obRampHeight(x, z, section.y) : section.y;
    if (bridge.ramp && deckY <= .065) continue;
    const soffitY = deckY - obBridgeUnderside(bridge, probe.s);
    let structureTop = deckY;
    if (bridge.id === 'metro') {
      structureTop = deckY + 3.98;
    } else if (bridge.id === 'transsib') {
      const inTruss = probe.s >= bridge.abutments[0] && probe.s <= bridge.abutments[1];
      structureTop = deckY + (inTruss ? 12 : 6.4);
    } else if (bridge.lanes > 0) {
      const nearEdge = Math.abs(probe.lateral) + r > bridge.width / 2 - .35;
      if (nearEdge && (!bridge.ramp || deckY > .25)) structureTop = deckY + 1.18;
      else if (bridge.median && Math.abs(probe.lateral) - r < bridge.median / 2) structureTop = deckY + .52;
    }
    if (y >= soffitY - .1 && y <= structureTop + .1) return true;
    for (const pier of bridge.piers) {
      if (Math.abs(probe.s - pier.s) <= pier.depth / 2 + r &&
          Math.abs(probe.lateral) <= pier.width / 2 + r &&
          y >= pier.foot - .1 && y <= section.y) return true;
    }
    if (bridge.arch) {
      const [archStart, archEnd] = bridge.arch;
      if (probe.s >= archStart - r && probe.s <= archEnd + r) {
        const t = Math.max(0, Math.min(1, (probe.s - archStart) / (archEnd - archStart)));
        const rise = 4 * t * (1 - t);
        const archY = section.y + .34 + rise * 70;
        const ribLateral = bridge.carriageway / 2 + .17 - 3.42 * rise;
        // Twin inward-leaning arch ribs and network hanger cable planes.
        if (y >= section.y && y <= archY + 1.2 && Math.abs(Math.abs(probe.lateral) - ribLateral) <= 1.15 + r)
          return true;
        // Cross-braced overhead steel arch crown.
        if (t >= .10 && t <= .90 && Math.abs(probe.lateral) <= ribLateral + 1.15 + r && Math.abs(y - archY) <= 1.25)
          return true;
      }
    }
  }
  return false;
}

function bridgeDeckRoof(x: number, z: number, r: number, ceiling: number): number | undefined {
  let level: number | undefined;
  for (const bridge of obBridges) {
    if (!bridge.lanes) continue;
    const probe = obBridgeProbe(bridge, x, z);
    if (!probe || probe.distance + r > bridge.carriageway / 2) continue;
    if (bridge.surfaceRange && (probe.s < bridge.surfaceRange[0] || probe.s > bridge.surfaceRange[1])) continue;
    const section = obBridgeSection(bridge, probe.s);
    const deckY = bridge.ramp ? obRampHeight(x, z, section.y) : section.y;
    if (bridge.ramp && deckY <= .065) continue;
    if (deckY <= ceiling && deckY > (level ?? -Infinity)) level = deckY;
  }
  return level;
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
  // True ground/water datum without elevated Ob bridge decks so under-bridge flight remains unobstructed.
  const floor = (x:number,z:number) => map.terrainElevation(x,z);
  return {
    floor, ready: (x,z,r) => map.covered(x,z,r),
    roof(x,z,r,ceiling) {
      let level = bridgeDeckRoof(x, z, r, ceiling);
      for(const col of columns(x,z)??[]) {
        if(col.footprint.kind==='water'||col.top>ceiling||col.top<=(level??-Infinity)) continue;
        if(insideSurface(x,z,col.footprint) && !col.footprint.rings.some(ring=>ring.some((p,i)=>
          segmentDistance(x,z,p,ring[(i+1)%ring.length])<r))) level=col.top;
      }
      return level;
    },
    blocked(x,z,y,r) {
      const above = y-floor(x,z);
      if (above < -.1) return true;
      if (bridgeBlocked(x, z, y, r)) return true;
      return Boolean(columns(x,z)?.some(col => col.footprint.kind !== 'water' &&
        y >= col.bottom-.1 && y <= col.top+.1 && touches(col.footprint,x,z,r)));
    },
    landable(x,z,r) {
      return map.covered(x,z,r) && map.open(x,z,r) &&
        !columns(x,z)?.some(col => col.footprint.kind === 'water' && touches(col.footprint,x,z,r)) &&
        [[r,0],[-r,0],[0,r],[0,-r]].every(([dx,dz])=>Math.abs(floor(x+dx,z+dz)-floor(x,z))<.38);
    },
  };
}
