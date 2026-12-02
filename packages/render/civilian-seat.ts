import { Matrix3, MathUtils, Object3D, Quaternion, Vector3 } from 'three';
import { seatMotionDuration, type SeatedPose } from '../simulation/seating';

export type CivilianSeatPose = SeatedPose & { height: number };

const endOfDescent = .82;
const benchClipSupport = .405;

export function civilianSeatSample(seat: SeatedPose, clipDuration: number) {
  if (seat.motion === 'sitDown') return endOfDescent * MathUtils.clamp(seat.time / seatMotionDuration.sitDown,0,1);
  if (seat.motion === 'standUp') return endOfDescent * MathUtils.clamp(1-seat.time / seatMotionDuration.standUp,0,1);
  return endOfDescent + (clipDuration-endOfDescent-.10) * (seat.time % seatMotionDuration.seatedIdle) / seatMotionDuration.seatedIdle;
}

/** Fit the civilian's native chair animation to the environment while keeping its independent shoe joints planted. */
export function createCivilianSeatFit(root: Object3D, model: Object3D) {
  const body = model.getObjectByName('Body_5');
  const pairs = [
    ['UpperLegL_32','LowerLegL_33','FootL_3'],
    ['UpperLegR_35','LowerLegR_36','FootR_40'],
  ] as const;
  const legs = pairs.map(([a,b,c]) => ({
    upper:model.getObjectByName(a), lower:model.getObjectByName(b), shoe:model.getObjectByName(c),
    hip:new Vector3(), knee:new Vector3(), ankle:new Vector3(), shin:new Vector3(),
    upperRotation:new Quaternion(), lowerRotation:new Quaternion(),
  }));
  const world = new Quaternion(), parent = new Quaternion(), swing = new Quaternion();
  const origin = new Vector3(), ray = new Vector3(), forward = new Vector3(), target = new Vector3();
  const delta = new Vector3(), desired = new Vector3(), from = new Vector3();
  const inverse = new Matrix3();
  const support = benchClipSupport * model.scale.y + model.position.y;

  function aim(joint:Object3D, previous:Vector3, into:Vector3) {
    joint.getWorldQuaternion(world);
    joint.parent!.getWorldQuaternion(parent).invert();
    swing.setFromUnitVectors(previous.normalize(),into.normalize());
    joint.quaternion.copy(parent.multiply(swing).multiply(world)).normalize();
    joint.updateWorldMatrix(false,true);
  }

  const bodyPosition = new Vector3();
  let fitted = false;
  function reset() {
    if (!fitted || !body) return;
    fitted=false;
    body.position.copy(bodyPosition);
    for (const leg of legs) if (leg.upper && leg.lower) {
      leg.upper.quaternion.copy(leg.upperRotation);
      leg.lower.quaternion.copy(leg.lowerRotation);
    }
  }

  function apply(seat: CivilianSeatPose, time: number) {
    if (!body?.parent || time<=0) return;
    const depth = MathUtils.smoothstep(Math.min(1,time/endOfDescent),0,1)*seat.weight;
    if (depth<.001) return;
    fitted=true;
    bodyPosition.copy(body.position);
    root.updateMatrixWorld(true);
    for (const leg of legs) if (leg.upper && leg.lower && leg.shoe) {
      leg.upperRotation.copy(leg.upper.quaternion);
      leg.lowerRotation.copy(leg.lower.quaternion);
      leg.upper.getWorldPosition(leg.hip);
      leg.lower.getWorldPosition(leg.knee);
      leg.shoe.getWorldPosition(leg.ankle);
      leg.shin.copy(leg.ankle).sub(leg.knee).applyQuaternion(leg.lower.getWorldQuaternion(world).invert());
    }
    const clearance = seat.height - support + .012;
    delta.set(0,clearance*depth,-(seat.kind === 'station' ? .115 : .076)*depth).applyQuaternion(root.getWorldQuaternion(world));
    inverse.setFromMatrix4(body.parent.matrixWorld).invert();
    body.position.add(delta.applyMatrix3(inverse));
    body.updateWorldMatrix(false,true);
    forward.set(0,0,1).applyQuaternion(root.getWorldQuaternion(world));
    for (const leg of legs) {
      const {upper,lower,shoe,hip,knee,ankle,shin}=leg;
      if (!upper || !lower || !shoe) continue;
      upper.getWorldPosition(origin);
      const thighLength=hip.distanceTo(knee), shinLength=shin.length();
      ray.copy(ankle).sub(origin);
      const distance=MathUtils.clamp(ray.length(),.05,thighLength+shinLength-.0001);
      ray.normalize();
      const along=(thighLength*thighLength-shinLength*shinLength+distance*distance)/(2*distance);
      desired.copy(forward).addScaledVector(ray,-forward.dot(ray)).normalize();
      target.copy(origin).addScaledVector(ray,along)
        .addScaledVector(desired,Math.sqrt(Math.max(0,thighLength*thighLength-along*along)));
      lower.getWorldPosition(from).sub(origin);
      aim(upper,from,desired.copy(target).sub(origin));
      from.copy(shin).applyQuaternion(lower.getWorldQuaternion(world));
      aim(lower,from,desired.copy(ankle).sub(target));
    }
  }
  return {apply,reset};
}
