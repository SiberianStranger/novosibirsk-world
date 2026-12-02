import * as THREE from 'three';

/** Bend both elbows and bake a reusable body from the seated pedestrian rig. */
export function bakeSteeringPose(model: THREE.Object3D, body: THREE.SkinnedMesh,
  grips: readonly [THREE.Vector3, THREE.Vector3]) {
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
  for (const side of ['L', 'R']) {
    const shoulder = model.getObjectByName(side + '_Upperarm');
    const elbow = model.getObjectByName(side + '_Forearm');
    const hand = model.getObjectByName(side + '_Hand');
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
  body.skeleton.update();
  const geometry = body.geometry.clone();
  const position = geometry.getAttribute('position');
  const vertex = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld);
    position.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  geometry.deleteAttribute('skinIndex');
  geometry.deleteAttribute('skinWeight');
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  for (const { joint, rotation } of restored) joint.quaternion.copy(rotation);
  model.updateMatrixWorld(true);
  body.skeleton.update();
  const driver = new THREE.Mesh(geometry, body.material);
  driver.userData.gripError = gripError;
  return driver;
}
