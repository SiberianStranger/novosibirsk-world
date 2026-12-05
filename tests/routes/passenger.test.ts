import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import { Mesh, Raycaster, Vector3 } from 'three';
import { streetBus } from '../../packages/render/passenger-scene';
import { createPassenger, metroPortalStreetGate, stationFloor, type PassengerMotion, type PassengerNetwork } from '../../packages/simulation/passenger.ts';
import { busDoorAccess, busDoorThreshold, busFootprint, busLocalPoint, busPoint, planDriverEgress, urbanBus } from '../../packages/simulation/bus-driving.ts';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { createCitySession } from '../../packages/simulation/city-session.ts';
import { makeNetworkBusRoutes, type PublicTransitNetwork } from '../../packages/simulation/network-bus-routes';
import { makeCityTraffic, makeScheduledBusRoutes } from '../../packages/simulation/city-traffic.ts';
import { mappedSignalSites } from '../../packages/simulation/network-traffic-signals.ts';
import { createScheduledBusTraffic } from '../../packages/simulation/scheduled-buses.ts';
import { createPedestrianContact } from '../../packages/simulation/pedestrian-contact.ts';
import { createDriving, createJunctionTraffic, vehicleFootprint, type DrivePose, type TrafficPath, type TrafficSeed } from '../../packages/simulation/driving.ts';
import { createSnapshot, exportSave, parseSave, type SaveSnapshot } from '../../packages/simulation/save.ts';
import { CAMERA_DISTANCE, spawnWalker } from '../../packages/simulation/walk.ts';
import { StreetMap, WORLD_RELEASE, type Point, type Square } from '../../packages/world/area.ts';
import { streetMetroMouths } from '../../packages/world/metro-entrances';
import { metroLayout } from '../../packages/world/metro-layout.ts';
import { loadStreamedSquare } from '../../packages/world/streamed-square.ts';
import { journeyHud, metroEntrances } from '../../apps/web/src/journey-hud.ts';
import { regionalLocation } from '../../apps/web/src/region-location.ts';
import type { RegionalManifest } from '../../packages/world/regional-world.ts';

const network = JSON.parse(readFileSync('apps/web/public/world/p3/transit.json', 'utf8')) as PassengerNetwork;
const point = ([x, z]: [number, number]) => ({ x, z });
const busStop = point(network.bus.stops[0].boarding!);
const metroEntry = point(network.metro.stops[0].position);
const metroRide = (p: ReturnType<typeof createPassenger>, patch: Partial<ReturnType<typeof p.snapshot>> = {}) => ({
  ...p.snapshot(), mode: 'metro' as const, zone: 'onboard' as const, routeId: network.metro.id,
  station: 0 as const, metroOrigin: 0 as const, elapsed: 28, clock: 30, ...patch,
});

test('street bus has a hollow saloon, usable door opening and wheel clearance', () => {
  const bus = streetBus('8');
  function cast(x: number, y: number, z: number, dx: number, dy: number, far: number) {
    bus.group.updateMatrixWorld(true);
    return new Raycaster(new Vector3(x, y, z), new Vector3(dx, dy, 0), 0, far)
      .intersectObject(bus.group, true);
  }
  const glass = cast(-2, 2.34, -3.98, 1, 0, 1.9);
  assert.ok(glass.length && glass.every(({ object }) =>
    object instanceof Mesh && object.material.name === 'Bus passenger glazing' && object.material.transparent));
  assert.ok(cast(-2, 1.14, urbanBus.passengerDoor + .25, 1, 0, 1.9).length);
  bus.setDoorOpen(true);
  for (const offset of [-.56, 0, .56]) {
    assert.equal(cast(-2, 1.14, urbanBus.passengerDoor + offset, 1, 0, 1.9).length, 0);
    const floor = cast(0, .9, urbanBus.passengerDoor + offset, 0, -1, .35);
    assert.ok(floor.length && Math.abs(floor[0].point.y - .59) < 1e-6);
  }
  for (const side of [-1, 1]) for (const z of [-urbanBus.wheelbase / 2, urbanBus.wheelbase / 2]) {
    const wheel = bus.wheels.find(mesh => mesh.position.z === z && Math.sign(mesh.position.x) === side)!;
    assert.ok(wheel);
    const seen = cast(side * 2, .65, z, -side, 0, 1);
    assert.ok(seen.some(({ object }) => object === wheel));
    assert.ok(seen.every(({ object }) => object === wheel || object.parent === wheel));
    // Above the tire there must be a visible strip of empty arch before the shell.
    assert.equal(cast(side * 2, 1.10, z, -side, 0, .83).length, 0);
  }
});

function advance(p: ReturnType<typeof createPassenger>, seconds: number, motion?: PassengerMotion) {
  for (let tick = 0; tick < Math.round(seconds * 20); tick++) p.step(0.05, motion);
}

test('passenger HUD uses real portals, next stops, countdown and doors in both languages', () => {
  const p = createPassenger(network);
  const newest = metroEntrances(network, 'en');
  assert.deepEqual(newest.map(({ id }) => id).sort(), [
    'krasny-1', 'krasny-2-south', 'krasny-2-west', 'krasny-3', 'krasny-4', 'krasny-5', 'krasny-6', 'krasny-6-corner',
    'lenin-1-bank', 'lenin-1-west', 'lenin-2', 'lenin-3', 'lenin-4',
  ].map(id => 'metro-' + id));
  assert.equal(new Set(newest.map(({ id }) => id)).size, newest.length);
  assert.ok(newest.some(({ label }) => label.includes('Exit 6') || label.includes('Entrance 6')));
  const bank = network.metro.stops[0].portals!.find(({ id }) => id === 'lenin-1-west')!;
  const street = journeyHud(p.presentation(point(bank.position)), network, 'en', bank.position);
  assert.match(street?.direction ?? '', /Entrance 1.+west side/);

  assert.equal(p.interact(busStop).result, 'board');
  const busBoarding = journeyHud(p.presentation(), network, 'ru', network.bus.stops[0].position);
  assert.match(busBoarding?.stops ?? '', /Дом Ленина.+Кинотеатр Маяковского/);
  assert.match(busBoarding?.status ?? '', /Двери открыты/);
  advance(p, 25);
  const busMoving = journeyHud(p.presentation(), network, 'en', network.bus.stops[0].position);
  assert.match(busMoving?.status ?? '', /Doors closed.+Scheduled arrival in/);

  const state = createPassenger(network).snapshot();
  for (const origin of [0, 1] as const) {
    const metro = createPassenger(network);
    assert.ok(metro.restore({ ...state, mode: 'metro', routeId: network.metro.id, zone: 'onboard',
      station: origin, metroOrigin: origin, elapsed: 20 }));
    const trip = journeyHud(metro.presentation(), network, 'en', network.metro.stops[origin].position);
    assert.match(trip?.stops ?? '', origin === 0 ? /Next stop Krasny Prospekt/ : /Next stop Lenin Square/);
    assert.match(trip?.status ?? '', /Doors closed.+Arrival in.+Remaining/);
    advance(metro, network.metro.travelSeconds);
    const arriving = journeyHud(metro.presentation(), network, 'ru', network.metro.stops[origin].position);
    assert.match(arriving?.status ?? '', /Прибыли.+Двери открыты/);
    assert.doesNotMatch(arriving?.stops ?? '', /Следующая/);
  }
});

test('regional HUD resolves airport and Akademgorodok without claiming downtown everywhere', () => {
  const { anchors } = JSON.parse(readFileSync('apps/web/public/world/region/manifest.json', 'utf8')) as RegionalManifest;
  const airport = anchors.find(({ id }) => id === 'tolmachevo')!.position;
  const akadem = anchors.find(({ id }) => id === 'akademgorodok')!.position;
  assert.equal(regionalLocation(anchors, airport, 'ru'), 'Аэропорт Толмачёво');
  assert.equal(regionalLocation(anchors, akadem, 'ru'), 'Академгородок, Советский район');
  assert.equal(regionalLocation(anchors, akadem, 'en'), 'Akademgorodok, Sovetsky District');
  assert.match(regionalLocation(anchors, [airport[0], airport[1] + 900], 'en'), /^Near /);
  assert.equal(regionalLocation(anchors, [-85000, 100000], 'ru'), 'Приобье');
  assert.equal(regionalLocation(anchors, [2700, -6400], 'ru', 'улица Богдана Хмельницкого'), 'Калининский район');
  assert.equal(regionalLocation(anchors, [2740, -6550], 'en', 'улица 25 лет Октября'), 'Kalininsky District');
  assert.equal(regionalLocation(anchors, [-85000, 100000], 'ru', 'улица Объединения'), 'Приобье');
});

test('regional HUD classifies the ten mapped districts and the detached Kalininsky polygon', () => {
  const locations: ReadonlyArray<readonly [Point, string, string]> = [
    [[57.27, -115.72], 'Центральный район', 'Central District'],
    [[4713.17, -2568.81], 'Дзержинский район', 'Dzerzhinsky District'],
    [[-1489.82, -563.37], 'Железнодорожный район', 'Zheleznodorozhny District'],
    [[-594.02, -3582.87], 'Заельцовский район', 'Zaeltsovsky District'],
    [[2700, -6400], 'Калининский район', 'Kalininsky District'],
    [[-1021.17, 9388.84], 'Кировский район', 'Kirovsky District'],
    [[-1580.88, 5284.45], 'Ленинский район', 'Leninsky District'],
    [[1918.18, 1480.64], 'Октябрьский район', 'Oktyabrsky District'],
    [[9419.51, 6977.48], 'Первомайский район', 'Pervomaisky District'],
    [[5293.63, 19567.96], 'Советский район', 'Sovetsky District'],
    [[3130.69, -16175.5], 'Калининский район', 'Kalininsky District'],
  ];
  for (const [position, ru, en] of locations) {
    assert.equal(regionalLocation([], position, 'ru'), ru);
    assert.equal(regionalLocation([], position, 'en'), en);
  }
  assert.equal(regionalLocation([], [4713.17, -2568.81], 'ru', 'улица Объединения'), 'Дзержинский район');
  assert.equal(regionalLocation([], [-609, -2218], 'ru'), 'Новосибирск');
  assert.equal(regionalLocation([], [-609.5, -2218.5], 'en'), 'Novosibirsk');
});

function walkMetro(p: ReturnType<typeof createPassenger>, x: number, z: number) {
  for (let step = 0; step < 1800; step++) {
    const state = p.snapshot();
    if (Math.hypot(state.x - x, state.z - z) < 0.045) return;
    p.step(0.05, { side: (state.x - x) / 0.0785, forward: (z - state.z) / 0.0785 });
  }
  assert.fail(`Cannot walk from ${p.snapshot().x}, ${p.snapshot().z} to ${x}, ${z}`);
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
  assert.ok(p.snapshot().x > 1.9 && p.snapshot().x <= 2.01, 'motion reaches the widened passage wall');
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
  assert.ok(p.snapshot().x < 0, 'the arrival is on the opposite platform edge');
  assert.equal(p.presentation().metroBerthOrigin, 0);
  assert.equal(p.presentation().stop, 'Красный проспект');
  assert.notEqual(p.presentation().action, 'exit-street', 'surface egress requires the destination passage');
  walkMetro(p, p.snapshot().x, 101);
  walkMetro(p, -1.76, 101);
  walkMetro(p, -1.76, 16);
  walkMetro(p, 0, 16);
  walkMetro(p, 0, 0.55);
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

test('the full platform and last car are usable in both directions, with metric travel and door events', () => {
  const p = createPassenger(network);
  const lastDoor = metroLayout.firstDoorZ + (metroLayout.carCount - 1) * metroLayout.carPitch;
  assert.equal(p.interact(metroEntry).result, 'enter-metro');
  for (const origin of [0, 1] as const) {
    // The aisle at X=1.76 clears the benches, columns and transfer-well railings.
    walkMetro(p, 1.76, p.snapshot().z);
    walkMetro(p, 1.76, metroLayout.hallEnd - 0.1);
    walkMetro(p, 1.76, lastDoor);
    walkMetro(p, metroLayout.boardingX, lastDoor);
    if (p.presentation().action === 'wait') advance(p, p.presentation().waitSeconds + 0.25);
    assert.equal(p.interact().result, 'board');
    const boarding = p.presentation();
    assert.equal(boarding.state.metroOrigin, origin);
    assert.ok(Math.abs(boarding.state.z + 3 * metroLayout.carPitch) < 0.001);
    assert.equal(boarding.metroJourney!.current, network.metro.stops[origin].label);
    assert.equal(boarding.metroJourney!.phase, 'boarding');
    const elapsed = boarding.state.elapsed;
    advance(p, 4 - elapsed);
    const departure = p.presentation();
    assert.equal(departure.metroJourney!.phase, 'departing');
    assert.equal(departure.doorsOpen, false);
    assert.equal(p.interact().result, 'none');
    assert.ok(departure.metroJourney!.remainingMeters < boarding.metroJourney!.remainingMeters);
    assert.ok(departure.metroJourney!.remainingSeconds < boarding.metroJourney!.remainingSeconds);
    assert.equal(departure.metroJourney!.next, network.metro.stops[1 - origin].label);
    assert.ok(origin === 0 ? departure.vehiclePose!.z < boarding.vehiclePose!.z
      : departure.vehiclePose!.z > boarding.vehiclePose!.z);
    const base = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));
    const saved = parseSave(exportSave(createSnapshot({ ...base, passenger: departure.state })));
    const resumed = createPassenger(network);
    assert.ok(resumed.restore(saved.passenger!));
    assert.deepEqual(resumed.presentation(), departure);
    advance(p, 16);
    assert.equal(p.presentation().metroJourney!.phase, 'en-route');
    advance(p, network.metro.travelSeconds - 25);
    assert.equal(p.presentation().metroJourney!.phase, 'approaching');
    assert.equal(p.presentation().doorsOpen, false);
    advance(p, 6);
    assert.equal(p.presentation().metroJourney!.phase, 'arrived');
    assert.equal(p.presentation().metroJourney!.remainingMeters, 0);
    assert.equal(p.presentation().metroJourney!.remainingSeconds, 0);
    assert.equal(p.presentation().doorsOpen, true);
    assert.equal(p.snapshot().station, 1 - origin);
    const target = (origin === 0 ? network.metro.path : network.metro.reversePath!).at(-1)!;
    const at = p.presentation().vehiclePose!;
    assert.ok(Math.hypot(at.x - target[0], at.z - target[1]) < 0.01);
    assert.equal(p.interact().result, 'alight');
    assert.ok(p.snapshot().x < 0, 'both destinations put the same coach on the opposite side');
    assert.equal(p.presentation().metroBerthOrigin, origin);
    assert.ok(Math.abs(p.snapshot().z - (metroLayout.hallStart + metroLayout.hallEnd - lastDoor)) < 1e-6);
    advance(p, 2);
    assert.equal(p.presentation().metroBerthOrigin, origin, 'the departing train stays on the arrival track');
    assert.equal(p.presentation().doorsOpen, false);
    assert.ok(p.presentation().metroDepartureSeconds! > 0);
  }
});

test('the four numbered Lenin Square exits and both bank stair mouths lead to their own pavement', () => {
  const exits = network.metro.stops[0].portals!;
  assert.deepEqual([...new Set(exits.map(portal => portal.number))].sort(), ['1', '2', '3', '4']);
  const p = createPassenger(network);
  const square = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8')) as Square);
  for (const portal of exits) {
    const pavement = point(portal.streetSpawn!);
    assert.equal(square.open(pavement.x, pavement.z, 0.28), true, portal.id);
    assert.equal(p.interact(point(portal.position)).result, 'enter-metro');
    assert.equal(p.presentation().metroJourney!.portal, portal.label);
    for (const [x, z] of portal.corridor.slice(1)) walkMetro(p, x, z);
    const [, z] = portal.corridor.at(-1)!;
    walkMetro(p, 0, z + (z === metroLayout.hallStart ? 0.2 : -0.2));
    assert.equal(p.snapshot().zone, 'platform');
    assert.ok(Math.abs(stationFloor(p.snapshot().z, p.snapshot().x, exits) + 6.10) < 1e-6);
    for (const [x, z] of [...portal.corridor].reverse()) walkMetro(p, x, z);
    assert.deepEqual(p.interact().position, pavement);
  }
});

test('all eight coach ends keep finite coordinates and resume at the same boundary while stopped and moving', () => {
  const L = metroLayout;
  for (let car = 0; car < L.carCount; car++) {
    const center = -L.cabinDoorOffset - car * L.carPitch;
    for (const direction of [-1, 1]) for (const elapsed of [-12, 40]) {
      const p = createPassenger(network);
      assert.ok(p.restore(metroRide(p, { z: center + direction * (L.cabinWalkHalfLength - 0.45), elapsed })));
      advance(p, 1, { side: 0, forward: direction, run: true });
      const state = p.snapshot(), edge = center + direction * L.cabinWalkHalfLength;
      assert.equal(state.z, edge);
      assert.ok([state.x, state.z, state.yaw, ...Object.values(p.presentation().vehiclePose!)].every(Number.isFinite));
      const restored = createPassenger(network);
      assert.ok(restored.restore(JSON.parse(JSON.stringify(state))));
      advance(restored, 0.5, { side: 0, forward: -direction, run: true });
      assert.ok((edge - restored.snapshot().z) * direction > 1.23);
    }
  }
});

test('walking through each metro coach door requires the open platform side and preserves the physical crossing', () => {
  const L = metroLayout;
  for (let car = 0; car < L.carCount; car++) for (const offset of L.doorOffsets) {
    const z = L.firstCarZ + car * L.carPitch - offset;
    const p = createPassenger(network);
    const platform = { ...metroRide(p), zone: 'platform' as const, metroOrigin: undefined,
      clock: 20, elapsed: 0, x: 4.36, z };
    assert.ok(p.restore(platform));
    advance(p, 1, { side: -1, forward: 0 });
    assert.equal(p.snapshot().zone, 'platform', 'a closed door cannot be crossed');
    assert.ok(p.snapshot().x <= L.platformWalkHalfWidth);
    assert.ok(p.restore({ ...platform, clock: 0, z: z + L.clearDoorWidth }));
    advance(p, 1, { side: -1, forward: 0 });
    assert.equal(p.snapshot().zone, 'platform', 'a coach wall stops an off-centre approach');
    assert.ok(p.restore({ ...platform, clock: 0, x: -4.35 }));
    advance(p, 1, { side: 1, forward: 0 });
    assert.equal(p.snapshot().zone, 'platform', 'the opposite platform edge does not board the train');
    assert.ok(p.restore({ ...platform, clock: 0 }));
    for (let step = 0; step < 40 && p.snapshot().zone === 'platform'; step++) {
      const before = p.snapshot();
      p.step(0.05, { side: -1, forward: 0 });
      const after = p.snapshot();
      const actualX = after.zone === 'onboard' ? L.trackX - after.x : after.x;
      assert.ok(actualX - before.x <= 1.57 * 0.05 + 1e-8);
    }
    assert.equal(p.snapshot().zone, 'onboard');
    assert.ok(Math.abs(L.firstDoorZ - p.snapshot().z - z) < 1e-8);
    const moving = createPassenger(network);
    assert.ok(moving.restore({ ...p.snapshot(), elapsed: 40, x: 0.64 }));
    advance(moving, 1, { side: -1, forward: 0, run: true });
    assert.equal(moving.snapshot().zone, 'onboard', 'the same door stays closed during travel');
    assert.equal(moving.snapshot().x, L.cabinWalkHalfWidth);
    const copy = createPassenger(network);
    assert.ok(copy.restore(JSON.parse(JSON.stringify(p.snapshot()))), 'an open coach doorway is portable');
    for (let step = 0; step < 12 && copy.snapshot().zone === 'onboard'; step++)
      copy.step(0.05, { side: -1, forward: 0 });
    assert.equal(copy.snapshot().zone, 'platform', 'walking back out uses the same open door');
    assert.equal(copy.presentation().doorsOpen, true);
  }
});

test('each mapped street entrance requires a directed walk through its real mouth and supports walking out', () => {
  for (const stop of network.metro.stops) for (const portal of stop.portals!) {
    const gate = metroPortalStreetGate(portal, stop.portals!)!;
    assert.ok(gate, portal.id);
    const p = createPassenger(network);
    const atGate = (distance: number, lateral = 0) => ({
      x: gate.x + Math.sin(gate.yaw) * distance + Math.cos(gate.yaw) * lateral,
      z: gate.z + Math.cos(gate.yaw) * distance - Math.sin(gate.yaw) * lateral,
    });
    assert.equal(p.enterMetroOnFoot(atGate(0.2), atGate(-0.2)), undefined);
    assert.equal(p.enterMetroOnFoot(atGate(-0.2, gate.halfWidth + 0.25), atGate(0.2, gate.halfWidth + 0.25)), undefined);
    assert.equal(p.enterMetroOnFoot(atGate(-0.2), atGate(-0.06)), undefined);
    const rotation = p.enterMetroOnFoot(atGate(-0.06), atGate(0.06));
    assert.ok(Number.isFinite(rotation), portal.id);
    assert.equal(p.snapshot().zone, 'passage');
    assert.equal(p.isMetroStreetAnchor(atGate(0.06)), true);
    const transitionFloor=stationFloor(p.snapshot().z,p.snapshot().x,stop.portals,p.snapshot().station);
    assert.ok(Math.abs(transitionFloor-gate.height)<.08,portal.id+' street '+gate.height+' passage '+transitionFloor);
    const before = p.snapshot();
    p.step(0.08, { side: Math.sin(before.yaw), forward: -Math.cos(before.yaw) });
    const exit = p.exitMetroOnFoot(before);
    assert.ok(exit && Math.hypot(exit.pose.x - gate.x, exit.pose.z - gate.z) < 0.1, portal.id);
    assert.equal(p.snapshot().zone, 'street');
  }
});

test('the stationary service bus shows the passenger prompt along its right doorway', () => {
  const p = createPassenger(network);
  const pose = p.presentation().busPose!;
  const doorApproach = busPoint(pose, -2.65, urbanBus.passengerDoor + 1.2);
  assert.equal(p.presentation(doorApproach).action, 'board');
  assert.equal(p.presentation(busPoint(pose, 2.65, urbanBus.passengerDoor)).action, 'none');
  assert.equal(p.presentation(busPoint(pose, -2.65, urbanBus.passengerDoor + 1.8)).action, 'none');
  assert.equal(p.interact(doorApproach, [{ ...busPoint(pose, -1.9, 0.5), radius: 0.5 }]).result, 'none');
  assert.equal(p.interact(doorApproach).result, 'board');
});

test('an open fleet bus carries the passenger in its own body, resumes from a file and stops at the next curb', () => {
  const path: TrafficPath = { length: 200, at: (z) => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const routes = [{ path, routeNumber: '21', stations: [15, 113], stopNames: ['First Stop', 'Next Stop'],
    initial: [0], destination: 'Terminal' }];
  const ground = { isBlocked: () => false, isRoad: (x: number) => Math.abs(x) < 1.75 };
  const fleet = createScheduledBusTraffic(routes, ground.isBlocked);
  const p = createPassenger(network, ground, undefined, fleet);
  const tick = (traffic: typeof fleet, passenger: typeof p) => {
    traffic.step(0.125, [], undefined, undefined, passenger.ambientReservation());
    passenger.step(0.125);
  };
  for (let i = 0; i < 300 && !fleet.frames()[0].open; i++) tick(fleet, p);
  const bus = fleet.frames()[0];
  assert.equal(bus.open, true);
  const door = busPoint(bus.pose, -2, urbanBus.passengerDoor);
  assert.equal(p.presentation(door).action, 'board');
  assert.equal(p.presentation(busPoint(bus.pose, 2, urbanBus.passengerDoor)).action, 'none');
  assert.equal(p.presentation(door).ambientJourney?.target, 'Next Stop');
  assert.equal(p.presentation(door).route, '21');
  const stepAtDoor = (from: number, to: number, z: number) =>
    p.enterBusOnFoot({ ...busPoint(bus.pose, from, z), yaw: Math.PI / 2 }, busPoint(bus.pose, to, z), [], 0);
  assert.equal(stepAtDoor(2, 1.4, 0), undefined, 'opposite side remains solid');
  assert.equal(stepAtDoor(-1.64, -1.45, 1.2), undefined, 'side adjacent to door remains solid');
  assert.equal(stepAtDoor(-1.64, -1.45, .16), -0);
  assert.ok(Math.abs(p.snapshot().z - 0.16) < 1e-8);
  for (let i = 0; i < 10; i++) p.step(.125, { side: -1, forward: 0 });
  assert.deepEqual(p.presentation().vehiclePose, bus.pose);
  assert.equal(p.presentation().ambientBusSlot, 0);
  for (let i = 0; i < 400 && fleet.frames()[0].pose.z < 45; i++) tick(fleet, p);
  assert.ok(fleet.frames()[0].pose.z >= 45 && !p.presentation().doorsOpen);
  assert.equal(p.interact().result, 'request-stop');
  const initial = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));
  const checkpoint = parseSave(exportSave(createSnapshot({ ...initial, passenger: p.snapshot() })));
  const restoredFleet = createScheduledBusTraffic(routes, ground.isBlocked);
  const restored = createPassenger(network, ground, undefined, restoredFleet);
  assert.ok(restored.restore(checkpoint.passenger!));
  assert.equal(restoredFleet.frames()[0].active, false, 'preparing a save does not mutate the fleet');
  restored.resumeAmbient();
  assert.deepEqual(restored.presentation().vehiclePose, p.presentation().vehiclePose);
  assert.equal(restored.presentation().route, '21');
  assert.equal(restored.snapshot().stopRequested, true);
  for (let i = 0; i < 600 && restored.snapshot().zone !== 'arrived'; i++) tick(restoredFleet, restored);
  assert.equal(restored.snapshot().zone, 'arrived');
  assert.equal(restoredFleet.frames()[0].pose.z, 113);
  for (let i = 0; i < 75; i++) tick(restoredFleet, restored);
  assert.equal(restoredFleet.frames()[0].open, true, 'the actual arrived bus waits for the passenger');
  assert.equal(restored.interact(undefined, [{ x: -1.58, z: 113, radius: 0.5 }]).result, 'cannot-exit-bus');
  let off: ReturnType<typeof restored.exitBusOnFoot>;
  for (let i = 0; i < 20 && !off; i++) {
    restored.step(.125, { side: 1, forward: 0 });
    off = restored.exitBusOnFoot();
  }
  assert.ok(off && Math.abs(off.pose.z - 113.16) < 1e-8 && off.pose.x < -1.53);
  assert.equal(restored.snapshot().ambientBus, undefined);
  assert.equal(restoredFleet.frames()[0].active, true);
});

test('portable metro checkpoints preserve mapped position across old and new movement curves', () => {
  const p = createPassenger(network);
  const file = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));
  const t = network.metro.travelSeconds * 0.2;
  const legacy = { ...p.snapshot(), zone: 'onboard' as const, mode: 'metro' as const,
    routeId: network.metro.id, clock: 70, elapsed: t, x: 0, z: 6.7 };
  const imported = parseSave(exportSave(createSnapshot({ ...file, passenger: legacy })));
  assert.ok(p.restore(imported.passenger!));
  const migrated = p.presentation();
  const before = t / network.metro.travelSeconds;
  const oldFraction = before - Math.sin(2 * Math.PI * before) / (2 * Math.PI);
  assert.ok(Math.abs(migrated.progress - oldFraction) < 1e-9);
  assert.equal(migrated.state.metroOrigin, 0);
  assert.equal(migrated.state.z, metroLayout.cabinWalkHalfLength - metroLayout.cabinDoorOffset);
  const latest = parseSave(exportSave(createSnapshot({ ...file, passenger: migrated.state })));
  const resumed = createPassenger(network);
  assert.ok(resumed.restore(latest.passenger!));
  assert.deepEqual(resumed.presentation(), migrated);
  assert.equal(resumed.restore({ ...migrated.state, metroOrigin: 1 }), false);
  assert.equal(resumed.restore({ ...migrated.state, z: -12.15 }), false, 'inter-car space is closed');
});

test('city keeps the metro station surface loaded and exits through its original pocket', () => {
  const world = JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8')) as Square;
  const streetMap = new StreetMap(world);
  const pocket = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/p3/metro-krasnyi-6.json', 'utf8')) as Square);
  let focus: Point = world.spawn.position;
  const update = (position: Point) => {
    focus = position;
    return { center: null, active: [], preload: [], visible: [], entered: [], exited: [] };
  };
  const city = createCitySession({ world, streetMap, update }, pocket, network,
    { id: 'starter-car', position: [12, -233], headingDeg: 168.7 }, world.roads);
  const actor = spawnWalker(streetMap);
  const exit = network.metro.stops[1].streetSpawn!;
  Object.assign(actor, point(exit));
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  assert.equal(city.surfaceAt(actor), pocket);
  assert.equal(city.interact(actor, traffic), 'enter-metro');
  assert.equal(city.passenger().station, 1);
  city.tick(actor, { side: 0, forward: 0, turn: 0, run: false },
    { throttle: 0, brake: 0, steer: 0 }, 0.05, traffic);
  assert.deepEqual(focus, network.metro.stops[1].position);
  assert.equal(city.interact(actor, traffic), 'exit-street');
  assert.deepEqual([actor.x, actor.z], exit);
  assert.equal(city.surfaceAt(actor), pocket);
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
  assert.ok(Math.abs(length(network.metro.reversePath!) - 1285.33) < 0.05);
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
  const services = makeScheduledBusRoutes(world.roads, world.playableCells);
  assert.deepEqual(services.map(route => [route.routeNumber, route.relation]), [
    ['8', 1694925], ['8', 1694926], ['21', 13766528], ['54', 13761755], ['21', 13766533], ['54', 13761757],
  ]);
  const routes = services.filter(route => route.routeNumber === '8');
  assert.deepEqual(routes.map(({ destination }) => destination), ['Цветной проезд', 'Новосибирск-Главный']);
  assert.ok(routes.every(({ stations }) => stations.length === 3));
  assert.ok(routes.every(({ path }) => path.crossings.some(crossing =>
    crossing.phase === 1 && crossing.exclusive)), 'through buses reserve the narrow chapel lanes');
  for (const { path } of routes) for (const distance of [0, path.length]) {
    assert.ok(busFootprint(path.at(distance)).every(({ x, z }) => !streetMap.covered(x, z)),
      'the full bus footprint is outside the playable map at each portal');
  }
  const fleet = createScheduledBusTraffic(routes, (x, z, radius) =>
    !streetMap.ambientDrivingOpen(x, z, radius));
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

test('scheduled buses keep circulating past the edge with a local observer or in an empty street', () => {
  const path: TrafficPath = {
    length: 180, at: (z) => ({ x: 0, z, yaw: 0 }), crossings: [{ distance: 56, stop: 46, phase: 1 }],
    endsAtBoundary: true,
  };
  for (const observer of [undefined, { x: 4, z: 178 }]) {
    const fleet = createScheduledBusTraffic([{ path, stations: [], initial: [20, 84, 135], destination: '8' }], () => false);
    let previous = fleet.frames(), exits = 0, restarts = 0, heldOnRed = false, proceeded = false;
    for (let i = 0; i < 360 / 0.125; i++) {
      const green = i * 0.125 % 30 >= 10;
      fleet.step(0.125, [], observer, () => green);
      const states = fleet.frames();
      for (const [j, bus] of states.entries()) {
        const last = previous[j];
        if (!green && bus.active && Math.abs(bus.pose.z - 46) < 0.02 && bus.speed < 0.02) heldOnRed = true;
        if (green && i < 120 && bus.active && bus.pose.z > 46.5 && last.pose.z <= 46.5) proceeded = true;
        if (last.active && !bus.active) {
          assert.ok(last.pose.z > 177 && last.speed > 2, 'departure keeps rolling through the far edge');
          exits++;
        } else if (i > 40 && !last.active && bus.active) {
          assert.ok(bus.pose.z < 1 && bus.opacity < 0.15);
          restarts++;
        }
        assert.ok(!bus.active || bus.pose.z < path.length || bus.speed > 0, 'no stalled bus at the boundary');
      }
      previous = states;
    }
    assert.ok(heldOnRed && proceeded, 'the approach uses both signal aspects');
    assert.ok(exits >= 12 && restarts >= 12, 'the whole simulated fleet continues recycling');
  }
});

test('a route 1 bus reaches the mapped Ordzhonikidze platform in the native city world', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const { world, streetMap } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const catalog = JSON.parse(readFileSync('apps/web/public/world/transit/network.json', 'utf8')) as PublicTransitNetwork;
  const routes = makeNetworkBusRoutes({ ...catalog, routes: catalog.routes.filter(route => route.id === 'relation/13766396') },
    world.roads, []);
  const platformId = 'node/633566911';
  const route = routes.find(item => item.berths?.some(berth => berth?.platformId === platformId));
  const berth = route?.berths?.find(item => item?.platformId === platformId);
  assert.ok(route && berth, 'map the correct direction of the observed shelter');
  await initRigidPhysics();
  const physics = new CityRigidPhysics(streetMap, (x, z) => streetMap.legacyCovered(x, z), undefined, () => 'asphalt');
  const fleet = createScheduledBusTraffic([{ ...route, initial: [berth.approach - 29], stations: [berth.station],
    berths: [berth], stopNames: ['Lenin Square'], dispatch: undefined }],
    (x, z, r) => !streetMap.ambientDrivingOpen(x, z, r), physics);
  const dt = 1 / 60;
  let indicated = false;
  for (let i = 0; i < 16 / dt; i++) {
    physics.begin(berth.platform);
    fleet.step(dt, [], berth.platform, () => true);
    physics.step(dt);
    fleet.syncPhysical();
    const bus = fleet.frames()[0];
    indicated ||= bus.signal === -1;
    if (!bus.open) continue;
    const local = busLocalPoint(bus.pose, berth.curb);
    assert.ok(indicated && bus.physical, 'an indicated approach reaches the native stop');
    assert.equal(bus.platformId, platformId);
    assert.ok(-local.x - urbanBus.width / 2 >= -.15 && -local.x - urbanBus.width / 2 < .5);
    assert.ok(Math.abs(local.z) < 1.45);
    return;
  }
  assert.fail('the bus never opened at the correctly aligned curb');
});

test('a registered terminal loop serves the final passage of the stop coordinate', () => {
  const first: Point = [0, 0], middle: Point = [0, 200], terminal: Point = [0, 300];
  const catalog: PublicTransitNetwork = { schemaVersion: 1, crs: 'EPSG:32644',
    origin: { easting: 622720, northing: 6099712 },
    stops: [first, middle, terminal].map((position, index) =>
      ({ id: 'stop/' + index, name: 'Stop ' + index, position, kind: 'platform', modes: ['bus'] })),
    routes: [{ id: 'nsk-registry/54AV34-0116/outbound', mode: 'bus', ref: '34', to: 'Terminal', partial: false,
      path: [first, middle, terminal, [100, 300], [100, 450], [0, 450], terminal],
      stopIds: ['stop/0', 'stop/1', 'stop/2'], roadStopPositions: [first, middle, terminal] }] };
  const [route] = makeNetworkBusRoutes(catalog, [], []);
  assert.ok(route.stations[2] > 700);
  assert.equal(route.stations[2], route.path.length);
});

test('a public bus passes an unresolved stop with doors closed and boards at the next verified curb', () => {
  const path: TrafficPath = { length: 230, at: z => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const berth = { platformId: 'mapped-stop', platform: { x: -4.82, z: 120 }, curb: { x: -4.16, z: 120 },
    station: 120, approach: 96, departure: 144, offset: -2.68, pose: { x: -2.68, z: 120, yaw: 0 } };
  const fleet = createScheduledBusTraffic([{ path, initial: [0], stations: [45, 120], requiresBerth: true,
    stopNames: ['Unchecked road marker', 'Mapped curb'], destination: 'Mapped curb', berths: [undefined, berth] }], () => false);
  for (let index = 0; index < 28 * 60; index++) {
    fleet.step(1 / 60, []);
    const state = fleet.frames()[0];
    if (!state.open) continue;
    assert.equal(state.currentStop, 1);
    assert.equal(state.platformId, 'mapped-stop');
    assert.ok(Math.abs(state.pose.x - berth.pose.x) < .05);
    return;
  }
  assert.fail('the bus never served the verified curb');
});

test('a scheduled bus docks at the platform, holds for people, and waits for a departure gap', () => {
  const path: TrafficPath = { length: 240, endsAtBoundary: true, at: z => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const berth = { platformId: 'stop/platform', platform: { x: -5.2, z: 70 }, curb: { x: -4.56, z: 70 },
    station: 70, approach: 46, departure: 94, offset: -3.2, pose: { x: -3.2, z: 70, yaw: 0 } };
  const fleet = createScheduledBusTraffic([{ path, stations: [70, 170], berths: [berth, undefined],
    initial: [32], stopNames: ['Platform', 'End'], destination: 'End' }], () => false);
  const blockedBay = { x: -3.2, z: 70, radius: 1.4, trafficId: 'parked' };
  const movingLane = { x: 0, z: 88, radius: 1.4, trafficId: 'through' };
  for (let i = 0; i < 3 * 60; i++) fleet.step(1 / 60, [blockedBay]);
  assert.ok(!fleet.frames()[0].open && fleet.frames()[0].pose.z <= 47);
  let turnedRight = false, opened = false;
  for (let i = 0; i < 12 * 60; i++) {
    fleet.step(1 / 60, []);
    const state = fleet.frames()[0];
    turnedRight ||= state.signal === -1;
    if (state.open) { opened = true; break; }
  }
  assert.ok(turnedRight && opened);
  const boarded = fleet.frames()[0];
  assert.equal(boarded.platformId, berth.platformId);
  assert.ok(Math.abs(boarded.pose.x - berth.pose.x) < .05);
  for (let i = 0; i < 10 * 60; i++) fleet.step(1 / 60, [], undefined, undefined, undefined, new Set([0]));
  assert.ok(fleet.frames()[0].open, 'commuters preserve the open door while crossing it');
  for (let i = 0; i < 9 * 60; i++) fleet.step(1 / 60, [movingLane]);
  const held = fleet.frames()[0];
  assert.ok(!held.open && held.signal === 1 && Math.abs(held.pose.x - berth.pose.x) < .05);
  assert.equal(fleet.inspect()[0].wait?.reason, 'lane-change');
  for (let i = 0; i < 13 * 60; i++) fleet.step(1 / 60, []);
  assert.ok(fleet.frames()[0].pose.z > 98);
  assert.ok(Math.abs(fleet.frames()[0].pose.x) < .1);
});

test('the stopped fleet bus gives up its actual native body and retains the slot in a driving save', async () => {
  await initRigidPhysics();
  const base = new URL('file:///siberian-kino/world/');
  const { streetMap, world } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const physics = new CityRigidPhysics(streetMap, (x, z) => streetMap.legacyCovered(x, z), undefined, () => 'asphalt');
  try {
    const route = makeScheduledBusRoutes(world.roads, world.playableCells)[0];
    const focus = route.path.at(route.stations[0]);
    const ground = { isBlocked: (x: number, z: number, r: number) => !streetMap.open(x, z, r) };
    const fleet = createScheduledBusTraffic([route], (x, z, r) => !streetMap.ambientDrivingOpen(x, z, r), physics);
    let passenger = createPassenger(network, ground, physics, fleet);
    const stop = { throttle: 0, steer: 0, brake: 1 }, go = { ...stop, throttle: 1, brake: 0 };
    const step = (drive = false) => {
      const bus = passenger.busFrame();
      physics.begin(bus ?? focus);
      fleet.step(1 / 60, passenger.busObstacles(), focus, () => true, passenger.ambientReservation());
      passenger.step(1 / 60, undefined, fleet.obstacles());
      if (drive) passenger.driveBus(1 / 60, go, fleet.obstacles());
      physics.step(1 / 60);
      fleet.syncPhysical();
      passenger.syncPhysical();
    };
    for (let i = 0; i < 1800 && !fleet.frames()[0].open; i++) step();
    for (let i = 0; i < 45; i++) step();
    const original = fleet.frames()[0];
    assert.ok(original.open && original.physical, JSON.stringify(original));
    const driverDoor = busPoint(original.pose, 1.95, urbanBus.driverDoor);
    const body = physics.engine.vehicles.find(car => car.id === 'scheduled/0')!.body;
    assert.equal(passenger.presentation(driverDoor).action, 'drive-bus',
      JSON.stringify({ driverDoor, speed: original.speed, body: original.physical?.velocity, opacity: original.opacity }));
    assert.ok(busDoorAccess(driverDoor, original.pose, 1, ground.isBlocked, fleet.obstacles(0)),
      JSON.stringify({ driverDoor, pose: original.pose, launch: streetMap.open(driverDoor.x, driverDoor.z, .28) }));
    assert.ok(planDriverEgress(original.pose, ground.isBlocked, fleet.obstacles(0), undefined, true), JSON.stringify(original.pose));
    assert.equal(passenger.interact(driverDoor, fleet.obstacles(0)).result, 'drive-bus');
    assert.equal(passenger.snapshot().bus?.scheduledSlot, 0);
    for (let i = 0; i < 12 * 60; i++) step(true);
    assert.equal(passenger.presentation().driverHandover, 1);
    assert.equal(physics.engine.vehicles.find(car => car.id === 'scheduled/0')?.body, body);
    assert.ok(passenger.busFrame()!.speed > 3);
    assert.equal(fleet.frames()[0].controlled, true);
    assert.equal(fleet.frames()[0].routeNumber, original.routeNumber);
    assert.equal(fleet.frames()[0].open, false);
    assert.ok(!fleet.obstacles().some(disc => disc.trafficId === 'scheduled/0'));
    const current = passenger.busFrame()!;
    const portable = parseSave(exportSave(createSnapshot({ ...spawnWalker(streetMap), x: current.x, z: current.z,
      passenger: passenger.snapshot(), worldRelease: 'hijack', locale: 'en' })));
    fleet.reset();
    passenger = createPassenger(network, ground, physics, fleet);
    assert.ok(passenger.restore(portable.passenger!));
    passenger.resumeAmbient();
    step(true);
    assert.equal(fleet.frames()[0].controlled, true);
    assert.equal(fleet.frames()[0].routeNumber, original.routeNumber);
    assert.ok(Math.hypot(passenger.busFrame()!.x - current.x, passenger.busFrame()!.z - current.z) < .5);
    assert.equal(physics.engine.vehicles.filter(car => car.id === 'scheduled/0').length, 1);
  } finally { physics.engine.dispose(); }
});

test('a scheduled bus waits outside an occupied junction, then clears it without a circulation reset', () => {
  const path: TrafficPath = {
    length: 160, endsAtBoundary: true, at: z => ({ x: 0, z, yaw: 0 }),
    crossings: [{ distance: 52, stop: 34, clear: 66, phase: 0, junctions: [1, 3], exclusive: true }],
  };
  const fleet = createScheduledBusTraffic([{ path, stations: [], initial: [13], destination: '8' }], () => false);
  const crossingCar = { x: 6, z: 52, radius: 1, trafficId: 'ambient/example',
    trafficZones: [{ junction: 3, phase: 0 as const }] };
  const parkedCar = { x: 0, z: 67, radius: 1, trafficId: 'player' };
  for (let i = 0; i < 30 * 8; i++) fleet.step(.125, [crossingCar], undefined, () => true);
  assert.equal(fleet.inspect()[0].wait?.reason, 'junction');
  assert.equal(fleet.inspect()[0].wait?.blocker, crossingCar.trafficId);
  assert.equal(fleet.frames()[0].pose.z, 34);
  for (let i = 0; i < 40 * 8; i++) fleet.step(.125, [parkedCar], undefined, () => true);
  assert.equal(fleet.inspect()[0].wait?.reason, 'receiving-space');
  assert.equal(fleet.inspect()[0].wait?.blocker, parkedCar.trafficId);
  assert.equal(fleet.frames()[0].pose.z, 34);
  let last = fleet.frames()[0].pose.z;
  for (let i = 0; i < 16 * 8 && last <= 75; i++) {
    fleet.step(.125, [], undefined, () => true);
    const state = fleet.frames()[0];
    assert.ok(state.active);
    assert.ok(state.pose.z >= last && state.pose.z - last <= .125 * 10.8 + 1e-6);
    last = state.pose.z;
  }
  assert.ok(last > 75, 'the same bus moves through the crossing after the exit is released');
});

test('extra scheduled routes dispatch within the fleet cap and retain their slot to the terminal', () => {
  const route = (index: number) => ({
    path: { length: 35, at: (z: number) => ({ x: 175, z: z + 32 * index, yaw: 0 }), crossings: [] },
    stations: [35], initial: [0], destination: 'Terminal', dispatch: () => 0,
  });
  const fleet = createScheduledBusTraffic(Array.from({ length: 20 }, (_, index) => route(index)), () => false);
  fleet.step(.125, []);
  assert.equal(fleet.frames().some(frame => frame.active), false);
  const observer = { x: 0, z: 260 };
  for (let i = 0; i < 3 * 8; i++) fleet.step(.125, [], observer);
  assert.equal(fleet.frames().filter(frame => frame.active).length, 14);
  const movingSlot = 5;
  assert.ok(fleet.frames()[movingSlot].speed > 0);
  let terminalOpen = false;
  for (let i = 0; i < 25 * 8; i++) {
    fleet.step(.125, [], observer);
    const bus = fleet.frames()[movingSlot];
    assert.ok(bus.active);
    terminalOpen ||= bus.open;
  }
  assert.ok(terminalOpen);
  assert.equal(fleet.frames()[movingSlot].pose.z, 35 + 32 * movingSlot);
  assert.equal(fleet.frames()[movingSlot].opacity, 1);
  fleet.step(.125, [], { x: -400, z: 260 });
  assert.equal(fleet.frames()[movingSlot].active, false);
});

test('dispatch waits for complete bus corners to clear, then releases both services', () => {
  const route = (x: number, start: number) => ({
    path: { length: 120, at: (z: number) => ({ x, z: z + start, yaw: 0 }), crossings: [] },
    stations: [], initial: [0], destination: 'Shared departure lanes', dispatch: () => 0,
  });
  // The staggered corners overlap by 23 cm even though every pair of the
  // terrain/contact discs has space between them.
  const fleet = createScheduledBusTraffic([route(175, 0), route(177.25, 10.17)], () => false);
  const observer = { x: 0, z: 0 };
  fleet.step(.125, [], observer);
  assert.deepEqual(fleet.frames().map(bus => bus.active), [true, false]);
  for (let i = 0; i < 14 * 8; i++) fleet.step(.125, [], observer);
  const [first, second] = fleet.frames();
  assert.ok(first.active && first.pose.z > 40);
  assert.ok(second.active && second.pose.z > 24);
});

test('two native buses resume along Krasny Prospekt after a late rear contact', async t => {
  const base = new URL('file:///siberian-kino/world/');
  const { world, streetMap } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const route = makeScheduledBusRoutes(world.roads, world.playableCells).find(item => item.relation === 1694926)!;
  let station = 0, closest = Infinity;
  for (let d = 0; d < route.path.length; d += 2) {
    const pose = route.path.at(d), gap = Math.hypot(pose.x - 34, pose.z + 105);
    if (gap < closest) { closest = gap; station = d; }
  }
  assert.ok(closest < 12);
  const path = { length: 84, at: (d: number) => route.path.at(station - 29 + d), crossings: [] };
  await initRigidPhysics();
  const physics = new CityRigidPhysics(streetMap, (x, z) => streetMap.legacyCovered(x, z), undefined, () => 'asphalt');
  const fleet = createScheduledBusTraffic([{ ...route, path, stations: [], initial: [28, 10] }],
    (x, z, r) => !streetMap.ambientDrivingOpen(x, z, r), physics);
  const dt = 1 / 60, focus = path.at(38);
  const tick = () => {
    physics.begin(focus);
    fleet.step(dt, [], focus, () => true);
    physics.step(dt);
    fleet.syncPhysical();
    return fleet.frames();
  };
  try {
    tick();
    const before = tick();
    assert.ok(before.every(bus => bus.active && bus.physical), JSON.stringify(before.map(({ active, pose }) => ({ active, pose }))));
    const follower = physics.engine.vehicles.find(body => body.id === 'scheduled/1')!;
    const yaw = before[1].pose.yaw;
    // Begin with a real gap and let the vehicles meet through the native solver.
    follower.body.setLinvel({ x: 20 * Math.sin(yaw), y: 0, z: 20 * Math.cos(yaw) }, true);
    let contact = 0;
    const prior = before.map(bus => bus.pose);
    for (let i = 0; i < 7 / dt; i++) {
      for (const [slot, bus] of tick().entries()) {
        assert.ok(bus.active && bus.physical);
        assert.ok(Math.hypot(bus.pose.x - prior[slot].x, bus.pose.z - prior[slot].z) < .45);
        prior[slot] = bus.pose;
        contact = Math.max(contact, bus.physical.impact);
      }
    }
    const after = fleet.frames();
    const travel = after.map((bus, slot) => Math.hypot(bus.pose.x - before[slot].pose.x, bus.pose.z - before[slot].pose.z));
    const separation = Math.hypot(after[0].pose.x - after[1].pose.x, after[0].pose.z - after[1].pose.z);
    assert.ok(contact > .4, `the intact native bodies exchanged a collision impulse (${contact})`);
    assert.ok(travel.every(distance => distance > 24));
    assert.ok(after.every(bus => bus.speed > 2));
    assert.ok(separation > urbanBus.length);
    t.diagnostic(JSON.stringify({ contact, travel, separation }));
  } finally {
    physics.engine.dispose();
  }
});

test('a scheduled bus and the player car exchange contact forces in both directions', () => {
  const path: TrafficPath = {
    length: 200, at: (z) => ({ x: 0, z, yaw: 0 }), crossings: [{ distance: 40, stop: 30, phase: 1 }],
  };
  const ground = { isBlocked: () => false, isRoad: () => true };
  const fleet = createScheduledBusTraffic([{ path, stations: [], initial: [29], destination: '8' }], ground.isBlocked);
  const player = createDriving({ vehicle: { vehicleId: 'player-car', x: 0, z: 8, yaw: 0 }, ...ground });
  assert.ok(player.enter({ x: 1.5, z: 8 }));
  let impact = 0, displaced = 30;
  for (let i = 0; i < 280; i++) {
    player.step(1 / 60, { throttle: 1, brake: 0, steer: 0 }, fleet.obstacles());
    impact = Math.max(impact, player.telemetry().impact);
    fleet.step(1 / 60, player.obstacles(), undefined, () => false);
    displaced = Math.max(displaced, fleet.frames()[0].pose.z);
  }
  assert.ok(impact > 2 && displaced > 30.04, 'the bus has finite mass while stopped on red');

  const incoming = createScheduledBusTraffic([{ path, stations: [], initial: [8], destination: '8' }], ground.isBlocked);
  const parked = createDriving({ vehicle: { vehicleId: 'parked-car', x: 0, z: 16.8, yaw: 0 }, ...ground });
  incoming.step(1 / 60, []);
  for (let i = 0; i < 60; i++) {
    incoming.step(1 / 60, parked.obstacles(), undefined, () => true);
    parked.step(1 / 60, { throttle: 0, brake: 0, steer: 0 }, incoming.obstacles());
  }
  assert.ok(parked.snapshot().z > 16.9, 'an arriving bus pushes a physical car');
});

test('a late pedestrian entry receives the scheduled bus contact and enters the fall controller', () => {
  const path: TrafficPath = { length: 150, at: (z) => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const fleet = createScheduledBusTraffic([{ path, stations: [], initial: [8], destination: '8' }], () => false);
  const person = createPedestrianContact();
  fleet.step(1 / 60, []);
  person.reset({ x: 0, z: 14.9 });
  for (let i = 0; i < 45 && !person.fall(); i++) fleet.step(1 / 60, [person.obstacle]);
  assert.ok(person.fall() && person.fall()!.speed > 2);
  assert.ok(person.velocity.z > 1, 'the falling capsule retains genuine impact momentum');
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

test('street controls release a side contact and move buses struck at the public stop', async (t) => {
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const map = district.streetMap;
  const starter = { id: 'starter-car', position: [12, -233] as [number, number], headingDeg: 168.7 };
  const city = () => createCitySession(district, map, network, starter, district.world.roads);
  const bus = city().activity(spawnWalker(map)).passenger.busPose!;
  const idle = { side: 0, forward: 0, turn: 0, run: false };
  const blocked = (x: number, z: number, radius: number) => !map.open(x, z, radius);
  const streetTraffic = (parked: readonly DrivePose[] = [], seeds: readonly TrafficSeed[] = []) => {
    const traffic = createJunctionTraffic(seeds, parked, blocked);
    return { controller: traffic, trafficStep: traffic.step, trafficObstacles: traffic.obstacles, reseatTraffic: traffic.reseat };
  };
  function entered(savedCity: ReturnType<typeof city>, traffic: ReturnType<typeof streetTraffic>,
    pose: DrivePose, speed: number, passenger?: SaveSnapshot['passenger']) {
    const actor = Object.assign(spawnWalker(map), pose, { cameraYaw: pose.yaw });
    const state = createSnapshot({ ...actor, worldRelease: 'world-contact-test', locale: 'en', passenger,
      driving: { ...pose, occupied: true, speed, vehicleId: starter.id } });
    const prepared = savedCity.prepare(parseSave(exportSave(state)));
    assert.ok(prepared, 'the contact setup is a valid portable save on the published map');
    savedCity.restore(prepared, actor, traffic);
    return actor;
  }

  const side = city();
  const playerPose = { ...busPoint(bus, 0, 34), yaw: bus.yaw };
  const parked = { ...busPoint(playerPose, 1.82, 0), yaw: playerPose.yaw };
  for (const direction of [-1, 1]) {
    const parking = streetTraffic([parked]);
    const player = entered(side, parking, playerPose, 0);
    assert.ok(side.surface.ground(player.x, player.z) === 'asphalt');
    for (let i = 0; i < 150; i++) side.tick(player, idle,
      { throttle: direction * 0.7, steer: direction * 0.55, brake: 0 }, 1 / 60, parking);
    const released = side.starterDriving();
    const escape = Math.hypot(released.x - playerPose.x, released.z - playerPose.z);
    const command = direction < 0 ? 'reverse and steering' : 'forward and steering';
    assert.ok(escape > 2, `${command} release the car`);
    assert.ok(vehicleFootprint(released).every((disc) => parking.trafficObstacles().every((other) =>
      Math.hypot(disc.x - other.x, disc.z - other.z) >= disc.radius + other.radius - 1e-6)));
    t.diagnostic(`${command} recovered ${escape.toFixed(2)} m of motion on the real street`);
  }

  const movingCity = city();
  const adjacentLane: TrafficPath = { length: 110, crossings: [], at: (distance) =>
    ({ ...busPoint(playerPose, 2.03, distance - 21), yaw: playerPose.yaw }) };
  const adjacent = streetTraffic([], [{ path: adjacentLane, distance: 21, cruise: 5.9, speed: 5.7 }]);
  const alongside = entered(movingCity, adjacent, playerPose, 5.7);
  const clearance = () => Math.min(...vehicleFootprint(movingCity.starterDriving()).flatMap((disc) =>
    adjacent.trafficObstacles().map((other) => Math.hypot(disc.x - other.x, disc.z - other.z) - disc.radius - other.radius)));
  assert.ok(clearance() > 0.07, 'the moving sedans start apart');
  for (let i = 0; i < 75 && clearance() > 0.015; i++)
    movingCity.tick(alongside, idle, { throttle: 0.18, steer: -0.7, brake: 0 }, 1 / 60, adjacent);
  assert.ok(clearance() < 0.015, `the moving sedans reach side contact, gap ${clearance()} m`);
  const atContact = movingCity.starterDriving();
  for (let i = 0; i < 84; i++) movingCity.tick(alongside, idle,
    { throttle: 0.18, steer: i < 40 ? 0.75 : 0, brake: 0 }, 1 / 60, adjacent);
  const moved = movingCity.starterDriving();
  const releaseGap = clearance();
  assert.ok(releaseGap > 0.13, `steering releases the moving sedans by ${releaseGap} m`);
  assert.ok(Math.hypot(moved.x - atContact.x, moved.z - atContact.z) > 2.5);
  assert.ok(adjacent.controller.states()[0].speed > 2, 'the other driver continues on the route');
  t.diagnostic(`steering away from a moving sedan restored ${releaseGap.toFixed(2)} m of clearance`);

  for (const parkedBus of [false, true]) {
    const drivingCity = city();
    const traffic = streetTraffic();
    const rear = { ...busPoint(bus, 0, -11.4), yaw: bus.yaw };
    const ride = drivingCity.passenger();
    const passenger = parkedBus ? { ...ride, bus: { ...bus, occupied: false, speed: 0, steer: 0,
      signal: 0 as const, handover: 1, remainder: 0, driverExit: { ...busStop, yaw: bus.yaw } } } : ride;
    const player = entered(drivingCity, traffic, rear, 13.8, passenger);
    let impact = 0, busTravel = 0, busSpeed = 0;
    for (let i = 0; i < 110; i++) {
      drivingCity.tick(player, idle, { throttle: impact > 3 ? 0 : 0.6, steer: 0, brake: impact > 3 ? 1 : 0 }, 1 / 60, traffic);
      impact = Math.max(impact, drivingCity.drivingTelemetry().impact);
      const view = drivingCity.activity(player).passenger;
      assert.ok(view.busPose);
      busTravel = Math.max(busTravel, Math.hypot(view.busPose.x - bus.x, view.busPose.z - bus.z));
      busSpeed = Math.max(busSpeed, view.busSpeed);
    }
    assert.ok(impact > 7, `the sedan hits the ${parkedBus ? 'parked manual' : 'scheduled passenger'} bus`);
    assert.ok(busTravel > 0.08 && busSpeed > 0.55, `the bus receives motion (${busTravel} m, ${busSpeed} m/s)`);
    t.diagnostic(`${parkedBus ? 'parked manual' : 'scheduled passenger'} bus shifted ${busTravel.toFixed(3)} m with speed ${busSpeed.toFixed(3)} m/s`);
  }

  const drivingCity = city();
  const target = { ...busPoint(bus, 0, 10.4), yaw: bus.yaw };
  const traffic = streetTraffic([target]);
  const driver = Object.assign(spawnWalker(map), bus, { cameraYaw: bus.yaw });
  const saved = createSnapshot({ ...driver, worldRelease: 'world-contact-test', locale: 'en',
    passenger: { ...drivingCity.passenger(), bus: { ...bus, occupied: true, speed: 6, steer: 0,
      signal: 0, handover: 1, remainder: 0, driverExit: { ...busStop, yaw: bus.yaw } } } });
  const prepared = drivingCity.prepare(parseSave(exportSave(saved)));
  assert.ok(prepared);
  drivingCity.restore(prepared, driver, traffic);
  let busImpact = 0, speedAtImpact = 0, carTravel = 0;
  for (let i = 0; i < 105; i++) {
    drivingCity.tick(driver, idle, { throttle: busImpact > 2 ? 0 : 0.8, steer: 0, brake: busImpact > 2 ? 1 : 0 }, 1 / 60, traffic);
    if (busImpact === 0 && drivingCity.drivingTelemetry().impact > 2) {
      busImpact = drivingCity.drivingTelemetry().impact;
      speedAtImpact = drivingCity.driving().speed;
      const snapshot = createSnapshot({ ...driver, worldRelease: 'world-contact-test', locale: 'en',
        passenger: drivingCity.passenger() });
      const recoil = snapshot.passenger?.bus?.recoil;
      assert.ok(recoil, 'a save made during the impact retains the residual motion');
      assert.deepEqual(parseSave(exportSave(snapshot)).passenger?.bus?.recoil, recoil);
    }
    const parkedCar = traffic.controller.parkedStates()[0];
    carTravel = Math.max(carTravel, Math.hypot(parkedCar.x - target.x, parkedCar.z - target.z));
  }
  assert.ok(busImpact > 3 && speedAtImpact > 3, 'the bus retains forward momentum in the collision step');
  assert.ok(carTravel > 0.22, `the struck parked sedan moves ${carTravel} m`);
  t.diagnostic(`player bus retained ${speedAtImpact.toFixed(3)} m/s and moved the parked sedan ${carTravel.toFixed(3)} m`);
});

test('the native pedestrian approaches and leaves the real Route 8 doorway using movement only', async () => {
  await initRigidPhysics();
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const map = district.streetMap;
  const city = createCitySession(district, map, network,
    { id: 'starter-car', position: [12, -233], headingDeg: 168.7 }, district.world.roads,
    ground => new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), undefined, ground.surfaceAt));
  const actor = spawnWalker(map);
  const bus = city.activity(actor).passenger.busPose!;
  const inward = bus.yaw + Math.PI / 2;
  Object.assign(actor, busPoint(bus, -4.5, urbanBus.passengerDoor + 0.19), { yaw: inward, cameraYaw: inward });
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const motion = { side: 0, forward: 1, turn: 0, run: false };
  const controls = { throttle: 0, steer: 0, brake: 0 };
  assert.ok(map.open(actor.x, actor.z, 0.28));
  for (let i = 0; i < 220 && city.passenger().zone === 'street'; i++)
    city.tick(actor, motion, controls, 1 / 60, traffic);
  assert.equal(city.passenger().mode, 'bus', JSON.stringify({ actor, local: busLocalPoint(bus, actor), bus,
    phase: city.activity(actor).passenger }));
  assert.ok(city.passenger().x < -1.3 && city.passenger().z > 0.10 && city.passenger().z < 0.27);
  assert.ok(city.activity(actor).passenger.passengerBusPhysical);
  for (let i = 0; i < 50; i++) city.tick(actor, motion, controls, 1 / 60, traffic);
  assert.ok(city.passenger().x > -0.40);
  for (let i = 0; i < 75 && city.passenger().zone !== 'street'; i++)
    city.tick(actor, { ...motion, forward: -1 }, controls, 1 / 60, traffic);
  assert.equal(city.passenger().zone, 'street');
  const outside = busLocalPoint(city.activity(actor).passenger.busPose!, actor);
  assert.ok(outside.x < -1.53 && outside.x > -1.70 && Math.abs(outside.z - .19) < .08, JSON.stringify(outside));
});

test('ordinary walking descends the full street stair, squats and crosses the underground branch to another mouth', async () => {
  await initRigidPhysics();
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const map = district.streetMap;
  const city = createCitySession(district, map, network,
    { id: 'starter-car', position: [12, -233], headingDeg: 168.7 }, district.world.roads,
    ground => new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), undefined, ground.surfaceAt));
  const square = network.metro.stops[0].portals!;
  const main = streetMetroMouths.find(entry => entry.id === 'lenin-2')!;
  const bank = square.find(entry => entry.id === 'lenin-1-bank')!;
  const [head, landing, end] = main.line;
  const entranceYaw = Math.atan2(landing[0] - head[0], landing[1] - head[1]);
  const actor = Object.assign(spawnWalker(map), {
    x: head[0] - 2 * Math.sin(entranceYaw), z: head[1] - 2 * Math.cos(entranceYaw),
    yaw: entranceYaw, cameraYaw: entranceYaw,
  });
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const walk = { side: 0, forward: 1, turn: 0, run: false };
  const controls = { throttle: 0, steer: 0, brake: 0 };
  const current = () => city.passenger().zone === 'street' ? actor : city.passenger();
  const toward = (target: Point, zone: 'street' | 'passage', stopOnTransition = false) => {
    for (let i = 0; i < 1800; i++) {
      if (city.passenger().zone !== zone && stopOnTransition) return;
      const { x, z } = current();
      if (Math.hypot(target[0] - x, target[1] - z) < 0.16) return;
      actor.cameraYaw = Math.atan2(target[0] - x, target[1] - z);
      city.tick(actor, walk, controls, 1 / 60, traffic);
    }
    assert.fail('waypoint ' + JSON.stringify({ target, actual: current(), actor, ride: city.passenger() }));
  };
  toward(landing, 'street');
  assert.equal(city.activity(actor).passenger.action, 'none');
  toward(end, 'street', true);
  assert.equal(city.passenger().zone, 'passage');
  city.tick(actor, { ...walk, squat: true }, controls, 1 / 60, traffic);
  assert.equal(actor.squatting, true);
  const squatting = city.passenger();
  city.tick(actor, walk, controls, 1 / 60, traffic);
  assert.deepEqual([city.passenger().x, city.passenger().z], [squatting.x, squatting.z]);
  const roundTrip = parseSave(exportSave(createSnapshot({
    ...actor, passenger: squatting, driving: city.starterDriving(), worldRelease: 'metro-stance', locale: 'en',
  })));
  assert.equal(roundTrip.passenger?.squatting, true);
  city.tick(actor, { ...walk, squat: true, forward: 0 }, controls, 1 / 60, traffic);
  assert.equal(actor.squatting, false);
  toward([0, 8], 'passage');
  toward([-9, 8], 'passage');
  toward([-9, 1.52], 'passage', true);
  assert.equal(city.passenger().zone, 'street');
  const gate = metroPortalStreetGate(bank, square)!;
  assert.ok(Math.hypot(actor.x - gate.x, actor.z - gate.z) < .40);
});

test('at a published public stop, a naturally arriving fleet bus accepts a native walking passenger', async () => {
  await initRigidPhysics();
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const map = district.streetMap;
  const city = createCitySession(district, map, network,
    { id: 'starter-car', position: [12, -233], headingDeg: 168.7 }, district.world.roads,
    ground => new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), undefined, ground.surfaceAt));
  const route = makeScheduledBusRoutes(district.world.roads, district.world.playableCells)[0];
  const firstPublicStop = route.path.at(route.stations[0]);
  const inland = firstPublicStop.yaw + Math.PI / 2;
  const actor = Object.assign(spawnWalker(map), busPoint(firstPublicStop, -4.5, 0), {
    yaw: inland, cameraYaw: inland,
  });
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const idle = { side: 0, forward: 0, turn: 0, run: false };
  const controls = { throttle: 0, steer: 0, brake: 0 };
  assert.ok(map.open(actor.x, actor.z, .28));
  for (let i = 0; i < 540 && !city.activity(actor).scheduledBuses[0].open; i++)
    city.tick(actor, idle, controls, 1 / 30, traffic);
  const stopped = city.activity(actor).scheduledBuses[0];
  assert.ok(stopped.open && stopped.physical, JSON.stringify({ actor, stopped }));
  const door = busPoint(stopped.pose, 0, urbanBus.passengerDoor + .17);
  actor.cameraYaw = Math.atan2(door.x - actor.x, door.z - actor.z);
  for (let i = 0; i < 150 && city.passenger().zone === 'street'; i++)
    city.tick(actor, { ...idle, forward: 1 }, controls, 1 / 30, traffic);
  const boarded = city.activity(actor).passenger;
  assert.equal(boarded.ambientBusSlot, 0, JSON.stringify({ actor, stopped: stopped.pose, actual: boarded.state }));
  assert.ok(boarded.passengerBusPhysical?.id.startsWith('scheduled/'));
  assert.equal(boarded.state.ambientBus?.destination, route.destination);
  assert.ok(boarded.state.x < -1.30);
  for (let i = 0; i < 30; i++) city.tick(actor, { ...idle, forward: 1 }, controls, 1 / 30, traffic);
  assert.ok(city.passenger().x > -.60);
  const leaveByTheDoor = () => {
    const ride = city.activity(actor).passenger;
    assert.equal(ride.ambientBusSlot, 0);
    assert.equal(ride.doorsOpen, true);
    let carrier = ride.vehiclePose!, z = city.passenger().z;
    actor.cameraYaw = Math.PI / 2;
    for (let i = 0; i < 50 && city.passenger().zone !== 'street'; i++) {
      carrier = city.activity(actor).passenger.vehiclePose!;
      z = city.passenger().z;
      city.tick(actor, { ...idle, forward: -1 }, controls, 1 / 30, traffic);
    }
    assert.equal(city.passenger().zone, 'street');
    const outside = busLocalPoint(carrier, actor);
    assert.ok(outside.x < -1.53 && outside.x > -1.75 && Math.abs(outside.z - z) < .08,
      JSON.stringify({ outside, z, carrier, actor }));
    assert.ok(map.walkingOpen(actor.x, actor.z, Infinity, .28));
  };
  leaveByTheDoor();
  for (let i = 0; i < 25 && city.passenger().zone === 'street'; i++)
    city.tick(actor, { ...idle, forward: 1 }, controls, 1 / 30, traffic);
  assert.equal(city.activity(actor).passenger.ambientBusSlot, 0, 're-enter the same dwelling bus on foot');
  for (let i = 0; i < 25; i++) city.tick(actor, { ...idle, forward: 1 }, controls, 1 / 30, traffic);
  let doorsClosedInMotion = false;
  for (let i = 0; i < 1200 && city.passenger().zone !== 'arrived'; i++) {
    city.tick(actor, idle, controls, .08, traffic);
    const ride = city.activity(actor).passenger;
    if (!doorsClosedInMotion && !ride.doorsOpen && (ride.passengerBusPhysical?.speed ?? 0) > 2) {
      doorsClosedInMotion = true;
      city.tick(actor, { ...idle, squat: true }, controls, .05, traffic);
      const crouch = city.passenger();
      assert.equal(crouch.squatting, true);
      assert.equal(actor.squatting, true);
      for (let step = 0; step < 6; step++) city.tick(actor, { ...idle, forward: 1 }, controls, .05, traffic);
      assert.deepEqual([city.passenger().x, city.passenger().z], [crouch.x, crouch.z]);
      assert.ok(city.passenger().elapsed > crouch.elapsed);
      city.tick(actor, { ...idle, squat: true }, controls, .05, traffic);
      assert.equal(actor.squatting, false);
    }
  }
  const arrived = city.activity(actor).passenger;
  assert.equal(arrived.state.zone, 'arrived', JSON.stringify({ state: arrived.state, carrier: arrived.vehiclePose }));
  assert.ok(doorsClosedInMotion);
  assert.equal(arrived.ambientBusSlot, 0);
  const nextStop = route.path.at(route.stations[1]);
  assert.ok(Math.hypot(arrived.vehiclePose!.x - nextStop.x, arrived.vehiclePose!.z - nextStop.z) < 3);
  leaveByTheDoor();
});

test('the open Route 8 terminal door admits a walk-in with a valid arrived checkpoint', () => {
  const passenger = createPassenger(network);
  const { dwell, travelSeconds } = network.bus;
  assert.ok(passenger.restore({ ...passenger.snapshot(), clock: dwell + travelSeconds + 1 }));
  const before = passenger.presentation();
  assert.equal(before.busDoorsOpen, true);
  const carrier = before.busPose!;
  const outside = { ...busPoint(carrier, -1.65, .16), yaw: carrier.yaw + Math.PI / 2 };
  assert.ok(passenger.enterBusOnFoot(outside, busPoint(carrier, -1.45, .16), [], 0) !== undefined);
  const state = passenger.snapshot();
  assert.equal(state.zone, 'arrived');
  assert.equal(state.station, 1);
  assert.equal(state.elapsed, travelSeconds);
  const initial = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));
  const save = parseSave(exportSave(createSnapshot({ ...initial, ...outside, passenger: state })));
  const copy = createPassenger(network);
  assert.ok(copy.restore(save.passenger!));
  assert.equal(copy.presentation().doorsOpen, true);
  copy.step(.125, { side: 1, forward: 0 });
  const exit = copy.exitBusOnFoot();
  assert.ok(exit && Math.abs(busLocalPoint(carrier, exit.pose).z - .16) < .01);
  assert.equal(copy.snapshot().zone, 'street');
});

test('bus crouch holds local position while moving, survives a save and releases with C', () => {
  const passenger = createPassenger(network);
  assert.equal(passenger.interact(busStop).result, 'board');
  const motion = { side: 0, forward: 1 };
  passenger.step(.05, { ...motion, squat: true });
  assert.equal(passenger.snapshot().squatting, true);
  const { x, z } = passenger.snapshot();
  advance(passenger, network.bus.dwell + 3, motion);
  assert.ok(passenger.snapshot().elapsed > 0);
  assert.equal(passenger.presentation().doorsOpen, false);
  assert.deepEqual([passenger.snapshot().x, passenger.snapshot().z], [x, z]);

  const initial = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));
  const save = parseSave(exportSave(createSnapshot({ ...initial, passenger: passenger.snapshot() })));
  const restored = createPassenger(network);
  assert.ok(restored.restore(save.passenger!));
  assert.equal(restored.snapshot().squatting, true);
  restored.step(.05, { ...motion, squat: true });
  assert.equal(restored.snapshot().squatting, false);
  assert.ok(restored.snapshot().z > z);
});

test('ride route 34 continuously from its published origin through Kalinina, Uchitelskaya, AZS and Jubilee', async () => {
  const publicNetwork = JSON.parse(readFileSync('apps/web/public/world/transit/network.json', 'utf8')) as PublicTransitNetwork;
  const north = JSON.parse(readFileSync('apps/web/public/world/transit/north-corridor.json', 'utf8')) as
    Pick<Square, 'bounds' | 'roads' | 'paths' | 'buildings' | 'surfaces'>;
  const base = new URL('file:///siberian-kino/world/');
  const { world } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const sites = mappedSignalSites(makeCityTraffic(world.roads, world.paths, world.playableCells).seeds.map(seed => seed.path), world.paths);
  const regionRoot = 'apps/web/public/world/region/';
  const regional = JSON.parse(readFileSync(regionRoot + 'manifest.json', 'utf8')) as RegionalManifest;
  const roadsByTile = new Map<string, Square['roads']>();
  const tileRoads = (x: number, z: number) => {
    const id = `r${Math.floor(x / regional.tileSize)}_${Math.floor(z / regional.tileSize)}`;
    const tile = regional.tiles.find(tile => tile.id === id);
    if (!tile) return;
    const cached = roadsByTile.get(id);
    if (cached) return cached;
    const packed = readFileSync(regionRoot + tile.url);
    const decoded = packed[0] === 31 && packed[1] === 139 ? gunzipSync(packed) : packed;
    const roads = (JSON.parse(decoded.toString('utf8')) as Pick<Square, 'roads'>).roads;
    roadsByTile.set(id, roads);
    return roads;
  };
  const routes = makeNetworkBusRoutes({ ...publicNetwork, routes: publicNetwork.routes.filter(route => route.ref === '34') },
    world.roads, [], sites, tileRoads, north.roads, north.paths);
  const through = routes.filter(route => route.routeNumber === '34' && route.throughService);
  assert.equal(through.length, 2);
  assert.deepEqual(through.map(route => route.stations.length).sort(), [34, 35]);
  assert.ok(through.every(route => route.path.length > 18_000 && !route.partial));

  const outward = through.find(route => route.stations.length === 35)!;
  const fleet = createScheduledBusTraffic([outward], () => false);
  let rider = createPassenger(network, { isBlocked: () => false }, undefined, fleet);
  const station = outward.path.at(outward.stations[0]);
  // The service boards at its first published platform, with no invented pre-route leg.
  for (let tick = 0; tick < 10 && !fleet.frames()[0].open; tick++) fleet.step(.125, [], station);
  const departure = fleet.frames()[0];
  assert.ok(departure.open && departure.currentStop === 0);
  assert.match(departure.stopName!, /Новосибирск-Главный/i);
  const from = { ...busPoint(departure.pose, -busDoorThreshold - .18, .17), yaw: departure.pose.yaw + Math.PI / 2 };
  const inside = busPoint(departure.pose, -busDoorThreshold + .10, .17);
  assert.notEqual(rider.enterBusOnFoot(from, inside, [], 0, inside), undefined);
  const anchor = rider.ambientOrigin();
  assert.ok(anchor);
  const origin = rider.snapshot().ambientBus?.origin;
  assert.equal(origin, 0);
  const visited = new Set<string>();
  let savedAndRestored = false;
  let last = 0;
  for (let tick = 0; tick < 3200 * 8 && rider.snapshot().zone !== 'arrived'; tick++) {
    const before = fleet.frames()[0];
    fleet.step(.125, [], before.pose, () => true, rider.ambientReservation());
    rider.step(.125);
    const frame = fleet.frames()[0];
    const state = rider.snapshot();
    assert.equal(state.ambientBus?.slot, 0);
    assert.equal(state.ambientBus?.origin, origin);
    const distance = state.ambientBus!.distance;
    assert.ok(distance >= last - 1e-5);
    last = distance;
    if (frame.open && frame.stopName) visited.add(frame.stopName);
    if (frame.open && frame.stopName === 'АЗС' && !savedAndRestored) {
      const map = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8')) as Square);
      const snapshot = createSnapshot({ ...spawnWalker(map), ...from, locale: 'ru', worldRelease: WORLD_RELEASE, passenger: state });
      const portable = parseSave(exportSave(snapshot));
      assert.ok(portable.passenger?.ambientBus?.nextStop);
      assert.ok(portable.passenger.ambientBus.nextStop > 1);
      fleet.reset();
      rider = createPassenger(network, { isBlocked: () => false }, undefined, fleet);
      assert.ok(rider.restore(portable.passenger));
      rider.resumeAmbient();
      assert.deepEqual(rider.ambientOrigin(), anchor);
      assert.equal(rider.snapshot().zone, 'onboard');
      savedAndRestored = true;
    }
  }
  assert.ok(savedAndRestored, JSON.stringify([...visited]));
  const arrival = rider.presentation();
  assert.equal(arrival.state.zone, 'arrived', JSON.stringify({
    distance: last, length: outward.path.length, checkpoint: arrival.state.ambientBus,
    traffic: fleet.inspect()[0], stops: [...visited],
  }));
  assert.deepEqual([...visited].filter(name => /площадь калинина|учительская|^АЗС$|юби(лей|лейн)/i.test(name)),
    ['Площадь Калинина', 'Учительская', 'АЗС', outward.stopNames!.find(name => /юбилей/i.test(name))!], JSON.stringify([...visited]));
  assert.equal(arrival.stop, outward.stopNames!.at(-1));
  assert.ok(arrival.doorsOpen);
  assert.ok(last > 18_000);

  // Use the same complete route with the actual northern road surroundings
  // and native vehicle physics for the AZS approach and departure.
  const azs = outward.stopNames!.indexOf('АЗС');
  const berth = outward.berths?.[azs] ?? outward.resolveBerth?.(azs);
  assert.equal(berth?.platformId, 'node/660745862');
  assert.ok(berth);
  await initRigidPhysics();
  const northMap = new StreetMap({ ...world, ...north, playableCells: undefined });
  const physics = new CityRigidPhysics(northMap, (x, z) => northMap.legacyCovered(x, z), undefined, () => 'asphalt');
  const native = createScheduledBusTraffic([{ ...outward, dispatch: undefined, initial: [berth.approach - 7] }],
    (x, z, radius) => !northMap.ambientDrivingOpen(x, z, radius), physics);
  let curbGap: number | undefined;
  let departed = false;
  try {
    for (let tick = 0; tick < 35 * 60 && !departed; tick++) {
      physics.begin(berth.platform);
      native.step(1 / 60, [], berth.platform, () => true);
      physics.step(1 / 60);
      native.syncPhysical();
      const frame = native.frames()[0];
      if (frame.open && frame.stopName === 'АЗС') {
        const curb = busLocalPoint(frame.pose, berth.curb);
        assert.ok(frame.physical && Math.abs(curb.z) < 1.45);
        curbGap ??= -curb.x - urbanBus.width / 2;
      }
      departed = curbGap !== undefined && !frame.open && frame.speed > 2 && native.inspect()[0].distance > berth.departure;
    }
    assert.ok(curbGap !== undefined && curbGap >= -.08 && curbGap < .25, JSON.stringify({ curbGap, state: native.inspect()[0] }));
    assert.ok(departed, 'the same full-route vehicle merges out after the AZS dwell');
  } finally {
    physics.engine.dispose();
  }
});
