import * as T from 'three';

/** Contact landmarks in the body's unscaled +Z forward, +X left frame, in metres. */
export interface VehicleSeatAnchors {
  hip: T.Vector3;
  leftHand: T.Vector3;
  rightHand: T.Vector3;
  leftFoot: T.Vector3;
  rightFoot: T.Vector3;
}

export interface VehicleSeatPose extends VehicleSeatAnchors {
  carrier: T.Matrix4;
  pilot?: true;
  model?: number;
}

export function createMatureVehiclePose(root: T.Object3D, model: T.Object3D) {
  const joint = (name: string) => {
    const value = model.getObjectByName(name);
    if (!value) throw new Error(`Missing mature driver joint ${name}`);
    return value;
  };
  const hips = joint('Pelvis');
  const halfPalm = .043;
  const palmLength = new T.Vector3(0, halfPalm, 0);
  const zAxis = new T.Vector3(0, 0, 1);
  const footVector = new T.Vector3(0, -.03, 1).normalize();
  const carrierRotation = new T.Quaternion();
  const aimRotation = new T.Quaternion(), parentInverse = new T.Quaternion();
  const handRotation = new T.Quaternion(), footRotation = new T.Quaternion();
  const axis = new T.Vector3(), pole = new T.Vector3(), upperPoint = new T.Vector3();
  const lowerPoint = new T.Vector3(), from = new T.Vector3(), to = new T.Vector3();
  const target = new T.Vector3(), contact = new T.Vector3(), rotationDirection = new T.Vector3();
  const palmNormal = new T.Vector3(), palmForward = new T.Vector3(), palmSide = new T.Vector3();
  const palmBasis = new T.Matrix4();
  const saved = new Map<T.Object3D, T.Quaternion>();
  const extra = new T.Vector3();
  const position = (value: T.Object3D) => value.getWorldPosition(new T.Vector3());
  const chain = (prefix: string, names: readonly [string, string, string]) => {
    const [upper, lower, end] = names.map(name => joint(prefix + name));
    return { upper, lower, end,
      upperLength: position(upper).distanceTo(position(lower)), lowerLength: position(lower).distanceTo(position(end)) };
  };
  const limbs = (['L', 'R'] as const).map(side => {
    const prefix = side + '_';
    const sign = side === 'L' ? 1 : -1;
    const arm = chain(prefix, ['Upperarm', 'Forearm', 'Hand']);
    const leg = chain(prefix, ['Thigh', 'Calf', 'Foot']);
    const toe = joint(prefix + 'ToeBase');
    const fingers = ['Index', 'Mid', 'Ring', 'Pinky', 'Thumb'].flatMap(digit => [1, 2, 3].map(link => ({
      joint: joint(prefix + digit + link), flex: T.MathUtils.degToRad(digit === 'Thumb' ?
        [9, 18, 12][link - 1] : [49, 60, 28][link - 1]), axis: zAxis.clone().multiplyScalar(-sign),
    })));
    const footBind = leg.end.getWorldQuaternion(new T.Quaternion());
    const footFront = position(toe).sub(position(leg.end)).normalize();
    const footSole = position(toe).sub(position(leg.end)).add(new T.Vector3(0, -.017, 0))
      .applyQuaternion(footBind.clone().invert());
    return { side, sign, arm, leg, fingers, footBind, footFront, footSole,
      elbowPole: new T.Vector3(sign * .23, -1, -.08), kneePole: new T.Vector3(sign * .11, .74, 1) };
  });
  for (const { arm, leg, fingers } of limbs) {
    for (const { upper, lower, end } of [arm, leg])
      for (const bone of [upper, lower, end]) saved.set(bone, new T.Quaternion());
    for (const finger of fingers) saved.set(finger.joint, new T.Quaternion());
  }
  let applied = false;

  function aim(bone: T.Object3D, tip: T.Object3D, point: T.Vector3) {
    bone.getWorldPosition(from);
    tip.getWorldPosition(to).sub(from).normalize();
    rotationDirection.copy(point).sub(from).normalize();
    bone.parent!.getWorldQuaternion(parentInverse).invert();
    aimRotation.setFromUnitVectors(to.applyQuaternion(parentInverse), rotationDirection.applyQuaternion(parentInverse));
    bone.quaternion.premultiply(aimRotation).normalize();
    bone.updateMatrixWorld(true);
  }

  function orient(bone: T.Object3D, rotation: T.Quaternion) {
    bone.parent!.getWorldQuaternion(parentInverse).invert();
    bone.quaternion.multiplyQuaternions(parentInverse, rotation).normalize();
    bone.updateMatrixWorld(true);
  }

  function solve({ upper, lower, end, upperLength, lowerLength }: ReturnType<typeof chain>,
    point: T.Vector3, bend: T.Vector3) {
    upper.getWorldPosition(upperPoint);
    axis.copy(point).sub(upperPoint);
    const reach = T.MathUtils.clamp(axis.length(), Math.abs(upperLength - lowerLength) + .001, upperLength + lowerLength - .001);
    axis.normalize();
    pole.copy(bend).applyQuaternion(carrierRotation).addScaledVector(axis, -pole.dot(axis)).normalize();
    const along = (upperLength ** 2 - lowerLength ** 2 + reach ** 2) / (2 * reach);
    lowerPoint.copy(upperPoint).addScaledVector(axis, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
    aim(upper, lower, lowerPoint);
    aim(lower, end, point);
  }

  return {
    reset() {
      if (!applied) return;
      for (const [bone, rotation] of saved) bone.quaternion.copy(rotation);
      applied = false;
    },
    apply(seat: VehicleSeatPose) {
      for (const [bone, rotation] of saved) rotation.copy(bone.quaternion);
      // The actor stays outside the instanced fleet and uses exactly the
      // current visual body transform, including suspension pitch and roll.
      seat.carrier.decompose(root.position, carrierRotation, extra);
      root.quaternion.copy(carrierRotation);
      root.updateWorldMatrix(true, true);
      hips.getWorldPosition(target);
      root.position.add(contact.copy(seat.hip).applyMatrix4(seat.carrier).sub(target));
      root.updateMatrixWorld(true);
      for (const limb of limbs) {
        const { arm, leg, sign, side, fingers, elbowPole, kneePole, footBind, footFront, footSole } = limb;
        contact.copy(side === 'L' ? seat.leftHand : seat.rightHand).applyMatrix4(seat.carrier);
        arm.upper.getWorldPosition(upperPoint);
        palmForward.copy(contact).sub(upperPoint).normalize();
        target.copy(contact).addScaledVector(palmForward, -halfPalm);
        solve(arm, target, elbowPole);
        arm.end.getWorldPosition(target);
        palmForward.copy(contact).sub(target).normalize();
        palmNormal.set(-sign, -0.55, 0).applyQuaternion(carrierRotation)
          .addScaledVector(palmForward, -palmNormal.dot(palmForward)).normalize().multiplyScalar(sign);
        palmSide.copy(palmNormal).cross(palmForward).normalize();
        orient(arm.end, handRotation.setFromRotationMatrix(palmBasis.makeBasis(palmNormal, palmForward, palmSide)));
        for (const finger of fingers) finger.joint.quaternion.multiply(aimRotation.setFromAxisAngle(finger.axis, finger.flex));

        footRotation.setFromUnitVectors(footFront, footVector).multiply(footBind).premultiply(carrierRotation);
        contact.copy(side === 'L' ? seat.leftFoot : seat.rightFoot).applyMatrix4(seat.carrier);
        target.copy(contact).sub(to.copy(footSole).applyQuaternion(footRotation));
        solve(leg, target, kneePole);
        orient(leg.end, footRotation);
      }
      applied = true;
    },
    measure(seat: VehicleSeatPose) {
      const distance = (point: T.Vector3, anchor: T.Vector3) => point.distanceTo(anchor.clone().applyMatrix4(seat.carrier));
      const [left, right] = limbs.map(({ arm, leg, side, footSole }) => {
        const grip = palmLength.clone().applyQuaternion(arm.end.getWorldQuaternion(new T.Quaternion())).add(position(arm.end));
        const sole = footSole.clone().applyQuaternion(leg.end.getWorldQuaternion(new T.Quaternion())).add(position(leg.end));
        return {
          hand: distance(grip, side === 'L' ? seat.leftHand : seat.rightHand),
          foot: distance(sole, side === 'L' ? seat.leftFoot : seat.rightFoot),
        };
      });
      return { model: seat.model, hip: distance(position(hips), seat.hip), left, right };
    },
  };
}
