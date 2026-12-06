import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import Rapier from 'rapier-rigid';
import * as T from 'three';
import { makeObBridges } from '../../packages/render/ob-bridges';
import { clipRegionalTerrain, legacyGroundCover, regionalGroundCover } from '../../packages/render/terrain-coverage';
import { createCitySession, createDrivingGround } from '../../packages/simulation/city-session';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import type { PassengerNetwork } from '../../packages/simulation/passenger';
import { readRigidCheckpoint } from '../../packages/simulation/rigid-checkpoint';
import { initRigidPhysics, rigidVazProfiles } from '../../packages/simulation/rigid-world';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';
import { spawnWalker } from '../../packages/simulation/walk';
import { insideSurface, segmentDistance, StreetMap, type Point } from '../../packages/world/area';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { historicBridgeExcluded, obBridgeLength, obBridgeProbe, obBridgeSamples, obBridgeSection,
  obBridgeUnderside, obBridges, obDeckAt, obRoadBridges, waterfrontBridgeCrossings, type BridgeRoad } from '../../packages/world/ob-bridges';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { entranceRuns, streetMetroMouths } from '../../packages/world/metro-entrances';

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
      if(!b.ramp)assert.ok(b.piers.length>=6,b.id);
      counts.piers+=b.piers.length;
      const samples=obBridgeSamples(b,0,obBridgeLength(b),5);
      counts.samples+=samples.length;
      for(let i=1;i<samples.length;i++){
        const grade=Math.abs(samples[i].y-samples[i-1].y)/Math.max(.0001,samples[i].s-samples[i-1].s);
        if(!b.ramp)counts.maxGrade=Math.max(counts.maxGrade,grade);
        else if(!b.surfaceRange||samples[i-1].s>=b.surfaceRange[0]&&samples[i].s<=b.surfaceRange[1])
          assert.ok(grade<.13,JSON.stringify({id:b.id,s:samples[i].s,grade}));
      }
      if(b.lanes&&!b.ramp)assert.ok(obDeckAt(...[samples[12].x,samples[12].z] as Point)?.bridge===b);
      else if(!b.lanes)assert.equal(obDeckAt(samples[55].x,samples[55].z),undefined);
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
      let supportPeak: {progress:number; x:number; y:number; z:number; centre:number; support:number; wheels:boolean[]} | undefined;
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
          const surface=onBridge?obBridgeSection(bridge,probe.s).y:map.elevation(pos.x,pos.z);
            const supportError=Math.abs(car.position.y-profile.centerHeight-surface);
            if(supportError>maxSupportError) {
              maxSupportError=supportError;
              supportPeak={progress,...car.position,centre:surface,support:map.elevation(pos.x,pos.z),
                wheels:car.wheels.map(w=>w.planted)};
            }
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
        assert.ok(maxSupportError<.45,JSON.stringify({id:bridge.id,dir,maxSupportError,supportPeak}));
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

test('active railway and covered metro track floors continue through the approaches',async()=>{
  await initRigidPhysics();
  const {region,physics}=create(),scene=makeObBridges(new T.Texture());
  try{
    for(const id of ['transsib','metro'] as const){
      const bridge=obBridges.find(bridge=>bridge.id===id)!;
      const stations=[8,bridge.abutments[0]+5,bridge.abutments[1]-5,obBridgeLength(bridge)-8];
      if(id==='metro'){
        for(let s=27;s<=54;s+=3) stations.push(s);
        for(const index of [1,15]){
          const [x,z]=bridge.line[index],portal=obBridgeProbe(bridge,x,z);
          assert.ok(portal,'each tunnel headwall is on the shared track alignment');
          stations.push(portal.s-3,portal.s+3);
        }
      }
      const trackCenters=id==='transsib'?[0]:[-1.865,1.865];
      const floorMismatches:unknown[]=[];
      for(const s of stations){
        const p=obBridgeSection(bridge,s);
        await region.prepare([{x:p.x,z:p.z}]);
        physics.begin(p);physics.step(1/60);
        scene.update(p.x,p.y,p.z);scene.root.updateMatrixWorld(true);
        const group=scene.root.getObjectByName(bridge.name)!;
        const o=physics.report().origin;
        for(const c of trackCenters)for(const rail of [c-.76,c+.76]){
          const x=p.x+p.nx*rail,z=p.z+p.nz*rail;
          const clearance=id==='metro'?3.6:1;
          const native=physics.engine.world.castRay(new Rapier.Ray({x:x-o.x,y:p.y+clearance-o.y,z:z-o.z},
            {x:0,y:-1,z:0}),clearance+.5,true);
          if(!native||Math.abs(native.timeOfImpact-clearance)>=.10)
            floorMismatches.push({id,s,rail,x,z,y:p.y,aboveFloor:native&&clearance-native.timeOfImpact});
          const ray=new T.Raycaster(new T.Vector3(x,p.y+1,z),new T.Vector3(0,-1,0),0,1.5);
          const hits=ray.intersectObject(group,true);
          assert.ok(hits.some(h=>Math.abs(h.point.y-p.y-.20)<.10),JSON.stringify({id,s,rail}));
        }
      }
      assert.deepEqual(floorMismatches,[]);
    }
  } finally{physics.engine.dispose();}
});

test('the west metro portal clears the rendered ground inside the gallery and keeps the banks',async()=>{
  await initRigidPhysics();
  const {map,region,physics}=create();
  try{
    const bridge=obBridges.find(value=>value.id==='metro')!;
    const p=obBridgeSection(bridge,39);
    await region.prepare([p]);
    const tile=region.tileAt(p.x,p.z)!;
    const {vertices,indices}=clipRegionalTerrain(tile,map,regionalGroundCover(tile,legacyGroundCover(map)));
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setIndex(new T.BufferAttribute(indices,1));
    const material=new T.MeshBasicMaterial({side:T.DoubleSide});
    const terrain=new T.Mesh(geometry,material);
    terrain.position.set(tile.data.bounds.minX,0,tile.data.bounds.minZ);
    terrain.updateMatrixWorld();
    try{
      for(const offset of [-8,-2.625,0,2.625,8]){
        const x=p.x+p.nx*offset,z=p.z+p.nz*offset;
        const ray=new T.Raycaster(new T.Vector3(x,p.y+10,z),new T.Vector3(0,-1,0),0,20);
        const hit=ray.intersectObject(terrain)[0];
        if(Math.abs(offset)<5) assert.equal(hit,undefined);
        else assert.ok(hit&&Math.abs(hit.point.y-tile.terrain(x,z))<.04,JSON.stringify({offset,ground:hit?.point.y}));
      }
    }finally{geometry.dispose();material.dispose();}
  }finally{physics.engine.dispose();}
});

test('the active rail deck clears the locally rendered river through all river spans',async t=>{
  await initRigidPhysics();
  const {map,region,physics}=create();
  const rail=obBridges.find(bridge=>bridge.id==='transsib')!;
  const [start,end]=rail.abutments;
  const samples=obBridgeSamples(rail,start,end,12);
  const legacyWater=district.world.surfaces.filter(surface=>surface.kind==='water');
  try{
    await region.prepare(samples);
    let clearance=Infinity,undersideClearance=Infinity,wet=0,maxGrade=0;
    const profile=obBridgeSamples(rail,0,obBridgeLength(rail),1);
    for(let i=1;i<profile.length;i++){
      const a=profile[i-1],b=profile[i];
      maxGrade=Math.max(maxGrade,Math.abs(b.y-a.y)/(b.s-a.s));
    }
    for(const p of samples){
      const tile=region.tileAt(p.x,p.z);
      const legacy=map.legacyCovered(p.x,p.z)&&legacyWater.some(surface=>insideSurface(p.x,p.z,surface));
      const water=legacy?0:tile?.data.surfaces.some(surface=>surface.kind==='water'&&insideSurface(p.x,p.z,surface))
        ?tile.terrain(p.x,p.z):undefined;
      if(water!==undefined){
        wet++;
        clearance=Math.min(clearance,p.y-water);
        undersideClearance=Math.min(undersideClearance,p.y-obBridgeUnderside(rail,p.s)-water);
      }
    }
    assert.ok(wet>40&&clearance>5,JSON.stringify({wet,clearance}));
    assert.ok(undersideClearance>4.3&&maxGrade<=.018,JSON.stringify({undersideClearance,maxGrade}));
    t.diagnostic(JSON.stringify({wet,clearance,undersideClearance,maxGrade}));
  } finally{physics.engine.dispose();}
});

test('the western railway approach leaves the mapped lower track open in Rapier',async t=>{
  await initRigidPhysics();
  const {region,physics}=create();
  const rail=obBridges.find(bridge=>bridge.id==='transsib')!;
  const witness=obBridgeSection(rail,53);
  try{
    await region.prepare([witness]);
    const tile=region.tileAt(witness.x,witness.z)!;
    const road=tile.data.roads.find(road=>road.id.startsWith('way/339984002@'))!;
    assert.ok(road);
    let crossing:{x:number;z:number;distance:number;s:number}|undefined;
    for(let i=1;i<road.points.length;i++){
      const [a,b]=[road.points[i-1],road.points[i]];
      const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1]));
      for(let j=0;j<=n;j++){
        const x=a[0]+(b[0]-a[0])*j/n,z=a[1]+(b[1]-a[1])*j/n;
        const hit=obBridgeProbe(rail,x,z);
        if(hit&&hit.s<rail.abutments[0]&&(!crossing||hit.distance<crossing.distance)) crossing={x,z,...hit};
      }
    }
    assert.ok(crossing&&crossing.distance<.8);
    const {x,z,s}=crossing,y=tile.elevation(x,z);
    const lowerClearance=obBridgeSection(rail,s).y-obBridgeUnderside(rail,s)-y;
    let pierClearance=Infinity;
    for(const pier of rail.piers.filter(p=>p.s<rail.abutments[0])){
      const p=obBridgeSection(rail,pier.s);
      for(let i=1;i<road.points.length;i++)pierClearance=Math.min(pierClearance,
        segmentDistance(p.x,p.z,road.points[i-1],road.points[i]) - Math.hypot(pier.width,pier.depth)/2 - road.width/2);
    }
    physics.begin({x,y,z});physics.step(1/60);
    const o=physics.report().origin;
    const support=physics.engine.world.castRay(new Rapier.Ray({x:x-o.x,y:y+1-o.y,z:z-o.z},{x:0,y:-1,z:0}),2,true);
    assert.ok(lowerClearance>5&&pierClearance>.5&&support&&Math.abs(support.timeOfImpact-1)<.20,
      JSON.stringify({lowerClearance,pierClearance,support:support?.timeOfImpact}));
    t.diagnostic(JSON.stringify({lowerClearance,pierClearance,support:support.timeOfImpact}));
  }finally{physics.engine.dispose();}
});

for(const ramp of obBridges.filter(bridge=>bridge.ramp)){
  test(`native VAZ-2101 uses the directed ${ramp.id} connection`,async t=>{
    await initRigidPhysics();
    const {map,region,physics}=create();
    const total=obBridgeLength(ramp);
    const first=obBridgeSection(ramp,0);
    const second=obBridgeSection(ramp,1);
    const onRamp=ramp.id.endsWith('-on');
    const distanceBack=7;
    const x=first.x-first.nz*distanceBack,z=first.z+first.nx*distanceBack;
    const yaw=Math.atan2(second.x-first.x,second.z-first.z);
    const vehicleId='starter-car',nativeId='owned/'+vehicleId;
    const city=createCitySession({...district,streetMap:map},pocket,network,
      {id:vehicleId,position:[x,z],headingDeg:180-yaw*180/Math.PI},district.runtimeRoads??[],()=>physics);
    const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
    const walk={side:0,forward:0,turn:0,run:false};
    const actor=Object.assign(spawnWalker(map),{x,z,yaw,cameraYaw:yaw});
    const driving={x,z,yaw,model:0 as const,speed:0,vehicleId,occupied:true};
    try{
      await region.prepare([{x,z}]);
      const ready=city.prepare(createSnapshot({...save,...actor,driving}));
      assert.ok(ready,ramp.id);
      city.restore(ready,actor,traffic);
      let progress=-distanceBack,previous=-distanceBack,stalled=0,plant=0,sample=0;
      const end=total+4.5;
      let reloaded=false;
      for(let tick=0;tick<total*17+800;tick++){
        const car=physics.frame(nativeId),pos=car?.position??actor;
        const probe=obBridgeProbe(ramp,pos.x,pos.z,14);
        assert.ok(probe,JSON.stringify({ramp:ramp.id,progress,pos}));
        progress=probe.s;
        if(progress>previous+.45){previous=progress;stalled=0;}else stalled++;
        if(stalled===690){
          const body=physics.engine.vehicles.find(v=>v.id===nativeId)!.body,world=physics.engine.world;
          const contacts=[];
          for(let i=0;i<body.numColliders();i++){
            const collider=body.collider(i);
            world.contactPairsWith(collider,other=>{
              world.contactPair(collider,other,manifold=>{
                if(manifold.numSolverContacts())contacts.push({i,shape:other.shapeType(),at:other.translation(),normal:manifold.normal()});
              });
            });
          }
          t.diagnostic(JSON.stringify({origin:physics.report().origin,contacts,wheels:car?.wheels,drive:city.drivingTelemetry()}));
        }
        assert.ok(stalled<690,JSON.stringify({ramp:ramp.id,progress,pos,speed:car?.speed}));
        if(tick%120===0){
          region.update(pos.x,pos.z);
          await region.settled();
        }
        if(car&&tick%12===0&&progress>5&&progress<total-5){
          assert.ok(probe.distance<ramp.width/2-.38,JSON.stringify({ramp:ramp.id,progress,pos}));
          plant+=car.wheels.filter(wheel=>wheel.planted).length;
          sample+=4;
        }
        if(car&&!reloaded&&progress>total*.55){
          const restored=parseSave(exportSave(createSnapshot({...save,...actor,...city.saveCars()})));
          const prepared=city.prepare(restored,traffic);
          assert.ok(prepared,ramp.id+' checkpoint');
          city.restore(prepared,actor,traffic);
          reloaded=true;
        }
        if(progress>=end)break;
        const desired=progress+7,target=obBridgeSection(ramp,desired);
        const extension=desired-target.s;
        const tx=target.x+extension*target.nz,tz=target.z-extension*target.nx;
        const theta=Math.atan2(tx-pos.x,tz-pos.z)-(car?.yaw??yaw);
        const steer=-Math.max(-1,Math.min(1,1.45*Math.atan2(Math.sin(theta),Math.cos(theta))));
        const speed=car?.speed??0,limit=onRamp?7.4:6.8;
        city.tick(actor,walk,{steer,throttle:speed<limit?.91:0,brake:speed>limit+.95?.23:0},1/60,traffic);
      }
      assert.ok(progress>=end-.1,JSON.stringify({ramp:ramp.id,progress,end}));
      assert.ok(reloaded);
      assert.ok(plant>sample*.94,JSON.stringify({ramp:ramp.id,plant,sample}));
      t.diagnostic(JSON.stringify({ramp:ramp.id,distance:progress+distanceBack,plant,sample,reloaded}));
    } finally { physics.engine.dispose(); }
  });
}

for(const id of ['krasny-6','garina-4']){
  test(`a native VAZ cannot enter the ${id} pedestrian stair from the street`,async t=>{
    await initRigidPhysics();
    const {map,region,physics}=create();
    const site=streetMetroMouths.find(mouth=>mouth.id===id)!;
    const [run]=entranceRuns(site);
    const start=6;
    const x=run.a[0]-run.tx*start,z=run.a[1]-run.tz*start,yaw=Math.atan2(run.tx,run.tz);
    const vehicleId='starter-car',nativeId='owned/'+vehicleId;
    const city=createCitySession({...district,streetMap:map},pocket,network,
      {id:vehicleId,position:[x,z],headingDeg:180-yaw*180/Math.PI},district.runtimeRoads??[],()=>physics);
    const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
    const walk={side:0,forward:0,turn:0,run:false};
    const actor=Object.assign(spawnWalker(map),{x,z,yaw,cameraYaw:yaw});
    const driving={x,z,yaw,model:0 as const,speed:0,vehicleId,occupied:true};
    try{
      await region.prepare([{x,z}]);
      const ready=city.prepare(createSnapshot({...save,...actor,driving}));
      assert.ok(ready,id);
      city.restore(ready,actor,traffic);
      let maxSpeed=0,maxForward=-Infinity,minHeight=Infinity;
      for(let tick=0;tick<280;tick++){
        city.tick(actor,walk,{throttle:tick>20?.51:0,steer:0,brake:0},1/60,traffic);
        const car=physics.frame(nativeId)!;
        maxSpeed=Math.max(maxSpeed,car.speed);
        maxForward=Math.max(maxForward,(car.position.x-run.a[0])*run.tx+(car.position.z-run.a[1])*run.tz);
        minHeight=Math.min(minHeight,car.position.y);
      }
      assert.ok(maxSpeed>2&&maxForward>-3.4&&maxForward<.35&&minHeight>.22,
        JSON.stringify({id,maxSpeed,maxForward,minHeight}));
      t.diagnostic(JSON.stringify({id,maxSpeed,maxForward,minHeight}));
    } finally{physics.engine.dispose();}
  });
}

for(const {direction,from,to} of [
  {direction:'southbound',from:[1105.98,2294.39] as const,to:[1153.71,2324.99] as const},
  {direction:'northbound',from:[1195.92,2338.67] as const,to:[1108.01,2280.28] as const},
])test(`the ordinary driver travels ${direction} underneath the real Bolshevistskaya crossing`,async t=>{
  await initRigidPhysics();
  const {map,region,physics}=create();
  const length=Math.hypot(to[0]-from[0],to[1]-from[1]);
  const dx=(to[0]-from[0])/length,dz=(to[1]-from[1])/length;
  const [x,z]=from,yaw=Math.atan2(dx,dz),vehicleId='starter-car',nativeId='owned/'+vehicleId;
  const city=createCitySession({...district,streetMap:map},pocket,network,
    {id:vehicleId,position:[x,z],headingDeg:180-yaw*180/Math.PI},district.runtimeRoads??[],()=>physics);
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  const walk={side:0,forward:0,turn:0,run:false};
  const actor=Object.assign(spawnWalker(map),{x,z,yaw,cameraYaw:yaw});
  try{
    await region.prepare([{x,z},{x:to[0],z:to[1]}]);
    const ready=city.prepare(createSnapshot({...save,...actor,driving:{x,z,yaw,model:0,speed:0,vehicleId,occupied:true}}));
    assert.ok(ready);city.restore(ready,actor,traffic);
    let progress=0,minHeight=Infinity,maxHeight=-Infinity;
    for(let i=0;i<Math.ceil(length*10+360)&&progress<length-.38;i++){
      const car=physics.frame(nativeId);
      if(car){
        progress=(car.position.x-x)*dx+(car.position.z-z)*dz;
        minHeight=Math.min(minHeight,car.position.y);
        maxHeight=Math.max(maxHeight,car.position.y);
      }
      city.tick(actor,walk,{steer:0,throttle:(car?.speed??0)<9?.56:0,brake:0},1/60,traffic);
    }
    assert.ok(progress>=length-.38&&minHeight>.32&&maxHeight<.95,JSON.stringify({progress,length,minHeight,maxHeight}));
    t.diagnostic(JSON.stringify({progress,minHeight,maxHeight}));
  } finally {physics.engine.dispose();}
});

test('a person can walk through the Krasny Prospekt 66 doors and use the normal metro action',async t=>{
  await initRigidPhysics();
  const {map,region,physics}=create();
  const site=streetMetroMouths.find(mouth=>mouth.id==='krasny-6')!;
  const [run]=entranceRuns(site);
  const x=run.a[0]-run.tx*1.9,z=run.a[1]-run.tz*1.9,yaw=Math.atan2(run.tx,run.tz);
  const city=createCitySession({...district,streetMap:map},pocket,network,
    {id:'starter-car',position:[51,25],headingDeg:180},district.runtimeRoads??[],()=>physics);
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  const actor=Object.assign(spawnWalker(map),{x,z,yaw,cameraYaw:yaw});
  try{
    await region.prepare([{x,z}]);
    const ready=city.prepare(createSnapshot({...save,...actor}));
    assert.ok(ready);city.restore(ready,actor,traffic);
    let result:string='none',minimum=Infinity,progress=0;
    for(let tick=0;tick<1100&&result==='none';tick++){
      city.tick(actor,{side:0,forward:1,turn:0,run:false},{steer:0,throttle:0,brake:0},1/60,traffic);
      minimum=Math.min(minimum,actor.rigidFeet??0);
      progress=(actor.x-run.a[0])*run.tx+(actor.z-run.a[1])*run.tz;
      if(progress>run.length-1.65)result=city.interact(actor,traffic);
    }
    assert.equal(result,'enter-metro',JSON.stringify({result,minimum,progress}));
    assert.ok(minimum<-1.8);
    t.diagnostic(JSON.stringify({progress,minimum}));
  } finally{physics.engine.dispose();}
});

const oktyabrsky=obRoadBridges.find(bridge=>bridge.id==='oktyabrsky')!;
const approachPoint=(s:number,offset:number):Point=>{
  const point=obBridgeSection(oktyabrsky,s);
  return [point.x+point.nx*offset,point.z+point.nz*offset];
};
const leftOutbound:Point[]=[approachPoint(13,-4.8),[0,3602.86],[-171.56,3811.40],[-222.98,3875.14],[-243.34,3907.04]];
const leftFork:Point[]=[[-258.25,3920.35],[-286,3940.16]];
const leftInbound:Point[]=[[-282.15,4049.7],[-267.32,3994.76],[-257.76,3967.97],[-228.49,3912.91],[-210.44,3882.95],
  [-161.24,3819.56],[0,3619.28],approachPoint(36,4.8)];
const leftConnections:Record<string,Point[]>={
  'bridge to Nemirovicha-Danchenko':[...leftOutbound,[-270.67,3965.16],[-281,3992.46],[-297.12,4054.05],[-300.95,4079.95]],
  'bridge to Bluchera':[...leftOutbound,...leftFork,[-315.77,3950.86],[-333.70,3955.77],[-355.96,3962.30],[-400.49,3966.65],[-439,3973.2]],
  'bridge to Marksa':[...leftOutbound,...leftFork,[-324.49,3963.88],[-343.27,3973.50],[-351.90,3980.36],[-358.89,3988.94],
    [-364.63,4000.31],[-367.22,4013.97],[-369.51,4027.54],[-376.08,4050.03],[-384.91,4068.50],[-401.75,4092.73]],
  'Nemirovicha-Danchenko to bridge':[[-287.09,4096],[-286.45,4081.52],...leftInbound],
  'Marksa to bridge through the square':[[-401.75,4092.73],[-388.72,4083.06],[-383.27,4079.19],[-363.32,4066.48],
    [-355.45,4062.64],[-336.79,4059.11],[-330.27,4059.54],[-297.12,4054.05],...leftInbound],
  'Bluchera to bridge through the square':[[-446.08,3990.34],[-423.17,3988.14],[-412.95,3989.22],[-405.00,3991.29],
    [-395.53,3995.62],[-387.73,4002.34],[-381.27,4010.48],[-375.04,4020.75],[-369.51,4027.54],
    [-363.08,4038.24],[-358.08,4045.02],[-348.32,4052.94],[-336.79,4059.11],[-330.27,4059.54],
    [-297.12,4054.05],...leftInbound],
};
for(const [name,points] of Object.entries(leftConnections))test(`native left-bank connection ${name}`,async t=>{
  await initRigidPhysics();
  const {map,region,physics}=create();
  const [start,next]=points,[x,z]=start;
  const yaw=Math.atan2(next[0]-x,next[1]-z),vehicleId='starter-car',nativeId='owned/'+vehicleId;
  const city=createCitySession({...district,streetMap:map},pocket,network,
    {id:vehicleId,position:start,headingDeg:180-yaw*180/Math.PI},district.runtimeRoads??[],()=>physics);
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  const actor=Object.assign(spawnWalker(map),{x,z,yaw,cameraYaw:yaw});
  let distance=0;
  const legs=points.slice(1).map((b,i)=>{
    const a=points[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),s=distance;
    distance+=length;
    return {a,dx,dz,length,s};
  });
  const clamp=(n:number)=>Math.max(0,Math.min(1,n));
  try{
    await region.prepare(points.map(([x,z])=>({x,z})));
    const ready=city.prepare(createSnapshot({...save,...actor,driving:{x,z,yaw,model:0,speed:0,vehicleId,occupied:true}}));
    assert.ok(ready);city.restore(ready,actor,traffic);
    let progress=0,max=0,stall=0,plant=0,count=0,maxError=0;
    for(let i=0;i<distance*17+930&&progress<distance-1;i++){
      const car=physics.frame(nativeId),pos=car?.position??actor;
      let closest=Infinity;
      for(const leg of legs){
        const u=clamp(((pos.x-leg.a[0])*leg.dx+(pos.z-leg.a[1])*leg.dz)/leg.length**2);
        const d=Math.hypot(pos.x-leg.a[0]-leg.dx*u,pos.z-leg.a[1]-leg.dz*u);
        if(d<closest){closest=d;progress=leg.s+u*leg.length;}
      }
      if(progress>max+.5){max=progress;stall=0;}else stall++;
      assert.ok(stall<600,JSON.stringify({name,progress,closest,pos,speed:car?.speed}));
      if(i%120===0){region.update(pos.x,pos.z);await region.settled();}
      if(car&&i%12===0){plant+=car.wheels.filter(w=>w.planted).length;count+=4;maxError=Math.max(maxError,closest);}
      const aim=Math.min(distance,progress+7.5),leg=legs.find(segment=>segment.s+segment.length>=aim)??legs.at(-1)!;
      const u=clamp((aim-leg.s)/leg.length),tx=leg.a[0]+leg.dx*u,tz=leg.a[1]+leg.dz*u;
      const theta=Math.atan2(tx-pos.x,tz-pos.z)-(car?.yaw??yaw);
      const steer=-Math.max(-1,Math.min(1,1.55*Math.atan2(Math.sin(theta),Math.cos(theta))));
      const speed=car?.speed??0;
      city.tick(actor,{side:0,forward:0,turn:0,run:false},{steer,throttle:speed<9?.68:0,brake:speed>11?.24:0},1/60,traffic);
    }
    assert.ok(progress>=distance-1.1&&maxError<3.1&&plant>count*.92,JSON.stringify({name,progress,distance,maxError,plant,count}));
    t.diagnostic(JSON.stringify({name,progress,maxError,plant,count}));
  } finally{physics.engine.dispose();}
});
