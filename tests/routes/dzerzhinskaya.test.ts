import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { createDzerzhinskyStation } from '../../packages/render/metro-dzerzhinskaya';
import { createInterchange } from '../../packages/render/metro-concourse';
import { makeMetroMouth } from '../../packages/render/metro-entrances';
import { createPassenger, metroPortalStreetGate, stationFloor, type MetroPortal, type PassengerNetwork } from '../../packages/simulation/passenger';
import { createCitySession } from '../../packages/simulation/city-session';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';
import { spawnWalker } from '../../packages/simulation/walk';
import { dzerzhinskaya, metroFrames, metroStationY, metroTransferOpen, metroTransfers, transferNodes,
  type MetroNode } from '../../packages/world/metro-dzerzhinskaya';
import { streetMetroMouths } from '../../packages/world/metro-entrances';
import { metroLayout, metroTrackZ } from '../../packages/world/metro-layout';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { StreetMap, type Square } from '../../packages/world/area';

const base = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json','utf8')) as PassengerNetwork;
const network = {...base,metroLines:[dzerzhinskaya]};
const save = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json','utf8'));
const checkpoint = (p:ReturnType<typeof createPassenger>) =>
  parseSave(exportSave(createSnapshot({...save,passenger:p.snapshot()}))).passenger!;
const worldFiles='apps/web/public/world/';
const worldUrl=new URL('file:///siberian-kino/world/');
const loadCityMap=()=>loadStreamedSquare(new URL('p2/manifest.json',worldUrl),{
  fetch:async input=>new Response(readFileSync(worldFiles+new URL(String(input)).pathname.slice(worldUrl.pathname.length))),
});

function toward(p:ReturnType<typeof createPassenger>,x:number,z:number,stop=()=>false) {
  for(let i=0;i<2500;i++){
    const state=p.snapshot();
    if(stop()||Math.hypot(state.x-x,state.z-z)<.045)return;
    const n=Math.max(.157,Math.hypot(x-state.x,z-state.z));
    p.step(.10,{side:(state.x-x)/n,forward:(z-state.z)/n});
  }
  assert.fail(JSON.stringify({target:[x,z],state:p.snapshot()}));
}

function streetEnter(p:ReturnType<typeof createPassenger>,portal:MetroPortal,portals:readonly MetroPortal[]) {
  const gate=metroPortalStreetGate(portal,portals)!;
  const at=(v:number)=>({x:gate.x+Math.sin(gate.yaw)*v,z:gate.z+Math.cos(gate.yaw)*v});
  assert.ok(Number.isFinite(p.enterMetroOnFoot(at(-.06),at(.06))),portal.id);
  assert.equal(p.snapshot().routeId,dzerzhinskaya.id);
  const s=p.snapshot(),kind=s.station===0?'sibirskaya':'garina';
  const height=stationFloor(s.z,s.x,portals,s.station,kind);
  assert.ok(Math.abs(height-gate.height)<.06,JSON.stringify({portal:portal.id,height,gateHeight:gate.height,state:s}));
}

function followPortal(p:ReturnType<typeof createPassenger>,portal:MetroPortal) {
  for(const [x,z] of portal.corridor.slice(1))toward(p,x,z);
}

function streetExit(p:ReturnType<typeof createPassenger>,portal:MetroPortal) {
  const [[x,z],[bx,bz]]=portal.corridor;
  for(const [x,z] of portal.corridor.slice(1).reverse())toward(p,x,z);
  const yaw=Math.atan2(bx-x,bz-z);
  toward(p,x,z);
  for(let i=0;i<8;i++){
    const before=p.snapshot();
    p.step(.07,{side:Math.sin(yaw),forward:-Math.cos(yaw)});
    if(p.exitMetroOnFoot(before))break;
  }
  assert.equal(p.snapshot().zone,'street',portal.id);
}

test('walking and both directions of the Dzerzhinskaya route use the new platforms and all numbered street entrances',()=>{
  for(const stop of dzerzhinskaya.stops){
    for(const portal of stop.portals!){
      const p=createPassenger(network);
      streetEnter(p,portal,stop.portals!);
      followPortal(p,portal);
      assert.equal(p.snapshot().zone,'platform',portal.id);
      const resumed=createPassenger(network);
      assert.ok(resumed.restore(checkpoint(p)));
      streetExit(resumed,portal);
    }
  }
  for(const origin of [0,1] as const){
    const stop=dzerzhinskaya.stops[origin],p=createPassenger(network);
    const entry=stop.portals![0];
    streetEnter(p,entry,stop.portals!);
    followPortal(p,entry);
    if(origin===0){
      toward(p,0,112.5);toward(p,4.58,112.5);
      // The last coach door remains on the same side of the transfer stair.
      toward(p,4.58,metroLayout.firstDoorZ+3*metroLayout.carPitch+4.7);
    }else{
      toward(p,0,19);toward(p,-4.58,19);toward(p,-4.58,metroTrackZ(metroLayout.firstDoorZ,-1));
    }
    while(!p.presentation().doorsOpen)p.step(.25);
    toward(p,origin===0?5.30:-5.30,p.snapshot().z,()=>p.snapshot().zone==='onboard');
    assert.equal(p.snapshot().zone,'onboard');
    for(let i=0;i<200;i++)p.step(.25);
    const resumed=createPassenger(network);
    assert.ok(resumed.restore(checkpoint(p)));
    assert.deepEqual(resumed.presentation(),p.presentation());
    for(let i=0;i<800&&resumed.snapshot().zone!=='arrived';i++)resumed.step(.25);
    assert.equal(resumed.snapshot().zone,'arrived');
    assert.equal(resumed.snapshot().station,1-origin);
    assert.ok(resumed.presentation().metroJourney!.lengthMeters>1500);
    const step=resumed.snapshot();
    toward(resumed,1.45,step.z,()=>resumed.snapshot().zone==='platform');
    assert.equal(resumed.presentation().metroJourney?.phase,'arrived');
    assert.equal(resumed.presentation().metroJourney?.next,null);
    assert.equal(resumed.presentation().waitSeconds,0);
    const z=metroTrackZ(metroLayout.firstDoorZ+(origin===0?3*metroLayout.carPitch+4.7:0),-1);
    assert.ok(Math.abs(resumed.snapshot().z-z)<.12);
    // Use the clear aisle along the track, then cross to the end passage.
    const exit=origin===0?dzerzhinskaya.stops[1].portals![0]:dzerzhinskaya.stops[0].portals![0];
    toward(resumed,-4.51,resumed.snapshot().z);
    const branchZ=origin===0?14.2:113.9;
    toward(resumed,-4.51,branchZ);
    toward(resumed,0,branchZ);
    streetExit(resumed,exit);
  }
});

test('each transfer is continuous in both directions and a save in its middle resumes the same walk',()=>{
  for(const id of ['central','vestibule'] as const)for(const from of ['krasny','sibirskaya'] as const){
    const p=createPassenger(network);
    const start=from==='krasny';
    const nodes=[...transferNodes(id,from)];
    if(id==='central'){
      const [a,b]=nodes.slice(5,7);
      assert.equal(metroTransferOpen(id,from,(a[0]+b[0])/2,(a[1]+b[1])/2),false);
      for(let i=4;i<=7;i++){
        const [a,b]=[transferNodes(id,from)[i-1],transferNodes(id,from)[i+1]];
        const dx=b[0]-a[0],dz=b[1]-a[1], length=Math.hypot(dx,dz);
        const [x,z,y]=nodes[i];
        nodes[i]=[x+dz/length*.72,z-dx/length*.72,y] as MetroNode;
      }
    }
    if(!start)nodes.reverse();
    const [beg,next]=nodes, end=nodes.at(-1)!, near=nodes.at(-2)!;
    const towardX=next[0]-beg[0],towardZ=next[1]-beg[1],startLength=Math.hypot(towardX,towardZ);
    const record={...p.snapshot(),mode:'metro' as const,routeId:start?base.metro.id:dzerzhinskaya.id,
      station:start?1 as const:0 as const,zone:'platform' as const,x:beg[0]-towardX/startLength*.57,z:beg[1]-towardZ/startLength*.57};
    assert.ok(p.restore(record));
    for(const [x,z] of nodes.slice(1,5))toward(p,x,z);
    assert.equal(p.snapshot().metroTransfer,id);
    const resumed=createPassenger(network);
    assert.ok(resumed.restore(checkpoint(p)));
    for(const [x,z] of nodes.slice(5,-1))toward(resumed,x,z);
    const length=Math.hypot(end[0]-near[0],end[1]-near[1]);
    toward(resumed,end[0]+(end[0]-near[0])/length*.31,end[1]+(end[1]-near[1])/length*.31,
      ()=>resumed.snapshot().routeId!==record.routeId);
    const landed=resumed.snapshot(), to=start?'sibirskaya':'krasny';
    assert.notEqual(landed.routeId,record.routeId);
    assert.equal(landed.metroTransfer,undefined);
    assert.equal(landed.zone,'platform');
    assert.ok(Math.hypot(...delta(metroFrames[to].world(landed.x,landed.z),metroFrames[from].world(end[0],end[1])))<.16);
  }
});

function delta(a:[number,number],b:[number,number]){return [a[0]-b[0],a[1]-b[1]] as const;}

test('new halls use modeled stone columns, light wells and mosaic geometry within a bounded mesh budget',()=>{
  for(const [i,kind] of ['sibirskaya','garina'].entries()){
    const stop=dzerzhinskaya.stops[i],station=kind as 'sibirskaya'|'garina';
    const hall=createDzerzhinskyStation(station,stop.label,stop.portals!);
    hall.updateMatrixWorld(true);
    const y=metroStationY(station);
    const roof=(z:number)=>new T.Raycaster(new T.Vector3(0,y+1.8,z),new T.Vector3(0,1,0)).intersectObject(hall,true)[0]?.point.y??0;
    assert.ok(roof(46)>y+5);
    if(station==='garina')assert.ok(roof(46)-roof(49)>.35);
    const names=new Set(hall.children.flatMap(o=>o instanceof T.Mesh?[o.material.name]:[]));
    assert.ok(names.has('Marble column slabs'));
    if(station==='sibirskaya')assert.ok(names.has('Воды Сибири'));
    assert.ok(hall.children.length<65);
  }
  for(const id of ['central','vestibule'] as const){
    const group=createInterchange(id);
    group.updateMatrixWorld(true);
    const nodes=transferNodes(id,'krasny');
    assert.equal(nodes.length,metroTransfers[id].nodes.length);
    for(const i of [1,nodes.length-2]){
      const [a,b,y]=nodes[i];
      const hit=new T.Raycaster(new T.Vector3(a,y+.45,b),new T.Vector3(0,-1,0)).intersectObject(group,true)[0];
      assert.ok(hit&&Math.abs(hit.point.y-y)<.17,id);
    }
  }
  for(const site of streetMetroMouths.filter(s=>s.dzerzhinsky))
    assert.ok(makeMetroMouth(site).children.length>=5);
});

test('all six street mouths admit the native walking capsule on the assembled street map',async()=>{
  await initRigidPhysics();
  const district=await loadCityMap();
  const map=district.streetMap;
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  const walk={side:0,forward:1,turn:0,run:false}, controls={throttle:0,steer:0,brake:0};
  for(const stop of dzerzhinskaya.stops)for(const portal of stop.portals!){
    const city=createCitySession(district,map,network,{id:'starter-car',position:[12,-233],headingDeg:168.7},
      district.world.roads,ground=>new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),undefined,ground.surfaceAt));
    const site=streetMetroMouths.find(m=>m.id===portal.id)!;
    const gate=metroPortalStreetGate(portal,stop.portals!)!;
    const [x,z]=portal.streetSpawn!;
    const actor=Object.assign(spawnWalker(map),{x,z,yaw:gate.yaw,cameraYaw:gate.yaw});
    assert.ok(map.walkingOpen(x,z,Infinity,.28),portal.id+' starting footway');
    const waypoints=[...site.line.slice(1,-1),[gate.x+Math.sin(gate.yaw)*.36,gate.z+Math.cos(gate.yaw)*.36]];
    for(const [tx,tz] of waypoints)for(let i=0;i<1100 && city.passenger().zone==='street';i++){
      if(Math.hypot(tx-actor.x,tz-actor.z)<.17)break;
      actor.cameraYaw=Math.atan2(tx-actor.x,tz-actor.z);
      city.tick(actor,walk,controls,1/60,traffic);
    }
    assert.equal(city.passenger().zone,'passage',JSON.stringify({portal:portal.id,actor,gate}));
    const file=createSnapshot({...actor,worldRelease:'metro-test',locale:'ru',passenger:city.passenger(),driving:city.starterDriving()});
    assert.ok(city.prepare(parseSave(exportSave(file))),portal.id+' portable save');
    // Back through the same gate, using the same production walker and
    // checking that the physical capsule can walk up its street-side treads.
    for(let i=0;i<90&&city.passenger().zone!=='street';i++)
      city.tick(actor,{...walk,forward:-1},controls,1/60,traffic);
    assert.equal(city.passenger().zone,'street',portal.id+' ordinary native exit');
    for(let i=0;i<34;i++)city.tick(actor,{...walk,forward:-1},controls,1/60,traffic);
    assert.ok(Math.hypot(actor.x-gate.x,actor.z-gate.z)>.45,portal.id+' walks away from the station');
  }
});

test('ordinary city movement joins the Sibirskaya street, central passage, Krasny platform and exit 6',async()=>{
  await initRigidPhysics();
  const district=await loadCityMap(),map=district.streetMap;
  const pocket=new StreetMap(JSON.parse(readFileSync(worldFiles+'p3/metro-krasnyi-6.json','utf8')) as Square);
  const city=createCitySession(district,pocket,network,{id:'starter-car',position:[12,-233],headingDeg:168.7},district.world.roads,
    ground=>new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),undefined,ground.surfaceAt));
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  const walk={side:0,forward:1,turn:0,run:false}, controls={throttle:0,steer:0,brake:0};
  const stop=dzerzhinskaya.stops[0],portal=stop.portals![0],gate=metroPortalStreetGate(portal,stop.portals!)!;
  const [x,z]=portal.streetSpawn!;
  const actor=Object.assign(spawnWalker(map),{x,z,yaw:gate.yaw,cameraYaw:gate.yaw});
  function move(tx:number,tz:number,done=()=>false) {
    for(let i=0;i<2500;i++){
      if(done())return;
      const current=city.passenger().zone==='street'?actor:city.passenger();
      const dx=tx-current.x,dz=tz-current.z;
      if(Math.hypot(dx,dz)<.087)return;
      actor.cameraYaw=Math.atan2(dx,dz);
      city.tick(actor,walk,controls,.05,traffic);
    }
    assert.fail(JSON.stringify({target:[tx,tz],passenger:city.passenger()}));
  }
  move(gate.x+Math.sin(gate.yaw)*.36,gate.z+Math.cos(gate.yaw)*.36,()=>city.passenger().zone==='passage');
  assert.equal(city.passenger().zone,'passage');
  for(const [x,z] of portal.corridor.slice(1))move(x,z);
  move(0,112.5);
  move(4.45,112.5);
  move(4.45,55.6);
  move(0,55.6);
  const nodes=transferNodes('central','sibirskaya');
  for(let i=nodes.length-2;i>0;i--){
    const [x,z]=nodes[i];
    if(i>=4&&i<=7){
      const [a,b]=[nodes[i-1],nodes[i+1]],dx=b[0]-a[0],dz=b[1]-a[1],span=Math.hypot(dx,dz);
      move(x+dz/span*.72,z-dx/span*.72);
    }else move(x,z);
    if(i===6){
      assert.equal(city.passenger().metroTransfer,'central');
      const file=createSnapshot({...actor,worldRelease:'metro-test',locale:'ru',passenger:city.passenger(),driving:city.starterDriving()});
      const prepared=city.prepare(parseSave(exportSave(file)));
      assert.ok(prepared);
      city.restore(prepared,actor,traffic);
    }
  }
  const [[ax,az],[bx,bz]]=nodes;
  const d=Math.hypot(bx-ax,bz-az);
  move(ax+(ax-bx)/d*.32,az+(az-bz)/d*.32,()=>city.passenger().routeId===base.metro.id);
  assert.equal(city.passenger().routeId,base.metro.id);
  assert.equal(city.passenger().zone,'platform');
  move(0,64.3);
  move(1.76,64.3);
  move(1.76,15.25);
  move(0,15.25);
  move(0,.22,()=>city.passenger().zone==='street');
  assert.equal(city.passenger().zone,'street');
  const exits=base.metro.stops[1].portals!;
  const exit=exits.find(portal=>portal.id==='krasny-6')!;
  const threshold=metroPortalStreetGate(exit,exits)!;
  assert.ok(Math.hypot(actor.x-threshold.x,actor.z-threshold.z)<.22,
    JSON.stringify({actor:[actor.x,actor.z],threshold}));
  const [streetX,streetZ] = exit.streetSpawn!;
  move(streetX,streetZ);
  assert.ok(Math.hypot(actor.x-streetX,actor.z-streetZ)<.12);
  assert.ok(city.physics?.pedestrianFrame()?.grounded);
  assert.ok(Math.abs((actor.rigidFeet ?? Infinity)-map.elevation(actor.x,actor.z))<.25);
  move(threshold.x+Math.sin(threshold.yaw)*.36,threshold.z+Math.cos(threshold.yaw)*.36,
    ()=>city.passenger().zone==='passage');
  assert.equal(city.passenger().zone,'passage');
});
