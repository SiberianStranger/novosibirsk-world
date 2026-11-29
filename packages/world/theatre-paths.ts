import type { Point, Square, Way } from './area';

// The visible stretches establish the bearing. Under the crowns each end
// continues to its intersection with the mapped perimeter or transverse walk.
const connections: { id:string; joins:[string,string]; points:Point[] }[]=[
  {id:'north-west',joins:['way/77790907','way/28534192'],points:[[73.59,-182.47],[86.2,-181.3],[119.7,-178.2],[130.81,-177.17]]},
  {id:'north-east',joins:['way/28534192','way/350621308'],points:[[130.45,-176.13],[137.1,-171.4],[155.1,-158.6],[167.67,-149.66]]},
  {id:'south-west',joins:['way/77790927','way/78389330'],points:[[89.41,-52.69],[108.87,-64.18],[129.53,-76.38],[146.62,-86.47]]},
  {id:'south-east',joins:['way/78389330','way/77790906'],points:[[147.16,-85.63],[147.75,-85.96],[166.17,-96.32],[176.45,-102.1]]},
];

export function theatreGardenPaths(world:Square):Way[]{
  if(!world.surfaces.some(s=>s.id==='way/25642995'))return [];
  const ids=new Set(world.paths.map(p=>p.id));
  return connections.flatMap(c=>{
    const id='study/theatre-alley-'+c.id;
    return !ids.has(id)&&c.joins.every(k=>ids.has(k))?[{id,kind:'footway',width:1.16,points:c.points}]:[];
  });
}
