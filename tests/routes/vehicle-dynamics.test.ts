import assert from 'node:assert/strict';
import test from 'node:test';
import { createDriving, createJunctionTraffic, starterCar, type DrivingOptions } from '../../packages/simulation/driving.ts';
import { solveWheel } from '../../packages/simulation/jolt-vehicle.ts';
import { createVehicleContact, separateFootprint } from '../../packages/simulation/planar-contact.ts';

const dt = 1 / 120;
const coast = { throttle: 0, steer: 0, brake: 0 };
const sedan = { vehicleId: 'dynamics-bench', x: 0, z: 0, yaw: 0 };

test('an unloaded wheel brakes its own rotation without exerting a ground impulse', () => {
  const wheel = solveWheel({ omega: 40, longitudinal: 13, lateral: 4, driveTorque: 0, brakeTorque: 600,
    normalForce: 0, surfaceGrip: 1.06, longitudinalEffectiveMass: 500, lateralEffectiveMass: 500,
    handbrake: 0, radius: 0.325, inertia: 1.26, dt });
  assert.ok(wheel.omega > 0 && wheel.omega < 40);
  assert.equal(wheel.forceLong, 0);
  assert.equal(wheel.forceSide, 0);
  assert.equal(wheel.longitudinalSlip, 0);
  assert.equal(wheel.lateralSlip, 0);
});

function carAt(speed: number, options: Partial<DrivingOptions> = {}) {
  const vehicle = options.vehicle ?? sedan;
  const car = createDriving({ isBlocked: () => false, ...options, vehicle });
  assert.ok(car.restore({ ...vehicle, occupied: true, speed }));
  return car;
}

test('appropriate steering angle and lateral grip keep a normal city bend out of a drift', () => {
  for (const surface of ['asphalt', 'paving'] as const) {
    const car = carAt(50 / 3.6, { surfaceAt: () => surface });
    let peakYawRate = 0, peakBodySlip = 0;
    for (let i = 0; i < 360; i++) {
      const state = car.step(dt, { ...coast, throttle: 0.38, steer: i < 240 ? 0.8 : 0 });
      peakYawRate = Math.max(peakYawRate, Math.abs(state.dynamics.yawRate));
      peakBodySlip = Math.max(peakBodySlip, Math.abs(Math.atan2(state.dynamics.lateralSpeed, state.speed)));
      assert.equal(car.telemetry().drifting, false);
    }
    assert.ok(peakYawRate > 0.24 && peakYawRate < 0.64, `${surface} yaw rate ${peakYawRate}`);
    assert.ok(peakBodySlip < 0.07, `${surface} body slip ${peakBodySlip}`);
    assert.ok(Math.abs(car.telemetry().steeringAngle) < 0.002, 'released steering returns to center');
  }
});

test('service braking keeps the tires rolling and brakes harder on asphalt than loose ground', () => {
  const distances = new Map<string, number>();
  for (const surface of ['asphalt', 'loose'] as const) {
    const car = carAt(50 / 3.6, { surfaceAt: () => surface });
    let state = car.snapshot(), minWheelSpeed = Infinity;
    for (let i = 0; i < 600 && state.speed > 0; i++) {
      state = car.step(dt, { ...coast, brake: 1 });
      if (state.speed > 3) minWheelSpeed = Math.min(minWheelSpeed, car.telemetry().frontWheelSpeed * starterCar.wheelRadius / state.speed);
    }
    assert.equal(state.speed, 0);
    assert.ok(Math.abs(state.x) < 0.1 && Math.abs(state.yaw) < 0.02);
    assert.ok(minWheelSpeed > 0.76, `${surface} service brakes locked a moving wheel`);
    distances.set(surface, state.z);
  }
  const asphalt = distances.get('asphalt')!, loose = distances.get('loose')!;
  assert.ok(asphalt > 8 && asphalt < 15, `asphalt stop distance ${asphalt} m`);
  assert.ok(loose > asphalt * 1.12, `loose stop distance ${loose} m`);
});

function movingContact(offset: number) {
  const path = { length: 240, at: (distance: number) => ({ x: offset, z: distance, yaw: 0 }), crossings: [] };
  const npc = createJunctionTraffic([{ path, distance: 25, cruise: 8 }]);
  for (let i = 0; i < 300; i++) npc.step(2 * dt);
  const car = carAt(19, { vehicle: { ...sedan, z: npc.states()[0].z - 8.6 } });
  for (let i = 0; i < 240; i++) {
    if (!(i % 2)) npc.step(2 * dt, car.obstacles());
    const obstacles = npc.obstacles();
    const body = obstacles[0].body!;
    const npcBeforeX = body.velocityX, npcBeforeZ = body.velocityZ, npcBeforeYawRate = body.yawRate;
    const carBefore = car.snapshot();
    const after = car.step(dt, coast, obstacles);
    if (car.telemetry().impact <= 0.85) continue;
    const mass = 1 / body.inverseMass;
    const s = Math.sin(after.yaw), c = Math.cos(after.yaw);
    const dx = after.speed * s + after.dynamics.lateralSpeed * c;
    const dz = after.speed * c - after.dynamics.lateralSpeed * s;
    assert.ok(Math.abs((dx - carBefore.speed * Math.sin(carBefore.yaw)
      - carBefore.dynamics.lateralSpeed * Math.cos(carBefore.yaw)) * starterCar.mass + (body.velocityX - npcBeforeX) * mass) < 35);
    assert.ok(Math.abs((dz - carBefore.speed * Math.cos(carBefore.yaw)
      + carBefore.dynamics.lateralSpeed * Math.sin(carBefore.yaw)) * starterCar.mass + (body.velocityZ - npcBeforeZ) * mass) < 35);
    const beforeEnergy = starterCar.mass * (carBefore.speed ** 2 + carBefore.dynamics.lateralSpeed ** 2)
      + starterCar.yawInertia * carBefore.dynamics.yawRate ** 2
      + mass * (npcBeforeX ** 2 + npcBeforeZ ** 2) + npcBeforeYawRate ** 2 / body.inverseInertia;
    const afterEnergy = starterCar.mass * (dx ** 2 + dz ** 2) + starterCar.yawInertia * after.dynamics.yawRate ** 2
      + mass * (body.velocityX ** 2 + body.velocityZ ** 2) + body.yawRate ** 2 / body.inverseInertia;
    assert.ok(afterEnergy < beforeEnergy, 'the contact dissipates energy rather than adding it');
    assert.ok(car.obstacles().every((disc) => obstacles.every((target) =>
      Math.hypot(disc.x - target.x, disc.z - target.z) >= disc.radius + target.radius - 1e-8)));
    return { car, npc, body, carBefore, after, npcBeforeX, npcBeforeZ, npcAfterX: body.velocityX,
      npcAfterZ: body.velocityZ, yawTransfer: body.yawRate };
  }
  throw new Error('Expected an impact against moving ambient traffic');
}

test('a rear-end strike transfers momentum to a moving car and both continue forward', () => {
  const result = movingContact(0);
  assert.ok(result.npcAfterZ > result.npcBeforeZ + 4);
  assert.ok(result.after.speed > 8 && result.after.speed < result.carBefore.speed - 4);
  assert.ok(Math.abs(result.yawTransfer) < 0.02);
  const z = result.npc.states()[0].z;
  result.npc.step(2 * dt, result.car.obstacles());
  assert.ok(result.npc.states()[0].z > z + result.npcBeforeZ * 2 * dt, 'the rendered car carries momentum into its next pose');
});

test('an oblique strike on moving traffic preserves forward motion and transfers sideways motion and yaw', () => {
  const result = movingContact(1.68);
  assert.ok(result.after.speed > result.carBefore.speed * 0.74);
  assert.ok(result.npcAfterX > result.npcBeforeX + 1.2);
  assert.ok(Math.abs(result.yawTransfer) > 0.35);
  const before = result.npc.states()[0];
  result.npc.step(2 * dt, result.car.obstacles());
  const after = result.npc.states()[0];
  assert.ok(Math.abs(after.yaw - before.yaw) > 0.004 && Math.abs(after.roll) > 0.001);
});

test('a moving ambient car can transfer momentum into a stopped player car', () => {
  const path = { length: 240, at: (distance: number) => ({ x: 0, z: distance, yaw: 0 }), crossings: [] };
  const traffic = createJunctionTraffic([{ path, distance: 0, cruise: 12, speed: 12 }]);
  const player = carAt(0, { vehicle: { ...sedan, z: 4.54 } });
  traffic.step(2 * dt, player.obstacles());
  assert.ok(player.snapshot().speed > 5);
  assert.ok(traffic.states()[0].speed > 4 && traffic.states()[0].speed < 7.5);
  player.step(dt, coast, traffic.obstacles());
  assert.ok(player.telemetry().impact > 10, 'preserve the collision cue through the player tick');
});

test('separation cannot push a parked body farther into a third obstacle', () => {
  const footprint = ({ x, z }: { x: number; z: number }) => [{ x, z, radius: 1 }];
  const moving = createVehicleContact({ x: 0, z: 0, yaw: 0 }, footprint, () => false, 1000, 1000, 0.1);
  const parked = createVehicleContact({ x: 1.88, z: 0, yaw: 0 }, footprint, () => false, 3000, 3000, 0.1);
  const registered = parked.obstacles();
  separateFootprint(moving.body, moving.obstacles, [...registered, { x: 3.85, z: 0, radius: 1 }]);
  assert.equal(parked.body.x, 1.88);
  assert.ok(Math.abs(moving.body.x + 0.10) < 1e-9);

  moving.reset({ x: 0, z: 0, yaw: 0 });
  separateFootprint(moving.body, moving.obstacles, registered);
  assert.ok(Math.abs(moving.body.x + 0.075) < 1e-9);
  assert.ok(Math.abs(parked.body.x - 1.905) < 1e-9);
  assert.equal(registered[0].x, parked.body.x);
});

test('a hard wall strike lifts the rear through pitch, while a glancing wall strike rolls the body', () => {
  const front = carAt(17, { isBlocked: (_x, z, radius) => z + radius >= 12 });
  const glance = carAt(17, { vehicle: { ...sedan, yaw: 0.23 }, isBlocked: (x, _z, radius) => x + radius >= 3 });
  const results: { pitch: number; roll: number; rebound: number }[] = [];
  for (const car of [front, glance]) {
    let hit = false, pitch = 0, roll = 0, rebound = 0;
    for (let i = 0; i < 450; i++) {
      const state = car.step(dt, coast);
      const current = car.telemetry();
      if (!hit && current.impact > 0.85) {
        rebound = state.speed;
        hit = true;
      }
      if (hit) {
        pitch = Math.max(pitch, current.bodyPitch);
        roll = Math.max(roll, Math.abs(current.bodyRoll));
      }
    }
    assert.ok(hit);
    assert.ok(Math.abs(car.telemetry().bodyPitch) < 0.015);
    results.push({ pitch, roll, rebound });
  }
  assert.ok(results[0].pitch > 0.09 && results[0].rebound < -2);
  assert.ok(results[1].roll > 0.035 && results[1].rebound > 12);
});
