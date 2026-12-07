import Rapier from 'rapier-rigid';
import { gunzipSync } from 'node:zlib';
import { regionalGroundWays, roadContext, roadFaces, roadStrips } from '../../packages/world/regional-road';
import { buildingDatum, footbridgeStructure, foundationEdge, roadBridgeSections, terrainTriangles } from '../../packages/world/physical-terrain';
import assert from 'node:assert/strict';
import { open, readFile } from 'node:fs/promises';
import { OblastStream, type OblastCatalog } from '../../packages/world/oblast-stream';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { aerialTileBudget, RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { StreetMap, insideRing, insideSurface, polyBounds, type Point } from '../../packages/world/area';
import { entranceRuns, streetMetroMouths } from '../../packages/world/metro-entrances';
import { landmarkLocal, landmarkWorld, operaDoorWallX, operaPlacement } from '../../packages/world/street-levels';
import { createDriving } from '../../packages/simulation/driving';
import { createCitySession, createDrivingGround } from '../../packages/simulation/city-session';
import type { PassengerNetwork } from '../../packages/simulation/passenger';
import { spawnWalker, step } from '../../packages/simulation/walk';
import { createSnapshot, parseSave, exportSave } from '../../packages/simulation/save';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { initRigidPhysics, rigidSedan } from '../../packages/simulation/rigid-world';
import { segmentDistance } from '../../packages/world/area';
import { aerialTerrainGeometry } from '../../packages/render/aerial-terrain';
import { RegionalTile } from '../../packages/world/regional-tile';
import { avenueInfill, groundRectangle, roadStripRing } from '../../packages/render/surface-partition';
import { centralAvenuePavement } from '../../packages/render/roadscape';
import { groundOrder, terrainColors } from '../../packages/render/regional-scene';
import { regionalGreen } from '../../packages/render/regional-green';
import * as T from 'three';

const base = new URL('https://regression.test/world/');
const manifest = JSON.parse(readFileSync('apps/web/public/world/region/manifest.json','utf8')) as RegionalManifest;
const files:typeof fetch = async (input, init) => {
  init?.signal?.throwIfAborted();
  const url=new URL(input instanceof Request ? input.url : input);
  return new Response(await readFile('apps/web/public'+url.pathname));
};
const old = await loadStreamedSquare(new URL('p2/manifest.json',base), {fetch:files});
const size=(n:number)=>Math.round(n/1048576*100)/100;
function create(get=files) {
  const map = new StreetMap(old.world);
  const region = new RegionalWorld(manifest,new URL('region/manifest.json',base),map,get);
  map.regional=region;
  return {region,map};
}

test('real airport and Akademgorodok roads stream through bounded residency with shared DEM seams', async t=>{
  const {region,map}=create();
  const traces=JSON.parse(readFileSync('tests/fixtures/regional-routes.json','utf8')) as
    Record<string,{lengthM:number;endpointGapM:number;points:Point[]}>;
  const baseline=process.memoryUsage().rss;
  let peak=baseline, observations=0, seamPairs=0;
  for (const [id, route] of Object.entries(traces)) {
    assert.ok(route.lengthM>15000 && route.endpointGapM<2500,id);
    let previous:Point|undefined, lastKey='';
    for (const [x,z] of route.points) {
      const key=Math.floor(x/128)+','+Math.floor(z/128);
      if (key===lastKey) continue;
      lastKey=key;
      region.update(x,z);
      await region.settled();
      assert.ok(map.covered(x,z),id+' uncovered '+[x,z]);
      assert.ok(Number.isFinite(map.elevation(x,z)));
      if (!map.legacyCovered(x,z)) assert.ok(region.tileAt(x,z),id+' missing physics');
      if (previous) {
        const [px,pz]=previous, a=region.tileAt(px,pz), b=region.tileAt(x,z);
        if (a && b && a!==b) {
          const aa=a.data.bounds,bb=b.data.bounds;
          if (aa.minZ===bb.minZ || aa.minX===bb.minX) {
            const sx=aa.minX===bb.minX?x:Math.max(aa.minX,bb.minX);
            const sz=aa.minZ===bb.minZ?z:Math.max(aa.minZ,bb.minZ);
            assert.ok(Math.abs(a.terrain(sx,sz)-b.terrain(sx,sz))<.02,id+' terrain seam');
            seamPairs++;
          }
        }
      }
      peak=Math.max(peak,process.memoryUsage().rss);
      previous=[x,z];observations++;
    }
  }
  assert.ok(seamPairs>=10);
  assert.equal(region.metrics.peakInFlight,2);
  assert.ok(region.metrics.peakResident<=4 && region.metrics.evictions>=20);
  assert.equal(region.metrics.failures,0);
  t.diagnostic(JSON.stringify({observations,seamPairs,metrics:region.metrics,baselineRssMiB:size(baseline),peakRssMiB:size(peak)}));
});

test('normal walking and sedan collision cross a real former district boundary on the airport route',async t=>{
  const {region,map}=create();
  const route:Point[]=JSON.parse(readFileSync('tests/fixtures/regional-routes.json','utf8')).tolmachevo.points;
  let seam:Point|undefined, yaw=0;
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i];
    if(!map.legacyCovered(...a) || map.legacyCovered(...b))continue;
    let lo=0,hi=1;
    for(let j=0;j<22;j++){
      const mid=(lo+hi)/2;
      if(map.legacyCovered(a[0]+mid*(b[0]-a[0]),a[1]+mid*(b[1]-a[1])))lo=mid;else hi=mid;
    }
    const x=a[0]+lo*(b[0]-a[0]),z=a[1]+lo*(b[1]-a[1]);
    region.update(x,z);await region.settled();
    yaw=Math.atan2(b[0]-a[0],b[1]-a[1]);
    if (Array.from({length:16},(_,j)=>j-5).every(d=>map.drivingOpen(x+Math.sin(yaw)*d,z+Math.cos(yaw)*d,1))) {
      seam=[x,z];break;
    }
  }
  assert.ok(seam,'no traversable legacy crossing');
  const x=seam[0]-Math.sin(yaw)*4,z=seam[1]-Math.cos(yaw)*4;
  const actor={...spawnWalker(map),x,z,cameraYaw:yaw,yaw};
  for(let i=0;i<200;i++) step(actor,{turn:0,side:0,forward:1,run:true},map,1/60);
  assert.ok(!map.legacyCovered(actor.x,actor.z) && Math.hypot(actor.x-x,actor.z-z)>10);
  const car=createDriving({vehicle:{vehicleId:'route-test',x,z,yaw},isBlocked:(cx,cz,r)=>!map.drivingOpen(cx,cz,r),
    ...createDrivingGround(map,[])});
  assert.ok(car.restore({...car.snapshot(),occupied:true,speed:0}));
  for(let i=0;i<140;i++)car.step(1/60,{throttle:1,steer:0,brake:0});
  const parked=car.snapshot();
  assert.ok(!map.legacyCovered(parked.x,parked.z));
  assert.ok(Math.hypot(parked.x-x,parked.z-z)>6);
  t.diagnostic(JSON.stringify({oldBoundary:seam,walker:[actor.x,actor.z],car:[parked.x,parked.z],speed:parked.speed}));
});

test('corrupt remote tile blocks entry, explicit retry repairs it, regional jump height survives save',async ()=>{
  let damaged=true;
  const {region,map}=create(async(input,init)=>{
    if(damaged && String(input).includes('/geometry/'))return new Response('corrupt');
    return files(input,init);
  });
  const [x,z]=manifest.anchors.find(a=>a.id==='akademgorodok')!.position;
  await assert.rejects(region.prepare([{x,z}]));
  assert.equal(map.covered(x,z),false);
  damaged=false;
  await region.prepare([{x,z}]);
  assert.ok(map.covered(x,z));
  const tile=region.tileAt(x,z)!;
  const road=tile.data.roads.find(way=>!way.bridge && way.points.length>1)!;
  const actor={...spawnWalker(map),x:road.points[0][0],z:road.points[0][1],jumpElapsed:.1,
    flightBase:map.elevation(...road.points[0])};
  const save=createSnapshot({...actor,worldRelease:'lenin-square-p1.1',locale:'ru'});
  assert.equal(parseSave(exportSave(save)).flightBase,actor.flightBase);
});

test('northern bypass bridge carries the car over blocked Ob water at its modeled deck height',async t=>{
  const {region,map}=create();
  const [x,z]=manifest.anchors.find(a=>a.id==='bypass-ob')!.position;
  await region.prepare([{x,z}]);
  const tile=region.tileAt(x,z)!;
  const deck=tile.data.roads.find(w=>w.id.startsWith('way/26446929@'));
  assert.ok(deck?.bridge && deck.deckHeightsM?.length===deck.points.length);
  assert.ok(map.drivingOpen(x,z,.9));
  assert.equal(map.ground(x,z),'asphalt');
  const height=map.elevation(x,z), water=tile.terrain(x,z);
  assert.ok(height>water+.5,'positive bridge clearance '+[height,water]);
  const banks=Array.from({length:64},(_,i)=>[x+40*Math.cos(i*Math.PI/32),z+40*Math.sin(i*Math.PI/32)] as Point);
  assert.ok(banks.some(p=>!map.drivingOpen(...p,.9)),'river collision beside deck');
  t.diagnostic(JSON.stringify({bridge:deck.id,terrainM:water,deckM:height,clearanceM:height-water}));
});

test('native bypass deck remains under a moving body across tile eviction and coordinate rebase', async t => {
  await initRigidPhysics();
  const { region, map } = create();
  const [x, z] = manifest.anchors.find(anchor => anchor.id === 'bypass-ob')!.position;
  await region.prepare([{ x, z }]);
  const tile = region.tileAt(x, z)!;
  const candidates = tile.data.roads.flatMap(way => way.bridge && way.deckHeightsM ? way.points.slice(1).map((b, i) => {
    const a = way.points[i];
    return { gap: segmentDistance(x, z, a, b), yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }) : []);
  const lane = candidates.sort((a, b) => a.gap - b.gap)[0];
  assert.ok(lane && lane.gap < 5);
  const ground = createDrivingGround(map, old.runtimeRoads ?? []);
  const world = new CityRigidPhysics(map, (u, v) => map.legacyCovered(u, v), region, ground.surfaceAt);
  try {
    const seed = { x, z, yaw: lane.yaw, speed: 0 }, stop = { throttle: 0, steer: 0, brake: 1 };
    for (let i = 0; i < 120; i++) {
      world.begin(seed);
      world.drive('bridge-car', seed, stop);
      world.step(1 / 60);
    }
    const standing = world.frame('bridge-car')!;
    const groundY = map.elevation(standing.position.x, standing.position.z);
    assert.ok(groundY - tile.terrain(x, z) > 12, 'the draped road and river bed are separate surfaces');
    assert.equal(standing.wheels.filter(wheel => wheel.planted).length, 4);
    assert.ok(Math.abs(standing.position.y - rigidSedan.centerHeight - groundY) < 0.12, JSON.stringify({ standing, groundY }));
    const car = world.drive('bridge-car', seed, stop)!;
    car.body.setLinvel({ x: 2.5, y: 1.3, z: -3.2 }, true);
    car.body.setAngvel({ x: 0.5, y: -0.3, z: 0.2 }, true);
    const before = world.frame('bridge-car')!;
    const [farX, farZ] = manifest.anchors.find(anchor => anchor.id === 'tolmachevo')!.position;
    await region.prepare([{ x: farX, z: farZ }]);
    assert.ok(!region.resident.has(tile.id), 'the street renderer released the original bridge tile');
    world.begin({ x: farX, z: farZ });
    const after = world.frame('bridge-car')!;
    assert.deepEqual(after.velocity, before.velocity);
    assert.deepEqual(after.spin, before.spin);
    assert.deepEqual(after.rotation, before.rotation);
    assert.ok(Math.hypot(before.position.x - after.position.x, before.position.y - after.position.y,
      before.position.z - after.position.z) < 0.003);
    assert.ok(world.terrain.stats.retainedTiles >= 1);
    car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (let i = 0; i < 90; i++) {
      world.begin({ x: farX, z: farZ });
      world.drive('bridge-car', seed, stop);
      world.step(1 / 60);
    }
    const separated = world.frame('bridge-car')!;
    assert.equal(separated.wheels.filter(wheel => wheel.planted).length, 4);
    assert.ok(Math.abs(separated.position.y - standing.position.y) < 0.025);
    t.diagnostic(JSON.stringify({ groundY, contactWheels: standing.wheels.length, centerY: standing.position.y,
      separationM: Math.hypot(x - farX, z - farZ), ...world.terrain.stats }));
    world.remove('bridge-car');
    world.begin({ x: farX, z: farZ });
    assert.equal(world.terrain.stats.retainedTiles, 0);
  } finally { world.engine.dispose(); }
});

test('the native pedestrian descends the real Lenin Square entrance steps below the surrounding paving', async t => {
  await initRigidPhysics();
  const { region, map } = create();
  const site = streetMetroMouths.find(mouth => mouth.id === 'lenin-2')!;
  const [{ a: [x, z], tx, tz }] = entranceRuns(site);
  const ground = createDrivingGround(map, old.runtimeRoads ?? []);
  const world = new CityRigidPhysics(map, (u, v) => map.legacyCovered(u, v), region, ground.surfaceAt);
  try {
    const yaw = Math.atan2(tx, tz);
    let actor = { x: x - tx, z: z - tz, yaw };
    for (let i = 0; i < 480; i++) {
      world.begin(actor);
      world.pedestrian(actor, { x: tx * 1.2, y: 0, z: tz * 1.2 }, false);
      world.step(1 / 60);
      const pose = world.pedestrianFrame()!;
      actor = { x: pose.position.x, z: pose.position.z, yaw };
      const traveled = (actor.x - x) * tx + (actor.z - z) * tz;
      if (traveled < 3.9 || !pose.grounded) continue;
      assert.equal(pose.mode, 'standing');
      assert.ok(pose.foot.y < -0.65 && pose.foot.y > -2.5, JSON.stringify(pose));
      assert.ok(Math.abs(pose.foot.y - map.elevation(actor.x, actor.z)) < 0.45, JSON.stringify(pose));
      t.diagnostic(JSON.stringify({ traveled, foot: pose.foot, mapY: map.elevation(actor.x, actor.z) }));
      return;
    }
    assert.fail('The street capsule did not cross the opening: ' + JSON.stringify(world.pedestrianFrame()));
  } finally { world.engine.dispose(); }
});

test('a stationary legacy chassis recovered from below the actual parking surface supports four wheels and drives', async t => {
  await initRigidPhysics();
  const { region, map } = create();
  const ground = createDrivingGround(map, old.runtimeRoads ?? []);
  const world = new CityRigidPhysics(map, (u, v) => map.legacyCovered(u, v), region, ground.surfaceAt);
  const x = 12, z = -233, yaw = 0.1972222054753599;
  const parked = { x, z, yaw, speed: 0, rigid: { y: map.elevation(x, z) - 0.23, steering: 0,
    orientation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 } } };
  try {
    const control = { throttle: 0, steer: 0, brake: 0 };
    world.begin(parked);
    world.drive('owned/starter', parked, control);
    assert.ok(world.frame('owned/starter')!.position.y > map.elevation(x, z) + 0.40);
    for (let i = 0; i < 100; i++) {
      world.begin(parked);
      world.drive('owned/starter', parked, control);
      world.step(1 / 60);
    }
    assert.equal(world.frame('owned/starter')!.wheels.filter(wheel => wheel.planted).length, 4);
    for (let i = 0; i < 135; i++) {
      world.begin(parked);
      world.drive('owned/starter', parked, { ...control, throttle: 1 });
      world.step(1 / 60);
    }
    const driven = world.frame('owned/starter')!;
    assert.ok(driven.speed > 3 && Math.hypot(driven.position.x - x, driven.position.z - z) > 3, JSON.stringify(driven));
    assert.ok(driven.wheels.every(wheel => [wheel.x,wheel.y,wheel.z,wheel.roll,wheel.steering].every(Number.isFinite)));
    t.diagnostic(JSON.stringify({ speed: driven.speed, displacement: Math.hypot(driven.position.x - x, driven.position.z - z) }));
  } finally { world.engine.dispose(); }
});

test('the native pedestrian climbs the Opera House stairs and stops against the recessed wall', async t => {
  await initRigidPhysics();
  const { region, map } = create();
  const ground = createDrivingGround(map, old.runtimeRoads ?? []);
  const world = new CityRigidPhysics(map, (u, v) => map.legacyCovered(u, v), region, ground.surfaceAt);
  const [x, z] = landmarkWorld(operaPlacement, -90, 1.1);
  const yaw = Math.PI / 2 + operaPlacement.yaw;
  let actor = { x, z, yaw };
  try {
    for (let i = 0; i < 18 * 60; i++) {
      world.begin(actor);
      const speed = i < 17 * 60 ? 1.52 : 0;
      world.pedestrian(actor, { x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed }, false);
      world.step(1 / 60);
      const { position } = world.pedestrianFrame()!;
      actor = { ...position, yaw };
    }
    const frame = world.pedestrianFrame()!, where = landmarkLocal(operaPlacement, actor.x, actor.z);
    const detail = JSON.stringify({ where, foot: frame.foot, velocity: frame.velocity, grounded: frame.grounded });
    assert.ok(frame.grounded && Math.abs(frame.foot.y - 0.98) < 0.025, detail);
    assert.ok(where.x > operaDoorWallX - 0.38 && where.x < operaDoorWallX - 0.20, detail);
    assert.equal(Math.hypot(frame.velocity.x, frame.velocity.z), 0, detail);
    t.diagnostic(detail);
  } finally { world.engine.dispose(); }
});

test('the city capsule jumps from a legacy running save onto the parked starter bonnet', async t => {
  await initRigidPhysics();
  const { region, map } = create();
  const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json', 'utf8')) as PassengerNetwork;
  const city = createCitySession({ ...old, streetMap: map }, map, network, { id: 'starter-car', position: [12, -233], headingDeg: 168.7 },
    old.runtimeRoads ?? [], ground => new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), region, ground.surfaceAt));
  const car = city.starterDriving(), sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), yaw = Math.atan2(-sin, -cos);
  const actor = Object.assign(spawnWalker(map), { x: car.x + sin * 3.17, z: car.z + cos * 3.17,
    yaw, cameraYaw: yaw, velocityX: -sin * 4.2, velocityZ: -cos * 4.2 });
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const saved = createSnapshot({ ...actor, worldRelease: 'native-bonnet', locale: 'en', driving: car });
  const prepared = city.prepare(parseSave(exportSave(saved)));
  assert.ok(prepared);
  city.restore(prepared, actor, traffic);
  const controls = { throttle: 0, steer: 0, brake: 0 };
  let peak = -Infinity;
  const samples = [];
  try {
    for (let i = 0; i < 96; i++) {
      city.tick(actor, { side: 0, forward: 1, turn: 0, run: true, jump: i === 0 }, controls, 1 / 60, traffic);
      const frame = city.physics?.pedestrianFrame();
      if (frame) peak = Math.max(peak, frame.foot.y);
      if (i % 8 === 0) samples.push({ i, x: actor.x, z: actor.z, y: frame?.foot.y, mode: frame?.mode,
        speedY: frame?.velocity.y, jumpElapsed: actor.jumpElapsed });
      if (actor.vehicleRide?.deck === 'bonnet') {
        const deckHeight = actor.vehicleRide.height;
        const saved = createSnapshot({ ...actor, worldRelease: 'native-bonnet', locale: 'en',
          driving: city.starterDriving(), passenger: city.passenger() });
        const file = parseSave(exportSave(saved));
        const reopened = city.prepare(file);
        assert.ok(reopened && file.driving?.rigid);
        const resumedActor = { ...actor };
        delete resumedActor.vehicleRide;
        const idle = { side: 0, forward: 0, turn: 0, run: false };
        // The still-moving suspension settles after landing in an uninterrupted run too.
        for (let tick = 0; tick < 12; tick++) city.tick(actor, idle, controls, 1 / 60, traffic);
        const continuousDeck = actor.vehicleRide;
        assert.ok(continuousDeck?.deck === 'bonnet');
        city.restore(reopened, resumedActor, traffic);
        assert.deepEqual(city.starterDriving().rigid, file.driving.rigid);
        for (let tick = 0; tick < 12; tick++) city.tick(resumedActor, idle, controls, 1 / 60, traffic);
        const restoredDeck = resumedActor.vehicleRide as typeof continuousDeck | undefined;
        assert.ok(restoredDeck?.deck === 'bonnet' && Math.abs(restoredDeck.height - continuousDeck.height) < 0.015,
          JSON.stringify({ deckHeight, continuousDeck, restoredDeck, rigid: city.starterDriving().rigid, saved: file.driving.rigid }));
        t.diagnostic(JSON.stringify({ landedTick: i, peak, deckHeight, continuousHeight: continuousDeck.height,
          restoredHeight: restoredDeck.height }));
        return;
      }
    }
    assert.fail('The actual seat-area capsule missed the starter bonnet: ' + JSON.stringify({ peak, samples }));
  } finally { city.physics!.engine.dispose(); }
});

test('the normal city session carries a passenger on the physical route bus and resumes its exact body', async t => {
  await initRigidPhysics();
  const { region, map } = create();
  const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json', 'utf8')) as PassengerNetwork;
  const district = { ...old, streetMap: map };
  const city = createCitySession(district, map, network, { id: 'starter-car', position: [12, -233], headingDeg: 168.7 },
    old.runtimeRoads ?? [], ground => new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), region, ground.surfaceAt));
  const actor = spawnWalker(map);
  const [x, z] = network.bus.stops[0].boarding!;
  Object.assign(actor, { x, z });
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const controls = { throttle: 0, steer: 0, brake: 0 }, motion = { side: 0, forward: 0, turn: 0, run: false };
  try {
    assert.equal(city.interact(actor, traffic), 'board');
    let loaded = false;
    for (let i = 0; i < 120 * 60; i++) {
      city.tick(actor, motion, controls, 1 / 60, traffic);
      const ride = city.passenger();
      if (!loaded && ride.elapsed > 10) {
        assert.ok(ride.serviceBus && Math.hypot(ride.serviceBus.rigid.velocity.x, ride.serviceBus.rigid.velocity.z) > 1);
        const saved = createSnapshot({ ...actor, worldRelease: 'native-bus', locale: 'en',
          driving: city.starterDriving(), passenger: ride });
        const restored = city.prepare(parseSave(exportSave(saved)));
        assert.ok(restored);
        city.restore(restored, actor, traffic);
        assert.deepEqual(city.passenger().serviceBus, ride.serviceBus);
        loaded = true;
      }
      if (ride.zone !== 'arrived') continue;
      assert.equal(city.interact(actor, traffic), 'alight');
      const stop = network.bus.stops[1];
      const [endX, endZ] = stop.streetSpawn ?? stop.boarding ?? stop.position;
      assert.ok(Math.hypot(actor.x - endX, actor.z - endZ) < 0.05);
      assert.ok(loaded);
      t.diagnostic(JSON.stringify({ arrivedAt: ride.clock, body: ride.serviceBus, exit: [actor.x, actor.z] }));
      return;
    }
    assert.fail('The street bus did not complete the trip ' + JSON.stringify({ ride: city.passenger(),
      body: city.physics?.report().vehicles.find(vehicle => vehicle.id === 'service/' + network.bus.id) }));
  } finally { city.physics!.engine.dispose(); }
});

test('long relocation cancels stale HTTP requests and prevents late installation', async ()=>{
  const airport=manifest.anchors.find(a=>a.id==='tolmachevo')!, akadem=manifest.anchors.find(a=>a.id==='akademgorodok')!;
  let delay=true, cancelled=0;
  const {region,map}=create(async (input,init)=>{
    if (delay) {
      return new Promise<Response>((_resolve,reject)=>{
        init!.signal!.addEventListener('abort',()=>{cancelled++;reject(new DOMException('Aborted','AbortError'));},{once:true});
      });
    }
    return files(input,init);
  });
  region.update(...airport.position);
  assert.equal(map.covered(...airport.position),false);
  delay=false;
  region.update(...akadem.position);
  await region.settled();
  assert.ok(cancelled>=2);
  assert.ok(map.covered(...akadem.position));
  assert.equal(map.covered(...airport.position),false);
  assert.equal(region.resident.has(airport.tileId),false);
  assert.equal(region.metrics.failures,0);
});

const oblastUrl=new URL('oblast/catalog.json',base);
function province(get:typeof fetch) {
  const map=new StreetMap(old.world);
  const catalog=JSON.parse(readFileSync('apps/web/public/world/oblast/catalog.json','utf8')) as OblastCatalog;
  const stream=new OblastStream(catalog,oblastUrl,get);
  const region=new RegionalWorld(manifest,new URL('region/manifest.json',base),map,get,stream);
  map.regional=region;
  return {region,stream,map,catalog};
}
const ranges:typeof fetch=async(input,init)=>{
  const range=new Headers(init?.headers).get('Range');
  if (!range) return files(input,init);
  const match=/^bytes=(\d+)-(\d+)$/.exec(range)!;
  const a=Number(match[1]),b=Number(match[2]);
  const file=await open('apps/web/public'+new URL(String(input)).pathname);
  try {
    const data=Buffer.alloc(b-a+1);
    const [{size},{bytesRead}]=await Promise.all([file.stat(),file.read(data,0,data.length,a)]);
    assert.equal(bytesRead,data.length);
    return new Response(data,{status:206,headers:{'Content-Range':'bytes '+a+'-'+b+'/'+size}});
  } finally {await file.close();}
};
type OblastControl={tileId:string;position:Point;yaw:number;fromKargatM:number|null;samples:Point[]};
const oblastControls=()=>JSON.parse(readFileSync('tests/fixtures/oblast-routes.json','utf8')) as Record<string,OblastControl>;

test('turning away cancels speculative detail while the actual touchdown patch remains prepared', {timeout:12000}, async t=>{
  let sawPrefetch!:()=>void;
  const started=new Promise<void>(resolve=>{sawPrefetch=resolve;});
  let cancelled=false;
  const {region,map}=create(async(input,init)=>{
    if (String(input).includes('/geometry/r1_-3.')) {
      sawPrefetch();
      return new Promise<Response>((_,reject)=>init!.signal!.addEventListener('abort',()=>{
        cancelled=true; reject(init!.signal!.reason);
      },{once:true}));
    }
    return files(input,init);
  });
  const x=500,z=-5120;
  const flight={y:75,velocityX:100,velocityY:0,velocityZ:0};
  region.update(x,z,flight);
  await started;
  region.update(x,z,{...flight,velocityX:-100,velocityY:-8});
  await region.settled();
  await region.overview.settled();
  assert.ok(cancelled && region.metrics.cancellations>0);
  assert.ok(!region.resident.has('r1_-3'));
  assert.ok(map.covered(x,z,12),'real terrain and obstacle data below the aircraft');
  assert.ok(map.covered(x-600,z,12),'descending approach prepared across the tile line');
  assert.ok(region.metrics.peakResident<=aerialTileBudget);
  assert.equal(region.metrics.failures,0);
  assert.ok(region.overview.resident.size>0);
  region.update(x,z);
  assert.ok(map.covered(x,z,12));
  assert.equal(region.overview.resident.size,0);
  t.diagnostic(JSON.stringify({detail:region.metrics,overview:region.overview.metrics}));
});

test('aerial waypoints across the oblast cap visual and collision data independently', async t=>{
  const {region,map}=province(ranges);
  const controls=Object.values(oblastControls());
  const [first,...waypoints]=controls;
  const air={y:700,velocityX:-55,velocityY:0,velocityZ:24};
  region.update(...first.position,air);
  await Promise.all([region.settled(),region.overview.settled()]);
  const distanceHigh=region.flightView!.range;
  assert.ok(distanceHigh>=20000);
  assert.ok(region.overview.resident.size>1);
  const [x,z]=first.position;
  assert.ok(!map.covered(x-15000,z,12),'overview pages provide visual coverage only');
  for (const control of waypoints) {
    region.update(...control.position,air);
    await Promise.all([region.settled(),region.overview.settled()]);
    assert.ok(map.covered(...control.position,12));
    assert.ok(region.resident.size<=aerialTileBudget);
  }
  const touchdown=waypoints.at(-1)!.position;
  region.update(...touchdown,{...air,y:map.elevation(...touchdown)+45,velocityY:-4});
  await region.settled();
  assert.ok(region.flightView!.range<distanceHigh/2);
  assert.ok(map.covered(...touchdown,12));
  region.update(...touchdown);
  await Promise.all([region.settled(),region.overview.settled()]);
  assert.equal(region.overview.resident.size,0);
  assert.ok(map.drivingOpen(...touchdown,.9));
  assert.ok(region.metrics.peakInFlight<=2 && region.metrics.peakResident<=aerialTileBudget);
  assert.ok(region.overview.metrics.peakInFlight<=2 && region.overview.metrics.peakResident<=9);
  assert.ok(region.metrics.evictions>=waypoints.length && region.overview.metrics.evictions>=waypoints.length);
  assert.equal(region.metrics.failures+region.overview.metrics.failures,0);
  t.diagnostic(JSON.stringify({waypoints:controls.length,detail:region.metrics,overview:region.overview.metrics}));
});

test('overview mesh uses the exact detailed edge height including between its coarse nodes', async t=>{
  const {region}=create();
  region.update(500,-5120,{y:450,velocityX:0,velocityY:0,velocityZ:0});
  await Promise.all([region.settled(),region.overview.settled()]);
  const tile=region.resident.get('r0_-3')!;
  const page=region.overview.resident.get('q0_-1')!;
  assert.ok(tile && page);
  const mesh=aerialTerrainGeometry(region,page,new Map([[tile.id,tile]]));
  const vertices=mesh.getAttribute('position');
  const edge=tile.data.bounds.maxX;
  const used=new Set(Array.from(mesh.getIndex()!.array));
  let points=0, residualM=0;
  for (const i of used) {
    const x=vertices.getX(i)+page.x,z=vertices.getZ(i)+page.z;
    if (x!==edge || z<=tile.data.bounds.minZ || z>=tile.data.bounds.maxZ) continue;
    residualM=Math.max(residualM,Math.abs(vertices.getY(i)-tile.terrain(x,z)));
    points++;
  }
  assert.ok(points>=60,'intermediate 32 m edge vertices represented in the coarse mesh');
  assert.ok(residualM<.0001,'the joined meshes agree to float32 precision');
  mesh.dispose();
  t.diagnostic(JSON.stringify({points,residualM}));
});

test('a partly covered detailed tile replaces only its actual footprint in the overview',()=>{
  const {region}=create();
  const bounds={minX:0,minZ:0,maxX:2048,maxZ:2048};
  const tile=new RegionalTile({id:'r0_0',schemaVersion:1,bounds,coverage:[groundRectangle(0,0,256,512)],
    buildings:[],surfaces:[],roads:[],paths:[],rail:[],points:[]},
  new Uint16Array(65*65).fill(Math.round(manifest.referenceHeightM*100)),manifest.referenceHeightM,()=>1);
  const buffer=new ArrayBuffer(65*65*2+64*64);
  new Uint8Array(buffer)[65*65*2]=6;
  const page={x:0,z:0,buffer,silhouettes:0,hydroTiles:0};
  const geometry=aerialTerrainGeometry(region,page,new Map([[tile.id,tile]]),[]);
  try {
    const vertices=geometry.getAttribute('position'),triangles=geometry.getIndex()!.array;
    let area=0;
    for(let i=0;i<triangles.length;i+=3) {
      const [a,b,c]=[triangles[i],triangles[i+1],triangles[i+2]];
      assert.ok([a,b,c].every(v=>vertices.getX(v)>=256));
      const [ax,az]=[vertices.getX(a),vertices.getZ(a)];
      area+=Math.abs((vertices.getX(b)-ax)*(vertices.getZ(c)-az)-(vertices.getZ(b)-az)*(vertices.getX(c)-ax))/2;
    }
    assert.equal(area,256*512);
  } finally {geometry.dispose();}
});

test('the Lenin Square asphalt infill keeps open asphalt and excludes adjacent carriageways',()=>{
  const world=old.world;
  const avenue=centralAvenuePavement(world), bounds=polyBounds(avenue);
  const patches=avenueInfill(avenue,world.roads);
  assert.ok(patches.length>1);
  const roads=world.roads.filter(road=>(road.layer??0)>=0).flatMap(way=>
    way.points.slice(1).flatMap((b,i)=>{
      const ring=roadStripRing(way.points[i],b,way.width);
      if(!ring) return [];
      const r=polyBounds(ring);
      return r.maxX<bounds.minX||r.minX>bounds.maxX||r.maxZ<bounds.minZ||r.minZ>bounds.maxZ ? [] : [ring];
    }));
  let samples=0;
  for(let z=bounds.minZ+.25;z<bounds.maxZ;z+=2)for(let x=bounds.minX+.25;x<bounds.maxX;x+=2) {
    if(!patches.some(rings=>insideSurface(x,z,{id:'test',kind:'asphalt',rings}))) continue;
    assert.ok(insideRing(x,z,avenue));
    assert.ok(roads.every(road=>!insideRing(x,z,road)),'infill and the carriageway must not cover the same point');
    samples++;
  }
  assert.ok(samples>600,'the filled part of the intersection remains visible');
});

test('directed province road traces remain covered, seven settlements load safe walking and vehicle surfaces',async t=>{
  const {region,stream,map}=province(ranges);
  const controls=oblastControls();
  const drivingGround=createDrivingGround(map,[]);
  assert.equal(stream.metrics.indexesFetched,0);
  let observations=0;
  for (const [id,control] of Object.entries(controls)) {
    for (const [x,z] of control.samples) {
      region.update(x,z);
      await region.settled();
      assert.ok(map.covered(x,z),id+' uncovered road '+[x,z]);
      observations++;
    }
    const [x,z]=control.position;
    region.update(x,z);await region.settled();
    assert.ok(map.open(x,z,.5),id+' blocked city checkpoint');
    assert.ok(map.drivingOpen(x,z,.9),id+' blocked road');
    assert.equal(map.ground(x,z),'asphalt',id);
    const initial=map.elevation(x,z);
    const actor={...spawnWalker(map), x,z, yaw:control.yaw,cameraYaw:control.yaw};
    for(let i=0;i<45;i++)step(actor,{turn:0,side:0,forward:1,run:true},map,1/60);
    assert.ok(Math.hypot(actor.x-x,actor.z-z)>1,id+' ordinary walk');
    assert.ok(Math.abs(map.elevation(actor.x,actor.z)-initial)<2,id+' terrain discontinuity');
    const car=createDriving({vehicle:{vehicleId:'oblast-road-check',x,z,yaw:control.yaw},
      isBlocked:(cx,cz,r)=>!map.drivingOpen(cx,cz,r),...drivingGround});
    assert.ok(car.restore({...car.snapshot(),occupied:true,speed:0}),id+' vehicle restore');
    for(let i=0;i<80;i++)car.step(1/60,{throttle:1,steer:0,brake:0});
    assert.ok(Math.hypot(car.snapshot().x-x,car.snapshot().z-z)>1,id+' ordinary sedan movement');
  }
  assert.ok(observations>400);
  assert.ok(region.metrics.peakResident<=4 && stream.metrics.peakIndexPages<=8);
  assert.ok(stream.metrics.rangeResponses>100 && stream.metrics.fullResponses===0);
  assert.equal(region.metrics.failures,0);
  t.diagnostic(JSON.stringify({observations,province:stream.metrics,tiles:region.metrics}));
});

test('two nearby tiles share one verified full page on HTTP 200-only hosts',async()=>{
  const browserFetch:typeof fetch=function(this:unknown,input,init) {
    if (this!==undefined && this!==globalThis) throw new TypeError('Illegal invocation');
    return files(input,init);
  };
  const {stream,catalog}=province(browserFetch);
  const [px,pz,mask]=catalog.pages.find(p=>p[2]==='ffffffffffffffff')!;
  assert.ok(mask);
  const first=await stream.load(px*8,pz*8,new AbortController().signal);
  const second=await stream.load(px*8+1,pz*8,new AbortController().signal);
  assert.notEqual(first.data.id,second.data.id);
  assert.equal(stream.metrics.indexesFetched,1);
  assert.equal(stream.metrics.fullResponses,1);
  assert.equal(stream.metrics.rangeResponses,0);
});

test('north city streets suppress short DSM crests and the Obedineniya building clears uphill ground',async t=>{
  const {region}=create();
  const streets=[
    {name:'25 лет Октября',a:[2450.02,-5279.21],b:[2443.02,-5286.88],raw:.196},
    {name:'Богдана Хмельницкого',a:[2866.4,-6184],b:[2872.89,-6190.49],raw:.115},
  ] as const;
  for(const {name,a,b,raw} of streets) {
    await region.prepare([{x:a[0],z:a[1]}]);
    const tile=region.tileAt(...a)!;
    const grade=Math.abs(tile.terrain(...a)-tile.terrain(...b))/Math.hypot(b[0]-a[0],b[1]-a[1]);
    assert.ok(tile.data.roads.some(w=>w.name?.includes(name)));
    assert.ok(grade<raw-.015,JSON.stringify({name,grade,raw}));
    t.diagnostic(JSON.stringify({name,grade,raw}));
  }
  const x=2234.41,z=-7235.21;
  await region.prepare([{x,z}]);
  const tile=region.tileAt(x,z)!;
  const home=tile.data.buildings.find(b=>b.id==='way/51916596')!;
  assert.equal(home.levels,9);
  const base=buildingDatum(home.rings[0],(x,z)=>tile.terrain(x,z),tile.spacing);
  let lowest=Infinity,highest=-Infinity,samples=0;
  const ring=home.rings[0];
  for(let i=1;i<ring.length;i++){
    const a=ring[i-1],b=ring[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for(let n=0;n<=Math.ceil(length);n++){
      const t=n/Math.ceil(length);
      const ground=tile.terrain(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);
      assert.ok(base>=ground-1e-7);lowest=Math.min(lowest,ground);highest=Math.max(highest,ground);samples++;
    }
  }
  t.diagnostic(JSON.stringify({osm:home.id,perimeterSamples:samples,reliefM:highest-lowest,base,highest}));
});

const berdskCrossings=[
  {bridge:'35861290', road:'92409510', a:[9464.75,8201.58], b:[9610.67,8539.52]},
  {bridge:'35861291', road:'92409491', a:[9689.28,8722.24], b:[9723.32,8797.96]},
  {bridge:'35861292', road:'93057744', a:[10027.88,9521.54], b:[10106.44,9703.5]},
] as const;

test('both regional road detail levels cover the legal carriageway across Berdsk tile seams',async t=>{
  const {region}=create();
  const seams=[
    {id:'92409510',point:[9460.33,8192],next:[9464.75,8201.58],name:'Бердское шоссе'},
    {id:'93057744',point:[9449.94,8192],next:[9453.82,8199.94],name:'Бердское шоссе'},
    {id:'92409494',point:[10240,9982.67],next:[10288.99,10105.36],name:'Бердское шоссе'},
    {id:'93057744',point:[10240,10008],next:[10254.84,10043.76],name:'Бердское шоссе'},
    {id:'92409513',point:[10240,12217.97],next:[10246.8,12089.59],name:'Старое шоссе'},
  ];
  let samples=0, originalMissing=0;
  for(const {id,point:[x,z],next:[qx,qz],name} of seams){
    await region.prepare([{x,z}]);
    const detail=new Map<string,{near:Point[][];far:Point[][];original:Point[][]}>();
    const matches=(way:{id:string})=>way.id.startsWith('way/'+id+'@');
    for(const tile of region.resident.values()){
      const near:Point[][]=[],far:Point[][]=[],original:Point[][]=[];
      const spans=regionalGroundWays(tile,roadContext(tile,region.resident));
      const ways=spans.roads.filter(matches);
      assert.ok(ways.length>0,tile.id+'/'+id);
      for(const way of ways){
        assert.equal(way.name,name);
        assert.equal(way.oneway,'yes');
        assert.equal(way.lanes,'3');
        assert.equal(way.width,10.5);
        roadFaces(tile,way,points=>near.push(points));
        far.push(...Array.from(roadStrips(way),value=>value.quad));
      }
      for(const way of tile.data.roads.filter(matches))roadFaces(tile,way,points=>original.push(points));
      detail.set(tile.id,{near,far,original});
    }
    const dx=qx-x,dz=qz-z,length=Math.hypot(dx,dz);
    for(const u of [-4.1,-2.1,-.13,.17,2.2,4.3])for(const v of [-4.9,-3.2,-1.5,.31,1.7,3.2,4.9]){
      const px=x+(dx*u-dz*v)/length,pz=z+(dz*u+dx*v)/length;
      const tile=region.tileAt(px,pz)!;
      const patches=detail.get(tile.id)!;
      const covered=(polygons:Point[][])=>polygons.some(ring=>insideRing(px,pz,ring));
      assert.ok(covered(patches.near),`near way/${id} ${px},${pz} ${tile.id}`);
      assert.ok(covered(patches.far),`far way/${id} ${px},${pz} ${tile.id}`);
      if(!covered(patches.original))originalMissing++;
      samples++;
    }
  }
  assert.ok(originalMissing>=50,`the released crop reproduces only ${originalMissing} missing samples`);
  t.diagnostic(JSON.stringify({samples,originalMissing}));
});

test('the P2 road layer restores both source carriageways to the Bolshevistskaya regional portals',async t=>{
  const {map,region}=create();
  const driving=createDrivingGround(map,old.runtimeRoads??[]);
  const directions=[
    {ids:[50728060,521700738,59719092,124186698,1026513328,386120158],portal:[1792,2752.48],peer:377269901},
    {ids:[1026513330,1026513329,386887146,377932341,39622547,1026503379,23336050],portal:[1792,2735.44],peer:1026513330},
  ];
  let probes=0;
  for(const [i,{ids,portal:[x,z],peer}] of directions.entries()){
    const ways=ids.map(osm=>{
      const way=map.data.roads.find(way=>way.id==='way/'+osm);
      assert.ok(way,`Missing P2 way/${osm}`);
      return way;
    });
    for(const [index,way] of ways.entries()){
      assert.equal(way.width,10.5);
      assert.equal(way.oneway,'yes');
      if(index)assert.deepEqual(ways[index-1].points.at(-1),way.points[0]);
      for(let j=1;j<way.points.length;j++){
        const [a,b]=[way.points[j-1],way.points[j]], dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
        for(const k of [-4.8,0,4.8]){
          const u=(a[0]+b[0])/2-dz*k/length,v=(a[1]+b[1])/2+dx*k/length;
          assert.equal(driving.surfaceAt(u,v),'asphalt',JSON.stringify({u,v,way:way.id}));
          probes++;
        }
      }
    }
    assert.deepEqual(i===0?ways.at(-1)!.points.at(-1):ways[0].points[0],[x,z]);
    await region.prepare([{x,z}]);
    const receiving=region.tileAt(x,z)!;
    const regional=receiving.data.roads.find(way=>way.id.startsWith(`way/${peer}@`));
    assert.ok(regional);
    assert.deepEqual(i===0?regional.points[0]:regional.points.at(-1),[x,z]);
  }
  t.diagnostic(JSON.stringify({probes}));
});

test('Bolshevistskaya road bridge ends meet the cross slope without flattening cropped decks',async()=>{
  const {region}=create();
  await region.prepare([{x:4045,z:4096}]);
  const tile=region.tileAt(4045,4103)!;
  const road=tile.data.roads.find(way=>way.id.startsWith('way/59719883@'))!;
  const cropped=tile.data.roads.find(way=>way.id.startsWith('way/59719876@'))!;
  const crossSections=(way:typeof road)=>{
    const sections:[number,number,number][][]=[];
    roadBridgeSections(way,tile.data.bounds,(x,z)=>tile.terrain(x,z),(i,t,x,z)=>tile.deckAt(way,i,t,x,z),
      section=>sections.push(section),tile.data.roads);
    return sections;
  };
  for(const section of [crossSections(road)[0],crossSections(road).at(-1)!]){
    assert.ok(Math.abs(section[0][1]-section[2][1])>.04);
    for(const [x,y,z] of section)assert.equal(y,tile.terrain(x,z));
  }
  const boundary=crossSections(cropped).at(-1)!;
  assert.ok(Math.abs(boundary[0][1]-boundary[2][1])<1e-8);
  const [x,y,z]=boundary[1];
  assert.ok(y-tile.terrain(x,z)>.4);
});

test('a connected Berdsk creek deck meets its real ground approach despite a 1.3 m DEM discrepancy',async()=>{
  const {region}=create();
  await region.prepare([{x:10414.54,z:15474.27}]);
  const tile=region.tileAt(10414.54,15474.27)!;
  const road=tile.data.roads.find(way=>way.id.startsWith('way/49425127@'))!;
  const [x,z]=road.points[0];
  assert.ok(tile.deckAt(road,1,0,x,z)-tile.terrain(x,z)>1.25);
  assert.ok(tile.data.roads.some(way=>way.id.startsWith('way/92409502@') && way.points.at(-1)!.join(',')===road.points[0].join(',')));
  const rows:[number,number,number][][]=[];
  roadBridgeSections(road,tile.data.bounds,(x,z)=>tile.terrain(x,z),(i,t,x,z)=>tile.deckAt(road,i,t,x,z),
    row=>rows.push(row),tile.data.roads);
  for(const [x,y,z] of rows[0])assert.equal(y,tile.terrain(x,z));
  assert.ok(rows[2][1][1]-tile.terrain(rows[2][1][0],rows[2][1][2])>.9);
});

test('Staroye footbridge does not build a pier on the neighboring carriageway at its tile crop',async()=>{
  const {region}=create();
  await region.prepare([{x:10240,z:12505.72}]);
  const west=region.resident.get('r4_6')!,east=region.resident.get('r5_6')!;
  const fragment=(tile:RegionalTile)=>tile.data.paths.find(w=>w.id.startsWith('way/231659303@'))!;
  const a=fragment(west),b=fragment(east);
  const [x,z]=a.points.at(-1)!;
  assert.deepEqual([x,z],b.points[0]);
  const nearGround=(keepBounds:boolean)=>{
    let pierFaces=0;
    footbridgeStructure(a,(i,t,x,z)=>Math.max(west.terrain(x,z),west.deckAt(a,i,t,x,z))+.035,
      (x,z)=>west.terrain(x,z),west.data.roads,(...face)=>{
        if(face.some(([u,y,v])=>Math.hypot(u-x,v-z)<.6 && y<west.terrain(x,z)+1.2))pierFaces++;
      },keepBounds?west.data.bounds:undefined);
    return pierFaces;
  };
  assert.ok(nearGround(false)>0,'The baseline crop adds a full-height pier');
  assert.equal(nearGround(true),0);
});

const roadOverpassChecks=[
  {name:'Pervomaysky upper interchange',x:7118,z:5520,upper:['848013798','48169182','48169183'],lower:['93057742','35861283']},
  {name:'Inya',x:7661,z:6047,upper:['49901892','35861289','146358649'],lower:['491762732','491762738']},
  {name:'Bugrinsky side',x:4544,z:4384,upper:['306390266','615622487','306821434'],lower:['1027256014','59719878']},
];
for(const check of roadOverpassChecks)test(`${check.name} road overpass preserves both lower carriageways and connects its mapped upper approaches`,async t=>{
  const {region}=create();
  await region.prepare([check]);
  const tile=region.tileAt(check.x,check.z)!;
  const upper=check.upper.map(id=>tile.data.roads.find(way=>way.id.startsWith('way/'+id+'@'))!);
  let maximumRamp=0;
  for(const [index,way] of upper.entries()){
    assert.ok(way.bridge && way.deckHeightsM);
    if(index){
      const old=upper[index-1];
      assert.deepEqual(old.points.at(-1),way.points[0]);
      assert.equal(old.deckHeightsM!.at(-1),way.deckHeightsM[0]);
    }
    for(let j=1;j<way.points.length;j++){
      const a=way.points[j-1],b=way.points[j];
      const grade=Math.abs(way.deckHeightsM[j]-way.deckHeightsM[j-1])/Math.hypot(a[0]-b[0],a[1]-b[1]);
      maximumRamp=Math.max(maximumRamp,grade);
    }
  }
  const bridge=upper[1];
  const lower=check.lower.map(id=>tile.data.roads.find(way=>way.id.startsWith('way/'+id+'@'))!);
  let minClearance=Infinity,samples=0;
  for(const way of lower)assert.ok(!way.bridge);
  for(let i=1;i<bridge.points.length;i++){
    const [a,b]=[bridge.points[i-1],bridge.points[i]],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
    for(let j=0;j<=200;j++)for(const offset of [-.5,0,.5]){
      const t=j/200,x=a[0]+t*dx-offset*bridge.width*dz/length,z=a[1]+t*dz+offset*bridge.width*dx/length;
      const inside=lower.some(way=>way.points.some((p,k)=>k>0 && segmentDistance(x,z,way.points[k-1],p)<way.width/2));
      if(!inside)continue;
      const ground=tile.terrain(x,z),deck=tile.deckAt(bridge,i,t,x,z);
      assert.equal(tile.elevation(x,z),ground,'the lower approach retains ground support');
      minClearance=Math.min(minClearance,deck-ground);
      samples++;
    }
  }
  assert.ok(samples>=100 && minClearance>=5,JSON.stringify({samples,minClearance}));
  assert.ok(maximumRamp<.12,JSON.stringify({maximumRamp}));
  t.diagnostic(JSON.stringify({samples,minClearance,maximumRamp}));
});

for(const route of berdskCrossings) test('normal sedan passes under Berdsk footbridge '+route.bridge,async t=>{
  await initRigidPhysics();
  const {region,map}=create(),{a,b}=route;
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]),dx=(b[0]-a[0])/length,dz=(b[1]-a[1])/length;
  await region.prepare([{x:a[0],z:a[1]}]);
  const tile=region.tileAt(...a)!;
  const bridge=tile.data.paths.find(w=>w.id.startsWith('way/'+route.bridge+'@'))!;
  const street=tile.data.roads.find(w=>w.id.startsWith('way/'+route.road+'@'))!;
  assert.ok(street.points.some(p=>p[0]===a[0] && p[1]===a[1]));
  // Intersect the OSM axes independently of the terrain and clearance implementations.
  const c=bridge.points[0],d=bridge.points[bridge.points.length-1],ex=d[0]-c[0],ez=d[1]-c[1];
  const along=((c[0]-a[0])*ez-(c[1]-a[1])*ex)/(dx*ez-dz*ex);
  const cross={x:a[0]+along*dx,z:a[1]+along*dz};
  const seed={x:cross.x-22*dx,z:cross.z-22*dz,yaw:Math.atan2(dx,dz),speed:0};
  const ground=createDrivingGround(map,old.runtimeRoads??[]);
  const physics=new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt);
  let distance=-22,under=0,highestGap=0;
  try {
    assert.equal(map.elevation(cross.x,cross.z),tile.terrain(cross.x,cross.z));
    for(let i=0;i<600 && distance<18;i++) {
      const prior=physics.frame('underpass');
      physics.begin(prior ? {x:prior.position.x,z:prior.position.z} : seed);
      physics.drive('underpass',seed,{throttle:i<60?0:.62,brake:i<60?1:0,steer:0});
      physics.step(1/60);
      const frame=physics.frame('underpass')!,p=frame.position;
      distance=(p.x-cross.x)*dx+(p.z-cross.z)*dz;
      if(Math.abs(distance)<3){
        under++;
        highestGap=Math.max(highestGap,p.y-tile.terrain(p.x,p.z));
        assert.ok(Math.abs((p.x-cross.x)*dz-(p.z-cross.z)*dx)<4);
      }
    }
    assert.ok(distance>=18 && under>3 && highestGap<2.2,JSON.stringify({distance,under,highestGap}));
    t.diagnostic(JSON.stringify({bridge:route.bridge,distance,under,highestGap}));
  } finally { physics.engine.dispose(); }
});

test('regional road geometry retains mapped width on every ground triangle',async t=>{
  const {region}=create(),a:Point=[2450.02,-5279.21],b:Point=[2399,-5341.74],width=7;
  await region.prepare([{x:a[0],z:a[1]}]);
  const tile=region.tileAt(...a)!;
  const way={id:'surface-profile',kind:'residential',width,points:[a,b]};
  const collider=terrainTriangles(tile,()=>false);
  let area=0,faces=0,maxResidual=0;
  roadFaces(tile,way,polygon=>{
    for(let i=2;i<polygon.length;i++){
      const [a,b,c]=[polygon[0],polygon[i-1],polygon[i]];
      const cross=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
      if(Math.abs(cross)<1e-7) continue;
      const x=(a[0]+b[0]+c[0])/3,z=(a[1]+b[1]+c[1])/3;
      const painted=(tile.terrain(...a)+tile.terrain(...b)+tile.terrain(...c))/3;
      // Independently read the indexed collider vertices and interpolate the contact plane.
      const localX=x-tile.data.bounds.minX,localZ=z-tile.data.bounds.minZ;
      const row=Math.floor(localZ/tile.spacing),col=Math.floor(localX/tile.spacing);
      const offset=(row*(tile.nodes-1)+col)*6;
      const vertices=collider.vertices;
      let collisionY:number|undefined;
      for(let k=offset;k<offset+6;k+=3){
        const [a,b,c]=Array.from(collider.indices.subarray(k,k+3),i=>i*3);
        const bx=vertices[b]-vertices[a],bz=vertices[b+2]-vertices[a+2];
        const cx=vertices[c]-vertices[a],cz=vertices[c+2]-vertices[a+2],det=bx*cz-bz*cx;
        const px=localX-vertices[a],pz=localZ-vertices[a+2];
        const u=(px*cz-pz*cx)/det,v=(pz*bx-px*bz)/det;
        if(u>=-1e-8 && v>=-1e-8 && u+v<=1+1e-8)
          collisionY=vertices[a+1]+u*(vertices[b+1]-vertices[a+1])+v*(vertices[c+1]-vertices[a+1]);
      }
      assert.ok(collisionY!==undefined);
      maxResidual=Math.max(maxResidual,Math.abs(collisionY-painted));
      assert.ok(maxResidual<1e-5);
      area+=Math.abs(cross)/2;faces++;
    }
  });
  assert.ok(faces>=6);
  t.diagnostic(JSON.stringify({faces,maxRenderColliderResidualM:maxResidual}));
  assert.ok(Math.abs(area-width*Math.hypot(b[0]-a[0],b[1]-a[1]))<1e-5);
  for(const variant of [{tunnel:true},{layer:-1},{bridge:true}]) {
    roadFaces(tile,{...way,...variant},()=>assert.fail('An off-ground way was painted at street level'));
  }
});

for(const site of [
  {id:'804363414',name:'25 лет Октября',x:2450.02,z:-5279.21},
  {id:'47066610',name:'Богдана Хмельницкого',x:2866.4,z:-6184},
  {id:'136314594',name:'Объединения',x:2136.64,z:-7319.34},
]) test('sedan follows the mapped city road '+site.name,async t=>{
  await initRigidPhysics();
  const {region,map}=create();
  await region.prepare([site]);
  const tile=region.tileAt(site.x,site.z)!;
  const road=tile.data.roads.find(w=>w.id.startsWith('way/'+site.id+'@'))!;
  const segments=road.points.slice(1).map((b,i)=>{
    const a=road.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    return {a,b,length,offset:0};
  }).filter(s=>s.length>0);
  let total=0;
  for(const segment of segments){segment.offset=total;total+=segment.length;}
  function nearest(x:number,z:number){
    let error=Infinity,distance=0;
    for(const {a,b,length,offset} of segments){
      const dx=(b[0]-a[0])/length,dz=(b[1]-a[1])/length;
      const along=Math.max(0,Math.min(length,(x-a[0])*dx+(z-a[1])*dz));
      const gap=Math.hypot(x-a[0]-along*dx,z-a[1]-along*dz);
      if(gap<error){error=gap;distance=offset+along;}
    }
    return {error,distance};
  }
  function point(distance:number){
    const s=segments.find(s=>distance<=s.offset+s.length)??segments[segments.length-1];
    const f=Math.max(0,Math.min(1,(distance-s.offset)/s.length));
    return {x:s.a[0]+(s.b[0]-s.a[0])*f,z:s.a[1]+(s.b[1]-s.a[1])*f};
  }
  const start=Math.max(8,Math.min(total-75,nearest(site.x,site.z).distance-30));
  const p=point(start),ahead=point(start+1);
  const seed={...p,yaw:Math.atan2(ahead.x-p.x,ahead.z-p.z),speed:0};
  const ground=createDrivingGround(map,old.runtimeRoads??[]);
  const physics=new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt);
  let travelled=0,maxLateralM=0;
  try {
    for(let frame=0;frame<1500 && travelled<65;frame++){
      const car=physics.frame('street-route'),position=car?.position??seed;
      const closest=nearest(position.x,position.z),target=point(closest.distance+7);
      const yaw=car?.yaw??seed.yaw,angle=Math.atan2(target.x-position.x,target.z-position.z)-yaw;
      const steer=Math.max(-1,Math.min(1,1.4*Math.atan2(Math.sin(angle),Math.cos(angle))));
      physics.begin(position);
      physics.drive('street-route',seed,{throttle:frame>45 && (car?.speed??0)<7 ? .60 : 0,steer,
        brake:frame<=45?1:0});
      physics.step(1/60);
      travelled=closest.distance-start;maxLateralM=Math.max(maxLateralM,closest.error);
    }
    assert.ok(travelled>=65 && maxLateralM<road.width/2,JSON.stringify({site,travelled,maxLateralM}));
    t.diagnostic(JSON.stringify({street:site.name,travelled,maxLateralM}));
  } finally { physics.engine.dispose(); }
});

const cityCorridors=JSON.parse(readFileSync('tests/fixtures/regional-city-corridors.json','utf8')) as Record<string,Point[]>;
for(const [name,points] of Object.entries(cityCorridors)) test('uninterrupted native corridor '+name,async t=>{
  await initRigidPhysics();
  const {region,map}=create();
  const segments=points.slice(1).map((b,i)=>{
    const a=points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    return {a,b,length,dx:(b[0]-a[0])/length,dz:(b[1]-a[1])/length,start:0};
  });
  let total=0;
  for(const s of segments){s.start=total;total+=s.length;}
  const point=(distance:number)=>{
    const s=segments.find(s=>s.start+s.length>=distance)??segments.at(-1)!;
    const d=Math.max(0,Math.min(s.length,distance-s.start));
    return {x:s.a[0]+s.dx*d,z:s.a[1]+s.dz*d};
  };
  const seed={...point(3),yaw:Math.atan2(segments[0].dx,segments[0].dz),speed:0};
  region.update(seed.x,seed.z);await region.settled();
  const ground=createDrivingGround(map,old.runtimeRoads??[]);
  const physics=new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt);
  const visited=new Set<string>();
  let segment=0,distance=3,lastProgress=0,stalled=0,maxLateralM=0,seams=0,lastTile='';
  let nextUpdate=0,maxSeamGrade=0;
  try{
    for(let frame=0;frame<total*30 && distance<total-4;frame++){
      const car=physics.frame('corridor'),p=car?.position??seed;
      let nearest=Infinity;
      for(let i=Math.max(0,segment-2),end=Math.min(segments.length-1,segment+4);i<=end;i++){
        const s=segments[i],d=Math.max(0,Math.min(s.length,(p.x-s.a[0])*s.dx+(p.z-s.a[1])*s.dz));
        const lateral=Math.hypot(p.x-s.a[0]-s.dx*d,p.z-s.a[1]-s.dz*d);
        if(lateral<nearest){nearest=lateral;segment=i;distance=s.start+d;}
      }
      maxLateralM=Math.max(maxLateralM,nearest);
      assert.ok(nearest<5,JSON.stringify({name,distance,nearest,p,segment}));
      if(distance>=nextUpdate){
        region.update(p.x,p.z);await region.settled();nextUpdate=distance+24;
      }
      const tile=region.tileAt(p.x,p.z)!;
      assert.ok(tile,JSON.stringify({name,distance,p}));visited.add(tile.id);
      if(lastTile && lastTile!==tile.id){
        seams++;
        const profile=[-32,-16,0,16,32].map(offset=>{const q=point(distance+offset);return region.tileAt(q.x,q.z)!.terrain(q.x,q.z);});
        for(let j=1;j<profile.length;j++) maxSeamGrade=Math.max(maxSeamGrade,Math.abs(profile[j]-profile[j-1])/16);
      }
      lastTile=tile.id;
      if(distance>lastProgress+1){lastProgress=distance;stalled=0;}else stalled++;
      assert.ok(stalled<480,JSON.stringify({name,distance,segment,p,speed:car?.speed,stalled}));
      const target=point(distance+9),yaw=car?.yaw??seed.yaw;
      const angle=Math.atan2(target.x-p.x,target.z-p.z)-yaw;
      const steer=Math.max(-1,Math.min(1,1.45*Math.atan2(Math.sin(angle),Math.cos(angle))));
      physics.begin(p);
      physics.drive('corridor',seed,{steer,throttle:frame>30 && (car?.speed??0)<10 ? .56 : 0,brake:frame<=30?1:0});
      physics.step(1/60);
    }
    assert.ok(distance>=total-4 && region.metrics.failures===0,JSON.stringify({name,distance,total}));
    assert.ok(maxSeamGrade<.20,JSON.stringify({name,maxSeamGrade}));
    t.diagnostic(JSON.stringify({name,total,drivenM:distance-3,maxLateralM,visited:[...visited],seams,maxSeamGrade}));
  }finally{physics.engine.dispose();}
});

test('enumerate mapped pedestrian overpasses and large seam footprints in city corridor tiles',async t=>{
  const {region}=create();
  const cells=new Set<string>();
  for(const points of Object.values(cityCorridors)) for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],steps=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/32));
    for(let j=0;j<=steps;j++){
      const f=j/steps;
      cells.add(Math.floor((a[0]+f*(b[0]-a[0]))/2048)+','+Math.floor((a[1]+f*(b[1]-a[1]))/2048));
    }
  }
  const crossings=new Set<string>(), checkedFootprints=new Set<string>(),legal=new Set<string>();
  const failures:unknown[]=[],owners=new Set<string>();
  let pathDecks=0,minimum=Infinity,maxFloorIntrusion=0,maxFloatingFoundation=0,edgeSamples=0;
  let worstHouse='';
  for(const cell of cells){
    const [ix,iz]=cell.split(',').map(Number),x=(ix+.5)*2048,z=(iz+.5)*2048;
    await region.prepare([{x,z}]);
    const tile=region.tileAt(x,z)!,bounds=tile.data.bounds;
    for(const road of tile.data.roads)for(let i=1;i<road.points.length;i++){
      const a=road.points[i-1],b=road.points[i];
      if(road.oneway!=='-1')legal.add(a+'>'+b);
      if(!['yes','true','1'].includes(road.oneway??''))legal.add(b+'>'+a);
    }
    const roads=tile.data.roads.filter(w=>!w.bridge && !w.tunnel && (w.layer??0)>=0)
      .flatMap(w=>w.points.slice(1).map((b,i)=>({way:w,a:w.points[i],b})));
    for(const bridge of tile.data.paths){
      if(!bridge.bridge || bridge.tunnel || bridge.kind==='steps' || !bridge.deckHeightsM) continue;
      pathDecks++;
      for(let i=1;i<bridge.points.length;i++){
        const a=bridge.points[i-1],b=bridge.points[i],dx=b[0]-a[0],dz=b[1]-a[1];
        for(const road of roads){
          if((road.way.layer??0)>=(bridge.layer??1)) continue;
          const c=road.a,d=road.b;
          if(Math.min(a[0],b[0])>Math.max(c[0],d[0]) || Math.min(c[0],d[0])>Math.max(a[0],b[0]) ||
             Math.min(a[1],b[1])>Math.max(c[1],d[1]) || Math.min(c[1],d[1])>Math.max(a[1],b[1])) continue;
          const ex=d[0]-c[0],ez=d[1]-c[1],det=dx*ez-dz*ex;
          if(Math.abs(det)<.001) continue;
          const u=((c[0]-a[0])*ez-(c[1]-a[1])*ex)/det,v=((c[0]-a[0])*dz-(c[1]-a[1])*dx)/det;
          if(u<0 || u>1 || v<0 || v>1) continue;
          if((u<1e-7 && i===1 || u>1-1e-7 && i===bridge.points.length-1) && (v<1e-7 || v>1-1e-7)) continue;
          const x=a[0]+u*dx,z=a[1]+u*dz;
          const key=bridge.id+' / '+road.way.id+'@'+x.toFixed(1)+','+z.toFixed(1);
          if(crossings.has(key)) continue;
          crossings.add(key);
          const ground=tile.terrain(x,z),clearance=tile.deckAt(bridge,i,u,x,z)-ground;
          minimum=Math.min(minimum,clearance);
          if(clearance<4.7 || Math.abs(tile.elevation(x,z)-ground)>.05) failures.push({key,clearance,ground,selected:tile.elevation(x,z)});
        }
      }
    }
    const candidates=tile.data.buildings.map(h=>{
      const ring=h.rings[0],xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
      const box={l:Math.min(...xs),r:Math.max(...xs),t:Math.min(...zs),b:Math.max(...zs)};
      return {h,box,size:(box.r-box.l)*(box.b-box.t)};
    }).filter(({h,box})=>h.rings[0][0][0]>=bounds.minX && h.rings[0][0][0]<bounds.maxX &&
      h.rings[0][0][1]>=bounds.minZ && h.rings[0][0][1]<bounds.maxZ &&
      (box.l<bounds.minX || box.r>bounds.maxX || box.t<bounds.minZ || box.b>bounds.maxZ))
      .sort((a,b)=>b.size-a.size).slice(0,3);
    for(const {h,box} of candidates){
      if(checkedFootprints.has(h.id)) continue;
      checkedFootprints.add(h.id);owners.add(tile.id);
      const points=[{x:box.l,z:box.t},{x:box.r,z:box.b},{x:box.l,z:box.b},{x:box.r,z:box.t}];
      await region.prepare(points);
      const ring=h.rings[0],base=buildingDatum(ring,(x,z)=>tile.footprintHeight(x,z),Math.min(32,tile.spacing));
      for(let i=1;i<ring.length;i++){
        const a=ring[i-1],b=ring[i],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/2));
        const edge=foundationEdge(a,b,Math.min(32,tile.spacing));
        const edges=edge.slice(1).map((q,k)=>{
          const p=edge[k],d=Math.hypot(q[0]-p[0],q[1]-p[1]);
          return {p,q,d,low:tile.footprintHeight(...p)-.3,high:tile.footprintHeight(...q)-.3};
        }).filter(e=>e.d>1e-8);
        for(let j=0;j<=n;j++){
          const x=a[0]+(b[0]-a[0])*j/n,z=a[1]+(b[1]-a[1])*j/n;
          const other=region.tileAt(x,z);
          if(!other || other.id===tile.id) continue;
          const wall=edges.find(e=>Math.hypot(x-e.p[0],z-e.p[1])+Math.hypot(x-e.q[0],z-e.q[1])<=e.d+1e-7);
          if(!wall)continue;
          const weight=Math.hypot(x-wall.p[0],z-wall.p[1])/wall.d;
          const actual=other.terrain(x,z),floating=wall.low+(wall.high-wall.low)*weight-actual;
          if(floating>maxFloatingFoundation){maxFloatingFoundation=floating;worstHouse=h.id;}
          maxFloorIntrusion=Math.max(maxFloorIntrusion,actual-base);edgeSamples++;
        }
      }
    }
  }
  for(const [name,points] of Object.entries(cityCorridors))
    for(let i=1;i<points.length;i++)assert.ok(legal.has(points[i-1]+'>'+points[i]),name+' violates mapped direction at '+points[i]);
  t.diagnostic(JSON.stringify({corridorTiles:cells.size,pathDecks,crossings:crossings.size,minimum,failures,
    footprintOwners:owners.size,largeFootprints:checkedFootprints.size,edgeSamples,maxFloorIntrusion,maxFloatingFoundation,worstHouse}));
  assert.ok(crossings.size>=6 && checkedFootprints.size>=4 && edgeSamples>50);
  assert.deepEqual(failures,[]);
  assert.ok(maxFloorIntrusion<.05 && maxFloatingFoundation<.05,JSON.stringify({maxFloorIntrusion,maxFloatingFoundation,worstHouse}));
});

test('conditioned urban seam grades against original DEM profiles',async t=>{
  const {region}=create(),raw=new Map<string,Buffer>();
  const reports:unknown[]=[];
  let worstAddedKink=0,worstAddedGrade=0;
  const sampleRaw=(x:number,z:number)=>{
    const tile=region.tileAt(x,z)!,n=tile.nodes,spacing=tile.spacing;
    let values=raw.get(tile.id);
    if(!values){
      const row=manifest.tiles.find(r=>r.id===tile.id)!;
      values=gunzipSync(readFileSync('apps/web/public/world/region/'+row.terrainUrl));raw.set(tile.id,values);
    }
    const h=(i:number)=>values!.readUInt16LE(2*i)*.01;
    const gx=(x-tile.data.bounds.minX)/spacing,gz=(z-tile.data.bounds.minZ)/spacing;
    const ix=Math.min(n-2,Math.floor(gx)),iz=Math.min(n-2,Math.floor(gz)),u=gx-ix,v=gz-iz,k=iz*n+ix;
    return u+v<=1 ? h(k)+u*(h(k+1)-h(k))+v*(h(k+n)-h(k)) :
      h(k+n+1)+(1-u)*(h(k+n)-h(k+n+1))+(1-v)*(h(k+1)-h(k+n+1));
  };
  for(const [name,points] of Object.entries(cityCorridors)){
    let total=0;
    const lines=points.slice(1).map((b,i)=>{
      const a=points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]),start=total;total+=length;
      return {a,b,length,start};
    });
    const point=(s:number)=>{
      const l=lines.find(l=>l.start+l.length>=s)??lines[lines.length-1],f=(s-l.start)/l.length;
      return {x:l.a[0]+f*(l.b[0]-l.a[0]),z:l.a[1]+f*(l.b[1]-l.a[1])};
    };
    const stations=new Set<number>();
    for(const l of lines) for(const axis of [0,1]){
      const lo=Math.min(l.a[axis],l.b[axis]),hi=Math.max(l.a[axis],l.b[axis]);
      if(hi===lo) continue;
      for(let k=Math.ceil(lo/2048)*2048;k<=hi;k+=2048){
        const s=l.start+l.length*(k-l.a[axis])/(l.b[axis]-l.a[axis]);
        if(s>65 && s<total-65)stations.add(Math.round(s*100)/100);
      }
    }
    for(const s of stations){
      const near=point(s-.1),far=point(s+.1);
      if(Math.floor(near.x/2048)===Math.floor(far.x/2048) && Math.floor(near.z/2048)===Math.floor(far.z/2048))continue;
      const samples=[-64,-48,-32,-16,0,16,32,48,64].map(d=>point(s+d));await region.prepare(samples);
      const rawH=samples.map(p=>sampleRaw(p.x,p.z)),actual=samples.map(p=>region.tileAt(p.x,p.z)!.terrain(p.x,p.z));
      const stats=(h:number[])=>{
        const grades=h.slice(1).map((v,i)=>(v-h[i])/16);
        const grade=Math.max(...grades.map(Math.abs)),kink=Math.max(...grades.slice(1).map((v,i)=>Math.abs(v-grades[i])));
        return {grade,kink};
      };
      const source=stats(rawH),game=stats(actual);
      worstAddedKink=Math.max(worstAddedKink,game.kink-source.kink);
      worstAddedGrade=Math.max(worstAddedGrade,game.grade-source.grade);
      reports.push({name,s,source,game});
    }
  }
  t.diagnostic(JSON.stringify({seams:reports.length,worstAddedKink,worstAddedGrade,reports}));
  assert.ok(reports.length>=9);
  assert.ok(worstAddedKink<.005 && worstAddedGrade<.005,JSON.stringify({worstAddedKink,worstAddedGrade}));
});

test('late adjoining terrain replaces the physical wall at the off-tile industrial block',async t=>{
  await initRigidPhysics();
  const {region,map}=create(),focus={x:9216,z:7168},adjacent={x:9216,z:5120};
  await region.prepare([focus]);
  const owner=region.tileAt(focus.x,focus.z)!,house=owner.seamBuildings.find(h=>h.id==='way/56400425')!;
  assert.ok(house && !owner.footprintSignature);
  const ground=createDrivingGround(map,old.runtimeRoads??[]);
  const physics=new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt);
  try{
    physics.begin(focus);physics.step(1/60);
    await region.prepare([focus,adjacent]);
    const ring=house.rings[0],signed=ring.slice(1).reduce((a,p,i)=>a+ring[i][0]*p[1]-p[0]*ring[i][1],0);
    let candidate:{x:number;z:number;nx:number;nz:number;y:number;gap:number}|undefined;
    for(let i=1;i<ring.length;i++){
      const a=ring[i-1],b=ring[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
      for(let s=1;s<length-1;s+=2){
        const x=a[0]+s*dx/length,z=a[1]+s*dz/length,other=region.tileAt(x,z);
        if(!other || other===owner) continue;
        const actual=other.terrain(x,z),gap=owner.terrain(x,z)-actual;
        if(!candidate || gap>candidate.gap)candidate={x,z,nx:Math.sign(signed)*dz/length,nz:-Math.sign(signed)*dx/length,y:actual+.8,gap};
      }
    }
    assert.ok(candidate && candidate.gap>5);
    const {x,z,nx,nz,y,gap}=candidate;
    const wall=()=>{
      const o=physics.report().origin;
      const ray=new Rapier.Ray({x:x+nx-o.x,y:y-o.y,z:z+nz-o.z},{x:-nx,y:0,z:-nz});
      return physics.engine.world.castRay(ray,1.6,true,Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC)?.timeOfImpact;
    };
    assert.equal(wall(),undefined,'original clamped floor leaves the leg-height ray below the off-owner wall');
    physics.begin(focus);physics.step(1/60);
    const hit=wall();assert.ok(hit!==undefined && Math.abs(hit-1)<.03,JSON.stringify({candidate,hit}));
    await region.prepare([focus]);
    assert.ok(!region.resident.has('r4_2') && owner.footprintSignature.includes('r4_2'));
    physics.begin(focus);physics.step(1/60);
    assert.ok(Math.abs(wall()!-1)<.03,'cached ground nodes retain the wall after neighbor geometry eviction');
    t.diagnostic(JSON.stringify({building:house.id,oldGroundOverestimateM:gap,physicalRayContactM:hit,x,z}));
  }finally{physics.engine.dispose();}
});

test('regional terrain colors and green biomes cover cemetery, farmyard, heath, beach, sand, orchard, scrub, and allotments', () => {
  for (const kind of ['cemetery', 'farmyard', 'heath', 'beach', 'sand', 'orchard', 'scrub', 'allotments']) {
    assert.ok(terrainColors[kind], `missing terrainColors entry for ${kind}`);
    assert.ok(groundOrder.includes(kind), `missing groundOrder entry for ${kind}`);
  }
  const bounds = { minX: 0, minZ: 0, maxX: 2048, maxZ: 2048 };
  const rect = (x0: number, z0: number, x1: number, z1: number): Point[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
  const tile = new RegionalTile({
    id: 'r0_0',
    schemaVersion: 1,
    bounds,
    coverage: [groundRectangle(0, 0, 2048, 2048)],
    buildings: [],
    surfaces: [
      { id: 'way/1', kind: 'orchard', rings: [rect(60, 60, 420, 420)] },
      { id: 'way/2', kind: 'scrub', rings: [rect(500, 60, 920, 420)] },
      { id: 'way/3', kind: 'allotments', rings: [rect(1000, 60, 1600, 560)] },
    ],
    roads: [],
    paths: [],
    rail: [],
    points: [{ id: 'node/99', kind: 'tree', position: [1750, 250] }],
  }, new Uint16Array(65 * 65).fill(15000), 150, () => 1);
  const legacy = new StreetMap({
    id: 'test',
    schemaVersion: 1,
    bounds: { minX: -256, maxX: 0, minZ: -256, maxZ: 0 },
    spawn: { position: [-128, -128], headingDeg: 0 },
    buildings: [],
    roads: [],
    paths: [],
    surfaces: [],
    landmarks: {
      monument: { position: [-128, -128], label: 'm' },
      novat: { position: [-128, -128], label: 'n' },
      metro: { position: [-128, -128], label: 't' },
    },
    points: [],
  });
  const trunk = new T.MeshLambertMaterial();
  const crown = new T.MeshLambertMaterial();
  const green = regionalGreen(tile, legacy, trunk, crown);
  const instanced = green.children.filter((c): c is T.InstancedMesh => c instanceof T.InstancedMesh);
  assert.ok(instanced.length >= 2, 'expected instanced trunk and foliage meshes');
  assert.ok(instanced[0].count >= 40, `expected >= 40 planted trees/shrubs across orchard/scrub/allotments, got ${instanced[0].count}`);
  for (const m of instanced) m.geometry.dispose();
  trunk.dispose();
  crown.dispose();
});
