import { Vector3 } from 'three';
import type { Walker } from '../simulation/walk';

export type PassengerOrbit = Pick<Walker,'cameraYaw'|'cameraPitch'|'cameraDistance'>;

/** Follow the independently controlled view, shortening its boom at solid interior surfaces. */
export function passengerCamera(x:number,y:number,z:number,actorYaw:number,orbit:PassengerOrbit,
  yawOffset:number,clear:(x:number,y:number,z:number)=>boolean,eyeHeight=1.51){
  const yaw=orbit.cameraYaw+yawOffset,pitch=orbit.cameraPitch;
  const dx=Math.sin(yaw),dz=Math.cos(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const pivot=y+eyeHeight,arm=orbit.cameraDistance,steps=Math.max(1,Math.ceil(arm/.14));
  let distance=0;
  for(let i=1;i<=steps;i++){
    const d=i*arm/steps;
    if(!clear(x-dx*cp*d,pivot+sp*d,z-dz*cp*d))break;
    distance=d;
  }
  const position=new Vector3(x-dx*cp*distance,pivot+sp*distance,z-dz*cp*distance);
  const target=new Vector3(x+dx*.54,pivot-sp*.56,z+dz*.54);
  return {position,target,actor:new Vector3(x,y,z),yaw:actorYaw,distance};
}
