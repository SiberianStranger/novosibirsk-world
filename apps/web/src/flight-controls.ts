import { angle, type Walker } from '../../../packages/simulation/walk';
import type { FlightInput } from '../../../packages/simulation/aircraft';

export function pilotControls(keys:ReadonlySet<string>,actor:Walker,dt:number,stickX=0,stickY=0):FlightInput {
  const down=(code:string)=>Number(keys.has(code));
  actor.cameraYaw=angle(actor.cameraYaw+1.85*dt*(down('ArrowLeft')-down('ArrowRight')));
  actor.cameraPitch=Math.max(-.17,Math.min(.95,actor.cameraPitch+dt*(down('ArrowUp')-down('ArrowDown'))));
  return {
    cyclicForward: down('KeyW')-down('KeyS')+stickY,
    cyclicRight: down('KeyD')-down('KeyA')+stickX,
    collective: Math.max(down('ShiftLeft'),down('ShiftRight'))-Math.max(down('ControlLeft'),down('ControlRight')),
    pedals: down('KeyX')-down('KeyZ'),
  };
}
