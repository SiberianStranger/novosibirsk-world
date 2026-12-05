import { AnimationMixer, Quaternion, SkinnedMesh, Vector3, type AnimationClip, type Object3D } from 'three';
import { bakeStaticRig } from './bus-driver';

export const tramSeatTop = .420;
export const tramSeatBack = -.260;

type RigKind = 'mature' | 'civilian';
const rigs = {
  mature: { pelvis: 'Hip', legs: [['L_Thigh', 'L_Calf', 'L_Foot'], ['R_Thigh', 'R_Calf', 'R_Foot']],
    soles: [/^L_(Foot|ToeBase)$/, /^R_(Foot|ToeBase)$/], torso: /^(Hip|Waist|Spine|Chest|LowerBack|UpperBack)/i },
  civilian: { pelvis: 'Body_5', legs: [['UpperLegL_32', 'LowerLegL_33', 'FootL_3'], ['UpperLegR_35', 'LowerLegR_36', 'FootR_40']],
    soles: [/^(Foot|Toes)L/, /^(Foot|Toes)R/], torso: /^(Body|Spine|Chest|Abdomen)/i },
};

function bones(root: Object3D, kind: RigKind) {
  const layout = rigs[kind];
  const find = (name: string) => {
    const joint = root.getObjectByName(name);
    if (!joint?.parent) throw new Error(`Tram seat rig is missing ${name}`);
    return joint;
  };
  return {
    pelvis: find(layout.pelvis),
    legs: layout.legs.map(([upper, knee, foot]) => ({ upper: find(upper), knee: find(knee), foot: find(foot) })),
  };
}

const local = (root: Object3D, point: Object3D) => root.worldToLocal(point.getWorldPosition(new Vector3()));

function skinEnvelope(root: Object3D, kind: RigKind) {
  root.updateMatrixWorld(true);
  const layout = rigs[kind], vertex = new Vector3();
  const soles = [Infinity, Infinity];
  let torsoRear = Infinity;
  root.traverse(item => {
    if (!(item instanceof SkinnedMesh)) return;
    item.skeleton.update();
    const skin = item.geometry.getAttribute('skinIndex'), weights = item.geometry.getAttribute('skinWeight');
    const names = item.skeleton.bones.map(bone => bone.name);
    const selectors = [...layout.soles, layout.torso];
    const memberships = selectors.map(pattern => names.map(name => pattern.test(name)));
    for (let i = 0; i < skin.count; ++i) {
      for (const [role, member] of memberships.entries()) {
        let weight = 0;
        for (let j = 0; j < 4; ++j) if (member[skin.getComponent(i,j)]) weight += weights.getComponent(i,j);
        if (weight < .70) continue;
        item.getVertexPosition(i,vertex).applyMatrix4(item.matrixWorld);
        root.worldToLocal(vertex);
        if (role < 2) soles[role] = Math.min(soles[role],vertex.y);
        else if (vertex.y >= .48 && vertex.y <= 1.0) torsoRear = Math.min(torsoRear,vertex.z);
      }
    }
  });
  return { soles, torsoRear };
}

function aim(joint: Object3D, reference: Vector3, target: Vector3) {
  const origin = joint.getWorldPosition(new Vector3());
  const inverse = joint.parent!.getWorldQuaternion(new Quaternion()).invert();
  const from = reference.sub(origin).normalize().applyQuaternion(inverse);
  const to = target.clone().sub(origin).normalize().applyQuaternion(inverse);
  joint.quaternion.premultiply(new Quaternion().setFromUnitVectors(from,to)).normalize();
  joint.updateWorldMatrix(false,true);
}

/** Fit actual bones to the tram seat and restore the source clip when the rider stands. */
export function createTramSeatFit(root: Object3D, kind: RigKind) {
  const { pelvis, legs } = bones(root,kind);
  const neutral = skinEnvelope(root,kind);
  const rootInverse = root.getWorldQuaternion(new Quaternion()).invert();
  const support = legs.map(({foot},i) => ({
    height: local(root,foot).y - neutral.soles[i] + .005,
    rotation: rootInverse.clone().multiply(foot.getWorldQuaternion(new Quaternion())),
  }));
  const originals = legs.map(() => [new Quaternion(),new Quaternion(),new Quaternion()]);
  const shoePositions = legs.map(() => new Vector3());
  const shinOffsets = legs.map(() => new Vector3());
  const independentShoe = legs.map(({knee,foot}) => {
    let parent = foot.parent;
    while (parent && parent !== knee) parent = parent.parent;
    return parent !== knee;
  });
  const originalPelvis = new Vector3();
  let fitted = false;
  function reset() {
    if (!fitted) return;
    fitted = false;
    pelvis.position.copy(originalPelvis);
    legs.forEach(({upper,knee,foot},index) => {
      upper.quaternion.copy(originals[index][0]);
      knee.quaternion.copy(originals[index][1]);
      foot.quaternion.copy(originals[index][2]);
      foot.position.copy(shoePositions[index]);
    });
  }

  function apply(seatTop = tramSeatTop) {
    reset();
    root.updateMatrixWorld(true);
    originalPelvis.copy(pelvis.position);
    legs.forEach(({upper,knee,foot},index) => {
      originals[index][0].copy(upper.quaternion);
      originals[index][1].copy(knee.quaternion);
      originals[index][2].copy(foot.quaternion);
      shoePositions[index].copy(foot.position);
      shinOffsets[index].copy(knee.worldToLocal(foot.getWorldPosition(new Vector3())));
    });
    fitted = true;
    const center = local(root,legs[0].upper).add(local(root,legs[1].upper)).multiplyScalar(.5);
    const shift = new Vector3(0,seatTop+.069,-.073).sub(center);
    const pelvisPosition = root.localToWorld(local(root,pelvis).add(shift));
    pelvis.position.copy(pelvis.parent!.worldToLocal(pelvisPosition));
    pelvis.updateWorldMatrix(false,true);
    const frame = root.getWorldQuaternion(new Quaternion());
    legs.forEach(({upper,knee,foot},i) => {
      const hip = local(root,upper), oldKnee = local(root,knee);
      const femur = hip.distanceTo(oldKnee);
      const shin = oldKnee.distanceTo(root.worldToLocal(knee.localToWorld(shinOffsets[i].clone())));
      const ankle = new Vector3(hip.x,support[i].height,hip.z+femur+.025);
      const ray = ankle.clone().sub(hip);
      const distance = Math.min(ray.length(),femur+shin-.002);
      ray.normalize();
      const forward = new Vector3(0,0,1).addScaledVector(ray,-ray.z).normalize();
      const along = (femur*femur-shin*shin+distance*distance)/(2*distance);
      const hinge = hip.clone().addScaledVector(ray,along)
        .addScaledVector(forward,Math.sqrt(Math.max(0,femur*femur-along*along)));
      aim(upper,knee.getWorldPosition(new Vector3()),root.localToWorld(hinge));
      const ankleTarget = root.localToWorld(ankle);
      aim(knee,knee.localToWorld(shinOffsets[i].clone()),ankleTarget);
      if (independentShoe[i]) foot.position.copy(foot.parent!.worldToLocal(ankleTarget));
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(new Quaternion()).invert()
        .multiply(frame).multiply(support[i].rotation)).normalize();
      foot.updateWorldMatrix(false,true);
    });
  }
  return {apply,reset};
}

export function measureTramSeat(root: Object3D, kind: RigKind) {
  const {legs} = bones(root,kind);
  const mesh = skinEnvelope(root,kind);
  return { seat: tramSeatTop, back: tramSeatBack, torsoRear: mesh.torsoRear,
    legs: legs.map(({upper,knee,foot},i) => {
      const hip = local(root,upper), joint = local(root,knee), ankle = local(root,foot);
      return { hip: hip.toArray(), knee: joint.toArray(), ankle: ankle.toArray(), sole: mesh.soles[i],
        worldHip: root.localToWorld(hip).toArray(), worldKnee: root.localToWorld(joint).toArray(),
        worldAnkle: root.localToWorld(ankle).toArray() };
    }) };
}

export function bakeTramPassenger(model: Object3D, clip: AnimationClip, seatTop = tramSeatTop) {
  const fit = createTramSeatFit(model,'civilian');
  const mixer = new AnimationMixer(model);
  mixer.clipAction(clip).play();
  mixer.setTime(clip.duration*.5);
  fit.apply(seatTop);
  const seated = bakeStaticRig(model);
  seated.userData.tramSeat = measureTramSeat(model,'civilian');
  fit.reset();
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  model.updateMatrixWorld(true);
  return seated;
}
