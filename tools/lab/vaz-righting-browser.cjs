const assert = require('node:assert/strict');

module.exports = async ({ begin, pause, save, importFile, writeSave, evaluate, key, holdKey, probe, capture, resize, waitFor }) => {
  await resize(860, 580);
  await begin();
  await pause();
  const { rigidWalker, ...street } = (await save()).snapshot;
  const parked = street.driving;
  const id = `owned/${parked.vehicleId}`;
  const yaw = parked.yaw;
  const location = { x: parked.x + Math.cos(yaw) * 1.85, z: parked.z - Math.sin(yaw) * 1.85 };
  const side = -Math.PI / 2, a = Math.sin(yaw / 2), b = Math.cos(yaw / 2);
  const s = Math.sin(side / 2), c = Math.cos(side / 2);
  const zero = { x: 0, y: 0, z: 0 };
  const rigid = { y: .88, steering: 0, orientation: { x: a * s, y: a * c, z: b * s, w: b * c },
    velocity: zero, angularVelocity: zero };
  await importFile(await writeSave('vaz-side-parked', { ...street, ...location,
    yaw: yaw - Math.PI / 2, cameraYaw: yaw - Math.PI / 2, velocityX: 0, velocityZ: 0,
    driving: { ...parked, occupied: false, speed: 0, model: 0, rigid } }));
  const native = state => state.cityPhysics.vehicles.find(car => car.id === id);
  await waitFor('sideways VAZ and the normal P hint', async () => {
    const state = await probe(), car = native(state);
    if (!car || Math.abs(car.upright) > .48 || !state.pedestrianPhysics?.grounded) return false;
    return evaluate("document.querySelector('#interact-hint').textContent.startsWith('P')");
  }, 65000);
  const before = await probe();
  assert.equal(before.diagnosticsEnabled, false);
  assert.equal(before.driving.occupied, false);
  await key('KeyE', 'e', 69);
  const afterE = await waitFor('the ordinary E press is consumed while the VAZ remains on its side', async () => {
    const state = await probe();
    return state.cityPhysics.ticks >= before.cityPhysics.ticks + 8 && state;
  }, 30000);
  assert.equal(afterE.driving.occupied, false);
  assert.ok(Math.abs(native(afterE).upright) < .48);
  assert.equal(await evaluate("document.querySelector('#interact-hint').textContent.startsWith('P')"), true);
  await capture('vaz-side-righting-prompt');
  await key('KeyP', 'p', 80);
  const after = await waitFor('same VAZ on its tyres after ordinary P', async () => {
    const state = await probe(), car = native(state);
    return car && car.upright > .9 && car.wheels.filter(wheel => wheel.planted).length === 4 && state;
  }, 75000);
  assert.equal(after.driving.vehicleId, parked.vehicleId);
  assert.equal(after.driving.model, 0);
  assert.equal(after.driving.occupied, false);
  assert.ok(Math.hypot(after.driving.x - before.driving.x, after.driving.z - before.driving.z) < 3);
  await capture('vaz-righted-with-four-contacts');
  console.log('VAZ_RIGHTING ' + JSON.stringify({ before: native(before).upright, after: native(after).upright,
    id, contacts: native(after).wheels.filter(wheel => wheel.planted).length }));

  await pause();
  // A straight mapped northbound avenue lane, sampled at z≈−441 in the
  // traffic laboratory. The imported speed is just the initial condition.
  const approach = { x: -17.26, z: -441.19, yaw: -2.9659 };
  const speed = 100 / 3.6, heading = approach.yaw;
  await importFile(await writeSave('vaz-avenue-steering', { ...street, ...approach,
    cameraYaw: heading, velocityX: 0, velocityZ: 0,
    driving: { ...parked, ...approach, occupied: true, speed, model: 0, rigid: {
      y: .56, steering: 0, orientation: { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) },
      velocity: { x: speed * Math.sin(heading), y: 0, z: speed * Math.cos(heading) }, angularVelocity: zero,
    } } }));
  const straight = await waitFor('the 2101 rolling with its four tyres on the avenue', async () => {
    const frame = (await probe()).physicalDrive;
    return frame && frame.speed > 25 && frame.wheels.every(wheel => wheel.planted) && frame;
  }, 50000);
  const steered = await holdKey('KeyD', 'd', 68, () => waitFor('ordinary D changes the trajectory at road speed', async () => {
    const frame = (await probe()).physicalDrive;
    if (!frame) return false;
    const yawChange = Math.atan2(Math.sin(frame.yaw - straight.yaw), Math.cos(frame.yaw - straight.yaw));
    return frame.speed > 23 && Math.abs(yawChange) > .026 && Math.abs(frame.wheels[0].steering) > .01 && frame;
  }, 45000));
  assert.equal(steered.id, straight.id);
  assert.ok(steered.impact < .25);
  assert.ok(steered.wheels.slice(2).every(wheel => wheel.steering === 0));
  console.log('VAZ_SPEED_STEERING ' + JSON.stringify({ initialSpeed: straight.speed, speed: steered.speed,
    yawChange: steered.yaw - straight.yaw, steering: steered.wheels.slice(0, 2).map(wheel => wheel.steering) }));
  await capture('vaz-steering-at-road-speed');
};
