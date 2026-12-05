import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Mesh, Raycaster, Vector3 } from 'three';
import { makeNetworkBusRoutes } from '../../packages/simulation/network-bus-routes.ts';
import { mapBusCrossings, mappedSignalSites } from '../../packages/simulation/network-traffic-signals.ts';
import { auditCirculation } from '../../tools/lab/traffic-continuity';
import { kalininaSouthFork, kalininaWestMerge, makeCityTraffic } from '../../packages/simulation/city-traffic.ts';
import { createDrivingGround } from '../../packages/simulation/city-session.ts';
import { sampleCarGround, sedan } from '../../packages/simulation/car-ground.ts';
import { createDriving, createJunctionTraffic, junctionGreen, junctionSignal, junctionWalkGreen, occupiedTrafficZones, vehicleFootprint, type DrivingObstacle, type DrivingOptions, type DriveInput, type TrafficPath } from '../../packages/simulation/driving.ts';
import { advanceWalkLink, confirmedCrossings, crossingClear, makeCrossingPaint, walkLine } from '../../packages/world/pedestrian-crossings.ts';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save.ts';
import { createChaseCamera } from '../../packages/render/chase-camera.ts';
import { createDrivableCar } from '../../packages/render/drivable-car.ts';
import { makeMonument, makeOpera } from '../../packages/render/landmarks.ts';
import { sedanShell } from '../../packages/render/sedan-shell.ts';
import { locateSignalPoles, makeStreetProps } from '../../packages/render/street-props.ts';
import { centralAvenuePavement } from '../../packages/render/roadscape.ts';
import { leninaStreet } from '../../packages/render/lenina-street.ts';
import { vazProfiles, vazModelAt } from '../../packages/simulation/vaz-profiles.ts';
import { trafficAxles, trafficBodyShell, trafficShellHalfWidth, trafficWheelRadius } from '../../packages/simulation/traffic-car-body.ts';
import { insideRing, roadLookup, StreetMap, type Square } from '../../packages/world/area.ts';
import { landmarkLocal, memorialDaisNosing, memorialPlacement, operaPlacement, operaTreads, streetLevels } from '../../packages/world/street-levels.ts';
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
  assert.equal(car.snapshot().occupied, true);
  repeat(car, 1, brake);
  assert.equal(car.snapshot().speed, 0);
  const stopped = car.snapshot().z;
  repeat(car, 0.5, { ...gas, throttle: -1 });
  assert.ok(car.snapshot().speed < 0);
  assert.ok(car.snapshot().z < stopped);
  repeat(car, 1, brake);
  const parked = car.snapshot();
  const sideX = Math.cos(parked.yaw) * 1.54, sideZ = -Math.sin(parked.yaw) * 1.54;
  const left = { x: parked.x - sideX, z: parked.z - sideZ, radius: 0.4 };
  const right = { x: parked.x + sideX, z: parked.z + sideZ, radius: 0.4 };
  assert.equal(car.exit([left, right]), null);
  const exit = car.exit([left]);
  assert.ok(exit);
  assert.deepEqual({ x: exit.x, z: exit.z, side: exit.side, bailout: exit.bailout },
    { x: right.x, z: right.z, side: 1, bailout: false });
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
  assert.ok(gripped.telemetry().steeringAngle < -0.035 && gripped.telemetry().steeringAngle > -0.13);
  assert.ok(Math.abs(gripped.telemetry().bodyRoll) > 0.04);
  assert.ok(sliding.telemetry().rearSlip > gripped.telemetry().rearSlip + 0.35);
  assert.ok(Math.abs(sliding.snapshot().dynamics.lateralSpeed) > Math.abs(gripped.snapshot().dynamics.lateralSpeed) + 1.2);
  assert.ok(sliding.telemetry().drifting);
  assert.equal(sliding.telemetry().rearWheelSpeed, 0);
});

test('the car model takes body and wheel pose from the mechanical state', () => {
  const car = make();
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  repeat(car, 4, gas);
  repeat(car, 0.33, { ...gas, steer: 0.8, handbrake: 1 });
  const frame = car.frame();
  const model = createDrivableCar();
  model.update(frame, tick);
  const body = model.root.getObjectByName('Suspended chassis')!;
  const front = model.root.getObjectByName('Front +X wheel')!;
  const rear = model.root.getObjectByName('Rear +X wheel')!;
  assert.ok(Math.abs(frame.telemetry.bodyRoll) > 0.01);
  assert.equal(model.root.position.y, frame.telemetry.groundHeight);
  assert.equal(body.rotation.z, frame.telemetry.bodyRoll);
  assert.equal(body.rotation.x, frame.telemetry.bodyPitch);
  assert.equal(front.rotation.y, frame.telemetry.steeringAngle);
  assert.equal(front.position.y, sedan.wheelRadius + frame.telemetry.wheelTravel[0]);
  assert.ok(front.children[0].rotation.x > 0.05);
  assert.equal(rear.children[0].rotation.x, 0);
});

test('the chase camera eases between walking, forward turns, braking and reverse', () => {
  const car = make(), camera = createChaseCamera();
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  const pose = { x: -1.6, z: 0, cameraYaw: 0, cameraPitch: 0, cameraDistance: 4.25 };
  const advance = (seconds: number, driving?: ReturnType<typeof car.frame>) => {
    let result = camera.step({ pose, elevation: 0, airborne: 0, driving }, tick, () => true);
    for (let i = 1; i < Math.round(seconds / tick); i++)
      result = camera.step({ pose, elevation: 0, airborne: 0, driving }, tick, () => true);
    return result;
  };
  const walk = advance(0);
  pose.x = 0;
  const entering = advance(tick, car.frame());
  assert.ok(Math.abs(entering.eye[0] - walk.eye[0]) < 0.3 && entering.eye[2] > -5);
  assert.ok(advance(1, car.frame()).eye[2] < -7);

  repeat(car, 3, gas);
  pose.cameraYaw = Math.PI / 2;
  const forward = { ...car.frame(), yaw: pose.cameraYaw };
  const firstTurn = advance(tick, forward);
  assert.ok(firstTurn.eye[0] > -2 && firstTurn.eye[2] < -5);
  const fullTurn = advance(0.9, forward);
  assert.ok(fullTurn.eye[0] < -7 && Math.abs(fullTurn.eye[2]) < 0.1);
  const braking = advance(0.6, { ...forward, dynamics: { ...forward.dynamics!, longitudinalAcceleration: -8 } });
  assert.ok(braking.eye[1] > fullTurn.eye[1] + 0.16);

  const reverse = { ...forward, speed: -4, telemetry: { ...forward.telemetry, gear: -1 } };
  assert.ok(advance(tick, reverse).eye[0] < -5);
  const backing = advance(2.3, reverse);
  assert.ok(backing.eye[0] > 6 && backing.target[0] < -2);
  pose.cameraYaw = -Math.PI / 2;
  const exiting = advance(tick);
  assert.ok(Math.abs(exiting.eye[0] - backing.eye[0]) < 0.75);
  assert.ok(Math.abs(advance(0.8).eye[0] - 4.25) < 0.1);
});

test('the chase camera clips immediately at a wall and eases back into available space', () => {
  const car = make(), camera = createChaseCamera();
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  const input = { pose: { x: 0, z: 0, cameraYaw: 0, cameraPitch: 0, cameraDistance: 4.25 },
    elevation: 0, airborne: 0, driving: car.frame() };
  assert.ok(camera.step(input, tick, () => true).eye[2] < -7);
  const wall = camera.step(input, tick, (_x, z, radius) => z - radius >= -2);
  assert.ok(wall.eye[2] > -1.77);
  const release = camera.step(input, tick, () => true);
  assert.ok(release.eye[2] < wall.eye[2] && release.eye[2] > wall.eye[2] - 0.85);
  let clear = release;
  for (let i = 0; i < 45; i++) clear = camera.step(input, tick, () => true);
  assert.ok(clear.eye[2] < -7);
});

test('four wheel probes follow a curb and the springs settle after crossing', () => {
  const car = createDriving({ vehicle, isBlocked: () => false,
    surfaceAt: (_x, z) => z < 4 ? 'asphalt' : 'paving', elevationAt: (_x, z) => z >= 4 ? 0.12 : 0 });
  assert.ok(car.enter({ x: 1.6, z: 0 }));
  let frontRide = 0, axleDifference = 0, seenPaving = false;
  for (let i = 0; i < 180; i++) {
    car.step(tick, gas);
    const { wheelTravel: [front, otherFront, rear, otherRear], groundHeight, surface } = car.telemetry();
    frontRide = Math.max(frontRide, groundHeight + (front + otherFront) / 2);
    axleDifference = Math.max(axleDifference, Math.abs((front + otherFront - rear - otherRear) / 2));
    if (surface === 'paving') seenPaving = true;
  }
  assert.ok(frontRide > 0.1 && axleDifference > 0.1 && seenPaving);
  repeat(car, 3, brake);
  assert.ok(Math.abs(car.telemetry().bodyHeave) < 0.02);
  assert.ok(Math.abs(car.telemetry().bodyPitch) < 0.04);
});

test('asymmetric curb contact has four independent supports and stock saves restore the same wheel pose', () => {
  const options = { vehicle, isBlocked: () => false,
    elevationAt: (x: number, z: number) => x > 0 && z >= 3.95 ? 0.14 : 0 };
  const car = createDriving(options);
  assert.ok(car.restore({ ...vehicle, z: 3.95 - sedan.wheelbase / 2 - 0.12, speed: 0, occupied: true }));
  const { groundHeight, wheelTravel, bodyHeave } = car.telemetry();
  assert.ok(groundHeight + wheelTravel[0] > 0.1 && groundHeight + wheelTravel[0] < 0.14);
  assert.ok(wheelTravel.slice(1).every((wheel) => Math.abs(groundHeight + wheel) < 1e-10));
  assert.ok(groundHeight + wheelTravel[0] - groundHeight - bodyHeave <= sedan.maxCompression);
  const reopened = createDriving(options);
  assert.ok(reopened.restore(car.snapshot()));
  assert.deepEqual(reopened.telemetry(), car.telemetry());
});

test('a full-height curb produces a swept impact and the tires stay outside', () => {
  const edge = 8;
  const car = createDriving({ vehicle, isBlocked: () => false, elevationAt: (_x, z) => z >= edge ? 0.56 : 0 });
  assert.ok(car.restore({ ...vehicle, speed: 13, occupied: true }));
  let impact = 0;
  for (let i = 0; i < 70 && !impact; i++) {
    car.step(tick, gas);
    impact = car.telemetry().impact;
  }
  assert.ok(impact > 10);
  assert.ok(car.snapshot().z + sedan.bodyHalfLength < edge + 0.03);
  assert.equal(car.telemetry().groundHeight, 0);
  assert.ok(car.telemetry().wheelTravel.every((wheel) => wheel === 0));
});

function pointAt(placement: typeof operaPlacement, x: number, z: number) {
  const c = Math.cos(placement.yaw), s = Math.sin(placement.yaw);
  return { x: placement.x + x * c + z * s, z: placement.z - x * s + z * c };
}

test('the wheel ground query matches the rendered Opera treads and memorial granite', () => {
  const world = JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8')) as Square;
  const map = new StreetMap(world);
  const ground = createDrivingGround(map, []);
  const down = new Vector3(0, -1, 0);
  for (const [model, placement, coordinates] of [
    [makeOpera(), operaPlacement, operaTreads.map(({ x, z }) => ({ x, z }))],
    [makeMonument(), memorialPlacement, [{ x: -9, z: -13 }, { x: -4, z: -6 }]],
  ] as const) {
    model.position.set(placement.x, placement.y, placement.z);
    model.rotation.y = placement.yaw;
    model.updateMatrixWorld(true);
    for (const local of coordinates) {
      const point = pointAt(placement, local.x, local.z);
      const sample = ground.elevationAt(point.x, point.z);
      const rays = new Raycaster(new Vector3(point.x, sample + 0.25, point.z), down, 0, 0.5);
      const hit = rays.intersectObject(model, true)[0];
      assert.ok(hit && Math.abs(hit.point.y - sample) < 2e-6, `mesh and probe at (${local.x}, ${local.z})`);
    }
  }
  const yaw = Math.PI / 2 + operaPlacement.yaw;
  const start = pointAt(operaPlacement, -92, 1.1);
  const car = createDriving({ vehicle: { ...vehicle, ...start, yaw }, ...ground,
    isBlocked: (x, z, radius) => !map.drivingOpen(x, z, radius) });
  assert.ok(car.restore({ ...car.snapshot(), occupied: true, speed: 2.0 }));
  let highestFront = 0;
  for (let i = 0; i < 110; i++) {
    car.step(tick, { ...gas, throttle: 0.42 });
    const frame = car.frame();
    const contact = sampleCarGround(frame, ground.elevationAt, frame.telemetry.steeringAngle);
    assert.ok(!contact.obstacle, 'the chassis and tires remain on the admissible side of every tall feature');
    highestFront = Math.max(highestFront, frame.telemetry.groundHeight + frame.telemetry.wheelTravel[0]);
    assert.ok(frame.telemetry.groundHeight + frame.telemetry.wheelTravel[0] >= contact.wheels[0].height - 1e-8);
  }
  const stopped = landmarkLocal(operaPlacement, car.snapshot().x, car.snapshot().z);
  assert.ok(highestFront >= operaPlacement.y + operaTreads[0].height - 1e-5);
  assert.ok(stopped.x < -86, 'the car does not climb the facade');

  const memorialStart = pointAt(memorialPlacement, -9, -13);
  const driver = createDriving({ vehicle: { ...vehicle, ...memorialStart, yaw: Math.PI / 2 + memorialPlacement.yaw }, ...ground,
    isBlocked: (x, z, radius) => !map.open(x, z, radius) });
  assert.ok(driver.restore({ ...driver.snapshot(), occupied: true, speed: 3.5 }));
  repeat(driver, 2, gas);
  const memorialEnd = landmarkLocal(memorialPlacement, driver.snapshot().x, driver.snapshot().z);
  assert.ok(memorialEnd.x + sedan.bodyHalfLength <= -memorialDaisNosing.width / 2 + 0.035);
  assert.ok(driver.telemetry().groundHeight > streetLevels.plaza);
});

test('the player and ambient shells have open wheel arches above a compressed tire', () => {
  const car = make();
  const model = createDrivableCar();
  const frame = car.frame();
  model.update({ ...frame, telemetry: { ...frame.telemetry, steeringAngle: 0.61,
    wheelTravel: [sedan.maxCompression, sedan.maxCompression, sedan.maxCompression, sedan.maxCompression] } });
  model.root.updateMatrixWorld(true);
  const shell = model.root.getObjectByName('Body shell')!;
  const ambient = new Mesh(sedanShell(trafficBodyShell, trafficShellHalfWidth, 0.37,
    trafficAxles, trafficWheelRadius, sedan.maxCompression, 0.48).paint);
  ambient.updateMatrixWorld();
  const ray = new Raycaster(new Vector3(), new Vector3(-1, 0, 0));
  for (const [mesh, axles, radius] of [[shell, [sedan.wheelbase / 2, -sedan.wheelbase / 2], sedan.wheelRadius],
    [ambient, trafficAxles, trafficWheelRadius]] as const) {
    for (const z of axles) {
      ray.set(new Vector3(1.25, 2 * radius + sedan.maxCompression - 0.02, z), new Vector3(-1, 0, 0));
      const hit = ray.intersectObject(mesh)[0];
      assert.ok(hit && hit.point.x < 0.54, 'body shell leaves the tire a full-depth well');
      ray.set(new Vector3(1.25, 0.56, 0), new Vector3(-1, 0, 0));
      assert.ok(ray.intersectObject(mesh)[0]?.point.x > 0.78, 'the door sill remains solid');
    }
  }
  const point = new Vector3();
  for (const side of [1, -1]) {
    const name = side > 0 ? 'Front +X wheel' : 'Front -X wheel';
    const tread = model.root.getObjectByName(name)!.children[0].children[0] as Mesh;
    const vertices = tread.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(tread.matrixWorld);
      if (point.y < 0.37) continue;
      ray.ray.origin.set(side * 1.4, point.y, point.z);
      ray.ray.direction.set(-side, 0, 0);
      const hit = ray.intersectObject(shell)[0];
      assert.ok(!hit || side * (point.x - hit.point.x) >= -0.005, 'fully steered and compressed tread clears the fender');
    }
  }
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
  repeat(car, 0.65, turn);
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

test('an ambient driver reacts and brakes over distance, and can still make contact at short notice', () => {
  const path = { length: 200, at: (z: number) => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const seed = { path, distance: 15, cruise: 12, speed: 12 };
  const traffic = createJunctionTraffic([seed]);
  const person = { x: 0, z: 42, radius: 0.28, pedestrian: true as const };
  for (let i = 0; i < 30; i++) traffic.step(tick, [person]);
  assert.equal(traffic.states()[0].speed, 12, 'the driver has a reaction interval');
  for (let i = 0; i < 18; i++) traffic.step(tick, [person]);
  assert.ok(traffic.states()[0].speed > 9 && traffic.states()[0].speed < 12, 'speed drops gradually');
  for (let i = 0; i < 180; i++) traffic.step(tick, [person]);
  const stopped = traffic.states()[0];
  assert.equal(stopped.speed, 0);
  assert.ok(stopped.z - seed.distance > 15 && stopped.z - seed.distance < 25, 'the simulated stopping distance is 15–25m');
  assert.ok(!traffic.obstacles().some((disc) => discsOverlap(disc, person)));

  const late = createJunctionTraffic([seed]);
  let incoming = 0;
  const close = { ...person, z: 19.2, body: {
    x: 0, z: 19.2, velocityX: 0, velocityZ: 0, yawRate: 0,
    inverseMass: 1 / 78, inverseInertia: 0, restitution: 0,
    applyImpulse(_x: number, _z: number, _pointX: number, _pointZ: number, speed?: number) {
      incoming = Math.max(incoming, speed ?? 0);
    },
  } };
  for (let i = 0; i < 22; i++) late.step(tick, [close]);
  assert.ok(incoming > 10, 'a late incursion produces real relative contact before braking can avoid it');
  assert.ok(!late.obstacles().some((disc) => discsOverlap(disc, close)));
});

test('circulation auditing distinguishes an authored portal in regional terrain from a local or unplanned transition', () => {
  const path: TrafficPath = { length: 100, endsAtBoundary: true, at: z => ({ x: 0, z, yaw: 0 }), crossings: [] };
  const coverage = { covered: () => true, legacyCovered: (_x: number, z: number) => z >= 6 && z <= 94 };
  const active = { active: true, pose: { x: 0, z: 93 }, routeDistance: 93 };
  const exited = { active: false, pose: { x: 0, z: 100 }, routeDistance: 100 };
  const remote = { x: 435, z: 100 };
  const valid = auditCirculation(active, exited, path, coverage, remote, 150);
  assert.equal(valid.authoredPortal, true);
  assert.equal(valid.regionalCovered, true);
  assert.equal(valid.violation, undefined);
  assert.equal(auditCirculation(active, exited, path, coverage, { x: 20, z: 100 }, 150).violation,
    'local covered portal transition');
  const missing = { ...active, active: false };
  assert.equal(auditCirculation(active, missing, path, coverage, remote, 150).violation,
    'unverified route circulation change');
  const teleportedExit = { ...active, routeDistance: 65, pose: { x: 0, z: 65 } };
  assert.equal(auditCirculation(teleportedExit, exited, path, coverage, remote, 150).violation,
    'unverified route circulation change');
  const entered = { active: true, pose: { x: 0, z: .75 }, routeDistance: .75 };
  assert.equal(auditCirculation(exited, entered, path, coverage, remote, 150).authoredPortal, true);
  const jumpedEntry = { ...entered, pose: { x: 0, z: 3 }, routeDistance: 3 };
  assert.equal(auditCirculation(exited, jumpedEntry, path, coverage, remote, 150).violation,
    'unverified route circulation change');
});

test('an ambient car passes a stopped vehicle on a mapped parallel lane and returns to its lane', () => {
  const path: TrafficPath = { length: 260, endsAtBoundary: true, at: z => ({ x: 0, z, yaw: 0 }),
    crossings: [], passingLaneAt: () => 3.2 };
  const hazard = { x: 0, z: 27, radius: 1.35, trafficId: 'stopped' };
  const car = createJunctionTraffic([{ path, distance: 0, cruise: 12, speed: 11 }]);
  let left = false, right = false, maximum = 0;
  for (let i = 0; i < 12 * 60; i++) {
    car.step(1 / 60, [hazard]);
    const { x, signal } = car.states()[0];
    left ||= signal === 1;
    right ||= signal === -1;
    maximum = Math.max(maximum, x);
  }
  assert.ok(left && right && maximum > 2.9);
  assert.ok(car.states()[0].z > 75 && Math.abs(car.states()[0].x) < .1);
  const queued = createJunctionTraffic([{ path, distance: 0, cruise: 12, speed: 11 }]);
  for (let i = 0; i < 8 * 60; i++) queued.step(1 / 60, [hazard, { x: 3.2, z: 20, radius: 1.35 }]);
  assert.ok(queued.states()[0].z < 25);
  assert.equal(queued.states()[0].x, 0);
});

test('public route vertices keep their carriageway across independently rounded source nodes', () => {
  const road = { id: 'road', kind: 'primary', oneway: 'yes', lanes: '3', width: 9.6,
    points: [[0, 0], [0, 100], [0, 200], [0, 320]] as [number, number][] };
  const [route] = makeNetworkBusRoutes({
    schemaVersion: 1, crs: 'EPSG:32644', origin: { easting: 622720, northing: 6099712 },
    stops: [{ id: 'a', name: 'Start' }, { id: 'b', name: 'End' }],
    routes: [{ id: 'relation/1', mode: 'bus', ref: '1', to: 'End', stopIds: ['a', 'b'],
      roadStopPositions: [[0, 0], [0, 320]], path: [[0, 0], [.01, 100], [0, 200], [0, 320]] }],
  }, [road], []);
  assert.ok(route);
  for (const station of [0, 50, 100, 150, 200, 250]) {
    assert.ok(Math.abs(route.path.at(station).x + 3.2) < .015, 'the route stays in its directed curb lane');
  }
});

test('published bus geometry adopts the existing road phases and reserves the full junction', () => {
  const north = { length: 100, at: (z: number) => ({ x: 0, z, yaw: 0 }),
    crossings: [{ distance: 50, phase: 1 as const, junction: 4, walkLinks: ['square'] }] };
  const west = { length: 100, at: (d: number) => ({ x: 50 - d, z: 50, yaw: -Math.PI / 2 }),
    crossings: [{ distance: 50, phase: 0 as const, junction: 4 }] };
  const walkway = { id: 'way/448509197', kind: 'footway', width: 2.2, footway: 'crossing',
    points: [[-15, 45], [-15, 55]] as [number, number][] };
  const sites = mappedSignalSites([north, west], [walkway]);
  const straight: TrafficPath = { ...north, crossings: [] };
  mapBusCrossings(straight, sites);
  assert.equal(straight.crossings.length, 1);
  assert.equal(straight.crossings[0].phase, 1);
  assert.equal(straight.crossings[0].exclusive, false);
  assert.deepEqual(straight.crossings[0].walkLinks, []);
  const turn: TrafficPath = { length: 100, crossings: [], at: station => station < 50
    ? north.at(station) : { x: 50 - station, z: 50, yaw: -Math.PI / 2 } };
  mapBusCrossings(turn, sites);
  assert.deepEqual(turn.crossings[0].junctions, [4]);
  assert.deepEqual(turn.crossings[0].walkLinks, ['way/448509197']);
  assert.equal(turn.crossings[0].phase, 0);
  assert.equal(turn.crossings[0].exclusive, true);
  assert.ok(turn.crossings[0].stop! < 40 && turn.crossings[0].clear! > 60);
});

test('a public bus waits with its entire body clear of an upstream crosswalk', () => {
  const reference: TrafficPath = { length: 120, at: z => ({ x: 0, z, yaw: 0 }), crossings: [
    { distance: 65, phase: 1, junction: 3 },
  ] };
  const walkway = { id: 'way/448509197', kind: 'footway', width: 2.2, footway: 'crossing',
    points: [[-12, 43], [12, 43]] as [number, number][] };
  const path: TrafficPath = { ...reference, crossings: [] };
  mapBusCrossings(path, mappedSignalSites([reference], [walkway]));
  assert.deepEqual(path.crossings[0].walkLinks, ['way/448509197']);
  assert.ok(path.crossings[0].stop! + 6.3 <= 43, 'the front overhang clears the crossing line');
  assert.ok(path.crossings[0].clear! - 6.3 > 43, 'the rear clears the crossing line');
});

test('a vehicle can reserve the junction while it is still rolling out of its braking buffer', () => {
  const movement = { distance: 28, stop: 20, clear: 39, phase: 1 as const, junction: 6, exclusive: true };
  const path: TrafficPath = { length: 100, at: z => ({ x: 0, z, yaw: 0 }), crossings: [movement] };
  assert.deepEqual(occupiedTrafficZones(path, 18.5), []);
  assert.deepEqual(occupiedTrafficZones(path, 18.5, movement), [{ junction: 6, phase: 1, exclusive: true }]);
  assert.deepEqual(occupiedTrafficZones(path, 40, movement), []);
});

test('a narrow merge follows committed traffic throughout both signal phases', () => {
  const path: TrafficPath = { length: 120, endsAtBoundary: true, crossings: [],
    at: z => ({ x: 0, z, yaw: 0 }), yields: [
      { distance: 25, stop: 16, clear: 42, phase: 0, junction: -1, exclusive: true, unsignalized: true },
    ] };
  const car = createJunctionTraffic([{ path, distance: 16, cruise: 6 }]);
  const bus = { x: 6, z: 24, radius: 1.2, trafficId: 'scheduled/0',
    trafficZones: [{ junction: -1, phase: 0 as const, exclusive: true }] };
  for (let i = 0; i < 3 * 8; i++) car.step(.125, [bus]);
  assert.equal(car.states()[0].z, 16);
  assert.equal(car.inspect()[0].wait?.blocker, 'scheduled/0');
  for (let i = 0; i < 4 * 8; i++) car.step(.125);
  assert.equal(car.aspect(0), 'red');
  assert.ok(car.states()[0].z > 28);
});

test('a committed long turn takes priority beyond the local obstacle sensing range', () => {
  const path = { length: 100, endsAtBoundary: true, at: (x: number) => ({ x, z: 0, yaw: Math.PI / 2 }),
    crossings: [{ distance: 28, stop: 20, clear: 35, phase: 1 as const, junction: 1 }] };
  const car = createJunctionTraffic([{ path, distance: 20, cruise: 8 }]);
  const turning = { x: 60, z: 80, radius: 1, trafficId: 'scheduled/0',
    trafficZones: [{ junction: 1, phase: 1 as const, exclusive: true }] };
  for (let i = 0; i < 5 * 8; i++) car.step(.125, [turning]);
  assert.equal(car.states()[0].x, 20);
  assert.equal(car.inspect()[0].wait?.blocker, 'scheduled/0');
  for (let i = 0; i < 4 * 8; i++) car.step(.125);
  assert.ok(car.states()[0].x > 32);
});

test('the long square crosswalk leaves a full approach green between pedestrian groups', () => {
  const phase = 0, walkSeconds = 42 / 1.55;
  assert.equal(junctionWalkGreen(16, phase, walkSeconds), true);
  assert.equal(junctionWalkGreen(48, phase, walkSeconds), false);
  assert.equal(junctionWalkGreen(80, phase, walkSeconds), true);
  assert.equal(junctionWalkGreen(16, phase, 13), true);
  assert.equal(junctionWalkGreen(20, phase, 13), false);

  const path = { length: 160, endsAtBoundary: true, at: (z: number) => ({ x: 0, z, yaw: 0 }),
    crossings: [{ distance: 45, stop: 37, clear: 54, phase: 1 as const, walkLinks: ['square'] }] };
  const car = createJunctionTraffic([{ path, distance: 0, cruise: 3 }]);
  let crossingUntil = 0;
  let traversals = 0;
  for (let i = 0; i <= 77 * 8; i++) {
    const time = i / 8;
    if (time >= crossingUntil && junctionWalkGreen(time, phase, walkSeconds)) {
      crossingUntil = time + walkSeconds;
      traversals++;
    }
    car.step(.125, time < crossingUntil ? [{ x: 8, z: 45, radius: .28, pedestrian: true, crossing: 'square' }] : []);
    if (time === 42) assert.ok(car.states()[0].z <= 37.01);
  }
  assert.equal(traversals, 1);
  assert.ok(car.states()[0].z > 57);
});

test('P2 traffic makes sustained progress past the chapel and uses only boundary entries and exits', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const { world, streetMap } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const { seeds, signals } = makeCityTraffic(world.roads, world.paths, world.playableCells);
  const paths = [...new Set(seeds.map(({ path }) => path))];
  assert.equal(paths.length, 6);
  assert.equal(seeds.length, 51);
  assert.deepEqual(vazProfiles.map(profile => seeds.filter(seed => seed.model === profile.model).length), [21, 15, 15]);
  assert.equal(signals.length, 8);
  const gosbankApproaches = paths.flatMap(path => path.crossings.filter(crossing => {
    const { x, z, yaw } = path.at(crossing.distance);
    return Math.sin(yaw) < -.8 && Math.hypot(x - 12, z + 212) < 24;
  }).map(crossing => ({ path, crossing })));
  assert.equal(gosbankApproaches.length, 2);
  assert.equal(new Set(gosbankApproaches.map(({ path }) => path)).size, 2);
  for (const { path, crossing } of gosbankApproaches) {
    assert.equal(crossing.junctions?.length, 2, 'both carriageways share one junction reservation');
    assert.ok(path.at(crossing.stop!).x > 38 && crossing.clear! - crossing.stop! > 48,
      'the wait line is upstream of the whole bus turn');
  }
  for (const path of paths) {
    if (!gosbankApproaches.some(approach => approach.path === path)) assert.equal(path.crossings.length, 2);
    const chapel = path.crossings.filter(crossing => {
      const pose = path.at(crossing.distance);
      return Math.hypot(pose.x - 94, pose.z - 212) < 40;
    });
    assert.ok(chapel.every(crossing => crossing.distance - crossing.stop! >= 12),
      'the chapel waiting line clears the scheduled bus turn');
    for (const distance of [0, path.length]) {
      const { x, z } = path.at(distance);
      assert.ok(!streetMap.covered(x, z), `traffic portal lies outside the playable mask at ${x}, ${z}`);
    }
  }
  const westApproaches = paths.filter(path => path.yields?.some(crossing => crossing.junction === kalininaWestMerge));
  assert.equal(westApproaches.length, 2, 'both physical entering lanes share the west-ring yield');
  assert.ok(westApproaches.every(path => path.yields?.some(crossing => crossing.junction === kalininaWestMerge &&
    crossing.unsignalized && crossing.exclusive && crossing.clear! > path.merge!.clear)));
  assert.equal(paths.filter(path => path.yields?.some(crossing => crossing.junction === kalininaSouthFork)).length,
    2, 'both outbound lanes reserve the circulation conflict at the south fork');
  const northbound = paths.filter((path) => path.at(0).z > 450 && path.at(path.length).z < -450);
  assert.equal(northbound.length, 2);
  const [north, neighboringLane] = northbound;
  const section = (path: typeof north, z: number) => {
    for (let d = 0; d + 10 <= path.length; d += 10) {
      const a = path.at(d), b = path.at(d + 10);
      if (a.z >= z && b.z < z) return d + 10 * (z - a.z) / (b.z - a.z);
    }
    throw new Error('Mapped northbound lane does not reach the test section');
  };
  const northAt = section(north, 500);
  for (const z of [500, -845]) {
    const offset = Math.abs(north.at(section(north, z)).x - neighboringLane.at(section(neighboringLane, z)).x);
    assert.ok(offset > 3 && offset < 3.5, `northbound lane spacing at z=${z} is ${offset.toFixed(2)} m`);
  }
  const gorkogo = world.roads.find(road => road.id === 'way/25926779')!;
  assert.equal(gorkogo.kind, 'tertiary');
  const [a, b] = gorkogo.points;
  const targetX = (a[0] + b[0]) / 2, targetZ = (a[1] + b[1]) / 2;
  const speedAtGorkogo = paths.flatMap(path => {
    for (let d = 0; d < path.length; d++) {
      const { x, z } = path.at(d);
      if (Math.hypot(x - targetX, z - targetZ) < 4) return [path.speedLimitAt!(d) * 3.6];
    }
    return [];
  });
  assert.ok(speedAtGorkogo.length && speedAtGorkogo.every(speed => speed <= 33.01), 'tertiary Gorkogo uses the lower urban speed');
  assert.ok(north.speedLimitAt!(northAt) * 3.6 > 45, 'the main avenue supports a faster free flow');
  const chapelJunction = north.crossings.find(({ distance }) => Math.abs(north.at(distance).z - 218) < 10)!;
  const hold = { ...north.at(chapelJunction.distance + 4), radius: 0.28 };
  const traffic = createJunctionTraffic(seeds);
  const pedestrians = confirmedCrossings(world).map(({ path, phase }) => ({
    route: walkLine(path.points), distance: 0, direction: 1, phase, crossing: path.id, legs: 0,
  }));
  const pedestrianAt = (walker: (typeof pedestrians)[number], distance = walker.distance) => {
    const [x, z] = walker.route.at(distance).point;
    return { x, z, radius: 0.28, pedestrian: true as const,
      crossing: distance > 0 && distance < walker.route.length ? walker.crossing : undefined };
  };
  const exited = seeds.map(() => false), entered = seeds.map(() => false);
  const pastChapel = new Set<number>();
  const outside = ({ x, z }: { x: number; z: number }) => !streetMap.covered(x, z);
  let previous = traffic.states();
  let heldOnGreen = false;
  const stop = north.at(chapelJunction.stop!);
  const frame = 1 / 8;
  const travelSeconds = ({ path, cruise }: (typeof seeds)[number], from = 0, to = path.length) => {
    let seconds = 0;
    for (let distance = from; distance < to; distance += 10) {
      const span = Math.min(10, to - distance);
      seconds += span / Math.min(cruise, path.speedLimitAt!(distance + span / 2));
    }
    return seconds;
  };
  const northCount = seeds.filter(({ path }) => northbound.includes(path)).length;
  // The shared north connection serves a single vehicle at a time. Include one
  // visit per vehicle in the queue budget alongside the uninterrupted runs.
  const mergeWait = seeds.reduce((seconds, seed) => {
    const merge = seed.path.merge;
    return seconds + (merge ? travelSeconds(seed, merge.stop, merge.clear) : 0);
  }, 0);
  const observationSeconds = 1.5 * Math.max(...seeds.map(seed => travelSeconds(seed))) + 120 + mergeWait;
  const lastMoving = seeds.map(() => 0);
  for (let i = 0; i < observationSeconds / frame; i++) {
    const blocking = i * frame < 72;
    const walking = pedestrians.map((walker) => pedestrianAt(walker));
    traffic.step(frame, blocking ? [hold, ...walking] : walking);
    const states = traffic.states();
    const footprints = states.map((state) => state.active ? vehicleFootprint(state) : []);
    states.forEach((state, j) => {
      const last = previous[j];
      if (!last.active || Math.hypot(state.x - last.x, state.z - last.z) > 0.005) lastMoving[j] = i * frame;
      if (!state.active) {
        assert.ok(outside(state), 'cars leave circulation only at the edge of the map');
        exited[j] = true;
      } else if (!last.active) {
        assert.ok(outside(state), 'cars join traffic only at the edge of the map');
        entered[j] = true;
      } else {
        assert.ok(Math.hypot(state.x - last.x, state.z - last.z) <= seeds[j].cruise * (frame + tick) + 1e-7,
          'continuous motion along every active lane');
        if (northbound.includes(seeds[j].path)) {
          if (seeds[j].path === north && blocking && traffic.isGreen(1) && state.speed < 0.05 &&
              Math.hypot(state.x - stop.x, state.z - stop.z) < 0.2) heldOnGreen = true;
          if (last.z >= 205 && state.z < 205) pastChapel.add(j);
        }
      }
      for (const disc of footprints[j]) {
        if (blocking) assert.ok(!discsOverlap(disc, hold), 'cars yield to a pedestrian in the junction');
        assert.ok(walking.every((walker) => !discsOverlap(disc, walker)), 'vehicles and active crossings remain separate');
        for (let k = j + 1; k < footprints.length; k++)
          assert.ok(!footprints[k].some((other) => discsOverlap(disc, other)), 'moving vehicle footprints remain separate');
      }
    });
    const obstacles = traffic.obstacles();
    for (const walker of pedestrians) {
      const next = advanceWalkLink(walker.route, walker.distance, walker.direction * 1.55 * frame,
        traffic.isGreen(walker.phase) && crossingClear(walker.route, walker.distance, obstacles));
      if (next === walker.distance || obstacles.some((body) => discsOverlap(body, { ...pedestrianAt(walker, next), radius: 0.4 }))) continue;
      walker.distance = next;
      if (next === 0 || next === walker.route.length) {
        walker.direction *= -1;
        walker.legs++;
      }
    }
    previous = states;
    if (heldOnGreen && pastChapel.size === northCount && exited.every(Boolean) && entered.every(Boolean) &&
      pedestrians.every(({ legs }) => legs >= 2)) break;
  }
  assert.ok(heldOnGreen, 'the chapel approach waits when its green has a blocked exit');
  const missing = (predicate: (index: number) => boolean) => seeds.flatMap(({ path }, index) =>
    predicate(index) ? [{ route: paths.indexOf(path), index, exited: exited[index], entered: entered[index],
      lastMoving: lastMoving[index], ...previous[index] }] : []);
  assert.equal(pastChapel.size, northCount, `approach states after ${observationSeconds.toFixed(0)} seconds: ${JSON.stringify(
    missing(index => northbound.includes(seeds[index].path) && !pastChapel.has(index)))}`);
  assert.ok(exited.every(Boolean) && entered.every(Boolean), `all traffic routes continue cycling: ${JSON.stringify(
    missing(index => !entered[index] || !exited[index]))}`);
  assert.ok(pedestrians.every(({ legs }) => legs >= 2), 'both crosswalks complete trips even at higher traffic density');
});

test('published pedestrian links keep stripes on asphalt and hold at their banks on red', async () => {
  const base = new URL('file:///siberian-kino/world/');
  const { world, streetMap } = await loadStreamedSquare(new URL('p2/manifest.json', base), {
    fetch: async (input) => new Response(readFileSync('apps/web/public/world/' + new URL(String(input)).pathname.slice(base.pathname.length))),
  });
  const crossings = confirmedCrossings(world);
  const paint = makeCrossingPaint(world);
  const { signals } = makeCityTraffic(world.roads, world.paths, world.playableCells);
  const onRoad = roadLookup(world.roads.filter(way => (way.layer ?? 0) >= 0), .35);
  const asphalt = [centralAvenuePavement(world), ...leninaStreet(world.roads).aprons];
  const sites = locateSignalPoles(world, signals, streetMap);
  assert.ok(sites.vehicles.length >= 4);
  assert.equal(sites.pedestrians.length, crossings.length * 2);
  const allSites = [...sites.vehicles, ...sites.pedestrians];
  const visiblePoles = (await makeStreetProps(world, () => Promise.resolve(), undefined, undefined, streetMap)).root
    .getObjectByName('Traffic signals')!.children;
  assert.equal(visiblePoles.length, allSites.length);
  for (const [i, { pose: { x, z, yaw } }] of allSites.entries()) {
    assert.ok(!onRoad(x, z) && asphalt.every(ring => !insideRing(x, z, ring)), `pole over asphalt at ${x}, ${z}`);
    assert.ok(streetMap.open(x, z, .35));
    const pole = visiblePoles[i];
    assert.deepEqual(pole.position.toArray(), [x, streetMap.elevation(x, z), z]);
    assert.equal(pole.rotation.y, yaw);
  }
  for (const { path, phase } of crossings) {
    const line = walkLine(path.points);
    const ends = sites.pedestrians.filter(site => site.id === path.id);
    assert.deepEqual(ends.map(site => site.end), [0, line.length]);
    assert.ok(ends.every(site => site.phase === phase));
  }
  assert.deepEqual(paint.map(({ id }) => id).sort(), ['way/448509197', 'way/77790910']);
  for (const { stripes } of paint) {
    assert.ok(stripes.length >= 7);
    for (const { a, b, width } of stripes) {
      const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const dx = (b[1] - a[1]) / length * width / 2, dz = (a[0] - b[0]) / length * width / 2;
      for (const [x, z] of [a, b]) for (const side of [-1, 1])
        assert.equal(streetMap.ground(x + dx * side, z + dz * side), 'asphalt');
    }
  }
  for (const { path, phase } of crossings) {
    const line = walkLine(path.points);
    for (let d = 0; d < line.length; d += 0.25) assert.ok(streetMap.open(...line.at(d).point));
    const time = phase === 1 ? 0 : 16;
    assert.equal(junctionSignal(time + 12, phase), 'amber');
    assert.equal(junctionSignal(time + 14, phase), 'red');
    assert.equal(junctionSignal(time + 14, phase ? 0 : 1), 'red');
    assert.equal(advanceWalkLink(line, 0, 0.5, junctionGreen(time + 14, phase)), 0);
    const started = advanceWalkLink(line, 0, 0.5, junctionGreen(time + 1, phase));
    assert.equal(started, 0.5);
    assert.equal(advanceWalkLink(line, started, 0.5, false), 1);
  }
});
import { AnimationClip, AnimationMixer, Box3, Frustum, Group, InstancedMesh, Matrix4 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createZhiguliFleet, carDriverGeometry, carCockpit, carPaintIndex, plateNumber } from '../../packages/render/zhiguli.ts';

test('VAZ fleet loads all three shipped meshes, seats the civilian, pairs plates and batches 45 cars', async t => {
  const glb = (file: string) => {
    const bytes = readFileSync('apps/web/public/' + file + '.glb');
    return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  };
  const cars = await Promise.all([glb('scenery/cars/vaz-2101'), glb('scenery/cars/vaz-2114'), glb('scenery/cars/vaz-21099')]);
  // Test the near-facing panel itself. A ray reaching the opposite door or floor is a hole.
  for (const { scene } of cars) {
    const paint = scene.getObjectByName('paint2')!;
    const glass = scene.getObjectByName('glass2')!;
    const ray = new Raycaster();
    for (const side of [-1, 1]) {
      for (let z = -.84; z < .83; z += .047) for (let y = .358; y < .87; y += .051) {
        ray.set(new Vector3(2 * side, y, z), new Vector3(-side, 0, 0));
        const hit = ray.intersectObject(paint)[0];
        assert.ok(hit && hit.point.x * side > .69, `near door panel is continuous at ${side}, ${y}, ${z}`);
      }
      for (const z of [-.65, .052]) for (const y of [.98, 1.12, 1.21]) {
        ray.set(new Vector3(2 * side, y, z), new Vector3(-side, 0, 0));
        const hit = ray.intersectObject(glass)[0];
        assert.ok(hit && hit.point.x * side > .55, 'lateral window covers the aperture');
      }
    }
    for (let z = -.91; z < .31; z += .053) for (let x = -.53; x < .54; x += .061) {
      ray.set(new Vector3(x, 2, z), new Vector3(0, -1, 0));
      const header = scene === cars[2].scene && z > .27;
      const hit = header ? ray.intersectObjects([paint, glass, scene.getObjectByName('trim2')!])[0]
        : ray.intersectObject(paint)[0];
      assert.ok(hit && hit.point.y > 1.29, `roof panel is continuous at ${x}, ${z}`);
    }
  }
  // On the stock sedan the rubber header (215) and glazing (147) meet the
  // paint (216) on a curve. A paint-only test misses genuine gaps between them.
  for (const lod of [0, 1, 2, 3]) {
    const surfaces = ['paint','trim','glass'].map(name => cars[2].scene.getObjectByName(name + lod)!);
    const ray = new Raycaster();
    for (const z of [.245,.27,.275,.29,.30,.309,.32,.34,.37]) {
      for (const mm of [-530,-500,-450,-400,-300,-200,-100,0,100,200,300,400,450,500,530]) {
        ray.set(new Vector3(mm / 1000, 2, z), new Vector3(0, -1, 0));
        const hit = ray.intersectObjects(surfaces)[0];
        assert.ok(hit && hit.point.y > 1.24, `21099 LOD${lod} header gap at ${mm} mm, ${z} m`);
      }
    }
  }
  const saloon = cars[2].scene.getObjectByName('paint0')!;
  // Axle-calibrated 87-Motors bonnet 85, measured before simplification.
  for (const [z, height] of [[1.12, .9080], [1.43, .8635], [1.75, .7995]]) {
    const hit = new Raycaster(new Vector3(0, 2, z), new Vector3(0, -1, 0)).intersectObject(saloon)[0];
    assert.ok(hit && Math.abs(hit.point.y - height) < .002);
  }
  const { scene, animations } = await glb('people/civilian');
  const body = new Group();
  body.add(scene);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(AnimationClip.findByName(animations, 'Idle')!).play();
  mixer.update(0);
  const bounds = new Box3().setFromObject(scene, true);
  scene.scale.setScalar(1.72 / (bounds.max.y - bounds.min.y));
  scene.position.y = -bounds.min.y * scene.scale.y;
  const driver = carDriverGeometry(body, AnimationClip.findByName(animations, 'Sitting')!);
  assert.ok(driver.userData.gripError.every((n: number) => n < .01));
  driver.computeBoundingBox();
  assert.ok(driver.boundingBox!.max.y * .83 + .131 < 1.34);
  const root = new Group();
  const texts: string[] = [];
  const context = { save() {}, restore() {}, translate() {}, fillRect() {}, fillText(s: string) { texts.push(s); } };
  const canvas = { getContext: () => context };
  const doc = globalThis.document;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  t.after(() => {
    if (doc) Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const fleet = createZhiguliFleet(root, cars, driver, 52);
  assert.equal(new Set(Array.from({ length: 45 }, (_, i) => plateNumber(i))).size, 45);
  assert.equal(texts.filter(s => s === '54').length, 52);
  const eye = new Vector3();
  const frustum = new Frustum();
  frustum.planes.forEach(plane => { plane.constant = 1000; });
  const batches = root.children.filter((obj): obj is InstancedMesh => obj instanceof InstancedMesh);
  const visibleCount = (word: string) => batches.filter(m => m.name.includes(word)).reduce((a,m) => a + m.count, 0);
  for (const distance of [4, 35, 110]) {
    fleet.begin();
    for (let i = 0; i < 45; i++) fleet.place(frustum, eye, i, { x: 0, z: distance, yaw: 0, speed: 4 }, i !== 0, false, .015);
    fleet.end();
    assert.equal(visibleCount('paint'), 45);
    assert.equal(visibleCount('wheel'), 180);
    assert.equal(visibleCount('drivers'), distance === 4 ? 44 : 0);
    assert.equal((root.getObjectByName('Paired traffic plates 54') as Mesh).geometry.drawRange.count, distance < 70 ? 540 : 0);
    const visible = batches.filter(m => m.visible);
    assert.ok(visible.length <= 14);
    assert.equal(visibleCount('VAZ-21099 paint'), Array.from({ length: 45 }, (_, id) => vazModelAt(id-1)).filter(m => m === 2).length);
    assert.equal(new Set(Array.from({ length: 45 }, (_, id) => carPaintIndex(id))).size, 13);
    const tris = visible.reduce((a,m) => a + m.geometry.index!.count / 3 * m.count, 0);
    if (distance === 110) assert.ok(tris < 85000);
    t.diagnostic(JSON.stringify({ distance, tris, batches: visible.length }));
    for (const mesh of visible.filter(m => m.name.includes('glass'))) {
      assert.ok(mesh.material.transparent && mesh.material.opacity < 1 && !mesh.material.depthWrite);
    }
  }
  for (const count of [45, 51]) {
    const distribution = [0,0,0];
    fleet.begin();
    for (let id=1; id<=count; id++) {
      const z = id <= 5 ? 10 : id <= 19 ? 46 : 86;
      fleet.place(frustum, eye, id, { x: 0, z, yaw: 0 }, true, false, .016);
      distribution[vazModelAt(id-1)]++;
    }
    fleet.end();
    assert.deepEqual(distribution, count === 45 ? [18,14,13] : [21,15,15]);
    assert.equal(visibleCount('wheel'), count*4);
    assert.equal(visibleCount('drivers'), 5);
    const visible = batches.filter(m => m.visible);
    const triangles = visible.reduce((n,m) => n+m.geometry.index!.count/3*m.count,0);
    t.diagnostic(JSON.stringify({ count, distribution, triangles, batches: visible.length }));
  }
  const front = batches.find(mesh => mesh.name === 'VAZ-2101 wheel LOD0')!;
  const frame = make().frame();
  fleet.begin();
  fleet.place(frustum, eye, 0, { ...frame, telemetry: { ...frame.telemetry, steeringAngle: .36 } }, true, false, .01);
  fleet.end();
  assert.equal(visibleCount('drivers'), 0, 'the player rig replaces the seated civilian');
  const matrix = new Matrix4();
  const skin = batches.find(mesh => mesh.name === 'VAZ-2101 paint LOD0')!;
  skin.getMatrixAt(0, matrix);
  const cockpit = carCockpit(frame);
  assert.ok(matrix.elements.every((x,i) => Math.abs(x - cockpit.carrier.elements[i]) < 1e-5));
  assert.ok(cockpit.leftHand.x > cockpit.rightHand.x && cockpit.hip.z < cockpit.leftHand.z);
  front.getMatrixAt(0, matrix);
  assert.ok(Math.abs(matrix.elements[12] - vazProfiles[0].wheels[0].x) < .001);
  assert.ok(Math.abs(matrix.elements[14] - sedan.wheelbase / 2) < .001);
  assert.ok(Math.abs(matrix.elements[2]) > .3);
  front.getMatrixAt(2, matrix);
  assert.ok(Math.abs(matrix.elements[2]) < .001);
  for (const model of [0,1,2] as const) {
    const profile = vazProfiles[model];
    const claimed = { ...frame, vehicleId: 'ambient:1', occupied: true, model,
      telemetry: { ...frame.telemetry, bodyPitch: .156, bodyRoll: -.19, bodyHeave: .06 } };
    fleet.begin();
    fleet.place(frustum, eye, 2, claimed, true, false, .01);
    fleet.end();
    const anchored = carCockpit(claimed);
    assert.equal(anchored.model, model);
    assert.equal(visibleCount('drivers'),0);
    const body = batches.find(m => m.visible && m.name.includes(' paint '))!;
    body.getMatrixAt(0, matrix);
    assert.ok(matrix.elements.every((x,i) => Math.abs(x - anchored.carrier.elements[i]) < 1e-5));
    for (let i=0; i<4; i++) {
      front.getMatrixAt(i,matrix);
      const local = new Vector3().setFromMatrixPosition(matrix).applyMatrix4(anchored.carrier.clone().invert());
      assert.ok(Math.abs(local.x - profile.wheels[i].x) < .001);
      assert.ok(Math.abs(local.z - profile.wheels[i].z) < .001);
    }
  }
  fleet.begin();
  fleet.end();
  assert.ok(batches.every(m => !m.visible));
});
