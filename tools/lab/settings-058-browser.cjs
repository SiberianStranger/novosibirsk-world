const assert = require('node:assert/strict');

module.exports = async function checkSettings({begin,pause,mouse,key,probe,evaluate,capture,save,writeSave,importFile,waitFor}) {
  const visible = id => evaluate(`document.getElementById('${id}').checkVisibility({checkVisibilityCSS:true})`);
  const focus = id => evaluate(`document.getElementById('${id}').focus()`);
  const arrowDown = () => key('ArrowDown','ArrowDown',40);
  const click = async id => {
    await evaluate(`document.getElementById('${id}').scrollIntoView({block:'nearest'})`);
    await mouse(id);
  };
  await begin();
  assert.equal(await visible('lang'),false);
  assert.equal(await visible('sound'),false);
  assert.ok(await evaluate("document.getElementById('pause').getBoundingClientRect().left < innerWidth / 4"));
  await capture('settings-hidden-during-play');
  await pause();
  await click('settings');
  assert.ok(await visible('lang') && await visible('sound'));
  await click('lang');
  assert.equal(await evaluate('document.documentElement.lang'),'en');
  await click('sound');
  assert.equal(await evaluate("document.getElementById('sound').getAttribute('aria-pressed')"),'false');
  await click('environment-label');
  await focus('daylight-minute');
  await key('Home','Home',36);
  await focus('weather-mode');
  await key('Home','Home',36);
  await arrowDown();
  await arrowDown();
  await focus('weather-quality');
  await key('Home','Home',36);
  await waitFor('the controls set midnight rain and local low lighting',async()=>{
    const state=(await probe()).environment;
    return state.minuteOfDay===0 && !state.running && state.mode==='rain' && state.quality==='low';
  });
  await capture('settings-menu-midnight-rain');
  await click('settings');
  const exported=await save();
  assert.deepEqual(exported.snapshot.environment,{minuteOfDay:0,mode:'rain',running:false});
  await click('settings');
  await focus('weather-quality');
  await key('End','End',35);
  await waitFor('the new display quality is local',async()=>(await probe()).environment.quality==='high');
  await click('diagnostics-setting');
  await click('settings');
  await importFile(exported.filename);
  const weather=await waitFor('the saved atmosphere renders outdoors with the local quality',async()=>{
    const state=(await probe()).environment;
    return state.minuteOfDay===0 && state.mode==='rain' && state.rainIntensity===1 &&
      state.solarAltitude<0 && state.quality==='high' && state.nightLighting>.5 && state;
  });
  await capture('settings-restored-rain-at-night');
  await pause();
  const {snapshot}=await save();
  const {driving,rigidWalker,vehicleDeck,flightBase,jumpOrigin,dropping,...street}=snapshot;
  const {rigid,...car}=driving;
  await importFile(await writeSave('debug-turbo-parked-car',{
    ...street,x:car.x,z:car.z,yaw:car.yaw,cameraYaw:car.yaw,velocityX:0,velocityZ:0,jumpElapsed:0,
    driving:{...car,speed:0,occupied:true},
  }));
  await waitFor('the debug turbo is offered behind the wheel',()=>visible('turbo'));
  await key('KeyT','t',84);
  assert.equal(await evaluate("document.getElementById('turbo').getAttribute('aria-pressed')"),'true');
  await mouse('turbo');
  assert.equal(await evaluate("document.getElementById('turbo').getAttribute('aria-pressed')"),'false');
  console.log('SETTINGS_058 '+JSON.stringify({portable:exported.snapshot.environment,quality:weather.quality,
    night:weather.nightLighting}));
};
