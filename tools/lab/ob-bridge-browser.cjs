const assert = require('node:assert/strict');

// Start in the normal eastbound lane shortly before the legacy/tile seam.
const trips = [
  { id:'oktyabrsky', x:425.39,z:3093.91,yaw:2.44937, boundary:3072,axis:'z' },
  { id:'dimitrovsky',x:-1802.76,z:1057.10,yaw:2.42877,boundary:-1792,axis:'x' },
  { id:'bugrinsky',x:2574.81,z:6164.10,yaw:2.17719,boundary:6144,axis:'z' },
];

const aircraftViews={
  railway:{x:435,z:1770,y:168,yaw:-.96,pitch:.40,tiles:['r-1_1','r0_1']},
  approaches:{x:774,z:2720,y:193,yaw:.72,pitch:.40,tiles:['r0_1']},
};

module.exports=async function checkObBridges({ probe,begin,key,holdKey,pause,save,writeSave,importFile,capture,waitFor }) {
  await begin();
  await pause();
  const opening=(await save()).snapshot;
  const { rigidWalker, rigidFeet, ...standing }=opening;
  const aerial=process.env.NSK_OB_058_AERIAL;
  if(aerial){
    const target=aircraftViews[aerial];
    assert.ok(target,'unknown bridge aerial pose');
    const {x,z,y,yaw,pitch,tiles}=target;
    const aircraft={...opening.aircraft,x,z,y,yaw,rpm:1,running:true,occupied:true,grounded:false,
      velocityX:0,velocityY:0,velocityZ:0,pitch:0,roll:0};
    await importFile(await writeSave('ob-airborne-'+aerial,{
      ...standing,x,z,yaw,cameraYaw:yaw,cameraPitch:pitch,velocityX:0,velocityZ:0,aircraft,
    }));
    await waitFor('regional banks and bridge geometry are visible in ordinary flight',async()=>{
      const state=await probe();
      return state.aircraft.occupied&&state.aircraft.y>95&&tiles.every(tile=>state.drawnRegionalTiles.includes(tile))&&
        state.regional.overview.resident.length>0;
    },95000);
    await capture('ob-flight-'+aerial);
    return;
  }
  await importFile(await writeSave('ob-walk-under-both-bridges',{
    ...standing,x:960.8,z:2387.5,yaw:.81,cameraYaw:.81,cameraPitch:.11,velocityX:0,velocityZ:0,
  }));
  await holdKey('KeyW','w',87,()=>waitFor('ordinary movement under the Oktayabrsky deck',async()=>{
    const p=await probe();
    return p.pedestrianPhysics?.grounded&&p.x>977&&p.z>2401&&p.walkingFeet<12&&
      Math.abs(p.cameraPosition[1]-p.walkingFeet)<6;
  },45000));
  await capture('ob-underbridge-player');
  await pause();

  for(const trip of trips) {
    const { id,x,z,yaw,boundary,axis }=trip;
    const { rigid,...car }=opening.driving;
    const pose={x,z,yaw,speed:0};
    await importFile(await writeSave('ob-'+id+'-near-seam',{
      ...standing,x,z,yaw,cameraYaw:yaw,cameraPitch:.12,velocityX:0,velocityZ:0,
      driving:{...car,...pose,occupied:true},
    }));
    await waitFor(id+' has all wheels on the elevated road',async()=>{
      const state=await probe();
      return state.driving.occupied&&state.physicalDrive?.wheels?.every(w=>w.planted);
    },65000);
    const entry=await probe();
    await capture('ob-'+id+'-driver');
    await holdKey('KeyW','w',87,()=>waitFor(id+' drives across mesh boundary',async()=>{
      const state=await probe();
      const direction=axis==='x'?1:-1;
      return state.physicalDrive?.wheels?.every(w=>w.planted)&&
        (state.driving[axis]-boundary)*direction>4&&Math.hypot(state.driving.x-x,state.driving.z-z)>30;
    },100000).catch(async error=>{
      const state=await probe();
      throw new Error(id+' '+JSON.stringify({body:state.driving,physics:state.physicalDrive}),{cause:error});
    }));
    await capture('ob-'+id+'-past-seam');
    await pause();
    const moving=await save();
    assert.ok(moving.snapshot.driving.rigid);
    await importFile(moving.filename);
    const restored=(await probe()).restoredDriving;
    assert.deepEqual(restored.rigid,moving.snapshot.driving.rigid);
    assert.equal(restored.x,moving.snapshot.driving.x);
    assert.equal(restored.z,moving.snapshot.driving.z);
    const resumed=await waitFor(id+' restored on the same physical deck',async()=>{
      const p=await probe();
      return p.physicalDrive?.wheels?.every(w=>w.planted)&&p.driving.occupied&&p;
    },50000);
    assert.ok(Math.abs(resumed.physicalDrive.position.y-moving.snapshot.driving.rigid.y)<.36);
    console.log('OB_BRIDGE_SEAM '+JSON.stringify({id,start:entry.physicalDrive.position,end:resumed.physicalDrive.position,
      calls:resumed.calls,triangles:resumed.triangles,tile:resumed.grid.center}));
    await pause();
  }

  const fly={...opening.aircraft,x:640,z:2000,y:290,yaw:0,rpm:1,running:true,
    occupied:true,grounded:false,velocityX:0,velocityY:0,velocityZ:0,pitch:0,roll:0};
  await importFile(await writeSave('ob-flight-near-crossings',{
    ...standing,x:fly.x,z:fly.z,yaw:fly.yaw,cameraYaw:fly.yaw,cameraPitch:.38,
    velocityX:0,velocityZ:0,aircraft:fly,
  }));
  await waitFor('airborne overview shows the bridge corridor',async()=>{
    const p=await probe();
    return p.aircraft.occupied&&p.aircraft.y>240&&p.regional.overview.resident.length>0;
  },90000);
  await capture('ob-crossings-from-mi2');
  await holdKey('ArrowRight','ArrowRight',39,()=>waitFor('camera turns away from aircraft heading',async()=>{
    const p=await probe();
    return Math.abs(p.cameraYaw-p.aircraft.yaw)>.34;
  },65000));
  await capture('ob-crossings-from-mi2-turn');
  await key('Escape','Escape',27);
};
