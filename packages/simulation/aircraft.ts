import { angle } from './walk';

export interface HelicopterType {
  id: string;
  length: number;
  rotorRadius: number;
  hubHeight: number;
  tailOffset: number;
  tailRadius: number;
  bodyRadius: number;
  maxSpeed: number;
}
export const mi2: HelicopterType = { id: 'opera-mi2', rotorRadius: 7.28, length: 11.94, hubHeight: 3.75,
  tailOffset:7.15,tailRadius:1.45,bodyRadius:2.2,maxSpeed:55.5 };
export const operaApron = { x: 358, z: -121, yaw: -0.16, width: 21, depth: 23 };

export interface FlightInput {
  cyclicForward: number;
  cyclicRight: number;
  collective: number;
  pedals: number;
}
export const neutralFlight: FlightInput = { cyclicForward: 0, cyclicRight: 0, collective: 0, pedals: 0 };
export interface Airspace {
  ready(x: number, z: number, radius: number): boolean;
  roof?(x:number,z:number,radius:number,ceiling:number):number | undefined;
  floor(x: number, z: number): number;
  blocked(x: number, z: number, y: number, radius: number): boolean;
  landable(x: number, z: number, radius: number): boolean;
}
export interface AircraftState {
  id: string;
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  velocityX: number; velocityY: number; velocityZ: number;
  rpm: number;
  // Optional in pre-0.5.7 checkpoints. Angles and angular rates use radians.
  rollRate?: number; yawRate?: number; pitchRate?: number;
  lateralCyclic?: number; heldCyclic?: number;
  running: boolean; occupied: boolean; grounded: boolean;
}
export function parkedMi2(y: number): AircraftState {
  return { id: mi2.id, x: operaApron.x, z: operaApron.z, yaw: operaApron.yaw, y,
    velocityX: 0, velocityY: 0, velocityZ: 0, pitch: 0, roll: 0, rpm: 0, running: false, occupied: false, grounded: true };
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const axis = (v: number) => clamp(v, -1, 1);
export function aircraftDoor(s: AircraftState, side = 1) {
  // +Z is the nose, +X is the pilot's left.
  const dx = 2 * side, dz = 1.5, c = Math.cos(s.yaw), a = Math.sin(s.yaw);
  return { x: s.x + c * dx + a * dz, z: s.z - a * dx + c * dz };
}
export function clearAircraft(space: Airspace, s: AircraftState, x: number, y: number, z: number,
    yaw = s.yaw, type: HelicopterType = mi2) {
  const tailX = x - type.tailOffset * Math.sin(yaw), tailZ = z - type.tailOffset * Math.cos(yaw);
  return !space.blocked(x, z, y + .65, type.bodyRadius) &&
    !space.blocked(x, z, y + type.hubHeight - .2, type.rotorRadius) &&
    !space.blocked(tailX, tailZ, y + 2.8, type.tailRadius);
}

// World Y is the level wheel plane. Rotate around the cabin centre, so
// compression/contact depends on attitude instead of burying the nose gear.
export const cabinPivot = 1.6;
export function gearClearance(pitch:number,roll:number) {
  const cp=Math.cos(pitch), sp=Math.sin(pitch), cr=Math.cos(roll), sr=Math.abs(Math.sin(roll));
  const drop=(width:number,z:number,r:number)=>z*sp + (width*sr+(cabinPivot-r)*cr)*cp+r-cabinPivot;
  return Math.max(0,drop(.105,2.30,.20),drop(1.54,-.67,.30),drop(.12,-7.80,1.35)-1.35,
    mi2.rotorRadius*Math.sqrt(Math.max(0,1-(cp*cr)**2))-cabinPivot-(mi2.hubHeight-cabinPivot)*cp*cr);
}
export function landingHeight(space:Airspace,x:number,z:number,y:number,radius=1.7) {
  return space.roof?.(x,z,radius,y+.4) ?? space.floor(x,z);
}
export function helicopter(s: AircraftState, space: Airspace, type: HelicopterType = mi2) {
  let landingBlocked = false;
  const rad=Math.PI/180;
  let pitchRate=s.pitchRate??0,rollRate=s.rollRate??0,yawRate=s.yawRate??0;
  let filtered=s.lateralCyclic??0,held=s.heldCyclic??0;
  let wheelsLoaded=s.grounded;
  const clearanceRadius = Math.max(type.rotorRadius,type.tailOffset+type.tailRadius);
  const nearDoor = (x:number,z:number,feet?:number) => {
    const door=aircraftDoor(s);
    return s.grounded && (feet===undefined || Math.abs(feet-s.y)<1) && Math.hypot(x-door.x,z-door.z)<=2;
  };
  function toggleEngine() {
    if (s.occupied && (!s.running || s.grounded)) s.running = !s.running;
  }
  function exit(clear:(x:number,z:number)=>boolean) {
    if (!s.occupied) return;
    const bailout=!s.grounded || Math.hypot(s.velocityX,s.velocityZ)>1.5;
    for(const side of [1,-1]) {
      const p=aircraftDoor(s,side),roof=space.roof?.(p.x,p.z,.35,s.y+.4);
      const floor=roof??space.floor(p.x,p.z);
      if (!bailout && (Math.abs(floor-s.y)>.55 || roof===undefined &&
          (!space.landable(p.x,p.z,.35) || !clear(p.x,p.z)))) continue;
      if (bailout && side===1 && space.blocked(p.x,p.z,s.y+1,.35)) continue;
      s.occupied=s.running=false;
      return {...p,yaw:s.yaw,feet:bailout?s.y+.72:floor,bailout,
        velocityX:s.velocityX,velocityZ:s.velocityZ,velocityY:s.velocityY};
    }
  }
  function step(dt:number, input:FlightInput) {
    landingBlocked=false;
    s.rpm=clamp(s.rpm+(s.running?.26:-.22)*dt,0,1);
    if(!s.occupied) input=neutralFlight;
    const power=clamp((s.rpm-.65)/.35,0,1)**2;
    const cyclic=axis(input.cyclicForward),lateral=axis(input.cyclicRight);
    const speed=Math.hypot(s.velocityX,s.velocityZ);
    const altitude=s.y-landingHeight(space,s.x,s.z,s.y);
    const free=clamp((altitude-.38)/5,0,1);
    // RLE 2.5.1 §0.5 gives operating bank limits, not step-response
    // measurements. Blend the bands over 10 km/h around each threshold.
    const kmh=3.6*speed;
    const band=10+20*clamp((kmh-55)/10,0,1)-10*clamp((kmh-175)/10,0,1);
    filtered+=(lateral-filtered)*(1-Math.exp(-dt/.22));
    // A sustained, nearly full stick at speed is a deliberate game manoeuvre.
    // A reversal must build up again even if the previous bank was held.
    held=Math.abs(lateral)>.9 && lateral*filtered>0 && speed>14 && free>.8 ?
      Math.min(4,held+dt) : 0;
    const blend=clamp((held-1.45)/2.2,0,1)*clamp((kmh-50)/20,0,1);
    const bank=rad*(band+(67-band)*blend*blend*(3-2*blend));
    const demand=power*filtered*(.09+(bank-.09)*free);
    // Estimated damped roll dynamics, with finite torque and rate authority.
    // Published hover yaw limit is separate from the roll-rate estimate.
    const angularAcceleration=clamp(8*(demand-s.roll)-4.85*rollRate,-48*rad,48*rad);
    rollRate=clamp(rollRate+angularAcceleration*dt,-30*rad,30*rad);
    pitchRate+=(22*(power*cyclic*(.145+.80*free)-s.pitch)-7.2*pitchRate)*dt;
    s.pitch=clamp(s.pitch+pitchRate*dt,-1.08,1.08);
    s.roll=clamp(s.roll+rollRate*dt,-1.42,1.42);
    const forwardSpeed=s.velocityX*Math.sin(s.yaw)+s.velocityZ*Math.cos(s.yaw);
    // Tilt rotates the force vector. Coordinated yaw follows the same turn
    // without rotating the existing world-space momentum.
    const turn=clamp(9.81*Math.tan(s.roll)/Math.max(12,speed),-.68,.68)*clamp(forwardSpeed/12,-1,1);
    const pedalRate=rad*(20+9*clamp(speed/24,0,1));
    yawRate+=(-power*(axis(input.pedals)*pedalRate+turn)*(s.grounded?.38:1)-yawRate)*(1-Math.exp(-2.65*dt));
    Object.assign(s,{pitchRate,rollRate,yawRate,lateralCyclic:filtered,heldCyclic:held});
    const yaw=angle(s.yaw+yawRate*dt),a=Math.sin(yaw),c=Math.cos(yaw);
    const up=Math.cos(s.pitch)*Math.cos(s.roll),collective=axis(input.collective);
    // Partial collective compensation holds a cruise attitude. Steep banks
    // spend lift on turning and require active collective to limit sink.
    if(collective>0 || altitude>2.5) wheelsLoaded=false;
    else if(s.grounded) wheelsLoaded=true;
    const g=9.81, trim=wheelsLoaded ? 8.15 : g/Math.max(.57,up);
    const thrust=power*clamp(trim+(collective>0?6.9:4.9)*collective-s.velocityY*.83,0,23);
    const forward=thrust*Math.sin(s.pitch)*Math.cos(s.roll), right=thrust*Math.sin(s.roll);
    const damping=.029+.0037*speed+(!cyclic&&!lateral&&s.occupied&&!s.grounded ? .31+.68/(1+.08*speed*speed) : 0);
    const drag=Math.exp(-damping*dt);
    s.velocityX=s.velocityX*drag+(a*forward-c*right)*dt;
    s.velocityZ=s.velocityZ*drag+(c*forward+a*right)*dt;
    const scale=Math.min(1,type.maxSpeed/Math.max(.01,Math.hypot(s.velocityX,s.velocityZ)));
    s.velocityX*=scale;s.velocityZ*=scale;
    s.velocityY+=(thrust*up-g-.009*s.velocityY*Math.abs(s.velocityY))*dt;
    const x=s.x+s.velocityX*dt,z=s.z+s.velocityZ*dt;
    const loaded=space.ready(x,z,clearanceRadius);
    if(loaded && clearAircraft(space,s,x,s.y,z,yaw,type) && space.floor(x,z)<=s.y+.38) {
      s.x=x;s.z=z;s.yaw=yaw;
    } else {
      // A wall absorbs only the component directed into it.
      if(loaded && clearAircraft(space,s,x,s.y,s.z,yaw,type)) s.x=x; else s.velocityX=0;
      if(loaded && clearAircraft(space,s,s.x,s.y,z,yaw,type)) s.z=z; else s.velocityZ=0;
    }
    const roof=space.roof?.(s.x,s.z,1.7,s.y+.4);
    const support=roof??space.floor(s.x,s.z), contact=support+gearClearance(s.pitch,s.roll);
    const next=Math.min(4000,s.y+s.velocityY*dt);
    const unsafe=next<support+1 && (!space.ready(s.x,s.z,clearanceRadius) ||
      roof===undefined && !space.landable(s.x,s.z,1.7));
    const y=Math.max(next,unsafe?support+1:contact);
    if(clearAircraft(space,s,s.x,y,s.z,s.yaw,type)) s.y=y;
    else {landingBlocked=true;s.velocityY=0;}
    if(unsafe) {landingBlocked=true;s.velocityY=Math.max(0,s.velocityY);}
    s.grounded=!landingBlocked && s.y<=contact+.002 && s.velocityY<=0;
    if(s.y>=4000) s.velocityY=Math.min(0,s.velocityY);
    if(s.grounded) {
      wheelsLoaded=true;
      s.velocityY=0;
      const v=Math.hypot(s.velocityX,s.velocityZ);
      const friction=(s.running?.065:.38)*Math.max(0,g-thrust*up);
      const ratio=Math.max(0,1-friction*dt/Math.max(1e-8,v));
      s.velocityX*=ratio;s.velocityZ*=ratio;
    }
  }
  return {state:s,nearDoor,toggleEngine,exit,step,get landingBlocked(){return landingBlocked;}};
}
