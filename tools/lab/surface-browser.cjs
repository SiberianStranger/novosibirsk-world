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
    const {snapshot:p, canvasImage} = await evaluate(`new Promise(resolve => requestAnimationFrame(() => {
      const canvas = document.querySelector('canvas#world');
      const {x,z,tick,walkingGround,cameraPosition,cameraYaw,cameraPitch,cameraProjection,cameraView,aircraft,regional,calls,triangles} = window.nskProbe();
      resolve({snapshot:{x,z,tick,walkingGround,cameraPosition,cameraYaw,cameraPitch,cameraProjection,cameraView,aircraft,regional,calls,triangles},
        canvasImage:canvas.toDataURL('image/png')});
    }))`, 60000);
    const bytes=Buffer.from(canvasImage.split(',')[1],'base64');
    assert.ok(bytes.length > 5000, 'Game canvas must contain a complete rendered frame');
    if (process.env.NSK_BROWSER_CAPTURES) {
      const directory = path.resolve(process.env.NSK_BROWSER_CAPTURES);
      await fs.mkdir(directory, {recursive: true});
      await fs.writeFile(path.join(directory, name + '.png'),bytes);
    }
    report.push({name, tick: p.tick, position: [p.x, p.z], walkingGround: p.walkingGround,
      camera: p.cameraPosition, cameraYaw: p.cameraYaw, cameraPitch: p.cameraPitch,
      cameraProjection: p.cameraProjection, cameraView: p.cameraView,
      aircraft: p.aircraft, regional: p.regional, calls: p.calls, triangles: p.triangles,
      width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),
      sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')});
    console.log('SURFACE_FRAME ' + JSON.stringify({name, position:[p.x,p.z], camera:p.cameraPosition, calls:p.calls,triangles:p.triangles}));
  };
  try {
    const legs=[[42,80,-545,.65],[75,380,-820,.83],[110,650,-1150,.81],[-1500,260,2010,.8]];
    for (const [x, y, z, pitch] of legs) {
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
        if (x===-1500) {
          await waitFor('flight crossed the live terrain tile boundary', () => evaluate(
            'window.nskProbe().aircraft.z > 2048'), 150000);
          await still('flight-260-tile-crossing');
        }
      });
      await pause();
    }
    const x = 24, z = -267, yaw = -Math.PI + .18;
    await importFile(await writeSave('surfaces-at-university', {...seed, x, z, yaw,
      cameraYaw: yaw, cameraPitch: .15, velocityX: 0, velocityZ: 0, rigidWalker: undefined}));
    await still('university-walking-start');
    await capture('university-hud');
    const start = await probe();
    await holdKey('KeyW', 'w', 87, async () => {
      await waitFor('walking along the university frontage', () => evaluate(
        `Math.hypot(window.nskProbe().x-(${start.x}), window.nskProbe().z-(${start.z})) > 4`), 150000);
      await still('university-walking-motion');
    });
    assert.ok(report.at(-1).walkingGround >= -.051);
    await pause();
    await importFile(await writeSave('surfaces-at-city-hall', {...seed, x:86.6, z:40, yaw,
      cameraYaw:yaw,cameraPitch:.18,velocityX:0,velocityZ:0,rigidWalker:undefined}));
    await still('city-hall-walking');
    await capture('city-hall-hud');
  } finally {
    if (process.env.NSK_BROWSER_CAPTURES) {
      const directory = path.resolve(process.env.NSK_BROWSER_CAPTURES);
      await fs.mkdir(directory, {recursive: true});
      await fs.writeFile(path.join(directory, 'surface-motion.json'), JSON.stringify(report, null, 2) + '\n');
    }
  }
};
