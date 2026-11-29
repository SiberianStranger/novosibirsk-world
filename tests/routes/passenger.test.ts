import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPassenger, stationFloor, type PassengerMotion, type PassengerNetwork } from '../../packages/simulation/passenger.ts';
import { busPoint, urbanBus } from '../../packages/simulation/bus-driving.ts';
import { createCitySession } from '../../packages/simulation/city-session.ts';
import { makeScheduledBusRoutes } from '../../packages/simulation/city-traffic.ts';
import { createScheduledBusTraffic } from '../../packages/simulation/scheduled-buses.ts';
import { createJunctionTraffic } from '../../packages/simulation/driving.ts';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save.ts';
import { CAMERA_DISTANCE, spawnWalker } from '../../packages/simulation/walk.ts';
import { StreetMap, type Square } from '../../packages/world/area.ts';
import { loadStreamedSquare } from '../../packages/world/streamed-square.ts';

const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json', 'utf8')) as PassengerNetwork;
const point = ([x, z]: [number, number]) => ({ x, z });
const busStop = point(network.bus.stops[0].boarding!);
const metroEntry = point(network.metro.stops[0].position);

function advance(p: ReturnType<typeof createPassenger>, seconds: number, motion?: PassengerMotion) {
  for (let tick = 0; tick < Math.round(seconds * 20); tick++) p.step(0.05, motion);
}

test('wrong location cannot board; bus waits, opens and reaches the correct curb', () => {
  const p = createPassenger(network);
  assert.equal(p.interact({ x: busStop.x + 10, z: busStop.z }).result, 'none');
  advance(p, 20);
  assert.equal(p.interact(busStop).result, 'wait');
  assert.ok(p.presentation(busStop).waitSeconds >= 55);
  assert.equal(p.snapshot().zone, 'street');
  advance(p, 56.5);
  assert.equal(p.interact(busStop).result, 'board');
  assert.equal(p.presentation().scene, 'bus');
  assert.equal(p.presentation().doorsOpen, true);
  const originPose = p.presentation().busPose!;
  advance(p, 25);
  assert.equal(p.presentation().doorsOpen, false);
  assert.ok(p.presentation().busPose!.z > originPose.z + 15);
  assert.equal(p.interact().result, 'request-stop');
  assert.equal(p.interact().result, 'none');
  advance(p, 30, { side: 0, forward: 1 });
  advance(p, 11);
  assert.equal(p.snapshot().zone, 'arrived');
  assert.equal(p.interact().result, 'none', 'walk to the middle door first');
  advance(p, 2, { side: 0, forward: -1 });
  const exit = p.interact();
  assert.equal(exit.result, 'alight');
  assert.deepEqual(exit.position, point(network.bus.stops[1].boarding!));
  assert.equal(exit.snapshot.zone, 'street');
});

test('metro requires the public corridor and the correct platform, then releases to the mapped exit footway', () => {
  const p = createPassenger(network);
  assert.equal(p.interact(metroEntry).result, 'enter-metro');
  assert.equal(p.snapshot().zone, 'passage');
  assert.equal(p.interact().result, 'exit-street', 'backtracking at the entrance is possible');
  assert.equal(p.interact(metroEntry).result, 'enter-metro');
  advance(p, 3, { side: -1, forward: 0 });
  assert.ok(p.snapshot().x < 1.28, 'corridor wall limits lateral movement');
  advance(p, 16, { side: 0, forward: 1 });
  assert.equal(p.snapshot().zone, 'platform');
  assert.equal(p.interact().result, 'none', 'the train is not accessible from the stair opening');
  advance(p, 1.2, { side: -1, forward: 0 });
  assert.equal(p.interact().result, 'wait');
  advance(p, p.presentation().waitSeconds + 0.2);
  assert.equal(p.interact().result, 'board');
  assert.equal(p.presentation().scene, 'metro');
  assert.equal(p.presentation().direction, network.metro.direction);
  const boardingRailPosition = p.presentation().vehiclePose!;
  advance(p, 72);
  assert.ok(p.presentation().vehiclePose!.z < boardingRailPosition.z - 450);
  advance(p, network.metro.dwell + network.metro.travelSeconds + 1 - 72);
  assert.equal(p.interact().result, 'alight');
  assert.equal(p.snapshot().station, 1);
  assert.equal(p.presentation().stop, 'Красный проспект');
  assert.equal(p.interact().result, 'none', 'surface egress requires the destination passage');
  advance(p, 2, { side: 1, forward: 0 });
  advance(p, 16, { side: 0, forward: -1 });
  assert.equal(p.snapshot().zone, 'passage');
  assert.ok(stationFloor(p.snapshot().z) > -0.1);
  const exit = p.interact();
  assert.equal(exit.result, 'exit-street');
  assert.deepEqual(exit.position, point(network.metro.stops[1].streetSpawn!));
  assert.ok(exit.position.z < -512, 'destination is north of the former P2 boundary');
  assert.equal(p.interact(exit.position).result, 'enter-metro');
  assert.equal(p.snapshot().station, 1);
  assert.deepEqual(p.interact().position, exit.position);
});

test('portable checkpoints resume the same ride, waiting time and destination', () => {
  const original = createPassenger(network);
  assert.equal(original.interact(busStop).result, 'board');
  advance(original, 23, { side: 0, forward: -0.12 });
  const saved = JSON.parse(JSON.stringify(original.snapshot()));
  const copy = createPassenger(network);
  assert.ok(copy.restore(saved));
  assert.deepEqual(copy.presentation(), original.presentation());
  assert.equal(copy.restore({ ...saved, x: 90 }), false);
  assert.equal(copy.restore({ ...saved, routeId: network.metro.id }), false);
  assert.equal(copy.restore({ ...saved, station: 1 }), false);
  advance(original, 40);
  advance(copy, 40);
  assert.deepEqual(copy.interact(), original.interact());

  const waiting = createPassenger(network);
  advance(waiting, 38);
  assert.ok(copy.restore(waiting.snapshot()));
  assert.equal(copy.presentation(busStop).waitSeconds, waiting.presentation(busStop).waitSeconds);
});

test('published segments and door anchors preserve their direction and metric scale', () => {
  const length = (path: [number, number][]) => path.slice(1)
    .reduce((sum, [x, z], i) => sum + Math.hypot(x - path[i][0], z - path[i][1]), 0);
  assert.ok(length(network.bus.path) > 300 && length(network.bus.path) < 325);
  assert.ok(Math.abs(length(network.metro.path) - 1284.59) < 0.05);
  assert.ok(network.bus.path[0][1] < network.bus.path.at(-1)![1]);
  for (const i of [0, 1] as const) {
    const [x] = network.bus.path[i === 0 ? 0 : network.bus.path.length - 1];
    assert.ok(network.bus.stops[i].boarding![0] < x);
  }
});

test('one bus changes hands at its left driver door and resumes the same motion and indicator from a file', () => {
  const original = createPassenger(network);
  const pose = original.presentation().busPose!;
  const left = busPoint(pose, 1.95, urbanBus.driverDoor);
  const right = busPoint(pose, -1.95, urbanBus.passengerDoor);
  assert.equal(original.presentation(right).action, 'board');
  assert.equal(original.presentation(left).action, 'drive-bus');
  assert.equal(original.interact(left, [{ ...busPoint(pose, 0, 6.05), radius: 0.5 }]).result, 'none');
  assert.equal(original.snapshot().bus, undefined);
  assert.equal(original.interact(left).result, 'drive-bus');
  assert.deepEqual(busPoint(original.busFrame()!, 0, 0), busPoint(pose, 0, 0));
  assert.equal(original.busObstacles().length, 6, 'the handover keeps one bus body and a disembarked driver');
  const input = { throttle: 1, steer: 0, brake: 0 };
  original.driveBus(0.25, input, []);
  assert.equal(original.busFrame()!.speed, 0, 'the vehicle waits for the departing driver');
  const seat = original.presentation().driverExit!;
  advance(original, 1.15);
  assert.ok(original.presentation().driverExit!.height < seat.height);
  const handoverCopy = createPassenger(network);
  assert.ok(handoverCopy.restore(original.snapshot()));
  advance(original, 6);
  advance(handoverCopy, 6);
  assert.deepEqual(handoverCopy.snapshot(), original.snapshot());
  assert.equal(original.snapshot().bus!.handover, 1);
  original.setBusSignal(-1);
  for (let i = 0; i < 6 * 60; i++) {
    original.driveBus(1 / 60, input, []);
    original.step(1 / 60);
  }
  const drive = original.busFrame()!;
  assert.ok(drive.speed > 8.5 && drive.speed < 10, 'the loaded bus accelerates progressively');
  assert.ok(drive.telemetry.powerKw > 90 && drive.telemetry.powerKw <= urbanBus.powerKw);
  assert.equal(original.interact().result, 'cannot-exit-bus');
  assert.equal(original.presentation().busSignal, -1);
  const checkpoint = createSnapshot({
    worldRelease: 'bus-route-test', tick: 360, locale: 'en', x: drive.x, z: drive.z, yaw: drive.yaw,
    cameraYaw: drive.yaw, cameraPitch: 0, cameraDistance: CAMERA_DISTANCE.initial,
    jumpElapsed: 0, sprintRemaining: 0, sprintRecovery: 0, passenger: original.snapshot(),
  });
  assert.throws(() => createSnapshot({
    ...checkpoint, passenger: { ...checkpoint.passenger!, bus: { ...checkpoint.passenger!.bus!, handover: 0.5 } },
  }), /Invalid bus state/);
  const copy = createPassenger(network);
  assert.ok(copy.restore(parseSave(exportSave(checkpoint)).passenger!));
  assert.deepEqual(copy.snapshot(), original.snapshot());
  for (let i = 0; i < 90; i++) {
    original.driveBus(1 / 60, { throttle: 0, steer: 0.4, brake: 0.8 }, []);
    copy.driveBus(1 / 60, { throttle: 0, steer: 0.4, brake: 0.8 }, []);
  }
  assert.deepEqual(copy.snapshot(), original.snapshot());

  const afterBrake = { throttle: 0, steer: 0, brake: 1 };
  for (let i = 0; i < 90; i++) copy.driveBus(1 / 60, afterBrake, []);
  const stopped = copy.busFrame()!;
  assert.equal(stopped.speed, 0);
  assert.equal(copy.interact(undefined, [{ ...busPoint(stopped, -2, 0), radius: 0.4 }]).result, 'cannot-exit-bus');
  const parked = copy.interact();
  assert.equal(parked.result, 'exit-bus');
  assert.equal(copy.busFrame()!.occupied, false);
  assert.equal(copy.interact(parked.position).result, 'board');
  assert.equal(copy.presentation().doorsOpen, true);
  advance(copy, 0.5, { side: -1, forward: 0 });
  advance(copy, 2.5, { side: 0, forward: 1 });
  assert.equal(copy.interact().result, 'drive-bus', 'the parked cabin can reconnect to the same bus seat');
  advance(copy, 92);
  assert.equal(copy.presentation().busPose!.x, stopped.x, 'a manual bus cannot respawn as a second scheduled vehicle');
  const barrier = { ...busPoint(stopped, 0, 11.5), radius: 0.8 };
  for (let i = 0; i < 6 * 60; i++) copy.driveBus(1 / 60, input, [barrier]);
  const contact = copy.busFrame()!;
  assert.equal(contact.speed, 0);
  assert.ok(Math.hypot(barrier.x - contact.x, barrier.z - contact.z) >= 5.98 - 1e-7, 'the full-length bus body stops at contact');
});

test('the scheduled street bus waits for a vehicle in its path and then completes the passenger trip', () => {
  const p = createPassenger(network);
  assert.equal(p.interact(busStop).result, 'board');
  const obstacle = { x: 60.5, z: 150.2, radius: 1.2 };
  for (let i = 0; i < 900; i++) p.step(0.05, undefined, [obstacle]);
  assert.ok(p.presentation().busPose!.z < obstacle.z - 5);
  assert.equal(p.snapshot().zone, 'onboard');
  advance(p, 60);
  assert.equal(p.snapshot().zone, 'arrived');
  assert.equal(p.interact().result, 'alight');
});

test('the street session uses the P2 bus body and a safe landing while preserving the starter car', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const pocket = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8')) as Square);
  const roads = district.world.roads;
  const starter = { id: 'starter-car', position: [12, -233] as [number, number], headingDeg: 168.7 };
  const city = createCitySession(district, pocket, network, starter, roads);
  const actor = spawnWalker(district.streetMap);
  const bus = city.activity(actor).passenger.busPose!;
  Object.assign(actor, busPoint(bus, 1.95, urbanBus.driverDoor));
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  assert.equal(city.interact(actor, traffic), 'drive-bus');
  assert.equal(city.driving().vehicleId, network.bus.id);
  assert.equal(city.starterDriving().vehicleId, starter.id);
  assert.equal(city.starterDriving().occupied, false);
  const motion = { side: 0, forward: 0, turn: 0, run: false };
  for (let i = 0; i < 6 * 60; i++) city.tick(actor, motion, { throttle: 0, steer: 0, brake: 0 }, 1 / 60, traffic);
  assert.equal(city.passenger().bus?.handover, 1);
  for (let i = 0; i < 2 * 60; i++) city.tick(actor, motion, { throttle: 0.55, steer: 0, brake: 0 }, 1 / 60, traffic);
  assert.ok(city.driving().z > bus.z + 1.4);
  assert.equal(city.interact(actor, traffic), 'cannot-exit-bus');
  for (let i = 0; i < 60; i++) city.tick(actor, motion, { throttle: 0, steer: 0, brake: 1 }, 1 / 60, traffic);
  const saved = createSnapshot({ ...actor, worldRelease: 'bus-route-test', tick: 180, locale: 'en',
    driving: city.starterDriving(), passenger: city.passenger() });
  const prepared = city.prepare(parseSave(exportSave(saved)));
  assert.ok(prepared);
  city.restore(prepared, actor, traffic);
  city.setBusSignal(1);
  assert.equal(city.passenger().bus?.signal, 1, 'controls follow the restored bus instance');
  assert.equal(city.interact(actor, traffic), 'exit-bus');
  assert.equal(city.surfaceAt(actor).ground(actor.x, actor.z), 'paving');
  assert.equal(city.interact(actor, traffic), 'board');
});

test('both verified directions of route 8 bring separate buses through the square on the streamed map', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const { world, streetMap } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const routes = makeScheduledBusRoutes(world.roads, world.playableCells);
  assert.deepEqual(routes.map(({ destination }) => destination), ['Цветной проезд', 'Новосибирск-Главный']);
  assert.ok(routes.every(({ stations }) => stations.length === 3));
  const fleet = createScheduledBusTraffic(routes, (x, z, radius) =>
    streetMap.covered(x, z) && !streetMap.open(x, z, radius));
  const [x, z] = world.spawn.position;
  const observer = { x, z };
  let nearAtOpen = false;
  const sawLater = new Set<string>();
  for (let i = 0; i < 125 * 8; i++) {
    fleet.step(1 / 8, [], observer);
    for (const bus of fleet.frames()) {
      if (!bus.active || Math.hypot(bus.pose.x - x, bus.pose.z - z) > 185) continue;
      if (i <= 80 && bus.speed > 0.8) nearAtOpen = true;
      if (i > 55 * 8 && bus.speed > 0.8) sawLater.add(bus.destination);
    }
  }
  assert.ok(nearAtOpen, 'service is visible from the plaza during the opening sequence');
  assert.equal(sawLater.size, 2, 'both directions return through the plaza during the sustained run');
});

test('a late vehicle contact in the city tick pushes the real pedestrian actor and then restores walking input', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const city = createCitySession(district, district.streetMap, network,
    { id: 'starter-car', position: [12, -233], headingDeg: 168.7 }, district.world.roads);
  const actor = spawnWalker(district.streetMap);
  const { x, z } = Object.assign(actor, { x: 29, z: -48, yaw: 0, cameraYaw: 0 });
  assert.equal(district.streetMap.ground(x, z), 'asphalt');
  const path = { length: 120, at: (d: number) => ({ x, z: z - 19.2 + d, yaw: 0 }), crossings: [] };
  const car = createJunctionTraffic([{ path, distance: 15, cruise: 12, speed: 12 }]);
  const traffic = { trafficStep: car.step, trafficObstacles: car.obstacles, trafficCars: car.states, reseatTraffic: car.reseat };
  const idle = { side: 0, forward: 0, turn: 0, run: false };
  const controls = { throttle: 0, steer: 0, brake: 0 };
  let impact = 0;
  for (let i = 0; i < 24; i++) {
    city.tick(actor, idle, controls, 1 / 60, traffic);
    impact = Math.max(impact, city.pedestrianImpact());
  }
  assert.ok(impact > 10);
  assert.ok(actor.z - z > 0.25, 'vehicle contact moves the real player capsule');
  assert.ok(city.activity(actor).pedestrianFall, 'the world exposes the actual fall to the renderer');
  const before = actor.z;
  const clearStreet = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  for (let i = 0; i < 230; i++) city.tick(actor, { ...idle, forward: 1 }, controls, 1 / 60, clearStreet);
  assert.equal(city.activity(actor).pedestrianFall, undefined);
  assert.ok(actor.z - before > 1.1, 'walking resumes after the brief recovery');
});
