const assert = require('node:assert/strict');

const red = 'metro-leninskaya-north';
const green = 'metro-dzerzhinskaya-west';
const sibi = [-5.73, -1535.91, -24.44, -1532.70];
const garina = [-1360.71, -776.20, -1352.66, -781.38];
const keys = { w: ['KeyW','w',87], a: ['KeyA','a',65], d: ['KeyD','d',68] };
const berth = 25.8;

function approach([ax, az, bx, bz], offset) {
  const yaw = Math.atan2(bx - ax, bz - az);
  return { x: bx - Math.sin(yaw)*offset, z: bz - Math.cos(yaw)*offset, yaw, cameraYaw: yaw };
}

function sibiLocal(x, z) {
  const yaw = Math.atan2(.985,-.176), s = Math.sin(yaw), c = Math.cos(yaw);
  const dx = x + 120.09 + s*64, dz = z + 1471.34 + c*64;
  return { x:c*dx-s*dz, z:s*dx+c*dz };
}

module.exports = async function checkMetroExtension({ probe, begin, key, holdKey, pause, save, writeSave, importFile, capture, evaluate, resize, waitFor }) {
  // Keep the full client view while limiting pixel work on the hosted software renderer.
  await resize(900, 560);
  await begin();
  await pause();
  const opening = (await save()).snapshot;
  const { rigidWalker, rigidFeet, ...standing } = opening;
  const ride = async () => (await probe()).passenger;
  const walk = async (control, label, accepted, timeout=35000) => holdKey(...keys[control], () =>
    waitFor(label, async () => accepted(await ride()), timeout)).catch(async error => {
      throw new Error(label + ' ' + JSON.stringify(await ride()), { cause: error });
    });
  const importState = async (name, at, passenger={}, cameraYaw=at.yaw) => {
    await pause();
    const snapshot = { ...standing, ...at, cameraYaw, velocityX:0, velocityZ:0,
      passenger:{...opening.passenger,clock:0,...passenger} };
    await importFile(await writeSave(name,snapshot));
  };
  const shots = new Map();
  async function frame(name) {
    const shot=await capture('metro-'+name,undefined,true);
    const unique = await evaluate(`(async()=>{
      const data=Uint8Array.from(atob('${shot.image}'),c=>c.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([data],{type:'image/png'}));
      const canvas=document.createElement('canvas');canvas.width=64;canvas.height=40;
      const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,64,40);
      const sample=ctx.getImageData(17,10,30,21).data;
      return new Set(Array.from({length:sample.length/4},(_,i)=>sample[4*i]*65536+sample[4*i+1]*256+sample[4*i+2])).size;
    })()`);
    assert.ok(unique>17,name+' has no readable scene geometry');
    shots.set(name,shot.sha256);
  }

  const sibiStreet=approach(sibi,1.72), garinaStreet=approach(garina,1.36);
  for (const [i, street] of [sibiStreet,garinaStreet].entries()) {
    await importState('dzerzhinskaya-street-'+i,street);
    await walk('w','public entrance into Dzerzhinskaya station '+i,p=>p.zone==='passage'&&p.routeId===green&&p.station===i);
    await frame('entrance-interior-'+i);
  }
  for (const [i, name] of ['sibirskaya','garina'].entries()) {
    const street=i===0?sibiStreet:garinaStreet;
    await importState('dzerzhinskaya-view-'+name,street,{routeId:green,mode:'metro',zone:'platform',station:i,x:0,z:38,yaw:0},0);
    await frame(name+'-hall');
    await key('KeyC','c',67);
    await waitFor('C crouches in '+name,async()=>(await ride()).squatting===true);
    await key('KeyC','c',67);
    await waitFor('C stands in '+name,async()=>!(await ride()).squatting);
  }
  await importState('garina-bench',garinaStreet,{routeId:green,mode:'metro',zone:'platform',station:1,x:1.50,z:40.23,yaw:-Math.PI/2},-Math.PI/2);
  await key('KeyF','f',70);
  await waitFor('F sits on a Garina platform bench',async()=>{
    const seat=(await probe()).seating;
    return seat?.kind==='station'&&seat.weight>.98;
  },35000);
  await frame('garina-seated');

  await importState('sibirskaya-central-stair',sibiStreet,{routeId:green,mode:'metro',zone:'platform',station:0,x:0,z:56.55,yaw:0},0);
  await walk('w','enter central transfer stair',p=>p.metroTransfer==='central'&&p.z>62);
  await frame('sibirskaya-central-stair');
  await pause();
  const transfer=await save();
  assert.equal(transfer.snapshot.passenger.metroTransfer,'central');
  await importFile(transfer.filename);
  await waitFor('portable transfer checkpoint resumes on the staircase',async()=>(await ride()).metroTransfer==='central');
  await importState('sibirskaya-shared-vestibule',sibiStreet,{routeId:green,mode:'metro',zone:'passage',station:0,
    metroTransfer:'vestibule',...sibiLocal(-205,-1455.97),yaw:0},0);
  await frame('shared-vestibule');

  for(const origin of [0,1]){
    const street=origin===0?sibiStreet:garinaStreet;
    const name=origin===0?'toward-garina':'toward-sibirskaya';
    const side=origin===0?1:-1;
    await importState(name+'-platform',street,{routeId:green,mode:'metro',zone:'platform',station:origin,
      clock:13,x:side*4.55,z:side===1?berth:128-berth,yaw:0},0);
    await walk(side===1?'a':'d','board '+name,p=>p.zone==='onboard'&&p.routeId===green&&p.metroOrigin===origin);
    console.log('Boarded '+name,await ride());
    await waitFor('train departs '+name,async()=>{
      const p=await ride();
      assert.equal(p.zone,'onboard',JSON.stringify(p));
      return p.elapsed>1.2;
    },160000).catch(async error=>{
      const p=await probe();
      throw new Error(error.message+' '+JSON.stringify({ride:p.passenger,phase:p.phase,overlay:p.overlay}),{cause:error});
    });
    await frame(name+'-coach');
    await pause();
    const moving=await save();
    assert.equal(moving.snapshot.passenger.metroOrigin,origin);
    await importFile(moving.filename);
    let lastLog=Date.now(), previousElapsed=moving.snapshot.passenger.elapsed;
    await waitFor('train arrives '+name,async()=>{
      const p=await ride();
      if(Date.now()-lastLog>45000){
        assert.ok(p.zone==='arrived' || p.elapsed>previousElapsed+1,
          `The running train must advance between observation windows (${p.elapsed})`);
        console.log('Approaching '+name,p.elapsed,p.clock,p.zone);
        previousElapsed=p.elapsed;
        lastLog=Date.now();
      }
      return p.zone==='arrived'&&p.station===1-origin;
    },650000).catch(async error=>{
      const p=await probe();
      throw new Error(error.message+' '+JSON.stringify({ride:p.passenger,phase:p.phase,overlay:p.overlay}),{cause:error});
    });
    await walk(side===1?'d':'a','alight '+name,p=>p.zone==='platform'&&p.station===1-origin&&p.x<0);
    await frame(name+'-arrival');
  }
  assert.equal(new Set(shots.values()).size,shots.size);
  console.log('DZERZHINSKAYA_BROWSER '+JSON.stringify(Object.fromEntries(shots)));
};
