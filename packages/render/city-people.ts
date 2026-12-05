import { Group, Vector3 } from 'three';
import { createPedestrian, type CivilianPedestrian } from './pedestrian';
import type { PersonFrame } from '../simulation/people';
import type { StreetCharacterFrame } from '../simulation/street-character';

export interface PeopleDrawPose { position: Vector3; yaw: number; physical?: StreetCharacterFrame }

export function createPeopleRenderer(root: Group, budget: number) {
  const slots: { actor: CivilianPedestrian; id?: string }[] = [];
  let pending = 0;
  let failed = false;
  const range = 72;
  const visibleIds: string[] = [];

  function draw(frames: readonly PersonFrame[], eye: Vector3, dt: number,
    transform: (person: PersonFrame) => PeopleDrawPose | undefined) {
    const candidates = frames.flatMap(frame => {
      const pose = transform(frame);
      if (!pose) return [];
      const distance = eye.distanceTo(pose.position);
      if (distance >= range) return [];
      return [{ frame,pose,distance,rank:distance - (slots.some(slot => slot.id === frame.id) ? 4 : 0) }];
    }).sort((a,b) => a.rank-b.rank).slice(0,budget);
    while (!failed && slots.length + pending < candidates.length) {
      pending++;
      void createPedestrian(0,true).then(actor => {
        actor.root.name='City pedestrian';
        actor.root.visible=false;
        root.add(actor.root);
        slots.push({ actor });
      }).catch(error => {
        failed=true;
        console.error('Could not create the city pedestrian render pool',error);
      }).finally(() => pending--);
    }
    const wanted = new Set(candidates.map(({frame})=>frame.id));
    for (const slot of slots) if (slot.id && !wanted.has(slot.id)) slot.id=undefined;
    visibleIds.length=0;
    for (const {frame,pose} of candidates) {
      const slot = slots.find(slot=>slot.id===frame.id) ?? slots.find(slot=>!slot.id);
      if (!slot) continue;
      const {actor}=slot;
      if (slot.id!==frame.id) {
        const hash=Array.from(frame.id).reduce((value,char)=>Math.imul(value,31)+char.charCodeAt(0),0);
        actor.setClothing((hash>>>0)%4);
        slot.id=frame.id;
      }
      actor.root.visible=true;
      actor.root.position.copy(pose.position);
      actor.root.rotation.set(0,pose.yaw,0);
      const q = pose.physical?.rotation;
      if (q) actor.root.quaternion.set(q.x,q.y,q.z,q.w);
      actor.setFall(pose.physical?.fall);
      actor.update(dt,frame.speed,frame.seat);
      visibleIds.push(frame.id);
    }
    for (const slot of slots) if (!slot.id) slot.actor.root.visible=false;
  }

  return {draw,stats:()=>({mesh:'civilian.glb',drawn:visibleIds.length,visibleIds,rigs:slots.length,budget})};
}
