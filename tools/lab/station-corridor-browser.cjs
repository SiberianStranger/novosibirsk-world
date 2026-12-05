const assert = require('node:assert/strict');

const views = [
  ['bcs-sovetskaya',[-284,-283],[-317,-240],-.08],
  ['railway-spruce-row',[-456,-331],[-457,-276],-.08],
  ['dimitrova-red-brick',[-639,-404],[-695,-373],-.08],
  ['vokzalnaya-housing',[-1001,-507],[-979,-555],-.07],
  ['square-marins-hotel',[-1373,-691],[-1252,-698],-.14],
  ['square-chelyuskintsev',[-1418,-813],[-1373,-806],-.09],
  ['suburban-clock-tower',[-1428,-627],[-1466,-596],-.12],
  ['main-railway-station',[-1450,-711],[-1510,-693],-.10],
];

module.exports = async ({begin,pause,save,writeSave,importFile,probe,holdKey,capture,waitFor,evaluate}) => {
  await begin();
  await pause();
  const baseline=(await save()).snapshot;
  const frames={};
  function checkpoint(x,z,yaw,pitch=-.08) {
    return {...baseline,x,z,yaw,cameraYaw:yaw,cameraPitch:pitch,cameraDistance:3.4,
      rigidWalker:undefined,jumpElapsed:0,airborne:undefined};
  }
  for(const [label,[x,z],[a,b],pitch] of views){
    const yaw=Math.atan2(a-x,b-z);
    await importFile(await writeSave(label,checkpoint(x,z,yaw,pitch)));
    const state=await waitFor(label+' loaded at the street camera',async()=>{
      const s=await probe();
      return Math.hypot(s.x-x,s.z-z)<1.2&&s.pedestrianPhysics?.grounded&&s;
    },35000);
    frames[label]=await capture('station-'+label);
    assert.ok(state.cameraPosition.every(Number.isFinite));
    await pause();
  }
  const walk=checkpoint(-1468.81,-714.23,-1.118,-.01);
  await importFile(await writeSave('station-ordinary-stairs',walk));
  const descended=await holdKey('KeyW','w',87,()=>waitFor('W descends the railway court',async()=>{
    const s=await probe();
    return s.pedestrianPhysics?.foot.y<-3.72&&Math.hypot(s.x-walk.x,s.z-walk.z)>18&&s;
  },45000));
  frames.court=await capture('station-courtyard-at-ground-level');
  assert.ok(descended.pedestrianPhysics.foot.y>-4.15);
  await pause();
  const drive=checkpoint(-467.5,-340,-1.903,.13);
  await importFile(await writeSave('station-drive-past-railway-row',{...drive,
    driving:{...baseline.driving,x:drive.x,z:drive.z,yaw:drive.yaw,occupied:true,speed:0,rigid:undefined}}));
  const driven=await holdKey('KeyW','w',87,()=>waitFor('W drives west past the railway spruce row',async()=>{
    const s=await probe();
    return s.driving.occupied&&s.physicalDrive?.speed>3&&s.driving.x<drive.x-23&&s;
  },50000));
  frames.drive=await capture('station-corridor-driving');
  console.log('STATION_RAY_AUDIT '+JSON.stringify(await evaluate('nskStationAudit([262,278,292,310,325,341,354,371,381,399,415])',60000)));
  assert.equal(await evaluate('nskStationPaintToggle(false)'),true);
  await new Promise(resolve=>setTimeout(resolve,250));
  frames.isolated=await capture('station-driving-with-authored-markings-hidden');
  console.log('STATION_CORRIDOR '+JSON.stringify({frames,drive:{x:driven.driving.x,z:driven.driving.z,speed:driven.physicalDrive.speed},
    court:descended.pedestrianPhysics.foot}));
};
