const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const gap = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const zero = { x:0, y:0, z:0 };

module.exports = async ({ probe, begin, pause, save, writeSave, importFile, key, holdKey, capture, waitFor }) => {
  const output = process.env.NSK_BROWSER_CAPTURES;
  await begin();
  await pause();
  const { rigidWalker, flightBase, jumpOrigin, dropping, ...opening } = (await save()).snapshot;
  const car = opening.driving;
  const moving = (pose, speed, vehicleId = car.vehicleId) => {
    const { x,z,yaw,y = .54 } = pose;
    return { ...car, x,z,yaw, vehicleId, speed:0, occupied:false, coasting:true, rigid:{
      y, steering:0, orientation:{x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},
      velocity:{x:speed*Math.sin(yaw),y:0,z:speed*Math.cos(yaw)}, angularVelocity:zero,
    } };
  };
  const player = { ...opening, x:29,z:-48,yaw:Math.PI,cameraYaw:Math.PI/2,cameraPitch:.29,
    cameraDistance:5.2, velocityX:0,velocityZ:0,jumpElapsed:0 };
  const lead = { ...moving({x:29,z:-53.2,yaw:0},11), coasting:undefined };
  const follow = moving({x:31,z:-55.9,yaw:0},9,'ambient:2');
  await importFile(await writeSave('recover-between-moving-sedans',{...player,driving:lead,parkedCars:[follow]}));
  const poses = [];
  let arrived = 0, closestPair = Infinity;
  const sample = async () => {
    const state = await probe(), body = state.pedestrianPhysics;
    if (!body) return;
    const bodies = state.cityPhysics.vehicles;
    const a = bodies.find(item => item.id === 'owned/'+lead.vehicleId);
    const b = bodies.find(item => item.id === follow.vehicleId.replace(':','/'));
    if (b) arrived = Math.max(arrived, gap(follow,b.position));
    if (a && b && body.mode !== 'standing') closestPair = Math.min(closestPair,
      Math.max(gap(body.position,a.position),gap(body.position,b.position)));
    if (poses.at(-1)?.tick !== state.tick) poses.push({tick:state.tick, mode:body.mode, age:body.age, foot:body.foot,
      position:body.position, grounded:body.grounded });
    return {state,body};
  };
  try {
    await waitFor('the first sedan knocks the player down',async () => (await sample())?.body.mode === 'falling',60000);
    await capture('01-player-impact-with-two-sedans');
    const keys = [['KeyW','w',87,1,0],['KeyD','d',68,0,1],['KeyS','s',83,-1,0],['KeyA','a',65,0,-1]];
    const tried = new Set();
    let supported = false;
    for (let turn=0;turn<keys.length && !supported;turn++) {
      const {state,body} = await sample();
      if (body.mode !== 'falling') { supported = true; break; }
      const shell = [...state.cityPhysics.vehicles].sort((a,b)=>gap(body.position,a.position)-gap(body.position,b.position))[0];
      const dx = body.position.x-shell.position.x, dz = body.position.z-shell.position.z;
      const sin = Math.sin(state.cameraYaw), cos = Math.cos(state.cameraYaw);
      const forward = sin*dx+cos*dz, right = -cos*dx+sin*dz;
      const choice = keys.filter(([code])=>!tried.has(code))
        .sort((a,b)=>b[3]*forward+b[4]*right-a[3]*forward-a[4]*right)[0];
      const [code,label,vk] = choice;
      tried.add(code);
      supported = await holdKey(code,label,vk,()=>waitFor('ordinary movement tests a crawl exit',async () => {
        const next = await sample();
        return next && (next.body.mode !== 'falling' ? {clear:true} : next.state.tick-state.tick>135 ? {clear:false} : false);
      },50000)).then(result=>result.clear);
    }
    assert.ok(supported,'No keyed crawl direction found support');
    await capture('02-player-braces-and-rises');
    await waitFor('player returns to grounded gait',async () => {
      const body = (await sample())?.body;
      return body?.mode === 'standing' && body.grounded;
    },60000);
    assert.ok(arrived > 1 && closestPair < 4,JSON.stringify({arrived,closestPair,poses}));
    const beforeStanding = poses.at(-2), standing = poses.at(-1);
    assert.ok(beforeStanding.mode === 'rising' && gap(beforeStanding.position,standing.position) < .24 &&
      Math.abs(beforeStanding.position.y-standing.position.y) < .24,JSON.stringify({beforeStanding,standing}));
    await capture('03-player-standing-clear-of-both-cars');
  } catch (error) {
    console.log('TWO_SEDAN_FAILURE '+JSON.stringify({arrived,closestPair,poses:poses.slice(-25)}));
    await capture('two-sedan-failure');
    throw error;
  }

  await pause();
  await importFile(await writeSave('observe-street-pedestrians', { ...opening, parkedCars:[] }));
  const available = await waitFor('live pedestrians near the player',async () => {
    const state = await probe();
    const people = state.peopleTrace.filter(person => person.space === 'street' && person.id.startsWith('ambient/') &&
      gap(person,state)<35);
    return people.length && people.sort((a,b)=>gap(a,state)-gap(b,state));
  },45000);
  let witness;
  for (const target of available.slice(0,3)) {
    for (const turn of [Math.PI/2, -Math.PI/2]) {
      const yaw = target.yaw + turn, dx = Math.sin(yaw), dz = Math.cos(yaw);
      await pause();
      const shot = moving({ x:target.x-dx*4.6,z:target.z-dz*4.6,yaw },9);
      const seated = { x:shot.x,z:shot.z,yaw,cameraYaw:yaw,cameraPitch:.28,cameraDistance:5.1 };
      await importFile(await writeSave('observe-native-npc-'+target.id.replace('/','-'),{
        ...opening,...seated,driving:{...shot,speed:9,occupied:true,coasting:undefined},parkedCars:[]
      }));
      const hit = await holdKey('KeyW','w',87,() => waitFor('a live NPC falls while the player is driving',async () => {
        const state = await probe();
        if (state.tick > opening.tick+240) return {miss:true,state:state.streetCharacterTrace};
        const frame = state.streetCharacterTrace.find(item => item.fall?.orientations);
        return state.driving.occupied && frame && {frame,tick:state.tick,vehicle:state.driving.vehicleId};
      },50000));
      if (hit.miss) {
        console.log('NPC_MISS '+JSON.stringify({target,seated,shot:shot.rigid,state:hit.state}));
        continue;
      }
      await capture('04-npc-articulated-impact');
      const id = hit.frame.id;
      const observeRise = waitFor('same NPC physically rises',async () => {
        const state = await probe();
        const frame = state.streetCharacterTrace.find(item => item.id === id && item.fall?.recovering);
        return frame && {frame,tick:state.tick};
      },85000).then(async frame => {
        await capture('05-npc-active-rise');
        return {frame};
      },failure=>({failure}));
      const stopped = await holdKey('Space',' ',32,() => waitFor('the player brakes after the NPC impact',async () => {
        const frame = (await probe()).physicalDrive;
        return frame && Math.abs(frame.speed)<.8 && frame.position;
      },45000));
      await holdKey('KeyS','s',83,() => waitFor('the player reverses clear of the NPC route',async () => {
        const frame = (await probe()).physicalDrive;
        return frame && frame.speed < -.35 && gap(frame.position,stopped)>4;
      },50000));
      await holdKey('Space',' ',32,() => waitFor('the player stops outside the NPC route',async () => {
        const frame = (await probe()).physicalDrive;
        return frame && Math.abs(frame.speed)<.8;
      },35000));
      await key('KeyE','e',69);
      const rise = await observeRise;
      if (rise.failure) throw rise.failure;
      const resumed = await waitFor('same NPC resumes its street identity',async () => {
        const state = await probe(), person = state.peopleTrace.find(item => item.id === id);
        return person?.speed > .25 && !person.fall && !person.rotation &&
          !state.streetCharacterTrace.some(item => item.id === id) && {person,tick:state.tick};
      },75000).catch(async failure => {
        const state = await probe();
        console.log('NPC_RESUME_FAILURE '+JSON.stringify({id,person:state.peopleTrace.find(p=>p.id===id),
          frame:state.streetCharacterTrace.find(p=>p.id===id),car:state.driving,hit:hit.tick}));
        await capture('npc-resume-failure');
        throw failure;
      });
      await capture('06-npc-standing-and-route-resumed');
      witness = {id,hit,rising:rise.frame,resumed};
      break;
    }
    if (witness) break;
  }
  assert.ok(witness,'No NPC physically fell and returned to its route in these openings');
  const receipt = {arrived,closestPair,poses,witness};
  console.log('CHARACTER_RECOVERY '+JSON.stringify({arrived,closestPair,samples:poses.length,npc:witness.id}));
  if (output) {
    await mkdir(output,{recursive:true});
    await writeFile(join(output,'character-recovery.json'),JSON.stringify(receipt,null,2));
  }
};
