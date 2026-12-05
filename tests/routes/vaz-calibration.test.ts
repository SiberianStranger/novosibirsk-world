import assert from 'node:assert/strict';
import test from 'node:test';
import { createDriving, type DriveInput } from '../../packages/simulation/driving';
import { initRigidPhysics, rigidBus, rigidSpeed, rigidStep, rigidVazProfiles, rigidVehicleFrame, RigidWorld, rotate, zeroDrive,
  type RigidVehicle } from '../../packages/simulation/rigid-world';
import { vazProfiles, type VazModel } from '../../packages/simulation/vaz-profiles';

const full = { throttle: 1, steer: 0, brake: 0 };
const brake = { ...zeroDrive, brake: 1 };
const kmh = (speed: number) => speed * 3.6;
const toKmh = (speed: number) => speed / 3.6;
const models = ['VAZ-2101', 'VAZ-2114', 'VAZ-21099'];

function energy(car: RigidVehicle) {
  const body = car.body, linear = body.linvel(), angular = body.angvel(), inertia = body.effectiveAngularInertia();
  const { x, y, z } = angular;
  return .5 * (body.mass() * (linear.x ** 2 + linear.y ** 2 + linear.z ** 2) +
    x * (inertia.m11 * x + inertia.m12 * y + inertia.m13 * z) +
    y * (inertia.m21 * x + inertia.m22 * y + inertia.m23 * z) +
    z * (inertia.m31 * x + inertia.m32 * y + inertia.m33 * z));
}

function yard(model: VazModel, extraMass = 0, grip = .96, ramp = 0, bank = 0) {
  const profile = rigidVazProfiles[model];
  const world = new RigidWorld();
  world.wheelGrip = () => grip;
  world.addGround({ center: { x: 0, y: -.3, z: 0 }, size: { x: 1600, y: .6, z: 5000 },
    rotation: { x: 0, y: 0, z: Math.sin(bank / 2), w: Math.cos(bank / 2) } });
  if (ramp) world.addGround({ center: { x: .68, y: ramp / 2, z: 9 }, size: { x: .72, y: ramp, z: 1.8 } });
  const pose = { x: 0, z: 0, yaw: 0, vehicleId: 'calibration', model };
  const driving = createDriving({ vehicle: pose, isBlocked: () => false });
  assert.ok(driving.enter({ x: 1.5, z: 0 }));
  const native = world.addVehicle(pose.vehicleId, { ...pose, y: 0 }, { ...profile, mass: profile.mass + extraMass });
  function tick(input: DriveInput = zeroDrive) {
    native.input = { ...input, steer: -input.steer };
    native.propulsion = driving.driveForce(native.input, rigidStep);
    world.step(rigidStep);
    const frame = rigidVehicleFrame(native);
    const forward = rotate(frame.rotation, { x: 0, y: 0, z: 1 });
    const sideways = rotate(frame.rotation, { x: 1, y: 0, z: 0 });
    const lateralSpeed = frame.velocity.x * sideways.x + frame.velocity.y * sideways.y + frame.velocity.z * sideways.z;
    driving.observe({ ...frame, id: native.id, steering: native.steering, yaw: Math.atan2(forward.x, forward.z),
      speed: rigidSpeed(native), lateralSpeed, impact: native.contactImpulse / profile.mass, impactRecovery: native.impactRecovery }, rigidStep);
    return driving.frame();
  }
  function settle(seconds = .8) {
    let frame = tick();
    for (let i = 1; i < seconds / rigidStep; i++) frame = tick();
    return frame;
  }
  function atSpeed(speed: number) {
    settle();
    native.body.setLinvel({ x: 0, y: 0, z: toKmh(speed) }, true);
    return tick();
  }
  return { native, world, tick, settle, atSpeed };
}

function poweredRun(model: VazModel) {
  const course = yard(model, 150);
  try {
    const ratios = new Set<number>();
    const times: Record<number, number> = {};
    let peak = 0;
    let frame = course.settle();
    const frontWeight = (frame.physical!.wheels[0].load + frame.physical!.wheels[1].load) /
      frame.physical!.wheels.reduce((sum, wheel) => sum + wheel.load, 0);
    for (let i = 0; i < 64 / rigidStep; i++) {
      frame = course.tick(full);
      ratios.add(frame.telemetry.gear);
      const speed = kmh(frame.speed);
      peak = Math.max(peak, speed);
      for (const cap of [30, 50, 80, 100, 120]) if (times[cap] === undefined && speed >= cap) times[cap] = (i + 1) * rigidStep;
    }
    // Fifth is an overdrive. A lighter throttle at road speed requests it
    // even if the full-throttle run reaches its peak in fourth.
    for (let i = 0; i < 6 / rigidStep; i++) ratios.add(course.tick({ ...full, throttle: .28 }).telemetry.gear);
    return { times, ratios: [...ratios], peak, frontWeight, mass: course.native.body.mass() };
  } finally {
    course.world.dispose();
  }
}

function halt(model: VazModel, speed: number, grip = .96) {
  const loads = [1355, 1410, 1395];
  const course = yard(model, loads[model] - vazProfiles[model].mass, grip);
  try {
    const before = course.atSpeed(speed);
    let frame = before;
    let time = 0;
    let pitch = 0;
    for (; time < 8 && frame.speed > .06; time += rigidStep) {
      frame = course.tick({ ...brake });
      pitch = Math.max(pitch, Math.abs(frame.telemetry.bodyPitch));
    }
    assert.ok(frame.speed <= .06);
    return { distance: Math.hypot(frame.x - before.x, frame.z - before.z), time, pitch };
  } finally {
    course.world.dispose();
  }
}

function steeringSample(model: VazModel, speed: number, steer: number, grip = .96, handbrake = 0, pulseSeconds = 1.6) {
  const course = yard(model, 0, grip);
  try {
    const before = course.atSpeed(speed);
    let peakSideways = 0, peakRoll = 0, frame = before;
    for (let i = 0; i < pulseSeconds / rigidStep; i++) {
      frame = course.tick({ ...zeroDrive, steer, handbrake });
      peakSideways = Math.max(peakSideways, Math.abs(frame.physical!.lateralSpeed));
      peakRoll = Math.max(peakRoll, Math.abs(frame.telemetry.bodyRoll));
    }
    const sample = { speed, yaw: frame.yaw, x: frame.x - before.x, z: frame.z - before.z,
      left: frame.physical!.wheels[0].steering, right: frame.physical!.wheels[1].steering,
      peakSideways, peakRoll, sideways: frame.physical!.lateralSpeed, rearSlip: frame.telemetry.rearSlip };
    if (handbrake === 0) return sample;
    for (let i = 0; i < 6 / rigidStep; i++) frame = course.tick({ ...zeroDrive, throttle: .24 });
    const recovery = { speed: frame.speed, sideways: frame.physical!.lateralSpeed,
      rearSlip: frame.telemetry.rearSlip, yawRate: frame.physical!.spin.y, planted: frame.physical!.wheels.filter(wheel => wheel.planted).length };
    for (let i = 0; i < 2 / rigidStep; i++) frame = course.tick(full);
    return { ...sample, recovery: { ...recovery, speedAfterAcceleration: frame.speed } };
  } finally {
    course.world.dispose();
  }
}

function turn(model: VazModel, steer: -1 | 1) {
  const course = yard(model);
  try {
    let frame = course.atSpeed(8);
    let accumulated = 0, previous = frame.yaw;
    const points: { x: number; z: number }[] = [];
    for (let i = 0; i < 28 / rigidStep && points.length < 3; i++) {
      frame = course.tick({ ...zeroDrive, steer, throttle: Math.max(0, Math.min(.34, (2.23 - frame.speed) * .56)) });
      accumulated += Math.abs(Math.atan2(Math.sin(frame.yaw - previous), Math.cos(frame.yaw - previous)));
      previous = frame.yaw;
      if (accumulated < 1.6 + points.length * 1.25) continue;
      const body = frame.physical!;
      const outer = body.wheels[Math.abs(body.wheels[0].steering) < Math.abs(body.wheels[1].steering) ? 0 : 1];
      const relative = rotate(body.rotation, { x: outer.x, y: outer.y, z: outer.z });
      points.push({ x: body.position.x + relative.x, z: body.position.z + relative.z });
    }
    assert.equal(points.length, 3);
    const [a, b, c] = points;
    const d = (p: typeof a, q: typeof a) => Math.hypot(p.x - q.x, p.z - q.z);
    const twiceArea = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return d(a, b) * d(b, c) * d(c, a) / (2 * twiceArea);
  } finally {
    course.world.dispose();
  }
}

for (const p of vazProfiles) {
  test(`${models[p.model]} measures native acceleration, steering, braking, grip and suspension`, async t => {
    await initRigidPhysics();
    const run = poweredRun(p.model);
    const radii = [turn(p.model, -1), turn(p.model, 1)];
    const slip = steeringSample(p.model, 50, 1, .53, 1);
    const rollingRecovery = steeringSample(p.model, 50, 1, .53, 1, .85);
    const angles = [10, 30, 50, 80, 100, 120].map(speed => steeringSample(p.model, speed, 1));
    const mirror = steeringSample(p.model, 50, -1);
    const stopping = [halt(p.model, 80), halt(p.model, 100), halt(p.model, 80, .53)];
    const ramp = yard(p.model, 0, .96, .08);
    let maximumRoll = 0, settle;
    try {
      ramp.atSpeed(18);
      for (let i = 0; i < 3.5 / rigidStep; i++) {
        const frame = ramp.tick({ ...zeroDrive, throttle: .2 });
        maximumRoll = Math.max(maximumRoll, Math.abs(frame.telemetry.bodyRoll));
        settle = frame.physical;
      }
    } finally { ramp.world.dispose(); }
    t.diagnostic(JSON.stringify({ run, radii, angles, mirror, stopping, slip, rollingRecovery, maximumRoll,
      settledRoll: settle?.rotation.z, settledWheels: settle?.wheels.filter(wheel => wheel.planted).length }));
    assert.equal(run.mass, p.mass + 150);
    assert.ok(Math.abs(run.frontWeight - p.frontWeight) < .045);
    assert.ok(run.times[100] > 0 && run.peak >= 120);
    assert.ok(Math.abs(run.times[100] / [20, 13.2, 13.5][p.model] - 1) < .12);
    assert.ok(Math.abs(run.peak / (p.maxSpeed * 3.6) - 1) < .065);
    assert.ok(run.ratios.includes(p.ratios.length - 1));
    assert.ok(radii.every(radius => Math.abs(radius - p.turnRadius) < .65));
    assert.ok(Math.abs(radii[0] - radii[1]) < .10);
    assert.ok(angles.every(sample => Math.abs(sample.yaw) > .035));
    assert.ok(Math.sign(angles[2].yaw) === -Math.sign(mirror.yaw));
    assert.ok(Math.abs(angles[5].left) < Math.abs(angles[0].left));
    assert.ok(stopping[0].distance < stopping[1].distance && stopping[0].distance < stopping[2].distance);
    assert.ok(stopping[0].distance >= 32 && stopping[0].distance <= (p.model === 1 ? 40 : 38));
    assert.ok(slip.peakSideways > 3 && slip.recovery && slip.recovery.planted === 4);
    assert.ok(Math.abs(slip.recovery.sideways) < Math.abs(slip.sideways) * .25 && slip.recovery.rearSlip < slip.rearSlip * .25);
    assert.ok(rollingRecovery.peakSideways > 3 && rollingRecovery.recovery && rollingRecovery.recovery.speed > .25);
    assert.ok(Math.abs(rollingRecovery.recovery.sideways) < Math.abs(rollingRecovery.sideways) * .25 &&
      rollingRecovery.recovery.rearSlip < rollingRecovery.rearSlip * .25 && rollingRecovery.recovery.planted === 4);
    assert.ok(rollingRecovery.recovery.speedAfterAcceleration > rollingRecovery.recovery.speed + 1);
    assert.ok(maximumRoll > .025 && Math.abs(settle!.rotation.z) < .025 && settle!.wheels.every(wheel => wheel.planted));
  });

  test(`${models[p.model]} reverses and responds to alternating input on a bank and three surfaces`, async t => {
    await initRigidPhysics();
    const reverse = yard(p.model);
    let backward = 0;
    try {
      reverse.settle();
      let frame = reverse.tick({ ...full, throttle: -1 });
      for (let i = 0; i < 2.6 / rigidStep; i++) frame = reverse.tick({ ...full, throttle: -1 });
      assert.equal(frame.telemetry.gear, -1);
      backward = frame.z;
      assert.ok(frame.speed < -2 && frame.z < -3);
    } finally { reverse.world.dispose(); }
    const manoeuvres = [];
    for (const grip of [.96, .77, .53]) {
      const banked = yard(p.model, 0, grip, 0, .07);
      try {
        const level = banked.settle();
        assert.equal(level.physical!.wheels.filter(wheel => wheel.planted).length, 4);
        assert.ok(Math.abs(level.telemetry.bodyRoll) > .04);
        banked.atSpeed(40);
        let steering = [], peakSlip = 0, frame = level;
        for (const direction of [1, -1, 1, -1]) {
          for (let i = 0; i < .65 / rigidStep; i++) {
            frame = banked.tick({ ...zeroDrive, throttle: .18, steer: direction });
            peakSlip = Math.max(peakSlip, frame.telemetry.tireSlip);
          }
          steering.push(Math.sign(frame.telemetry.steeringAngle));
        }
        assert.deepEqual(steering, [-1, 1, -1, 1]);
        assert.ok(frame.z > 14 && frame.physical!.upright > .9 && peakSlip < 1.4);
        manoeuvres.push({ grip, z: frame.z, x: frame.x, peakSlip, upright: frame.physical!.upright });
      } finally { banked.world.dispose(); }
    }
    t.diagnostic(JSON.stringify({ backward, manoeuvres }));
  });

  test(`${models[p.model]} transfers bus impulse at 100 and 120 km/h with mass and energy accounting`, async t => {
    await initRigidPhysics();
    for (const speed of [100, 120]) {
      const world = new RigidWorld();
      try {
        world.world.gravity = { x: 0, y: 0, z: 0 };
        const car = world.addVehicle('vaz', { x: .25, y: 0, z: -11, yaw: 0 }, rigidVazProfiles[p.model]);
        world.setVehicleDriver(car, true);
        const bus = world.addVehicle('bus', { x: 0, y: 0, z: 0, yaw: Math.PI }, rigidBus);
        for (const vehicle of [car, bus]) {
          vehicle.body.setLinearDamping(0);
          vehicle.body.setAngularDamping(0);
        }
        car.body.setLinvel({ x: 0, y: 0, z: toKmh(speed) }, true);
        const m = car.body.mass(), M = bus.body.mass(), initialEnergy = energy(car), p0 = m * toKmh(speed);
        let dragX = 0, dragZ = 0, hit = false;
        for (let i = 0; i < .48 / rigidStep; i++) {
          const velocity = car.body.linvel(), drag = p.aeroDrag * Math.hypot(velocity.x, velocity.z) * rigidStep;
          dragX -= velocity.x * drag;
          dragZ -= velocity.z * drag;
          world.step(rigidStep);
          hit ||= bus.contactImpulse > 0;
        }
        const a = car.body.linvel(), b = bus.body.linvel();
        const error = Math.hypot(m * a.x + M * b.x - dragX, m * a.y + M * b.y, m * a.z + M * b.z - p0 - dragZ) / p0;
        const energyFraction = (energy(car) + energy(bus)) / initialEnergy;
        const transfer = M * b.z / p0;
        assert.ok(hit && a.z < -.6 && b.z > 1.8);
        assert.ok(error < 1e-4 && energyFraction > 0 && energyFraction < .35);
        assert.ok(transfer > .86 && transfer < 1.28);
        t.diagnostic(JSON.stringify({ speed, mass: m, busMass: M, error, energyFraction, transfer, rebound: a.z, busSpeed: b.z }));
      } finally { world.dispose(); }
    }
  });
}
