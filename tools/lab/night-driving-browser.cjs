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
  for (const [mode,minute] of [['clear',1380],['rain',1380],['fog',1380],['clear',720]]) {
    const night = minute === 1380;
    const name = night ? 'ordinary-night-'+mode : 'ordinary-day-clear';
    const checkpoint = await writeSave(name, {
      ...street,x:car.x,z:car.z,yaw:car.yaw,cameraYaw:car.yaw,velocityX:0,velocityZ:0,jumpElapsed:0,
      driving:{...car,speed:0,occupied:true}, environment:{minuteOfDay:minute,mode,running:false},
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
          (enabled && night ? lights.beams >= 2 && lights.active : lights.beams === 0 && !lights.active) && state;
      }, 90000);
      const intervals = await frameIntervals();
      const sorted = [...intervals].sort((a,b)=>a-b);
      comparison[label] = {camera:camera(state), pose:[state.driving.x,state.driving.z,state.driving.yaw],
        lights:state.environment.roadLighting,calls:state.calls,triangles:state.triangles,
        medianFrameMs:(sorted[3]+sorted[4])/2,frameIntervals:intervals};
      await capture(name+'-'+label);
      if (!enabled) await pause();
    }
    assert.ok(Math.hypot(...comparison.baseline.camera.map((value,i)=>value-comparison.lighting.camera[i]))<.5,
      JSON.stringify(comparison));
    if (!night) {
      console.log('ORDINARY_DAY_DRIVE '+JSON.stringify(comparison));
      break;
    }
    const [x,z,yaw] = comparison.lighting.pose;
    const turning = await holdKey('KeyW','w',87,()=>holdKey('KeyD','d',68,()=>waitFor('ordinary steering changes the occupied car heading',async()=>{
      const state=await probe(), car=state.driving, lights=state.environment.roadLighting;
      return Math.hypot(car.x-x,car.z-z)>1 && Math.abs(Math.sin(car.yaw-yaw))>.08 &&
        lights.enabled && lights.beams>0 && {x:car.x,z:car.z,yaw:car.yaw,lights};
    }, 45000)));
    await capture(name+'-turn');
    console.log('ORDINARY_NIGHT_DRIVE '+JSON.stringify({mode,...comparison,turning}));
    await pause();
  }
};
