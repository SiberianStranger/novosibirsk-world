import type { AircraftState } from '../simulation/aircraft';
import type { Walker } from '../simulation/walk';
import { angle } from '../simulation/walk';

// Orbit angles are world-relative. The pilot can pivot under a fixed view.
// Filter the arm independently so braking pulls it in without horizon roll.
export function flightCamera() {
  let yaw=0,pitch=0,extension=0,rate=0,previousSpeed=0,active=false;
  return {
    reset(){active=false;},
    update(dt:number,p:Walker,s:AircraftState) {
      const speed=Math.hypot(s.velocityX,s.velocityZ);
      if(!active) {
        yaw=p.cameraYaw;pitch=p.cameraPitch;extension=rate=0;previousSpeed=speed;active=true;
      }
      const h=Math.max(0,Math.min(dt,.1)),gain=1-Math.exp(-9*h);
      yaw=angle(yaw+angle(p.cameraYaw-yaw)*gain);
      pitch+=(p.cameraPitch-pitch)*gain;
      const acceleration=(speed-previousSpeed)/Math.max(.001,h);
      previousSpeed=speed;
      const demand=.105*speed+Math.max(-2.7,Math.min(2.7,.23*acceleration));
      rate+=(16*(demand-extension)-6*rate)*h;
      extension+=rate*h;
      return {yaw,pitch:pitch+.25,arm:10+p.cameraDistance*2+extension};
    },
  };
}
