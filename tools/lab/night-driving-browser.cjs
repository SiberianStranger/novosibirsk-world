const assert = require('node:assert/strict');

module.exports = async function checkNightDriving({begin,pause,save,writeSave,importFile,probe,evaluate,holdKey,capture,waitFor}) {
  await begin();
  await pause();
  const {driving,rigidWalker,vehicleDeck,...street} = (await save()).snapshot;
  const {rigid,...car} = driving;
  const camera = state => state.cameraPosition;
  const frameIntervals = () => evaluate(`new Promise(resolve => {
    const intervals = [];
    let previous, frames = 0;
    function frame(now) {
      if (frames++ > 2) intervals.push(now-previous);
      previous=now;
      if (intervals.length < 8) requestAnimationFrame(frame);
      else resolve(intervals);
    }
    requestAnimationFrame(frame);
  })`,60000);
  const south = {x:11816.240717,z:18679.729776,yaw:.67615776745};
  for (const [mode,minute,location] of [
    ['clear',1380],['rain',1380],['fog',1380],['clear',1380,south],['clear',720],
  ]) {
    const night = minute === 1380;
    const name = location ? 'ordinary-night-lavrentyeva' : night ? 'ordinary-night-'+mode : 'ordinary-day-clear';
    const {x,z,yaw} = location ?? car;
    const checkpoint = await writeSave(name, {
      ...street,x,z,yaw,cameraYaw:yaw,velocityX:0,velocityZ:0,jumpElapsed:0,
      driving:{...car,x,z,yaw,speed:0,occupied:true}, environment:{minuteOfDay:minute,mode,running:false},
    });
    const comparison = {};
    for (const enabled of [false,true]) {
      const label = enabled ? 'lighting' : 'baseline';
      await evaluate('window.nskSetRoadLightingPass('+enabled+')');
      await importFile(checkpoint);
      const state = await waitFor('the ordinary driver renders '+mode+' '+label, async () => {
        const state = await probe();
        const environment = state.environment;
        const lights = environment.roadLighting;
        if (!lights || lights.enabled !== enabled) return false;
        return state.driving.occupied && state.physicalDrive?.wheels.some(wheel => wheel.planted) &&
          environment.outdoor && environment.mode === mode && environment.minuteOfDay === minute &&
          (night ? environment.nightLighting > .5 : environment.nightLighting < .05) &&
          (!location || Math.hypot(state.driving.x-x,state.driving.z-z)<2 &&
            (!enabled || lights.pools >= 3 && environment.localLights?.lamps > 0)) &&
          (enabled && night ? lights.beams >= 2 && lights.active &&
            (mode === 'clear' || lights.fogTriangles > 0) : lights.beams === 0 && !lights.active) && state;
      }, 90000);
      const intervals = await frameIntervals();
      const sorted = [...intervals].sort((a,b)=>a-b);
      const shot = await capture(name+'-'+label);
      comparison[label] = {camera:camera(state), pose:[state.driving.x,state.driving.z,state.driving.yaw],
        lights:state.environment.roadLighting,localLights:state.environment.localLights,calls:state.calls,triangles:state.triangles,
        sha256:shot.sha256,medianFrameMs:(sorted[3]+sorted[4])/2,frameIntervals:intervals};
      if (!enabled) await pause();
    }
    assert.ok(Math.hypot(...comparison.baseline.camera.map((value,i)=>value-comparison.lighting.camera[i]))<.5,
      JSON.stringify(comparison));
    if (!night) {
      console.log('ORDINARY_DAY_DRIVE '+JSON.stringify(comparison));
      break;
    }
    assert.notEqual(comparison.baseline.sha256, comparison.lighting.sha256, name+' road lighting pass produced no pixel change');
    const [originX,originZ,originYaw] = comparison.lighting.pose;
    const turning = await holdKey('KeyW','w',87,()=>holdKey('KeyD','d',68,()=>waitFor('ordinary steering changes the occupied car heading',async()=>{
      const state=await probe(), car=state.driving, lights=state.environment.roadLighting;
      return Math.hypot(car.x-originX,car.z-originZ)>1 && Math.abs(Math.sin(car.yaw-originYaw))>.08 &&
        lights.enabled && lights.beams>0 && (!location || lights.pools>0) && {x:car.x,z:car.z,yaw:car.yaw,lights};
    }, 45000)));
    await capture(name+'-turn');
    console.log('ORDINARY_NIGHT_DRIVE '+JSON.stringify({mode,site:location?'lavrentyeva':'centre',...comparison,turning}));
    await pause();
  }
};
