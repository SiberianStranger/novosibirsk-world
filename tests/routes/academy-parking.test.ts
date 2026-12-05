import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {academyParking,academyParkingId,academyIslandTop} from '../../packages/world/academy-parking';
import {StreetMap,insideRing,insideSurface,segmentDistance,type Square} from '../../packages/world/area';
import {frontagePaving,wayCover} from '../../packages/render/street-cover';
import {CityRigidPhysics} from '../../packages/simulation/city-rigid-physics';
import {initRigidPhysics} from '../../packages/simulation/rigid-world';
import {sedan} from '../../packages/simulation/car-ground';
import {makeRoadscape} from '../../packages/render/roadscape';
import {northStreetFurniture} from '../../packages/render/north-street-furniture';
import {createStreetTraffic} from '../../packages/render/street-props';
import {createCitySession} from '../../packages/simulation/city-session';
import {parkedNativeId,parkedSaveId} from '../../packages/simulation/car-takeover';
import {fromTrafficLocal} from '../../packages/simulation/traffic-car-body';
import {spawnWalker} from '../../packages/simulation/walk';
import {loadStreamedSquare} from '../../packages/world/streamed-square';

function district(){
  const square:Square=JSON.parse(readFileSync('apps/web/public/world/p2/cells/c-1_-1.json','utf8'));
  const cells=['c-1_-1','c-1_-2','c0_-1','c0_-2'].map(id=>JSON.parse(readFileSync('apps/web/public/world/p2/cells/'+id+'.json','utf8')));
  square.bounds=JSON.parse(readFileSync('apps/web/public/world/p2/manifest.json','utf8')).bounds;
  for(const key of ['roads','paths','surfaces','buildings','points'] as const){
    Object.assign(square,{[key]:[...new Map(cells.flatMap(c=>c[key]).map((f:{id:string})=>[f.id,f])).values()]});
  }
  return square;
}

test('ordinary E transfers every authored parking bay to the same live native vehicle', async t => {
  await initRigidPhysics();
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const map = district.streetMap;
  const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json', 'utf8'));
  const manifest = JSON.parse(readFileSync('apps/web/public/world/p2/manifest.json', 'utf8'));
  const city = createCitySession(district, map, network, manifest.starterCar, district.runtimeRoads,
    ground => new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), undefined, ground.surfaceAt));
  const { parked, simulation } = createStreetTraffic(district.world, (x, z, r) => !map.drivingOpen(x, z, r), city.physics);
  const traffic = { trafficStep: simulation.step, trafficObstacles: simulation.obstacles, reseatTraffic: simulation.reseat,
    syncPhysicalTraffic: simulation.syncPhysical, parkedTrafficCars: simulation.parkedStates, claimParkedTraffic: simulation.claimParked };
  const polygon = district.world.surfaces.find(surface => surface.id === academyParkingId)!;
  const bays = parked.flatMap((pose, index) => insideSurface(pose.x, pose.z, polygon) ? [index] : []);
  assert.equal(bays.length, 8);
  const actor = spawnWalker(map), motion = { side: 0, forward: 0, turn: 0, run: false };
  const control = { throttle: 0, steer: 0, brake: 1 };
  const step = (ticks: number) => {
    for (let i = 0; i < ticks; i++) city.tick(actor, motion, control, 1 / 30, traffic);
  };
  try {
    for (const index of bays) {
      const bay = parked[index];
      const foot = [-1, 1].map(side => fromTrafficLocal(bay, side * 1.52, .28)).find(point => map.open(point.x, point.z, .29));
      assert.ok(foot, `walking access to ${index}`);
      city.physics!.removePedestrian();
      Object.assign(actor, foot);
      delete actor.rigidFeet;
      delete actor.rigidWalker;
      step(20);
      const id = parkedNativeId(index), native = city.physics!.engine.vehicles.find(vehicle => vehicle.id === id)!;
      t.diagnostic(`parking slot ${index}, trim ${bay.model}, chassis ${native.body.handle}`);
      assert.equal(city.carAction(actor, traffic), 'enter', JSON.stringify({ actor, bay }));
      assert.equal(city.interact(actor, traffic), 'entered-car');
      step(3);
      assert.equal(city.driving().vehicleId, parkedSaveId(index));
      assert.equal(city.physics!.engine.vehicles.find(vehicle => vehicle.id === id), native);
      assert.equal(city.interact(actor, traffic), 'exited-car');
    }
  } finally {
    city.physics!.engine.dispose();
  }
});

test('the mapped walk, building and curb bound paving at the architecture university',()=>{
  const square=district(), building=square.buildings.find(b=>b.id==='way/29110443');
  assert.ok(building);
  const apron=[...frontagePaving({...square,buildings:[building]})].flat();
  assert.ok(apron.some(p=>insideRing(25,-267,p)), 'paving should reach between the original walk and the facade');
  assert.ok(apron.some(p=>insideRing(20.4,-267,p)), 'paving should extend to the street side of the walk');
  assert.ok(!apron.some(p=>insideRing(17,-267,p)), 'the road retains its own material');
  assert.ok(!apron.some(p=>insideRing(55,-200,p)), 'the Opera grounds must not be filled by this frontage');
  const crossing=square.paths.find(p=>p.id.startsWith('way/448509197'));
  assert.ok(crossing);
  assert.equal(wayCover(crossing,true),'asphalt');
  assert.equal(wayCover({...crossing,surface:'fine_gravel'},true),'soil');
  assert.equal(wayCover({...crossing,surface:'grass'},true),'grass');
});

test('the mapped paving reaches City Hall across the narrow frontage without filling the broad road verge',()=>{
  const cell=JSON.parse(readFileSync('apps/web/public/world/p2/cells/c0_0.json','utf8')) as Square;
  const building=cell.buildings.find(b=>b.id==='way/29160127');
  assert.ok(building);
  const pads=[...frontagePaving({...cell,buildings:[building]})].flat();
  assert.ok(pads.some(p=>insideRing(86.6,40,p)));
  assert.ok(!pads.some(p=>insideRing(78.5,40,p)));
});

test('the academy median holds two diagonal rows and leaves the adjacent avenue lanes open',()=>{
  const square=district();
  const area=square.surfaces.find(s=>s.id===academyParkingId)!,a=academyParking(square.surfaces)!;
  const map=new StreetMap(square),roads=square.roads.filter(r=>r.kind==='primary'&&r.name==='Красный проспект');
  const vertices=(makeRoadscape(square).getObjectByName('Academy angled parking bays') as T.Mesh).geometry.getAttribute('position');
  assert.ok(vertices.count>500);
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),z=vertices.getZ(i);
    assert.ok(insideSurface(x,z,area));assert.ok(!a.onIsland(x,z));
    for(const road of roads)for(let j=1;j<road.points.length;j++)assert.ok(segmentDistance(x,z,road.points[j-1],road.points[j])>road.width/2);
  }
  for(const station of [16,52,94,147]){
    const [x,z]=a.at(station,0);assert.equal(map.elevation(x,z),academyIslandTop);
    for(const side of [-1,1]){
      const [px,pz]=a.at(station,side*3);assert.ok(map.elevation(px,pz)<academyIslandTop);
      assert.ok(map.open(px,pz,.9));
    }
  }
});

test('only six inferred stands disappear near Potaninskaya; contact supports and mapped lamps still render',()=>{
  const data=JSON.parse(readFileSync('apps/web/public/world/transit/north-corridor.json','utf8'));
  const furniture=northStreetFurniture(data);furniture.update(-52,-570,()=>0);
  const post=furniture.group.getObjectByName('pole') as T.InstancedMesh;
  const matrix=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3(),stands:number[][]=[];
  for(let i=0;i<post.count;i++){post.getMatrixAt(i,matrix);matrix.decompose(p,q,s);stands.push([p.x,p.z,s.y]);}
  const expected=[[-40.35,-537.09],[-48.95,-584.31],[-57.53,-631.48],[-57.59,-544.59],[-66.13,-591.82],[-74.95,-639.17]];
  for(const [x,z] of expected)assert.ok(!stands.some(([px,pz,h])=>Math.abs(h-8.2)<.01&&Math.hypot(px-x,pz-z)<.4));
  assert.ok(stands.some(([x,z,h])=>Math.hypot(x+39.40,z+532.18)<.5&&Math.abs(h-6.85)<.01));
  assert.ok(stands.some(([x,z,h])=>z< -660&&Math.abs(h-8.2)<.01));
  const withPoint=northStreetFurniture({...data,points:[...data.points,{kind:'street-lamp',position:expected[0]}]});
  withPoint.update(-52,-570,()=>0);assert.equal(withPoint.stats().instances,furniture.stats().instances+2);
});

test('native sedan drives past the academy on both sides and settles in either angled parking row',async()=>{
  await initRigidPhysics();
  const square=district(),map=new StreetMap(square),a=academyParking(square.surfaces)!;
  const roads=square.roads.filter(r=>r.kind==='primary'&&r.name==='Красный проспект');
  for(const side of [-1,1]){
    for(const parked of [false,true]){
      const [x,z]=a.at(parked?72:side===1?143:22,side*(parked?3.24:14));
      const yaw=parked?a.yaw+side*75*Math.PI/180:a.yaw+(side===1?Math.PI:0);
      const physics=new CityRigidPhysics(map,()=>true,undefined,(u,v)=>map.ground(u,v));
      let nearestIsland=Infinity,nearestLane=Infinity;
      try{
        const start={x,z,yaw,speed:parked?0:10};
        let focus={x,z};
        for(let i=0;i<(parked?180:420);i++){
          physics.begin(focus);physics.drive('audit',start,{throttle:parked?0:.12,brake:parked?1:0,steer:0});physics.step(1/60);
          const f=physics.frame('audit')!;focus=f.position;
          const longitudinal=Math.sin(f.yaw)*Math.sin(a.yaw)+Math.cos(f.yaw)*Math.cos(a.yaw);
          const lateral=Math.sqrt(Math.max(0,1-longitudinal*longitudinal));
          const [ax,az]=a.at(0,0);
          const gap=Math.abs((focus.x-ax)*Math.cos(a.yaw)-(focus.z-az)*Math.sin(a.yaw))-sedan.bodyHalfLength*lateral-sedan.bodyHalfWidth*Math.abs(longitudinal)-.66;
          nearestIsland=Math.min(nearestIsland,gap);
          if(parked && i===179)for(const longitudinal of [-sedan.bodyHalfLength,sedan.bodyHalfLength])for(const lateral of [-sedan.bodyHalfWidth,sedan.bodyHalfWidth]){
            const cx=focus.x+longitudinal*Math.sin(f.yaw)+lateral*Math.cos(f.yaw),cz=focus.z+longitudinal*Math.cos(f.yaw)-lateral*Math.sin(f.yaw);
            assert.ok(map.drivingOpen(cx,cz,.02));
            for(const road of roads)for(let j=1;j<road.points.length;j++)nearestLane=Math.min(nearestLane,segmentDistance(cx,cz,road.points[j-1],road.points[j])-road.width/2);
          }
        }
        const final=physics.frame('audit')!,travel=Math.hypot(focus.x-x,focus.z-z);
        assert.ok(nearestIsland>0);
        assert.equal(final.wheels.filter(w=>w.planted).length,4);
        if(parked){assert.ok(travel<.3);assert.ok(nearestLane>0);assert.ok(Math.abs(final.speed)<.1);}
        else assert.ok(travel>50);
        console.log(JSON.stringify({side,parked,travel,nearestIsland,nearestLane:parked?nearestLane:undefined,speed:final.speed,planted:final.wheels.filter(w=>w.planted).length}));
      }finally{physics.engine.dispose();}
    }
  }
});
