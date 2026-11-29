// Jolt Physics Library (https://github.com/jrouwe/JoltPhysics)
// SPDX-FileCopyrightText: 2021 Jorrit Rouwe
// SPDX-License-Identifier: MIT
// Ported from Jolt commit 7c06cfc25903844e2b9e1618bb7b107969f9b607.
// LinearCurve::GetValue, VehicleEngine::GetTorque, VehicleTransmission::Update,
// and the planar wheel contact calculations of WheelWV::Update and
// WheeledVehicleController::SolveLongitudinalAndLateralConstraints.

type Curve = readonly (readonly [number, number])[];

function curveValue(points: Curve, input: number) {
  const upper = points.findIndex(([value]) => value >= input);
  if (upper === 0) return points[0][1];
  if (upper < 0) return points[points.length - 1][1];
  const [x1, y1] = points[upper - 1], [x2, y2] = points[upper];
  return y1 + (input - x1) * (y2 - y1) / (x2 - x1);
}

export function engineTorque(load: number, rpm: number, redline: number, maxTorque: number, normalizedTorque: Curve) {
  return load * maxTorque * curveValue(normalizedTorque, rpm / redline);
}

export const gearSwitchTime = 0.105;
export const clutchReleaseTime = 0.145;
export const gearSwitchLatency = 0.24;

type Transmission = { gear: number; shift: number; clutchRelease: number; shiftLatency: number };

/** Jolt's automatic shift, clutch release and post-release lockout stages. */
export function advanceClutch(state: Transmission, gear: number, dt: number) {
  if (gear !== state.gear) {
    state.shift = state.gear === 0 ? 0 : gearSwitchTime;
    state.clutchRelease = clutchReleaseTime;
    state.shiftLatency = gearSwitchLatency;
    state.gear = gear;
    return 0;
  }
  if (state.shift > 0) {
    state.shift = Math.max(0, state.shift - dt);
    return 0;
  }
  if (state.clutchRelease > 0) {
    state.clutchRelease = Math.max(0, state.clutchRelease - dt);
    return 1 - state.clutchRelease / clutchReleaseTime;
  }
  state.shiftLatency = Math.max(0, state.shiftLatency - dt);
  return 1;
}

const longitudinalCurve = [[0, 0], [0.06, 1.2], [0.2, 1]] as const;
const lateralCurve = [[0, 0], [3, 1.2], [20, 1]] as const;

interface WheelContact {
  omega: number;
  longitudinal: number;
  lateral: number;
  driveTorque: number;
  brakeTorque: number;
  normalForce: number;
  surfaceGrip: number;
  longitudinalEffectiveMass: number;
  lateralEffectiveMass: number;
  handbrake: number;
  radius: number;
  inertia: number;
  dt: number;
}

/** Jolt's wheel angular impulse and slip curves adapted to one planar force solve. */
export function solveWheel({ omega, longitudinal, lateral, driveTorque, brakeTorque, normalForce, surfaceGrip,
  longitudinalEffectiveMass, lateralEffectiveMass, handbrake, radius, inertia, dt }: WheelContact) {
  const predicted = omega * (1 - 0.23 * dt) + driveTorque * dt / inertia;
  const braked = Math.sign(predicted) * Math.max(0, Math.abs(predicted) - brakeTorque * dt / inertia);
  const friction = surfaceGrip * normalForce;
  if (friction <= 0) {
    return { omega: braked, forceLong: 0, forceSide: 0, longitudinalSlip: 0, lateralSlip: 0 };
  }
  // The service brakes release near the rolling-slip peak. The rear handbrake
  // is mechanical and can still hold that wheel at zero angular speed.
  const antiLockFloor = 0.91 * Math.abs(longitudinal) / radius;
  const antiLock = brakeTorque > 0 && handbrake <= 0.05 && Math.abs(longitudinal) > 1.6 &&
    braked * Math.sign(longitudinal) < antiLockFloor;
  const locked = !antiLock && brakeTorque > 0 && braked === 0;
  const tireVelocity = antiLock ? longitudinal * 0.91 : braked * radius;
  const longitudinalSlip = Math.abs(tireVelocity - longitudinal) / Math.max(0.001, Math.abs(longitudinal));
  const contactSpeed = Math.hypot(longitudinal, lateral);
  const lateralSlip = contactSpeed < 0.001 ? 0 : Math.acos(Math.min(1, Math.abs(longitudinal) / contactSpeed));
  const maxLongitudinal = friction * curveValue(longitudinalCurve, longitudinalSlip);
  const stopForce = Math.abs(longitudinal) * longitudinalEffectiveMass / dt;
  const desiredLongitudinal = antiLock ? -Math.sign(longitudinal) * Math.min(brakeTorque / radius, stopForce)
    : locked ? -Math.sign(longitudinal) * stopForce : (braked - longitudinal / radius) * inertia / (radius * dt);
  const forceLong = Math.max(-maxLongitudinal, Math.min(maxLongitudinal, desiredLongitudinal));

  // The upstream vehicle solves both impulses iteratively. The planar city
  // applies the wheel impulses together, with relaxation to share the chassis.
  const available = Math.sqrt(Math.max(0, 1 - (forceLong / (friction * 1.2)) ** 2));
  const maxLateral = friction * curveValue(lateralCurve, lateralSlip * 180 / Math.PI) * available * (1 - 0.56 * handbrake);
  const desiredLateral = -lateral * lateralEffectiveMass * 0.23 / dt;
  const forceSide = Math.max(-maxLateral, Math.min(maxLateral, desiredLateral));
  return {
    omega: antiLock ? tireVelocity / radius : locked ? 0 : braked - forceLong * radius * dt / inertia,
    forceLong, forceSide, longitudinalSlip, lateralSlip,
  };
}
