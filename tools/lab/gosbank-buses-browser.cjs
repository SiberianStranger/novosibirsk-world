const assert = require('node:assert/strict');

const gosbank = { x: 24, z: -125, yaw: -Math.PI / 2, cameraYaw: -Math.PI / 2 };
const cityHall = { x: 48, z: 20, yaw: Math.PI / 2, cameraYaw: Math.PI / 2 };
const observationSeconds = 80;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function penetration(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  return Math.min(...[a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2].map(axis => {
    const reach = ({ yaw }) => 5.2 * Math.abs(Math.cos(axis - yaw)) + 1.24 * Math.abs(Math.sin(axis - yaw));
    return reach(a) + reach(b) - Math.abs(dx * Math.sin(axis) + dz * Math.cos(axis));
  }));
}

module.exports = async ({ begin, pause, save, writeSave, importFile, probe, capture, waitFor, resize, key, holdKey }, atCityHall = false) => {
  const site = atCityHall ? cityHall : gosbank, name = atCityHall ? 'city-hall' : 'gosbank';
  await resize(720, 480);
  await begin();
  await pause();
  const { rigidWalker, ...standing } = (await save()).snapshot;
  await importFile(await writeSave(`${name}-traffic-observer`, { ...standing, ...site,
    velocityX: 0, velocityZ: 0, cameraPitch: .10 }));
  const opening = await probe();
  assert.ok(distance(opening, site) < 1, `the save placed the player beside ${name}`);
  assert.equal(opening.people.mesh, 'civilian.glb');
  const start = opening.passenger.clock;
  const reports = new Map();
  const contacts = new Map();
  const congestion = [];
  let lastSample = -Infinity;
  let fleetFrame;
  let peakCrowd = 0;
  let peakCars = 0;
  const movingCars = new Set();
  const movingCarModels = new Set();
  let nextReport = 20;
  const end = await waitFor(`${observationSeconds} simulated seconds of ordinary traffic at ${name}`, async () => {
    const state = await probe();
    assert.equal(state.phase, 'walk');
    const time = state.passenger.clock - start;
    if (time - lastSample < .28) return false;
    lastSample = time;
    peakCrowd = Math.max(peakCrowd, state.people.people);
    const cars = state.cityPhysics.vehicles.filter(car => car.id.startsWith('ambient/'));
    peakCars = Math.max(peakCars, cars.length);
    for (const car of cars) if (Math.abs(car.speed) > 1) {
      movingCars.add(car.id);
      if (car.model !== undefined) movingCarModels.add(car.model);
    }
    const fleet = state.buses.filter(bus => distance(site, bus.pose) < 94);
    const native = new Set(state.cityPhysics.vehicles.map(body => body.id));
    const touched = new Set();
    for (const [index, bus] of fleet.entries()) {
      for (const other of fleet.slice(index + 1)) {
        if (distance(bus.pose, other.pose) > 11) continue;
        const depth = penetration(bus.pose, other.pose);
        if (depth <= .20) continue;
        const id = `${bus.slot}/${other.slot}`;
        touched.add(id);
        const first = contacts.get(id) ?? time;
        contacts.set(id, first);
        assert.ok(time - first < .65, `overlapping bus bodies ${id} at ${time.toFixed(2)} s ${JSON.stringify([bus.pose, other.pose])}`);
      }
      let report = reports.get(bus.slot);
      if (!report) {
        report = { slot: bus.slot, route: bus.route, first: bus.pose, entered: time, pose: bus.pose, time,
          anchor: bus.pose, heldSince: time, longestWait: 0, travel: 0, native: false };
        reports.set(bus.slot, report);
      }
      report.native ||= native.has(`scheduled/${bus.slot}`);
      if (time - report.time < 1.5) {
        const step = distance(report.pose, bus.pose);
        assert.ok(step <= 15 * (time - report.time) + 1, `discontinuous traffic pose ${bus.slot}`);
        report.travel += step;
      }
      report.pose = bus.pose;
      report.time = time;
      if (distance(report.anchor, bus.pose) >= 1.2) {
        report.anchor = bus.pose;
        report.heldSince = time;
      } else if (time - report.heldSince > report.longestWait) {
        report.longestWait = time - report.heldSince;
        if (report.longestWait > 64) congestion.push({ slot: bus.slot, time, x: bus.pose.x, z: bus.pose.z });
      }
    }
    for (const id of contacts.keys()) if (!touched.has(id)) contacts.delete(id);
    if (!fleetFrame && fleet.length >= 2 && fleet.some(({ pose }) => {
      const dx = pose.x - site.x, dz = pose.z - site.z;
      const ahead = Math.sin(site.yaw) * dx + Math.cos(site.yaw) * dz;
      const side = Math.cos(site.yaw) * dx - Math.sin(site.yaw) * dz;
      return ahead > 2 && distance(site, pose) < 70 && Math.abs(side) < .6 * ahead + 8;
    }))
      fleetFrame = await capture(`${name}-buses-near-crossing`);
    if (time >= nextReport) {
      console.log('CENTRAL_BUS_SAMPLE ' + JSON.stringify({ site: name, time, peakCrowd, peakCars, buses: fleet.length }));
      nextReport += 20;
    }
    return time >= observationSeconds && (atCityHall ? movingCars.size >= 3 : peakCars >= 3) && fleetFrame ? time : false;
  }, 900000);
  const moving = [...reports.values()].filter(bus => bus.native && bus.travel >= 24);
  assert.ok((atCityHall ? movingCars.size >= 3 : peakCars >= 3) && peakCrowd > 0,
    'ordinary traffic and the regional pedestrian crowd were present');
  assert.ok(moving.length >= 3, `three native buses must continue through the area ${JSON.stringify([...reports.values()])}`);
  assert.deepEqual(congestion, [], 'a bus held its position through consecutive signal phases');
  assert.ok(fleetFrame, 'the crossing was observed with two buses nearby');
  const endFrame = await capture(`${name}-buses-after-flow`);
  console.log('CENTRAL_BUS_FLOW ' + JSON.stringify({ site: name, seconds: end, peakCars, peakCrowd,
    uniqueMovingCars: movingCars.size, movingCarModels: [...movingCarModels].sort(), moving, fleetFrame, endFrame }));

  if (atCityHall) return;
  // Driver side of the first published route 8 curb. The bus must arrive and settle normally.
  await pause();
  await importFile(await writeSave('scheduled-bus-driver-side', { ...standing, x: -107.10, z: -197.15,
    yaw: -0.35, cameraYaw: -0.35, velocityX: 0, velocityZ: 0, cameraPitch: .1 }));
  const offered = await waitFor('the ordinary driver door of a stopped route 8 bus offers control', async () => {
    const state = await probe();
    const bus = state.buses.find(bus => bus.slot === 0 && bus.route === '8' && bus.open && Math.abs(bus.speed) < .18);
    const native = state.cityPhysics.vehicles.find(body => body.id === 'scheduled/0');
    return bus && native && state.transitAction === 'drive-bus' && { bus, native };
  },160_000);
  await key('KeyE','e',69);
  const entered = await waitFor('E hands control of the same native scheduled bus to the player', async () => {
    const state = await probe();
    return state.driving.occupied && state.physicalDrive?.id === offered.native.id && state;
  },55_000);
  const moved = await holdKey('KeyW','w',87,() => waitFor('normal W drives the acquired route 8 bus', async () => {
    const state = await probe();
    return state.physicalDrive?.id === offered.native.id && state.driving.speed > 1 && distance(entered,state) > 1 && state;
  },100_000));
  await capture('route-eight-driver-takeover');
  await pause();
  const driving = await save();
  assert.equal(driving.snapshot.passenger?.bus?.scheduledSlot,offered.bus.slot);
  await importFile(driving.filename);
  const resumed = await waitFor('ordinary save import preserves driving the acquired native bus', async () => {
    const state = await probe();
    return state.driving.occupied && state.physicalDrive?.id === offered.native.id && state;
  });
  assert.ok(distance(resumed,moved) < 12);
};
