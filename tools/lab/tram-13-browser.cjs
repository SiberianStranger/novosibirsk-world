const assert = require('node:assert/strict');
const evidence = require('../../data/catalogs/tram13-2022-01-31.json');

const controls = {
  w: ['KeyW', 'w', 87], d: ['KeyD', 'd', 68], f: ['KeyF', 'f', 70], c: ['KeyC', 'c', 67],
  left: ['ArrowLeft', 'ArrowLeft', 37],
};
const normalize = yaw => Math.atan2(Math.sin(yaw),Math.cos(yaw));
const sums = evidence.directions.map(direction => {
  const totals = [0];
  for (let i=1;i<direction.coords.length;++i) {
    const [x,z] = direction.coords[i], [a,b] = direction.coords[i-1];
    totals.push(totals[i-1]+Math.hypot(x-a,z-b));
  }
  return totals;
});
const firstLength = sums[0].at(-1);
const visits = [
  ...evidence.directions[0].stops.map(stop => stop.chainageM*firstLength/evidence.directions[0].lengthM),
  ...evidence.directions[1].stops.slice(1,-1).map(stop =>
    firstLength+stop.chainageM*sums[1].at(-1)/evidence.directions[1].lengthM),
];
visits[evidence.directions[0].stops.length-1] = firstLength;

function approachAcrossDistrict(direction) {
  const path=evidence.directions[direction].coords;
  const boundary=1792;
  for (let i=1;i<path.length;i++) {
    const [a,az]=path[i-1], [b,bz]=path[i];
    if ((a<boundary)===(b<boundary) || (az+bz)/2 < 1650) continue;
    const t=(boundary-a)/(b-a);
    const s=(direction?firstLength:0)+sums[direction][i-1]+t*(sums[direction][i]-sums[direction][i-1])-24;
    const next=visits.findIndex(stop=>stop>s+1);
    if (visits[next]-s < 28) continue;
    return { s, speed:6, acceleration:0,next,dwell:0,roll:0,rollRate:0,pitch:0,pitchRate:0,heave:0,heaveRate:0,joint:0 };
  }
  throw Error('Missing east district crossing');
}

function platformCamera(state, id) {
  const car=state.trams.find(item=>item.id===id);
  if (!car || !state.cameraPosition || state.tramRide) return false;
  const [x,,z]=state.cameraPosition;
  const localX=(x-car.x)*Math.cos(car.yaw)-(z-car.z)*Math.sin(car.yaw);
  return localX < -(car.model==='71-605'?1.30:1.25)-1.05;
}

function cameraClear(state, id) {
  assert.ok(state.cameraPosition && !state.tramRide);
  assert.ok(platformCamera(state,id),'The eye stays outside the open doors on the boarding side');
  const [a,y,b]=state.cameraPosition, targetY=state.walkingFeet+1.2;
  for (let j=0;j<12;++j) {
    const t=j/12, x=a+(state.x-a)*t, z=b+(state.z-b)*t, level=y+(targetY-y)*t;
    for (const car of state.trams) {
      const s=Math.sin(car.yaw), c=Math.cos(car.yaw), dx=x-car.x, dz=z-car.z;
      const side=dx*c-dz*s, along=dx*s+dz*c;
      const width=car.model==='71-605'?2.6:2.5, length=car.model==='71-605'?15:15.33;
      const above=level-car.y-Math.tan(car.grade)*along;
      assert.ok(!(Math.abs(side)<width/2 && Math.abs(along)<length/2 && above>.25 && above<3.17),
        `Tram ${car.id} obstructs the camera-to-player sightline at ${t}`);
    }
  }
}

module.exports=async function checkTram13({ probe, begin, key, holdKey, pause, save, writeSave, importFile, capture, waitFor, evaluate }) {
  const typed = name => key(...controls[name]);
  const move = (name, label, condition, timeout = 55000) => holdKey(...controls[name],
    () => waitFor(label, async () => condition(await probe()),timeout));
  const hashes = new Set();
  async function photo(name) {
    hashes.add((await capture('tram13-'+name)).sha256);
  }
  await begin();
  await pause();
  const first=(await save()).snapshot;
  const {rigidWalker, vehicleDeck, tramRide, ...street}=first;
  const car=(await probe()).trams.find(item=>item.id==='tram-3135');
  assert.ok(car?.usableDoors.length>=2,'A period car has open boarding access');
  const step=car.usableDoors[1];
  const yaw=normalize(car.yaw+Math.PI/2);
  await importFile(await writeSave('tram13-street-approach', {
    ...street, x:step.x,z:step.z,yaw,cameraYaw:yaw,velocityX:0,velocityZ:0,
  }));
  await move('w','walk through the standing tram door', p=>p.tramRide?.frame.id==='tram-3135')
    .catch(async error => {
      const state = await probe();
      await photo('approach-failed');
      throw Error(`Standing door: ${JSON.stringify({x:state.x,z:state.z,yaw:state.yaw,phase:state.phase,overlay:state.overlay,
        tram:state.trams.find(item=>item.id==='tram-3135')})}`,{cause:error});
    });
  await photo('boarded');
  await typed('c');
  await waitFor('C crouches inside the tram',async()=>(await probe()).tramRide?.cab.squatting);
  await typed('c');
  await waitFor('C stands inside the tram',async()=>!(await probe()).tramRide?.cab.squatting);
  await move('w','reach a free tram seat',p=>p.tramRide?.cab.x>.39);
  await typed('f');
  await waitFor('F uses the tram seat',async()=>(await probe()).tramRide?.cab.seat!==undefined);
  await photo('seated');
  const seat = await evaluate('window.nskTramSeatContacts()');
  for (const pose of [seat.player,seat.civilian]) {
    assert.ok(pose.torsoRear > pose.back+.004,'The body clears the back of the seat');
    for (const leg of pose.legs) {
      assert.ok(Math.abs(leg.hip[1]-leg.knee[1])<.025 && leg.knee[2]-leg.hip[2]>.27);
      assert.ok(leg.sole>=0 && leg.sole<.015);
      assert.ok(leg.worldHip.every(Number.isFinite) && leg.worldAnkle.every(Number.isFinite));
    }
  }
  const sideYaw=(await probe()).cameraYaw;
  await move('left','rotate the seated camera toward the front',p=>Math.abs(normalize(p.cameraYaw-sideYaw))>.72);
  await photo('seated-quarter');
  await pause();
  const onboard=await save();
  assert.ok(onboard.snapshot.tramRide,'Portable export includes the tram ride');
  await importFile(onboard.filename);
  await waitFor('tram seat survives file restore',async()=>(await probe()).tramRide?.cab.seat===onboard.snapshot.tramRide.seat);
  await typed('f');
  await waitFor('F stands from tram seat',async()=>(await probe()).tramRide?.cab.seat===undefined);

  const crossings=[];
  for (const direction of [0,1]) {
    const motion=approachAcrossDistrict(direction);
    const id=direction?'tram-3136':'tram-3135';
    await pause();
    await importFile(await writeSave('tram13-district-before-'+direction, {
      ...street, cameraYaw:0, velocityX:0, velocityZ:0,
      tramRide:{car:id,x:-.38,z:-2.05,yaw:0,squatting:false,motion},
    }));
    const start=await probe();
    assert.equal(start.tramRide?.frame.id,id);
    const end=await waitFor('tram continues across district boundary '+direction,async()=>{
      const result=await probe();
      return result.tramRide?.frame.s > motion.s+32 && result.tramLegacyCovered!==start.tramLegacyCovered && result;
    },120000);
    crossings.push({id, start:start.tramRide.frame.s, end:end.tramRide.frame.s,
      fromDistrict:start.tramLegacyCovered,toDistrict:end.tramLegacyCovered,resident:end.regional.resident});
    await photo('crossing-'+direction);
    const live=(await probe()).tramRide;
    assert.ok(live.frame.speed>1 && !live.canExit);
    await pause();
    const moving=await save();
    await importFile(moving.filename);
    await waitFor('moving tram checkpoint restores direction '+direction,async()=>{
      const {tramRide}=await probe();
      return tramRide?.frame.id===id && Math.abs(tramRide.frame.s-moving.snapshot.tramRide.motion.s)<6;
    });
    await waitFor('tram arrives at a real accessible stop '+direction,async()=>(await probe()).tramRide?.canExit,165000);
    await move('d','walk off to the boarding side '+direction,p=>!p.tramRide);
    const outside=await waitFor('camera clears open folding doors '+direction,async()=>{
      const state=await probe();
      return platformCamera(state,id)&&state;
    });
    cameraClear(outside,id);
    await photo('alighted-'+direction);
  }
  assert.equal(hashes.size,7);
  console.log('TRAM13_PROOF '+JSON.stringify({ seated:true,crouch:true,restore:true,seat,crossings,exitCameraClear:true,distinctFrames:hashes.size }));
};
