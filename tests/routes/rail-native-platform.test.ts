import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { createCitySession } from '../../packages/simulation/city-session';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';
import { createRegionalRailService, historicalRailRoutes } from '../../packages/simulation/regional-rail-service';
import { railWorld } from '../../packages/simulation/rail-boarding';
import { railStock } from '../../packages/world/rail-stock';
import { spawnWalker } from '../../packages/simulation/walk';
import { StreetMap } from '../../packages/world/area';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure } from '../../packages/world/rail-infrastructure';
import { RegionalWorld } from '../../packages/world/regional-world';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import fixture from '../fixtures/rail-south-dispatch-177.json';

for (const trip of [
  { run: 'city-emu', x: -1634.3593, z: -689.4636, yaw: 2.03831, door: 'front-right' },
  { run: 'south-emu', x: -1655.9930, z: -732.4906, yaw: 2.02050, door: 'front-left' },
] as const) test('ordinary forward input boards the ED4M from the native Main station platform: ' + trip.run, async () => {
  const root = process.env.NSK_RAIL_ASSETS || 'apps/web/public';
  const base = new URL('https://local.test/world/');
  const read = async (file: string) => JSON.parse(await readFile(root + '/world/' + file,'utf8'));
  const fetchWorld: typeof fetch = async input => new Response(new Uint8Array(await readFile(root +
    new URL(input instanceof Request ? input.url : input).pathname)));
  const district = await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:fetchWorld});
  const map = district.streetMap, url = new URL('region/manifest.json',base);
  const region = new RegionalWorld(await read('region/manifest.json'),url,map,fetchWorld);
  const point = { x:trip.x,z:trip.z };
  map.regional = region;
  await region.prepare([point]);
  const tracks = JSON.parse(gunzipSync(await readFile(root + '/world/rail-058/network.json.gz')).toString('utf8'));
  map.railway = attachCityRailBridge(new RailInfrastructure(tracks,(x,z)=>map.terrainElevation(x,z)));
  const [pocket, routes, publicTransit, north] = await Promise.all([
    read('p3/metro-krasnyi-6.json'),read('p3/transit.json'),read('transit/network.json'),read('transit/north-corridor.json'),
  ]);
  await initRigidPhysics();
  const city = createCitySession(district,new StreetMap(pocket),routes,{ id:'fixture',position:[0,0],headingDeg:0 },
    district.runtimeRoads ?? [],ground=>new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt),
    publicTransit,north.roads,north.paths,true);
  const actor = Object.assign(spawnWalker(map),point,{yaw:trip.yaw,cameraYaw:trip.yaw});
  const traffic = {trafficStep(){},trafficObstacles(){return [];},reseatTraffic(){}};
  const controls = {throttle:0,steer:0,brake:0};
  if (trip.run === 'south-emu') {
    const save = createSnapshot({ ...actor, locale: 'ru', worldRelease: 'rail-native-test' });
    const input = { ...save, rail: { service: fixture as NonNullable<ReturnType<typeof city.railSnapshot>>['service'] } };
    const prepared = city.prepare(input,traffic);
    assert.ok(prepared);
    city.restore(prepared,actor,traffic);
    assert.equal(city.activity(actor).railRide,undefined);
  }
  let inDoorway = false;
  let released = false;
  for(let tick = 0; tick < 1200; ++tick) {
    const train = city.activity(actor).railTrains.find(train => train.id === trip.run);
    released ||= Boolean(train && Object.values(train.cars[2].doors).some(open => open > .9));
    city.tick(actor,{side:0,forward:released?1:0,turn:0,run:true},controls,1/120,traffic);
    const ride = city.activity(actor).railRide;
    if (!ride) continue;
    assert.equal(ride.car.id,trip.run + '/3');
    if (ride.rider.transition) {
      assert.equal(ride.rider.transition.doorId,trip.door);
      inDoorway = true;
    } else {
      assert.ok(inDoorway);
      assert.ok(Math.abs(ride.local.y - 1.398) < .003);
      assert.ok(Math.abs(ride.rider.x) < 1.2);
      break;
    }
  }
  assert.ok(inDoorway && city.activity(actor).railRide && !city.activity(actor).railRide?.rider.transition);
  if (trip.run !== 'south-emu') return;

  for (const destination of ['Бердск','Искитим']) {
    const before = city.railSnapshot()!;
    const continuation = createRegionalRailService(map.railway);
    assert.ok(continuation.restore(before.service));
    const stop = historicalRailRoutes(map.railway).find(route=>route.id==='south-cherepanovo')!.stops.find(stop=>stop.name===destination)!;
    let frame = continuation.frame(trip.run)!;
    for (let step=0;step<13000;step++) {
      const motion = continuation.snapshot().trains.find(train=>train.id===trip.run)!.motion;
      if (frame.next?.name===destination && stop.s-motion.s < 65) break;
      continuation.tick(.5);
      frame = continuation.frame(trip.run)!;
    }
    assert.equal(frame.next?.name,destination);
    assert.ok(frame.speed > 0);
    const rider = before.rider!, car = frame.cars.find(car=>car.id===rider.carId)!;
    const position = railWorld(car,{ x:rider.x,y:railStock[car.model].interior!.floorY,z:rider.z });
    const snapshot = createSnapshot({ ...actor, ...position, locale:'ru', worldRelease:'rail-native-test',
      rail: { service:continuation.snapshot(), rider } });
    const imported = parseSave(exportSave(snapshot));
    if (process.env.NSK_RAIL_PRINT_MILESTONES) console.log('RAIL_MILESTONE '+JSON.stringify({ destination,
      checkpoint: { x: imported.x, z: imported.z, yaw: imported.yaw, cameraYaw: imported.cameraYaw, rail: imported.rail } }));
    await region.prepare([position, ...frame.cars]);
    const prepared = city.prepare(imported,traffic);
    assert.ok(prepared, 'moving checkpoint prepares at ' + destination);
    Object.assign(actor,imported);
    city.restore(prepared,actor,traffic);
    assert.equal(city.activity(actor).railRide?.car.id,car.id);
    for (let tick=0;tick<7200 && !city.activity(actor).railRide?.canExit;tick++) {
      city.tick(actor,{side:0,forward:0,turn:0,run:false},controls,1/120,traffic);
    }
    const atStop = city.activity(actor).railRide!;
    assert.equal(atStop.train.stop?.name,destination);
    assert.equal(atStop.car.id,rider.carId);
    assert.ok(atStop.canExit, 'the actual door leads onto the physical platform at ' + destination);
    city.interact(actor,traffic);
    for (let tick=0;tick<360 && city.activity(actor).railRide;tick++)
      city.tick(actor,{side:0,forward:0,turn:0,run:false},controls,1/120,traffic);
    assert.equal(city.activity(actor).railRide,undefined);
    const landing = map.railway.platformAt(actor.x,actor.z);
    assert.equal(landing?.platform.id,stop.platformId);
    assert.ok(Math.abs(landing!.y-actor.rigidFeet!) < .01);
    for(let tick=0;tick<60;tick++) city.tick(actor,{side:0,forward:0,turn:0,run:false},controls,1/60,traffic);
    const foot = city.physics?.pedestrianFrame()?.foot;
    assert.ok(foot, destination+' native capsule spawns on the deck');
    assert.equal(map.railway.platformAt(foot.x,foot.z,foot.y+.001)?.platform.id, stop.platformId,
      JSON.stringify({ destination,foot,landing:{x:actor.x,z:actor.z,y:landing?.y} }));
    if (destination === 'Бердск') {
      city.interact(actor,traffic);
      for (let tick=0;tick<360 && city.activity(actor).railRide?.rider.transition;tick++)
        city.tick(actor,{side:0,forward:0,turn:0,run:false},controls,1/120,traffic);
      assert.equal(city.activity(actor).railRide?.car.id,rider.carId);
    }
  }
});
