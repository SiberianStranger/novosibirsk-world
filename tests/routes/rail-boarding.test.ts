import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createRailBoarding, railWorld } from '../../packages/simulation/rail-boarding';
import { readRailPassengerSave } from '../../packages/simulation/rail-passenger-save';
import { createRegionalRailService, historicalRailRoutes } from '../../packages/simulation/regional-rail-service';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure } from '../../packages/world/rail-infrastructure';
import { railStock } from '../../packages/world/rail-stock';

const path = process.env.NSK_RAIL_TEST_NETWORK || 'apps/web/public/world/rail-058/network.json.gz';
const input = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
const neutral = { side: 0, forward: 0 };

for (const trip of [
  { run: 'city-emu', end: 'Пригородный Простор', direction: -1, minimum: 8_000 },
  { run: 'south-emu', end: 'Черепаново', direction: 1, minimum: 100_000 },
] as const) test('board and restore a moving passenger on ' + trip.run, () => {
  const infra = attachCityRailBridge(new RailInfrastructure(input, () => NaN));
  const service = createRegionalRailService(infra);
  const rider = createRailBoarding(service,infra,() => true);
  let start: ReturnType<typeof rider.reach>;
  for (let i = 0; i < 550 && !start; ++i) {
    service.tick(.5);
    const train = service.frame(trip.run);
    if (train?.stop?.name !== 'Новосибирск-Главный' || train.direction !== trip.direction) continue;
    for (const car of train.cars.slice(2, 6)) {
      for (const door of railStock[car.model].interior?.doors ?? []) {
        const point = railWorld(car,{ x: door.x + .50 * door.side, y: door.y, z: door.z });
        const platform = infra.platformAt(point.x,point.z);
        if (!platform) continue;
        const person = { ...point, y: platform.y };
        assert.equal(rider.reach({ ...person, y: person.y - .65 },car.yaw),undefined);
        start = rider.reach(person,car.yaw);
        if (start?.train.id === trip.run) break;
        start = undefined;
      }
      if (start) break;
    }
  }
  assert.ok(start,'a supported platform door must be reachable');
  assert.notEqual(rider.board(start),undefined);
  const boardingPosition = rider.presentation()!.world;
  for (let i = 0; i < 360 && rider.rider()?.transition; i++) {
    service.tick(1/120);
    const before = rider.presentation()!.world;
    rider.walk(1/120,neutral);
    const after = rider.presentation()!.world;
    assert.ok(Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z) < .03);
  }
  const boarded = rider.presentation()!;
  assert.equal(boarded.rider.transition,undefined);
  assert.ok(boarded.world.y > boardingPosition.y + .2);
  const lateral = boarded.rider.x < 0 ? -1 : 1;
  for (let i = 0; i < 70 && Math.abs(rider.rider()!.x) > .075; i++) rider.walk(1/60,{ side: lateral, forward: 0 });
  assert.ok(Math.abs(rider.rider()!.x) < .22);
  const steps = rider.rider()!.z > 0 ? -1 : 1;
  for (let i = 0; i < 340 && !rider.seat(); i++) rider.walk(1/60,{ side: 0, forward: steps });
  assert.ok(rider.rider()?.seat,'walking the aisle reaches a free seat');

  const route = historicalRailRoutes(infra).find(route => route.id === start!.train.routeId)!;
  const bridge = route.blocks.filter(block => block.id.startsWith('25770565/'));
  let restored = false, arrived = false;
  const boardedDistance = service.frame(trip.run)!.distance;
  for (let i = 0; i < 21_000; ++i) {
    service.tick(.5);
    const frame = rider.presentation()!;
    assert.equal(frame.rider.carId,boarded.car.id);
    const s = trip.direction === 1 ? route.stops[0].s + frame.train.distance : route.stops.at(-1)!.s - frame.train.distance;
    const witness = bridge.length ? bridge.some(block => s > block.from && s < block.to) : frame.train.distance > 30_000;
    if (frame.train.speed > 5 && witness && !restored) {
      const raw = JSON.stringify({ service: service.snapshot(), rider: rider.snapshot() });
      const checkpoint = readRailPassengerSave(JSON.parse(raw));
      assert.ok(checkpoint,raw);
      const reload = createRegionalRailService(infra);
      assert.ok(reload.restore(checkpoint.service));
      const counterpart = createRailBoarding(reload,infra,() => true);
      assert.ok(counterpart.validate(checkpoint.rider!,reload.frame));
      counterpart.restore(checkpoint.rider);
      assert.deepEqual(counterpart.presentation(),frame);
      restored = true;
    }
    if (frame.train.stop?.name === trip.end && frame.train.direction === trip.direction &&
        Object.values(frame.car.doors).some(open => open > .95)) {
      arrived = true;
      assert.ok(frame.train.distance - boardedDistance >= trip.minimum);
      break;
    }
  }
  assert.ok(restored && arrived);
  const terminal = rider.presentation()!;
  const door = railStock[terminal.car.model].interior!.doors.find(d => (terminal.car.doors[d.id] ?? 0) > .95)!;
  assert.equal(rider.alight(), false, 'seated passengers must stand first');
  assert.equal(rider.seat(), true);
  const aisleDirection = Math.sign(door.z - rider.rider()!.z);
  for (let i = 0; i < 900 && Math.abs(door.z - rider.rider()!.z) >= .026; i++)
    rider.walk(1/60,{ side: 0, forward: aisleDirection });
  for (let i = 0; i < 120 && !rider.presentation()?.canExit; i++)
    rider.walk(1/60,{ side: -door.side, forward: 0 });
  assert.ok(rider.alight(),'open door must reach the terminal platform');
  let landing: ReturnType<typeof rider.walk>['landing'];
  for (let i = 0; i < 360 && !landing; i++) {
    service.tick(1/120);
    landing = rider.walk(1/120,neutral).landing;
  }
  assert.ok(landing);
  const support = infra.platformAt(landing.x,landing.z)!;
  assert.equal(support.platform.id,terminal.train.stop?.platformId);
  assert.ok(Math.abs(landing.y - support.y) < .01);
  assert.equal(rider.rider(),undefined);
});
