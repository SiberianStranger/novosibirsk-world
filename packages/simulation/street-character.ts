import type { PedestrianFall } from './pedestrian-contact';
import type { Quaternion } from './rigid-world';

export interface StreetCharacterIntent {
  id: string;
  x: number;
  z: number;
  y?: number;
  yaw: number;
  speed: number;
}

export interface StreetCharacterFrame {
  x: number;
  y: number;
  z: number;
  yaw: number;
  rotation: Quaternion;
  fall?: PedestrianFall;
}

export const streetCharacterBudget = 4;

export const humanJointNames = ['torso','head','armL','forearmL','thighL','shinL','footL',
  'armR','forearmR','thighR','shinR','footR'] as const;
export type HumanJointPose = Record<string, Quaternion>;
