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
  longitudinalCyclic?: number; lateralCyclic?: number; heldCyclic?: number;
  rotorLoad?: number; // commanded thrust per unit mass at full rotor speed (m/s²)
  running: boolean; occupied: boolean; grounded: boolean;
}
export function parkedMi2(y: number): AircraftState {
  return { id: mi2.id, x: operaApron.x, z: operaApron.z, yaw: operaApron.yaw, y,
    velocityX: 0, velocityY: 0, velocityZ: 0, pitch: 0, roll: 0, rpm: 0, running: false, occupied: false, grounded: true };
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const axis = (v: number) => clamp(v, -1, 1);
const gravity = 9.81;
const rad = Math.PI / 180;
const follow = (current:number, target:number, timeConstant:number, dt:number) =>
  current + (target-current) * -Math.expm1(-dt/timeConstant);
function cyclicRate(attitude:number, rate:number, target:number, dt:number) {
  const angularAcceleration = clamp(8*(target-attitude)-4.85*rate, -48*rad, 48*rad);
  return clamp(rate + angularAcceleration*dt, -30*rad, 30*rad);
}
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
  let pitchRate=clamp(s.pitchRate??0,-30*rad,30*rad),rollRate=s.rollRate??0,yawRate=s.yawRate??0;
  let longitudinal=s.longitudinalCyclic??0,lateral=s.lateralCyclic??0,held=s.heldCyclic??0;
  let rotorLoad=s.rotorLoad??(s.grounded?8.15:gravity);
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
    if(!s.occupied) input=neutralFlight;
    const collective=axis(input.collective);
    if (s.running) {
      s.rpm=clamp(s.rpm+.26*dt,0,1);
    } else if (!s.grounded && s.rpm>.25 && s.velocityY<-1) {
      // Autorotative upward inflow sustains rotor RPM when collective is lowered; high collective flares and bleeds RPM.
      const inflow=-s.velocityY;
      const autoRpm=clamp(.58+.038*inflow-.28*Math.max(0,collective),0,.95);
      const flareDrain=Math.max(0,collective-.15)*.34;
      s.rpm=clamp(s.rpm+Math.max(-.24,(autoRpm-s.rpm)*1.4-flareDrain)*dt,0,1);
    } else {
      s.rpm=clamp(s.rpm-.22*dt,0,1);
    }
    const power=clamp((s.rpm-.65)/.35,0,1)**2;
    const stickForward=axis(input.cyclicForward),stickRight=axis(input.cyclicRight);
    longitudinal=follow(longitudinal,stickForward,.22,dt);
    lateral=follow(lateral,stickRight,.22,dt);
    const speed=Math.hypot(s.velocityX,s.velocityZ);
    const altitude=s.y-landingHeight(space,s.x,s.z,s.y);
    const free=clamp((altitude-.38)/5,0,1);
    const c0=Math.cos(s.yaw), a0=Math.sin(s.yaw);
    const forwardSpeed=s.velocityX*a0+s.velocityZ*c0;
    const rightSpeed=-s.velocityX*c0+s.velocityZ*a0;
    // RLE 2.5.1 §0.5 gives operating bank limits, not step-response
    // measurements. Blend the bands over 10 km/h around each threshold.
    const kmh=3.6*speed;
    const band=10+20*clamp((kmh-55)/10,0,1)-10*clamp((kmh-175)/10,0,1);
    // A sustained, nearly full stick at speed is a deliberate game manoeuvre.
    // A reversal must build up again even if the previous bank was held.
    held=Math.abs(stickRight)>.9 && stickRight*lateral>0 && speed>14 && free>.8 ?
      Math.min(4,held+dt) : 0;
    const blend=clamp((held-1.45)/2.2,0,1)*clamp((kmh-50)/20,0,1);
    const bank=rad*(band+(67-band)*blend*blend*(3-2*blend));
    const pitchAuthority=(15-4*clamp(forwardSpeed/45,0,1))*rad;
    // Centred cyclic provides a bounded hover assist through opposing tilt.
    // It blends out continuously with the stick; air drag never changes with input.
    const assist=s.occupied?free*(1-Math.max(Math.abs(stickForward),Math.abs(stickRight))):0;
    const pitchTrim=-clamp(.031*forwardSpeed,-7*rad,7*rad)*(1-Math.abs(longitudinal))*assist;
    const rollTrim=-clamp(.031*rightSpeed,-7*rad,7*rad)*(1-Math.abs(lateral))*assist;
    const pitchDemand=power*(longitudinal*(.145+(pitchAuthority-.145)*free)+pitchTrim);
    const rollDemand=power*(lateral*(.09+(bank-.09)*free)+rollTrim);
    pitchRate=cyclicRate(s.pitch,pitchRate,pitchDemand,dt);
    rollRate=cyclicRate(s.roll,rollRate,rollDemand,dt);
    s.pitch=clamp(s.pitch+pitchRate*dt,-1.08,1.08);
    s.roll=clamp(s.roll+rollRate*dt,-1.42,1.42);
    // A single rotor vector supplies both lift and acceleration, including IGE cushion and translational lift.
    const up=Math.cos(s.pitch)*Math.cos(s.roll);
    const loadedWheels=s.grounded || (s.velocityY<=.1 && altitude<=gearClearance(s.pitch,s.roll)+.12);
    const rotorDiameter=type.rotorRadius*2;
    const ige=(!loadedWheels || collective>.05) && altitude>=0 && altitude<rotorDiameter*1.5
      ? .065*Math.exp(-2.4*altitude/rotorDiameter) : 0;
    const etl=!loadedWheels && speed>6 && speed<34
      ? .032*Math.sin(Math.PI*(speed-6)/28) : 0;
    const liftTrim=loadedWheels?8.15:gravity+Math.min(3.4,.78*gravity*(1-up)/Math.max(.57,up));
    const baseLift=clamp(liftTrim+(collective>0?6.9:4.9)*collective-s.velocityY*.83,0,23);
    const liftDemand=clamp(baseLift*(1+ige+etl),0,23);
    rotorLoad=follow(rotorLoad,liftDemand,.32,dt);
    const thrust=power*rotorLoad;
    const forward=thrust*Math.sin(s.pitch)*Math.cos(s.roll), right=thrust*Math.sin(s.roll);
    // Heading follows the lateral force in forward flight. The world-space
    // velocity changes only when a force or collision acts on the aircraft.
    const turn=clamp(right/Math.max(12,speed),-.68,.68)*clamp(forwardSpeed/12,-1,1);
    const pedalRate=rad*(20+9*clamp(speed/24,0,1));
    yawRate+=(-power*(axis(input.pedals)*pedalRate+turn)*(s.grounded?.38:1)-yawRate)*(1-Math.exp(-2.65*dt));
    Object.assign(s,{pitchRate,rollRate,yawRate,longitudinalCyclic:longitudinal,
      lateralCyclic:lateral,heldCyclic:held,rotorLoad});
    const yaw=angle(s.yaw+yawRate*dt),a=Math.sin(yaw),c=Math.cos(yaw);
    const damping=.018+.0014*speed;
    const drag=Math.exp(-damping*dt);
    s.velocityX=s.velocityX*drag+(a*forward-c*right)*dt;
    s.velocityZ=s.velocityZ*drag+(c*forward+a*right)*dt;
    const scale=Math.min(1,type.maxSpeed/Math.max(.01,Math.hypot(s.velocityX,s.velocityZ)));
    s.velocityX*=scale;s.velocityZ*=scale;
    s.velocityY+=(thrust*up-gravity-.009*s.velocityY*Math.abs(s.velocityY))*dt;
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
    const unready=!space.ready(s.x,s.z,clearanceRadius);
    const unlandable=roof===undefined && !space.landable(s.x,s.z,1.7);
    const poweredHold=s.running && power>.25;
    const unsafe=next<support+1 && poweredHold && (unready || unlandable);
    const y=Math.max(next,unsafe?support+1:contact);
    if(clearAircraft(space,s,s.x,y,s.z,s.yaw,type)) s.y=y;
    else if(!poweredHold && next<s.y) {
      s.y=Math.max(contact,next);
      if(s.y<=contact+.002) s.velocityY=0;
    } else {landingBlocked=true;s.velocityY=0;}
    if(unsafe) {landingBlocked=true;s.velocityY=Math.max(0,s.velocityY);}
    s.grounded=!landingBlocked && s.y<=contact+.002 && s.velocityY<=0;
    if(s.y>=4000) s.velocityY=Math.min(0,s.velocityY);
    if(s.grounded) {
      s.velocityY=0;
      if(unlandable && !unready) {
        const fx=(space.floor(s.x+.85,s.z)-space.floor(s.x-.85,s.z))/1.7;
        const fz=(space.floor(s.x,s.z+.85)-space.floor(s.x,s.z-.85))/1.7;
        const slope=Math.hypot(fx,fz);
        if(slope>.20) {
          s.velocityX-=gravity*fx/Math.hypot(1,slope)*.45*dt;
          s.velocityZ-=gravity*fz/Math.hypot(1,slope)*.45*dt;
        } else {
          s.running=false;
          s.rpm=Math.max(0,s.rpm-1.6*dt);
          const waterDrag=Math.exp(-3.2*dt);
          s.velocityX*=waterDrag;s.velocityZ*=waterDrag;
        }
      }
      const v=Math.hypot(s.velocityX,s.velocityZ);
      const friction=(s.running?.065:.38)*Math.max(0,gravity-thrust*up);
      const ratio=Math.max(0,1-friction*dt/Math.max(1e-8,v));
      s.velocityX*=ratio;s.velocityZ*=ratio;
    }
  }
  return {state:s,nearDoor,toggleEngine,exit,step,get landingBlocked(){return landingBlocked;}};
}
