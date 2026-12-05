const assert = require('node:assert/strict');

const city = { run: 'city-emu', to: 'Пригородный Простор', point: [-1634.3593, -689.4636], yaw: 2.03831 };
const south = { run: 'south-emu', to: 'Черепаново', point: [-1655.9930, -732.4906], yaw: 2.02050 };
const walk = [['KeyW','w',87],['KeyS','s',83],['KeyA','a',65],['KeyD','d',68]];

module.exports = async function checkRailPassenger({ begin, pause, save, writeSave, importFile, probe, holdKey,
  waitFor, capture, key, evaluate }, direction = 'city') {
  const route = direction === 'south' ? south : city;
  await begin();
  await pause();
  const { rigidWalker, vehicleDeck, rail, tramRide, ...street } = (await save()).snapshot;
  await importFile(await writeSave('rail-platform-approach', {
    ...street, x: route.point[0], z: route.point[1], yaw: route.yaw, cameraYaw: route.yaw, velocityX: 0, velocityZ: 0,
  }));
  const dwelling = await waitFor('released ED4M door at the historic berth', async () => {
    const state = await probe();
    return state.railTrains.find(train => train.id === route.run && train.cars.some(car =>
      car.id === route.run + '/3' && Object.values(car.doors).some(open => open > .9)));
  }, direction === 'south' ? 660_000 : 70_000);
  const firstDistance = dwelling.distance;
  const compact = ({x,z,yaw,cameraYaw,walkingFeet,walkingGround,railBoarding,railTrains,tick}) => ({x,z,yaw,cameraYaw,
    walkingFeet,walkingGround,tick, cue: railBoarding && { door: railBoarding.door.id, points: railBoarding.points },
    train: railTrains.find(train => train.id === route.run) });
  const beforeBoarding = compact(await probe());
  await holdKey(...walk[0], () => waitFor('walking through the open train door', async () =>
    (await probe()).railRide?.train.id === route.run, 45_000)).catch(async error => {
    console.error('RAIL_DOOR ' + JSON.stringify({ before: beforeBoarding, after: compact(await probe()) }));
    await capture(direction + '-door-failed');
    throw error;
  });
  const boarded = await waitFor('player and stock loaded in the vestibule', async () => {
    const state = await probe();
    return state.railRide && !state.railRide.rider.transition && state.railCarVisible && state;
  }, 90_000);
  assert.equal(boarded.railRide.car.id, route.run + '/3');
  await capture(direction + '-vestibule');

  // Route movement through the ordinary camera-relative WASD controls.
  async function toward(x, z) {
    for (let i = 0; i < 38; ++i) {
      const state = await probe(), { rider } = state.railRide;
      const dx = x-rider.x, dz = z-rider.z, distance = Math.hypot(dx,dz);
      if (distance < .11) return;
      const s = Math.sin(state.cameraYaw), c = Math.cos(state.cameraYaw);
      const forward = dx*s + dz*c, left = dx*c - dz*s;
      const index = Math.abs(forward) >= Math.abs(left) ? (forward > 0 ? 0 : 1) : left > 0 ? 2 : 3;
      await holdKey(...walk[index], () => waitFor('rail aisle movement', async () => {
        const p = (await probe()).railRide.rider;
        return Math.hypot(p.x-rider.x,p.z-rider.z) >= Math.min(.17,distance*.32);
      }, 15_000));
    }
    assert.fail('Could not walk to the aisle target');
  }

  const lobby = boarded.railRide.rider;
  await toward(0,lobby.z);
  await toward(0,Math.sign(lobby.z)*6.9);
  const seat = await waitFor('free ED4M seat within reach', async () => (await probe()).railSeatAvailable);
  assert.ok(seat);
  await key('KeyF','f',70);
  const seated = await waitFor('F seats the playable character', async () => {
    const state = await probe();
    if (state.railRide?.rider.seat && state.railCarVisible) return state;
  });
  const contacts = await evaluate('window.nskTramSeatContacts?.()');
  assert.ok(contacts?.player.legs.every(leg => Math.abs(leg.sole) < .06));
  await capture(direction + '-player-seated');

  const movement = await waitFor('same seated player travels out of the station', async () => {
    const state = await probe();
    assert.equal(state.railRide?.car.id,seated.railRide.car.id);
    return state.railRide.train.speed > 3 && state.railRide.train.distance - firstDistance > 100 && state;
  },180_000);
  await pause();
  const checkpoint = await save();
  const saved = checkpoint.snapshot.rail;
  assert.equal(saved.rider.carId,movement.railRide.car.id);
  assert.equal(saved.rider.seat,seated.railRide.rider.seat);
  await importFile(checkpoint.filename);
  const restored = await waitFor('ordinary file import restores the moving train', async () => {
    const state = await probe();
    return state.railRide?.rider.seat === saved.rider.seat && state.railCarVisible && state;
  },60_000);
  assert.equal(restored.railRide.car.id,saved.rider.carId);
  assert.equal(restored.railRide.train.direction,movement.railRide.train.direction);
  assert.ok(Math.hypot(restored.railRide.world.x-checkpoint.snapshot.x,restored.railRide.world.z-checkpoint.snapshot.z) < 18);
  await capture(direction + '-moving-restore');

  if (direction === 'city') {
    const witnessed = await waitFor('the same moving carriage crosses the active Ob railway bridge', async () => {
      const state = await probe();
      assert.equal(state.railRide?.car.id,saved.rider.carId);
      return state.railBridge && state.railRide.train.speed > 2 && state;
    }, 1_440_000);
    assert.ok(witnessed.railRide.train.distance - firstDistance > 2_000);
    assert.notDeepEqual(witnessed.regional.resident,restored.regional.resident);
    await capture('rail-bridge-moving');
    await waitFor('the same train leaves the bridge', async () => {
      const state = await probe();
      return state.railRide?.car.id === saved.rider.carId && !state.railBridge &&
        state.railRide.train.distance > witnessed.railRide.train.distance + 350 && state;
    },360_000);
  }
  console.log('RAIL_BROWSER_PASSENGER ' + JSON.stringify({ run: route.run, car: saved.rider.carId,
    destination: route.to, seated: saved.rider.seat, moving: movement.railRide.train.speed,
    firstDistance, restoredDistance: restored.railRide.train.distance }));
};
