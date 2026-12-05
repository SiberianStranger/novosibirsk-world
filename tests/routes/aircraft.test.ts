import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { StreetMap, type Square } from '../../packages/world/area';
import { cityAirspace } from '../../packages/world/airspace';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { aircraftDoor, clearAircraft, helicopter, mi2, neutralFlight, operaApron, parkedMi2, type FlightInput } from '../../packages/simulation/aircraft';
import { createSnapshot, parseSave } from '../../packages/simulation/save';
import { spawnWalker } from '../../packages/simulation/walk';
import { makeMi2, parkedMi2CameraOpen } from '../../packages/render/mi2';
import { createChaseCamera } from '../../packages/render/chase-camera';
import { Box3 } from 'three';

const map = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8')) as Square);
const space = cityAirspace(map);
const floor = map.elevation(operaApron.x,operaApron.z);
test('Mi-2 clears the Opera footprint and flies a return circuit on its own dynamics', () => {
  const s=parkedMi2(floor), flight=helicopter(s,space);
  assert.ok(space.ready(s.x,s.z,9) && space.landable(s.x,s.z,1.7) && clearAircraft(space,s,s.x,s.y,s.z));
  const door=aircraftDoor(s);
  assert.ok(flight.nearDoor(door.x,door.z));
  assert.ok(!flight.nearDoor(s.x+20,s.z));
  const run=(seconds:number,input:Partial<FlightInput>={})=>{
    for(let i=0;i<seconds*60;i++)flight.step(1/60,{...neutralFlight,...input});
  };
  s.occupied=true;
  run(3,{collective:1}); assert.equal(s.y,floor);
  flight.toggleEngine();run(4.5);assert.equal(s.rpm,1);
  run(9,{collective:1});run(3);assert.ok(s.y-floor>63);
  assert.ok(!s.grounded && s.occupied);
  run(3,{cyclicForward:1});run(16);
  assert.ok(Math.hypot(s.x-operaApron.x,s.z-operaApron.z)>17);
  const save=createSnapshot({...spawnWalker(map),x:s.x,z:s.z,yaw:s.yaw,aircraft:s,locale:'en',worldRelease:'aircraft-test'});
  assert.deepEqual(parseSave(JSON.stringify(save)).aircraft,{...s});
  run(178/60,{cyclicForward:-1});run(16);
  assert.ok(Math.hypot(s.x-operaApron.x,s.z-operaApron.z)<1.2,JSON.stringify(s));
  run(1,{pedals:-1});assert.ok(s.yaw>.8,JSON.stringify(s));
  run(20,{collective:-1});
  assert.ok(s.grounded && flight.exit(()=>true));
  assert.equal(s.running,false);
  assert.equal(s.occupied,false);
  const opera=map.data.buildings.find(b=>b.id==='way/25642973')!;
  const [x,z]=opera.rings[0][0];
  assert.ok(space.blocked(x,z,2,1) && !space.blocked(x,z,200,1));
});
test('aircraft component geometry uses the documented rotor diameter and three draw calls', () => {
  const model=makeMi2();
  const [shell,rotor,tail]=model.root.children;
  assert.equal(model.root.children.length,3);
  assert.ok(Math.abs(new Box3().setFromObject(shell).max.z-new Box3().setFromObject(shell).min.z-mi2.length)<.001);
  const attr=(rotor as import('three').Mesh).geometry.getAttribute('position');
  let radius=0;
  for(let i=0;i<attr.count;i++)radius=Math.max(radius,Math.hypot(attr.getX(i),attr.getZ(i)));
  assert.ok(Math.abs(radius-mi2.rotorRadius)<.004);
  const s=parkedMi2(floor);s.rpm=1;model.update(s,1/60);
  assert.ok(rotor.rotation.y>0 && tail.rotation.x>rotor.rotation.y);
});

test('the ordinary rooftop orbit stays outside the Mi-2 with its look target in the cabin', () => {
  const s={...parkedMi2(9.77),x:340.57,z:-13.01,yaw:-.16};
  const {x,z}=aircraftDoor(s);
  const cameraYaw=Math.atan2(s.x-x,s.z-z);
  const pose={x,z,cameraYaw,cameraPitch:.18,cameraDistance:4.1};
  const open=(x:number,z:number,radius:number,y:number)=>parkedMi2CameraOpen(s,x,y,z,radius);
  const camera=createChaseCamera();
  const shot=camera.step({pose,elevation:s.y,airborne:0},1/60,open);
  assert.equal(parkedMi2CameraOpen(s,...shot.target,.24),false);
  assert.ok(parkedMi2CameraOpen(s,...shot.eye,.24));
  assert.ok(shot.eye[1]>s.y+1 && Math.hypot(shot.eye[0]-s.x,shot.eye[2]-s.z)>Math.hypot(x-s.x,z-s.z)+.5);
  const reverseOrbit=camera.step({pose:{...pose,cameraYaw:cameraYaw+Math.PI},elevation:s.y,airborne:0},1/60,open);
  assert.ok(parkedMi2CameraOpen(s,...reverseOrbit.eye,.24));
});

test('touchdown waits for collision data across the rotor footprint', () => {
  let availableRadius=2;
  const s=parkedMi2(2);
  Object.assign(s,{grounded:false,occupied:true,running:true,rpm:1});
  const flight=helicopter(s,{floor:()=>0,ready:(_x,_z,r)=>r<=availableRadius,blocked:()=>false,landable:()=>true});
  const lower=()=>{for(let i=0;i<120;i++)flight.step(1/60,{...neutralFlight,collective:-1});};
  lower();
  assert.ok(!s.grounded && flight.landingBlocked && s.y>=1);
  availableRadius=12;
  lower();
  assert.ok(s.grounded && !flight.landingBlocked);
});

test('Mi-2 flies 3.1 km out of the detailed district and returns to the Opera apron', async () => {
  const base = new URL('https://game.test/world/');
  const assets: typeof fetch = async input => {
    const url=new URL(input instanceof Request ? input.url : input);
    return new Response(await readFile('apps/web/public'+url.pathname));
  };
  const district = await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:assets});
  const streets = district.streetMap;
  const regionUrl = new URL('region/manifest.json',base);
  const manifest = await (await assets(regionUrl)).json() as RegionalManifest;
  const region = new RegionalWorld(manifest,regionUrl,streets,assets);
  streets.regional=region;
  const space = cityAirspace(streets);
  const s = parkedMi2(space.floor(operaApron.x,operaApron.z));
  // Allow a pilot to miss the centre of the asphalt patch before turning to land.
  for(const dx of [-4,0,4]) for(const dz of [-4,0,4]) for(let heading=0;heading<8;heading++) {
    assert.ok(clearAircraft(space,s,s.x+dx,s.y,s.z+dz,heading*Math.PI/4),'rotor clearance around the apron centre');
    assert.ok(space.landable(s.x+dx,s.z+dz,1.7));
  }
  const air = helicopter(s,space);
  s.occupied=true;
  air.toggleEngine();
  let tick=0, exitedDistrict=false;
  async function advance(flight:Partial<FlightInput>, stop:()=>boolean, seconds:number) {
    const end=tick+seconds*60;
    while(!stop() && tick<end) {
      if(tick%12===0) {
        region.update(s.x,s.z);
        await region.settled();
      }
      air.step(1/60,{...neutralFlight,...flight});
      tick++;
      exitedDistrict ||= !streets.legacyCovered(s.x,s.z);
    }
    assert.ok(stop(),'flight leg exceeded its time limit '+JSON.stringify({flight,s}));
  }
  await advance({collective:1},()=>s.y>138,25);
  await advance({pedals:1},()=>s.yaw<=-Math.PI/2+.24,3);
  await advance({},()=>Math.abs(s.yaw+Math.PI/2)<.009,3);
  await advance({cyclicForward:1},()=>s.x<operaApron.x-3100,105);
  assert.ok(exitedDistrict && region.metrics.fetched>0);
  const hovering = () => Math.hypot(s.velocityX,s.velocityZ)<.04;
  await advance({},hovering,18);
  await advance({cyclicForward:-1},()=>s.x>=operaApron.x-119.4,105);
  await advance({},hovering,18);
  await advance({collective:-1},()=>s.grounded,38);
  assert.ok(air.exit(()=>true) && Math.hypot(s.x-operaApron.x,s.z-operaApron.z)<3,JSON.stringify(s));
  assert.equal(region.metrics.failures,0);
});

import { createCitySession } from '../../packages/simulation/city-session';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { initRigidPhysics, zeroDrive } from '../../packages/simulation/rigid-world';
import { pilotControls } from '../../apps/web/src/flight-controls';
import { flightCamera } from '../../packages/render/flight-camera';

test('cyclic loads the wheels, skids on contact, then banks and turns under a free orbit',()=>{
  const s=parkedMi2(0),air=helicopter(s,{ready:()=>true,blocked:()=>false,landable:()=>true,floor:()=>0});
  s.occupied=true;air.toggleEngine();
  const run=(ticks:number,f:Partial<FlightInput>)=>{while(ticks--)air.step(1/60,{...neutralFlight,...f});};
  run(270,{});run(180,{cyclicForward:1});
  assert.ok(s.grounded && s.pitch>.1 && s.velocityZ>2,JSON.stringify(s));
  run(400,{collective:1});run(160,{cyclicForward:1});
  const camera=flightCamera(),p=spawnWalker(map),heading=s.yaw;
  const initial=camera.update(1/60,p,s),before=s.velocityZ;
  run(1,{});assert.ok(s.velocityZ>before*.95);
  for(let i=0;i<115;i++) {run(1,{cyclicRight:1,pedals:1,collective:1});camera.update(1/60,p,s);}
  assert.ok(s.roll>1.1 && Math.abs(s.yaw-heading)>2.5,JSON.stringify(s));
  assert.equal(camera.update(1/60,p,s).yaw,initial.yaw);
  p.cameraYaw+=.7;assert.ok(Math.abs(camera.update(1/60,p,s).yaw-initial.yaw)>.04);
  run(900,{collective:-1});assert.ok(s.grounded);
});

test('ordinary city controls fly to a mapped roof, disembark, reboard and bail into Rapier',async()=>{
  await initRigidPhysics();
  const json=(name:string)=>JSON.parse(readFileSync('apps/web/public/world/'+name+'.json','utf8'));
  const actor=spawnWalker(map);
  const district={world:map.data,streetMap:map,update:()=>({center:'c0_-1'})} as Parameters<typeof createCitySession>[0];
  const native=new CityRigidPhysics(map,()=>true,undefined,()=> 'asphalt');
  const game=createCitySession(district,map,json('p3/transit'),json('p2/manifest').starterCar,[],()=>native);
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  let s=game.aircraft();
  const tick=(f:Partial<FlightInput>={},forward=0)=>game.tick(actor,{side:0,forward,turn:0,run:false},zeroDrive,1/60,traffic,{...neutralFlight,...f});
  const run=(n:number,f:Partial<FlightInput>={})=>{while(n--)tick(f);};
  try {
    Object.assign(actor,aircraftDoor(s));run(12);
    assert.equal(game.interact(actor,traffic),'entered-aircraft');game.aircraftEngine();
    run(690,{collective:1});run(195,{cyclicForward:1});run(840);
    const roof=space.roof?.(s.x,s.z,2.6,s.y+.4);
    assert.ok(roof && roof>5,JSON.stringify(s));
    run(900,{collective:-1});
    assert.ok(s.grounded && Math.abs(s.y-roof)<.01,JSON.stringify(s));
    assert.equal(game.interact(actor,traffic),'exited-aircraft');run(60);
    assert.ok(native.pedestrianFrame()?.grounded && Math.abs(actor.rigidFeet!-roof)<.04,JSON.stringify(native.pedestrianFrame()));
    const roofSave=parseSave(JSON.stringify(createSnapshot({...actor,aircraft:s,locale:'en',worldRelease:'mi2-roof'})));
    assert.ok(map.cameraOpen(actor.x,roof+1.6,actor.z,.2));
    assert.ok(!map.walkingOpen(actor.x,actor.z,roof-1,.25));
    const prepared=game.prepare(roofSave,traffic);
    assert.ok(prepared,'roof parking and player pose must restore together');
    game.restore(prepared,actor,traffic);run(20);
    assert.ok(Math.abs(actor.rigidFeet!-roof)<.04);
    s=game.aircraft();
    assert.equal(game.interact(actor,traffic),'entered-aircraft');game.aircraftEngine();
    run(520,{collective:1});run(55,{cyclicForward:1});
    const altitude=s.y,v=s.velocityZ;
    assert.equal(game.interact(actor,traffic),'exited-aircraft');tick();
    const release=native.pedestrianFrame()!;
    assert.ok(release.foot.y>altitude && Math.abs(release.velocity.z-v)<.3,JSON.stringify(release));
    let fell=false,rose=false;
    for(let i=0;i<750;i++) {tick();const mode=native.pedestrianFrame()?.mode;fell ||= mode==='falling';rose ||= mode==='rising';}
    assert.ok(fell && rose && native.pedestrianFrame()?.grounded && s.y<altitude-5 && !s.occupied,
      JSON.stringify({fell,rose,s,p:native.pedestrianFrame()}));
  } finally {native.engine.dispose();}
});

test('touchdown keeps longitudinal speed, with forward cyclic still applied',()=>{
  const s=parkedMi2(0),air=helicopter(s,{ready:()=>true,blocked:()=>false,landable:()=>true,floor:()=>0});
  s.occupied=true;air.toggleEngine();
  const advance=(n:number,collective:number,cyclicForward:number)=>{
    while(n--)air.step(1/60,{...neutralFlight,collective,cyclicForward});
  };
  advance(415,1,0);advance(100,0,1);
  let before=0;
  for(let i=0;i<600&&!s.grounded;i++){before=s.velocityZ;advance(1,-1,1);}
  assert.ok(s.grounded && before>8 && s.velocityZ>.96*before && s.pitch>.1,JSON.stringify(s));
  const z=s.z;advance(120,0,1);assert.ok(s.z-z>16 && s.grounded,JSON.stringify({s,z,before}));
});

test('keyboard arrows orbit independently, collective and pedals leave the camera alone',()=>{
  const actor=spawnWalker(map),yaw=actor.cameraYaw,pitch=actor.cameraPitch;
  const orbit=pilotControls(new Set(['ArrowLeft','ArrowUp']),actor,1/60);
  assert.deepEqual(orbit,neutralFlight);
  assert.ok(actor.cameraYaw>yaw && actor.cameraPitch>pitch);
  const camera=actor.cameraYaw;
  assert.deepEqual(pilotControls(new Set(['ShiftRight','KeyZ','KeyA','KeyW']),actor,1/60),
    {cyclicForward:1,cyclicRight:-1,collective:1,pedals:-1});
  assert.deepEqual(pilotControls(new Set(['ControlLeft','KeyX','KeyD','KeyS']),actor,1/60),
    {cyclicForward:-1,cyclicRight:1,collective:-1,pedals:1});
  assert.equal(actor.cameraYaw,camera);
});

test('spring arm length responds to real acceleration and pulls in during braking',()=>{
  const s=parkedMi2(0),air=helicopter(s,{ready:()=>true,blocked:()=>false,landable:()=>true,floor:()=>0});
  const camera=flightCamera(),p=spawnWalker(map);
  s.occupied=true;air.toggleEngine();
  const run=(ticks:number,f:Partial<FlightInput>)=>{
    let arm=0;
    while(ticks--){air.step(1/60,{...neutralFlight,...f});arm=camera.update(1/60,p,s).arm;}
    return arm;
  };
  const hover=run(600,{collective:1}),accelerating=run(135,{cyclicForward:1});
  const braking=run(90,{cyclicForward:-1});
  assert.ok(accelerating>hover+2 && braking<accelerating-1,JSON.stringify({hover,accelerating,braking}));
});
