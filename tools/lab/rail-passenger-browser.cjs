const assert = require('node:assert/strict');
const southDispatch = require('../../tests/fixtures/rail-south-dispatch-177.json');

const city = { run: 'city-emu', carId: 'city-emu/7', to: 'Пригородный Простор', point: [-1672.6241, -769.0616], yaw: 2.02050 };
const south = { run: 'south-emu', carId: 'south-emu/3', to: 'Черепаново', point: [-1655.9930, -732.4906], yaw: 2.02050 };
const walk = [['KeyW','w',87],['KeyS','s',83],['KeyA','a',65],['KeyD','d',68]];

module.exports = async function checkRailPassenger({ begin, pause, save, writeSave, importFile, probe, holdKey,
  waitFor, capture, key, evaluate, resize, mouse }, direction = 'city') {
  const route = direction === 'south' ? south : city;
  await resize(768,512);
  await begin();
  await pause();
  if (direction === 'city') {
    // Use the shipped low tier on a SwiftShader runner for the long continuous trip.
    await mouse('settings');
    await evaluate("document.getElementById('environment-label').scrollIntoView({block:'nearest'})");
    await mouse('environment-label');
    await evaluate("document.getElementById('weather-quality').focus()");
    await key('Home','Home',36);
    await waitFor('the browser uses low lighting quality for the continuous journey', async () =>
      (await probe()).environment.quality === 'low');
    await evaluate("document.getElementById('settings').scrollIntoView({block:'nearest'})");
    await mouse('settings');
  }
  const { rigidWalker, vehicleDeck, rail, tramRide, ...street } = (await save()).snapshot;
  await importFile(await writeSave('rail-platform-approach', {
    ...street, x: route.point[0], z: route.point[1], yaw: route.yaw, cameraYaw: route.yaw, velocityX: 0, velocityZ: 0,
    ...(direction === 'south' ? { rail: { service: southDispatch } } : {}),
  }));
  let lastReport = 0;
  async function observe(label, accept, timeout) {
    let latest;
    return waitFor(label,async () => {
      const state = await probe(), car = state.railRide?.car, train = state.railTrains.find(item => item.id === route.run);
      const dispatch = state.railDispatch?.trains.find(item => item.id === route.run);
      latest = { sim: state.railDispatch?.time ?? state.passenger.clock, tick: state.tick,
        distance: train?.distance, speed: train?.speed, stop: train?.stop?.name, next: train?.next?.name,
        destination: train?.destination, doors: car?.doors, run: dispatch,
        x: state.x, z: state.z, region: state.regional.resident, bridge: state.railBridge };
      if (Date.now() - lastReport > 25_000) {
        lastReport = Date.now();
        console.log('RAIL_PROGRESS ' + JSON.stringify({ label, ...latest }));
      }
      return accept(state,train);
    },timeout).catch(error => { throw new Error(error.message + ' ' + JSON.stringify(latest),{cause:error}); });
  }
  const dwelling = await observe('released ED4M door at the historic berth',(state,train) => {
    assert.equal(state.railRide,undefined,'the checkpoint starts outside the train');
    return train?.stop?.name === 'Новосибирск-Главный' && train.speed < .05 && train.cars.some(car =>
      car.id === route.carId && Object.values(car.doors).some(open => open > .9)) && train;
  }, 300_000);
  assert.equal(dwelling.destination,route.to);
  const firstDistance = dwelling.distance;
  await capture(direction + '-platform-open-door');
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
  assert.equal(boarded.railRide.car.id, route.carId);
  await capture(direction + '-vestibule');

  // Route movement through the ordinary camera-relative WASD controls.
  async function toward(x, z, ready) {
    let last;
    for (let i = 0; i < 38; ++i) {
      const state = await probe();
      if (ready?.(state)) return state;
      const { rider } = state.railRide;
      const dx = x-rider.x, dz = z-rider.z, distance = Math.hypot(dx,dz);
      // One slow frame can consume .2 simulated seconds (31 cm of walking).
      // The aisle and door allow this clearance on both sides of the target.
      if (!ready && distance < .18) return;
      last = { x: rider.x, z: rider.z, yaw: state.cameraYaw, distance };
      const s = Math.sin(state.cameraYaw), c = Math.cos(state.cameraYaw);
      const forward = dx*s + dz*c, left = dx*c - dz*s;
      const index = Math.abs(forward) >= Math.abs(left) ? (forward > 0 ? 0 : 1) : left > 0 ? 2 : 3;
      await holdKey(...walk[index], () => waitFor('rail aisle movement', async () => {
        const state = await probe();
        if (ready?.(state)) return true;
        const p = state.railRide?.rider;
        if (!p) return false;
        return Math.hypot(p.x-rider.x,p.z-rider.z) >= Math.min(.17,distance*.32);
      }, 15_000));
    }
    assert.fail('Could not walk to the aisle target ' + JSON.stringify({ x, z, last }));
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

  const movement = await observe('same seated player travels out of the station',state => {
    assert.equal(state.railRide?.car.id,seated.railRide.car.id);
    return state.railRide.train.speed > 3 && state.railRide.train.distance - firstDistance > 100 && state;
  },600_000);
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

  if (direction === 'south') {
    await key('KeyF','f',70);
    const standing = await waitFor('stand in the moving southbound carriage', async () => {
      const {railRide} = await probe();
      return railRide?.car.id === saved.rider.carId && !railRide.rider.seat && railRide;
    });
    const {rider,car,train} = standing;
    const index = train.cars.findIndex(item=>item.id===car.id);
    const adjacent = [train.cars[index-1]?.id,train.cars[index+1]?.id].filter(Boolean);
    await toward(0,rider.z);
    const end = rider.z < 0 ? -11.1 : 11.1;
    const crossed = await toward(0,end,state=>Boolean(state.railRide && state.railRide.car.id!==car.id));
    assert.equal(crossed.railRide.train.id,train.id);
    assert.ok(adjacent.includes(crossed.railRide.car.id));
    assert.ok(crossed.railRide.train.speed>2 && crossed.railRide.train.distance>train.distance);
    assert.equal(crossed.railRide.rider.gangway,undefined);
    await capture('south-moving-adjacent-carriage');
    console.log('RAIL_GANGWAY '+JSON.stringify({
      run:train.id,from:car.id,to:crossed.railRide.car.id,speed:crossed.railRide.train.speed,
      distance:crossed.railRide.train.distance-train.distance,
    }));
  }

  if (direction === 'city') {
    const witnessed = await observe('the same moving carriage crosses the active Ob railway bridge',state => {
      assert.equal(state.railRide?.car.id,saved.rider.carId);
      return state.railBridge && state.railRide.train.speed > 2 && state;
    }, 1_800_000);
    assert.ok(witnessed.railRide.train.distance - firstDistance > 2_000);
    assert.notDeepEqual(witnessed.regional.resident,restored.regional.resident);
    await capture('rail-bridge-moving');
    await observe('the same train leaves the bridge',state => {
      return state.railRide?.car.id === saved.rider.carId && !state.railBridge &&
        state.railRide.train.distance > witnessed.railRide.train.distance + 350 && state;
    },360_000);
    await key('KeyF','f',70);
    const upright = await waitFor('F stands up in the same carriage after crossing', async () => {
      const state = await probe();
      return state.railRide?.car.id === saved.rider.carId && !state.railRide.rider.seat && state;
    });
    assert.equal(upright.railRide.car.id, city.carId);
    // Only this carriage's front right vestibule reaches the mapped deck at Zhilmassiv.
    const vestibule = 9.05;
    await toward(0, vestibule);
    const afterBridge = await observe('this carriage opens its vestibule at a platform beyond the bridge', state => {
      assert.equal(state.railRide?.car.id, saved.rider.carId);
      const { train, car } = state.railRide;
      return train.stop?.name === 'Жилмассив' && train.speed < .05 &&
        car.doors['front-right'] > .9 && state;
    },720_000);
    const atDoor = await toward(1.141,vestibule,state => {
      const ride = state.railRide;
      return !ride || (ride.car.id === saved.rider.carId && ride.train.stop?.name === 'Жилмассив' &&
        (ride.canExit || ride.rider.transition?.alighting));
    });
    if (atDoor.railRide?.canExit && !atDoor.railRide.rider.transition) await key('KeyE','e',69);
    const alighted = await waitFor('ordinary alighting lands on the platform from the same train', async () => {
      const state = await probe();
      return !state.railRide && state.pedestrianPhysics?.grounded &&
        Math.hypot(state.x-afterBridge.x,state.z-afterBridge.z) < 4 && state;
    },60_000);
    await capture('rail-west-bank-alighted');
    await pause();
    const platformSave = await save();
    assert.equal(platformSave.snapshot.rail?.rider, undefined);
    await importFile(platformSave.filename);
    const reopened = await waitFor('ordinary file import restores the west-bank platform', async () => {
      const state = await probe();
      return !state.railRide && state.pedestrianPhysics?.grounded && state;
    });
    assert.ok(Math.hypot(reopened.x-alighted.x,reopened.z-alighted.z) < .35);
  }
  console.log('RAIL_BROWSER_PASSENGER ' + JSON.stringify({ run: route.run, car: saved.rider.carId,
    destination: route.to, seated: saved.rider.seat, moving: movement.railRide.train.speed,
    firstDistance, restoredDistance: restored.railRide.train.distance }));
};
