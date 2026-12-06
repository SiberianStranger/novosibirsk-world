const assert = require('node:assert/strict');

module.exports = async function checkParkedVehicles({ begin,pause,save,writeSave,importFile,probe,holdKey,key,capture,waitFor }) {
  await begin();
  await pause();
  const {rigidWalker,vehicleDeck,...outside} = (await save()).snapshot;
  for (const model of [0,1,2]) {
    const target = await waitFor('find a walking approach to parked model '+model,async()=>{
      const state=await probe();
      return state.parkedApproaches.filter(car=>car.model===model).sort((a,b)=>
        Math.hypot(a.start.x-state.x,a.start.z-state.z)-Math.hypot(b.start.x-state.x,b.start.z-state.z))[0];
    });
    await importFile(await writeSave('parked-model-'+model,{
      ...outside,...target.start,yaw:target.yaw,cameraYaw:target.yaw,velocityX:0,velocityZ:0,jumpElapsed:0,
    }));
    const nativeId='parked/'+target.index, saveId='parked:'+target.index;
    const stopped=await waitFor('the live parked chassis has its brake applied',async()=>{
      const state=await probe();
      return state.pedestrianPhysics?.grounded && state.cityPhysics.vehicles.find(vehicle=>
        vehicle.id===nativeId && vehicle.model===model && vehicle.parkingBrake && Math.abs(vehicle.speed)<.10);
    });
    const offered=await holdKey('ShiftLeft','Shift',16,()=>holdKey('KeyW','w',87,()=>
      waitFor('ordinary walking reaches the door of parked model '+model,async()=>{
        const state=await probe();
        return state.parkedAction==='enter' && Math.hypot(state.x-target.door.x,state.z-target.door.z)<.85 && state;
      })));
    assert.ok(Math.hypot(offered.x-target.start.x,offered.z-target.start.z)>.25);
    await capture('parked-model-'+model+'-approach');
    await key('KeyE','e',69);
    const occupied=await waitFor('E occupies a parked vehicle',async()=>{
      const state=await probe();
      return state.driving.occupied && state.physicalDrive && state;
    });
    assert.equal(occupied.driving.vehicleId,saveId);
    assert.equal(occupied.physicalDrive.id,nativeId);
    assert.equal(occupied.driving.model,model);
    assert.ok(Math.hypot(occupied.driving.x-stopped.position.x,occupied.driving.z-stopped.position.z)<.25);
    await capture('parked-model-'+model+'-occupied');
    await pause();
    const portable=await save();
    assert.equal(portable.snapshot.driving.vehicleId,saveId);
    await importFile(portable.filename);
    const restored=await waitFor('the acquired parked vehicle survives file import',async()=>{
      const state=await probe();
      return state.driving.occupied && state.physicalDrive?.id===nativeId && state;
    });
    assert.deepEqual(restored.restoredDriving.rigid,portable.snapshot.driving.rigid);
    assert.equal(restored.driving.model,model);
    console.log('PARKED_TAKEOVER '+JSON.stringify({model,nativeId,position:stopped.position,afterImport:restored.driving.vehicleId}));
    await pause();
  }
};
