export type VazModel = 0 | 1 | 2;

export interface VazProfile {
  model: VazModel;
  mass: number;
  wheelbase: number;
  centerHeight: number;
  frontWeight: number;
  width: number;
  height: number;
  front: number;
  rear: number;
  track: number;
  wheels: readonly { x: number; z: number }[];
  wheelRadius: number;
  driveFront: boolean;
  torque: number;
  torqueRpm: number;
  power: number;
  powerRpm: number;
  ratios: readonly number[];
  reverseRatio: number;
  finalDrive: number;
  redline: number;
  upshift: number;
  maxSpeed: number;
  reverseSpeed: number;
  turnRadius: number;
  maxSteer: number;
  steerRate: number;
  lateralDemand: number;
  yawInertia: number;
  brakeForce: number;
  frontBrakeShare: number;
  grip: number;
  aeroDrag: number;
  suspension: number;
  stiffness: number;
  compression: number;
  rebound: number;
}

const classicRatios = [0, 3.75, 2.30, 1.49, 1];
const samaraRatios = [0, 3.636, 1.95, 1.357, .941, .784];

function axleGeometry(wheelbase: number, frontTrack: number, rearTrack: number, turnRadius: number) {
  const rearAxleRadius = Math.sqrt(turnRadius ** 2 - wheelbase ** 2) - frontTrack / 2;
  return {
    wheelbase, track: (frontTrack + rearTrack) / 2, turnRadius,
    maxSteer: Math.atan(wheelbase / rearAxleRadius),
    wheels: [frontTrack, rearTrack].flatMap((track, axle) =>
      [track / 2, -track / 2].map(x => ({ x, z: (axle ? -1 : 1) * wheelbase / 2 }))),
  };
}

const samara = {
  ...axleGeometry(2.46, 1.40, 1.37, 5.2), wheelRadius: .292, driveFront: true,
  ratios: samaraRatios, reverseRatio: 3.53, finalDrive: 3.7, redline: 6400, upshift: 5850,
  maxSpeed: 158 / 3.6, reverseSpeed: 8.3, frontBrakeShare: .68, lateralDemand: 7,
  steerRate: 1.4, grip: 1, suspension: .32, stiffness: 34, compression: 4.6, rebound: 6,
};

/** Series specs and separately documented fitted simulator parameters. */
export const vazProfiles: readonly [VazProfile, VazProfile, VazProfile] = [
  {
    ...axleGeometry(2.424, 1.349, 1.305, 5.6), model: 0,
    mass: 955, centerHeight: .53, frontWeight: 515 / 955, width: 1.611, height: 1.44,
    front: 1.80, rear: 2.258, wheelRadius: .292, driveFront: false, torque: 87, torqueRpm: 3400, power: 43200, powerRpm: 5600,
    ratios: classicRatios, reverseRatio: 3.87, finalDrive: 4.3, redline: 6200, upshift: 5700,
    maxSpeed: 142 / 3.6, reverseSpeed: 7.8, steerRate: 1.25, lateralDemand: 6.8,
    yawInertia: 1410, brakeForce: 8500, frontBrakeShare: .64, grip: .94, aeroDrag: .49,
    suspension: .33, stiffness: 30, compression: 4.4, rebound: 5.7,
  },
  {
    ...samara, model: 1, mass: 985, centerHeight: .51, frontWeight: .59,
    width: 1.65, height: 1.40, front: 2.06, rear: 1.93,
    torque: 120, torqueRpm: 3000, power: 59500, powerRpm: 5200, yawInertia: 1370, brakeForce: 9000, aeroDrag: .43,
  },
  {
    ...samara, model: 2, mass: 970, centerHeight: .52, frontWeight: .58,
    width: 1.65, height: 1.40, front: 2.015, rear: 2.19,
    torque: 106.4, torqueRpm: 3400, power: 52600, powerRpm: 5600, finalDrive: 3.9, maxSpeed: 154 / 3.6,
    yawInertia: 1480, brakeForce: 8800, aeroDrag: .42, stiffness: 32, rebound: 5.8,
  },
];

const rotation: readonly VazModel[] = [0, 1, 2, 0, 1, 2, 0, 2, 1, 0];

export const vazModelAt = (index: number): VazModel => index < 0 ? 0 : rotation[index % rotation.length];

export const legacyVazModelAt = (index: number): VazModel => index % 3 !== 0 ? 0 : index % 6 === 0 ? 1 : 2;

export const isVazModel = (model: unknown): model is VazModel => model === 0 || model === 1 || model === 2;
