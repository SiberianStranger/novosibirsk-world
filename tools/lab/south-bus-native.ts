import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { makeScheduledBusRoutes } from '../../packages/simulation/city-traffic';
import { makeNetworkBusRoutes, type PublicTransitNetwork } from '../../packages/simulation/network-bus-routes';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { createScheduledBusTraffic, type AmbientBusSeat } from '../../packages/simulation/scheduled-buses';
import { StreetMap } from '../../packages/world/area';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure, type RailNetworkData } from '../../packages/world/rail-infrastructure';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { loadStreamedSquare } from '../../packages/world/streamed-square';

const base = new URL('https://south-bus.test/world/');
const fetchWorld: typeof fetch = async input => new Response(await readFile('apps/web/public' + new URL(String(input)).pathname));
const readJson = async (file: string) => (await fetchWorld(new URL(file,base))).json();
const district = await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:fetchWorld});
const map = new StreetMap(district.world);
const region = new RegionalWorld(await readJson('region/manifest.json') as RegionalManifest,new URL('region/manifest.json',base),map,fetchWorld);
map.regional = region;
const railData = JSON.parse(gunzipSync(await readFile('apps/web/public/world/rail-058/network.json.gz')).toString()) as RailNetworkData;
map.railway = attachCityRailBridge(new RailInfrastructure(railData,(x,z)=>map.legacyCovered(x,z)
  ? map.terrainElevation(x,z) : region.tileAt(x,z)?.terrain(x,z) ?? NaN));

const observer = {x:11321.71,z:20774.72};
region.update(observer.x,observer.z);
await region.settled();
const catalogue = await readJson('transit/network.json') as PublicTransitNetwork;
const core = makeScheduledBusRoutes(district.world.roads,district.world.playableCells,catalogue.stops);
const supplemental = makeNetworkBusRoutes(catalogue,district.world.roads,core.map(route=>route.relation??0),undefined,
  (x,z)=>region.covered(x,z,0)?region.localMap(x,z).roads:undefined);
const route = supplemental.find(route=>route.throughService && route.routeNumber==='8' && route.destination.includes('Главный'));
assert.ok(route);
const terminal = route.stations.at(-1)!;

await initRigidPhysics();
const native = new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,(x,z)=>map.ground(x,z));
const fleet = createScheduledBusTraffic([route],(x,z,radius)=>!map.ambientDrivingOpen(x,z,radius),native);
const arrivals = new Set<number>();
let focus = observer, lastStream = observer;
let seat: AmbientBusSeat | undefined;
let lastMoved = 0, progress = 0, completed = false;
let tick = 0;
const simulationStep = 1 / 30;
try {
  for (;tick<220_000;tick++) {
    if (Math.hypot(focus.x-lastStream.x,focus.z-lastStream.z)>90) {
      region.update(focus.x,focus.z);
      await region.settled();
      lastStream = focus;
    }
    native.begin(focus);
    fleet.step(simulationStep,[],focus,undefined,seat);
    native.step(simulationStep);
    fleet.syncPhysical();
    const [frame] = fleet.frames(), current = fleet.inspect()[0];
    if (!seat && frame.open) seat = fleet.atDoor(observer);
    if (seat && frame.active) focus = frame.pose;
    if (current.distance > progress+2) {
      progress = current.distance;
      lastMoved = tick;
    }
    if (frame.open && frame.currentStop!==undefined) arrivals.add(frame.currentStop);
    if (seat && frame.open && current.distance>=terminal-.6) {
      completed = true;
      break;
    }
    assert.ok(tick-lastMoved<2400,JSON.stringify({stalledAt:current.distance,pose:frame.pose,
      stop:frame.currentStop,reason:current.wait,wheels:frame.physical?.wheels.map(wheel=>wheel.planted)}));
  }
  assert.ok(seat && completed,'The physical route 8 bus must arrive at its Glavny terminal and open the doors');
  assert.equal(region.metrics.failures,0);
  assert.deepEqual([...arrivals], route.stations.map((_, index) => index),
    'Native route 8 must open the doors at every modeled passenger stop');
  console.log('SOUTH_ROUTE_8 '+JSON.stringify({distanceM:fleet.inspect()[0].distance,scheduledTerminalM:terminal,
    seconds:tick*simulationStep,openedStops:[...arrivals],knownStops:route.stations.length}));
} finally {
  native.engine.dispose();
}
