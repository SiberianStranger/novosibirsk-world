import { MathUtils } from 'three';
import type { DrivingFrame } from '../simulation/driving';
import { angle, type Walker } from '../simulation/walk';

type ChasePose = Pick<Walker, 'x' | 'z' | 'cameraYaw' | 'cameraPitch' | 'cameraDistance'>;
type CameraInput = { pose: ChasePose; elevation: number; airborne: number; crouched?: boolean; driving?: DrivingFrame };
type OpenSpace = (x: number, z: number, radius: number, y: number) => boolean;
type CameraPoint = [number, number, number];

const { clamp, damp } = MathUtils;

export function createChaseCamera() {
  let previous: { x: number; z: number; driving: boolean } | undefined;
  let yaw = 0, pitch = 0, arm = 0, height = 0, lead = 0, reverse = 0, clearance = 1;
  let reverseActive = false, reverseDelay = 0;
  let offsetX = 0, offsetZ = 0;
  let walkTransition = 0;

  function step({ pose, elevation, airborne, driving, crouched }: CameraInput, dt: number, open: OpenSpace) {
    const car = driving?.occupied ? driving : undefined;
    const inCar = !!car;
    const frame = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    const snap = !previous || Math.hypot(previous.x - pose.x, previous.z - pose.z) > 12;
    if (snap) {
      offsetX = offsetZ = walkTransition = 0;
      reverse = reverseDelay = 0;
      reverseActive = false;
      clearance = 1;
    } else if (previous && previous.driving !== inCar) {
      offsetX += previous.x - pose.x;
      offsetZ += previous.z - pose.z;
      walkTransition = inCar ? 0 : 1;
    }
    previous = { x: pose.x, z: pose.z, driving: inCar };
    offsetX = damp(offsetX, 0, 9, frame);
    offsetZ = damp(offsetZ, 0, 9, frame);
    walkTransition = damp(walkTransition, 0, 11, frame);

    const lateral = car?.physical?.lateralSpeed ?? car?.dynamics?.lateralSpeed ?? 0;
    const forward = car?.speed ?? 0;
    const speed = Math.hypot(lateral, forward);
    if (!car) {
      reverseActive = false;
      reverseDelay = reverse = 0;
    } else {
      const switching = reverseActive ? forward > -0.3 : car.telemetry.gear === -1 && forward < -1.15;
      reverseDelay = switching ? reverseDelay + frame : 0;
      if (reverseDelay >= (reverseActive ? 0.48 : 0.36)) {
        reverseActive = !reverseActive;
        reverseDelay = 0;
      }
      reverse = damp(reverse, reverseActive ? 1 : 0, 2.5, frame);
    }
    const orbit = car ? angle(pose.cameraYaw - car.yaw) : 0;
    const center = 1 - MathUtils.smoothstep(Math.abs(orbit), 0.2, 1.15);
    const drift = Math.atan2(lateral, Math.max(2.5, Math.abs(forward))) * (1 - 2 * reverse);
    const yawTarget = pose.cameraYaw + (inCar ? center * (reverse * Math.PI + drift * 0.45) : 0);
    const pitchTarget = pose.cameraPitch;
    const armTarget = pose.cameraDistance + (inCar ? 3 + Math.min(1.6, speed * 0.072) : 0);
    const deceleration = -(car?.dynamics?.longitudinalAcceleration ?? 0) * Math.sign(forward);
    const braking = clamp(deceleration / 8, 0, 1) * clamp(speed / 2, 0, 1);
    const heightTarget = inCar ? 3.25 + Math.min(0.36, speed * 0.014) + braking * 0.22 : crouched ? 1.82 : 2.25;
    const leadTarget = inCar ? 2.35 + Math.min(2.65, speed * 0.13) : 1.35;
    if (snap || (!inCar && walkTransition < 0.002)) {
      yaw = yawTarget;
      pitch = pitchTarget;
      arm = armTarget;
      height = heightTarget;
      lead = leadTarget;
    } else {
      yaw = angle(yaw + damp(0, angle(yawTarget - yaw), inCar ? 7.5 : 11, frame));
      pitch = damp(pitch, pitchTarget, 11, frame);
      arm = damp(arm, armTarget, 7, frame);
      height = damp(height, heightTarget, 7, frame);
      lead = damp(lead, leadTarget, 6, frame);
    }
    const sx = Math.sin(yaw), cz = Math.cos(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    let eyeX = offsetX - sx * arm * cp, eyeZ = offsetZ - cz * arm * cp;
    const y = elevation + airborne * 0.7;
    const focusHeight=!inCar && crouched ? .92 : 1.49;
    const clearFraction=(dx:number,dz:number) => {
      const segments=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.26));
      for (let i=1;i<=segments;i++) {
        const t=i/segments, sampleY=y+focusHeight+(height+sp*arm-focusHeight)*t;
        if (!open(pose.x+dx*t,pose.z+dz*t,.24,sampleY)) return (i-1)/segments;
      }
      return 1;
    };
    let free=clearFraction(eyeX,eyeZ);
    // A sculpture immediately behind the shoulder can leave the camera inside
    // the actor. Find the closest unobstructed orbit around the same target.
    if (!inCar && Math.hypot(eyeX,eyeZ)*free<1.15) {
      const homeX=eyeX, homeZ=eyeZ;
      for (const angle of [.48,-.48,.95,-.95,1.5,-1.5,2.2,-2.2,Math.PI]) {
        const c=Math.cos(angle),s=Math.sin(angle),dx=homeX*c+homeZ*s,dz=homeZ*c-homeX*s;
        const fraction=clearFraction(dx,dz);
        if (fraction>free) { eyeX=dx;eyeZ=dz;free=fraction; }
        if (Math.hypot(dx,dz)*fraction>=1.65) break;
      }
    }
    clearance = Math.min(free, damp(clearance, free, 7, frame));
    if (!inCar) clearance=Math.max(clearance, Math.min(free,1.15/Math.max(.1,Math.hypot(eyeX,eyeZ))));
    const eye: CameraPoint = [pose.x + eyeX * clearance, y + Math.max(0.42, height + sp * arm * clearance), pose.z + eyeZ * clearance];
    const target: CameraPoint = [pose.x + offsetX * 0.45 + sx * lead,
      y + focusHeight - sp * 0.8 + (car?.telemetry.bodyHeave ?? 0) * 0.25, pose.z + offsetZ * 0.45 + cz * lead];
    return { eye, target };
  }

  return { step, reset: () => { previous = undefined; } };
}
