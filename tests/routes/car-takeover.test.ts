import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ambientNativeId, ambientSaveId, canTakeTrafficCar, driverDoorReach, driverExitDuration, parkedNativeId, parkedSaveId, planTrafficDriverExit } from '../../packages/simulation/car-takeover';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { createCitySession } from '../../packages/simulation/city-session';
import { createJunctionTraffic, type TrafficPath } from '../../packages/simulation/driving';
import type { PassengerNetwork } from '../../packages/simulation/passenger';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';
import { spawnWalker } from '../../packages/simulation/walk';
import { fromTrafficLocal } from '../../packages/simulation/traffic-car-body';
import { StreetMap, type Square, type Point } from '../../packages/world/area';

const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json', 'utf8')) as PassengerNetwork;
const idle = { side: 0, forward: 0, turn: 0, run: false };
const brake = { throttle: 0, brake: 1, steer: 0 };
const gas = { throttle: 1, brake: 0, steer: 0 };
const start = { id: 'starter-car', position: [205, -345] as Point, headingDeg: 180 };

function harness(native: boolean, fast = false, red: boolean = false) {
  const point: Point = [210, -350];
  const world: Square = { id: 'handover-test', schemaVersion: 1, bounds: { minX: 100, minZ: -490, maxX: 415, maxZ: -105 },
    spawn: { position: point, headingDeg: 180 }, roads: [], paths: [], buildings: [], points: [], surfaces: [],
    landmarks: Object.fromEntries(['monument', 'novat', 'metro'].map(id => [id, { position: point, label: id }])) as Square['landmarks'] };
  const streetMap = new StreetMap(world);
  const district = { world, streetMap, update: () => ({ current: undefined, nearby: [], loading: [] }) };
  const city = createCitySession(district as Parameters<typeof createCitySession>[0], streetMap, network, start, [],
    native ? ground => new CityRigidPhysics(streetMap, (x, z) => streetMap.legacyCovered(x, z), undefined, ground.surfaceAt) : undefined);
  const route = (x: number): TrafficPath => ({ length: 120, at: distance => ({ x, z: -370 + distance, yaw: 0 }),
    speedLimitAt: () => fast ? 10 : 0,
    crossings: red ? [{ distance: 38, stop: 34, phase: 0 }] : [] });
  const sim = createJunctionTraffic([
    { path: route(214), distance: red ? 12 : 20, cruise: 10, speed: red ? 9 : fast ? 4 : 0, steeringSide: 'left' },
    { path: route(224), distance: red ? 12 : 20, cruise: 10, speed: red ? 9 : fast ? 4 : 0, steeringSide: 'right' },
  ], [
    { x: 198, z: -350, yaw: 0, model: 0 },
    { x: 192, z: -350, yaw: 0, model: 1 },
    { x: 186, z: -350, yaw: 0, model: 2 },
  ], undefined, city.physics);
  const traffic = {
    trafficStep: sim.step, trafficObstacles: sim.obstacles, reseatTraffic: sim.reseat, trafficCars: sim.states,
    claimTraffic: sim.claim, restoreTrafficClaims: sim.restoreClaims, syncPhysicalTraffic: sim.syncPhysical,
    parkedTrafficCars: sim.parkedStates, claimParkedTraffic: sim.claimParked, restoreParkedTrafficClaims: sim.restoreParkingClaims,
  };
  const actor = spawnWalker(streetMap);
  const step = (seconds: number, controls = brake) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) city.tick(actor, idle, controls, 1 / 60, traffic);
  };
  return { city, traffic, actor, step };
}

test('every parking model shares the E prompt, native body and portable ownership', async () => {
  await initRigidPhysics();
  const { city, traffic, actor, step } = harness(true);
  try {
    step(1);
    for (const index of [0, 1, 2]) {
      const frame = traffic.parkedTrafficCars()[index], id = parkedNativeId(index);
      const original = city.physics!.engine.vehicles.find(vehicle => vehicle.id === id)!;
      city.physics!.removePedestrian();
      Object.assign(actor, fromTrafficLocal(frame, -1.58, .28));
      delete actor.rigidWalker;
      delete actor.rigidFeet;
      step(.2);
      if (index === 0) {
        original.body.setLinvel({ x: 0, y: 0, z: 1.6 }, true);
        assert.equal(city.carAction(actor, traffic), undefined);
        assert.equal(city.interact(actor, traffic), 'none');
        original.body.setLinvel({ x: 0, y: 0, z: .55 }, true);
      }
      assert.equal(city.carAction(actor, traffic), 'enter');
      assert.equal(city.interact(actor, traffic), 'entered-car');
      step(.2);
      assert.equal(city.driving().vehicleId, parkedSaveId(index));
      assert.equal(city.driving().model, index);
      assert.equal(city.physics!.engine.vehicles.find(vehicle => vehicle.id === id), original);
      assert.equal(traffic.parkedTrafficCars()[index].active, false);
      assert.equal(city.interact(actor, traffic), 'exited-car');
    }
    const save = parseSave(exportSave(createSnapshot({ ...actor, ...city.saveCars(), passenger: city.passenger(),
      worldRelease: 'parking', locale: 'en' })));
    const prepared = city.prepare(save, traffic);
    assert.ok(prepared);
    city.restore(prepared, actor, traffic);
    step(.3);
    assert.ok(traffic.parkedTrafficCars().every(frame => !frame.active));
    assert.equal(city.activity(actor).acquiredCars.filter(car => car.parked).length, 3);
  } finally {
    city.physics!.engine.dispose();
  }
});

test('driver door reach mirrors with steering side and respects a blocked doorway', () => {
  const car = { x: 5, z: 8, yaw: Math.PI / 3 };
  const left = fromTrafficLocal(car, 1.55, 0.28);
  const right = fromTrafficLocal(car, -1.55, 0.28);
  assert.ok(driverDoorReach(left, car, 'left', () => false));
  assert.ok(driverDoorReach(right, car, 'right', () => false));
  assert.ok(!driverDoorReach(left, car, 'right', () => false));
  assert.ok(!driverDoorReach(right, car, 'left', () => false));
  assert.ok(!driverDoorReach(left, car, 'left', () => true));
  assert.equal(planTrafficDriverExit(car, 'left', left, () => true, []), undefined);
  assert.ok(planTrafficDriverExit(car, 'left', left, () => false, []));
});

test('a moving car has no takeover action on the correct side', () => {
  const { city, traffic, actor } = harness(false, true);
  Object.assign(actor, fromTrafficLocal(traffic.trafficCars()[0], 1.55, 0.28));
  assert.equal(city.carAction(actor, traffic), undefined);
  assert.equal(city.interact(actor, traffic), 'none');
  assert.ok(traffic.trafficCars()[0].active);
  assert.equal(city.saveCars().parkedCars.length, 0);
});

for (const native of [false, true]) {
  test(`same-car takeover preserves the original starter, saved vehicles and ${native ? 'native body' : 'route slot'}`, async () => {
    if (native) await initRigidPhysics();
    const { city, traffic, actor, step } = harness(native);
    const index = native ? 1 : 0;
    const side = native ? -1 : 1;
    const nativeId = ambientNativeId(index);
    const saveId = ambientSaveId(index);
    const starterBefore = city.starterDriving();
    if (native) step(1.5);
    let frame = traffic.trafficCars()[index];
    const body = city.physics?.engine.vehicles.find(vehicle => vehicle.id === nativeId)?.body;
    if (native) assert.ok(body);
    Object.assign(actor, fromTrafficLocal(frame, -side * 1.52, 0.28));
    assert.equal(city.interact(actor, traffic), 'none');
    Object.assign(actor, fromTrafficLocal(frame, side * 1.52, 0.28));
    if (native) {
      city.physics!.removePedestrian();
      delete actor.rigidFeet;
      delete actor.rigidWalker;
      step(0.3);
      frame = traffic.trafficCars()[index];
    }
    assert.equal(city.carAction(actor, traffic), 'takeover', JSON.stringify({ actor, frame }));
    assert.equal(city.interact(actor, traffic), 'car-handover');
    assert.equal(city.activity(actor).acquiredCars[0]?.index, index);
    assert.equal(traffic.trafficCars()[index].active, false);
    assert.ok(!traffic.trafficObstacles().some(obstacle => obstacle.trafficIndex === index));
    const seated = city.activity(actor).departingDriver;
    assert.ok(seated);
    step(0.18);
    assert.ok(city.activity(actor).departingDriver!.reach > 0.5);
    assert.equal(city.activity(actor).departingDriver!.x, seated.x, 'the driver remains seated while the player reaches');
    step(0.55);
    const egress = city.activity(actor).departingDriver;
    assert.ok(egress && Math.hypot(seated.x - egress.x, seated.z - egress.z) > 0.65);
    assert.equal(city.driving().occupied, false);
    step(driverExitDuration);
    assert.equal(city.driving().occupied, true);
    assert.equal(city.driving().vehicleId, saveId);
    assert.equal(city.starterDriving().vehicleId, starterBefore.vehicleId);
    assert.ok(Math.hypot(city.starterDriving().x - starterBefore.x, city.starterDriving().z - starterBefore.z) < 0.15);
    if (native) assert.equal(city.physics?.engine.vehicles.find(vehicle => vehicle.id === nativeId)?.body, body);
    const departure = city.driving();
    step(1.4, gas);
    assert.ok(city.driving().z > departure.z + 0.7);
    const save = parseSave(exportSave(createSnapshot({ ...actor, ...city.saveCars(), passenger: city.passenger(),
      worldRelease: 'test', locale: 'ru' })));
    assert.equal(save.driving?.vehicleId, saveId);
    assert.equal(save.parkedCars?.[0].vehicleId, starterBefore.vehicleId);
    const prepared = city.prepare(save, traffic);
    assert.ok(prepared);
    city.restore(prepared, actor, traffic);
    step(0.3, gas);
    assert.equal(city.driving().vehicleId, saveId);
    assert.equal(traffic.trafficCars()[index].active, false);
    assert.ok(city.driving().z >= save.z);
    step(3);
    assert.equal(city.interact(actor, traffic), 'exited-car');
    assert.equal(city.driving().occupied, false);
    assert.equal(city.carAction(actor, traffic), 'enter');
    assert.equal(city.interact(actor, traffic), 'entered-car');
    assert.equal(city.driving().vehicleId, saveId);
  });
}

test('native traffic brakes early enough to reach a takeable stationary state at the red line', async () => {
  await initRigidPhysics();
  const { actor, city, traffic, step } = harness(true, true, true);
  step(6);
  const stopped = traffic.trafficCars()[0];
  assert.ok(stopped.physical && canTakeTrafficCar(stopped), JSON.stringify(stopped));
  assert.ok(stopped.z < -336, 'the sedan stays behind its line');
  step(1.4);
  assert.ok(Math.abs(traffic.trafficCars()[0].z - stopped.z) < 0.15);
  Object.assign(actor, fromTrafficLocal(stopped, 1.55, 0.28));
  assert.equal(city.carAction(actor, traffic), 'takeover');
});
