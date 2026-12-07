const assert = require('node:assert/strict');
const {points} = require('../../tests/fixtures/kamen-approach.json');

module.exports = async function checkDebugTurbo({begin,pause,save,writeSave,importFile,probe,key,holdKey,evaluate,mouse,capture,waitFor}) {
  const [a, b] = [points[55], points[61]];
  const yaw = Math.atan2(b[0]-a[0], b[1]-a[1]);
  // Place the stopped car inside the straight part of r-54_61.
  const x = a[0] + 900 * Math.sin(yaw) - 1.6 * Math.cos(yaw);
  const z = a[1] + 900 * Math.cos(yaw) + 1.6 * Math.sin(yaw);
  await begin();
  await pause();
  await mouse('settings');
  await evaluate("document.getElementById('diagnostics-setting').scrollIntoView({block:'nearest'})");
  await mouse('diagnostics-setting');
  await waitFor('debug controls are enabled through Settings',async()=>(await probe()).diagnosticsEnabled);
  await evaluate("document.getElementById('settings').scrollIntoView({block:'nearest'})");
  await mouse('settings');
  const {driving, rigidWalker, vehicleDeck, ...street} = (await save()).snapshot;
  const {rigid, ...car} = driving;
  await importFile(await writeSave('debug-turbo-kamen-01k-02', {
    ...street, x, z, yaw, cameraYaw:yaw, velocityX:0, velocityZ:0, jumpElapsed:0,
    driving:{...car, x, z, yaw, speed:0, model:0, occupied:true},
  }));
  const supported = state => state.physicalDrive?.wheels.filter(wheel => wheel.planted).length >= 2;
  const stopped = await holdKey('Space',' ',32, () => waitFor('the normal vehicle settles on 01K-02', async () => {
    const state = await probe();
    return supported(state) && Math.abs(state.driving.speed) < .01 &&
      Math.hypot(state.driving.x-x,state.driving.z-z) < 2 && state;
  }, 60000));
  await holdKey('Space',' ',32, async () => {
    await key('KeyT','t',84);
    await waitFor('T enables the normal turbo control',async()=>
      await evaluate("document.getElementById('turbo').getAttribute('aria-pressed')") === 'true');
  });
  let peak = 0;
  const moving = await holdKey('KeyW','w',87, () => waitFor('T and W accelerate along the mapped road', async () => {
    const state = await probe();
    const {x:cx,z:cz,speed} = state.driving;
    const along = (cx-x)*Math.sin(yaw) + (cz-z)*Math.cos(yaw);
    const across = (cx-x)*Math.cos(yaw) - (cz-z)*Math.sin(yaw);
    peak = Math.max(peak, speed*3.6);
    assert.ok(Math.abs(across)<5 && along<1700, JSON.stringify({along,across,peak}));
    const speedometer = Number(await evaluate("document.getElementById('speed-value').textContent"));
    return supported(state) && speed*3.6 >= 193 && speed*3.6 <= 201 &&
      speedometer >= 193 && speedometer <= 201 && {along,across,peak,speedometer};
  }, 480000));
  await capture('debug-turbo-kamen-01k-02');
  console.log('DEBUG_TURBO_01K02 '+JSON.stringify({initialKmh:stopped.driving.speed*3.6,...moving}));
};
