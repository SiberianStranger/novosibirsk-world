const assert = require('node:assert/strict');

module.exports = async function checkAircraft({probe,begin,key,holdKey,pause,save,writeSave,importFile,
  evaluate,capture,waitFor}) {
  const trace=[];
  const record=async label=>{
    const p=await probe();
    trace.push({label,tick:p.tick,aircraft:p.aircraft,player:[p.x,p.z],camera:p.cameraPosition,regional:p.regional});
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
  await hold('Space',' ',32,'climb above the roof','window.nskProbe().aircraft.y > 65');
  await key('KeyE','e',69);
  const airborne=await record('airborne exit refused');
  assert.ok(airborne.aircraft.occupied && !airborne.aircraft.grounded);
  await hold('KeyW','w',87,'outbound leg',`window.nskProbe().aircraft.z > ${a.z+28}`);
  await until('hovering','Math.hypot(window.nskProbe().aircraft.velocityX,window.nskProbe().aircraft.velocityZ)<.12');
  await until('aerial overview present','window.nskProbe().regional.overview.resident.length > 0');
  assert.ok((await probe()).regional.flight.range>1400);
  await capture('03-flight-over-opera');
  await pause();
  const saved=await save();assert.ok(saved.snapshot.aircraft.occupied && saved.snapshot.aircraft.y>60);
  await importFile(saved.filename);
  const restored=await record('airborne save restored');
  assert.ok(Math.hypot(restored.x-saved.snapshot.x,restored.z-saved.snapshot.z)<.4 && restored.aircraft.y>60);
  // Brake early. Centred cyclic bleeds the remaining horizontal velocity on final.
  await hold('KeyS','s',83,'return leg',`(()=>{const h=window.nskProbe().aircraft;return h.z+h.velocityZ*.69 <= ${a.z}})()`);
  await until('settled over courtyard','Math.hypot(window.nskProbe().aircraft.velocityX,window.nskProbe().aircraft.velocityZ)<.12');
  await hold('KeyQ','q',81,'pedal turn','window.nskProbe().aircraft.yaw > .7');
  await record('final approach');
  await hold('ShiftLeft','Shift',16,'land on the apron','window.nskProbe().aircraft.grounded');
  const landed=await record('touchdown');
  assert.ok(Math.hypot(landed.x-a.x,landed.z-a.z)<9);
  await capture('04-return-touchdown');
  await key('KeyE','e',69);
  await until('pilot on foot','!window.nskProbe().aircraft.occupied');
  const outside=await record('exited');
  assert.ok(!outside.aircraft.running && Math.hypot(outside.x-outside.aircraft.x,outside.z-outside.aircraft.z)>1.6);
  await hold('KeyS','s',83,'walk after landing',`Math.hypot(window.nskProbe().x-(${outside.x}),window.nskProbe().z-(${outside.z}))>2`);
  const walking=await record('walking clear of the fuselage');
  const [eyeX,,eyeZ]=walking.cameraPosition;
  assert.ok(Math.hypot(eyeX-walking.aircraft.x,eyeZ-walking.aircraft.z) >
    Math.hypot(walking.x-walking.aircraft.x,walking.z-walking.aircraft.z)+.5,'exit camera must remain outside the airframe');
  await capture('05-exit-on-foot');
  await pause();const parked=await save();await importFile(parked.filename);
  assert.equal((await record('parked save restored')).aircraft.occupied,false);
  assert.equal((await probe()).regional.overview.resident.length,0);

  await pause();
  // A validated save starts the regional leg near a tile boundary. All travel in this
  // leg uses the normal cyclic controls. Increasing Z crosses into the next tile.
  const leg={...saved.snapshot.aircraft,x:-1500,z:1900,y:260,yaw:0,pitch:0,roll:0,velocityX:0,velocityY:0,velocityZ:0};
  const regionalFlight={...saved.snapshot,x:leg.x,z:leg.z,yaw:0,cameraYaw:0,aircraft:leg};
  await importFile(await writeSave('regional-flight-approach',regionalFlight));
  await until('front tiles prefetched',"window.nskProbe().regional.resident.includes('r-1_1')");
  await until('overview for the regional approach','window.nskProbe().regional.overview.resident.length > 0');
  const approach=await record('approaching tile boundary');
  assert.ok(approach.aircraft.z<2048 && approach.regional.flight.range>8000);
  await hold('KeyW','w',87,'crossing a streamed regional tile','window.nskProbe().aircraft.z > 2070');
  const crossed=await record('crossed tile boundary');
  assert.ok(crossed.aircraft.occupied && !crossed.aircraft.grounded);
  assert.ok(crossed.regional.resident.includes('r-1_1'));
  assert.ok(crossed.regional.peakInFlight<=2 && crossed.regional.peakResident<=8);
  assert.ok(crossed.regional.overview.peakInFlight<=2 && crossed.regional.overview.peakResident<=9);
  assert.ok(crossed.regional.overview.silhouettes>0);
  assert.equal(crossed.regional.failures+crossed.regional.overview.failures,0);
  await capture('06-regional-tile-crossing');
};
