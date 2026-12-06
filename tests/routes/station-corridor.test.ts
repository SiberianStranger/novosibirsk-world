import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Rapier from 'rapier-rigid';
import * as T from 'three';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { northStreetFurniture } from '../../packages/render/north-street-furniture';
import { makeStationArchitecture } from '../../packages/render/station-architecture';
import { facadeProject } from '../../packages/render/station-mesh';
import { measuredStationElevation, stationElevationMeasurements } from '../../packages/render/station-facade-measurements';
import { CityPhysicalTerrain } from '../../packages/simulation/city-physical-terrain';
import { initRigidPhysics, RigidWorld, rigidVehicleFrame } from '../../packages/simulation/rigid-world';
import { insideSurface, type Point } from '../../packages/world/area';
import { metroBuildingOpenings, metroStationOpeningEdge } from '../../packages/world/metro-entrances';
import { stationCourtDimensions, stationCourtHeight, stationWorld, stationLocal, vokzalRoadLanes } from '../../packages/world/station-corridor';

await initRigidPhysics();
const base = new URL('https://game.test/world/p2/manifest.json');
const district = await loadStreamedSquare(base,{fetch: async input=>
  new Response(readFileSync('apps/web/public'+new URL(input.toString(),base).pathname,'utf8'))});
const map=district.streetMap;
const origin={x:0,y:0,z:0};
const nativeScene=()=>{
  const physics=new RigidWorld();
  const terrain=new CityPhysicalTerrain(physics,map,(x,z)=>map.legacyCovered(x,z));
  return {physics,terrain};
};

test('station elevation registrations resolve to the streamed building edges and share close and far window axes',async ()=>{
  for(const [id, profiles] of Object.entries(stationElevationMeasurements)){
    const building=district.world.buildings.find(b=>b.id==='way/'+id);
    assert.ok(building,id);
    for(const profile of profiles){
      assert.ok(building.rings[0].some((a,i,ring)=>i+1<ring.length&&measuredStationElevation(building.id,a,ring[i+1])===profile),
        `frame ${profile.reference} is not attached to its measured wall in ${id}`);
    }
  }
  // Frame 39 looks from the street. The three rear edges have almost
  // identical lengths but are hidden behind the entire apartment block.
  const terrace=district.world.buildings.find(b=>b.id==='way/121153866')!;
  const streetFaces=stationElevationMeasurements['121153866'];
  assert.equal(streetFaces.length,3);
  for(const {midpoint:[x,z]} of streetFaces){
    const dx=-978-x,dz=-500-z, length=Math.hypot(dx,dz);
    assert.ok(!insideSurface(x+dx/length,z+dz/length,terrace),'frame 39 is visible from the street');
    assert.ok(insideSurface(x-dx/length,z-dz/length,terrace),'frame 39 has masonry behind it');
  }
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  const context={
    createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:()=>{}, measureText:(s:string)=>({width:s.length*18}), fillText:()=>{},
  };
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>context})}});
  try{
    const architecture=await makeStationArchitecture(district.world,map,()=>undefined,new Set());
    const hotel=district.world.buildings.find(b=>b.id==='way/89459496')!;
    const a=hotel.rings[0][3], b=hotel.rings[0][4];
    const elevation=measuredStationElevation(hotel.id,a,b)!;
    assert.equal(elevation.reference,44);
    const near=architecture.root.getObjectByName('Marins Park Hotel windows and structure') as T.Mesh;
    const far=architecture.root.getObjectByName('Marins Park Hotel distant windows') as T.Mesh;
    assert.ok(near&&far);
    const grade=map.elevation(...hotel.rings[0][0]);
    const project=facadeProject(a,b);
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const topCourse=elevation.courses[0];
    assert.equal(topCourse.openings.length,11);
    const y=grade+hotel.height*(1-(topCourse.vertical[0]+topCourse.vertical[1])/2000);
    const surface=new T.Vector3(...project(length/2,y,0));
    const outward=new T.Vector3(...project(length/2,y,1)).sub(surface);
    const {midpoint:[ix,iz]}=elevation;
    if((-1350-ix)*outward.x+(-674-iz)*outward.z<0)outward.negate();
    const trace=(s:number, mesh:T.Mesh)=>{
      const reverse=(b[0]-a[0])*outward.z<(b[1]-a[1])*outward.x;
      const point=new T.Vector3(...project(length*(reverse?1-s:s),y,0)).addScaledVector(outward,1);
      return new T.Raycaster(point,outward.clone().negate(),0,1.01).intersectObject(mesh).length>0;
    };
    for(const [i,[left,right]] of topCourse.openings.entries()){
      const centre=(left+right)/2000;
      assert.ok(trace(centre,near)&&trace(centre,far),`hotel opening ${i+1} exists at both distances`);
      if(i+1<topCourse.openings.length){
        const masonry=(right+topCourse.openings[i+1][0])/2000;
        assert.ok(!trace(masonry,near)&&!trace(masonry,far),`hotel pier ${i+1} remains closed at both distances`);
      }
    }
    architecture.update(...elevation.midpoint);
    assert.ok(near.visible&&!far.visible);
    architecture.update(ix-700,iz-700);
    assert.ok(!near.visible&&far.visible);
  }finally{
    if(prior)Object.defineProperty(globalThis,'document',prior);
    else Reflect.deleteProperty(globalThis,'document');
  }
});

test('the street furniture keeps lamps when the station renderer owns the lane paint',()=>{
  const way=district.world.roads.find(w=>w.id==='way/132903876')!;
  const data={roads:[{...way,id:'segment/8',osmId:way.id,tags:{lanes:'8',lit:'yes'}}],points:[],utilities:[]};
  const baseline=northStreetFurniture(data);
  const shared=northStreetFurniture(data,id=>vokzalRoadLanes.has(id));
  for(const layer of [baseline,shared]) layer.update(-494,-348,()=>.052);
  assert.ok(baseline.group.getObjectByName('paint'));
  assert.equal(shared.group.getObjectByName('paint'),undefined);
  assert.ok(shared.group.getObjectByName('pole'));
  assert.ok(shared.group.getObjectByName('lamp'));
});

test('native courtyard support matches the model from four positions across each tread and ramp', t=>{
  const {physics,terrain}=nativeScene();
  try {
    const [x,z]=stationWorld(20,20);
    terrain.sync({x,y:0,z},origin,[]);
    physics.step();
    let error=0,samples=0;
    for(const u of [6.3,10,19.9,34.75]) for(let v=1.1;v<43.34;v+=.573){
      const [x,z]=stationWorld(u,v), floor=stationCourtHeight(x,z);
      assert.notEqual(floor,undefined);
      assert.ok(!map.drivingOpen(x,z,.1));
      assert.equal(map.ground(x,z),'paving');
      const hit=physics.world.castRay(new Rapier.Ray({x,y:2,z},{x:0,y:-1,z:0}),10,true);
      assert.ok(hit,'The open court must have native support at '+u+','+v);
      error=Math.max(error,Math.abs(2-hit.timeOfImpact-floor!));
      samples++;
    }
    assert.ok(error<.003,'Max support residual: '+error);
    for (const reference of [[-1360.71,-776.20],[-1314.32,-742.60],[-1416.64,-595.61],[-1383.76,-575.85],[-1362.57,-586.87]] as const)
      assert.equal(stationCourtHeight(...reference),undefined);
    assert.ok(district.world.buildings.find(b=>b.id==='way/124087636')!.height>20);
    t.diagnostic(JSON.stringify({samples,maxSupportResidualM:error,clip:stationCourtDimensions}));
  } finally { terrain.clear(); physics.dispose(); }
});

test('station building passages clear pedestrians at the actual footprint edges',()=>{
  const {physics,terrain}=nativeScene();
  try {
    for (const [id, opening] of metroBuildingOpenings) {
      const building=district.world.buildings.find(b=>b.id===id)!;
      assert.ok(building, `Missing entrance building ${id}`);
      const [x,z]=opening.origin;
      terrain.sync({x,y:0,z},origin,[]);
      physics.step();
      let tested=0;
      for (const ring of building.rings) for (let i=1;i<ring.length;i++) {
        const [a,b]=[ring[i-1],ring[i]], dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
        for (const part of metroStationOpeningEdge(opening,a,b)) {
          if (!part.arch || (part.to-part.from)*length < .6) continue;
          const mid=(part.from+part.to)/2, px=a[0]+mid*dx, pz=a[1]+mid*dz;
          const nx=dz/length, nz=-dx/length;
          const floor=map.elevation(px,pz);
          assert.ok(map.walkingOpen(px,pz,floor,.06),JSON.stringify({id,px,pz,floor}));
          const ray=(y:number)=>physics.world.castRay(new Rapier.Ray(
            {x:px-nx*.16,y,z:pz-nz*.16},{x:nx,y:0,z:nz}),.32,true);
          assert.equal(ray(floor+1.2),null,`Native wall crosses the walking opening at ${id}`);
          assert.ok(ray(opening.top+.2),`Lintel is missing at ${id}`);
          tested++;
        }
      }
      assert.ok(tested>0,`The entrance does not cross a footprint edge at ${id}`);
    }
  } finally { terrain.clear(); physics.dispose(); }
});

test('a native pedestrian descends the station steps and returns up the west ramp', t=>{
  const {physics,terrain}=nativeScene();
  try {
    const [x,z]=stationWorld(17.3,46.4), y=map.elevation(x,z);
    const walker=physics.addPedestrian('station-walker',{x,y,z,yaw:0});
    terrain.sync({x,y,z},origin,[]);
    const positions: Point[]=[[17.3,2.65],[6.35,2.65],[6.35,47.2]];
    let time=0,minHeight=Infinity;
    for(const [u,v] of positions){
      const [tx,tz]=stationWorld(u,v);
      let reached=false;
      for(let i=0;i<4200;i++){
        const p=walker.body.translation(), gap=Math.hypot(tx-p.x,tz-p.z);
        minHeight=Math.min(minHeight,p.y);
        if(gap<.23){reached=true;break;}
        walker.target={x:(tx-p.x)/gap*1.45,y:0,z:(tz-p.z)/gap*1.45};
        physics.step();
        time+=1/120;
      }
      const here=walker.body.translation();
      assert.ok(reached,JSON.stringify({goal:[u,v],here:stationLocal(here.x,here.z),y:here.y}));
      assert.equal(walker.mode,'standing');
    }
    assert.ok(minHeight<-3.08 && walker.grounded);
    t.diagnostic(JSON.stringify({continuousSeconds:time,minimumCapsuleCentreY:minHeight,finalPosition:walker.body.translation()}));
  } finally { terrain.clear();physics.dispose(); }
});

test('a native sedan crosses the complete named approach into Garin-Mikhailovsky Square', t=>{
  const {physics,terrain}=nativeScene();
  try {
    const ways=['138362440','138362441','172805396','172805394','172805395','172805393','132903876',
      '132903879','1130684495','132905065','25657592','389191733','26004804','1026597864','448085386'];
    const line: Point[]=[];
    for(const id of ways){
      const way=district.world.roads.find(w=>w.id==='way/'+id);
      assert.ok(way,'Missing road '+id);
      const points=way.points.slice().sort((a,b)=>b[0]-a[0]);
      if(line.length) assert.ok(Math.hypot(points[0][0]-line.at(-1)![0],points[0][1]-line.at(-1)![1])<.05);
      line.push(...(line.length ? points.slice(1) : points));
    }
    const route: {x:number;z:number}[]=[];
    for(let i=1;i<line.length;i++){
      const [x,z]=line[i-1],[a,b]=line[i],dx=a-x,dz=b-z,length=Math.hypot(dx,dz);
      const steps=Math.max(1,Math.ceil(length/13));
      for(let j=0;j<steps;j++) {
        const p={x:x+dx*j/steps-dz*4.8/length,z:z+dz*j/steps+dx*4.8/length};
        if(!route.length || Math.hypot(p.x-route.at(-1)!.x,p.z-route.at(-1)!.z)>3.7)route.push(p);
      }
    }
    const start=route[0], goal=route.at(-1)!;
    const car=physics.addVehicle('corridor-audit',{...start,y:map.elevation(start.x,start.z),
      yaw:Math.atan2(route[1].x-start.x,route[1].z-start.z)});
    physics.setRoute(car,route.slice(1),10.3);
    let passed=false,distance=0,seconds=0,airborne=0;
    let previous=start;
    for(let i=0;i<21000;i++){
      const p=car.body.translation();
      if(i%12===0) terrain.sync(p,origin,[]);
      physics.step();
      if(i%12===0) {
        const carFrame=rigidVehicleFrame(car);
        if(!carFrame.wheels.some(wheel=>wheel.planted))airborne++;
        assert.ok(map.legacyCovered(p.x,p.z) && p.y>.17 && p.y<1.6,JSON.stringify(p));
        distance+=Math.hypot(p.x-previous.x,p.z-previous.z);
        previous=p;
      }
      if(Math.hypot(p.x-goal.x,p.z-goal.z)<5.3){passed=true;seconds=i/120;break;}
    }
    assert.ok(passed && distance>1330,JSON.stringify({distance,position:car.body.translation(),goal}));
    assert.ok(airborne<6,'The native car retained actual wheel support along the street');
    t.diagnostic(JSON.stringify({distance,seconds,position:car.body.translation(),airborneSamples:airborne}));
  } finally { terrain.clear();physics.dispose(); }
});
