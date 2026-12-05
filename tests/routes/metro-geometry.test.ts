import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {metroLayout as L} from '../../packages/world/metro-layout';
import {createMetroStation} from '../../packages/render/metro-station';
import {createMetroTrain} from '../../packages/render/metro-train';
import {makeMetroMouth} from '../../packages/render/metro-entrances';
import {streetMetroMouths,mouthRings,streetStairHeight} from '../../packages/world/metro-entrances';
import {createPassenger,stationFloor,stationOpen,type PassengerNetwork} from '../../packages/simulation/passenger';
import {createPassengerScene} from '../../packages/render/passenger-scene';

const net=JSON.parse(readFileSync('apps/web/public/world/p3/transit.json','utf8')) as PassengerNetwork;
const ray=(g:T.Object3D,from:T.Vector3,dir:T.Vector3)=>{g.updateMatrixWorld(true);return new T.Raycaster(from,dir).intersectObject(g,true);};
const material=(h:T.Intersection)=>((h.object as T.Mesh).material as T.Material);

test('the two 100 m public platforms have independent vault/column envelopes and open accesses',()=>{
 const base=stationFloor(40);
 for(const i of [0,1] as const){
  const hall=createMetroStation(i,net.metro.stops[i].label,net.metro.stops[i].portals);
  const floor=ray(hall,new T.Vector3(1.1,base+1,110),new T.Vector3(0,-1,0))[0];assert.ok(floor&&Math.abs(floor.point.y-base)<.04);
  const roof=ray(hall,new T.Vector3(0,base+1.5,55),new T.Vector3(0,1,0))[0];assert.ok(roof);
  assert.ok(Math.abs(roof.point.y-base-(i===0?L.leninCrown:L.krasnyCeiling))<.15, hall.name+' crown '+roof.point.y);
  const edge=ray(hall,new T.Vector3(4.83,base+1,85),new T.Vector3(0,-1,0))[0];assert.ok(edge&&Math.abs(edge.point.y-base)<.04);
  assert.equal(L.hallEnd-L.hallStart,100);
  if(i===0){const terminal=ray(hall,new T.Vector3(.55,base+1.5,19),new T.Vector3(0,1,0))[0];
    assert.ok(terminal.point.y-base>5.8&&terminal.point.y-base<6.6);assert.equal(L.leninVaultLength,80);}
  assert.ok(hall.children.length<25);
  if(i===1){
    const transfer=ray(hall,new T.Vector3(0,base+1,72),new T.Vector3(0,-1,0))[0];
    assert.ok(transfer.point.y<base-.9);
    assert.ok(Math.abs(transfer.point.y-stationFloor(72,0,[],1))<.04);
    assert.equal(stationOpen(1.13,72,[],1),false);
    assert.equal(stationOpen(2.81,18.8,[],1),false);
    assert.equal(stationOpen(1.76,72,[],1),true);
    const placard=hall.children.find(obj=>obj instanceof T.Mesh && obj.material.name==='Transfer destination');
    assert.ok(placard);
    const middle=new T.Box3().setFromObject(placard).getCenter(new T.Vector3());
    for(const side of [-1,1]){
      const right=new T.Vector3(middle.x+side*.3,middle.y,middle.z+side);
      const left=new T.Vector3(middle.x-side*.3,middle.y,middle.z+side);
      const dir=new T.Vector3(0,0,-side);
      const a=ray(placard,left,dir)[0],b=ray(placard,right,dir)[0];
      assert.ok(a?.uv&&b?.uv&&a.uv.x<b.uv.x,'transfer label must read left to right from either approach');
    }
  }
  else {const side=ray(hall,new T.Vector3(-9,1,6),new T.Vector3(0,-1,0))[0];assert.ok(side&&side.point.y<0);}
 }
});

test('four full-size coaches have seats behind transparent panes and actual sliding openings',()=>{
 const vehicle=createMetroTrain(); const cars=vehicle.group.children.filter(o=>/81-series/.test(o.name));assert.equal(cars.length,4);
 assert.equal(cars[3].position.z-cars[0].position.z,L.carPitch*3);
 const seatMats=new Set<T.Material>();vehicle.group.traverse(o=>{if(o instanceof T.Mesh)seatMats.add(o.material as T.Material)});
 assert.ok([...seatMats].some(m=>m.name==='Transparent saloon glazing'&&m.transparent&&!m.depthWrite));
 const pos=new T.Vector3(4.85,1.47,L.firstDoorZ+.20),dir=new T.Vector3(1,0,0);
 const closed=ray(vehicle.group,pos,dir);assert.ok(closed.some(h=>h.point.x<L.trackX&&material(h).name==='Transparent saloon glazing'));
 vehicle.doors(1);const open=ray(vehicle.group,pos,dir);
 assert.ok(!open.some(h=>h.point.x<L.trackX-.8),'the near doorway is physically open');
 assert.ok(open.some(h=>h.point.x>L.trackX+.8),'the offside doors remain closed');
 const mullion=ray(vehicle.group,new T.Vector3(4.85,1.54,L.firstCarZ-3.39),dir);
 assert.ok(mullion.some(h=>h.point.x<L.trackX&&!material(h).transparent),'the blue body separates the large window and sliding doors');
 const glass=ray(vehicle.group,new T.Vector3(4.85,1.54,L.firstCarZ-4.7),dir);
 assert.ok(glass.some(h=>h.point.x<L.trackX&&material(h).transparent));
});

test('street entrances provide numbered branches, real descending treads and a museum doorway',()=>{
 const mouths=streetMetroMouths.filter(s=>s.station===0);assert.deepEqual([...new Set(mouths.map(s=>s.number))].sort(),['1','2','3','4']);
 for(const e of streetMetroMouths.filter(site=>!site.dzerzhinsky)){const g=makeMetroMouth(e);assert.ok(g.children.length);
  if(e.kind==='building'){assert.equal(mouthRings(e).length,0);continue;}
  const [a,b]=e.line;const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;const floor=streetStairHeight(e,x,z)!;
  assert.ok(floor<-(e.drop??3)*.1,e.id);
  const hits=ray(g,new T.Vector3(x,e.entry==='stone-doorway'?floor+.35:2,z),new T.Vector3(0,-1,0));
  assert.ok(hits.length&&Math.abs(hits[0].point.y-floor)<.18,e.id);
  const p=createPassenger(net),last=e.line.at(-1)!;
  assert.equal(p.interact({x:last[0],z:last[1]}).result,'enter-metro');
  assert.ok(stationFloor(p.snapshot().z,p.snapshot().x,net.metro.stops[0].portals)<-2.6);
 }
});

test('the real station and bus camera orbit, shorten against walls and follow the route behind glass',()=>{
  const p=createPassenger(net),world=createPassengerScene(net);
  const state={...p.snapshot(),mode:'metro' as const,zone:'platform' as const,routeId:net.metro.id,x:1.76,z:55};
  assert.ok(p.restore(state));const frame=p.presentation();world.update(frame);
  const orbit={cameraYaw:0,cameraPitch:.12,cameraDistance:4.25};
  const a=world.getView(frame,orbit)!,b=world.getView(frame,{...orbit,cameraYaw:Math.PI/2})!;
  assert.ok(a.distance>4.1&&b.distance>4.1);assert.ok(a.position.distanceTo(b.position)>5);
  assert.ok(a.actor.distanceTo(b.actor)<1e-5);assert.equal(a.yaw,b.yaw);
  assert.ok(p.restore({...state,x:-4.65}));
  assert.ok(world.getView(p.presentation(),{...orbit,cameraYaw:Math.PI/2})!.distance<.34);
  assert.ok(p.restore({...state,mode:'bus',zone:'onboard',routeId:net.bus.id,x:0,z:0,elapsed:20,clock:50}));
  const riding=p.presentation();world.update(riding,0,[],.07);
  const saloon=world.root.getObjectByName('Route bus passenger saloon')!;
  const eye=world.getView(riding,orbit)!,pose=riding.vehiclePose!;
  assert.ok(Math.hypot(eye.actor.x-pose.x,eye.actor.z-pose.z)<.001);assert.ok(eye.actor.y>.5);
  const side=saloon.localToWorld(new T.Vector3(0,1.54,2.2));
  const direction=new T.Vector3(1,0,0).applyQuaternion(saloon.getWorldQuaternion(new T.Quaternion()));
  const carrier = world.root.getObjectByName('Low-floor city bus')!;
  const hits=ray(carrier,side,direction).filter(h=>h.distance>1.05);
  assert.ok(hits.length>0);assert.ok(hits.every(h=>material(h).name==='Bus passenger glazing'&&material(h).transparent));
});

test('both crossing galleries clear the train portals and their approaches meet the hall continuously',()=>{
  const portals=net.metro.stops[0].portals,hall=createMetroStation(0,net.metro.stops[0].label,portals);
  const base=stationFloor(L.hallStart+1);
  for(const side of [-1,1]){
    const end=side<0?L.hallStart:L.hallEnd;
    for(const track of [-1,1])for(const height of [.5,1.9,2.8]){
      const hits=ray(hall,new T.Vector3(track*L.trackX,base+height,end+side*.3),new T.Vector3(0,0,side));
      assert.equal(hits.length,0,'open running bore without an end cap '+side+' / '+track);
    }
    const crossing=side<0?8:122;
    let last=stationFloor(crossing,0,portals);
    for(let z=crossing;side*(z-end)>=0;z-=side*.05){
      const next=stationFloor(z,0,portals);
      assert.ok(next<=last+.001 && last-next<.051,'continuous graded approach at '+z);
      last=next;
    }
    assert.ok(Math.abs(last-base)<.06);
  }
});

test('each clock faces the island over the right-hand departure bore at its end',()=>{
  const hall=createMetroStation(0,net.metro.stops[0].label,net.metro.stops[0].portals);
  const y=stationFloor(L.hallStart+1)+3.84;
  for(const [end,side] of [[L.hallStart,-1],[L.hallEnd,1]]){
    for(const track of [-1,1]){
      const hits=ray(hall,new T.Vector3(track*L.trackX,y,end-side*3),new T.Vector3(0,0,side));
      const dial=hits.some(hit=>hit.distance<3&&material(hit).name==='Departure clock');
      assert.equal(dial,track===-side,'departure dial at '+end+' track '+track);
    }
  }
});

test('standing passengers see a train enter from the left and leave to the right at the torch end',()=>{
  const rider=createPassenger(net),world=createPassengerScene(net);
  const initial=rider.snapshot(),headway=net.metro.headway,dwell=net.metro.dwell;
  function leadingCar(clock:number){
    assert.ok(rider.restore({...initial,zone:'platform',mode:'metro',routeId:net.metro.id,station:0,x:0,z:31,clock}));
    world.update(rider.presentation());
    const consist=world.root.getObjectByName('Four-car blue 81-series consist')!;
    assert.ok(consist.visible);const car=consist.children.find(o=>o.name==='81-series end car')!;
    return car.getWorldPosition(new T.Vector3());
  }
  const arriving=leadingCar(headway/2-7),later=leadingCar(headway/2-6);
  assert.ok(arriving.x<0&&later.x<0&&later.z>arriving.z+5);
  const departing=leadingCar(dwell+1),away=leadingCar(dwell+2);
  assert.ok(departing.x>0&&away.x>0&&away.z<departing.z-3);
});
