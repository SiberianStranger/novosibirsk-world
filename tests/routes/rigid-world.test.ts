import { readFileSync } from 'node:fs';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { StreetMap } from '../../packages/world/area';
import { landmarkWorld, memorialPlacement, memorialPedestals, memorialApron, memorialDais } from '../../packages/world/street-levels';
import { createCitySession } from '../../packages/simulation/city-session';
import { spawnWalker } from '../../packages/simulation/walk';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { humanJointMeasurements, ragdollDirections } from '../../packages/simulation/human-ragdoll.ts';
import { createRigidYard } from '../../packages/simulation/rigid-yard.ts';
import { createChaseCamera } from '../../packages/render/chase-camera.ts';
import { createDrivableCar } from '../../packages/render/drivable-car.ts';
import { createStreetTraffic } from '../../packages/render/street-props';
import { createDriving, type DrivingFrame } from '../../packages/simulation/driving.ts';
import { advanceBailout, type BailoutPose } from '../../packages/simulation/bailout';
import { RigidWorld, initRigidPhysics, rigidBus, rigidPose, rigidSedan, rigidVazProfiles, rigidSpeed, rigidStep, rigidVehicleFrame, rotate,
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

test('parked tyres hold under rear and side pedestrian force for 120 s and yield to a moving car', t => {
  for (const side of [false, true]) {
    const world = testRoad();
    try {
      const car = world.addVehicle('parked', { x: 0, y: 0, z: 0, yaw: 0 }, rigidVazProfiles[side ? 1 : 0]);
      car.parkingBrake = true;
      steps(world, 3);
      const before = car.body.translation();
      const walker = world.addPedestrian('walker', { x: side ? -2 : 0, y: 0, z: side ? 0 : -3, yaw: 0 });
      walker.target = side ? { x: 2, y: 0, z: 0 } : { x: 0, y: 0, z: 2 };
      steps(world, 120);
      const after = car.body.translation();
      const drift = Math.hypot(after.x - before.x, after.z - before.z);
      t.diagnostic(`${side ? 'side' : 'rear'} push: ${drift.toFixed(4)} m`);
      assert.ok(drift < .06);
      assert.equal(rigidVehicleFrame(car).wheels.filter(wheel => wheel.planted).length, 4);
      world.remove(walker);
      const roof = car.body.translation();
      const standing = world.addPedestrian('standing', { ...roof, y: roof.y + car.profile.height - car.profile.centerHeight, yaw: 0 });
      steps(world, 12);
      const loaded = car.body.translation();
      assert.ok(Math.hypot(loaded.x - roof.x, loaded.z - roof.z) < .03);
      assert.ok(standing.body.translation().y - loaded.y > 1, 'the roof physically carries the standing pedestrian');
      world.remove(standing);
      const moving = world.addVehicle('impact', { x: 0, y: 0, z: -14, yaw: 0 }, rigidVazProfiles[2]);
      moving.body.setLinvel({ x: 0, y: 0, z: 8 }, true);
      steps(world, 2);
      assert.ok(car.body.translation().z - after.z > .20, 'the parked body moves under a substantially larger impulse');
    } finally { world.dispose(); }
  }
});

test('parked vehicles stay on dry positive and negative 20 percent grades after settling', t => {
  for (const grade of [-.20, .20]) {
    const world = new RigidWorld(), angle = Math.atan(grade);
    try {
      world.addGround({ center: { x: 0, y: -.5, z: 0 }, size: { x: 140, y: 1, z: 280 },
        rotation: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) } });
      const car = world.addVehicle('parked', { x: 0, y: 0, z: 0, yaw: 0 }, rigidVazProfiles[2]);
      car.parkingBrake = true;
      steps(world, 5);
      const settled = car.body.translation();
      steps(world, 115);
      const end = car.body.translation();
      t.diagnostic(`grade ${grade}, initial settle ${settled.z.toFixed(4)} m, drift ${(end.z - settled.z).toFixed(4)} m`);
      assert.ok(Math.hypot(end.x - settled.x, end.z - settled.z) < .035);
      assert.equal(rigidVehicleFrame(car).wheels.filter(wheel => wheel.planted).length, 4);
    } finally { world.dispose(); }
  }
});

test('moving exit preserves native chassis motion and transfers momentum at 30, 80, 120 and 200 km/h', t => {
  for (const kmh of [30, 80, 120, 200]) {
    const world = testRoad();
    try {
      const native = world.addVehicle('exit', { x: 0, y: 0, z: 0, yaw: 0 }, rigidVazProfiles[0]);
      const car = createDriving({ vehicle: { x: 0, z: 0, yaw: 0, model: 0, vehicleId: 'exit' }, isBlocked: () => false,
        exitClear: (_id, landing, door) => world.clearVehicleExit(native,
          { ...landing, y: landing.feet ?? 0 }, { ...door, y: door.feet ?? 0 }, landing.feet !== undefined),
        exitVelocity: (_id, seat) => {
          const position = native.body.translation();
          return native.body.velocityAtPoint({ x: position.x + seat.x, y: position.y + seat.y, z: position.z + seat.z });
        },
      });
      steps(world, .5);
      assert.ok(car.enter({ x: -1.55, z: 0 }));
      native.body.setLinvel({ x: .3, y: 0, z: kmh / 3.6 }, true);
      native.body.setAngvel({ x: 0, y: .32, z: 0 }, true);
      const frame = rigidVehicleFrame(native);
      car.observe({ ...frame, yaw: 0, speed: kmh / 3.6, lateralSpeed: .3, impact: 0, impactRecovery: 0, id: 'exit', steering: 0 }, rigidStep);
      const departure = car.exit();
      assert.ok(departure?.bailout, JSON.stringify(departure));
      assert.equal(departure.side, -1);
      assert.ok(Math.abs(departure.velocityZ - (kmh / 3.6 + .32 * .38)) < .0001);
      const massCenter = native.body.worldCom();
      assert.ok(Math.abs(departure.velocityX - (.3 + .32 * (frame.position.z + .26 - massCenter.z) - 1.25)) < .0001);
      assert.equal(departure.angularVelocity.y, frame.spin.y);
      assert.deepEqual(native.body.linvel(), frame.velocity);
      assert.equal(car.snapshot().occupied, false);
      assert.equal(car.snapshot().coasting, true);
      assert.equal(car.snapshot().rigid!.velocity.z, frame.velocity.z);
      t.diagnostic(`${kmh} km/h → ${departure.velocityZ.toFixed(4)} m/s longitudinal`);
    } finally { world.dispose(); }
  }
});

test('debug turbo accelerates to about 200 km/h without changing the normal forward limiter', t => {
  for (const turbo of [false, true]) {
    const world = new RigidWorld();
    try {
      world.addGround({ center: { x: 0, y: -.5, z: 1950 }, size: { x: 40, y: 1, z: 4100 } });
      const car = world.addVehicle('turbo', { x: 0, y: 0, z: 0, yaw: 0 }, rigidVazProfiles[0]);
      world.setVehicleDriver(car, true);
      const driving = createDriving({ vehicle: { x: 0, z: 0, yaw: 0, model: 0, vehicleId: 'turbo' }, isBlocked: () => false });
      assert.ok(driving.enter({ x: -1.55, z: 0 }));
      const controls = { ...power, turbo };
      car.input = controls;
      for (let i = 0; i < 64 / rigidStep; i++) {
        car.propulsion = driving.driveForce(controls, rigidStep);
        world.step();
        const frame = rigidVehicleFrame(car);
        driving.observe({ ...frame, yaw: 0, speed: rigidSpeed(car), lateralSpeed: frame.velocity.x,
          impact: 0, impactRecovery: 0, id: 'turbo', steering: 0 }, rigidStep);
      }
      const kmh = rigidSpeed(car) * 3.6;
      t.diagnostic(`${turbo ? 'turbo' : 'ordinary'}: ${kmh.toFixed(3)} km/h`);
      assert.ok(turbo ? kmh >= 193 && kmh <= 201 : kmh > 115 && kmh < 151);
      assert.ok(rigidPose(car.body).upright > .985);
    } finally { world.dispose(); }
  }
});

test('the three production VAZ profiles clear a flat collider seam and a small one-wheel bump', t => {
  for (const profile of rigidVazProfiles) {
    for (const kmh of [30, 80, 120]) {
      const world = new RigidWorld();
      try {
        const slab = new Float32Array([-12, 0, 0, -12, 0, 120, 12, 0, 120, 12, 0, 0]);
        const triangles = new Uint32Array([0, 1, 2, 0, 2, 3]);
        world.addTerrain(slab, triangles, { x: 0, y: 0, z: -112 });
        world.addTerrain(slab, triangles, { x: 0, y: 0, z: 8 });
        world.addGround({ center: { x: profile.track / 2, y: .030, z: 17 },
          size: { x: .50, y: .06, z: .75 } });
        const car = world.addVehicle('bump', { x: 0, y: 0, z: 0, yaw: 0 }, profile);
        world.setVehicleDriver(car, true);
        steps(world, .7);
        car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true);
        let minimumUpright = 1, largestLoad = 0, chassisImpulse = 0;
        for (let i = 0; i < 700 && car.body.translation().z < 34; i++) {
          world.step();
          const frame = rigidVehicleFrame(car);
          minimumUpright = Math.min(minimumUpright, frame.upright);
          largestLoad = Math.max(largestLoad, ...frame.wheels.map(wheel => wheel.load));
          chassisImpulse = Math.max(chassisImpulse, car.contactImpulse);
        }
        const after = rigidVehicleFrame(car);
        t.diagnostic(JSON.stringify({ model: profile.model, kmh, minimumUpright, largestLoad, chassisImpulse,
          recovered: after.wheels.filter(wheel => wheel.planted).length }));
        assert.ok(after.position.z >= 34);
        assert.ok(minimumUpright > .94);
        assert.ok(after.wheels.every(wheel => wheel.planted));
      } finally { world.dispose(); }
    }
  }
});

test('every starter wheel has visible finite mesh geometry before and after the first suspension solve', () => {
  const world = testRoad();
  try {
    const car = world.addVehicle('driver', { x: 0, y: 0, z: 0, yaw: 0 });
    const model = createDrivableCar();
    const axles = model.root.children.filter(object => object.name.endsWith('wheel'));
    assert.equal(axles.length, 4);
    for (const seconds of [0, 0.2, 0.8]) {
      steps(world, seconds);
      const frame = rigidVehicleFrame(car);
      model.updateRigid(frame);
      model.root.updateMatrixWorld(true);
      for (const [index, pivot] of axles.entries()) {
        const wheel = frame.wheels[index];
        assert.ok(pivot.visible && pivot.children[0].children.some(object => 'geometry' in object));
        assert.ok(pivot.matrixWorld.elements.every(Number.isFinite));
        assert.ok(Math.abs(Math.abs(wheel.x) - car.profile.track / 2) < .001 && Math.abs(wheel.z) > 1.10 && wheel.y < -0.08 && wheel.y > -0.55);
      }
      if (seconds > 0) assert.equal(frame.wheels.filter(wheel => wheel.planted).length, 4);
    }
  } finally { world.dispose(); }
});

test('regular jumps against a wall stay upright and settle, while walking stairs does not produce a jump', t => {
  const world = testRoad();
  try {
    world.addGround({ center: { x: 0, y: 1.5, z: 4.6 }, size: { x: 4, y: 3, z: 0.4 } });
    world.addGround({ center: { x: 3, y: 0.076, z: 2.5 }, size: { x: 2, y: 0.152, z: 3 } });
    world.addGround({ center: { x: 3, y: 0.153, z: 3.5 }, size: { x: 2, y: 0.306, z: 2 } });
    const runner = world.addPedestrian('runner', { x: 0, y: 0, z: 2, yaw: 0 });
    const stair = world.addPedestrian('stair', { x: 3, y: 0, z: 0, yaw: 0 });
    steps(world, 0.3);
    runner.target = { x: 0, y: 0, z: 7.4 };
    stair.target = { x: 0, y: 0, z: 1.6 };
    assert.ok(world.jumpPedestrian(runner, 1.06));
    let highestY = 0, highestStep = 0;
    for (let i = 0; i < 360; i++) {
      world.step();
      const pose = rigidPose(runner.body), stairPose = rigidPose(stair.body);
      highestY = Math.max(highestY, pose.position.y);
      highestStep = Math.max(highestStep, stairPose.position.y);
      assert.ok(pose.upright > 0.9999 && vectorLength(pose.spin) < 0.001);
      assert.equal(runner.mode, 'standing');
      assert.equal(stair.airborne, false);
      if (stairPose.position.z > 3.4) stair.target = { x: 0, y: 0, z: 0 };
    }
    assert.ok(highestY > 1.72 && runner.grounded && !runner.airborne);
    assert.ok(highestStep > 1.07 && stair.grounded, JSON.stringify(rigidPose(stair.body)));
    assert.ok(runner.body.translation().z < 4.42, 'the capsule cannot tunnel through the wall');
    t.diagnostic(JSON.stringify({ highestY, highestStep, wallStop: runner.body.translation().z }));
  } finally { world.dispose(); }
});

test('reverse camera ignores a parking correction and changes heading smoothly after steady backing', () => {
  const chase = createChaseCamera(), pose = { x: 0, z: 0, cameraYaw: 0, cameraPitch: 0, cameraDistance: 4.25 };
  const shot = (speed: number, frames: number) => {
    const driving = { occupied: true, speed, yaw: 0, telemetry: { gear: speed > 0 ? 1 : -1, bodyHeave: 0 } } as DrivingFrame;
    let result: ReturnType<typeof chase.step> | undefined;
    for (let i = 0; i < frames; i++) result = chase.step({ pose, elevation: 0, airborne: 0, driving }, 1 / 60, () => true);
    return result!;
  };
  assert.ok(shot(-0.6, 160).eye[2] < -6.5);
  assert.ok(shot(-2.0, 10).eye[2] < -6.5);
  assert.ok(shot(0, 10).eye[2] < -6.5);
  const before = shot(-2.0, 21).eye;
  const first = shot(-2.0, 1).eye;
  assert.ok(Math.hypot(first[0] - before[0], first[2] - before[2]) < 0.3);
  assert.ok(shot(-2.0, 100).eye[2] > 6);
  assert.ok(shot(0, 16).eye[2] > 6);
  assert.ok(shot(2, 140).eye[2] < -6);
});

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
    let kneeFlex = 0, elbowFlex = 0, ragdollFrames = 0, peakDrift = 0, peakOvershoot = 0;
    let kneeMin = Infinity, kneeMax = -Infinity, worst = '';
    let fell = false, rose = false, mostTilt = 1, fastestSpin = 0, began = 0, recovered = Infinity;
    for (let i = 0; i < 2160; i++) {
      world.step();
      const pose = rigidPose(walker.body);
      if (walker.ragdoll) {
        const rig = walker.ragdoll, arms = ragdollDirections(rig);
        const angle = (a: Vector3, b: Vector3) => Math.acos(Math.min(1,Math.max(-1,
          (a.x*b.x+a.y*b.y+a.z*b.z) / (vectorLength(a)*vectorLength(b)))));
        kneeFlex = Math.max(kneeFlex,angle(arms.thighL,arms.shinL),angle(arms.thighR,arms.shinR));
        elbowFlex = Math.max(elbowFlex,angle(arms.armL,arms.forearmL),angle(arms.armR,arms.forearmR));
        for (const joint of humanJointMeasurements(rig)) {
          peakDrift = Math.max(peakDrift, joint.drift);
          for (let axis = 0; axis < 3; axis++) {
            const overshoot = Math.max(joint.limits[axis][0] - joint.angles[axis], joint.angles[axis] - joint.limits[axis][1]);
            if (overshoot > peakOvershoot) {
              peakOvershoot = overshoot;
              worst = `${joint.name}:${axis}:${joint.angles[axis].toFixed(3)}:${walker.mode}`;
            }
          }
          if (joint.name === 'shinL') {
            kneeMin = Math.min(kneeMin, joint.angles[0]);
            kneeMax = Math.max(kneeMax, joint.angles[0]);
          }
        }
        if (!ragdollFrames++) {
          assert.equal(rig.capsule.isEnabled(),false);
          assert.equal(rig.bodies.size,13);
          assert.equal(rig.frames.length,0);
          assert.equal(world.world.impulseJoints.len(),12);
          assert.ok(Math.abs([...rig.bodies.values(),...rig.frames].reduce((mass,b) => mass+b.mass(),0) - 78) < .01);
        }
      }
      if (walker.mode === 'falling') { if (!fell) began = i; fell = true; car.input = stop; }
      if (walker.mode === 'rising') rose = true;
      mostTilt = Math.min(mostTilt, pose.upright);
      fastestSpin = Math.max(fastestSpin, vectorLength(pose.spin));
      if (rose && walker.mode === 'standing' && pose.upright > 0.98) { recovered = (i - began) * rigidStep; break; }
    }
    const final = rigidPose(walker.body);
    const shift = Math.hypot(final.position.x, final.position.z - 0.75);
    assert.ok(fell && rose && mostTilt < 0.78 && fastestSpin > 0.5 && shift > 0.5,
      JSON.stringify({ fell, rose, mostTilt, fastestSpin, shift, final, mode: walker.mode, impulse: walker.impactImpulse }));
    assert.ok(kneeFlex > .35 && elbowFlex > .35 && ragdollFrames > 60,
      JSON.stringify({ kneeFlex, kneeMin, kneeMax, elbowFlex, ragdollFrames, peakDrift, peakOvershoot, worst }));
    assert.ok(peakDrift < .05 && peakOvershoot < .23, JSON.stringify({ peakDrift, peakOvershoot, worst }));
    assert.equal(world.world.impulseJoints.len(),0);
    assert.ok(walker.body.isEnabled() && walker.body.numColliders() === 1);
    assert.equal(walker.mode, 'standing');
    assert.ok(recovered < 4.8 && fastestSpin < 9.5, JSON.stringify({ recovered, fastestSpin }));
    t.diagnostic(JSON.stringify({ impulse: walker.impactImpulse, shiftM: shift, lowestUp: mostTilt, peakSpin: fastestSpin,
      kneeFlex, kneeMin, kneeMax, elbowFlex, ragdollFrames, recovered, peakDrift, peakOvershoot, worst }));
  } finally { world.dispose(); }
});

for (const arriving of [false, true]) test(`the ragdoll escapes the gap between two native sedans (arriving: ${arriving})`, t => {
  const world = testRoad();
  try {
    const left = world.addVehicle('left', { x: -1.02, y: 0, z: 0, yaw: 0 });
    const right = world.addVehicle('right', { x: 1.02, y: 0, z: arriving ? 1.25 : .45, yaw: 0 });
    left.input = right.input = stop;
    steps(world,.35);
    const rightStart = right.body.translation().z;
    if (arriving) {
      right.input = zeroDrive;
      right.body.setLinvel({ x:0,y:0,z:-2.1 },true);
    }
    const walker = world.addPedestrian('caught', { x: 0, y: .36, z: 0, yaw: 0 });
    const capsule = walker.body;
    walker.body.lockRotations(false,true);
    walker.body.setAngvel({ x: 3, y: 0, z: 1.4 },true);
    walker.mode = 'falling';
    let caught = 0, greatestStep = 0, elapsed = 0, visited = '';
    let crawlFrames = 0, crawlOvershoot = 0, crawlDrift = 0, standStep = 0;
    let previous = walker.body.translation();
    let priorMode = walker.mode as string;
    for (let i = 0; i < (arriving ? 18 : 12) / rigidStep; i++) {
      if (arriving && (i === 48 || rightStart - right.body.translation().z > .80)) right.input = stop;
      world.step();
      const position = walker.body.translation();
      greatestStep = Math.max(greatestStep, Math.hypot(position.x-previous.x,position.z-previous.z));
      if (walker.mode === 'standing') standStep = Math.hypot(position.x-previous.x,position.y-previous.y,position.z-previous.z);
      previous = position;
      if (walker.ragdoll && walker.escape && walker.mode === 'falling') {
        crawlFrames++;
        for (const joint of humanJointMeasurements(walker.ragdoll)) {
          crawlDrift = Math.max(crawlDrift,joint.drift);
          joint.angles.forEach((value,axis) => {
            crawlOvershoot = Math.max(crawlOvershoot,joint.limits[axis][0]-value,value-joint.limits[axis][1]);
          });
        }
      }
      if (walker.ragdoll && Math.abs(position.x) < .31 && Math.abs(position.z) < 1.5) {
        assert.equal(capsule.isEnabled(),false);
        caught++;
      }
      if (i % 120 === 0 || walker.mode !== priorMode) visited += `${(i / 120).toFixed(2)}:${walker.mode}:${position.x.toFixed(2)},${position.y.toFixed(2)},${position.z.toFixed(2)}:${walker.quiet.toFixed(2)}/${walker.interruptedRise ?? 0}${walker.escape ? '*' : ''} `;
      priorMode = walker.mode;
      if (walker.mode === 'standing') { elapsed = (i+1) * rigidStep; break; }
    }
    assert.ok(caught > 30 && elapsed > 1.5 && greatestStep < .16, JSON.stringify({ caught,elapsed,greatestStep,visited }));
    assert.ok(Math.abs(previous.z) > 1.8 || Math.abs(previous.x) > 1.9);
    const approached = rightStart - right.body.translation().z;
    if (arriving) assert.ok(approached > .5, `second sedan moved only ${approached} m`);
    const phase = { crawlFrames,crawlOvershoot,crawlDrift,standStep };
    t.diagnostic(JSON.stringify({ arriving, approached, caught, elapsed, greatestStep, ...phase, visited }));
    assert.ok(crawlFrames > 100 && crawlOvershoot < .32 && crawlDrift < .035 && standStep < .12,JSON.stringify(phase));
  } finally { world.dispose(); }
});

test('Mirrored freefall commands accelerate opposite ways while road release retains horizontal momentum', () => {
  const world = testRoad();
  try {
    const east = world.addPedestrian('east', { x: 12, y: 70, z: 0, yaw: 0 });
    const west = world.addPedestrian('west', { x: -12, y: 70, z: 0, yaw: 0 });
    const road = world.addPedestrian('road', { x: 0, y: 70, z: 0, yaw: 0 });
    const original: BailoutPose = { source:'aircraft', age:.3, side:-1 };
    east.flightPose = west.flightPose = original;
    road.flightPose = { ...original, source:'road' };
    for (const person of [east,west,road]) person.body.setLinvel({ x: 0, y: -19, z: person === road ? 55.5 : 0 },true);
    for (let tick=0; tick<120; tick++) {
      east.flightPose = advanceBailout(east.flightPose!, rigidStep, 1, -1);
      west.flightPose = advanceBailout(west.flightPose!, rigidStep, -1, 1);
      road.flightPose = advanceBailout(road.flightPose!, rigidStep, 1, 1);
      world.step();
    }
    const first = east.body.linvel(), second = west.body.linvel();
    assert.ok(first.x > 1.7 && second.x < -1.7 && first.z > 1.5 && second.z < -1.5);
    assert.ok(Math.abs(first.x + second.x) < 1e-3 && Math.abs(first.z + second.z) < 1e-3);
    assert.ok(road.body.linvel().z > 53 && road.flightPose!.bank === 0);
  } finally { world.dispose(); }
});

test('nearby NPC impacts promote at most four known street identities and release their bodies', t => {
  const map = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8')));
  const city = new CityRigidPhysics(map,()=>true,undefined,()=> 'asphalt');
  try {
    city.begin({x:0,z:0});
    const y = map.elevation(0,0);
    city.engine.addGround({ center:{ x:0,y:y-.4,z:0 },size:{ x:50,y:.8,z:50 } });
    city.drive('npc-impact-car',{ x:-4.2,z:0,yaw:Math.PI/2,speed:7.5 },zeroDrive);
    const candidates = Array.from({length:8}, (_,index) => ({ id:`person/${index}`, x:.3 + index * .40, y,z:.64, yaw:0,speed:0 }));
    let peak = 0, fallen: string | undefined, recovered = false;
    for (let tick=0;tick<1200;tick++) {
      const pos = city.frame('npc-impact-car');
      if (pos) city.drive('npc-impact-car',{ x:pos.position.x,z:pos.position.z,yaw:pos.yaw,speed:pos.speed },fallen ? stop : zeroDrive);
      city.registerStreetCharacters(candidates,rigidStep);
      city.step(rigidStep);
      const frames = city.streetCharacterFrames();
      peak = Math.max(peak,frames.size);
      assert.ok(frames.size <= 4 && [...frames.keys()].every(id => candidates.some(candidate => candidate.id === id)));
      for (const [id, frame] of frames) {
        const candidate = candidates.find(candidate => candidate.id === id)!;
        Object.assign(candidate,{ x:frame.x,z:frame.z,y:frame.fall ? y : frame.y,yaw:frame.yaw });
        if (frame.fall) fallen ??= id;
        else if (id === fallen) recovered = true;
      }
      if (recovered && !frames.has(fallen!)) break;
    }
    assert.ok(peak === 4 && fallen && recovered && !city.streetCharacterFrames().has(fallen), JSON.stringify({peak,fallen,recovered}));
    assert.equal(city.engine.pedestrians.filter(person => person.id === fallen).length,0);
    t.diagnostic(JSON.stringify({ peak, fallen, recovered }));
  } finally { city.engine.dispose(); }
});

test('articulated road release retains bounded anchors at four wall-impact speeds', t => {
  const results = [];
  for (const kmh of [30,80,120,200]) {
    const world = testRoad();
    try {
      world.addGround({ center:{ x:0,y:1.7,z:4.8 },size:{ x:10,y:3.4,z:.36 } });
      const person = world.addPedestrian(`wall/${kmh}`, { x:0,y:.65,z:0,yaw:0 });
      person.mode = 'falling';
      person.bailoutSeed = { source:'road', side:-1, age:.28 };
      person.body.setLinvel({ x:0,y:-.4,z:kmh / 3.6 },true);
      let peakDrift = 0, maxForward = 0, peakImpact = 0, peakOvershoot = 0, worst = '';
      let excursion = 0, longestExcursion = 0, lumbarPitchOvershoot = 0, lumbarTwistOvershoot = 0, lumbarTwist = 0;
      for (let tick=0;tick<720;tick++) {
        world.step();
        const { z } = person.body.translation();
        maxForward = Math.max(maxForward,z);
        peakImpact = Math.max(peakImpact,person.contactImpulse);
        if (!person.ragdoll) continue;
        let frameOvershoot = 0;
        for (const joint of humanJointMeasurements(person.ragdoll)) {
          peakDrift = Math.max(peakDrift,joint.drift);
          joint.angles.forEach((value,axis) => {
            assert.ok(Number.isFinite(value));
            const overshoot = Math.max(joint.limits[axis][0] - value,value - joint.limits[axis][1]);
            frameOvershoot = Math.max(frameOvershoot,overshoot);
            if (joint.name === 'torso' && axis === 0) lumbarPitchOvershoot = Math.max(lumbarPitchOvershoot,overshoot);
            if (joint.name === 'torso' && axis === 1 && overshoot > lumbarTwistOvershoot) {
              lumbarTwistOvershoot = overshoot;
              lumbarTwist = value;
            }
            if (overshoot > peakOvershoot) {
              peakOvershoot = overshoot;
              worst = `${joint.name}/${axis}:${person.mode}:${tick}:${value.toFixed(3)}`;
            }
          });
        }
        excursion = frameOvershoot > .24 ? excursion + 1 : 0;
        longestExcursion = Math.max(longestExcursion,excursion);
      }
      const result = { kmh, maxForward, peakImpact, peakDrift, peakOvershoot, lumbarPitchOvershoot, lumbarTwist,
        lumbarTwistLimit: Math.PI * 22 / 180, lumbarTwistOvershoot, longestExcursion, worst,
        mode: person.mode };
      t.diagnostic(JSON.stringify(result));
      results.push(result);
    } finally { world.dispose(); }
  }
  assert.deepEqual(results.filter(({kmh,peakImpact,maxForward,peakDrift,peakOvershoot,lumbarPitchOvershoot,lumbarTwistOvershoot,longestExcursion,mode}) =>
    !(peakImpact > 150 && maxForward < 4.64 && maxForward > 2.5 && peakDrift < .065 &&
      peakOvershoot < (kmh === 200 ? .43 : .27) && lumbarPitchOvershoot < .16 &&
      lumbarTwistOvershoot < .15 && longestExcursion <= (kmh === 200 ? 12 : 3) && mode === 'standing')),[]);
});
test('native vehicle contacts respond to speed, direction and a moving recipient', t => {
  for (const kmh of [20,50,75]) for (const angle of [45,90]) for (const moving of [false,true]) {
    const world = testRoad();
    try {
      const heading = angle*Math.PI/180, dx = Math.sin(heading), dz = Math.cos(heading);
      const other = world.addVehicle('recipient',{x:0,y:0,z:0,yaw:0});
      const driver = world.addVehicle('driver',{x:-4.5*dx,y:0,z:.7-4.5*dz,yaw:heading});
      steps(world,.35);
      if (moving) {
        other.body.setLinvel({x:0,y:0,z:2},true);
        world.setRoute(other,[{x:0,z:50}],2);
      }
      driver.body.setLinvel({x:dx*kmh/3.6,y:0,z:dz*kmh/3.6},true);
      let lowestUp = 1, peakSpeed = 0;
      for (let i=0;i<150;i++) {
        world.step();
        lowestUp = Math.min(lowestUp,rigidPose(other.body).upright);
        peakSpeed = Math.max(peakSpeed,other.body.linvel().x);
      }
      assert.ok(other.impactImpulse > 150 && peakSpeed > .4);
      if (kmh === 20) assert.ok(lowestUp > .8);
      t.diagnostic(JSON.stringify({kmh,angle,moving,peakSpeed,lowestUp,impulse:other.impactImpulse}));
    } finally { world.dispose(); }
  }
});
test('a kerb catches the receiving sedan after a lateral bus strike', t => {
  const response = (kerb: boolean) => {
    const world = testRoad();
    try {
      if (kerb) world.addGround({ center: { x: 2.5, y: .09, z: 0 }, size: { x: .22, y: .18, z: 15 } });
      const car = world.addVehicle('parked', { x: 0, y: 0, z: 0, yaw: 0 });
      const bus = world.addVehicle('bus', { x: -8, y: 0, z: .05, yaw: Math.PI / 2 },rigidBus);
      steps(world,.375);
      bus.body.setLinvel({ x: 70/3.6, y: 0, z: 0 },true);
      let lowestUp = 1;
      for (let i = 0; i < 260; i++) {
        world.step();
        lowestUp = Math.min(lowestUp,rigidPose(car.body).upright);
      }
      return Math.acos(Math.max(-1,lowestUp))*180/Math.PI;
    } finally { world.dispose(); }
  };
  const flat = response(false), tripped = response(true);
  assert.ok(tripped > flat + 12 && flat < 15, JSON.stringify({flat,tripped}));
  t.diagnostic(JSON.stringify({flatDegrees:flat,kerbDegrees:tripped}));
});


test('normal input clears twelve memorial corners and climbs a reachable side plinth', () => {
  const map = new StreetMap(JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8')));
  const city = new CityRigidPhysics(map,()=>true,undefined,()=> 'asphalt');
  const {yaw} = memorialPlacement;
  const direction = (x:number,z:number) => ({x:x*Math.cos(yaw)+z*Math.sin(yaw),z:-x*Math.sin(yaw)+z*Math.cos(yaw),y:0});
  function spawn(x:number,z:number) {
    city.removePedestrian();
    const [wx,wz]=landmarkWorld(memorialPlacement,x,z), pose={x:wx,z:wz,yaw};
    city.begin(pose);
    const person=city.pedestrian(pose,direction(0,0),false);
    steps(city.engine,.25);
    return person;
  }
  try {
    // Follow both edges through each exposed apron corner and the four
    // outside corners of the dais.
    const dais = memorialDais;
    const ring = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,z])=>[dais.x+x*dais.width/2,dais.z+z*dais.depth/2]);
    for (const polygon of [memorialApron,ring]) for (let i=0;i<polygon.length;i++) {
      const current=polygon[i], prev=polygon[(i+polygon.length-1)%polygon.length],next=polygon[(i+1)%polygon.length];
      const unit=(a:number[],b:number[])=>{const x=b[0]-a[0],z=b[1]-a[1],l=Math.hypot(x,z);return [x/l,z/l];};
      const [wx,wz]=landmarkWorld(memorialPlacement,current[0],current[1]);
      // The last re-entrant apron corner is buried inside the central plinth.
      if (polygon === memorialApron && i === 7) {
        assert.ok(map.elevation(wx,wz)>3.5);
        continue;
      }
      const incoming=unit(prev,current),outgoing=unit(current,next);
      const corner=[current[0]+.42*(incoming[1]+outgoing[1]),current[1]-.42*(incoming[0]+outgoing[0])];
      const person=spawn(corner[0]-incoming[0],corner[1]-incoming[1]);
      for (const end of [corner,[corner[0]+outgoing[0],corner[1]+outgoing[1]]]) {
        const [x,z]=landmarkWorld(memorialPlacement,end[0],end[1]);
        let remaining=Infinity;
        for (let j=0;j<240 && remaining>.075;j++) {
          const foot=city.pedestrianFrame()!.foot,dx=x-foot.x,dz=z-foot.z;
          remaining=Math.hypot(dx,dz);
          const factor=1.52/Math.max(.12,remaining);
          person.target={x:factor*dx,y:0,z:factor*dz};city.engine.step();
        }
        assert.ok(remaining<.08,JSON.stringify({i,corner,remaining}));
      }
    }
    for (const box of memorialPedestals) for (const sx of [-1,1]) for (const sz of [-1,1]) {
      const person=spawn(box.x+sx*(box.width/2+.31),box.z+sz*(box.depth/2-.7));
      const start = person.body.translation();
      person.target=direction(-sx*.45,sz*2.1);
      steps(city.engine,.85);
      const end=person.body.translation();
      assert.ok(Math.hypot(end.x-start.x,end.z-start.z)>.95);
      person.target=direction(0,0);
      steps(city.engine,.35);
      assert.ok(person.grounded && !person.airborne,JSON.stringify({center:box.z,sx,sz}));
    }
    for (const side of [-1,1]) {
      const box=memorialPedestals[1], person=spawn(box.x+side*(box.width/2+.55),box.z-1.2);
      person.target=direction(-side*1.52,0);
      steps(city.engine,.23);
      assert.ok(city.engine.jumpPedestrian(person,1.06) && person.mantle);
      const start=city.pedestrianFrame()!.foot, top=person.mantle.edge.y;
      assert.ok(Math.abs(top-start.y-1.2)<.015);
      let previous=start, largestStep=0;
      for (let i=0;i<200;i++) {
        city.engine.step();
        const feet=city.pedestrianFrame()!.foot;
        largestStep=Math.max(largestStep,Math.hypot(feet.x-previous.x,feet.y-previous.y,feet.z-previous.z));
        previous=feet;
      }
      assert.ok(person.grounded && !person.mantle && largestStep < .042);
      assert.ok(map.walkingOpen(previous.x,previous.z,previous.y+.032,.248));
      assert.ok(Math.abs(previous.y-top)<.012 && Math.abs(previous.y-map.elevation(previous.x,previous.z))<.012);
    }
  } finally { city.engine.dispose(); }
});

test('a blocked landing rejects the grab and reversing releases an active mantle', () => {
  const world=testRoad();
  try {
    world.addGround({ center:{x:0,y:.65,z:1.5},size:{x:3,y:1.3,z:2} });
    const roof=world.addGround({ center:{x:0,y:2.15,z:1.1},size:{x:2,y:.2,z:1} });
    const pose={x:0,y:0,z:.17,yaw:0};
    let person=world.addPedestrian('walker',pose);
    steps(world,.3); person.target={x:0,y:0,z:1.5};
    assert.ok(world.jumpPedestrian(person,1.06) && !person.mantle && person.launched);
    world.remove(person); world.removeTerrain(roof);
    person=world.addPedestrian('walker',pose); steps(world,.3); person.target={x:0,y:0,z:1.5};
    assert.ok(world.jumpPedestrian(person,1.06) && person.mantle);
    steps(world,.33); person.target={x:0,y:0,z:-1.5}; world.step(); assert.equal(person.mantle,undefined);
    steps(world,1.2); assert.ok(person.grounded && person.body.translation().y<.85);
  } finally { world.dispose(); }
});


test('a forward key and one jump press climb the memorial through the city session', () => {
  const data=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const map=new StreetMap(data), actor=spawnWalker(map);
  const district={world:data,streetMap:map,update:()=>({center:'c0_-1'})} as Parameters<typeof createCitySession>[0];
  const {starterCar}=JSON.parse(readFileSync('apps/web/public/world/p2/manifest.json','utf8'));
  const network=JSON.parse(readFileSync('apps/web/public/world/p3/transit.json','utf8'));
  const native=new CityRigidPhysics(map,()=>true,undefined,()=> 'asphalt');
  const session=createCitySession(district,map,network,starterCar,[],()=>native);
  const box=memorialPedestals[1], [x,z]=landmarkWorld(memorialPlacement,box.x-box.width/2-.65,box.z-1.2);
  Object.assign(actor,{x,z,yaw:memorialPlacement.yaw+Math.PI/2,cameraYaw:memorialPlacement.yaw+Math.PI/2});
  const traffic={trafficStep(){},trafficObstacles:()=>[],reseatTraffic(){}};
  const tick=(forward:number,jump=false)=>session.tick(actor,{side:0,forward,turn:0,run:false,jump},zeroDrive,1/60,traffic);
  try {
    for(let i=0;i<20;i++)tick(0);
    for(let i=0;i<16;i++)tick(1);
    tick(1,true);
    assert.ok(native.pedestrianFrame()?.mantle);
    for(let i=0;i<115;i++)tick(i<50?1:0);
    const end=native.pedestrianFrame()!;
    assert.ok(end.grounded && !end.mantle && Math.abs(end.foot.y-1.83)<.015);
    assert.ok(Math.abs(actor.rigidFeet!-end.foot.y)<.001);
  } finally {native.engine.dispose();}
});
test('walking to a ledge before a standing jump and catching it during a running jump both work', () => {
  for (const running of [false,true]) {
    const world=testRoad();
    try {
      world.addGround({center:{x:0,y:.65,z:2},size:{x:4,y:1.3,z:2}});
      const walker=world.addPedestrian('walker',{x:0,y:0,z:running ? -.25 : .67,yaw:0});
      steps(world,.25);
      walker.target={x:0,y:0,z:running ? 3.3 : 0};
      if (running) walker.body.setLinvel(walker.target,true);
      assert.ok(world.jumpPedestrian(walker,1.06));
      if (running) assert.ok(!walker.mantle && walker.launched);
      let held=false;
      for(let i=0;i<265;i++) {world.step(); held ||= !!walker.mantle;}
      assert.ok(held && walker.grounded && Math.abs(walker.body.translation().y-2.12)<.06);
    } finally { world.dispose(); }
  }
});


function cityFixture(start?: {position:number[];headingDeg:number}, streamed?: Awaited<ReturnType<typeof loadStreamedSquare>>, nativeStreet = false) {
  const json=(file:string)=>JSON.parse(readFileSync('apps/web/public/world/'+file,'utf8'));
  const data=streamed?.world ?? json('lenin-square.json'), map=streamed?.streetMap ?? new StreetMap(data), actor=spawnWalker(map);
  const starter={...json('p2/manifest.json').starterCar,...start};
  const district=streamed ?? {world:data,streetMap:map,update:()=>({center:'c0_-1'})} as Parameters<typeof createCitySession>[0];
  const game=createCitySession(district,map,json('p3/transit.json'),starter,streamed?.runtimeRoads ?? [], ground =>
    nativeStreet ? new CityRigidPhysics(map, (x,z) => map.legacyCovered(x,z), undefined, ground.surfaceAt)
      : new CityRigidPhysics(map,()=>true,undefined,()=> 'asphalt'));
  const physics=game.physics!;
  const street = nativeStreet ? createStreetTraffic(data, (x,z,radius) => !map.ambientDrivingOpen(x,z,radius), physics).simulation : undefined;
  const traffic={trafficStep: street?.step ?? function () {}, trafficObstacles: street?.obstacles ?? (()=>[]),
    reseatTraffic: street?.reseat ?? function () {}, syncPhysicalTraffic: street?.syncPhysical, trafficGreen: street?.isGreen};
  const still={forward:0,side:0,turn:0,run:false};
  function tick(count:number, motion: typeof still & {jump?:boolean;squat?:boolean}=still, controls=zeroDrive) {
    for(let i=0;i<count;i++) game.tick(actor,motion,controls,1/60,traffic);
  }
  function enter() {
    const car=game.starterDriving();
    Object.assign(actor,{x:car.x+Math.cos(car.yaw)*1.45,z:car.z-Math.sin(car.yaw)*1.45});
    tick(35);assert.equal(game.interact(actor,traffic),'entered-car');tick(1);
    return physics.engine.vehicles.find(c=>c.id==='owned/'+starter.id)!;
  }
  return {actor,physics,game,traffic,tick,enter,map};
}

for (const offset of [0, -.12, .12]) test(`a pedestrian gets up after a rolling starter comes to rest across them (${offset} m)`, async t => {
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const { actor, physics, game, traffic, tick } = cityFixture(undefined, district, true);
  try {
    Object.assign(actor, { x: 29 + offset, z: -48, yaw: Math.PI, cameraYaw: Math.PI / 2, cameraPitch: .29 });
    const driving = { ...game.starterDriving(), x: 29, z: -53.2, yaw: 0, speed: 0, occupied: false, rigid: {
      y: .54, steering: 0, orientation: { x: 0, y: 0, z: 0, w: 1 },
      velocity: { x: 0, y: 0, z: 11 }, angularVelocity: { x: 0, y: 0, z: 0 },
    } };
    const save = parseSave(exportSave(createSnapshot({ ...actor, driving, passenger: game.passenger(),
      tick: 0, locale: 'ru', worldRelease: 'impact-replay' })));
    const prepared = game.prepare(save, traffic);
    assert.ok(prepared);
    game.restore(prepared, actor, traffic);
    let hit = false, rose = false;
    const trace = [];
    for (let i = 0; i < 12 * 60; i++) {
      tick(1);
      const frame = physics.pedestrianFrame();
      hit ||= frame?.mode === 'falling';
      rose ||= frame?.mode === 'rising';
      if (i % 60 === 0) {
        const person = physics.engine.pedestrians[0];
        trace.push({ second: i / 60, position: person?.body.translation(), escape: person?.escape, quiet: person?.quiet });
      }
      if (hit && rose && frame?.mode === 'standing') {
        assert.equal(physics.engine.world.impulseJoints.len(), 0);
        t.diagnostic(`Standing after ${(i / 60).toFixed(2)} s`);
        return;
      }
    }
    const car = game.driving();
    assert.fail(JSON.stringify({ hit, rose, trace, car: { x: car.x, z: car.z, yaw: car.yaw } }));
  } finally { physics.engine.dispose(); }
});

test('normal city interaction launches the seated player at all four driving speeds', t => {
  for (const kmh of [30,80,120,200]) {
    const { actor,physics,game,traffic,tick,enter }=cityFixture();
    try {
      const car=enter(), yaw=game.driving().yaw, heading={ x:Math.sin(yaw),z:Math.cos(yaw) };
      car.body.setLinvel({x:heading.x*kmh/3.6,y:0,z:heading.z*kmh/3.6},true);
      tick(1);
      assert.equal(game.driving().occupied,true);
      const before=car.body.linvel();
      assert.equal(game.interact(actor,traffic),'exited-car');
      assert.equal(game.driving().occupied,false);
      const released=actor.rigidWalker;
      assert.equal(released?.bailout?.source,'road');
      const projected=(v:{x:number;z:number}) => v.x*heading.x+v.z*heading.z;
      assert.ok(Math.abs(projected(released!.velocity)-projected(before)) < .16);
      assert.ok(projected(car.body.linvel()) > kmh/3.6-1.25);
      tick(1);
      const capsule=physics.pedestrianFrame();
      assert.ok(capsule && projected(capsule.velocity)>projected(released!.velocity)*.8);
      let articulated = false;
      for (let frame=0;frame<100;frame++) {
        tick(1);
        articulated ||= physics.pedestrianFrame()?.mode === 'falling';
        if (articulated) break;
      }
      assert.ok(articulated,JSON.stringify({kmh,pose:physics.pedestrianFrame()}));
      t.diagnostic(JSON.stringify({kmh,releaseMps:projected(released!.velocity),
        firstFrameMps:projected(capsule.velocity),bailout:released!.bailout}));
    } finally { physics.engine.dispose(); }
  }
});

test('city interaction exits the inverted starter and a nearby push settles it on four tyres', () => {
  const {actor,physics,game,traffic,tick,enter}=cityFixture();
  try {
    const car=enter(), center=car.body.translation();
    car.body.setRotation({x:0,y:0,z:1,w:0},true);
    car.body.setTranslation({...center,y:center.y+.6},true);
    tick(180);
    assert.ok(rigidPose(car.body).upright<-.95);
    const at=car.body.translation();
    const barrier=(x:number,z:number,width:number,depth:number)=>physics.engine.addGround({
      center:{x:at.x+x,y:at.y,z:at.z+z},size:{x:width,y:2.4,z:depth},
    });
    const walls=[barrier(-1.78,0,.85,4.3),barrier(1.78,0,.85,4.3),barrier(0,-2.6,3.5,.7),barrier(0,2.6,3.5,.7)];
    tick(2);
    assert.equal(game.interact(actor,traffic),'cannot-exit-car');
    physics.engine.removeTerrain(walls.pop()!);
    tick(2);
    assert.equal(game.interact(actor,traffic),'exited-car');
    assert.ok(actor.z-game.driving().z>2.40);
    for (const wall of walls) physics.engine.removeTerrain(wall);
    tick(45);
    assert.ok(physics.pedestrianFrame()?.grounded);
    assert.equal(game.rightOverturnedCar({...actor,x:actor.x+20}),false);
    assert.ok(game.rightOverturnedCar(actor));
    assert.ok(Math.abs(car.body.angvel().z)>1 && rigidPose(car.body).upright < -.95);
    tick(350);
    assert.ok(rigidPose(car.body).upright>.94 && [0,1,2,3].every(i=>car.controller.wheelIsInContact(i)));
    assert.equal(game.rightOverturnedCar(actor),false);
  } finally { physics.engine.dispose(); }
});

test('either side of the real starter admits a physical push and suppresses the entry prompt', async t => {
  const base = new URL('file:///siberian-kino/world/');
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async input => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  for (const direction of [-1, 1]) {
    const { actor, game, physics, tick, traffic } = cityFixture(undefined, district);
    try {
      const { x, z, yaw } = game.starterDriving();
      Object.assign(actor, { x: x + Math.cos(yaw) * 1.85, z: z - Math.sin(yaw) * 1.85 });
      tick(45);
      const native = physics.engine.vehicles.find(entry => entry.id === 'owned/starter-car')!;
      const sin = direction * Math.SQRT1_2, cos = Math.SQRT1_2;
      native.body.setRotation({ x: Math.sin(yaw / 2) * sin, y: Math.sin(yaw / 2) * cos,
        z: Math.cos(yaw / 2) * sin, w: Math.cos(yaw / 2) * cos }, true);
      native.body.setTranslation({ ...native.body.translation(), y: .88 }, true);
      tick(70);
      assert.equal(game.carAction(actor, traffic), 'right');
      assert.equal(game.interact(actor, traffic), 'none');
      assert.equal(game.driving().occupied, false);
      assert.ok(Math.abs(physics.frame(native.id)!.upright) < .48);
      assert.ok(game.rightOverturnedCar(actor));
      tick(290);
      const frame = physics.frame(native.id)!;
      t.diagnostic(JSON.stringify({ direction, upright: frame.upright, position: frame.position, planted: frame.wheels.filter(wheel => wheel.planted).length }));
      assert.ok(frame.upright > .90 && frame.wheels.every(wheel => wheel.planted));
      assert.equal(game.driving().occupied, false);
      assert.equal(physics.engine.vehicles.find(entry => entry.id === native.id), native);
    } finally { physics.engine.dispose(); }
  }
});

test('an approaching second car blocks and interrupts a righting push before body contact', () => {
  const world = testRoad();
  try {
    const target = world.addVehicle('rolled', { x: 0, y: .38, z: 0, yaw: 0 }, rigidVazProfiles[0]);
    target.body.setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, true);
    const walker = world.addPedestrian('walker', { x: 0, y: 0, z: 2.9, yaw: 0 });
    steps(world, 1.1);
    const approacher = world.addVehicle('approach', { x: 3.6, y: 0, z: 0, yaw: -Math.PI / 2 }, rigidVazProfiles[1]);
    world.step();
    approacher.body.setLinvel({ x: -8, y: 0, z: 0 }, true);
    assert.equal(world.canPushOverturnedCar(target, walker.body.translation()), false);
    approacher.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    assert.ok(world.pushOverturnedCar(target, walker.body.translation()));
    approacher.body.setLinvel({ x: -8, y: 0, z: 0 }, true);
    world.step();
    assert.equal(target.righting, undefined);
    assert.equal(walker.mode, 'standing');
    assert.ok(walker.contactImpulse < 2);
  } finally { world.dispose(); }
});

test('city bus bumpers rebound longitudinally while glancing contacts slide apart',t=>{
  const first=cityFixture();
  const busPose=first.game.activity(first.actor).passenger.busPose!;
  first.physics.engine.dispose();
  const {yaw}=busPose;
  for (const [label,angle,gap,offset] of [
    ['front',Math.PI,7,.25],['front-clear',Math.PI,9.6,.25],['rear',0,9.6,.25],
    ['side',Math.PI/2,7,.55],['oblique',Math.PI*.78,9.6,0],
  ] as const) for (const kmh of [100,120]) {
    const heading=yaw+angle, x=Math.sin(heading),z=Math.cos(heading);
    const ox=label==='side' ? Math.sin(yaw) : Math.cos(yaw),oz=label==='side' ? Math.cos(yaw) : -Math.sin(yaw);
    const start={position:[busPose.x-x*gap+ox*offset,busPose.z-z*gap+oz*offset],
      headingDeg:180-heading*180/Math.PI};
    const {actor,game,tick,enter,physics}=cityFixture(start);
    try {
      const car=enter(),bus=physics.engine.vehicles.find(v=>v.id.startsWith('service/'))!;
      assert.equal(bus.body.mass(),11200);
      const initial=bus.body.translation();
      car.body.setLinvel({x:x*kmh/3.6,y:0,z:z*kmh/3.6},true);
      let slide=0,busSpeed=0,recoil=0,spin=0,hit=false,regained=false,normalSeparation=0;
      const nx=label==='oblique' ? Math.cos(yaw) : x,nz=label==='oblique' ? -Math.sin(yaw) : z;
      for(let i=0;i<130;i++){
        tick(1);
        const displayed=game.activity(actor).passenger.busPhysical!;
        const pos=bus.body.translation(),v=car.body.linvel();
        assert.equal(displayed.id,bus.id);
        assert.ok(Math.hypot(displayed.velocity.x-bus.body.linvel().x,displayed.velocity.z-bus.body.linvel().z)<1e-5);
        slide=Math.max(slide,(pos.x-initial.x)*x+(pos.z-initial.z)*z);
        busSpeed=Math.max(busSpeed,displayed.velocity.x*x+displayed.velocity.z*z);
        recoil=Math.max(recoil,-v.x*x-v.z*z);spin=Math.max(spin,Math.abs(displayed.spin.y));
        if (bus.impactRecovery>0) {
          hit=true;
          normalSeparation=Math.max(normalSeparation,(displayed.velocity.x-v.x)*nx+(displayed.velocity.z-v.z)*nz);
        }
        regained ||= hit && bus.impactRecovery===0;
      }
      const result={label,kmh,slide,busSpeed,recoil,spin,normalSeparation};
      t.diagnostic(JSON.stringify(result));
      assert.ok(hit && regained && normalSeparation>1 && normalSeparation<kmh/3.6*.42,JSON.stringify(result));
      if (label==='side') {
        // The real, occupied VAZ weighs less than the original prototype.
        // Compare the observed impulse to the inelastic two-body speed and
        // bound the mean deceleration needed to account for the measured slide.
        const inelastic = car.body.mass() / (car.body.mass() + bus.body.mass()) * kmh / 3.6;
        assert.ok(busSpeed > inelastic && slide > busSpeed ** 2 / (2 * 8.2) && recoil > 1.1 && spin > .12, JSON.stringify(result));
      }
      else if (label==='oblique') assert.ok(slide>1 && spin>.25);
      else assert.ok(slide>3.5 && busSpeed>2.7 && recoil>1.25 && recoil<kmh/3.6*.2,JSON.stringify(result));
    } finally {physics.engine.dispose();}
  }
});


test('on the streamed city map throttle carries the starter into route 8 head on and it rebounds',async t=>{
  const base=new URL('file:///siberian-kino/world/');
  const district=await loadStreamedSquare(new URL('p2/manifest.json',base),{
    fetch:async url=>new Response(readFileSync('apps/web/public/world/'+new URL(String(url)).pathname.slice(base.pathname.length))),
  });
  const first=cityFixture(undefined,district),stop=first.game.activity(first.actor).passenger.busPose!;
  first.physics.engine.dispose();
  const yaw=stop.yaw+Math.PI,x=Math.sin(yaw),z=Math.cos(yaw);
  const pose={position:[stop.x-23*x+.25*Math.cos(stop.yaw),stop.z-23*z-.25*Math.sin(stop.yaw)],headingDeg:180-yaw*180/Math.PI};
  const {actor,game,physics,tick,enter}=cityFixture(pose,district);
  try {
    const sedan=enter();
    sedan.body.setLinvel({x:x*110/3.6,y:0,z:z*110/3.6},true);
    let approach=0,recoil=0,busMotion=0;
    for(let i=0;i<110;i++){
      tick(1,undefined,{throttle:1,steer:0,brake:0});
      const v=sedan.body.linvel(),signed=v.x*x+v.z*z, bus=game.activity(actor).passenger.busPhysical!;
      approach=Math.max(approach,signed);
      if(bus.impactRecovery){
        recoil=Math.max(recoil,-signed);busMotion=Math.max(busMotion,bus.velocity.x*x+bus.velocity.z*z);
      }
    }
    assert.ok(approach>25 && recoil>.65 && busMotion>2,JSON.stringify({approach,recoil,busMotion}));
    t.diagnostic(JSON.stringify({approach,recoil,busMotion}));
  } finally {physics.engine.dispose();}
});

test('the native head-on bus contact conserves momentum and dissipates kinetic energy', t => {
  const world=new RigidWorld();
  try {
    world.world.gravity={x:0,y:0,z:0};
    const bus=world.addVehicle('bus',{x:0,y:0,z:0,yaw:Math.PI},rigidBus);
    const car=world.addVehicle('sedan',{x:.25,y:0,z:-10,yaw:0});
    for (const vehicle of [bus,car]) {
      vehicle.body.setLinearDamping(0);
      vehicle.body.setAngularDamping(0);
    }
    const incident=120/3.6;
    car.body.setLinvel({x:0,y:0,z:incident},true);
    const kinetic=(vehicle:RigidVehicle)=>{
      const body=vehicle.body, v=body.linvel(), w=body.angvel(), I=body.effectiveAngularInertia();
      const rotational=w.x*(I.m11*w.x+I.m12*w.y+I.m13*w.z)+w.y*(I.m21*w.x+I.m22*w.y+I.m23*w.z)+
        w.z*(I.m31*w.x+I.m32*w.y+I.m33*w.z);
      return .5*(body.mass()*vectorLength(v)**2+rotational);
    };
    const initialEnergy=kinetic(car), initialMomentum=car.body.mass()*incident;
    steps(world,.40);
    const cv=car.body.linvel(),bv=bus.body.linvel();
    const px=cv.x*car.body.mass()+bv.x*bus.body.mass(),py=cv.y*car.body.mass()+bv.y*bus.body.mass();
    const pz=cv.z*car.body.mass()+bv.z*bus.body.mass();
    const relativeError=Math.hypot(px,py,pz-initialMomentum)/initialMomentum;
    const retainedEnergy=(kinetic(car)+kinetic(bus))/initialEnergy;
    assert.ok(relativeError<1e-4 && retainedEnergy>0 && retainedEnergy<.35);
    assert.ok(cv.z<-.8 && bv.z>2);
    t.diagnostic(JSON.stringify({relativeError,retainedEnergy,sedanNormalSpeed:cv.z,busNormalSpeed:bv.z}));
  } finally {world.dispose();}
});

test('walking camera retains an outside view when the player climbs and squats on the south plinth',()=>{
  const {actor,physics,game,map,tick}=cityFixture();
  try {
    const box=memorialPedestals[1],[x,z]=landmarkWorld(memorialPlacement,box.x-box.width/2-.65,box.z-1.2);
    Object.assign(actor,{x,z,yaw:memorialPlacement.yaw+Math.PI/2,cameraYaw:memorialPlacement.yaw+Math.PI/2});
    const walking={forward:1,side:0,turn:0,run:false};
    tick(18);tick(16,walking);tick(1,{...walking,jump:true});tick(115);
    assert.ok(physics.pedestrianFrame()!.grounded && Math.abs(actor.rigidFeet!-1.83)<.02);
    tick(1,{...walking,forward:0,squat:true});assert.equal(actor.squatting,true);
    const camera=createChaseCamera(), foot=physics.pedestrianFrame()!.foot;
    let shortest=Infinity;
    for(let i=0;i<24;i++){
      actor.cameraYaw=i*Math.PI/12;
      const view=camera.step({pose:actor,elevation:foot.y,airborne:0,crouched:actor.squatting,driving:game.activity(actor).driving},1/60,
        (x,z,r,y)=>map.cameraOpen(x,y,z,r));
      shortest=Math.min(shortest,Math.hypot(view.eye[0]-foot.x,view.eye[2]-foot.z));
      assert.ok(view.eye[1]>foot.y+.7 && map.cameraOpen(view.eye[0],view.eye[1],view.eye[2],.12));
    }
    assert.ok(shortest>1.15);
  } finally {physics.engine.dispose();}
});


test('a moving scheduled urban bus keeps its simulated pose throughout a traffic collision',async t=>{
  const base=new URL('file:///siberian-kino/world/');
  const district=await loadStreamedSquare(new URL('p2/manifest.json',base),{
    fetch:async url=>new Response(readFileSync('apps/web/public/world/'+new URL(String(url)).pathname.slice(base.pathname.length))),
  });
  const first=cityFixture(undefined,district);
  first.tick(1);
  const slot=4, initial=first.game.activity(first.actor).scheduledBuses[slot].pose;
  first.physics.engine.dispose();
  const start={position:[initial.x-7*Math.cos(initial.yaw),initial.z+7*Math.sin(initial.yaw)],headingDeg:90-initial.yaw*180/Math.PI};
  const {physics,game,actor,tick,enter}=cityFixture(start,district);
  try {
    const car=enter(),before=game.activity(actor).scheduledBuses[slot].physical!;
    assert.ok(before.speed>3);
    const bus=physics.engine.vehicles.find(v=>v.id===before.id)!;
    const p=bus.body.translation(),dx=Math.cos(before.yaw),dz=-Math.sin(before.yaw);
    car.body.setTranslation({x:p.x-7*dx,y:car.body.translation().y,z:p.z-7*dz},true);
    car.body.setLinvel({x:30.55*dx,y:0,z:30.55*dz},true);
    let sideways=0,displacement=0,spin=0,hit=false,resumed=false;
    for(let i=0;i<170;i++) {
      tick(1);
      const visible=game.activity(actor).scheduledBuses[slot], physical=visible.physical!;
      assert.equal(physical.id,bus.id);
      assert.ok(Math.hypot(visible.pose.x-physical.position.x,visible.pose.z-physical.position.z)<.01);
      hit ||= physical.impactRecovery>0; resumed ||= hit && !physical.impactRecovery;
      sideways=Math.max(sideways,physical.velocity.x*dx+physical.velocity.z*dz);
      displacement=Math.max(displacement,(physical.position.x-before.position.x)*dx+(physical.position.z-before.position.z)*dz);
      spin=Math.max(spin,Math.abs(physical.spin.y));
    }
    assert.ok(sideways>2.8 && displacement>.60 && spin>.15 && resumed);
    t.diagnostic(JSON.stringify({slot,route:game.activity(actor).scheduledBuses[slot].routeNumber,sideways,displacement,spin}));
  } finally {physics.engine.dispose();}
});
