import R, { type World, type RigidBody } from 'rapier-rigid';
import type { Vector3 } from './rigid-world';

import { phase, mantleDuration, type Mantle } from './mantle-motion';
export { mantleDuration, type Mantle } from './mantle-motion';
const upright = {x:0,y:0,z:0,w:1};
const down = {x:0,y:-1,z:0};
const capsule = new R.Capsule(.54,.28);
const offset = (p: Vector3, d: Vector3, k: number): Vector3 => ({ x:p.x+d.x*k,y:p.y+d.y*k,z:p.z+d.z*k });
const mix = (a:number,b:number,t:number) => a+(b-a)*t;
function topAt(world:World, p:Vector3, max:number) {
  const hit=world.castRayAndGetNormal(new R.Ray(p,down),max,true,R.QueryFilterFlags.ONLY_FIXED);
  return hit && hit.normal.y>.85 ? p.y-hit.timeOfImpact : undefined;
}
function free(world:World, body:RigidBody, feet:Vector3) {
  return !world.intersectionWithShape({...feet,y:feet.y+.837},upright,capsule,
    undefined,undefined,undefined,body);
}
export function findMantle(world:World, body:RigidBody, target:Vector3, jumpApex:number, takeoffY?:number): Mantle | undefined {
  const pace=Math.hypot(target.x,target.z);
  if(pace<.15)return;
  const center=body.translation(), start={...center,y:center.y-.82};
  const forward={x:target.x/pace,y:0,z:target.z/pace};
  const floor=takeoffY ?? start.y;
  const probe={...center,y:floor+Math.min(.92,jumpApex)};
  const wall=world.castRayAndGetNormal(new R.Ray(probe,forward),.77,true,R.QueryFilterFlags.ONLY_FIXED);
  if(!wall || Math.abs(wall.normal.y)>.22)return;
  const inward={x:-wall.normal.x,y:0,z:-wall.normal.z};
  if(inward.x*forward.x+inward.z*forward.z<.65)return;
  const side={x:inward.z,y:0,z:-inward.x};
  const face=offset(probe,forward,wall.timeOfImpact);
  const probeTop=offset({...face,y:floor+2.07},inward,.09);
  const height=topAt(world,probeTop,1.3);
  if(height===undefined || height-floor<jumpApex-.035 || height-floor>1.96 || height-start.y<.29)return;
  const edge={...probeTop,y:height}, landing=offset(edge,inward,.49);
  // Both palms and the whole landing footprint must be on the same usable ledge.
  for(const p of [offset(edge,side,-.21),offset(edge,side,.21),landing,
      offset(landing,side,-.23),offset(landing,side,.23),offset(landing,inward,.22)]){
    const support=topAt(world,{...p,y:height+.12},.25);
    if(support===undefined || Math.abs(height-support)>.045)return;
  }
  if(!free(world,body,landing) || !free(world,body,{...start,y:height+.04}))return;
  return {start,edge,landing,inward,time:0};
}
export function mantleFeet(m:Mantle) {
  const t=m.time/mantleDuration;
  // Pull up outside the face, clear the lip, transfer weight to the leading foot.
  const rise=.34*phase(t,0,.22)+.66*phase(t,.18,.66);
  const advance=phase(t,.63,.94);
  return {x:mix(m.start.x,m.landing.x,advance),z:mix(m.start.z,m.landing.z,advance),
    y:mix(m.start.y,m.landing.y+.055,rise)-.05*phase(t,.91,1)};
}
export function mantleLandingClear(world:World,body:RigidBody,m:Mantle) {
  const floor=topAt(world,{...m.landing,y:m.landing.y+.10},.20);
  return floor!==undefined && Math.abs(floor-m.landing.y)<.045 && free(world,body,m.landing);
}
