import type { DriveInput, DrivePose, DrivingOptions } from './driving';
import { advanceClutch, clutchReleaseTime, engineTorque, gearSwitchLatency, gearSwitchTime, solveWheel } from './jolt-vehicle';

export type DrivingSurface = 'asphalt' | 'paving' | 'loose';
export type WheelTravel = readonly [number, number, number, number];

export interface DrivingTelemetry {
  rpm: number;
  gear: number;
  engineLoad: number;
  powerKw: number;
  steeringAngle: number;
  bodyRoll: number;
  bodyPitch: number;
  bodyHeave: number;
  /** Vertical wheel-center offsets in metres, in +X front, -X front, +X rear, -X rear order. */
  wheelTravel: WheelTravel;
  frontWheelSpeed: number;
  rearWheelSpeed: number;
  frontSlip: number;
  rearSlip: number;
  tireSlip: number;
  /** Incoming normal contact speed in m/s, or zero between events. */
  impact: number;
  surface: DrivingSurface;
  throttle: number;
  brake: number;
  handbrake: number;
  drifting: boolean;
}

export const carStep = 1 / 120;
export const starterCar = {
  mass: 1260, wheelbase: 2.58, track: 1.68, wheelRadius: 0.325,
  centreHeight: 0.53, yawInertia: 2280, frontWeight: 0.55, maxBrakeForce: 12200,
  maxSteer: 0.61, steeringFalloff: 0.068, maxSpeed: 56, reverseSpeed: 8.5,
} as const;
const gravity = 9.81;
const idleRpm = 850, redline = 6900;
const gearRatios = [0, 3.5, 2.11, 1.38, 1.04, 0.82];
const reverseRatio = 3.36, finalDrive = 4.12, efficiency = 0.87;
const maxTorque = 165;
const torqueCurve = [[850, 96], [1700, 132], [2900, 153], [4100, 165], [5500, 159], [6500, 140], [6900, 75]]
  .map(([rpm, torque]) => [rpm / redline, torque / maxTorque] as const);
const tireSurface = {
  asphalt: { grip: 1.06, rolling: 0.014, roughness: 0.0016 },
  paving: { grip: 0.85, rolling: 0.025, roughness: 0.010 },
  loose: { grip: 0.57, rolling: 0.075, roughness: 0.023 },
} satisfies Record<DrivingSurface, { grip: number; rolling: number; roughness: number }>;

const savedBounds = {
  lateralSpeed: [-starterCar.maxSpeed, starterCar.maxSpeed], yawRate: [-6, 6], steeringAngle: [-starterCar.maxSteer, starterCar.maxSteer],
  rpm: [idleRpm, redline], gear: [-1, 5], shift: [0, gearSwitchTime],
  clutchRelease: [0, clutchReleaseTime], shiftLatency: [0, gearSwitchLatency], remainder: [0, carStep],
  frontRightOmega: [-200, 200], frontLeftOmega: [-200, 200], rearRightOmega: [-200, 200], rearLeftOmega: [-200, 200],
  longitudinalAcceleration: [-15, 15], lateralAcceleration: [-15, 15],
  bodyRoll: [-0.3, 0.3], rollRate: [-4, 4], bodyPitch: [-0.3, 0.3], pitchRate: [-4, 4],
  bodyHeave: [-0.24, 0.24], heaveRate: [-4, 4],
} as const;
export type DrivingDynamics = { -readonly [Key in keyof typeof savedBounds]: number };

type Controls = Required<DriveInput>;
type MovingCar = DrivePose & { speed: number; dynamics: DrivingDynamics };

export function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, Number.isFinite(value) ? value : 0));
}

export function readDrivingDynamics(value: unknown): DrivingDynamics | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const result = {} as DrivingDynamics;
  for (const key of Object.keys(savedBounds) as (keyof DrivingDynamics)[]) {
    const item = record[key], [low, high] = savedBounds[key];
    if (typeof item !== 'number' || !Number.isFinite(item) || item < low || item > high) return null;
    result[key] = item;
  }
  return Number.isInteger(result.gear) && result.remainder < carStep ? result : null;
}

function rpmAt(speed: number, gear: number) {
  const ratio = gear < 0 ? reverseRatio : gearRatios[gear];
  return Math.abs(speed) / starterCar.wheelRadius * ratio * finalDrive * (60 / (2 * Math.PI));
}

export function initialDynamics(speed = 0): DrivingDynamics {
  let gear = speed < 0 ? -1 : speed > 0 ? 1 : 0;
  while (gear > 0 && gear < 5 && rpmAt(speed, gear) > 5900) gear++;
  const omega = speed / starterCar.wheelRadius;
  return {
    lateralSpeed: 0, yawRate: 0, steeringAngle: 0, rpm: clamp(rpmAt(speed, gear), idleRpm, redline),
    gear, shift: 0, clutchRelease: 0, shiftLatency: 0, remainder: 0, longitudinalAcceleration: 0, lateralAcceleration: 0,
    frontRightOmega: omega, frontLeftOmega: omega, rearRightOmega: omega, rearLeftOmega: omega,
    bodyRoll: 0, rollRate: 0, bodyPitch: 0, pitchRate: 0, bodyHeave: 0, heaveRate: 0,
  };
}

export function steeringLock(speed: number) {
  return starterCar.maxSteer / (1 + Math.abs(speed) * starterCar.steeringFalloff);
}

function powertrain(state: MovingCar, controls: Controls, telemetry: DrivingTelemetry) {
  const dyn = state.dynamics, speed = state.speed, throttle = controls.throttle;
  const direction = Math.abs(speed) > 0.25 ? Math.sign(speed) : Math.sign(throttle);
  const opposing = direction * throttle < 0;
  let gear = dyn.gear;
  if (Math.abs(speed) <= 0.25 || gear === 0) {
    if (direction < 0) gear = -1;
    else if (direction > 0) gear = Math.max(1, gear);
    else if (Math.abs(speed) < 0.12) gear = 0;
  }
  const brake = Math.max(controls.brake, opposing ? Math.abs(throttle) * 0.72 : 0);
  const load = brake > 0 || opposing ? 0 : Math.abs(throttle);
  const speedCut = gear < 0 ? starterCar.reverseSpeed : starterCar.maxSpeed;
  const governor = clamp((speedCut - Math.abs(speed)) / 1.4, 0, 1);
  const drivenSpeed = (dyn.frontRightOmega + dyn.frontLeftOmega) * starterCar.wheelRadius / 2;
  if (dyn.shiftLatency <= 0 && gear > 0 && speed >= 0) {
    const wheelRpm = rpmAt(drivenSpeed, gear);
    const wheelSlip = Math.abs(drivenSpeed - speed) / Math.max(2, Math.abs(speed));
    const upRpm = 2600 + 3350 * load;
    const downRpm = 1250 + 1350 * load;
    if (gear < 5 && wheelSlip < 0.16 && wheelRpm > upRpm && rpmAt(drivenSpeed, gear + 1) > downRpm + 350) gear++;
    else if (gear > 1 && wheelRpm < downRpm && rpmAt(drivenSpeed, gear - 1) < upRpm - 250) gear--;
  }
  const clutch = advanceClutch(dyn, gear, carStep);
  const rpmDriven = rpmAt(drivenSpeed, gear);
  const clutchRpm = idleRpm + 1350 * load;
  const rpmTarget = clamp(Math.max(rpmDriven, clutchRpm), idleRpm, redline);
  dyn.rpm += (rpmTarget - dyn.rpm) * carStep * (dyn.shift > 0 ? 10 : 15);
  const motorTorque = engineTorque(load, dyn.rpm, redline, maxTorque, torqueCurve) * governor;
  const ratio = gear < 0 ? -reverseRatio : gearRatios[gear];
  const engineBrake = load === 0 && brake === 0 ? -Math.sign(speed) * clamp((dyn.rpm - 1200) * 0.15, 0, 620) : 0;
  telemetry.engineLoad = load;
  telemetry.powerKw = motorTorque * dyn.rpm * (Math.PI / 30000);
  telemetry.brake = brake;
  return motorTorque * clutch * ratio * finalDrive * efficiency / starterCar.wheelRadius + engineBrake;
}

const halfTrack = starterCar.track / 2, halfBase = starterCar.wheelbase / 2;
const wheelPositions = [[halfTrack, halfBase], [-halfTrack, halfBase], [halfTrack, -halfBase], [-halfTrack, -halfBase]] as const;
const wheelOmegaKeys = ['frontRightOmega', 'frontLeftOmega', 'rearRightOmega', 'rearLeftOmega'] as const;
const wheelInertia = 1.26;

export function createCarGround(options: Pick<DrivingOptions, 'surfaceAt' | 'elevationAt' | 'isRoad'>) {
  const surfaceAt = options.surfaceAt ?? ((x, z) => options.isRoad && !options.isRoad(x, z) ? 'paving' : 'asphalt');
  const elevationAt = options.elevationAt ?? (() => 0);
  return { surfaceAt, elevationAt };
}

type Ground = ReturnType<typeof createCarGround>;

function spring(position: number, rate: number, target: number, frequency: number, limit: number, impulse = 0) {
  const nextRate = clamp(rate + impulse + ((target - position) * frequency ** 2 - rate * frequency * 1.32) * carStep, -4, 4);
  return [clamp(position + nextRate * carStep, -limit, limit), nextRate] as const;
}

export function createDrivingTelemetry(state: MovingCar, ground: Ground): DrivingTelemetry {
  const dyn = state.dynamics;
  return {
    rpm: dyn.rpm, gear: dyn.gear, steeringAngle: dyn.steeringAngle, bodyRoll: dyn.bodyRoll, bodyPitch: dyn.bodyPitch,
    bodyHeave: dyn.bodyHeave, wheelTravel: [0, 0, 0, 0], frontWheelSpeed: (dyn.frontRightOmega + dyn.frontLeftOmega) / 2,
    rearWheelSpeed: (dyn.rearRightOmega + dyn.rearLeftOmega) / 2, engineLoad: 0, powerKw: 0, frontSlip: 0, rearSlip: 0,
    tireSlip: 0, impact: 0, surface: ground.surfaceAt(state.x, state.z), throttle: 0, brake: 0, handbrake: 0,
    drifting: Math.abs(dyn.lateralSpeed) > 1.15 && Math.abs(state.speed) > 3,
  };
}

export function tireForces(state: MovingCar, controls: Controls, ground: Ground, telemetry: DrivingTelemetry) {
  const dyn = state.dynamics;
  const driveForce = powertrain(state, controls, telemetry);
  const steerTarget = -controls.steer * steeringLock(state.speed);
  const maxSteerChange = (controls.steer === 0 ? 5.6 : 4.2) * carStep;
  dyn.steeringAngle += clamp(steerTarget - dyn.steeringAngle, -maxSteerChange, maxSteerChange);
  const cos = Math.cos(state.yaw), sin = Math.sin(state.yaw);
  const turnCos = Math.cos(dyn.steeringAngle), turnSin = Math.sin(dyn.steeringAngle);
  const centerHeight = ground.elevationAt(state.x, state.z);
  const height: [number, number, number, number] = [0, 0, 0, 0];
  let fx = 0, fz = 0, yawTorque = 0, rolling = 0, foreHeight = 0;
  let frontSlip = 0, rearSlip = 0, frontOmega = 0, rearOmega = 0;
  const { mass, wheelbase, track, wheelRadius, centreHeight, frontWeight, maxBrakeForce, yawInertia } = starterCar;
  const foreTransfer = mass * dyn.longitudinalAcceleration * centreHeight / wheelbase;
  const sideTransfer = mass * dyn.lateralAcceleration * centreHeight / track;
  for (let i = 0; i < wheelPositions.length; i++) {
    const [x, z] = wheelPositions[i], front = z > 0;
    const wx = state.x + cos * x + sin * z, wz = state.z - sin * x + cos * z;
    const surface = tireSurface[ground.surfaceAt(wx, wz)];
    const roughness = surface.roughness * (Math.sin(wx * 3.7 + wz * 4.4) + 0.42 * Math.sin(wx * 8.2 - wz * 5.9));
    const contactElevation = ground.elevationAt(wx, wz) - centerHeight;
    foreHeight += Math.sign(z) * contactElevation / 2;
    height[i] = clamp(contactElevation + roughness, -0.25, 0.25);
    const axleShare = front ? frontWeight : 1 - frontWeight;
    const expectedHeight = dyn.bodyHeave + dyn.bodyRoll * x - dyn.bodyPitch * z;
    const travelLoad = clamp((height[i] - expectedHeight) * 4900, -750, 750);
    const normalForce = Math.max(260, (mass * gravity * axleShare - Math.sign(z) * foreTransfer) / 2
      - Math.sign(x) * sideTransfer * axleShare + travelLoad);
    const sc = front ? turnCos : 1, ss = front ? turnSin : 0;
    const longitudinal = state.speed - dyn.yawRate * x;
    const lateral = dyn.lateralSpeed + dyn.yawRate * z;
    const wheelV = longitudinal * sc + lateral * ss;
    const wheelSide = lateral * sc - longitudinal * ss;
    const lock = front ? 0 : controls.handbrake;
    const omegaKey = wheelOmegaKeys[i];
    const lateralArm = z * sc + x * ss, longitudinalArm = z * ss - x * sc;
    const serviceBrake = telemetry.brake * maxBrakeForce * (front ? 0.32 : 0.18);
    const { omega, forceLong, forceSide, longitudinalSlip, lateralSlip } = solveWheel({
      omega: dyn[omegaKey], longitudinal: wheelV, lateral: wheelSide,
      driveTorque: front ? driveForce / 2 * wheelRadius : 0, brakeTorque: (serviceBrake + lock * 5200) * wheelRadius,
      normalForce, surfaceGrip: surface.grip, longitudinalEffectiveMass: 1 / (1 / mass + longitudinalArm ** 2 / yawInertia),
      lateralEffectiveMass: 1 / (1 / mass + lateralArm ** 2 / yawInertia),
      handbrake: lock, radius: wheelRadius, inertia: wheelInertia, dt: carStep,
    });
    dyn[omegaKey] = clamp(omega, -200, 200);
    const forceX = forceSide * sc + forceLong * ss;
    const forceZ = forceLong * sc - forceSide * ss;
    fx += forceX;
    fz += forceZ;
    yawTorque += z * forceX - x * forceZ;
    rolling += surface.rolling * normalForce;
    const slip = clamp(Math.max(lateralSlip * 2.1, (longitudinalSlip - 0.055) * 2.5, lock)
      * Math.min(1, Math.max(Math.abs(wheelV), Math.abs(wheelSide), Math.abs(omega * wheelRadius - wheelV)) / 3), 0, 1);
    if (front) {
      frontSlip = Math.max(frontSlip, slip);
      frontOmega += omega * 0.5;
    } else {
      rearSlip = Math.max(rearSlip, slip);
      rearOmega += omega * 0.5;
    }
  }
  const frontHeight = (height[0] + height[1]) / 2, rearHeight = (height[2] + height[3]) / 2;
  const rightHeight = (height[0] + height[2]) / 2, leftHeight = (height[1] + height[3]) / 2;
  const grade = clamp(foreHeight / wheelbase, -0.23, 0.23);
  const drag = rolling + 0.43 * state.speed ** 2;
  fz -= Math.sign(state.speed) * Math.min(drag, Math.abs(state.speed) * mass / carStep) + mass * gravity * grade;
  telemetry.frontSlip = frontSlip;
  telemetry.rearSlip = rearSlip;
  telemetry.tireSlip = Math.max(frontSlip, rearSlip);
  telemetry.frontWheelSpeed = frontOmega;
  telemetry.rearWheelSpeed = rearOmega;
  telemetry.wheelTravel = height;
  telemetry.surface = ground.surfaceAt(state.x, state.z);
  telemetry.rpm = dyn.rpm;
  telemetry.gear = dyn.gear;
  telemetry.throttle = controls.throttle;
  telemetry.handbrake = controls.handbrake;
  telemetry.steeringAngle = dyn.steeringAngle;
  return { lateral: fx / mass, forward: fz / mass, yaw: yawTorque / starterCar.yawInertia,
    roadPitch: (frontHeight - rearHeight) / wheelbase,
    crossfall: (rightHeight - leftHeight) / track, height: (frontHeight + rearHeight) / 2 };
}

export function suspension(state: MovingCar, forces: ReturnType<typeof tireForces>, telemetry: DrivingTelemetry,
  impact: number, incomingForward: number) {
  const dyn = state.dynamics;
  dyn.lateralAcceleration = clamp(forces.lateral, -15, 15);
  dyn.longitudinalAcceleration = clamp(forces.forward, -15, 15);
  const roll = clamp(dyn.lateralAcceleration * 0.017 + forces.crossfall, -0.23, 0.23);
  const pitch = clamp(-dyn.longitudinalAcceleration * 0.013 - forces.roadPitch, -0.22, 0.22);
  [dyn.bodyRoll, dyn.rollRate] = spring(dyn.bodyRoll, dyn.rollRate, roll, 8.5, 0.3);
  [dyn.bodyPitch, dyn.pitchRate] = spring(dyn.bodyPitch, dyn.pitchRate, pitch, 9.5, 0.3, impact * 0.09 * Math.sign(incomingForward));
  [dyn.bodyHeave, dyn.heaveRate] = spring(dyn.bodyHeave, dyn.heaveRate, forces.height, 13.5, 0.24, -impact * 0.035);
  telemetry.bodyRoll = dyn.bodyRoll;
  telemetry.bodyPitch = dyn.bodyPitch;
  telemetry.bodyHeave = dyn.bodyHeave;
  telemetry.drifting = Math.abs(dyn.lateralSpeed) > 1.15 && Math.abs(state.speed) > 3 && telemetry.rearSlip > 0.4;
}
