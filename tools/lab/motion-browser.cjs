const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const back = ['KeyS', 's', 83];
const right = ['KeyD', 'd', 68];
const walk = ['ShiftLeft', 'Shift', 16];
const cases = [
  { name: 'walk-oblique', keys: [walk, back, right], bearing: 135, targetSpeed: 1.52, movingSpeed: 1.15 },
  { name: 'run-front', keys: [back], bearing: 180, targetSpeed: 4.2, movingSpeed: 3 },
  { name: 'run-side', keys: [right], bearing: 90, targetSpeed: 4.2, movingSpeed: 3 },
  { name: 'run-oblique', keys: [back, right], bearing: 135, targetSpeed: 4.2, movingSpeed: 3 },
  { name: 'sprint-side', keys: [right], bearing: 90, targetSpeed: 7.4, movingSpeed: 5.3 },
  { name: 'sprint-oblique', keys: [back, right], bearing: 135, targetSpeed: 7.4, movingSpeed: 5.3,
    start: { x: 72, z: -149.2 } },
];

async function checkMotion({ probe, begin, pause, save, writeSave, importFile, key, holdKey, capture, waitFor }) {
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
        const before = await waitFor(`${motion.name} movement, frame ${frame + 1}`, async () => {
          const state = await probe();
          return state.tick >= previous.tick + 5 && traveled(previous, state) > 0.1 &&
            Math.abs(state.speed - motion.targetSpeed) < 0.18 &&
            Math.abs(bearing(state) - motion.bearing) < 5 &&
            state.phase === 'walk' && !state.overlay && state.jumpElapsed === 0 && state;
        }, 30000).catch(async failure => {
          throw new Error(`${failure.message}: ${JSON.stringify(stateSummary(await probe()))}`, { cause: failure });
        });
        const image = await capture(`${motion.name}-${frame + 1}`);
        const after = await probe();
        // The physical capsule can briefly lose horizontal speed while a
        // screenshot is encoding. Require ongoing movement at the same gait.
        assert.ok(after.speed >= motion.movingSpeed && after.pedestrianPhysics?.mode === 'standing',
          `The player left the gait during ${motion.name} capture: ${JSON.stringify(stateSummary(after))}`);
        assert.ok(Math.abs(bearing(after) - motion.bearing) < 5);
        trace[motion.name].push({ before: stateSummary(before), after: stateSummary(after), image });
        previous = before;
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
  if (process.env.NSK_BROWSER_CAPTURES) {
    await mkdir(process.env.NSK_BROWSER_CAPTURES, { recursive: true });
    await writeFile(join(process.env.NSK_BROWSER_CAPTURES, 'motion.json'), JSON.stringify(trace, null, 2));
  }
  console.log('Verified walking, running and sprinting at steady speeds with three moving views, release to idle and C squat.');
}

module.exports = checkMotion;
