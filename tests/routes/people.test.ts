import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AnimationMixer, Box3, Group, LoopOnce, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { civilianSeatSample, createCivilianSeatFit, type CivilianSeatPose } from '../../packages/render/civilian-seat';
import { localPeoplePath } from '../../packages/simulation/people-path';
import { metroDepartureRun } from '../../packages/world/metro-layout';
import { StreetMap } from '../../packages/world/area';
import { createCityPeople } from '../../packages/simulation/people-city';
import { createPeopleResources } from '../../packages/simulation/people';
import type { PassengerNetwork, PassengerPresentation } from '../../packages/simulation/passenger';
import { streetBenchSeats } from '../../packages/simulation/seating';
import type { ScheduledBusFrame } from '../../packages/simulation/scheduled-buses';

const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json','utf8')) as PassengerNetwork;
const street = {scene:'street',state:{clock:0,station:0}} as PassengerPresentation;
const level = { open:()=>true, elevation:()=>0 };
const stop = {id:'platform/fixture',benchX:0,benchZ:0,yaw:0,groundY:0};
type BusVisit = ScheduledBusFrame & { currentStop: number; platformId: string; platform: {x:number;z:number}; visit:number };
const at = (x:number,open:boolean,currentStop:number,visit:number): BusVisit => ({
  pose:{x,z:0,yaw:0},active:true,speed:open?0:8,open,opacity:1,destination:'last stop',routeNumber:'8',
  currentStop,platformId:stop.id,platform:{x:x-3,z:0},visit,
});

function advance(clock:{value:number}, seconds:number, people:ReturnType<typeof createCityPeople>, buses: readonly BusVisit[]) {
  for (let i=0;i<seconds*30;i++) {
    clock.value += 1/30;
    people.step(1/30,{passenger:{ ...street,state:{...street.state,clock:clock.value}},buses});
  }
}

test('a reservation is owner scoped and queues retain order after the first traveller leaves',()=>{
  const r=createPeopleResources();
  assert.ok(r.claim('seat','a'));
  assert.equal(r.claim('seat','b'),false);
  r.release('seat','b');
  assert.equal(r.holder('seat'),'a');
  assert.equal(r.join('line','a'),0);
  assert.equal(r.join('line','b'),1);
  r.leave('line','a');
  assert.equal(r.rank('line','b'),0);
  r.release('seat','a');
  assert.ok(r.claim('seat','b'));
});

test('two distinct street travellers wait on the bench, board one bus in order, ride, and alight',()=>{
  const people=createCityPeople(network,level);
  const clock={value:0};
  people.seed([stop],{x:0,z:0},street);
  advance(clock,8,people,[]);
  assert.equal(people.frames().filter(p=>p.seat?.motion==='seatedIdle').length,1);
  let simultaneous=0, maxDoors=0;
  for (let i=0;i<22;i++) {
    advance(clock,1,people,[at(3.8,true,0,1)]);
    simultaneous=Math.max(simultaneous,people.frames().filter(p=>p.action==='board').length);
    maxDoors=Math.max(maxDoors,people.doorOccupancy().size);
  }
  assert.equal(simultaneous,1);
  assert.equal(maxDoors,1);
  const aboard=people.frames();
  assert.equal(aboard.length,2);
  assert.equal(new Set(aboard.map(p=>p.id)).size,2);
  assert.ok(aboard.every(p=>p.space==='bus/0' && p.seat?.motion==='seatedIdle'));
  assert.notDeepEqual([aboard[0].x,aboard[0].z],[aboard[1].x,aboard[1].z]);
  advance(clock,10,people,[at(50,false,0,1)]);
  assert.deepEqual(people.frames().map(p=>[p.id,p.x,p.z]),aboard.map(p=>[p.id,p.x,p.z]));
  advance(clock,30,people,[at(115,true,1,2)]);
  assert.ok(people.frames().every(p=>p.space==='street' && p.x>100));
  assert.equal(people.stats().leftBus,2);
  assert.equal(people.doorOccupancy().size,0);
});

test('a street traveller resumes the same scheduled trip after physical ownership',()=>{
  const people=createCityPeople(network,level);
  const clock={value:0};
  people.seed([stop],{x:0,z:0},street);
  const original=people.streetCharacters()[0];
  assert.ok(original);
  const pushed={x:original.x+.34,y:0,z:original.z+.38,yaw:original.yaw,rotation:{x:0,y:0,z:0,w:1},
    fall:{direction:0,age:.25,speed:3,bodyDriven:true as const}};
  const streetCharacters=new Map([[original.id,pushed]]);
  for (let i=0;i<60;i++) {
    clock.value+=1/30;
    people.step(1/30,{passenger:{...street,state:{...street.state,clock:clock.value}},buses:[],streetCharacters});
  }
  const fallen=people.frames().find(person=>person.id===original.id)!;
  assert.deepEqual([fallen.x,fallen.z,fallen.space],[pushed.x,pushed.z,'street']);
  advance(clock,8,people,[]);
  advance(clock,22,people,[at(3.8,true,0,1)]);
  const seated=people.frames().filter(person=>person.id===original.id);
  assert.equal(seated.length,1);
  assert.ok(seated[0].space==='bus/0' && seated[0].seat?.motion==='seatedIdle');
  advance(clock,30,people,[at(115,true,1,2)]);
  assert.ok(people.frames().some(person=>person.id===original.id && person.space==='street' && person.x>100));
  assert.equal(people.stats().leftBus,2);
});

test('metro trips cross surveyed vestibules and street geometry in both directions',()=>{
  const lenin=new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8')));
  const krasny=new StreetMap(JSON.parse(readFileSync('apps/web/public/world/p3/metro-krasnyi-6.json','utf8')));
  const surface=(z:number)=>z<-900 ? krasny : lenin;
  for (const direction of [0,1]) {
    const people=createCityPeople(network,{
      open:(x,z)=>surface(z).walkingOpen(x,z,surface(z).elevation(x,z),.16),
      elevation:(x,z)=>surface(z).elevation(x,z),
    });
    const clock={value:1};
    const home=direction===0 ? {x:52,z:-146} : {x:-148,z:-1256};
    people.seed([],home,{ ...street,state:{...street.state,clock:1} });
    let seated=false;
    let originGate=false;
    let last: ReturnType<typeof people.frames>=[];
    for (let i=0;i<520;i++) {
      advance(clock,1,people,[]);
      last=people.frames();
      originGate ||= last.some(p=>p.space===`station/${direction}`);
      seated ||= last.some(p=>p.space===`metro/${direction}`&&p.seat?.motion==='seatedIdle'&&p.tripRun!==undefined);
      if (people.stats().exitedMetro===2) break;
    }
    assert.ok(originGate,JSON.stringify(last));
    assert.ok(seated,JSON.stringify({last,stats:people.stats()}));
    assert.equal(people.stats().exitedMetro,2,JSON.stringify({last,stats:people.stats()}));
    assert.ok(last.every(p=>p.space==='street' && (direction===0 ? p.z<-1200 : p.z>-250)));
    assert.equal(people.stats().reservations,0);
  }
});

test('two successive departures with overlapping service clocks stay distinct',()=>{
  const {dwell,headway,travelSeconds}=network.metro;
  const departure=dwell;
  const now=departure+headway+1;
  assert.ok(now<departure+travelSeconds);
  assert.notEqual(metroDepartureRun(now,headway,1),metroDepartureRun(now,headway,now-departure));
});

test('local courses take a bounded detour around a solid obstacle',()=>{
  const open=(x:number,z:number)=>x<1.4 || x>2.7 || Math.abs(z)>1.05;
  const path=localPeoplePath({x:0,z:0},{x:4,z:0},open);
  assert.ok(path && path.length>1);
  assert.deepEqual(path.at(-1),{x:4,z:0});
  assert.ok(path.some(point=>Math.abs(point.z)>1.05));
  assert.equal(localPeoplePath({x:0,z:0},{x:4,z:0},()=>false),undefined);
});

test('an expired curb path releases the door and does not reserve the same visit again',()=>{
  const people=createCityPeople(network,{...level,open:x=>x<1.5});
  const clock={value:0};
  people.seed([stop],{x:0,z:0},street);
  advance(clock,7,people,[]);
  advance(clock,5,people,[at(6,true,0,1)]);
  assert.equal(people.doorOccupancy().size,1);
  advance(clock,24,people,[at(6,true,0,1)]);
  assert.equal(people.doorOccupancy().size,0);
  assert.equal(people.stats().boardedBus,0);
});

test('the key interaction holds the actual player seat while the actor is still approaching it',()=>{
  const people=createCityPeople(network,level);
  const [reserved,free]=streetBenchSeats(0,0,0);
  people.setPlayerSeat(street,reserved);
  people.seed([stop],{x:0,z:0},street);
  advance({value:0},7,people,[]);
  assert.ok(people.frames().some(p=>p.seat?.x===free.x && p.seat?.z===free.z));
  assert.ok(people.playerSeatTaken(street,free));
  people.reset();
  assert.ok(!people.playerSeatTaken(street,reserved));
});

test('the 1,846-triangle stock civilian fits native seating with planted shoes',async()=>{
  const bytes=readFileSync('apps/web/public/people/civilian.glb');
  const { scene,animations }=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  const root=new Group().add(scene);
  const mixer=new AnimationMixer(scene);
  mixer.clipAction(animations.find(clip=>clip.name==='Idle')!).play();
  mixer.update(0);
  const bounds=new Box3().setFromObject(scene,true);
  scene.scale.setScalar(1.72/(bounds.max.y-bounds.min.y));
  scene.position.y=-bounds.min.y*scene.scale.y;
  let triangles=0;
  let trousers: SkinnedMesh|undefined;
  scene.traverse(object=>{
    if (!(object instanceof SkinnedMesh)) return;
    triangles+=(object.geometry.index?.count??object.geometry.attributes.position.count)/3;
    if (!Array.isArray(object.material)&&object.material.name==='Pants') trousers=object;
  });
  assert.equal(triangles,1846);
  assert.ok(trousers);
  mixer.stopAllAction();
  const clip=animations.find(clip=>clip.name==='Sitting')!;
  const action=mixer.clipAction(clip).setLoop(LoopOnce,1).play();
  action.paused=true;
  const fit=createCivilianSeatFit(root,scene);
  const foot=scene.getObjectByName('FootL_3')!;
  const p=new Vector3();
  const mesh=trousers as SkinnedMesh;
  const surfaces=[['street',.4775,-.232],['station',.59,-.375],['metro',.575,-.343],['bus',.4925,-.255]] as const;
  for (const [kind,height,edge] of surfaces) {
    for (let tick=0;tick<=20;tick++){
      const pose:CivilianSeatPose={kind,height,x:0,z:0,yaw:0,motion:'seatedIdle',time:tick*.16,speed:0,weight:1};
      fit.reset();
      action.time=civilianSeatSample(pose,clip.duration);
      mixer.update(0);
      root.updateMatrixWorld(true);
      const before=foot.getWorldPosition(new Vector3());
      fit.apply(pose,action.time);
      root.updateMatrixWorld(true);
      assert.ok(before.distanceTo(foot.getWorldPosition(p))<.001);
      let contact=Infinity;
      for(let vertex=0;vertex<mesh.geometry.attributes.position.count;vertex++){
        mesh.getVertexPosition(vertex,p).applyMatrix4(mesh.matrixWorld);
        if(p.z<edge && p.z>-.70) contact=Math.min(contact,p.y);
      }
      assert.ok(Math.abs(contact-height)<.014,`${kind} native seated garment height ${contact}`);
    }
  }
});

test('new sessions and restored player positions reserve space before spawning people',()=>{
  const people=createCityPeople(network,level);
  const player={x:51.65,z:-146.35};
  const state={...street,state:{...street.state,clock:1}};
  for(let load=0;load<3;load++){
    const observer=load===0 ? player : people.frames()[0];
    people.reset();
    people.seed([],observer,state);
    for(let tick=0;tick<500;tick++){
      people.step(1/30,{passenger:state,buses:[],observer});
      const [a,b]=people.frames();
      assert.ok(a && b);
      assert.ok(Math.hypot(a.x-observer.x,a.z-observer.z)>=.639);
      assert.ok(Math.hypot(b.x-observer.x,b.z-observer.z)>=.639);
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>=.569);
    }
    assert.ok(people.frames().some(p=>Math.hypot(p.x-observer.x,p.z-observer.z)>5));
  }
});

test('a fully obstructed spawning neighborhood is retried instead of duplicating actors',()=>{
  let blocked=true;
  const people=createCityPeople(network,{...level,open:()=>!blocked});
  const observer={x:51.65,z:-146.35};
  people.seed([],observer,{...street,state:{...street.state,clock:1}});
  assert.equal(people.frames().length,0);
  blocked=false;
  people.seed([],observer,{...street,state:{...street.state,clock:2}});
  people.seed([],observer,{...street,state:{...street.state,clock:3}});
  assert.equal(people.frames().length,2);
  assert.ok(people.frames().every(p=>Math.hypot(p.x-observer.x,p.z-observer.z)>=.78));
});
