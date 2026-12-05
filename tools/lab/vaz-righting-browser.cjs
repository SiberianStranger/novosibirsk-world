const assert = require('node:assert/strict');

module.exports = async ({ begin, pause, save, importFile, writeSave, evaluate, key, probe, capture, resize, waitFor }) => {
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
};
