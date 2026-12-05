const assert = require('node:assert/strict');

module.exports = async ({begin,pause,save,writeSave,importFile,probe,holdKey,capture,waitFor}) => {
  await begin();
  await pause();
  const baseline = (await save()).snapshot;
  const checkpoint = (x,z,yaw) => ({
    ...baseline,x,z,yaw,cameraYaw:yaw,cameraPitch:-.07,cameraDistance:3.4,
    rigidWalker:undefined,jumpElapsed:0,airborne:undefined,
  });
  const views = [
    ['university',380,-4053,Math.atan2(-30,-53)],
    ['neptune-and-kosmos',1518,-4787,Math.atan2(-24,-38)],
    ['palace-and-school',1935,-5166,Math.atan2(-32,-24)],
    ['uchitelskaya',2678,-5865,Math.atan2(150,-37)],
  ];
  const frames = {};
  for (const [name,x,z,yaw] of views) {
    await importFile(await writeSave('north-'+name,checkpoint(x,z,yaw)));
    await waitFor('grounded at '+name,async () => {
      const s = await probe();
      return Math.hypot(s.x-x,s.z-z) < 1.5 && s.pedestrianPhysics?.grounded;
    },45000);
    frames[name] = await capture(name);
    await pause();
  }
  const walk = checkpoint(2283.56,-5476.78,Math.atan2(33.22,-30.89));
  await importFile(await writeSave('north-footway',walk));
  const walked = await holdKey('KeyW','w',87,()=>waitFor('walking along 25 Let Oktyabrya',async () => {
    const s = await probe();
    return Math.hypot(s.x-walk.x,s.z-walk.z) > 10 && s.pedestrianPhysics?.grounded && s;
  },38000));
  frames.walk = await capture('25-let-oktyabrya-walk');
  await pause();
  const drive = checkpoint(2617.20,-5827.50,Math.atan2(-85.91,81.34));
  await importFile(await writeSave('north-uchitelskaya-drive',{
    ...drive,driving:{...baseline.driving,x:drive.x,z:drive.z,yaw:drive.yaw,occupied:true,speed:0,rigid:undefined},
  }));
  const driven = await holdKey('KeyW','w',87,()=>waitFor('driving away from Uchitelskaya',async () => {
    const s = await probe();
    return s.driving.occupied && s.physicalDrive?.speed > 3 &&
      Math.hypot(s.driving.x-drive.x,s.driving.z-drive.z) > 17 && s;
  },46000));
  frames.drive = await capture('uchitelskaya-drive');
  assert.ok(driven.cameraPosition.every(Number.isFinite));
  console.log('NORTH_CORRIDOR '+JSON.stringify({frames,
    walked:{x:walked.x,z:walked.z},
    driven:{x:driven.driving.x,z:driven.driving.z,speed:driven.physicalDrive.speed}}));
};
