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
import { makeMi2, shortenParkedMi2Orbit } from '../../packages/render/mi2';
import { Box3, Vector3 } from 'three';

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
  assert.equal(flight.exit(()=>true),undefined);
  run(3,{cyclicForward:1});run(4);
  assert.ok(Math.hypot(s.x-operaApron.x,s.z-operaApron.z)>17);
  const save=createSnapshot({...spawnWalker(map),x:s.x,z:s.z,yaw:s.yaw,aircraft:s,locale:'en',worldRelease:'aircraft-test'});
  assert.deepEqual(parseSave(JSON.stringify(save)).aircraft,{...s});
  run(3,{cyclicForward:-1});run(4);
  assert.ok(Math.hypot(s.x-operaApron.x,s.z-operaApron.z)<1.2);
  run(1,{pedals:-1});assert.ok(s.yaw>.8);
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
  Object.assign(s,{x:0,y:0,z:0,yaw:0});
  const walkerTarget=new Vector3(2,1.6,1.5),orbitEye=new Vector3(-3,2,1.5);
  shortenParkedMi2Orbit(orbitEye,walkerTarget,s);
  assert.ok(orbitEye.x>=1.3 && orbitEye.x<2);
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
    assert.ok(stop(),'flight leg exceeded its time limit');
  }
  await advance({collective:1},()=>s.y>138,25);
  await advance({pedals:1},()=>s.yaw<=-Math.PI/2,3);
  await advance({cyclicForward:1},()=>s.x<operaApron.x-3100,105);
  assert.ok(exitedDistrict && region.metrics.fetched>0);
  const hovering = () => Math.hypot(s.velocityX,s.velocityZ)<.04;
  await advance({},hovering,9);
  await advance({cyclicForward:-1},()=>s.x+.69*s.velocityX>=operaApron.x,105);
  await advance({},hovering,9);
  await advance({collective:-1},()=>s.grounded,38);
  assert.ok(air.exit(()=>true) && Math.hypot(s.x-operaApron.x,s.z-operaApron.z)<3);
  assert.equal(region.metrics.failures,0);
});
