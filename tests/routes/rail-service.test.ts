import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createRailService, type RailDirection, type RailRoute, type RailRun } from '../../packages/simulation/rail-service';
import { createRailRoadCrossings } from '../../packages/simulation/rail-road-crossings';
import { createRegionalRailService, historicalRailRoutes } from '../../packages/simulation/regional-rail-service';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure } from '../../packages/world/rail-infrastructure';

function sampleRoute(): RailRoute {
  return {
    id: 'fixture', length: 2_000, sample: s => ({ x: 0, y: s * .003, z: s, wayId: 77 }),
    stops: [{ id: 'north', name: 'North', s: 125, from: 10, to: 240, side: 1 },
      { id: 'south', name: 'South', s: 1_850, from: 1740, to: 1_960, side: -1 }],
    blocks: Array.from({ length: 20 }, (_, i) => ({ id: 'fixture/' + i, from: i * 100, to: (i + 1) * 100, direction: 1 })),
    switches: [{ nodeId: 2, s: 600, viaWayId: 77, reverseWayId: 81 }],
    crossings: [{ nodeId: 1, s: 650 }],
  };
}

function fixtureRun(id: string, direction: RailDirection): RailRun {
  return { id, routeId: 'fixture', direction,
    fleet: [{ model: 'ed4m-head', facing: -1 }, { model: 'ed4m-motor', facing: 1 }, { model: 'ed4m-head', facing: 1 }],
    category: 'commuter', dispatch: 0, interval: 3_600, turnaround: false };
}

test('opposing trains share canonical blocks and the crossing releases behind the last car', () => {
  let crossingClear = false;
  const switches: number[] = [];
  const routes = [sampleRoute()], runs = [fixtureRun('a',1),fixtureRun('b',-1)];
  const service = createRailService(routes,runs, { crossingClear: () => crossingClear,
    setSwitchRoute: (_node,way) => switches.push(way) });
  for (let i = 0; i < 260; i++) service.tick(.5);
  const train = service.frame('a')!;
  assert.ok(train.cars[2].couplers[1].z < 650);
  assert.ok(train.cars[2].couplers[1].z > 625);
  assert.equal(train.speed,0);
  assert.equal(service.crossingClosed(1),true);
  assert.equal(service.frame('b'),undefined);

  const checkpoint = JSON.parse(JSON.stringify(service.snapshot()));
  const corrupt = structuredClone(checkpoint);
  corrupt.trains[0].blockId = 'unrelated/track';
  assert.equal(service.restore(corrupt),false);
  assert.deepEqual(service.snapshot(),checkpoint);
  crossingClear = true;
  const reload = createRailService(routes,runs,{crossingClear: () => true});
  assert.ok(reload.restore(checkpoint));
  assert.deepEqual(reload.frame('a'),train);
  let released = false, seenReverse = false;
  for (let i = 0; i < 820; i++) {
    service.tick(.5);
    reload.tick(.5);
    const a = service.frame('a'), b = service.frame('b');
    if (!service.crossingClosed(1) && a && a.cars[0].couplers[1].z > 660) released = true;
    if (b) seenReverse = true;
    assert.ok(!(a && b));
  }
  assert.deepEqual(reload.snapshot(),service.snapshot());
  assert.ok(released && seenReverse && switches.includes(77) && switches.includes(81));
});

test('a doorway hold protects passage for a bounded part of the station dwell', () => {
  const service = createRailService([sampleRoute()],[fixtureRun('a',1)]);
  for (let i = 0; i < 45; i++) service.tick(.5);
  const car = service.frame('a')!.cars[1];
  assert.ok(car.doorSeconds < 2.5);
  assert.ok((car.doors['rear-right'] ?? 0) > .6);
  assert.equal(service.holdDoor('a',car.id,'rear-left'),false);
  assert.ok(service.holdDoor('a',car.id,'rear-right'));
  assert.equal(service.frame('a')!.cars[1].doorSeconds,2.5);
  for (let i = 0; i < 95; i++) {
    service.tick(.1);
    service.holdDoor('a',car.id,'rear-right');
  }
  assert.equal(service.frame('a')!.cars[1].doors['rear-right'],undefined);
  assert.ok(service.frame('a')!.speed > 0);
});

test('road users occupy crossings and closed gates expose local physical contacts', () => {
  const infra = new RailInfrastructure({
    schemaVersion: 1, epoch: '2022-01-31', nodes: { '10': [0,-30], '11': [0,0], '12': [0,25] },
    ways: [[77,1520,'contact',3000,'ground',0,[10,11,12]]],
    platforms: [], stations: [], switches: [], crossings: [[11,'level_crossing','yes']],
  }, () => 0);
  const blocks = createRailRoadCrossings(infra), point = { x: 0, z: 0 };
  assert.deepEqual(blocks.boxes(point),[]);
  assert.equal(blocks.clear(11,[{ x: 1, z: 1, radius: .4 }]),false);
  assert.equal(blocks.clear(11,[{ x: 4.6, z: 1, radius: .9 }]),true);
  assert.equal(infra.setCrossingClosed(11,true),true);
  assert.equal(blocks.obstacles(point).length,16);
  assert.equal(blocks.boxes(point).length,2);
  assert.equal(blocks.boxes(point)[0],blocks.boxes(point)[0]);
  assert.equal(blocks.clear(11,blocks.obstacles(point)),true);
  assert.deepEqual(blocks.boxes({ x: 999, z: 0 }),[]);
  infra.setCrossingClosed(11,false);
  assert.deepEqual(blocks.obstacles(point),[]);
});

test('local movement waits for scenery and resumes when the next tiles are ready', () => {
  let ready = false;
  const service = createRailService([sampleRoute()],[fixtureRun('a',1)],{ covered: (_x,z) => ready || z < 385 });
  const focus = { x: 0, z: 295 };
  for (let i = 0; i < 200; i++) service.tick(.5,focus);
  assert.equal(service.frame('a')?.speed,0);
  assert.ok(service.frame('a')!.cars[2].couplers[1].z < 385);
  ready = true;
  for (let i = 0; i < 96; i++) service.tick(.5,focus);
  assert.ok(service.frame('a')!.cars[2].couplers[1].z > 650);
});

test('dated services move complete consists through the Ob and southern routes', () => {
  const path = process.env.NSK_RAIL_TEST_NETWORK || 'apps/web/public/world/rail-058/network.json.gz';
  const data = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
  const infra = attachCityRailBridge(new RailInfrastructure(data,() => NaN));
  const routes = historicalRailRoutes(infra);
  const city = routes.find(route => route.id === 'city-ob')!;
  const south = routes.find(route => route.id === 'south-iskitim')!;
  const byRoute = new Map(routes.map(route => [route.id,route]));
  assert.ok(city.length > 22_000 && south.length > 57_000);
  assert.equal(infra.ways.get(25770565)?.structure,'bridge');
  const routeBridgeRange = new Map(routes.filter(route => route.id !== south.id && route.id !== 'south-cherepanovo')
    .map(route => [route.id,route.blocks.filter(block => block.id.startsWith('25770565/'))]));
  for (const ranges of routeBridgeRange.values()) assert.ok(ranges.length > 2);
  const bridgeApproaches = new Set([25770565, 323672127, 313826824, 100704944, 25770563, 26026821, 26026820, 130590261]);
  for (const route of routes) {
    for (let s = 10; s < route.length - 10; s += 10) {
      const a = route.sample(s - 6), b = route.sample(s + 6);
      const local = bridgeApproaches.has(a.wayId) && bridgeApproaches.has(b.wayId);
      const grade = Math.abs(b.y-a.y)/12;
      assert.ok(grade <= (local ? .018 : .77/12), JSON.stringify({route:route.id,s,grade,from:a.wayId,to:b.wayId}));
    }
  }

  const service = createRegionalRailService(infra,{south:'iskitim'});
  const visits = new Set<string>(), boardable = new Set<string>(), crossed = new Set<string>();
  let restored = false;
  for (let i = 0; i < 21_000; i++) {
    service.tick(.5);
    if (i % 6) continue;
    for (const frame of service.frames()) {
      const route = byRoute.get(frame.routeId)!;
      const s = frame.direction === 1 ? route.stops[0].s + frame.distance : route.stops.at(-1)!.s - frame.distance;
      if (routeBridgeRange.get(route.id)?.some(block => block.from < s && block.to > s)) {
        crossed.add(frame.id + '/' + frame.direction);
        assert.ok(frame.speed > .1);
        // A distant vehicle is hidden by focus culling and retains its frame when ridden.
        assert.equal(service.frames({x: 400_000,z: 400_000}).length,0);
        assert.equal(service.frames({x: 400_000,z: 400_000},frame.id)[0]?.id,frame.id);
        for (const car of frame.cars) {
          assert.ok(car.bogies.every(bogie => Number.isFinite(bogie.y)));
          assert.ok(Math.abs(car.pitch) < .10);
        }
        if (!restored) {
          const reload = createRegionalRailService(infra,{south:'iskitim'});
          assert.ok(reload.restore(JSON.parse(JSON.stringify(service.snapshot()))));
          assert.deepEqual(reload.frame(frame.id),frame);
          restored = true;
        }
      }
      if (frame.speed < .02 && frame.stop) {
        const key = frame.id + '/' + frame.direction + '/' + frame.stop.name;
        visits.add(key);
        if (frame.cars.some(car => Object.values(car.doors).some(value => value > .95))) boardable.add(key);
      }
    }
  }
  for (const key of ['city-emu/-1','city-emu/1','transsib-east/1','transsib-west/-1']) assert.ok(crossed.has(key), key);
  for (const key of ['city-emu/-1/Пригородный Простор','city-emu/1/Новосибирск-Восточный',
    'south-emu/1/Бердск','south-emu/1/Искитим','south-emu/-1/Новосибирск-Главный',
    'transsib-east/1/Новосибирск-Восточный','transsib-west/-1/Обь']) assert.ok(visits.has(key), key);
  for (const key of ['city-emu/-1/Новосибирск-Главный','city-emu/-1/Пригородный Простор',
    'city-emu/1/Новосибирск-Восточный','city-emu/-1/Новосибирск-Восточный',
    'transsib-east/1/Новосибирск-Восточный','transsib-west/-1/Новосибирск-Восточный',
    'south-emu/1/Речпорт','south-emu/1/Нижняя Ельцовка','south-emu/1/Обское море',
    'south-emu/1/Бердск','south-emu/1/Искитим','south-emu/-1/Новосибирск-Главный']) assert.ok(boardable.has(key), key);
  assert.ok(restored);
  assert.ok(!boardable.has('city-emu/-1/Левая Обь'), 'the mapped platform is beyond the supported stock doorway');
});

test('the full southern route reaches Cherepanovo and keeps the consist through the return', () => {
  const path = process.env.NSK_RAIL_TEST_NETWORK || 'apps/web/public/world/rail-058/network.json.gz';
  const data = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
  const infra = attachCityRailBridge(new RailInfrastructure(data,() => NaN));
  const service = createRegionalRailService(infra);
  const stops = new Set<string>();
  let carsAtStart: string[] | undefined;
  for (let i = 0; i < 32_000; i++) {
    service.tick(.5);
    if (i % 8) continue;
    const frame = service.frame('south-emu');
    if (!frame) continue;
    carsAtStart ??= frame.cars.map(car => car.id);
    if (frame.speed > .02 || !frame.stop || !frame.cars.some(car => Object.keys(car.doors).length)) continue;
    stops.add(frame.direction + '/' + frame.stop.name);
    assert.deepEqual(frame.cars.map(car => car.id),carsAtStart);
    if (stops.has('-1/Новосибирск-Главный')) break;
  }
  for (const key of ['1/Бердск','1/Искитим','1/Черепаново','-1/Черепаново','-1/Искитим','-1/Новосибирск-Главный'])
    assert.ok(stops.has(key),key);
});
