const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function checkFacadeWalk({ begin, pause, save, writeSave, importFile, probe,
  holdKey, simulatedTime, capture }) {
  await begin();
  await pause();
  const standing = (await save()).snapshot;
  const plan = [
    { id: 'university-balconies', start: [11, -302], look: [21.45, -294.7], pitch: .37, direction: ['KeyD', 'd', 68] },
    { id: 'city-hall', start: [75, 19.0], look: [84.9, 20], pitch: .19, direction: ['KeyD', 'd', 68] },
    { id: 'arcade', start: [-74, -210], look: [-78.1, -221.3], pitch: .10, direction: ['KeyA', 'a', 65] },
  ];
  const results = [];
  for (const [index, {id, start: [x,z], look: [toX,toZ], pitch, direction}] of plan.entries()) {
    if (index) await pause();
    const yaw = Math.atan2(toX - x, toZ - z);
    await importFile(await writeSave(id, {...standing, x, z, yaw, cameraYaw: yaw, cameraPitch: pitch,
      cameraDistance: 2.9, velocityX: 0, velocityZ: 0}));
    await simulatedTime(220);
    const from = await probe();
    const frames = [];
    await holdKey(...direction, async () => {
      for (let i = 0; i < 4; i++) {
        await simulatedTime(340);
        const live = await probe();
        const frame = await capture(`${id}-${i + 1}`);
        frames.push({x: live.x, z: live.z, sha256: frame.sha256});
      }
    });
    const to = await probe();
    assert.ok(Math.hypot(to.x-from.x,to.z-from.z)>2, `${id}: normal movement did not carry the camera along the wall`);
    assert.equal(new Set(frames.map(frame=>frame.sha256)).size,frames.length);
    results.push({id, from:{x:from.x,z:from.z}, to:{x:to.x,z:to.z}, frames});
  }
  const output = process.env.NSK_BROWSER_CAPTURES;
  if (output) await fs.writeFile(path.join(output,'facade-walk.json'),JSON.stringify(results,null,2));
  console.log(JSON.stringify(results));
};
