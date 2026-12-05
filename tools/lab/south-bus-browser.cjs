const assert = require('node:assert/strict');

module.exports = async ({ begin, pause, save, writeSave, importFile, probe, capture, waitFor, key }) => {
  await begin();
  await pause();
  const { rigidWalker, ...seed } = (await save()).snapshot;
  const x = 11321.71, z = 20774.72, yaw = 0.6705;
  await importFile(await writeSave('tsvetnoy-platform', {
    ...seed, x, z, yaw, cameraYaw: yaw, cameraPitch: -.04, velocityX: 0, velocityZ: 0,
  }));
  const service = state => state.buses.find(bus => bus.route === '8' && bus.destination.includes('Главный') && !bus.partial);
  const staged = await waitFor('native through bus 8 opens at historic Tsvetnoy platform', async () => {
    const state = await probe();
    const bus = service(state);
    return bus?.open && state.cityPhysics.vehicles.some(body => body.id === 'scheduled/' + bus.slot) ? state : false;
  }, 75000);
  console.log('NATIVE_SOUTH_BUS_STAGED ' + JSON.stringify({ bus: service(staged), action: staged.transitAction, x: staged.x, z: staged.z }));
  await capture('south-native-bus-boarding');
  assert.equal(staged.transitAction, 'board');
  await key('KeyE', 'e', 69);
  await waitFor('passenger aboard the through bus', async () => (await probe()).passenger.scene === 'bus', 18000);
  const moving = await waitFor('bus leaves the platform with the player aboard', async () => {
    const state = await probe();
    return state.passenger.scene === 'bus' && service(state)?.speed > 2 ? state : false;
  }, 75000);
  await pause();
  const riding = await save();
  assert.equal(riding.snapshot.passenger.ambientBus.routeNumber, '8');
  assert.ok(riding.snapshot.passenger.ambientBus.distance > 1);
  assert.ok(riding.snapshot.passenger.ambientBus.physical);
  await importFile(riding.filename);
  await waitFor('file restores occupancy and motion of the same through bus', async () => {
    const state = await probe();
    return state.passenger.scene === 'bus' && service(state)?.speed > 1;
  }, 35000);
  await capture('south-native-bus-restored');
  console.log('NATIVE_SOUTH_BUS_RESTORED ' + JSON.stringify({ x: moving.x, z: moving.z, bus: riding.snapshot.passenger.ambientBus }));
};
