const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function checkSurfaces({probe, begin, holdKey, pause, save, writeSave, importFile,
  evaluate, capture, resize, waitFor}) {
  const report = [];
  await resize(900, 600);
  await begin();
  await pause();
  const seed = (await save()).snapshot;
  const still = async name => {
    const p = await probe();
    const frame = await capture(name);
    report.push({name, tick: p.tick, position: [p.x, p.z], walkingGround: p.walkingGround,
      camera: p.cameraPosition, cameraYaw: p.cameraYaw, cameraPitch: p.cameraPitch,
      aircraft: p.aircraft, regional: p.regional, calls: p.calls, triangles: p.triangles,
      width: frame.width, height: frame.height, sha256: frame.sha256});
    console.log('SURFACE_FRAME ' + JSON.stringify(report.at(-1)));
  };
  try {
    for (const [x, y, z, pitch] of [[42, 80, -545, .65], [75, 380, -820, .83], [110, 650, -1150, .81]]) {
      const aircraft = {...seed.aircraft, x, y, z, yaw: 0, pitch: 0, roll: 0, rpm: 1, running: true,
        occupied: true, grounded: false, velocityX: 0, velocityY: 0, velocityZ: 4};
      await importFile(await writeSave('surfaces-' + y, {...seed, x, z, yaw: 0,
        cameraYaw: 0, cameraPitch: pitch, aircraft, rigidWalker: undefined}));
      await waitFor('flight overview and airborne mode at ' + y, () => evaluate(
        'window.nskProbe().regional.overview.resident.length > 0 && window.nskProbe().aircraft.occupied'), 150000);
      let previous = (await probe()).aircraft.z;
      await holdKey('KeyW', 'w', 87, async () => {
        for (let i = 0; i < 8; i++) {
          await waitFor('moving camera at ' + y + ' frame ' + i, () => evaluate(
            `window.nskProbe().aircraft.z > ${previous + 3}`), 150000);
          await still(`flight-${y}-${i}`);
          const sample = report.at(-1);
          assert.ok(sample.aircraft.occupied && !sample.aircraft.grounded && sample.aircraft.z > previous);
          previous = sample.aircraft.z;
        }
      });
      await pause();
    }
    const x = 52, z = -220;
    await importFile(await writeSave('surfaces-at-university', {...seed, x, z, yaw: Math.PI,
      cameraYaw: Math.PI, cameraPitch: .15, velocityX: 0, velocityZ: 0, rigidWalker: undefined}));
    await still('university-walking-start');
    const start = await probe();
    await holdKey('KeyW', 'w', 87, async () => {
      await waitFor('walking along the university frontage', () => evaluate(
        `Math.hypot(window.nskProbe().x-${start.x}, window.nskProbe().z-${start.z}) > 4`), 150000);
      await still('university-walking-motion');
    });
    assert.ok(report.at(-1).walkingGround >= -.051);
  } finally {
    if (process.env.NSK_BROWSER_CAPTURES) {
      const directory = path.resolve(process.env.NSK_BROWSER_CAPTURES);
      await fs.mkdir(directory, {recursive: true});
      await fs.writeFile(path.join(directory, 'surface-motion.json'), JSON.stringify(report, null, 2) + '\n');
    }
  }
};
