const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function checkFacadeWalk({ begin, pause, save, writeSave, importFile, probe,
  holdKey, simulatedTime, capture }) {
  await begin();
  await pause();
  const standing = (await save()).snapshot;
  const plan = process.argv[4] ? JSON.parse(await fs.readFile(path.join('tools/lab', process.argv[4]), 'utf8')) : [
    { id: 'university-balconies', start: [4.5, -306], look: [22, -309.1], pitch: -.17, direction: ['KeyD', 'd', 68] },
    { id: 'city-hall', start: [75, 21], look: [84.9, 19.2], pitch: -.13, direction: ['KeyD', 'd', 68] },
    { id: 'arcade', start: [-66, -211], look: [-68.7, -220], pitch: -.12, direction: ['KeyA', 'a', 65] },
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
        await simulatedTime(215);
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
