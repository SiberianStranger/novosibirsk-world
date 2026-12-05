const assert = require('node:assert/strict');

module.exports = async function checkAircraft({probe,begin,key,holdKey,pause,save,writeSave,importFile,
  evaluate,capture,waitFor}) {
  const trace=[];
  const record=async label=>{
    const p=await probe();
    trace.push({label,tick:p.tick,aircraft:p.aircraft,player:[p.x,p.z],camera:p.cameraPosition});
    console.log('Mi-2',label,JSON.stringify(trace.at(-1)));
    return p;
  };
  const until=async(label,expression)=>{
    try {return await waitFor(label,()=>evaluate(expression),150000);}
    catch(error){await record('failed '+label);await capture('failure');throw error;}
  };
  const hold=(code,k,v,label,expression)=>holdKey(code,k,v,()=>until(label,expression));
  await begin();await pause();
  const seed=(await save()).snapshot;
  const a=seed.aircraft;
  const door={x:a.x+2*Math.cos(a.yaw)+1.5*Math.sin(a.yaw),z:a.z-2*Math.sin(a.yaw)+1.5*Math.cos(a.yaw)};
  const yaw=Math.atan2(-9,-12);
  const start={...seed,x:door.x+9,z:door.z+12,yaw,cameraYaw:yaw,cameraPitch:.06,locale:'en',
    velocityX:0,velocityZ:0,rigidWalker:undefined};
  await importFile(await writeSave('opera-yard-approach',start));
  const stand=await record('approach');
  await capture('01-opera-yard-walking');
  await hold('KeyW','w',87,'walking to the cabin door',"document.querySelector('#interact-hint').textContent.includes('Board Mi-2')");
  const at=await record('at door');
  assert.ok(Math.hypot(at.x-stand.x,at.z-stand.z)>8);
  await key('KeyE','e',69);
  await until('pilot occupied','window.nskProbe().aircraft.occupied');
  await capture('02-boarded');
  await key('KeyI','i',73);
  await until('rotor spun up','window.nskProbe().aircraft.rpm >= .99');
  await hold('ShiftLeft','Shift',16,'climb above the roof','window.nskProbe().aircraft.y > 65');
  const hovering=await record('hover');
  await hold('ArrowLeft','ArrowLeft',37,'independent horizontal orbit',
    `Math.abs(window.nskProbe().cameraYaw-${hovering.cameraYaw})>.45`);
  await hold('ArrowUp','ArrowUp',38,'independent pitch',
    `window.nskProbe().cameraPitch>${hovering.cameraPitch+.18}`);
  const orbit=await record('free orbit');
  assert.ok(Math.abs(orbit.aircraft.yaw-hovering.aircraft.yaw)<.01);
  assert.ok(Math.hypot(orbit.x-hovering.x,orbit.z-hovering.z)<.2);
  await hold('KeyZ','z',90,'left pedal turn','window.nskProbe().aircraft.yaw > .52');
  assert.ok(Math.abs((await probe()).cameraYaw-orbit.cameraYaw)<.01);
  await hold('KeyX','x',88,'right pedal turn','window.nskProbe().aircraft.yaw < .10');
  await until('aerial overview present','window.nskProbe().regional.overview.resident.length > 0');
  assert.ok((await probe()).regional.flight.range > 1400);
  await capture('03-flight-over-opera');
  await pause();
  const saved=await save();assert.ok(saved.snapshot.aircraft.occupied && saved.snapshot.aircraft.y>60);
  await importFile(saved.filename);
  const restored=await record('airborne save restored');
  assert.ok(Math.hypot(restored.x-saved.snapshot.x,restored.z-saved.snapshot.z)<.4 && restored.aircraft.y>60);
  await hold('KeyW','w',87,'forward cyclic','window.nskProbe().aircraft.velocityZ > 4');
  const moving=await probe();
  await key('KeyE','e',69);
  await until('exit into free fall','!window.nskProbe().aircraft.occupied && window.nskProbe().pedestrianPhysics?.foot.y>40');
  await hold('KeyD','d',68,'the player banks independently while falling',`(() => {
    const p=window.nskProbe(), body=p.pedestrianPhysics;
    return body?.mode==='standing' && body.bailoutSeed?.bank>.22 && p.playerPresentation?.fall?.staged;
  })()`);
  await capture('04-controlled-freefall');
  await until('contact transfers the controlled pose into native ragdoll',`(() => {
    const p=window.nskProbe(), body=p.pedestrianPhysics;
    return body?.mode==='falling' && body.orientations?.torso && Math.abs(p.cameraPosition[1]-body.foot.y)<7;
  })()`);
  await capture('04-physical-impact');
  await until('standing after impact','window.nskProbe().pedestrianPhysics?.mode==="standing" && window.nskProbe().pedestrianPhysics.grounded');
  const after=await record('recovered');
  assert.ok(after.aircraft.y<moving.aircraft.y-5 && !after.aircraft.running);
  await pause();
  // Place the approach over a mapped 9.77 m roof, then fly the actual descent.
  const level={pitchRate:0,rollRate:0,yawRate:0,heldCyclic:0,longitudinalCyclic:0,lateralCyclic:0,rotorLoad:9.81};
  const overRoof={...saved.snapshot.aircraft,...level,x:340.57,z:-13.01,y:45,yaw:-.16,
    pitch:0,roll:0,velocityX:0,velocityY:0,velocityZ:0};
  await importFile(await writeSave('roof-approach',{...saved.snapshot,x:overRoof.x,z:overRoof.z,yaw:overRoof.yaw,
    cameraYaw:.2,cameraPitch:.18,aircraft:overRoof}));
  await hold('ControlLeft','Control',17,'land on the roof','window.nskProbe().aircraft.grounded');
  const landed=await record('roof touchdown');
  assert.ok(Math.abs(landed.aircraft.y-9.77)<.04);
  await capture('05-roof-touchdown');
  await key('KeyE','e',69);
  const clearRoofView = `(() => {
    const p=window.nskProbe(), body=p.pedestrianPhysics;
    const [cx,cy,cz]=p.cameraPosition, a=p.aircraft;
    const eyeDistance=Math.hypot(cx-a.x,cz-a.z), personDistance=Math.hypot(p.x-a.x,p.z-a.z);
    return !a.occupied && body?.grounded && Math.abs(body.foot.y-9.77)<.06 && cy>body.foot.y+1 &&
      eyeDistance>personDistance+.5;
  })()`;
  await until('standing on roof with the camera clear of the cabin',clearRoofView);
  const outside=await record('roof exit');
  assert.ok(!outside.aircraft.running && Math.abs(outside.pedestrianPhysics.foot.y-9.77)<.06);
  await capture('05-exit-on-foot');
  await pause();const parked=await save();await importFile(parked.filename);
  assert.equal((await record('parked save restored')).aircraft.occupied,false);
  await until('restored roof support and camera',clearRoofView);
  await pause();
  // Start the regional leg just before a real tile boundary. Cross it using normal cyclic.
  const leg={...saved.snapshot.aircraft,...level,x:-1500,z:1900,y:260,yaw:0,pitch:0,roll:0,velocityX:0,velocityY:0,velocityZ:0};
  await importFile(await writeSave('regional-flight-approach',{
    ...saved.snapshot,x:leg.x,z:leg.z,yaw:0,cameraYaw:0,aircraft:leg,
  }));
  await until('front tiles prefetched',"window.nskProbe().regional.resident.includes('r-1_1')");
  await until('overview for the regional approach','window.nskProbe().regional.overview.resident.length > 0');
  const approach=await probe();
  assert.ok(approach.aircraft.z < 2048 && approach.regional.flight.range > 8000);
  await hold('KeyW','w',87,'crossing a streamed regional tile','window.nskProbe().aircraft.z > 2070');
  const crossed=await probe();
  assert.ok(crossed.aircraft.occupied && !crossed.aircraft.grounded && crossed.regional.resident.includes('r-1_1'));
  assert.ok(crossed.regional.peakInFlight <= 2 && crossed.regional.peakResident <= 8);
  assert.ok(crossed.regional.overview.peakInFlight <= 2 && crossed.regional.overview.peakResident <= 9);
  assert.equal(crossed.regional.failures + crossed.regional.overview.failures, 0);
  await capture('06-regional-tile-crossing');

  // Match the high-speed repro's approach speed while keeping terrain well below the aircraft.
  await pause();
  const cruise={...leg,x:90,z:500,y:245,velocityZ:54};
  await importFile(await writeSave('matched-cruise-approach',{
    ...saved.snapshot,x:cruise.x,z:cruise.z,yaw:0,cameraYaw:1.15,cameraPitch:.08,aircraft:cruise,
  }));
  await until('cruise approach ready','window.nskProbe().regional.flight.range > 2000');
  const comparison=await record('high-speed level approach');
  await capture('07-cruise-level');
  let forward;
  await holdKey('KeyW','w',87,async()=>{
    for(const [name,pitch] of [['08-cruise-pitch-building',.048],['09-cruise-pitch-steady',.16]]) {
      await until(name,`window.nskProbe().aircraft.pitch > ${pitch}`);
      forward=await record(name);
      assert.ok(forward.aircraft.pitch<.28 && forward.aircraft.velocityZ>34);
      await capture(name);
    }
  });
  let braking;
  await holdKey('KeyS','s',83,async()=>{
    await until('cruise cyclic reversal','window.nskProbe().aircraft.pitch < -.105');
    braking=await record('cruise cyclic reversal');
    assert.ok(braking.aircraft.velocityZ<forward.aircraft.velocityZ && braking.aircraft.velocityZ>20);
    await capture('10-cruise-pitch-reversed');
  });
  await holdKey('ShiftLeft','Shift',16,()=>holdKey('KeyW','w',87,()=>holdKey('KeyD','d',68,async()=>{
    await until('bank and climb share the thrust vector',
      'window.nskProbe().aircraft.roll > .14 && window.nskProbe().aircraft.pitch > .025 && window.nskProbe().aircraft.velocityY > 2');
    const turn=await record('bank and climb');
    assert.ok(turn.aircraft.y>braking.aircraft.y && turn.aircraft.z>comparison.aircraft.z+20);
    assert.ok(Math.abs(turn.cameraYaw-comparison.cameraYaw)<.01);
    await capture('11-cruise-bank-and-climb');
  })));
};
