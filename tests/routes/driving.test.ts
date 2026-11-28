import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDriving, createJunctionTraffic, junctionGreen, type DrivingOptions, type DriveInput } from '../../packages/simulation/driving.ts';
import { StreetMap, type Square } from '../../packages/world/area.ts';

const vehicle = { vehicleId: 'civilian-p2', x: 0, z: 0, yaw: 0 };
const tick = 1 / 60;
const gas = { throttle: 1, steer: 0, brake: 0 };
const brake = { throttle: 0, steer: 0, brake: 1 };

function make(isBlocked: DrivingOptions['isBlocked'] = () => false) {
  return createDriving({ vehicle, isBlocked });
}

function repeat(car: ReturnType<typeof make>, seconds: number, input: DriveInput, dt = tick) {
  for (let i = 0; i < Math.round(seconds / dt); i++) car.step(dt, input);
}

test('a nearby player can acquire one seat, brake, reverse and leave', () => {
  const car = make();
  assert.equal(car.enter({ x: 9, z: 0 }), false);
  assert.equal(car.enter({ x: 1.7, z: 0 }, 'another-car'), false);
  assert.equal(car.enter({ x: 1.7, z: 0 }), true);
  assert.equal(car.enter({ x: 1.7, z: 0 }), false);
  repeat(car, 2, gas);
  assert.ok(car.snapshot().speed > 5);
  assert.equal(car.exit(), null);
  repeat(car, 1, brake);
  assert.equal(car.snapshot().speed, 0);
  const stopped = car.snapshot().z;
  repeat(car, 0.5, { ...gas, throttle: -1 });
  assert.ok(car.snapshot().speed < 0);
  assert.ok(car.snapshot().z < stopped);
  repeat(car, 1, brake);
  const parked = car.snapshot();
  assert.equal(car.exit([{ x: parked.x - 1.49, z: parked.z, radius: 0.4 }, { x: parked.x + 1.49, z: parked.z, radius: 0.4 }]), null);
  assert.deepEqual(car.exit([{ x: parked.x - 1.49, z: parked.z, radius: 0.4 }]), { x: parked.x + 1.49, z: parked.z });
  assert.equal(car.snapshot().occupied, false);
  repeat(car, 1, gas);
  assert.equal(car.snapshot().z, parked.z);
});

test('building and live traffic stop the front bumper, even on a larger frame', () => {
  const wall = make((_x, z, r) => z + r >= 9 && z - r <= 9.15);
  assert.ok(wall.enter({ x: 1.6, z: 0 }));
  repeat(wall, 6, gas, 0.25);
  assert.ok(wall.snapshot().z <= 9 - 2.23 + 1e-8);
  assert.ok(wall.snapshot().z > 6.7);
  assert.equal(wall.snapshot().speed, 0);

  const car = make();
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  for (let i = 0; i < 80; i++) car.step(1 / 16, gas, [{ x: 0, z: 11, radius: 1 }]);
  assert.ok(car.snapshot().z <= 7.77 + 1e-8);
  assert.equal(car.snapshot().speed, 0);
  repeat(car, 1, gas);
  assert.ok(car.snapshot().z > 8);
});

test('steering completes a circle and reverses yaw while backing', () => {
  const car = make();
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  const turn = { throttle: 0.32, steer: 0.9, brake: 0 };
  let delta = 0;
  for (let i = 0; i < 1500 && delta > -2 * Math.PI; i++) {
    const previous = car.snapshot();
    const next = car.step(tick, turn);
    delta += Math.atan2(Math.sin(next.yaw - previous.yaw), Math.cos(next.yaw - previous.yaw));
  }
  assert.ok(delta <= -2 * Math.PI);
  assert.ok(Math.hypot(car.snapshot().x, car.snapshot().z) < 4);
  repeat(car, 2, brake);
  const yaw = car.snapshot().yaw;
  repeat(car, 0.5, { ...turn, throttle: -1 });
  assert.ok(car.snapshot().yaw > yaw);
});

test('global metres cross an internal cell seam and restore the occupied vehicle', () => {
  const visited = new Set<number>();
  const loaded = make((_x, z) => {
    visited.add(Math.floor(z / 8));
    return Math.abs(z) > 170;
  });
  assert.ok(loaded.enter({ x: 1.6, z: 0 }));
  repeat(loaded, 4, gas);
  assert.ok(loaded.snapshot().z > 16);
  assert.ok(visited.has(0) && visited.has(1) && visited.has(2));
  const restored = make();
  const snapshot = JSON.parse(JSON.stringify(loaded.snapshot()));
  assert.ok(restored.restore(snapshot));
  assert.deepEqual(restored.snapshot(), snapshot);
  assert.equal(restored.restore({ ...snapshot, x: Infinity }), false);
  assert.equal(restored.restore({ ...snapshot, vehicleId: 'another-car' }), false);
  assert.equal(restored.restore(snapshot, [{ x: snapshot.x, z: snapshot.z, radius: 1 }]), false);
  repeat(loaded, 0.5, gas);
  repeat(restored, 0.5, gas);
  assert.deepEqual(restored.snapshot(), loaded.snapshot());
});

test('fixed integration is stable across render rate and rejected frame inputs', () => {
  const low = make();
  const high = make();
  assert.ok(low.enter({ x: 1.6, z: 0 }) && high.enter({ x: 1.6, z: 0 }));
  const input = { throttle: 0.4, steer: -0.65, brake: 0 };
  repeat(low, 7, input, 1 / 30);
  repeat(high, 7, input, 1 / 144);
  assert.deepEqual(low.snapshot(), high.snapshot());
  const previous = high.snapshot();
  high.step(Infinity, gas);
  high.step(0, gas);
  high.step(-0.1, gas);
  assert.deepEqual(high.snapshot(), previous);
});

test('the actual square admits a continuous drive across the 32 metre world grid', () => {
  const data = JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8')) as Square;
  const map = new StreetMap(data);
  const car = createDriving({
    vehicle: { ...vehicle, x: 10, z: -184, yaw: 0.195 },
    isBlocked: (x, z, radius) => !map.open(x, z, radius),
    isRoad: (x, z) => map.ground(x, z) === 'asphalt',
  });
  assert.ok(car.enter({ x: 11.57, z: -184.3 }));
  repeat(car, 4.6, gas);
  const state = car.snapshot();
  assert.ok(state.z > -150);
  assert.equal(Math.floor(state.z / 32), -5);
  assert.ok(car.obstacles().every((obstacle) => map.open(obstacle.x, obstacle.z, obstacle.radius)));
  const newSession = createDriving({ vehicle, isBlocked: (x, z, radius) => !map.open(x, z, radius) });
  assert.ok(newSession.restore(state));
  assert.deepEqual(newSession.snapshot(), state);
});

test('background traffic queues on red, advances on green and blocks on the player footprint', () => {
  const path = { length: 200, at: (z: number) => ({ x: 0, z, yaw: 0 }), crossings: [{ distance: 32, phase: 0 as const }] };
  const traffic = createJunctionTraffic([{ path, distance: 19, cruise: 8 }]);
  for (let i = 0; i < 540; i++) traffic.step(tick);
  assert.ok(traffic.states()[0].z <= 27.025);
  assert.equal(traffic.states()[0].speed, 0);
  for (let i = 0; i < 840; i++) traffic.step(tick, [{ x: 0, z: 36, radius: 1 }]);
  assert.ok(traffic.states()[0].z > 29);
  assert.ok(traffic.states()[0].z + 2.23 + 1 <= 36 + 1e-8);
  assert.ok(traffic.obstacles().length === 3);
  for (let t = 0; t < 64; t += 0.25) assert.equal(junctionGreen(t, 0) && junctionGreen(t, 1), false);
});

test('a player restored in a spawn lane is not pinned by an ambient car', () => {
  const path = { length: 100, at: (z: number) => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const traffic = createJunctionTraffic([{ path, distance: 20, cruise: 6 }]);
  const car = make();
  assert.ok(car.restore({ ...vehicle, z: 20, occupied: true, speed: 0 }));
  traffic.reseat(car.obstacles());
  const separated = traffic.states()[0].z;
  assert.ok(separated >= 24.46);
  assert.equal(car.snapshot().z, 20);
  for (let i = 0; i < 30; i++) car.step(tick, gas, traffic.obstacles());
  assert.ok(car.snapshot().z > 20.25);
});
