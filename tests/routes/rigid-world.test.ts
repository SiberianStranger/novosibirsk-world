import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { createRigidYard } from '../../packages/simulation/rigid-yard.ts';
import { RigidWorld, initRigidPhysics, rigidBus, rigidPose, rigidSedan, rigidSpeed, rigidStep, rigidVehicleFrame, rotate,
  zeroDrive, type Quaternion, type RigidVehicle, type Vector3 } from '../../packages/simulation/rigid-world.ts';

const initAt = performance.now();
await initRigidPhysics();
const initMs = performance.now() - initAt;
const power = { throttle: 1, steer: 0, brake: 0 };
const stop = { throttle: 0, steer: 0, brake: 1 };
const vectorLength = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z);
const steps = (world: RigidWorld, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / rigidStep); i++) world.step();
};
function testRoad() {
  const world = new RigidWorld();
  world.addGround({ center: { x: 0, y: -0.5, z: 0 }, size: { x: 260, y: 1, z: 260 } });
  return world;
}

test('normal drive reaches city speed, brake acts through grounded tires, and steering has finite slew and radius', t => {
  const world = testRoad();
  try {
    const car = world.addVehicle('driver', { x: 0, y: 0, z: 0, yaw: 0 });
    steps(world, 1.15);
    assert.equal(rigidVehicleFrame(car).wheels.filter(wheel => wheel.planted).length, 4);
    assert.ok(Math.abs(car.body.linvel().y) < 0.10, 'a settled car keeps no hidden suspension speed');
    const clock = performance.now();
    car.input = power;
    let elapsed = 0;
    for (; elapsed < 8 && rigidSpeed(car) < 50 / 3.6; elapsed += rigidStep) world.step();
    const acceleration = elapsed;
    assert.ok(rigidSpeed(car) >= 50 / 3.6, `speed after ${elapsed} s was ${rigidSpeed(car)}`);
    const start = car.body.translation().z;
    car.input = stop;
    for (let i = 0; i < 480 && Math.abs(rigidSpeed(car)) > 0.25; i++) world.step();
    const braking = car.body.translation().z - start;
    assert.ok(braking > 4 && braking < 26, `braking distance ${braking}`);
    const cost = performance.now() - clock;
    car.input = { ...zeroDrive, steer: 1 };
    world.step();
    const rate = car.steering / rigidStep;
    assert.ok(Math.abs(rate - rigidSedan.steerRate) < 1e-7);
    for (let i = 0; i < 600; i++) {
      const speed = rigidSpeed(car);
      car.input = { throttle: Math.min(0.26, Math.max(0, (2.5 - speed) * 0.36)), steer: 1,
        brake: Math.max(0, (speed - 2.5) * 0.35) };
      world.step();
    }
    const turn = Math.abs(car.body.angvel().y);
    const radius = Math.abs(rigidSpeed(car)) / turn;
    assert.ok(radius > 3 && radius < 7.5, `sustained turning radius ${radius} m at yaw rate ${turn}`);
    t.diagnostic(JSON.stringify({ initMs, simulatedSeconds: acceleration, brakeDistanceM: braking,
      steeringRadPerSecond: rate, turningRadiusM: radius, wallStepCostMs: cost, rssBytes: process.memoryUsage().rss }));
  } finally { world.dispose(); }
});

test('an off-center 50 km/h side contact transfers translation and three-dimensional angular response', t => {
  const results: { mass: number; approachKmh: number; impulse: number; dx: number; spin: number; rollPitch: number }[] = [];
  for (const profile of [rigidSedan, rigidBus]) {
    const world = testRoad();
    try {
      const target = world.addVehicle('recipient', { x: 0, y: 0, z: 0, yaw: 0 }, profile);
      const driver = world.addVehicle('driver', { x: -(profile.width / 2 + rigidSedan.length / 2 + 0.35), y: 0,
        z: profile === rigidBus ? 2.45 : 0.92, yaw: Math.PI / 2 });
      steps(world, 0.45);
      driver.body.setLinvel({ x: 50 / 3.6, y: 0, z: 0 }, true);
      let approachKmh = 0, rollPitch = 0, spin = 0;
      for (let tick = 0; tick < 108; tick++) {
        if (target.impactImpulse < 10) approachKmh = 3.6 * rigidSpeed(driver);
        world.step();
        const rate = target.body.angvel();
        spin = Math.max(spin, Math.abs(rate.y));
        rollPitch = Math.max(rollPitch, Math.hypot(rate.x, rate.z));
      }
      const dx = target.body.translation().x;
      const result = { mass: target.body.mass(), approachKmh, impulse: target.impactImpulse, dx, spin, rollPitch };
      assert.ok(result.approachKmh > 45 && result.approachKmh <= 51, JSON.stringify(result));
      assert.ok(result.impulse > 100 && dx > 0.12 && spin > 0.04 && rollPitch > 0.035, JSON.stringify(result));
      results.push(result);
    } finally { world.dispose(); }
  }
  assert.ok(results[1].mass > results[0].mass * 7 && results[1].dx < results[0].dx, JSON.stringify(results));
  t.diagnostic(JSON.stringify(results));
});

test('isolated contact conserves spatial momentum and taking a route preserves state', t => {
  const world = new RigidWorld();
  try {
    world.world.gravity = { x: 0, y: 0, z: 0 };
    const driver = world.addVehicle('first', { x: -3.7, y: 1.6, z: 0.74, yaw: Math.PI / 2 });
    const target = world.addVehicle('second', { x: 0, y: 1.3, z: 0, yaw: 0 });
    const vehicles = [driver, target];
    for (const { body } of vehicles) { body.setLinearDamping(0); body.setAngularDamping(0); }
    steps(world, 0.05);
    assert.ok(driver.body.mass() > 1000 && target.body.mass() > 1000);
    driver.body.setLinvel({ x: 50 / 3.6, y: -0.24, z: 0.18 }, true);
    const add = (a: Vector3, b: Vector3) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
    const cross = (a: Vector3, b: Vector3) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
    const error = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / Math.max(1, vectorLength(a));
    const inverse = (q: Quaternion) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
    const momentum = (car: RigidVehicle) => {
      const body = car.body;
      const v = body.linvel(), spin = body.angvel(), inertia = body.principalInertia(), q = body.rotation(), mass = body.mass();
      const principal = body.principalInertiaLocalFrame();
      const local = rotate(inverse(principal), rotate(inverse(q), spin));
      const localAngular = { x: inertia.x * local.x, y: inertia.y * local.y, z: inertia.z * local.z };
      const linear = { x: mass * v.x, y: mass * v.y, z: mass * v.z };
      return { linear, angular: add(rotate(q, rotate(principal, localAngular)), cross(body.worldCom(), linear)) };
    };
    const total = () => {
      const a = momentum(driver), b = momentum(target);
      return { linear: add(a.linear, b.linear), angular: add(a.angular, b.angular) };
    };
    const before = total();
    for (let i = 0; i < 80; i++) world.step();
    const after = total();
    const linearError = error(before.linear, after.linear), angularError = error(before.angular, after.angular);
    assert.ok(target.impactImpulse > 100 && Math.abs(target.body.linvel().y) > 0.07);
    assert.ok(linearError < 0.012 && angularError < 0.07, JSON.stringify({ linearError, angularError, before, after }));
    const moved = rigidPose(target.body);
    world.setRoute(target, [{ x: 25, z: 8 }, { x: 0, z: 20 }]);
    assert.deepEqual(rigidPose(target.body), moved);
    t.diagnostic(JSON.stringify({ linearError, angularError, targetYVelocity: moved.velocity.y, targetSpin: moved.spin }));
  } finally { world.dispose(); }
});

test('the ramp lifts a driven car clear of all wheels before it lands and settles', t => {
  const { physics, car, bus } = createRigidYard('ramp');
  try {
    steps(physics, 0.65);
    assert.equal(bus.body.mass(), rigidBus.mass, 'use the heavy body in the playable yard');
    car.input = power;
    let air = 0, peak = 0, peakPitch = 0;
    for (let tick = 0; tick < 965; tick++) {
      physics.step();
      const frame = rigidVehicleFrame(car);
      const supporting = frame.wheels.filter(wheel => wheel.planted).length;
      if (supporting === 0 && frame.position.y > 0.8) air += rigidStep;
      peak = Math.max(peak, frame.position.y);
      peakPitch = Math.max(peakPitch, Math.abs(rotate(frame.rotation, { x: 0, y: 0, z: 1 }).y));
      if (air > 0.10 && supporting === 4 && frame.position.z > 6) car.input = stop;
    }
    steps(physics, 2);
    const landed = rigidVehicleFrame(car);
    assert.ok(peak > 1.55 && air > 0.10 && peakPitch > 0.09, JSON.stringify({ peak, air, peakPitch }));
    assert.equal(landed.wheels.filter(wheel => wheel.planted).length, 4);
    assert.ok(vectorLength(landed.velocity) < 0.30 && landed.upright > 0.98, JSON.stringify(landed));
    t.diagnostic(JSON.stringify({ airborneSeconds: air, peakBodyHeightM: peak, peakPitch, settled: landed.position }));
  } finally { physics.dispose(); }
});

test('a one-sided bank changes wheel support and the unlocked chassis can complete a rollover', t => {
  const { physics, car } = createRigidYard('bank');
  try {
    steps(physics, 0.6);
    car.input = power;
    let twoWheels = 0, smallestUp = 1, peakRollRate = 0;
    for (let tick = 0; tick < 1150; tick++) {
      physics.step();
      const frame = rigidVehicleFrame(car);
      if (frame.wheels.filter(wheel => wheel.planted).length === 2) twoWheels += rigidStep;
      smallestUp = Math.min(smallestUp, frame.upright);
      peakRollRate = Math.max(peakRollRate, Math.abs(frame.spin.z));
      if (smallestUp < -0.20) car.input = stop;
    }
    assert.ok(twoWheels > 0.045 && smallestUp < -0.10 && peakRollRate > 0.5,
      JSON.stringify({ twoWheels, smallestUp, peakRollRate }));
    t.diagnostic(JSON.stringify({ secondsOnTwoWheels: twoWheels, smallestUp, peakRollRate }));
  } finally { physics.dispose(); }
});

test('a physical pedestrian changes position and rotates on contact then rises without a transform reset', t => {
  const world = testRoad();
  try {
    const walker = world.addPedestrian('walker', { x: 0, y: 0, z: 0.75, yaw: 0 });
    const car = world.addVehicle('driver', { x: -4.2, y: 0, z: 0, yaw: Math.PI / 2 });
    steps(world, 0.6);
    car.body.setLinvel({ x: 7.5, y: 0, z: 0 }, true);
    let fell = false, rose = false, mostTilt = 1, fastestSpin = 0;
    for (let i = 0; i < 2160; i++) {
      world.step();
      const pose = rigidPose(walker.body);
      if (walker.mode === 'falling') { fell = true; car.input = stop; }
      if (walker.mode === 'rising') rose = true;
      mostTilt = Math.min(mostTilt, pose.upright);
      fastestSpin = Math.max(fastestSpin, vectorLength(pose.spin));
      if (rose && walker.mode === 'standing' && pose.upright > 0.98) break;
    }
    const final = rigidPose(walker.body);
    const shift = Math.hypot(final.position.x, final.position.z - 0.75);
    assert.ok(fell && rose && mostTilt < 0.78 && fastestSpin > 0.5 && shift > 0.5,
      JSON.stringify({ fell, rose, mostTilt, fastestSpin, shift, final, mode: walker.mode, impulse: walker.impactImpulse }));
    assert.equal(walker.mode, 'standing');
    t.diagnostic(JSON.stringify({ impulse: walker.impactImpulse, shiftM: shift, lowestUp: mostTilt, peakSpin: fastestSpin }));
  } finally { world.dispose(); }
});
