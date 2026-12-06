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

  const x = -39.5, z = -182, yaw = Math.PI;
  for (const [label, minuteOfDay] of [['noon',720], ['late-evening',1380]]) {
    await pause();
    await importFile(await writeSave('ordinary-coop-' + label, {
      ...street, x, z, yaw, cameraYaw:yaw, cameraPitch:.10, velocityX:0, velocityZ:0, jumpElapsed:0,
      driving:{...car,speed:0,occupied:false}, environment:{minuteOfDay,mode:'clear',running:false},
    }));
    const lit = await waitFor('normal Co-operative streetscape at ' + label,async()=>{
      const state=await probe(), windows=state.environment.photoLighting, generic=state.environment.genericLighting;
      return state.environment.outdoor && windows?.materials > 0 && generic?.materials > 0 &&
        (label === 'noon' ? generic.strength === 0 : generic.strength > .45) && state.environment.minuteOfDay === minuteOfDay &&
        (label === 'noon' ? windows.strength === 0 : windows.strength > .45) &&
        state.pedestrianPhysics?.grounded && Math.hypot(state.x-x,state.z-z) < 1 && windows;
    });
    const frameIntervals = await evaluate(`new Promise(resolve => {
      const intervals = [];
      let previous;
      function frame(time) {
        if (previous !== undefined) intervals.push(time - previous);
        previous = time;
        if (intervals.length < 8) requestAnimationFrame(frame);
        else resolve(intervals);
      }
      requestAnimationFrame(frame);
    })`,60000);
    const sorted = [...frameIntervals].sort((a,b)=>a-b);
    const {calls,triangles,environment} = await probe();
    console.log('ORDINARY_COOP_LIGHTING ' + JSON.stringify({label,...lit,calls,triangles,
      generic:environment.genericLighting,
      medianFrameMs:(sorted[3]+sorted[4])/2,frameIntervals}));
    await capture('ordinary-coop-' + label);
  }
};
