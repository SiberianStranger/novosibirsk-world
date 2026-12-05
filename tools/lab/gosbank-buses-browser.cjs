const assert = require('node:assert/strict');

const site = { x: 24, z: -125, yaw: -Math.PI / 2, cameraYaw: -Math.PI / 2 };
const observationSeconds = 80;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function penetration(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  return Math.min(...[a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2].map(axis => {
    const reach = ({ yaw }) => 5.2 * Math.abs(Math.cos(axis - yaw)) + 1.24 * Math.abs(Math.sin(axis - yaw));
    return reach(a) + reach(b) - Math.abs(dx * Math.sin(axis) + dz * Math.cos(axis));
  }));
}

module.exports = async ({ begin, pause, save, writeSave, importFile, probe, capture, waitFor, resize }) => {
  await resize(720, 480);
  await begin();
  await pause();
  const { rigidWalker, ...standing } = (await save()).snapshot;
  await importFile(await writeSave('gosbank-traffic-observer', { ...standing, ...site,
    velocityX: 0, velocityZ: 0, cameraPitch: .10 }));
  const opening = await probe();
  assert.ok(distance(opening, site) < 1, 'the save placed the player beside the Gosbank crossing');
  assert.equal(opening.people.mesh, 'civilian.glb');
  const start = opening.passenger.clock;
  const reports = new Map();
  const contacts = new Map();
  const congestion = [];
  let lastSample = -Infinity;
  let fleetFrame;
  let peakCrowd = 0;
  let peakCars = 0;
  let nextReport = 20;
  const end = await waitFor(`${observationSeconds} simulated seconds of ordinary traffic at Gosbank`, async () => {
    const state = await probe();
    assert.equal(state.phase, 'walk');
    const time = state.passenger.clock - start;
    if (time - lastSample < .28) return false;
    lastSample = time;
    peakCrowd = Math.max(peakCrowd, state.people.people);
    peakCars = Math.max(peakCars, state.cityPhysics.vehicles.filter(car => car.id.startsWith('ambient/')).length);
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
      const ahead = site.x - pose.x;
      return ahead > 2 && distance(site, pose) < 70 && Math.abs(site.z - pose.z) < .6 * ahead + 8;
    }))
      fleetFrame = await capture('gosbank-buses-near-crossing');
    if (time >= nextReport) {
      console.log('GOSBANK_BUS_SAMPLE ' + JSON.stringify({ time, peakCrowd, peakCars, buses: fleet.length }));
      nextReport += 20;
    }
    return time >= observationSeconds ? time : false;
  }, 900000);
  const moving = [...reports.values()].filter(bus => bus.native && bus.travel >= 24);
  assert.ok(peakCars >= 3 && peakCrowd > 0, 'ordinary traffic and the regional pedestrian crowd were present');
  assert.ok(moving.length >= 3, `three native buses must continue through the area ${JSON.stringify([...reports.values()])}`);
  assert.deepEqual(congestion, [], 'a bus held its position through consecutive signal phases');
  assert.ok(fleetFrame, 'the crossing was observed with two buses nearby');
  const endFrame = await capture('gosbank-buses-after-flow');
  console.log('GOSBANK_BUS_FLOW ' + JSON.stringify({ seconds: end, peakCars, peakCrowd, moving, fleetFrame, endFrame }));
};
