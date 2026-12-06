import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createRailBoarding, railDoorPath, railGangwayBetween, railWorld } from '../../packages/simulation/rail-boarding';
import { readRailPassengerSave } from '../../packages/simulation/rail-passenger-save';
import { createRegionalRailService, historicalRailRoutes } from '../../packages/simulation/regional-rail-service';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure } from '../../packages/world/rail-infrastructure';
import { railStock } from '../../packages/world/rail-stock';

const path = process.env.NSK_RAIL_TEST_NETWORK || 'apps/web/public/world/rail-058/network.json.gz';
const input = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
const neutral = { side: 0, forward: 0 };

test('the westbound TVZ coach offers boarding only with a supported terminal exit', () => {
  const infra=attachCityRailBridge(new RailInfrastructure(input,()=>NaN));
  const service=createRegionalRailService(infra), rider=createRailBoarding(service,infra,()=>true);
  const run='transsib-west', carId=run+'/8';
  const visit=(name:string)=>{
    for(let i=0;i<12_000;i++) {
      service.tick(.5);
      const train=service.frame(run), car=train?.cars.find(car=>car.id===carId);
      if(train?.stop?.name===name && car && Object.values(car.doors).some(open=>open>.95)) return {train,car};
    }
    return assert.fail('No usable TVZ berth at '+name);
  };
  const start=visit('Новосибирск-Главный');
  const other=start.train.cars.find(car=>car.id===run+'/4')!;
  assert.ok(Object.keys(other.doors).length);
  assert.equal(other.onwardExitUnavailable,true);
  const layout=railStock[start.car.model].interior!;
  const atMain=layout.doors.find(door=>door.id==='front-left')!;
  const path=railDoorPath(start.car,atMain,atMain.z,start.train.stop!.platformId!,infra)!;
  assert.ok(path);
  assert.notEqual(rider.board(rider.reach(railWorld(start.car,path[0]),start.car.yaw)),undefined);
  for(let i=0;i<360 && rider.rider()?.transition;i++) { service.tick(1/120); rider.walk(1/120,neutral); }
  assert.equal(rider.rider()?.carId,carId);
  const stop=visit('Обь');
  assert.ok(stop.train.distance-start.train.distance>15_000);
  assert.equal(stop.car.id,carId);
  for(let i=0;i<260 && !rider.presentation()?.canExit;i++) rider.walk(1/120,{side:-1,forward:0});
  assert.ok(rider.alight());
  let landing: ReturnType<typeof rider.walk>['landing'];
  for(let i=0;i<360 && !landing;i++){ service.tick(1/120); landing=rider.walk(1/120,neutral).landing; }
  assert.ok(landing);
  assert.equal(infra.platformAt(landing.x,landing.z)?.platform.id,'way/240148635');
});

test('the eastbound TVZ coach boards at Glavny and alights onto Vostochny mainline platform', () => {
  const infra=attachCityRailBridge(new RailInfrastructure(input,()=>NaN));
  const service=createRegionalRailService(infra), rider=createRailBoarding(service,infra,()=>true);
  const run='transsib-east', carId=run+'/4';
  const visit=(name:string)=>{
    for(let i=0;i<16_000;i++) {
      service.tick(.5);
      const train=service.frame(run), car=train?.cars.find(car=>car.id===carId);
      if(train?.stop?.name===name && car && Object.values(car.doors).some(open=>open>.95)) return {train,car};
    }
    return assert.fail('No usable TVZ berth at '+name);
  };
  const start=visit('Новосибирск-Главный');
  assert.equal(start.car.onwardExitUnavailable,false);
  const layout=railStock[start.car.model].interior!;
  const doorId=Object.entries(start.car.doors).find(([,open])=>(open??0)>.95)![0];
  const atMain=layout.doors.find(door=>door.id===doorId)!;
  const path=railDoorPath(start.car,atMain,atMain.z,start.train.stop!.platformId!,infra)!;
  assert.ok(path);
  assert.notEqual(rider.board(rider.reach(railWorld(start.car,path[0]),start.car.yaw)),undefined);
  for(let i=0;i<360 && rider.rider()?.transition;i++) { service.tick(1/120); rider.walk(1/120,neutral); }
  assert.equal(rider.rider()?.carId,carId);
  const stop=visit('Новосибирск-Восточный');
  assert.ok(stop.train.distance-start.train.distance>6_000);
  const exitDoor=railStock[stop.car.model].interior!.doors.find(d=>(stop.car.doors[d.id]??0)>.95)!;
  const aisleDir=Math.sign(exitDoor.z-rider.rider()!.z);
  for(let i=0;i<1600 && Math.abs(exitDoor.z-rider.rider()!.z)>=.026;i++) rider.walk(1/60,{side:0,forward:aisleDir});
  for(let i=0;i<260 && !rider.presentation()?.canExit;i++) rider.walk(1/120,{side:-exitDoor.side,forward:0});
  assert.ok(rider.alight());
  let landing: ReturnType<typeof rider.walk>['landing'];
  for(let i=0;i<360 && !landing;i++){ service.tick(1/120); landing=rider.walk(1/120,neutral).landing; }
  assert.ok(landing);
  assert.equal(infra.platformAt(landing.x,landing.z)?.platform.id,'way/53454613');
});

test('a moving ED4M passenger walks the coupled vestibules and can restore between cars', () => {
  const infra=attachCityRailBridge(new RailInfrastructure(input,()=>NaN));
  let service=createRegionalRailService(infra), rider=createRailBoarding(service,infra,()=>true);
  for(let i=0;i<120;i++) service.tick(.5);
  const frame=service.frame('city-emu')!;
  assert.ok(frame.speed>2);
  const [a,b,c]=frame.cars;
  const link=railGangwayBetween(a,b)!;
  assert.ok(link);
  assert.equal(railGangwayBetween(a,c),undefined,'a nonadjacent car is beyond the physical gangway');
  const state={ runId:frame.id,carId:a.id,x:0,z:link.from.z-link.from.end*.32,yaw:Math.PI,squatting:false };
  assert.ok(rider.validate(state,service.frame));
  rider.restore(state);
  let imported=false, previous=rider.presentation()!.world;
  for(let tick=0;tick<200 && rider.rider()?.carId!==b.id;tick++) {
    service.tick(1/120);
    const after=rider.walk(1/120,{side:0,forward:link.from.end});
    const ride=rider.presentation()!;
    assert.ok(Math.hypot(ride.world.x-previous.x,ride.world.y-previous.y,ride.world.z-previous.z)<.22);
    previous=ride.world;
    if(!imported && (ride.rider.gangway?.progress??0)>.3) {
      const checkpoint=readRailPassengerSave(JSON.parse(JSON.stringify({service:service.snapshot(),rider:rider.snapshot()})))!;
      assert.ok(checkpoint.rider?.gangway);
      const reload=createRegionalRailService(infra);
      assert.ok(reload.restore(checkpoint.service));
      const counterpart=createRailBoarding(reload,infra,()=>true);
      assert.ok(counterpart.validate(checkpoint.rider,reload.frame));
      assert.equal(counterpart.validate({...checkpoint.rider,gangway:{carId:c.id,progress:.4}},reload.frame),false);
      counterpart.restore(checkpoint.rider);
      assert.deepEqual(counterpart.presentation()?.world,ride.world);
      service=reload; rider=counterpart; imported=true;
    }
    if(ride.rider.carId===b.id) assert.equal(typeof after.yawDelta,'number');
  }
  assert.ok(imported);
  assert.equal(rider.rider()?.carId,b.id);
  assert.equal(rider.rider()?.gangway,undefined);
});

test('city carriage seven connects the mapped Glavny and Zhilmassiv platforms', () => {
  const infra = attachCityRailBridge(new RailInfrastructure(input, () => NaN));
  const service = createRegionalRailService(infra);
  const rider = createRailBoarding(service, infra, () => true);
  const carId = 'city-emu/7';
  const runId = 'city-emu';
  const stopAt = (name: string) => {
    for (let i = 0; i < 4000; i++) {
      service.tick(.25);
      const train = service.frame(runId);
      const car = train?.cars.find(candidate => candidate.id === carId);
      if (train?.stop?.name === name && car?.doors['front-right'] === 1) return { train, car };
    }
    return assert.fail(`The named carriage did not open at ${name}`);
  };
  const departure = stopAt('Новосибирск-Главный');
  const door = railStock[departure.car.model].interior!.doors.find(door => door.id === 'front-right')!;
  const yaw = Math.atan2(-Math.cos(departure.car.yaw), Math.sin(departure.car.yaw));
  const approach = { x: -1672.6241, z: -769.0616 };
  let candidate: ReturnType<typeof rider.reach>;
  for (let advance = 0; advance <= .55 && !candidate; advance += .025) {
    const x = approach.x + Math.sin(yaw) * advance;
    const z = approach.z + Math.cos(yaw) * advance;
    const platform = infra.platformAt(x,z);
    if (platform) candidate = rider.reach({ x, y: platform.y, z },yaw);
  }
  assert.equal(candidate?.car.id,carId);
  assert.equal(candidate?.door.id,door.id);
  assert.notEqual(rider.board(candidate),undefined);
  for (let i = 0; i < 480 && rider.rider()?.transition; i++) rider.walk(1/120,neutral);
  const arrival = stopAt('Жилмассив');
  const inaccessible = arrival.train.cars.find(car=>car.id==='city-emu/3')!;
  assert.equal(Object.keys(inaccessible.doors).length,0,'the wide gap at car three never releases the doors');
  assert.equal(rider.rider()?.carId,carId);
  assert.ok(arrival.train.distance - departure.train.distance > 6000);
  assert.equal(rider.presentation()?.canExit,true);
  assert.equal(rider.alight(),true);
  let landing: ReturnType<typeof rider.walk>['landing'];
  for (let i = 0; i < 480 && !landing; i++) landing = rider.walk(1/120,neutral).landing;
  assert.ok(landing);
  const support = infra.platformAt(landing.x, landing.z);
  assert.equal(support?.platform.id,'way/55562081');
  assert.ok(Math.abs(support!.y-landing.y)<.01);
  assert.equal(rider.rider(),undefined);
  const candidateAtLanding = { x: landing.x, y: landing.y, z: landing.z };
  const closed = { ...arrival.train, cars: arrival.train.cars.map(car => ({ ...car, doors: {} })) };
  const closedVisit = createRailBoarding({ frame:()=>closed,frames:()=>[closed],holdDoor:()=>true },infra,()=>true);
  assert.equal(closedVisit.reach(candidateAtLanding,landing.yaw),undefined,'an identical platform does not admit a closed door');
  assert.ok(Object.keys(arrival.car.doors).every(id=>id.endsWith('right')),'the opposite side remains closed');
});

for (const trip of [
  { run: 'city-emu', end: 'Пригородный Простор', direction: -1, minimum: 8_000 },
  { run: 'south-emu', end: 'Черепаново', direction: 1, minimum: 100_000 },
] as const) test('board and restore a moving passenger on ' + trip.run, () => {
  const infra = attachCityRailBridge(new RailInfrastructure(input, () => NaN));
  let service = createRegionalRailService(infra);
  let rider = createRailBoarding(service,infra,() => true);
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
  const direction = { x: -start.door.side * Math.cos(start.car.yaw), z: start.door.side * Math.sin(start.car.yaw) };
  const threshold = railWorld(start.car,start.points[0]);
  assert.equal(rider.reach(threshold,start.car.yaw,{ x: -direction.x,z: -direction.z }),undefined);
  assert.equal(rider.reach(threshold,start.car.yaw,direction)?.door.id,start.door.id);
  const approach = railWorld(start.car,{ ...start.points[0], x: start.points[0].x + .92 * start.door.side });
  const doorApproach = { x: approach.x, z: approach.z,
    yaw: Math.atan2(-start.door.side * Math.cos(start.car.yaw),start.door.side * Math.sin(start.car.yaw)) };
  assert.equal(infra.platformAt(approach.x,approach.z)?.platform.id,start.train.stop?.platformId);
  assert.notEqual(rider.board(start),undefined);
  const boardingPosition = rider.presentation()!.world;
  for (let i = 0; i < 360 && rider.rider()?.transition; i++) {
    service.tick(1/120);
    const before = rider.presentation()!.world;
    rider.walk(1/120,neutral);
    const after = rider.presentation()!.world;
    assert.ok(Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z) < .03);
    if (i === 60) {
      const saved = readRailPassengerSave(JSON.parse(JSON.stringify({ service: service.snapshot(), rider: rider.snapshot() })))!;
      assert.ok(saved.rider?.transition);
      const reload = createRegionalRailService(infra);
      assert.ok(reload.restore(saved.service));
      const counterpart = createRailBoarding(reload,infra,() => true);
      assert.ok(counterpart.validate(saved.rider,reload.frame));
      counterpart.restore(saved.rider);
      assert.deepEqual(counterpart.presentation()?.world,after);
      service = reload;
      rider = counterpart;
    }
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
      service = reload;
      rider = counterpart;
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
  let reverse: ReturnType<typeof rider.reach>, reverseWait = 0;
  for (let i = 0; i < 7000 && !reverse; i++) {
    service.tick(.5);
    reverseWait += .5;
    if (service.frame(trip.run)?.direction === trip.direction) continue;
    reverse = rider.reach(landing,landing.yaw);
  }
  assert.ok(reverse,JSON.stringify({ landing, final: service.snapshot().trains.find(t=>t.id===trip.run) }));
  assert.equal(reverse.train.id,trip.run);
  assert.equal(reverse.train.direction,-trip.direction);
  assert.notEqual(rider.board(reverse),undefined);
  console.log('RAIL_PASSENGER ' + JSON.stringify({ run: trip.run, approach: doorApproach, car: boarded.car.id,
    distance: terminal.train.distance - boardedDistance, reverseWait, terminal: trip.end }));
});
