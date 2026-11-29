import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPassenger, stationFloor, type PassengerMotion, type PassengerNetwork } from '../../packages/simulation/passenger.ts';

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
