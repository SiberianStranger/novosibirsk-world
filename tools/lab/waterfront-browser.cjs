const assert=require('node:assert/strict');

const ground=[
  ['historic-park',[341.1,1908.0],[334.68,1856.84],-.10],
  ['museum',[371,1912],[404.2,1922.9],-.07],
  ['lower-promenade',[806.35,2286.03],[977.07,2403.28],.05],
  ['above-stairs',[1104.47,2440.24],[1084.75,2468.89],.18],
  ['stage',[1202.9,2560.4],[1178.0,2577.0],-.03],
  ['stage-and-wheel',[1235,2508],[1335,2505],-.15],
  ['port-and-river-park',[1458,2883.89],[1548,2927],-.06],
];
const flights=[
  ['low-80',[721,2154,80],[994,2359],.46],
  ['oblique-254',[941,2165,254],[1233,2590],.45],
  ['reverse-315',[1587,2841,315],[621,2190],.53],
];
const direction=(a,b)=>Math.atan2(b[0]-a[0],b[1]-a[1]);

module.exports=async({probe,begin,save,writeSave,importFile,pause,holdKey,capture,waitFor})=>{
  await begin();await pause();
  const template=(await save()).snapshot, frames={}, samples={};
  function checkpoint(x,z,yaw,pitch) {
    return {...template,x,z,yaw,cameraYaw:yaw,cameraPitch:pitch,cameraDistance:4.6,
      velocityX:0,velocityZ:0,jumpElapsed:0,rigidWalker:undefined};
  }
  for(const [name,start,a,pitch] of ground) {
    const [x,z]=start,yaw=direction(start,a);
    await importFile(await writeSave(name,checkpoint(x,z,yaw,pitch)));
    const state=await waitFor(name+' at a dry waterfront position',async()=>{
      const p=await probe();
      const eye=p.cameraPosition,foot=p.pedestrianPhysics?.foot;
      return Math.hypot(p.x-x,p.z-z)<1.2 && p.pedestrianPhysics?.grounded &&
        eye&&foot&&eye[1]>foot.y+.6&&Math.hypot(eye[0]-x,eye[2]-z)<12&&p;
    },45000);
    samples[name]={foot:state.pedestrianPhysics.foot,eye:state.cameraPosition,calls:state.calls,triangles:state.triangles};
    frames[name]=await capture('waterfront-'+name);
    if(name==='lower-promenade'){
      await holdKey('KeyW','w',87,()=>waitFor('ordinary walk along the lower shore',async()=>{
        const next=await probe();
        return Math.hypot(next.x-x,next.z-z)>10 && next.pedestrianPhysics?.foot.y>3.7 && next.pedestrianPhysics?.foot.y<4.26;
      },42000));
      frames.walk=await capture('waterfront-walking');
    }
    await pause();
  }
  for(const [name,start,a,pitch] of flights){
    const [x,z,y]=start,yaw=direction(start,a);
    const aircraft={...template.aircraft,x,z,y,yaw,running:true,occupied:true,grounded:false,rpm:1,
      velocityX:0,velocityY:0,velocityZ:0,pitch:0,roll:0};
    await importFile(await writeSave(name,{...checkpoint(x,z,yaw,pitch),aircraft}));
    const state=await waitFor(name+' in the normal flight view',async()=>{
      const p=await probe();
      const eye=p.cameraPosition;
      return p.aircraft?.occupied && p.aircraft.y>y-17 && p.aircraft.y<y+18 &&
        p.regional?.overview?.resident?.length>0&&eye&&eye[1]>p.aircraft.y+1 &&
        Math.hypot(eye[0]-p.aircraft.x,eye[2]-p.aircraft.z)<58&&p;
    },60000);
    samples[name]={aircraft:[state.aircraft.x,state.aircraft.y,state.aircraft.z],
      eye:state.cameraPosition,calls:state.calls,triangles:state.triangles};
    frames[name]=await capture('waterfront-'+name);
    if(name==='oblique-254'){
      await holdKey('KeyW','w',87,()=>waitFor('ordinary cyclic moves through the waterfront view',async()=>{
        const p=await probe();
        return Math.hypot(p.aircraft.x-x,p.aircraft.z-z)>20 && p.aircraft.y>y-25;
      },45000));
      frames.flightMoving=await capture('waterfront-moving-flight');
    }
    await pause();
  }
  assert.equal(Object.keys(frames).length,12);
  console.log('WATERFRONT_PROOF '+JSON.stringify({samples,frames}));
};
