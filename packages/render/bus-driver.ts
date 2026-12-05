import * as THREE from 'three';

/** Bend both elbows and bake a reusable body from the seated pedestrian rig. */
export function bakeSteeringPose(model: THREE.Object3D, grips: readonly [THREE.Vector3, THREE.Vector3]) {
  const restored: { joint: THREE.Object3D; rotation: THREE.Quaternion }[] = [];
  const gripError: number[] = [];
  const aim = (joint: THREE.Object3D, tip: THREE.Object3D, target: THREE.Vector3) => {
    const origin = joint.getWorldPosition(new THREE.Vector3());
    const parent = joint.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const from = tip.getWorldPosition(new THREE.Vector3()).sub(origin).normalize().applyQuaternion(parent);
    const to = target.clone().sub(origin).normalize().applyQuaternion(parent);
    restored.push({ joint, rotation: joint.quaternion.clone() });
    joint.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(from, to));
    joint.updateMatrixWorld(true);
  };
  const joints = new Map<string, THREE.Object3D>();
  model.traverse(object => {
    const key = object.name.match(/^(UpperArm|LowerArm|Palm)[._]?([LR])(?:_|$)/);
    if (key) joints.set(key[1] + key[2], object);
  });
  for (const side of ['L', 'R']) {
    const shoulder = joints.get('UpperArm' + side);
    const elbow = joints.get('LowerArm' + side);
    const hand = joints.get('Palm' + side);
    if (!shoulder || !elbow || !hand) throw new Error('Bus driver hand bones are missing.');
    const origin = shoulder.getWorldPosition(new THREE.Vector3());
    const oldElbow = elbow.getWorldPosition(new THREE.Vector3());
    const upperLength = origin.distanceTo(oldElbow);
    const forearmLength = oldElbow.distanceTo(hand.getWorldPosition(new THREE.Vector3()));
    const grip = grips[origin.x > 0 ? 1 : 0];
    const axis = grip.clone().sub(origin);
    const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(upperLength - forearmLength) + .001,
      upperLength + forearmLength - .001);
    axis.normalize();
    const down = new THREE.Vector3(0, -1, 0);
    const bend = down.addScaledVector(axis, -axis.dot(down)).normalize();
    const along = (upperLength ** 2 - forearmLength ** 2 + distance ** 2) / (2 * distance);
    const elbowTarget = origin.clone().addScaledVector(axis, along)
      .addScaledVector(bend, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
    aim(shoulder, elbow, elbowTarget);
    aim(elbow, hand, grip);
    gripError.push(hand.getWorldPosition(new THREE.Vector3()).distanceTo(grip));
  }
  const driver = bakeStaticRig(model);
  for (const { joint, rotation } of restored) joint.quaternion.copy(rotation);
  model.updateMatrixWorld(true);
  model.traverse(item => { if (item instanceof THREE.SkinnedMesh) item.skeleton.update(); });
  driver.userData.gripError = gripError;
  return driver;
}

function bakeStaticRig(model: THREE.Object3D) {
  const baked = new THREE.Group();
  const vertex = new THREE.Vector3();
  const skeletons = new Set<THREE.Skeleton>();
  model.traverse(body => {
    if (!(body instanceof THREE.SkinnedMesh)) return;
    if (!skeletons.has(body.skeleton)) {
      body.skeleton.update();
      skeletons.add(body.skeleton);
    }
    const geometry = body.geometry.clone();
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld);
      position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    baked.add(new THREE.Mesh(geometry, body.material));
  });
  return baked;
}

export function bakeSeatedPassenger(model: THREE.Object3D, clip: THREE.AnimationClip) {
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  mixer.setTime(clip.duration * .5);
  model.updateMatrixWorld(true);
  const passenger = bakeStaticRig(model);
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  model.updateMatrixWorld(true);
  return passenger;
}
