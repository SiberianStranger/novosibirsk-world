import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { RUN_SPEED } from '../../packages/simulation/walk';
import type { Point } from '../../packages/world/area';
import { loadStreamedSquare } from '../../packages/world/streamed-square';

const base=pathToFileURL(resolve('apps/web/public/world/p2/manifest.json'));
const {world,streetMap}=await loadStreamedSquare(base,{fetch:async url=>new Response(await readFile(new URL(String(url))))});
const path=(id: string)=>{
  const way=world.paths.find(item=>item.id==='way/'+id);
  assert.ok(way,id);
  return way.points;
};
const routes: {name:string; points: Point[]}[] = [
  {name:'Ordzhonikidze toward Kamenskaya',points:path('77790915').slice(0,21)},
  {name:'Kamenskaya toward Deputatskaya',points:[...path('374961343').slice(3),...path('374961338').slice(0,-1).reverse()]},
  {name:'Deputatskaya along the south side of the theatre',points:[...path('374961339').slice(1).reverse(),
    ...path('1068724735').slice(0,-1).reverse(),...path('107717170').slice(-2,-1),...path('1105835078').slice(0,-1).reverse(),
    ...path('1068724740').slice(0,-1).reverse(), ...path('77790935').slice(6)]},
  {name:'Theatre Square return',points:[...path('1068721768').slice(0,5), ...path('77790927').slice(1),
    ...path('28534192').slice().reverse()]},
];
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const start=routes[0].points[0];
assert.ok(distance(routes[1].points[0],routes[0].points.at(-1)!)<.1,'northern corner');
assert.ok(distance(routes.at(-1)!.points.at(-1)!,start)<.1,'this route closes');

await initRigidPhysics();
const physics=new CityRigidPhysics(streetMap,(x,z)=>streetMap.legacyCovered(x,z),undefined,(x,z)=>streetMap.ground(x,z));
const dt=1/30;
let cursor: Point=[...start], elapsed=0, distanceM=0, airborne=0;
const legReports=[];
try {
  for(const leg of routes){
    const before=elapsed, walked=distanceM;
    for(const goal of leg.points){
      const initial=distance(cursor,goal);
      const maxSteps=Math.ceil((initial/RUN_SPEED*2+7)/dt);
      let steps=0;
      while(distance(cursor,goal)>.24){
        assert.ok(++steps<maxSteps,`${leg.name}: stalled at [${cursor.join(', ')}] toward [${goal.join(', ')}]`);
        const dx=goal[0]-cursor[0], dz=goal[1]-cursor[1], len=Math.hypot(dx,dz);
        const speed=Math.min(RUN_SPEED,len*3.6);
        const [x,z]=cursor;
        assert.ok(streetMap.legacyCovered(x,z),leg.name);
        physics.begin({x,z});
        physics.pedestrian({x,z,yaw:Math.atan2(dx,dz),speed:0},{x:dx/len*speed,y:0,z:dz/len*speed},false);
        physics.step(dt);
        const p=physics.pedestrianFrame()!;
        assert.equal(p.mode,'standing',leg.name);
        if(!p.grounded)airborne++;
        cursor=[p.foot.x,p.foot.z];
        distanceM+=distance([x,z],cursor); elapsed+=dt;
      }
    }
    legReports.push({name:leg.name,distanceM:distanceM-walked,seconds:elapsed-before,end:cursor});
  }
  assert.ok(distanceM>1100&&distance(cursor,start)<.25);
  console.log(JSON.stringify({distanceM,seconds:elapsed,airborne,engineTicks:physics.engine.ticks,legs:legReports},null,2));
}finally{
  physics.engine.dispose();
}
