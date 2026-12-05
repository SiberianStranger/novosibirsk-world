import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import Rapier from 'rapier-rigid';
import * as T from 'three';
import { makeObBridges } from '../../packages/render/ob-bridges';
import { createCitySession, createDrivingGround } from '../../packages/simulation/city-session';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import type { PassengerNetwork } from '../../packages/simulation/passenger';
import { readRigidCheckpoint } from '../../packages/simulation/rigid-checkpoint';
import { initRigidPhysics, rigidVazProfiles } from '../../packages/simulation/rigid-world';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';
import { spawnWalker } from '../../packages/simulation/walk';
import { StreetMap, type Point } from '../../packages/world/area';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { historicBridgeExcluded, obBridgeLength, obBridgeProbe, obBridgeSamples, obBridgeSection,
  obBridgeUnderside, obBridges, obDeckAt, obRoadBridges, waterfrontBridgeCrossings, type BridgeRoad } from '../../packages/world/ob-bridges';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';

const base=new URL('https://bridge-test.invalid/world/');
const fetchLocal:typeof fetch=async input=>new Response(await readFile('apps/web/public'+new URL(input instanceof Request?input.url:input).pathname));
const district=await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:fetchLocal});
const manifest=JSON.parse(readFileSync('apps/web/public/world/region/manifest.json','utf8')) as RegionalManifest;
const save=parseSave(readFileSync('tests/fixtures/p1.nsk-save.json','utf8'));
const network=JSON.parse(readFileSync('apps/web/public/world/p3/transit.json','utf8')) as PassengerNetwork;
const pocket=new StreetMap(JSON.parse(readFileSync('apps/web/public/world/p3/metro-krasnyi-6.json','utf8')));
const idle={throttle:0,steer:0,brake:1};

const create=()=>{
  const map=new StreetMap(district.world);
  const region=new RegionalWorld(manifest,new URL('region/manifest.json',base),map,fetchLocal);
  map.regional=region;
  const ground=createDrivingGround(map,district.runtimeRoads??[]);
  const physics=new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt);
  return {map,region,physics};
};

function track(bridge:BridgeRoad,s:number,dir:number) {
  const offset=dir*(bridge.carriageway+(bridge.median??0))/4;
  const p=obBridgeSection(bridge,s);
  const extension=s-p.s;
  return { x:p.x+p.nx*offset+p.nz*extension,z:p.z+p.nz*offset-p.nx*extension };
}

test('bridge design uses one surveyed carriageway profile, vertical clearance and historic road ownership',async t=>{
  await initRigidPhysics();
  const {map,region,physics}=create();
  try {
    const counts={piers:0,samples:0,maxGrade:0,closestUnderside:Infinity};
    for(const b of obBridges) {
      assert.ok(b.piers.length>=6,b.id);
      counts.piers+=b.piers.length;
      const samples=obBridgeSamples(b,0,obBridgeLength(b),5);
      counts.samples+=samples.length;
      for(let i=1;i<samples.length;i++)counts.maxGrade=Math.max(counts.maxGrade,
        Math.abs(samples[i].y-samples[i-1].y)/Math.max(.0001,samples[i].s-samples[i-1].s));
      if(b.lanes)assert.ok(obDeckAt(...[samples[12].x,samples[12].z] as Point)?.bridge===b);
      else assert.equal(obDeckAt(samples[55].x,samples[55].z),undefined);
    }
    assert.ok(counts.maxGrade<.112,JSON.stringify(counts));
    for(const {point,feet} of waterfrontBridgeCrossings) {
      const [x,z]=point,deck=obDeckAt(x,z)!;
      assert.equal(deck?.bridge.id,'oktyabrsky');
      const low=deck.section.y-obBridgeUnderside(deck.bridge,deck.section.s);
      counts.closestUnderside=Math.min(counts.closestUnderside,low-feet);
      assert.ok(low-feet>=5,JSON.stringify({point,feet,low}));
      assert.ok(map.supportElevation(x,z,feet+.04)<feet+.25);
      assert.ok(!map.cameraOpen(x,deck.section.y-.65,z,.16));
    }

    const at={x:-205.5,z:2663.6};
    await region.prepare([at]);
    const oldTile=region.tileAt(at.x,at.z)!;
    assert.ok(!oldTile.data.roads.some(way=>historicBridgeExcluded(way.id)));
    assert.ok(!map.drivingOpen(at.x,at.z,.8),'the modern river crossing stays closed');
    await region.prepare([{x:-2856,z:3235}]);
    assert.ok(region.tileAt(-2856,3235)?.data.roads.some(w=>w.name==='Станционная улица'),
      'pre-existing Stationnaya Street remains in the same regional road inventory');
    t.diagnostic(JSON.stringify(counts));
  } finally { physics.engine.dispose(); }
});

test('near and far bridge surfaces both carry the same span shape in the game renderer',()=>{
  const bridges=makeObBridges(new T.Texture());
  const shots=obRoadBridges.map(bridge=>{
    const p=obBridgeSection(bridge,(bridge.abutments[0]+bridge.abutments[1])/2);
    const ray=(altitude:number)=>{
      bridges.update(p.x,altitude,p.z);
      bridges.root.updateMatrixWorld(true);
      const camera=new T.Raycaster(new T.Vector3(p.x+2*p.nx,p.y+20,p.z+2*p.nz),new T.Vector3(0,-1,0));
      return camera.intersectObject(bridges.root,true).filter(hit=>{
        let node:T.Object3D|null=hit.object;
        while(node){if(!node.visible)return false;node=node.parent;}
        return true;
      });
    };
    const near=ray(8),far=ray(340);
    assert.ok(near.length&&far.length);
    assert.ok(Math.abs(near[0].point.y-p.y)<.13,bridge.id);
    assert.ok(Math.abs(near[0].point.y-far[0].point.y)<.05,bridge.id);
    return {id:bridge.id,near:near[0].point.y,far:far[0].point.y};
  });
  assert.equal(shots.length,3);
  let meshes=0,dynamicLights=0,triangles=0;
  bridges.root.traverse(o=>{
    if(o instanceof T.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}
    if(o instanceof T.Light)dynamicLights++;
  });
  assert.ok(meshes<390&&triangles<125000,JSON.stringify({meshes,triangles,dynamicLights}));
  assert.equal(dynamicLights,0);
});

for(const bridge of obRoadBridges)for(const dir of [1,-1]) {
  test(`native complete VAZ-2101 ${bridge.id} crossing ${dir===1?'toward right bank':'toward left bank'}`,async t=>{
    await initRigidPhysics();
    const {map,region,physics}=create();
    const total=obBridgeLength(bridge),start=dir===1?-11:total+11,end=dir===1?total+11:-11;
    const p=track(bridge,start,dir),ahead=track(bridge,start+dir,dir);
    const seed={...p,yaw:Math.atan2(ahead.x-p.x,ahead.z-p.z),speed:0,model:0 as const,vehicleId:'starter-car'};
    const nativeId='owned/'+seed.vehicleId, profile=rigidVazProfiles[seed.model];
    const city=createCitySession({...district,streetMap:map},pocket,network,
      {id:seed.vehicleId,position:[seed.x,seed.z],headingDeg:180-seed.yaw*180/Math.PI},district.runtimeRoads??[],()=>physics);
    const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
    const walk={side:0,forward:0,turn:0,run:false};
    const actor=Object.assign(spawnWalker(map),{x:seed.x,z:seed.z,yaw:seed.yaw,cameraYaw:seed.yaw});
    const initial=createSnapshot({...save,...actor,driving:{...seed,occupied:true}});
    region.update(seed.x,seed.z);await region.settled();
    const ready=city.prepare(initial);
    assert.ok(ready,'the production driver save can start on the ordinary approach road');
    city.restore(ready,actor,traffic);
    const tiles=new Set<string>(),maxFrames=240+Math.ceil(total*11);
    const gears=new Set<number>();
    let nextUpdate=0,progress=0,best=0,stalled=0,maxLaneError=0,maxSupportError=0,planted=0,steadySamples=0,saved=false;
    let mass=0,peakPropulsion=0;
    const lane=dir*(bridge.carriageway+(bridge.median??0))/4;
    try {
      for(let tick=0;tick<maxFrames;tick++) {
        const car=physics.frame(nativeId),pos=car?.position??actor;
        let resumed=false;
        const probe=obBridgeProbe(bridge,pos.x,pos.z,36);
        assert.ok(probe,JSON.stringify({id:bridge.id,dir,pos,progress}));
        progress=(probe.s-start)*dir;
        const lateral=Math.abs(probe.lateral-lane);
        assert.ok(lateral<3.2,JSON.stringify({id:bridge.id,dir,progress,lateral,pos}));
        maxLaneError=Math.max(maxLaneError,lateral);
        if(progress>best+.75){best=progress;stalled=0;}else stalled++;
        assert.ok(stalled<510,JSON.stringify({id:bridge.id,dir,progress,pos,speed:car?.speed}));
        if(progress>=nextUpdate) {
          region.update(pos.x,pos.z);await region.settled();
          if(region.tileAt(pos.x,pos.z))tiles.add(region.tileAt(pos.x,pos.z)!.id);
          nextUpdate=progress+30;
        }
        if(car&&tick>90&&tick%12===0) {
          const onBridge=probe.s>=0&&probe.s<=total;
          const surface=onBridge?obBridgeSection(bridge,probe.s).y:map.terrainElevation(pos.x,pos.z);
          maxSupportError=Math.max(maxSupportError,Math.abs(car.position.y-profile.centerHeight-surface));
          planted+=car.wheels.filter(w=>w.planted).length;
          steadySamples++;
          assert.ok(car.position.y>surface+.19,JSON.stringify({id:bridge.id,dir,progress,pos,surface}));
        }
        if(car&&!saved&&progress>Math.abs(end-start)*.52) {
          const checkpoint=city.saveCars();
          const exported=createSnapshot({...save,...actor,...checkpoint});
          const restored=parseSave(exportSave(exported));
          assert.equal(restored.driving?.model,0);
          assert.ok(checkpoint.driving.rigid && checkpoint.driving.dynamics);
          assert.deepEqual(restored.driving.rigid,readRigidCheckpoint(checkpoint.driving.rigid));
          assert.deepEqual(restored.driving.dynamics,checkpoint.driving.dynamics);
          const prepared=city.prepare(restored,traffic);
          assert.ok(prepared,'the production city can restore the moving VAZ on the bridge');
          city.restore(prepared,actor,traffic);
          assert.ok(!physics.hasVehicle(nativeId),'real city load clears the old native chassis');
          const physical=checkpoint.driving.rigid;
          const onDeck=map.supportElevation(car.position.x,car.position.z,physical.y-profile.centerHeight+.23);
          assert.ok(Math.abs(onDeck-obBridgeSection(bridge,probe.s).y)<.08);
          saved=resumed=true;
        }
        if((probe.s-end)*dir>=0)break;
        const target=track(bridge,probe.s+dir*12,dir);
        const yaw=car?.yaw??seed.yaw,angle=Math.atan2(target.x-pos.x,target.z-pos.z)-yaw;
        const steer=Math.max(-1,Math.min(1,1.48*Math.atan2(Math.sin(angle),Math.cos(angle))));
        const drive=tick<40?idle:{steer:-steer,throttle:(car?.speed??0)<13 ? .68 : 0,brake:0};
        city.tick(actor,walk,drive,1/60,traffic);
        if(tick%12===0||resumed){
          const native=physics.engine.vehicles.find(vehicle=>vehicle.id===nativeId);
          assert.ok(native&&native.profile.model===0&&native.driverLoaded);
          mass=native.body.mass();
          assert.ok(Math.abs(mass-native.profile.mass)<.05 && mass>profile.mass);
          peakPropulsion=Math.max(peakPropulsion,native.propulsion??0);
          gears.add(city.drivingTelemetry().gear);
        }
        if(resumed&&car){
          const next=physics.frame(nativeId);
          assert.ok(next);
          assert.ok(Math.hypot(next.position.x-car.position.x,next.position.z-car.position.z)<.32);
          assert.ok(Math.abs(next.position.y-car.position.y)<.13&&Math.abs(next.speed-car.speed)<.38);
        }
      }
      assert.ok(progress>=Math.abs(end-start)-.1,JSON.stringify({id:bridge.id,dir,progress,total}));
      assert.ok(saved&&region.metrics.failures===0);
      assert.ok(peakPropulsion>0&&gears.has(1)&&[...gears].some(gear=>gear>=2),
        JSON.stringify({id:bridge.id,dir,gears:[...gears],peakPropulsion}));
      assert.ok(planted/Math.max(1,steadySamples*4)>.97,JSON.stringify({id:bridge.id,dir,planted,steadySamples,maxSupportError}));
      assert.ok(maxSupportError<.45,JSON.stringify({id:bridge.id,dir,maxSupportError}));
      t.diagnostic(JSON.stringify({id:bridge.id,dir,model:0,mass,gears:[...gears],peakPropulsion,
        travelledM:progress,maxLaneError,maxSupportError,planted,steadySamples,tiles:[...tiles]}));
    } finally { physics.engine.dispose(); }
  });
}

test('physical rays distinguish a deck over water from the much lower water and from the overhanging structure',async()=>{
  await initRigidPhysics();
  const {region,physics}=create();
  try{
    const brug=obRoadBridges.find(b=>b.id==='bugrinsky')!;
    const p=obBridgeSection(brug,brug.arch![0]+166);
    await region.prepare([{x:p.x,z:p.z}]);
    physics.begin(p);
    physics.step(1/60);
    const origin=physics.report().origin;
    function cast(x:number,y:number,z:number){
      return physics.engine.world.castRay(new Rapier.Ray({x:x-origin.x,y:y-origin.y,z:z-origin.z},{x:0,y:-1,z:0}),100,true);
    }
    const y=p.y+7,x=p.x+p.nx*6,z=p.z+p.nz*6;
    assert.ok(Math.abs(cast(x,y,z)!.timeOfImpact-7)<.09);
    const adjacent=cast(p.x+p.nx*45,y,p.z+p.nz*45);
    assert.ok(!adjacent||adjacent.timeOfImpact>17);
    const below=cast(x,p.y-9,z);
    assert.ok(!below||below.timeOfImpact>8);
    const outward=new Rapier.Ray({x:x-origin.x,y:p.y+.70-origin.y,z:z-origin.z},{x:p.nx,y:0,z:p.nz});
    const rail=physics.engine.world.castRay(outward,25,true);
    assert.ok(rail&&Math.abs(rail.timeOfImpact-(brug.width/2-.14-6))<.12,
      'the outer railing blocks horizontal movement above the sidewalk');
  } finally { physics.engine.dispose(); }
});
