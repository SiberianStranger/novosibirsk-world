import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCityTraffic } from '../../packages/simulation/city-traffic.ts';
import { createDriving, createJunctionTraffic, junctionGreen, vehicleFootprint, type DrivingObstacle, type DrivingOptions, type DriveInput } from '../../packages/simulation/driving.ts';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save.ts';
import { StreetMap, type Square } from '../../packages/world/area.ts';
import { loadStreamedSquare } from '../../packages/world/streamed-square.ts';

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
  const sideX = Math.cos(parked.yaw) * 1.49, sideZ = -Math.sin(parked.yaw) * 1.49;
  const left = { x: parked.x - sideX, z: parked.z - sideZ, radius: 0.4 };
  const right = { x: parked.x + sideX, z: parked.z + sideZ, radius: 0.4 };
  assert.equal(car.exit([left, right]), null);
  assert.deepEqual(car.exit([left]), { x: right.x, z: right.z });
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
  const other = { x: 0, z: 11, radius: 1 };
  for (let i = 0; i < 80; i++) car.step(1 / 16, gas, [other]);
  assert.ok(car.snapshot().z > 7.70);
  assert.ok(car.obstacles().every((disc) => Math.hypot(disc.x - other.x, disc.z - other.z) >= disc.radius + other.radius));
  assert.equal(car.snapshot().speed, 0);
  repeat(car, 1, gas);
  assert.ok(car.snapshot().z > 8);
});

test('full throttle shifts and reaches urban road speeds on asphalt and paving', () => {
  const results = new Map<string, number>();
  for (const surface of ['asphalt', 'paving', 'loose'] as const) {
    const car = createDriving({ vehicle, isBlocked: () => false, surfaceAt: () => surface });
    assert.ok(car.enter({ x: 1.6, z: 0 }));
    const gears = new Set<number>();
    let peakPower = 0, lastRpm = car.telemetry().rpm, shifted = false;
    for (let i = 0; i < 600; i++) {
      car.step(tick, gas);
      const { gear, rpm, powerKw } = car.telemetry();
      gears.add(gear);
      peakPower = Math.max(peakPower, powerKw);
      if (i > 120 && rpm < lastRpm - 120) shifted = true;
      lastRpm = rpm;
    }
    assert.ok(gears.has(1) && gears.has(2));
    assert.ok(shifted && peakPower > 70);
    assert.equal(car.telemetry().surface, surface);
    assert.ok(car.telemetry().frontWheelSpeed > 30);
    results.set(surface, car.snapshot().speed);
  }
  assert.ok(results.get('asphalt')! > 26);
  assert.ok(results.get('paving')! > 22);
  assert.ok(results.get('paving')! > results.get('loose')! + 4);
});

test('rear braking releases lateral grip while body lean follows a loaded turn', () => {
  const gripped = make(), sliding = make();
  assert.ok(gripped.enter({ x: 1.6, z: 0 }) && sliding.enter({ x: 1.6, z: 0 }));
  for (const car of [gripped, sliding]) repeat(car, 5, gas);
  const turn = { ...gas, throttle: 0.55, steer: 0.85 };
  repeat(gripped, 0.65, turn);
  repeat(sliding, 0.65, { ...turn, handbrake: 1 });
  assert.ok(gripped.telemetry().steeringAngle < -0.18);
  assert.ok(Math.abs(gripped.telemetry().bodyRoll) > 0.04);
  assert.ok(sliding.telemetry().rearSlip > gripped.telemetry().rearSlip + 0.35);
  assert.ok(Math.abs(sliding.snapshot().dynamics.lateralSpeed) > Math.abs(gripped.snapshot().dynamics.lateralSpeed) + 1.2);
  assert.ok(sliding.telemetry().drifting);
  assert.equal(sliding.telemetry().rearWheelSpeed, 0);
});

test('four wheel probes follow a curb and the springs settle after crossing', () => {
  const car = createDriving({ vehicle, isBlocked: () => false,
    surfaceAt: (_x, z) => z < 4 ? 'asphalt' : 'paving', elevationAt: (_x, z) => z >= 4 ? 0.12 : 0 });
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  let frontRide = 0, axleDifference = 0, seenPaving = false;
  for (let i = 0; i < 180; i++) {
    car.step(tick, gas);
    const { wheelTravel: [front, otherFront, rear, otherRear], surface } = car.telemetry();
    frontRide = Math.max(frontRide, (front + otherFront) / 2);
    axleDifference = Math.max(axleDifference, Math.abs((front + otherFront - rear - otherRear) / 2));
    if (surface === 'paving') seenPaving = true;
  }
  assert.ok(frontRide > 0.1 && axleDifference > 0.1 && seenPaving);
  repeat(car, 3, brake);
  assert.ok(Math.abs(car.telemetry().bodyHeave) < 0.02);
  assert.ok(Math.abs(car.telemetry().bodyPitch) < 0.04);
});

test('a fast frontal impact rebounds and exposes a one-step impact signal', () => {
  const car = make((_x, z, r) => z + r >= 25 && z - r <= 25.02);
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  let impact = 0;
  for (let i = 0; i < 800 && impact === 0; i++) {
    car.step(tick, gas);
    impact = car.telemetry().impact;
  }
  const firstHit = car.snapshot();
  assert.ok(impact > 10);
  assert.ok(firstHit.speed < -1 && firstHit.z <= 22.77);
  car.step(tick, { ...gas, throttle: 0 });
  assert.equal(car.telemetry().impact, 0);
  assert.ok(car.snapshot().z < firstHit.z);
});

test('an occupied moving car resumes steering, gearbox and springs after portable export', () => {
  const car = make();
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  repeat(car, 6, gas);
  const turn = { ...gas, steer: -0.72, handbrake: 0.9 };
  repeat(car, 0.35, turn);
  const moving = car.step(0.005, turn);
  assert.ok(moving.speed > 15 && moving.dynamics.remainder > 0 && Math.abs(moving.dynamics.lateralSpeed) > 0.25);
  const base = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));
  const saved = createSnapshot({ ...base, x: moving.x, z: moving.z, yaw: moving.yaw, driving: car.frame() });
  const restored = parseSave(exportSave(saved));
  assert.deepEqual(restored.driving, moving);
  assert.equal(Object.hasOwn(restored.driving!, 'telemetry'), false);
  const badGear = { ...moving, dynamics: { ...moving.dynamics, gear: 3.5 } };
  assert.throws(() => parseSave(JSON.stringify({ ...saved, driving: badGear })), { code: 'data' });
  const next = make();
  assert.ok(next.restore(restored.driving!));
  repeat(car, 0.5, turn);
  repeat(next, 0.5, turn);
  assert.deepEqual(next.snapshot(), car.snapshot());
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

const discsOverlap = (a: DrivingObstacle, b: DrivingObstacle) =>
  (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < (a.radius + b.radius) ** 2 - 1e-9;

test('a car checks the junction exit, and conflicting green traffic waits for a car already inside', () => {
  const north = { length: 160, at: (z: number) => ({ x: 0, z, yaw: 0 }),
    crossings: [{ distance: 32, stop: 26, clear: 39, junction: 0, phase: 1 as const }] };
  const east = { length: 160, at: (distance: number) => ({ x: distance - 40, z: 32, yaw: Math.PI / 2 }),
    crossings: [{ distance: 40, stop: 34, clear: 47, junction: 0, phase: 0 as const }] };
  const hold = { x: 0, z: 38, radius: 0.28 };
  const approach = createJunctionTraffic([{ path: north, distance: 20, cruise: 8 }]);
  for (let t = 0; t < 6 * 60; t++) approach.step(tick, [hold]);
  assert.ok(approach.states()[0].z <= 26, 'green does not admit a car into a blocked exit');
  for (let t = 0; t < 5 * 60; t++) approach.step(tick);
  assert.ok(approach.states()[0].z > 39);

  const traffic = createJunctionTraffic([{ path: north, distance: 32, cruise: 8 }, { path: east, distance: 27, cruise: 8 }]);
  for (let t = 0; t < 19 * 60; t++) traffic.step(tick, [hold]);
  assert.ok(traffic.isGreen(0));
  assert.ok(traffic.states()[0].z < 39, 'the first car is still in the conflict zone');
  assert.ok(traffic.states()[1].x <= -6, 'the conflicting approach holds at its stop line');
  for (let t = 0; t < 8 * 60; t++) {
    traffic.step(tick);
    const [a, b] = traffic.states().map(vehicleFootprint);
    assert.ok(!a.some((disc) => b.some((other) => discsOverlap(disc, other))));
  }
  assert.ok(traffic.states()[0].z > 39 && traffic.states()[1].x > 7, 'both cars clear the junction');
});

test('P2 traffic makes sustained progress past the chapel and uses only boundary entries and exits', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const { world } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const { seeds } = makeCityTraffic(world.roads);
  const paths = [...new Set(seeds.map(({ path }) => path))];
  assert.equal(paths.length, 4);
  for (const path of paths) assert.equal(path.crossings.length, 2);
  const north = paths.find((path) => path.at(0).z > 450 && path.at(path.length).z < -450)!;
  const chapelJunction = north.crossings.find(({ distance }) => Math.abs(north.at(distance).z - 218) < 10)!;
  const hold = { ...north.at(chapelJunction.distance + 4), radius: 0.28 };
  const traffic = createJunctionTraffic(seeds);
  const exited = seeds.map(() => false), entered = seeds.map(() => false);
  const pastChapel = new Set<number>();
  const { minX, maxX, minZ, maxZ } = world.bounds;
  const outside = ({ x, z }: { x: number; z: number }) => x < minX || x > maxX || z < minZ || z > maxZ;
  let previous = traffic.states();
  let heldOnGreen = false;
  const stop = north.at(chapelJunction.stop!);
  const frame = 1 / 8;
  const observationSeconds = Math.max(...seeds.map(seed => seed.path.length / seed.cruise)) + 120;
  for (let i = 0; i < observationSeconds / frame; i++) {
    const blocking = i * frame < 72;
    traffic.step(frame, blocking ? [hold] : []);
    const states = traffic.states();
    const footprints = states.map((state) => state.active ? vehicleFootprint(state) : []);
    states.forEach((state, j) => {
      const last = previous[j];
      if (!state.active) {
        assert.ok(outside(state), 'cars leave circulation only at the edge of the map');
        exited[j] = true;
      } else if (!last.active) {
        assert.ok(outside(state), 'cars join traffic only at the edge of the map');
        entered[j] = true;
      } else {
        assert.ok(Math.hypot(state.x - last.x, state.z - last.z) <= seeds[j].cruise * (frame + tick) + 1e-7,
          'continuous motion along every active lane');
        if (seeds[j].path === north) {
          if (blocking && traffic.isGreen(1) && state.speed < 0.05 &&
              Math.hypot(state.x - stop.x, state.z - stop.z) < 0.2) heldOnGreen = true;
          if (last.z >= 205 && state.z < 205) pastChapel.add(j);
        }
      }
      for (const disc of footprints[j]) {
        if (blocking) assert.ok(!discsOverlap(disc, hold), 'cars yield to a pedestrian in the junction');
        for (let k = j + 1; k < footprints.length; k++)
          assert.ok(!footprints[k].some((other) => discsOverlap(disc, other)), 'moving vehicle footprints remain separate');
      }
    });
    previous = states;
  }
  assert.ok(heldOnGreen, 'the chapel approach waits when its green has a blocked exit');
  assert.equal(pastChapel.size, seeds.filter(({ path }) => path === north).length);
  assert.ok(exited.every(Boolean) && entered.every(Boolean), 'all traffic routes continue cycling');
});
