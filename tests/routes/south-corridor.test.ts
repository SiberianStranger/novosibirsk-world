import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { dachaProfile } from '../../packages/world/south-dacha';
import { RegionWay } from '../../packages/world/regional-tile';
import { historicalTsvetnoyApproach } from '../../packages/world/south-corridor';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import type { Building, Surface } from '../../packages/world/area';
import { addSouthernTransit, makeNetworkBusRoutes, type PublicTransitNetwork } from '../../packages/simulation/network-bus-routes';
import { createScheduledBusTraffic, readAmbientBus } from '../../packages/simulation/scheduled-buses';

const world = 'apps/web/public/world/';
const base = new URL('https://south.test/world/p2/manifest.json');
const manifest = JSON.parse(readFileSync(world + 'region/manifest.json', 'utf8')) as { tiles: { id: string; url: string }[] };
const network: PublicTransitNetwork = JSON.parse(readFileSync(world + 'transit/network.json', 'utf8'));
const local = new Map<string, readonly RegionWay[]>();
function localRoads(x: number, z: number) {
  const key = 'r' + Math.floor(x / 2048) + '_' + Math.floor(z / 2048);
  if (!local.has(key)) {
    const entry = manifest.tiles.find(t => t.id === key);
    const roads = entry ? JSON.parse(gunzipSync(readFileSync(world + 'region/' + entry.url)).toString()).roads as RegionWay[] : [];
    if (key === 'r5_10') roads.push(historicalTsvetnoyApproach);
    local.set(key, roads);
  }
  return local.get(key);
}

test('allotment dwellings use their footprint and height evidence', () => {
  const plot: Surface = { id: 'plot', kind: 'allotments', rings: [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]] };
  const house: Building = { id: 'home', kind: 'detached', rings: [[[2, 2], [10, 2], [10, 7], [2, 7], [2, 2]]],
    baseHeight: 0, height: 8, heightSource: 'default-estimate' };
  assert.equal(dachaProfile(house, []), undefined);
  const estimate = dachaProfile(house, [plot]);
  assert.ok(estimate && estimate.shape === 'gable' && estimate.ridge > 3.5 && estimate.ridge < 5 && estimate.eave === 2.6);
  assert.equal(dachaProfile({ ...house, levels: 3 }, [plot]), undefined);
  assert.equal(dachaProfile({ ...house, kind: 'apartments' }, [plot]), undefined);
  assert.equal(dachaProfile({ ...house, heightSource: 'osm-height', height: 5.1 }, [plot])?.ridge, 5.1);
});

test('eight southern through services stage at mapped platforms and resume a moving ride', async () => {
  const get: typeof fetch = async input => new Response(readFileSync('apps/web/public' + new URL(String(input)).pathname));
  const district = await loadStreamedSquare(base, { fetch: get });
  const extended = addSouthernTransit(network);
  assert.deepEqual(extended.routes.slice(0, network.routes.length), network.routes);
  assert.strictEqual(addSouthernTransit(extended), extended);
  const routes = makeNetworkBusRoutes(extended, district.world.roads, [], undefined, localRoads)
    .filter(route => route.throughService && route.routeNumber !== '34');
  assert.equal(routes.length, 8);
  for (const route of routes) {
    const label = route.routeNumber + ' ' + route.destination;
    assert.ok(route.path.length > 13_000 && route.path.length < 32_000, label);
    assert.ok(route.stations.length >= 16);
    const origin = route.berths?.[0] ?? route.resolveBerth?.(0);
    const last = route.stations.length - 1;
    const terminal = route.berths?.[last] ?? route.resolveBerth?.(last);
    assert.ok(origin?.endpoint === 'origin' && terminal?.endpoint === 'terminal', 'missing terminus: ' + label);
    const fleet = createScheduledBusTraffic([route], () => false);
    const seat = { slot: 0, origin: 0 };
    for (let tick = 0; tick < 16; tick++) fleet.step(.125, [], origin.platform);
    assert.equal(fleet.openDoors()[0]?.seat.origin, 0, 'closed origin: ' + label);
    for (let tick = 0; tick < 220; tick++) {
      const observer = fleet.frames()[0].pose;
      fleet.step(.125, [], observer, undefined, seat);
    }
    const checkpoint = readAmbientBus(JSON.parse(JSON.stringify(fleet.capture(seat))));
    assert.ok(checkpoint && checkpoint.speed > 1 && checkpoint.distance > 30, 'departure failed: ' + label);
    const resumed = createScheduledBusTraffic([route], () => false);
    assert.ok(resumed.accepts(checkpoint, false), label);
    resumed.resume(checkpoint, false);
    assert.deepEqual(resumed.capture(seat), checkpoint);
    let nextDoor = false;
    for (let tick = 0; tick < 16000; tick++) {
      resumed.step(.125, [], resumed.frames()[0].pose, undefined, seat);
      const detail = resumed.rideDetails(seat);
      if (detail?.currentStop && detail.open) { nextDoor = true; break; }
    }
    assert.ok(nextDoor, 'no further passenger stop: ' + label + ' ' + JSON.stringify(resumed.inspect()) + ' ' + JSON.stringify(resumed.rideDetails(seat)));
  }
});
