import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { createCitySession } from '../../packages/simulation/city-session';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { spawnWalker } from '../../packages/simulation/walk';
import { StreetMap } from '../../packages/world/area';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure } from '../../packages/world/rail-infrastructure';
import { RegionalWorld } from '../../packages/world/regional-world';
import { loadStreamedSquare } from '../../packages/world/streamed-square';

test('ordinary forward input boards the ED4M from the native Main station platform', async () => {
  const root = 'apps/web/public';
  const base = new URL('https://local.test/world/');
  const read = async (file: string) => JSON.parse(await readFile(root + '/world/' + file,'utf8'));
  const fetchWorld: typeof fetch = async input => new Response(new Uint8Array(await readFile(root +
    new URL(input instanceof Request ? input.url : input).pathname)));
  const district = await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:fetchWorld});
  const map = district.streetMap, url = new URL('region/manifest.json',base);
  const region = new RegionalWorld(await read('region/manifest.json'),url,map,fetchWorld);
  const point = { x:-1634.3593,z:-689.4636 };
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
  const actor = Object.assign(spawnWalker(map),point,{yaw:2.03831,cameraYaw:2.03831});
  const traffic = {trafficStep(){},trafficObstacles(){return [];},reseatTraffic(){}};
  const controls = {throttle:0,steer:0,brake:0};
  let inDoorway = false;
  for(let tick = 0; tick < 360; ++tick) {
    city.tick(actor,{side:0,forward:tick<20?0:1,turn:0,run:true},controls,1/120,traffic);
    const ride = city.activity(actor).railRide;
    if (!ride) continue;
    assert.equal(ride.car.id,'city-emu/3');
    if (ride.rider.transition) {
      assert.equal(ride.rider.transition.doorId,'front-right');
      inDoorway = true;
    } else {
      assert.ok(inDoorway);
      assert.ok(Math.abs(ride.local.y - 1.398) < .003);
      assert.ok(ride.rider.x < 1.2);
      return;
    }
  }
  assert.fail('Walking forward from the supported platform failed to reach the car floor');
});
