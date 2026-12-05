const assert = require('node:assert/strict');

const carId = 'tram-2-1';
const walk = ['KeyW', 'w', 87];
const normalize = yaw => Math.atan2(Math.sin(yaw), Math.cos(yaw));

module.exports = async function checkTramNetwork({ begin, pause, save, writeSave, importFile, probe, holdKey, waitFor, capture }) {
  await begin();
  await pause();
  const { rigidWalker, vehicleDeck, tramRide, ...street } = (await save()).snapshot;
  // Permskaya Street, near the default route 2 berth.
  await importFile(await writeSave('left-bank-berth', {
    ...street, x: -4164.0, z: 5462.8, yaw: 3.1, cameraYaw: 3.1, velocityX: 0, velocityZ: 0,
  }));
  const stopped = await waitFor('left-bank route 2 car at its berth', async () => {
    const state = await probe();
    return state.trams.find(car => car.id === carId && car.speed < .05 && car.usableDoors.length > 0);
  }, 45000);
  assert.equal(stopped.model, '71-605');
  const door = stopped.usableDoors[Math.floor(stopped.usableDoors.length / 2)];
  const yaw = normalize(stopped.yaw + Math.PI / 2);
  await capture('tram-2-berth');
  await pause();
  await importFile(await writeSave('tram-2-street-approach', {
    ...street, x: door.x, z: door.z, yaw, cameraYaw: yaw, velocityX: 0, velocityZ: 0,
  }));
  await holdKey(...walk, () => waitFor('walk through the real route 2 door', async () =>
    (await probe()).tramRide?.frame.id === carId, 25000));
  await capture('tram-2-boarded');
  const boarded = await probe();
  let reportAt = 0, latest;
  const moving = await waitFor('route 2 departs in the city', async () => {
    const state = await probe();
    const ride = state.tramRide;
    assert.equal(ride?.frame.id, carId, 'the passenger remains aboard until departure');
    const simulated = state.passenger.clock - boarded.passenger.clock;
    latest = { simulated, track: ride.frame.s, speed: ride.frame.speed, doors: ride.frame.doors,
      nearTrams: state.trams.map(({ id, x, z, speed }) => ({ id, x, z, speed })),
      nearbyBuses: state.buses.filter(bus => Math.hypot(bus.pose.x - ride.frame.x, bus.pose.z - ride.frame.z) < 35),
      region: state.regional.resident };
    if (Date.now() - reportAt > 15000) {
      console.log('TRAM2_DEPARTURE ' + JSON.stringify(latest));
      reportAt = Date.now();
    }
    assert.ok(simulated < 85, 'route 2 stays at the berth for 85 simulated seconds');
    return ride?.frame.id === carId && ride.frame.speed > 2 && ride;
  }, 240000).catch(error => { throw new Error(error.message + ' ' + JSON.stringify(latest), { cause: error }); });
  assert.equal(moving.frame.route, '2');
  await pause();
  const checkpoint = await save();
  assert.equal(checkpoint.snapshot.tramRide.car, carId);
  await importFile(checkpoint.filename);
  const restored = await waitFor('the moving route 2 save restores', async () => {
    const ride = (await probe()).tramRide;
    return ride?.frame.id === carId && Math.abs(ride.frame.s - checkpoint.snapshot.tramRide.motion.s) < 5 && ride;
  });
  await capture('tram-2-moving-restore');
  console.log('TRAM2_PROOF ' + JSON.stringify({
    id: carId, route: restored.frame.route, stop: stopped.stop.label,
    movingSpeed: moving.frame.speed, savedDistance: checkpoint.snapshot.tramRide.motion.s,
    restoredDistance: restored.frame.s,
  }));
};
