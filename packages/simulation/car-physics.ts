import type { DriveInput, DrivePose, DrivingOptions } from './driving';
import { carWheelPositions, sampleCarGround, sedan, type CarGroundContact } from './car-ground';
import { advanceClutch, clutchReleaseTime, engineTorque, gearSwitchLatency, gearSwitchTime, solveWheel } from './jolt-vehicle';
import { vazProfiles, type VazModel, type VazProfile } from './vaz-profiles';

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
  /** World height of the plane fitted to the four wheel contacts. */
  groundHeight: number;
  /** Wheel-center offsets from that plane's origin in +X front, -X front, +X rear, -X rear order. */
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
  mass: 1260, wheelbase: sedan.wheelbase, track: sedan.track, wheelRadius: sedan.wheelRadius,
  centreHeight: 0.53, yawInertia: 2280, frontWeight: 0.55, maxBrakeForce: 12200,
  maxSteer: 0.61, steeringFalloff: 0.062, maxSpeed: 56, reverseSpeed: 8.5,
} as const;
const gravity = 9.81;
const idleRpm = 850, redline = 6900;
const gearRatios = [0, 3.5, 2.11, 1.38, 1.04, 0.82];
const reverseRatio = 3.36, finalDrive = 3.70, efficiency = 0.87;
const maxTorque = 165;
const torqueCurve = [[850, 96], [1700, 132], [2900, 153], [4100, 165], [5500, 159], [6500, 140], [6900, 75]]
  .map(([rpm, torque]) => [rpm / redline, torque / maxTorque] as const);
const vazTorqueCurves = vazProfiles.map(profile => {
  const torqueAtRatedPower = profile.power * 30 / (Math.PI * profile.powerRpm);
  return [[idleRpm, profile.torque * .58], [1650, profile.torque * .78], [profile.torqueRpm, profile.torque],
    [profile.powerRpm, torqueAtRatedPower], [profile.redline, torqueAtRatedPower * .72]]
    .map(([rpm, torque]) => [rpm / profile.redline, torque / profile.torque] as const);
});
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

type Controls = Required<Omit<DriveInput, 'turbo'>>;
type MovingCar = DrivePose & { speed: number; dynamics: DrivingDynamics; model?: VazModel };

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

function rpmAt(speed: number, gear: number, profile?: VazProfile) {
  const ratio = gear < 0 ? profile?.reverseRatio ?? reverseRatio : (profile?.ratios ?? gearRatios)[gear];
  return Math.abs(speed) / (profile?.wheelRadius ?? starterCar.wheelRadius) * ratio * (profile?.finalDrive ?? finalDrive) * (60 / (2 * Math.PI));
}

export function initialDynamics(speed = 0, model?: VazModel): DrivingDynamics {
  const profile = model === undefined ? undefined : vazProfiles[model];
  let gear = speed < 0 ? -1 : speed > 0 ? 1 : 0;
  while (gear > 0 && gear < (profile?.ratios.length ?? 6) - 1 && rpmAt(speed, gear, profile) > (profile?.upshift ?? 5900)) gear++;
  const omega = speed / (profile?.wheelRadius ?? starterCar.wheelRadius);
  return {
    lateralSpeed: 0, yawRate: 0, steeringAngle: 0, rpm: clamp(rpmAt(speed, gear, profile), idleRpm, profile?.redline ?? redline),
    gear, shift: 0, clutchRelease: 0, shiftLatency: 0, remainder: 0, longitudinalAcceleration: 0, lateralAcceleration: 0,
    frontRightOmega: omega, frontLeftOmega: omega, rearRightOmega: omega, rearLeftOmega: omega,
    bodyRoll: 0, rollRate: 0, bodyPitch: 0, pitchRate: 0, bodyHeave: 0, heaveRate: 0,
  };
}

export function steeringLock(speed: number, targetLateralAcceleration = 6.8, profile?: VazProfile) {
  if (profile) return Math.min(profile.maxSteer,
    Math.atan2(profile.wheelbase * targetLateralAcceleration, Math.max(1, speed ** 2)));
  const parkingLock = starterCar.maxSteer / (1 + Math.abs(speed) * starterCar.steeringFalloff);
  return Math.min(parkingLock, Math.atan(starterCar.wheelbase * targetLateralAcceleration / Math.max(1, speed ** 2)));
}

export function powertrain(state: MovingCar, controls: Controls, telemetry: DrivingTelemetry) {
  const dyn = state.dynamics, speed = state.speed, throttle = controls.throttle;
  const profile = state.model === undefined ? undefined : vazProfiles[state.model];
  const drivenRadius = profile?.wheelRadius ?? starterCar.wheelRadius;
  const topGear = (profile?.ratios.length ?? gearRatios.length) - 1;
  const limitRpm = profile?.redline ?? redline;
  const direction = Math.abs(speed) > 0.25 ? Math.sign(speed) : Math.sign(throttle);
  const opposing = direction * throttle < 0;
  let gear = Math.min(dyn.gear, topGear);
  if (Math.abs(speed) <= 0.25 || gear === 0) {
    if (direction < 0) gear = -1;
    else if (direction > 0) gear = Math.max(1, gear);
    else if (Math.abs(speed) < 0.12) gear = 0;
  }
  const brake = Math.max(controls.brake, opposing ? Math.abs(throttle) * 0.72 : 0);
  const load = brake > 0 || opposing ? 0 : Math.abs(throttle);
  const speedCut = gear < 0 ? profile?.reverseSpeed ?? starterCar.reverseSpeed : profile?.maxSpeed ?? starterCar.maxSpeed;
  const governor = clamp((speedCut - Math.abs(speed)) / 1.4, 0, 1);
  const drivenSpeed = (profile?.driveFront === false
    ? dyn.rearRightOmega + dyn.rearLeftOmega : dyn.frontRightOmega + dyn.frontLeftOmega) * drivenRadius / 2;
  if (dyn.shiftLatency <= 0 && gear > 0 && speed >= 0) {
    const wheelRpm = rpmAt(drivenSpeed, gear, profile);
    const wheelSlip = Math.abs(drivenSpeed - speed) / Math.max(2, Math.abs(speed));
    const upRpm = 2600 + ((profile?.upshift ?? 5950) - 2600) * load;
    const downRpm = 1250 + 1350 * load;
    if (gear < topGear && wheelSlip < 0.16 && wheelRpm > upRpm && rpmAt(drivenSpeed, gear + 1, profile) > downRpm + 350) gear++;
    else if (gear > 1 && wheelRpm < downRpm && rpmAt(drivenSpeed, gear - 1, profile) < upRpm - 250) gear--;
  }
  const clutch = advanceClutch(dyn, gear, carStep);
  const rpmDriven = rpmAt(drivenSpeed, gear, profile);
  const clutchRpm = idleRpm + 1350 * load;
  const rpmTarget = clamp(Math.max(rpmDriven, clutchRpm), idleRpm, limitRpm);
  dyn.rpm += (rpmTarget - dyn.rpm) * carStep * (dyn.shift > 0 ? 10 : 15);
  const motorTorque = engineTorque(load, dyn.rpm, limitRpm, profile?.torque ?? maxTorque,
    profile ? vazTorqueCurves[profile.model] : torqueCurve) * governor;
  const ratio = gear < 0 ? -(profile?.reverseRatio ?? reverseRatio) : (profile?.ratios ?? gearRatios)[gear];
  const engineBrake = load === 0 && brake === 0 ? -Math.sign(speed) * clamp((dyn.rpm - 1200) * 0.15, 0, 620) : 0;
  telemetry.engineLoad = load;
  telemetry.powerKw = motorTorque * dyn.rpm * (Math.PI / 30000);
  telemetry.brake = brake;
  return motorTorque * clutch * ratio * (profile?.finalDrive ?? finalDrive) * efficiency / drivenRadius + engineBrake;
}

const wheelOmegaKeys = ['frontRightOmega', 'frontLeftOmega', 'rearRightOmega', 'rearLeftOmega'] as const;
const wheelInertia = 1.02;

export function createCarGround(options: Pick<DrivingOptions, 'surfaceAt' | 'elevationAt' | 'isRoad'>) {
  const surfaceAt = options.surfaceAt ?? ((x, z) => options.isRoad && !options.isRoad(x, z) ? 'paving' : 'asphalt');
  const elevationAt = options.elevationAt ?? (() => 0);
  return { surfaceAt, elevationAt };
}

type Ground = ReturnType<typeof createCarGround>;

function spring(position: number, rate: number, target: number, frequency: number, limit: number) {
  const nextRate = clamp(rate + ((target - position) * frequency ** 2 - rate * frequency * 1.32) * carStep, -4, 4);
  return [clamp(position + nextRate * carStep, -limit, limit), nextRate] as const;
}

function chassisHeightAt(dyn: DrivingDynamics, x: number, z: number) {
  return x * Math.sin(dyn.bodyRoll) * Math.cos(dyn.bodyPitch) - z * Math.sin(dyn.bodyPitch);
}

function updateGroundTelemetry(state: MovingCar, contact: CarGroundContact, telemetry: DrivingTelemetry) {
  const dyn = state.dynamics;
  const wheels = carWheelPositions(state.model);
  const center = state.model === undefined ? starterCar.centreHeight : vazProfiles[state.model].centerHeight;
  const travel: [number, number, number, number] = [0, 0, 0, 0];
  let heave = dyn.bodyHeave;
  for (let i = 0; i < wheels.length; i++) {
    const [x, z] = wheels[i];
    travel[i] = contact.wheels[i].height - contact.height;
    heave = Math.max(heave, travel[i] - chassisHeightAt(dyn, x, z) - sedan.maxCompression);
  }
  const vertical = Math.cos(dyn.bodyRoll) * Math.cos(dyn.bodyPitch);
  for (const { x, z, ground, clearance } of contact.underbody) {
    const height = center + (clearance - center) * vertical + chassisHeightAt(dyn, x, z);
    heave = Math.max(heave, ground - contact.height - height);
  }
  for (let i = 0; i < wheels.length; i++) {
    const [x, z] = wheels[i];
    travel[i] = Math.max(travel[i], heave + chassisHeightAt(dyn, x, z) - sedan.maxExtension);
  }
  telemetry.groundHeight = contact.height;
  telemetry.bodyHeave = heave;
  telemetry.wheelTravel = travel;
}

export function createDrivingTelemetry(state: MovingCar, ground: Ground,
    contact = sampleCarGround(state, ground.elevationAt, state.dynamics.steeringAngle, state.model)): DrivingTelemetry {
  const dyn = state.dynamics;
  const telemetry: DrivingTelemetry = {
    rpm: dyn.rpm, gear: dyn.gear, steeringAngle: dyn.steeringAngle, bodyRoll: dyn.bodyRoll, bodyPitch: dyn.bodyPitch,
    groundHeight: contact.height, bodyHeave: dyn.bodyHeave, wheelTravel: [0, 0, 0, 0], frontWheelSpeed: (dyn.frontRightOmega + dyn.frontLeftOmega) / 2,
    rearWheelSpeed: (dyn.rearRightOmega + dyn.rearLeftOmega) / 2, engineLoad: 0, powerKw: 0, frontSlip: 0, rearSlip: 0,
    tireSlip: 0, impact: 0, surface: ground.surfaceAt(state.x, state.z), throttle: 0, brake: 0, handbrake: 0,
    drifting: Math.abs(dyn.lateralSpeed) > 1.15 && Math.abs(state.speed) > 3,
  };
  updateGroundTelemetry(state, contact, telemetry);
  return telemetry;
}

export function tireForces(state: MovingCar, controls: Controls, ground: Ground, contact: CarGroundContact, telemetry: DrivingTelemetry) {
  const dyn = state.dynamics;
  const profile = state.model === undefined ? undefined : vazProfiles[state.model];
  const wheels = carWheelPositions(state.model);
  const driveForce = powertrain(state, controls, telemetry);
  const surface = ground.surfaceAt(state.x, state.z);
  const roadGrip = tireSurface[surface].grip;
  const steeringDemand = ((profile?.lateralDemand ?? 6.8) + 3.2 * controls.handbrake) * Math.min(1, roadGrip / tireSurface.asphalt.grip);
  const speed = Math.hypot(state.speed, dyn.lateralSpeed);
  const steerTarget = -controls.steer * steeringLock(speed, steeringDemand, profile);
  const steeringResponse = controls.steer === 0 ? 12 : 7.2;
  dyn.steeringAngle += (steerTarget - dyn.steeringAngle) * (1 - Math.exp(-steeringResponse * carStep));
  const turnCos = Math.cos(dyn.steeringAngle), turnSin = Math.sin(dyn.steeringAngle);
  let fx = 0, fz = 0, yawTorque = 0, rolling = 0, vibration = 0;
  let frontSlip = 0, rearSlip = 0, frontOmega = 0, rearOmega = 0;
  const { mass, wheelbase, track, wheelRadius, frontWeight, yawInertia } = profile ?? starterCar;
  const centreHeight = profile?.centerHeight ?? starterCar.centreHeight;
  const maxBrakeForce = profile?.brakeForce ?? starterCar.maxBrakeForce;
  const foreTransfer = mass * dyn.longitudinalAcceleration * centreHeight / wheelbase;
  const sideTransfer = mass * dyn.lateralAcceleration * centreHeight / track;
  for (let i = 0; i < wheels.length; i++) {
    const [x, z] = wheels[i], front = z > 0;
    const { x: wx, z: wz, height } = contact.wheels[i];
    const surface = tireSurface[ground.surfaceAt(wx, wz)];
    const roughness = surface.roughness * (Math.sin(wx * 3.7 + wz * 4.4) + 0.42 * Math.sin(wx * 8.2 - wz * 5.9));
    vibration += roughness / 4;
    const axleShare = front ? frontWeight : 1 - frontWeight;
    const expectedHeight = telemetry.bodyHeave + chassisHeightAt(dyn, x, z);
    const compression = height - contact.height - expectedHeight;
    const travelLoad = clamp((compression + roughness) * 4900, -750, 750);
    const normalForce = compression < -sedan.maxExtension - 0.001 ? 0
      : Math.max(260, (mass * gravity * axleShare - Math.sign(z) * foreTransfer) / 2
        - Math.sign(x) * sideTransfer * axleShare + travelLoad);
    const sc = front ? turnCos : 1, ss = front ? turnSin : 0;
    const longitudinal = state.speed - dyn.yawRate * x;
    const lateral = dyn.lateralSpeed + dyn.yawRate * z;
    const wheelV = longitudinal * sc + lateral * ss;
    const wheelSide = lateral * sc - longitudinal * ss;
    const lock = front ? 0 : controls.handbrake;
    const omegaKey = wheelOmegaKeys[i];
    const lateralArm = z * sc + x * ss, longitudinalArm = z * ss - x * sc;
    const frontBrakeShare = profile?.frontBrakeShare ?? .64;
    const serviceBrake = telemetry.brake * maxBrakeForce * (front ? frontBrakeShare : 1 - frontBrakeShare) / 2;
    const { omega, forceLong, forceSide, longitudinalSlip, lateralSlip } = solveWheel({
      omega: dyn[omegaKey], longitudinal: wheelV, lateral: wheelSide,
      driveTorque: front === (profile?.driveFront ?? true) ? driveForce / 2 * wheelRadius : 0, brakeTorque: (serviceBrake + lock * 5200) * wheelRadius,
      normalForce, surfaceGrip: surface.grip * (profile?.grip ?? 1), longitudinalEffectiveMass: 1 / (1 / mass + longitudinalArm ** 2 / yawInertia),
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
  const grade = clamp(contact.roadPitch, -0.23, 0.23);
  const drag = rolling + (profile?.aeroDrag ?? .43) * state.speed ** 2;
  fz -= Math.sign(state.speed) * Math.min(drag, Math.abs(state.speed) * mass / carStep) + mass * gravity * grade;
  telemetry.frontSlip = frontSlip;
  telemetry.rearSlip = rearSlip;
  telemetry.tireSlip = Math.max(frontSlip, rearSlip);
  telemetry.frontWheelSpeed = frontOmega;
  telemetry.rearWheelSpeed = rearOmega;
  telemetry.surface = surface;
  telemetry.rpm = dyn.rpm;
  telemetry.gear = dyn.gear;
  telemetry.throttle = controls.throttle;
  telemetry.handbrake = controls.handbrake;
  telemetry.steeringAngle = dyn.steeringAngle;
  return { lateral: fx / mass, forward: fz / mass, yaw: yawTorque / yawInertia, vibration };
}

export function applyChassisImpulse(dyn: DrivingDynamics, impactForward: number, impactSide: number) {
  dyn.rollRate = clamp(dyn.rollRate + impactSide * 0.14, -4, 4);
  dyn.pitchRate = clamp(dyn.pitchRate - impactForward * 0.17, -4, 4);
  dyn.heaveRate = clamp(dyn.heaveRate - Math.hypot(impactForward, impactSide) * 0.036, -4, 4);
}

export function suspension(state: MovingCar, forces: ReturnType<typeof tireForces>, contact: CarGroundContact, telemetry: DrivingTelemetry) {
  const dyn = state.dynamics;
  dyn.lateralAcceleration = clamp(forces.lateral, -15, 15);
  dyn.longitudinalAcceleration = clamp(forces.forward, -15, 15);
  const roll = clamp(dyn.lateralAcceleration * 0.017 + Math.atan(contact.crossfall), -0.23, 0.23);
  const pitch = clamp(-dyn.longitudinalAcceleration * 0.013 - Math.atan(contact.roadPitch), -0.22, 0.22);
  [dyn.bodyRoll, dyn.rollRate] = spring(dyn.bodyRoll, dyn.rollRate, roll, 8.5, 0.3);
  [dyn.bodyPitch, dyn.pitchRate] = spring(dyn.bodyPitch, dyn.pitchRate, pitch, 9.5, 0.3);
  const heave = dyn.bodyHeave + telemetry.groundHeight - contact.height;
  [dyn.bodyHeave, dyn.heaveRate] = spring(heave, dyn.heaveRate, forces.vibration, 13.5, 0.24);
  telemetry.bodyRoll = dyn.bodyRoll;
  telemetry.bodyPitch = dyn.bodyPitch;
  updateGroundTelemetry(state, contact, telemetry);
  telemetry.drifting = Math.abs(dyn.lateralSpeed) > 1.15 && Math.abs(state.speed) > 3 && telemetry.rearSlip > 0.4;
}
