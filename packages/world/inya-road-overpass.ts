import { segmentDistance, type Point } from './area';
import type { RegionWay } from './regional-tile';

const approaches = ['way/49901892', 'way/35861289', 'way/146358649'];
const carriageways = ['way/491762732', 'way/491762738'];
const source = (way: RegionWay) => way.id.split('@',1)[0];

/**
 * The Inya overpass is layer 1, above the two through carriageways.
 * The municipal register and OSM identify the structure, but provide no surveyed
 * elevation. Fit its upper profile to the 5 m roadway envelope of the period
 * standard (SNiP 2.05.03-84, Appendix 1, §§2,9), using the mapped approaches.
 */
export function prepareInyaRoadOverpass(roads: RegionWay[], terrain:(x:number,z:number)=>number, reference:number) {
  const upper = approaches.map(id=>roads.find(way=>source(way)===id));
  const lower = roads.filter(way=>carriageways.includes(source(way)));
  if (upper.some(way=>!way) || lower.length!==carriageways.length || !upper[1]!.bridge) return [];
  const ways=upper as RegionWay[];
  if(ways.some((way,i)=>i>0 && way.points[0].join(',')!==ways[i-1].points.at(-1)!.join(',')))return [];

  let total=0;
  let previous=ways[0].points[0];
  const runs=ways.map(way=>way.points.map(point=>{
    total+=Math.hypot(point[0]-previous[0],point[1]-previous[1]);
    previous=point;
    return { point, station:total };
  }));
  const bridge=runs[1];
  let first=Infinity,last=-Infinity,crest=-Infinity;
  for(let i=1;i<bridge.length;i++){
    const a=bridge[i-1],b=bridge[i];
    const dx=b.point[0]-a.point[0],dz=b.point[1]-a.point[1];
    const length=b.station-a.station,samples=Math.ceil(length);
    for(let j=0;j<=samples;j++){
      const t=j/samples;
      const center:Point=[a.point[0]+t*dx,a.point[1]+t*dz];
      for(const side of [-.5,0,.5]){
        const px=center[0]-side*ways[1].width*dz/length;
        const pz=center[1]+side*ways[1].width*dx/length;
        const under=lower.some(road=>road.points.some((end,k)=>k>0 &&
          segmentDistance(px,pz,road.points[k-1],end)<=road.width/2+.35));
        if(!under)continue;
        first=Math.min(first,a.station);
        last=Math.max(last,b.station);
        crest=Math.max(crest,terrain(px,pz)+5.05);
      }
    }
  }
  if(!Number.isFinite(crest))return [];
  // Fit the two runs to the terrain at the mapped junctions. Interpolating the
  // deck directly from every DSM sample would preserve short embankment crests.
  const startGround=terrain(...runs[0][0].point);
  const endGround=terrain(...runs.at(-1)!.at(-1)!.point);
  for(const [i,way] of ways.entries()){
    way.bridge=true;
    way.deckHeightsM=runs[i].map(({point,station})=>{
      const fromStart=station<=first;
      const end=fromStart?startGround:endGround;
      const t=Math.min(1,fromStart?station/first:(total-station)/(total-last));
      const ground=terrain(...point);
      const profile=end+(crest-end)*(t*t*(3-2*t));
      return reference+Math.max(profile,ground);
    });
  }
  return ways;
}
