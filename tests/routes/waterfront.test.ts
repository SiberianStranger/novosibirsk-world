import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Rapier from 'rapier-rigid';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import type { Point } from '../../packages/world/area';
import { historicBridgeExcluded } from '../../packages/world/ob-bridges';
import { historicBankWalkIds, parkMonument } from '../../packages/world/waterfront';
import { CityPhysicalTerrain } from '../../packages/simulation/city-physical-terrain';
import { initRigidPhysics, RigidWorld, rigidVehicleFrame } from '../../packages/simulation/rigid-world';

await initRigidPhysics();
const uri = new URL('https://game.test/world/p2/manifest.json');
const district = await loadStreamedSquare(uri,{fetch:async input=>
  new Response(readFileSync('apps/web/public'+new URL(input.toString(),uri).pathname,'utf8'))});
const map=district.streetMap,profile=map.waterfront!;
const origin={x:0,y:0,z:0};

const scene=()=>{
  const physics=new RigidWorld(),terrain=new CityPhysicalTerrain(physics,map,(x,z)=>map.legacyCovered(x,z));
  return {physics,terrain,close(){terrain.clear();physics.dispose();}};
};

test('the waterfront excludes the two later footbridges and retains the 2011 crossing',()=>{
  for (const id of ['way/1168584225','way/1169018575']) {
    assert.ok(historicBridgeExcluded(id));
    assert.ok(historicBridgeExcluded(id+'@r0_1:2'));
    assert.ok(!district.world.paths.some(way=>way.id===id));
    assert.ok(!map.data.paths.some(way=>way.id===id));
  }
  assert.ok(!historicBridgeExcluded('way/92905245'));
  assert.ok(district.world.paths.some(way=>way.id==='way/92905245' && way.bridge));
  assert.ok(map.data.paths.some(way=>way.id==='way/92905245' && way.bridge));
});

test('the lower and upper promenades keep their agreed bridge clearances and shared ray support',t=>{
  const {physics,terrain,close}=scene();
  try {
    for(const point of [[977.07,2403.28],[978.44,2401.58]] as Point[]) {
      assert.ok(Math.abs(map.supportElevation(...point,4.24)-4)<.035);
      assert.ok(map.walkingOpen(...point,4.24,.2));
    }
    assert.ok(Math.abs(map.supportElevation(1008.43,2364.37,13.04)-12.8)<.12);
    let maxError=0,samples=0;
    for(let d=67;d<profile.length-52;d+=13.9){
      const [x,z]=profile.pointAt(d,0);
      const support=profile.elevation(x,z);
      if (support===undefined||!profile.landAt(x,z)||!map.walkingOpen(x,z,support+.045,.15))continue;
      terrain.sync({x,y:support,z},origin,[]);
      physics.step();
      const hit=physics.world.castRay(new Rapier.Ray({x,y:support+2.6,z},{x:0,y:-1,z:0}),6,true);
      assert.ok(hit,JSON.stringify({x,z,d,support}));
      maxError=Math.max(maxError,Math.abs(2.6-hit.timeOfImpact));
      samples++;
    }
    for(const [x,z] of [[220,1995],[815,2340],[1350,3010]] as Point[]){
      assert.ok(!profile.landAt(x,z));
      assert.ok(!map.walkingOpen(x,z,.15,.15));
    }
    assert.ok(samples>=90 && maxError<.055,JSON.stringify({samples,maxError}));
    t.diagnostic(JSON.stringify({samples,maxError,stairs:profile.stairs.length,shoreRailSegments:profile.rails.length}));
  } finally { close(); }
});

function densify(points: readonly Point[],step:number) {
  const route:Point[]=[points[0]];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.ceil(len/step);
    for(let k=1;k<=n;k++)route.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n]);
  }
  return route;
}

test('a single native walker continues to the river terminal via the real lower path',t=>{
  const {physics,terrain,close}=scene();
  try {
    const [west,central,east]=historicBankWalkIds.map(id=>district.world.paths.find(w=>w.id===id)!);
    assert.ok(west&&central&&east);
    const line=[...west.points,...central.points.slice(1),...east.points.slice().reverse().slice(1)];
    const checkpoint=west.points[0], [x,z]=checkpoint;
    const actor=physics.addPedestrian('bank-walker',{x,z,y:map.elevation(x,z),yaw:0});
    terrain.sync({x,z,y:0},origin,[]);
    let travelled=0,elapsed=0, peak=-Infinity, minimum=Infinity, previous={x,z};
    for(const [tx,tz] of densify(line,6.5).slice(1)) {
      let arrived=false;
      for(let i=0;i<1650;i++){
        const pos=actor.body.translation(),gap=Math.hypot(tx-pos.x,tz-pos.z);
        if(gap<=.31){arrived=true;break;}
        if(i%28===0){
          terrain.sync(pos,origin,[]);
          assert.ok(map.legacyCovered(pos.x,pos.z)&&pos.y>.35,JSON.stringify({pos,tx,tz}));
          peak=Math.max(peak,pos.y); minimum=Math.min(minimum,pos.y);
          travelled+=Math.hypot(pos.x-previous.x,pos.z-previous.z);
          previous=pos;
        }
        actor.target={x:(tx-pos.x)/gap*2.6,y:0,z:(tz-pos.z)/gap*2.6};
        physics.step();elapsed+=1/120;
      }
      const at=actor.body.translation();
      assert.ok(arrived,JSON.stringify({target:[tx,tz],at,heading:actor.yaw,ground:actor.grounded,distance:travelled}));
    }
    assert.ok(travelled>1460 && actor.grounded && actor.mode==='standing');
    t.diagnostic(JSON.stringify({travelled,simulatedSeconds:elapsed,centreHeightMin:minimum,centreHeightMax:peak,end:actor.body.translation()}));
  } finally { close(); }
});

test('stairs have continuous native treads from a lower terrace to the higher alley',t=>{
  const {physics,terrain,close}=scene();
  try {
    const stairs=profile.stairs.find(s=>s.id==='way/44045268')!;
    assert.ok(stairs&&stairs.count>20);
    const {a,b}=stairs, dx=b[0]-a[0],dz=b[1]-a[1], len=Math.hypot(dx,dz);
    for(let i=3;i<stairs.count-3;i++){
      const t=(i+.5)/stairs.count,x=a[0]+dx*t,z=a[1]+dz*t;
      const tread=stairs.bottom+(stairs.top-stairs.bottom)*(i+1)/stairs.count;
      assert.ok(profile.groundHeight(x,z)!<tread-.04,JSON.stringify({i,x,z,tread,terrain:profile.groundHeight(x,z)}));
    }
    const offset=.34;
    const start={x:b[0]+dx/len*offset,z:b[1]+dz/len*offset};
    terrain.sync({...start,y:stairs.top},origin,[]);
    const actor=physics.addPedestrian('bank-stair-walker',{...start,y:map.elevation(start.x,start.z),yaw:Math.atan2(-dx,-dz)});
    for(let i=0;i<120;i++)physics.step();
    const high=actor.body.translation().y;
    let reached=false,low=high;
    for(let i=0;i<3600;i++){
      actor.target={x:-dx/len*1.47,y:0,z:-dz/len*1.47};
      physics.step();
      const pos=actor.body.translation();
      low=Math.min(low,pos.y);
      if((pos.x-a[0])*dx+(pos.z-a[1])*dz<=1){reached=true;break;}
    }
    assert.ok(reached && high-low>4.9,JSON.stringify({high,low,at:actor.body.translation(),reached}));
    t.diagnostic(JSON.stringify({high,low,delta:high-low,stepCount:stairs.count}));
  } finally { close(); }
});

test('a native car drives the mapped arrival toward River Park and keeps wheel support',t=>{
  const {physics,terrain,close}=scene();
  try {
    const road=(id:string)=>district.world.roads.find(w=>w.id==='way/'+id)!;
    const start=road('380064695'),drop=road('274849795'),end=road('975958471');
    const closeTo=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.025;
    const firstJoin=start.points.findIndex(p=>closeTo(p,drop.points[0]));
    const secondJoin=drop.points.findIndex(p=>closeTo(p,end.points.at(-1)!));
    assert.ok(firstJoin>0&&secondJoin>0,'The arrival roads must share junctions from the P2 source');
    const points=[...start.points.slice(0,firstJoin+1),...drop.points.slice(1,secondJoin+1),...end.points.slice().reverse().slice(1)];
    const route=densify(points,9).map(([x,z])=>({x,z}));
    const a=route[0], goal=route.at(-1)!;
    const car=physics.addVehicle('waterfront-service-route',{...a,y:map.elevation(a.x,a.z),
      yaw:Math.atan2(route[1].x-a.x,route[1].z-a.z)});
    physics.setRoute(car,route.slice(1),4.1);
    let arrived=false,visited=0,distance=0,previous=a,unsupported=0;
    for(let i=0;i<16200;i++){
      const p=car.body.translation();
      if(i%12===0){
        terrain.sync(p,origin,[]);
        visited++;
        distance+=Math.hypot(p.x-previous.x,p.z-previous.z);
        previous=p;
        if(!rigidVehicleFrame(car).wheels.some(w=>w.planted))unsupported++;
        assert.ok(map.legacyCovered(p.x,p.z)&&p.y>-.35,JSON.stringify(p));
      }
      physics.step();
      if(Math.hypot(p.x-goal.x,p.z-goal.z)<4.2){arrived=true;break;}
    }
    assert.ok(arrived&&distance>300&&unsupported/visited<.055,JSON.stringify({distance,arrived,position:car.body.translation(),unsupported,visited}));
    t.diagnostic(JSON.stringify({distance,unsupported,visited,end:car.body.translation()}));
    assert.ok(!map.open(...parkMonument));
  } finally { close(); }
});
