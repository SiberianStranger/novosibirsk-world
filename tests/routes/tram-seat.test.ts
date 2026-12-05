import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { AnimationClip, AnimationMixer, Box3, Group, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createMatureLocomotion, decodeMatureLocomotion } from '../../packages/render/mature-locomotion';
import { createTramSeatFit, measureTramSeat } from '../../packages/render/tram-seat';

const folder = 'apps/web/public/people/';
const load = async (name: string) => new GLTFLoader().register(() => ({
  name: 'TramSeatAtlas', loadTexture: async () => new Texture(),
})).parseAsync(Uint8Array.from(await readFile(folder+name)).buffer,'');

function verify(pose: ReturnType<typeof measureTramSeat>) {
  assert.ok(pose.torsoRear >= pose.back+.005,`Seatback intersects torso: ${JSON.stringify(pose)}`);
  for (const {hip,knee,ankle,sole} of pose.legs) {
    assert.ok(Math.abs((hip[1]-pose.seat)-.069)<.016);
    assert.ok(knee[2]-hip[2]>.27 && Math.abs(knee[1]-hip[1])<.025);
    assert.ok(Math.abs(ankle[2]-knee[2])<.04 && knee[1]-ankle[1]>.35);
    assert.ok(sole>=0 && sole<.013,`Sole ${sole} metres from the floor`);
  }
}

test('tram seats support the real player and civilian feet, thighs and torso at the authored floor plane', async t => {
  const data = decodeMatureLocomotion(JSON.parse(await readFile(folder+'mature/locomotion.json','utf8')));
  for (const lod of [0,1,2]) {
    const actor = await load(`mature/street-lod${lod}.glb`);
    const root = new Group().add(actor.scene);
    root.position.set(16,3.1,-7);
    root.rotation.set(.024,.65,-.026);
    const fit = createTramSeatFit(root,'mature');
    const motion = createMatureLocomotion(actor.scene,AnimationClip.findByName(actor.animations,'Idle')!,data);
    motion.update(.016,0,0,0,false,{x:0,z:0,yaw:0,kind:'bus',motion:'seatedIdle',time:.5,weight:1,speed:0});
    const before = measureTramSeat(root,'mature');
    assert.ok(before.legs[0].hip[1]-before.legs[0].knee[1]>.15,'The old chair clip slopes down at the thigh');
    fit.apply();
    const metrics=measureTramSeat(root,'mature');
    verify(metrics);
    t.diagnostic(`Player LOD ${lod} ${JSON.stringify(metrics)}`);
    fit.reset();
    assert.ok(Math.abs(measureTramSeat(root,'mature').legs[0].hip[1]-before.legs[0].hip[1])<.001);
    motion.dispose();
  }
  const npc=await load('civilian.glb');
  const root=new Group().add(npc.scene);
  const bounds=new Box3().setFromObject(npc.scene,true);
  npc.scene.scale.setScalar(1.74/(bounds.max.y-bounds.min.y));
  npc.scene.position.y=-bounds.min.y*npc.scene.scale.y;
  const fit=createTramSeatFit(root,'civilian');
  const clip=AnimationClip.findByName(npc.animations,'Sitting')!;
  const mixer=new AnimationMixer(npc.scene);
  mixer.clipAction(clip).play();
  mixer.setTime(clip.duration*.5);
  fit.apply();
  const metrics=measureTramSeat(root,'civilian');
  verify(metrics);
  t.diagnostic(`Civilian ${JSON.stringify(metrics)}`);
  fit.reset();
  mixer.stopAllAction();
});
