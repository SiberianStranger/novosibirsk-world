import * as T from 'three';
import { fallTiming, type PedestrianFall } from '../simulation/pedestrian-contact';

// Limb offsets use the local axes of the shipped rigs. The separate pivot keeps the
// animation mixer, world position, yaw, jump and camera transforms independent.
const limbs: [string, string, number, number, number][] = [
  ['Torso_8', 'Spine01', 0.14, 0.17, 0.12],
  ['Head_10', 'Head', -0.16, 0.13, 0.18],
  ['UpperArm.L_13', 'L_Upperarm', 0.34, -0.12, 0.36],
  ['UpperArm.R_23', 'R_Upperarm', -0.57, 0.16, -0.32],
  ['LowerArm.L_14', 'L_Forearm', 0.63, 0.1, 0.09],
  ['LowerArm.R_24', 'R_Forearm', 0.38, -0.12, -0.08],
  ['UpperLeg.L_32', 'L_Thigh', -0.35, 0.06, 0.20],
  ['UpperLeg.R_35', 'R_Thigh', -0.17, -0.12, -0.27],
  ['LowerLeg.L_33', 'L_Calf', 0.54, 0, 0],
  ['LowerLeg.R_36', 'R_Calf', 0.31, 0, 0],
];
const supports: [string, string, number][] = [
  ['Head_10', 'Head', 0.16],
  ['Torso_8', 'Spine02', 0.15],
  ['Hips_6', 'Pelvis', 0.13],
  ['Palm.L_15', 'L_Hand', 0.07],
  ['Palm.R_25', 'R_Hand', 0.07],
  ['LowerLeg.L_33', 'L_Calf', 0.09],
  ['LowerLeg.R_36', 'R_Calf', 0.09],
  ['Foot.L_3', 'L_Foot', 0.10],
  ['Foot.R_40', 'R_Foot', 0.10],
];

export function createPedestrianFallPose(root: T.Group, model: T.Object3D, mature = false) {
  const pivot = new T.Group();
  root.add(pivot);
  pivot.add(model);
  const resolve = (civilian: string, adult: string) =>
    model.getObjectByName(mature ? adult : civilian) ?? model.getObjectByName(civilian.replace('.', ''));
  const articulated = limbs.flatMap(([civilian, adult, x, y, z]) => {
    const joint = resolve(civilian, adult);
    return joint ? [{ joint, x, y, z, baseline: new T.Quaternion() }] : [];
  });
  const probes = supports.flatMap(([civilian, adult, radius]) => {
    const joint = resolve(civilian, adult);
    return joint ? [{ joint, radius }] : [];
  });
  // Each target is the direction of a simulated link in world coordinates.
  // Convert the correction back through the animated bone's parent before applying it.
  const targets = [
    ['pelvis','Hips_6','Pelvis','Torso_8','Spine01'],
    ['torso','Torso_8','Spine01','Neck_9','Spine02'],
    ['head','Head_10','Head','',''],
    ['armL','UpperArm.L_13','L_Upperarm','LowerArm.L_14','L_Forearm'],
    ['armR','UpperArm.R_23','R_Upperarm','LowerArm.R_24','R_Forearm'],
    ['forearmL','LowerArm.L_14','L_Forearm','Palm.L_15','L_Hand'],
    ['forearmR','LowerArm.R_24','R_Forearm','Palm.R_25','R_Hand'],
    ['thighL','UpperLeg.L_32','L_Thigh','LowerLeg.L_33','L_Calf'],
    ['thighR','UpperLeg.R_35','R_Thigh','LowerLeg.R_36','R_Calf'],
    ['shinL','LowerLeg.L_33','L_Calf','Foot.L_3','L_Foot'],
    ['shinR','LowerLeg.R_36','R_Calf','Foot.R_40','R_Foot'],
    ['footL','Foot.L_3','L_Foot','','L_ToeBase'],
    ['footR','Foot.R_40','R_Foot','','R_ToeBase'],
  ].flatMap(([key, civilian, adult, endA, endB]) => {
    const bone = resolve(civilian,adult);
    if (!bone?.parent) return [];
    const tip = (mature ? endB : endA) ? resolve(endA,endB) : undefined;
    const origin = bone.getWorldPosition(new T.Vector3());
    const direction = tip ? tip.getWorldPosition(new T.Vector3()).sub(origin)
      : key.startsWith('foot') ? new T.Vector3(0,0,1)
      : origin.sub(bone.parent.getWorldPosition(new T.Vector3()));
    const bindAxis = direction.normalize().applyQuaternion(bone.getWorldQuaternion(new T.Quaternion()).invert());
    const neutral = root.getWorldQuaternion(new T.Quaternion()).invert()
      .multiply(bone.getWorldQuaternion(new T.Quaternion()));
    return [{ key, bone, bindAxis, neutral, baseline: new T.Quaternion() }];
  });
  const worldQ = new T.Quaternion(), parentQ = new T.Quaternion(), correction = new T.Quaternion();
  const current = new T.Vector3(), desired = new T.Vector3();
  let physicalPose = false;
  const axis = new T.Vector3();
  const pivotCenter = new T.Vector3(0, 0.87, 0);
  const offset = new T.Quaternion();
  const euler = new T.Euler();
  let posed = false;
  return {
    reset() {
      if (!posed) return;
      if (physicalPose) {
        for (const target of targets) target.bone.quaternion.copy(target.baseline);
        physicalPose = false;
      } else for (const { joint, baseline } of articulated) joint.quaternion.copy(baseline);
      pivot.position.set(0, 0, 0);
      pivot.quaternion.identity();
      posed = false;
    },
    apply(fall: PedestrianFall | undefined) {
      if (!fall) return;
      if (fall.directions || fall.orientations) {
        const weight = fall.orientations ? fall.airborneBailout ? T.MathUtils.smoothstep(fall.age,.01,.25) : 1
          : fall.recovering ? 1 - T.MathUtils.smoothstep(fall.age,0,.6)
          : fall.airborneBailout ? T.MathUtils.smoothstep(fall.age, .025, .22) : 1;
        for (const { key, bone, bindAxis, neutral, baseline } of targets) {
          baseline.copy(bone.quaternion);
          const physical = fall.orientations?.[key];
          if (physical) {
            correction.set(physical.x,physical.y,physical.z,physical.w).multiply(neutral);
            bone.parent!.getWorldQuaternion(parentQ).invert();
            bone.quaternion.slerp(parentQ.multiply(correction), weight);
            continue;
          }
          const aim = fall.directions?.[key];
          if (!aim) continue;
          bone.getWorldQuaternion(worldQ);
          current.copy(bindAxis).applyQuaternion(worldQ);
          desired.set(aim.x,aim.y,aim.z).normalize();
          correction.setFromUnitVectors(current,desired).multiply(worldQ);
          bone.parent!.getWorldQuaternion(parentQ).invert();
          bone.quaternion.slerp(parentQ.multiply(correction),weight);
        }
        if (fall.recovering && fall.recoveryFloor !== undefined && probes.length) {
          // The capsule rises before the knees straighten. Keep the lowest hand,
          // knee or foot on the ground until gait takes the pose back.
          let lowest = Infinity;
          for (const { joint, radius } of probes) lowest = Math.min(lowest,joint.getWorldPosition(current).y-radius);
          root.getWorldQuaternion(parentQ).invert();
          pivot.position.set(0,T.MathUtils.clamp(fall.recoveryFloor-lowest,-.55,.15),0).applyQuaternion(parentQ);
        }
        physicalPose = posed = true;
        return;
      }
      const { direction, age, speed } = fall;
      const { landing, rise, end } = fallTiming(speed);
      const down = T.MathUtils.smoothstep(age, 0, landing);
      const recovery = T.MathUtils.smoothstep(age, rise, end);
      const amount = down * (1 - recovery);
      const bodyDriven = 'bodyDriven' in fall && fall.bodyDriven === true;
      const recovering = 'recovering' in fall && fall.recovering === true;
      if (!bodyDriven) {
        const yaw = direction - root.rotation.y;
        const turn = direction - root.rotation.y + 0.21 * Math.sin(yaw);
        const groundAge = Math.max(0, age - landing);
        const rebound = 0.11 * Math.sin(groundAge * 17) * Math.exp(-groundAge * 8);
        const pitch = amount * (Math.PI / 2 + 0.08 * Math.cos(yaw) - rebound);
        pivot.quaternion.setFromAxisAngle(axis.set(Math.cos(turn), 0, -Math.sin(turn)), pitch);
        pivot.position.copy(pivotCenter).sub(axis.copy(pivotCenter).applyQuaternion(pivot.quaternion));
        pivot.position.y -= amount * 0.77;
        if (age < landing) {
          pivot.position.y += Math.min(0.21, speed * 0.017) * Math.sin(age / landing * Math.PI);
        }
      }
      for (const [i, limb] of articulated.entries()) {
        const lag = Math.max(0, age - i % 3 * 0.04);
        const swing = 0.58 * Math.sin(lag * (11 + i)) * Math.exp(-lag * 4.5);
        const weight = bodyDriven
          ? (recovering ? (1 - T.MathUtils.smoothstep(age, 0, 0.6)) : T.MathUtils.smoothstep(lag, 0, 0.24))
          : T.MathUtils.smoothstep(lag, 0, 0.23) * (1 - recovery);
        limb.baseline.copy(limb.joint.quaternion);
        euler.set(limb.x * (0.75 + swing) * weight, limb.y * weight, limb.z * (1 - swing) * weight);
        limb.joint.quaternion.multiply(offset.setFromEuler(euler));
      }
      posed = true;
      if (bodyDriven) return;
      // The pivot follows the lowest support on flat ground. No skin deformation
      // or per-triangle collision queries are needed for these short reactions.
      root.updateWorldMatrix(true, true);
      let penetration = 0;
      for (const { joint, radius } of probes) {
        const sole = joint.matrixWorld.elements[13] - radius;
        penetration = Math.max(penetration, root.matrixWorld.elements[13] - sole);
      }
      pivot.position.y += penetration * T.MathUtils.smoothstep(amount, 0, 0.6);
    },
  };
}
