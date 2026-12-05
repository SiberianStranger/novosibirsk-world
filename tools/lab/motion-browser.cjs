const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const back = ['KeyS', 's', 83];
const right = ['KeyD', 'd', 68];
const walk = ['ShiftLeft', 'Shift', 16];
const cases = [
  { name: 'walk-oblique', keys: [walk, back, right], bearing: 135, targetSpeed: 1.52 },
  { name: 'run-front', keys: [back], bearing: 180, targetSpeed: 4.2 },
  { name: 'run-side', keys: [right], bearing: 90, targetSpeed: 4.2 },
  { name: 'run-oblique', keys: [back, right], bearing: 135, targetSpeed: 4.2 },
  { name: 'sprint-side', keys: [right], bearing: 90, targetSpeed: 7.4 },
  { name: 'sprint-oblique', keys: [back, right], bearing: 135, targetSpeed: 7.4,
    start: { x: 72, z: -149.2 } },
];

async function checkMotion({ probe, begin, pause, save, writeSave, importFile, key, holdKey, capture, evaluate, waitFor }) {
  await begin();
  await pause();
  const base = (await save()).snapshot;
  const { rigidWalker, ...street } = base;
  // The centre of the paved apron gives the sprint room in every tested
  // direction. Camera and facing are ordinary save settings.
  const checkpoint = { ...street, x: 63, z: -143.2, cameraDistance: 3.35, cameraPitch: 0.18,
    velocityX: 0, velocityZ: 0, jumpElapsed: 0, sprintRemaining: 0, sprintRecovery: 0 };
  const hold = (keys, action) => keys.length
    ? holdKey(...keys[0], () => hold(keys.slice(1), action))
    : action();
  const bearing = state => {
    const yaw = state.yaw - state.cameraYaw;
    return Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw))) * 180 / Math.PI;
  };
  const traveled = (first, next) => Math.hypot(next.x - first.x, next.z - first.z);
  const stateSummary = state => ({ tick: state.tick, x: state.x, z: state.z, yaw: state.yaw,
    speed: state.speed, angularSeparation: bearing(state), camera: state.cameraPosition,
    physics: state.pedestrianPhysics?.mode });
  const trace = {};
  const output = process.env.NSK_BROWSER_CAPTURES;
  if (output) await mkdir(output, { recursive: true });

  function snapshotAtGait(motion, previous) {
    const target = JSON.stringify({ x: previous.x, z: previous.z, tick: previous.tick + 5,
      speed: motion.targetSpeed, bearing: motion.bearing });
    return evaluate(`new Promise(resolve => requestAnimationFrame(() => {
      const target = ${target};
      const state = window.nskProbe();
      const yaw = state.yaw - state.cameraYaw;
      const bearing = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw))) * 180 / Math.PI;
      const moving = state.tick >= target.tick && Math.hypot(state.x - target.x, state.z - target.z) > .1;
      const atGait = Math.abs(state.speed - target.speed) < .18 && Math.abs(bearing - target.bearing) < 5;
      if (!moving || !atGait || state.phase !== 'walk' || state.overlay || state.jumpElapsed !== 0 ||
          state.pedestrianPhysics?.mode !== 'standing') { resolve(null); return; }
      const {tick,x,z,yaw: facing,cameraYaw,speed,cameraPosition,pedestrianPhysics} = state;
      const image = document.querySelector('#world').toDataURL('image/png');
      resolve({ state: {tick,x,z,yaw: facing,cameraYaw,speed,cameraPosition,pedestrianPhysics:{mode:pedestrianPhysics.mode}}, image });
    }))`);
  }

  for (const motion of cases) {
    const pose = { ...checkpoint, ...motion.start };
    const filename = await writeSave(motion.name, pose);
    await importFile(filename);
    const start = await probe();
    assert.ok(traveled(pose, start) < 0.15, 'ordinary save restored the starting point');
    trace[motion.name] = [];
    if (motion.targetSpeed > 5) await key('KeyR', 'r', 82);
    await hold(motion.keys, async () => {
      let previous = start;
      for (let frame = 0; frame < 3; frame++) {
        const sample = await waitFor(`${motion.name} movement, frame ${frame + 1}`,
          () => snapshotAtGait(motion, previous), 30000).catch(async failure => {
          throw new Error(`${failure.message}: ${JSON.stringify(stateSummary(await probe()))}`, { cause: failure });
        });
        const bytes = Buffer.from(sample.image.split(',')[1], 'base64');
        assert.ok(bytes.length > 5000, `${motion.name} has no rendered frame`);
        if (output) await writeFile(join(output, `${motion.name}-${frame + 1}.png`), bytes);
        const image = { bytes: bytes.length, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20),
          sha256: createHash('sha256').update(bytes).digest('hex') };
        trace[motion.name].push({ state: stateSummary(sample.state), image });
        previous = sample.state;
      }
    });
    assert.equal(new Set(trace[motion.name].map(frame => frame.image.sha256)).size, 3);
    await waitFor('the player brakes back to idle', async () => (await probe()).speed < 0.03);
    await pause();
  }
  await importFile(await writeSave('motion-square', checkpoint));
  await key('KeyC', 'c', 67);
  await waitFor('ordinary C enters squat', async () => (await probe()).squatting);
  await capture('squat');
  await key('KeyC', 'c', 67);
  await waitFor('ordinary C stands again', async () => !(await probe()).squatting);
  if (output) await writeFile(join(output, 'motion.json'), JSON.stringify(trace, null, 2));
  console.log('Verified walking, running and sprinting at steady speeds with three moving views, release to idle and C squat.');
}

module.exports = checkMotion;
