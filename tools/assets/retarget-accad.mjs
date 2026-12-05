import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { AnimationMixer, Box3, Euler, LoopOnce, MathUtils, Matrix4, Quaternion, Texture, Vector3 } from 'three';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Run from the repository root. The named source BVHs are extracted locally
// from the ACCAD Male 1 archive identified in docs/research/player-locomotion.md.
const sourceDirectory = process.argv.slice(2).find(argument => !argument.startsWith('--')) ?? 'local/research/locomotion';
const assetDirectory = 'apps/web/public/people/mature';
const files = {
  stand: 'Male1_A1_Stand',
  walk: 'Male1_B3_Walk', run: 'Male1_C03_Run', jump: 'Male1_C20_Run2Jump2Walk',
  stop: 'Male1_C02_RunToStand', turnLeft: 'Male1_B10_WalkTurnLeft45', turnRight: 'Male1_B13_WalkTurnRight45',
};
const up = new Vector3(0, 1, 0);
const sides = ['Left', 'Right'];
const secondsPerFrame = 1 / 30;
const rad = MathUtils.degToRad;
// Degrees relative to this rig's neutral calf and shoe. The clip budgets keep
// the captured mechanics while bounding reconstruction through gait blending.
const legLimits = {
  squat: { knee: 146, down: 25, up: 33, yaw: 30, swing: 65 },
  idle: { knee: 26, down: 18, up: 16, yaw: 18, swing: 18 },
  walk: { knee: 83, down: 33, up: 23, yaw: 20, swing: 17 },
  run: { knee: 119, down: 42, up: 26, yaw: 22, swing: 25 },
  sprint: { knee: 123, down: 45, up: 26, yaw: 22, swing: 25 },
  jump: { knee: 126, down: 44, up: 28, yaw: 24, swing: 32 },
  stop: { knee: 92, down: 35, up: 24, yaw: 22, swing: 28 },
  turnLeft: { knee: 90, down: 35, up: 24, yaw: 26, swing: 32 },
  turnRight: { knee: 90, down: 35, up: 24, yaw: 26, swing: 32 },
};
const stages = [
  { name: 'walk', start: 49, middle: 66, end: 83, loop: true },
  { name: 'run', start: 18, middle: 28, end: 39, loop: true },
  { name: 'sprint', start: 18, middle: 28, end: 39, loop: true, stride: 1.18 },
  { name: 'jump', start: 30, land: 47, end: 54 },
  { name: 'stop', start: 57, end: 80 },
  { name: 'turnLeft', start: 119, end: 146 },
  { name: 'turnRight', start: 107, end: 134 },
];

function readMotion(file) {
  const text = readFileSync(`${sourceDirectory}/${file}.bvh`, 'utf8');
  const { skeleton, clip } = new BVHLoader().parse(text);
  const [root] = skeleton.bones;
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
  action.paused = true;
  return Array.from(clip.tracks[0].times, time => {
    action.time = time;
    mixer.update(0);
    root.updateMatrixWorld(true);
    const points = Object.fromEntries(skeleton.bones.filter(bone => bone.name !== 'ENDSITE')
      .map(bone => [bone.name, bone.getWorldPosition(new Vector3())]));
    for (const side of sides) points[side + 'HandTip'] = skeleton.getBoneByName(side + 'Hand').children[0].getWorldPosition(new Vector3());
    return points;
  });
}

const loader = new GLTFLoader().register(() => ({ name: 'LocalRetargetAtlas', loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(Uint8Array.from(readFileSync(`${assetDirectory}/street-lod2.glb`)).buffer, '');
scene.updateMatrixWorld(true);
const node = name => {
  const joint = scene.getObjectByName(name);
  assert.ok(joint, name);
  return joint;
};
const bind = new Map();
scene.traverse(bone => {
  if (bone.isBone) bind.set(bone, {
    world: bone.getWorldQuaternion(new Quaternion()), local: bone.quaternion.clone(),
    position: bone.getWorldPosition(new Vector3()),
  });
});
const hip = node('Hip'), pelvis = node('Pelvis'), spine = node('Spine02'), head = node('Head');
const waist = node('Waist'), lumbar = node('Spine01');
const lateral = new Vector3(1, 0, 0);
const tags = sides.map(side => {
  const p = `${side[0]}_`;
  return { side, thigh: node(p + 'Thigh'), calf: node(p + 'Calf'), foot: node(p + 'Foot'), toe: node(p + 'ToeBase'),
    upper: node(p + 'Upperarm'), fore: node(p + 'Forearm'), hand: node(p + 'Hand'), index: node(p + 'Index1'),
    thumb: node(p + 'Thumb1'), sign: side === 'Left' ? 1 : -1,
    fingers: ['Index', 'Mid', 'Ring', 'Pinky'].map(digit => [1, 2, 3].map(link => node(p + digit + link))),
    thumbLinks: [2, 3].map(link => node(p + 'Thumb' + link)) };
});
const world = joint => joint.getWorldPosition(new Vector3());
const delta = (a, b) => b.clone().sub(a);
const bindDelta = (a, b) => delta(bind.get(a).position, bind.get(b).position);

function worldRotation(bone, q) {
  const parent = bone.parent.getWorldQuaternion(new Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(q)).normalize();
  bone.updateWorldMatrix(false, true);
}

function align(bone, child, direction) {
  const change = new Quaternion().setFromUnitVectors(bindDelta(bone, child).normalize(), direction.clone().normalize());
  worldRotation(bone, change.multiply(bind.get(bone).world));
}

function bodyFrame(leftToRight, upward) {
  const x = leftToRight.clone().normalize();
  const z = x.clone().cross(upward).normalize();
  const y = z.clone().cross(x).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

const mirroredJoint = name => name.startsWith('Left') ? 'Right' + name.slice(4) :
  name.startsWith('Right') ? 'Left' + name.slice(5) : name;

/** Normalize the two measured half strides to the same phase and average their reflected shapes. */
function pairedGait(raw, { start, middle, end }) {
  const names = Object.keys(raw[start]);
  const travel = delta(raw[start].Hips, raw[end].Hips);
  const yaw = Math.atan2(travel.x, travel.z);
  const halfDistance = Math.hypot(travel.x, travel.z) / 2;
  const mirror = (pose, name, z = 0) => pose[mirroredJoint(name)].clone().multiply(new Vector3(-1, 1, 1)).add(new Vector3(0, 0, z));
  const sampleHalf = (lo, hi, phase) => {
    const at = MathUtils.lerp(lo, hi, phase), i = Math.floor(at);
    const root = raw[lo].Hips;
    const travel = delta(root, raw[hi].Hips).applyAxisAngle(up, -yaw).z;
    const correction = halfDistance / travel;
    return Object.fromEntries(names.map(name => {
      const p = raw[i][name].clone().lerp(raw[Math.min(hi, i + 1)][name], at - i).sub(root).applyAxisAngle(up, -yaw);
      return [name, p.setZ(p.z * correction)];
    }));
  };
  const average = phase => {
    const a = sampleHalf(start, middle, phase), b = sampleHalf(middle, end, phase);
    return Object.fromEntries(names.map(name => [name, a[name].lerp(mirror(b, name), 0.5)]));
  };
  const first = average(0), last = average(1);
  const half = phase => {
    const p = average(phase);
    const weight = MathUtils.smoothstep(phase, 0.76, 1);
    for (const name of names) p[name].addScaledVector(mirror(first, name, halfDistance).sub(last[name]), weight);
    return p;
  };
  const sample = phase => {
    if (phase < 0.5) return half(phase * 2);
    const p = half(2 * phase - 1);
    return Object.fromEntries(names.map(name => [name, mirror(p, name, halfDistance)]));
  };
  const count = Math.round((end - start) / 2) * 2;
  const previous = sample((count - 1) / count);
  for (const point of Object.values(previous)) point.z -= 2 * halfDistance;
  return [previous, ...Array.from({ length: count + 1 }, (_, i) => sample(i / count))];
}

function armDirection(pitch, spread) {
  return new Vector3(Math.sin(spread), -Math.cos(spread) * Math.cos(pitch), Math.cos(spread) * Math.sin(pitch));
}

function handFrame(direction, normal) {
  const axis = direction.clone().normalize();
  const across = normal.clone().addScaledVector(axis, -normal.dot(axis)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axis, across, axis.clone().cross(across)));
}

function poseHand(leg, distal, bend, palmPitch) {
  const restDirection = bindDelta(leg.hand, leg.index).normalize();
  const restPalm = restDirection.clone().cross(bindDelta(leg.hand, leg.thumb)).multiplyScalar(leg.sign).normalize();
  const inward = new Vector3(-leg.sign, -palmPitch, 0);
  const shift = handFrame(distal, inward).multiply(handFrame(restDirection, restPalm).invert());
  worldRotation(leg.hand, shift.multiply(bind.get(leg.hand).world));
  for (const [joint, degrees] of [[leg.index, bend], [leg.thumb, bend * 0.46]]) {
    const axis = bindDelta(leg.hand, joint).normalize().cross(restPalm).normalize()
      .applyQuaternion(bind.get(joint).world.clone().invert());
    joint.quaternion.copy(bind.get(joint).local).multiply(new Quaternion().setFromAxisAngle(axis, rad(degrees)));
  }
}

function aimArm(leg, upperPitch, spread, bend) {
  const upper = armDirection(upperPitch, leg.sign * spread);
  const fore = armDirection(upperPitch + bend, leg.sign * spread * 0.46);
  align(leg.upper, leg.fore, upper);
  // The forearm bends from its parent's frame. Re-aiming it from the bind
  // pose independently creates an axial discontinuity through the elbow.
  leg.fore.quaternion.copy(bind.get(leg.fore).local);
  const inherited = leg.fore.getWorldQuaternion(new Quaternion());
  const current = bindDelta(leg.fore, leg.hand).normalize()
    .applyQuaternion(bind.get(leg.fore).world.clone().invert()).applyQuaternion(inherited);
  worldRotation(leg.fore, new Quaternion().setFromUnitVectors(current, fore).multiply(inherited));
  return fore;
}

function orientArm(leg, upperPitch, spread, bend, wristDirection, curl, palmPitch = 0.30) {
  const fore = aimArm(leg, upperPitch, spread, bend);
  poseHand(leg, fore.lerp(wristDirection, 0.08).normalize(), curl, palmPitch);
}

const gaitGrip = {
  walk: { curl: [10, 13, 7], thumb: 7, down: 0.29 },
  run: { curl: [21, 32, 16], thumb: 13, down: 0.63 },
  sprint: { curl: [41, 54, 24], thumb: 25, down: 0.76 },
};

function swingArm(leg, upperPitch, spread, bend, rhythm, name) {
  const fore = aimArm(leg, upperPitch, spread, bend);
  const grip = gaitGrip[name];
  // On the restored source rig +Y runs along the palm and mirrored +X
  // points into the palm. The thumb base is oblique to both these axes.
  const normal = new Vector3(-leg.sign, -grip.down - rhythm * 0.09, 0);
  const hand = fore.clone().addScaledVector(up, -0.085).normalize();
  const axes = handFrame(up, new Vector3(leg.sign, 0, 0));
  const wrist = handFrame(hand, normal).multiply(axes.invert());

  // Carry part of the wrist roll in the forearm while preserving the elbow
  // hinge and the location of the wrist.
  const foreRotation = leg.fore.getWorldQuaternion(new Quaternion());
  const forePalm = new Vector3(leg.sign, 0, 0).applyQuaternion(bind.get(leg.hand).world)
    .applyQuaternion(bind.get(leg.fore).world.clone().invert()).applyQuaternion(foreRotation);
  forePalm.addScaledVector(fore, -forePalm.dot(fore)).normalize();
  const desired = normal.clone().addScaledVector(fore, -normal.dot(fore)).normalize();
  const roll = Math.atan2(fore.dot(forePalm.clone().cross(desired)), forePalm.dot(desired));
  const twist = new Quaternion().setFromAxisAngle(fore, MathUtils.clamp(roll * 0.45, -rad(24), rad(24)));
  worldRotation(leg.fore, twist.multiply(foreRotation));
  worldRotation(leg.hand, wrist);

  const flexAxis = new Vector3(0, 0, -leg.sign);
  for (const [digit, links] of leg.fingers.entries()) for (const [link, joint] of links.entries()) {
    const flexion = grip.curl[link] + (digit - 1.5) * 2 + rhythm * 1.75;
    joint.quaternion.copy(bind.get(joint).local).multiply(new Quaternion().setFromAxisAngle(flexAxis, rad(flexion)));
  }
  // Adduct the thumb toward the index, then flex its two distal links.
  const thumbAxis = up.clone().cross(up.clone().applyQuaternion(bind.get(leg.thumb).local).negate())
    .applyQuaternion(bind.get(leg.thumb).local.clone().invert()).normalize();
  leg.thumb.quaternion.copy(bind.get(leg.thumb).local)
    .multiply(new Quaternion().setFromAxisAngle(thumbAxis, rad(grip.thumb)));
  for (const [link, joint] of leg.thumbLinks.entries()) {
    joint.quaternion.copy(bind.get(joint).local)
      .multiply(new Quaternion().setFromAxisAngle(flexAxis, rad(grip.thumb * (link ? 0.29 : 0.55))));
  }
}

function legFrame(down, hinge) {
  const y = down.clone().normalize().negate();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

const calibratedLegs = new Map(tags.map(leg => {
  const shin = bindDelta(leg.calf, leg.foot).normalize();
  const forward = bindDelta(leg.foot, leg.toe).normalize();
  const hinge = forward.clone().cross(shin).normalize();
  const calfBasis = legFrame(shin, hinge);
  const thighBasis = legFrame(bindDelta(leg.thigh, leg.calf), hinge);
  const inverseBasis = calfBasis.clone().invert();
  return [leg, { calfBasis, thighBasis, inverseBasis, restPitch: pitchOfVector(forward.applyQuaternion(inverseBasis)) }];
}));

function pitchOfVector(direction) {
  return Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
}

function solveLeg(leg, ankle, footOrientation, bendDirection, limits) {
  const { thigh, calf, foot } = leg;
  const axes = calibratedLegs.get(leg);
  const origin = world(thigh);
  const upper = bindDelta(thigh, calf).length(), lower = bindDelta(calf, foot).length();
  const ray = delta(origin, ankle);
  const minimum = Math.sqrt(upper ** 2 + lower ** 2 + 2 * upper * lower * Math.cos(rad(limits.knee)));
  const distance = MathUtils.clamp(ray.length(), minimum, upper + lower - 0.0005);
  const axis = ray.normalize();
  const forward = new Vector3(0, 0, 1).addScaledVector(axis, -axis.z);
  if (forward.lengthSq() < 1e-8) forward.copy(up).addScaledVector(axis, -axis.y);
  forward.normalize();
  const captured = bendDirection.clone().addScaledVector(axis, -bendDirection.dot(axis)).normalize();
  const swing = Math.atan2(axis.dot(forward.clone().cross(captured)), Math.max(0.35, forward.dot(captured)));
  const bend = forward.applyAxisAngle(axis, MathUtils.clamp(swing, -rad(limits.swing), rad(limits.swing)));
  const reach = (upper * upper + distance * distance - lower * lower) / (2 * distance);
  const knee = origin.clone().addScaledVector(axis, reach).addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - reach * reach)));
  const hinge = bend.clone().cross(axis).normalize();
  const rotateThigh = legFrame(delta(origin, knee), hinge).multiply(axes.thighBasis.clone().invert());
  worldRotation(thigh, rotateThigh.multiply(bind.get(thigh).world));
  const shin = delta(world(calf), origin.clone().addScaledVector(axis, distance));
  const rotateCalf = legFrame(shin, hinge).multiply(axes.inverseBasis);
  worldRotation(calf, rotateCalf.clone().multiply(bind.get(calf).world));

  // Solve the ankle relative to the moving lower leg. A world-space toe aim
  // alone can reverse the shoe against the calf when the heel swings back.
  const calfAim = rotateCalf.clone().multiply(axes.calfBasis);
  const desired = footOrientation.clone().applyQuaternion(calfAim.clone().invert());
  const pitch = MathUtils.clamp(pitchOfVector(desired) - axes.restPitch, -rad(limits.down), rad(limits.up));
  const yaw = MathUtils.clamp(Math.atan2(desired.x, Math.max(0.25, desired.z)), -rad(limits.yaw), rad(limits.yaw));
  const joint = new Quaternion().setFromEuler(new Euler(-pitch, yaw, 0, 'YXZ'));
  worldRotation(foot, calfAim.multiply(joint).multiply(axes.inverseBasis).multiply(bind.get(foot).world));
}

const seatingOnly = process.argv.includes('--seating');
const motions = seatingOnly ? null : Object.fromEntries(Object.entries(files).map(([label, file]) => [label, readMotion(file)]));
const pitchOf = pitchOfVector;
const referencePitch = Object.fromEntries(tags.map(leg => {
  if (!motions) return [leg.side, 0];
  const measured = motions.stand.slice(45, 110).map(pose =>
    pitchOf(delta(pose[leg.side + 'Foot'], pose[leg.side + 'ToeBase']))).sort((a, b) => a - b);
  return [leg.side, pitchOf(bindDelta(leg.foot, leg.toe)) - measured[Math.floor(measured.length / 2)]];
}));
const positions = hip.position.clone();
// Approximate the contact surface of the fitted shoes in stand-pose metres.
const heel = new Vector3(0, -0.064, -0.087), forefoot = new Vector3(0, -0.064, 0.188);
const sole = (ankle, footDirection, tag) => {
  const rotation = new Quaternion().setFromUnitVectors(bindDelta(tag.foot, tag.toe).normalize(), footDirection.clone().normalize());
  return Math.min(ankle.y + heel.clone().applyQuaternion(rotation).y, ankle.y + forefoot.clone().applyQuaternion(rotation).y);
};
const jointOrder = [pelvis, spine, head,
  ...tags.flatMap(leg => [leg.upper, leg.fore, leg.hand, leg.index, leg.thumb, leg.thigh, leg.calf, leg.foot])];
const gaitJointOrder = [...jointOrder, waist, lumbar,
  ...tags.flatMap(leg => [...leg.fingers.flat().filter(joint => joint !== leg.index), ...leg.thumbLinks])];
const preview = {};
const meshFrames = {};
const body = scene.getObjectByProperty('isSkinnedMesh', true);
assert.ok(body, 'the mature GLB supplies a skinned body');
const meshSample = process.argv.includes('--preview-mesh');
const horizontalDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function plantedToe(source, frame, key) {
  const velocity = index => horizontalDistance(source[index - 1][key], source[index][key]);
  const current = source[frame][key];
  if (velocity(frame) > 1.8) return current;
  const average = current.clone();
  let count = 1;
  for (let i = frame; i > 1 && velocity(i) < 1.8; i--) { average.add(source[i - 1][key]); count++; }
  for (let i = frame + 1; i < source.length && velocity(i) < 1.8; i++) { average.add(source[i][key]); count++; }
  return average.divideScalar(count);
}

function saveFrame(name, frame, frames, showMesh) {
  frames.push(Object.fromEntries([...bind.keys()].map(joint => [joint.name, world(joint).toArray()])));
  if (!meshSample || !showMesh) return;
  const vertex = new Vector3();
  const loaded = Array.from({ length: body.geometry.getAttribute('position').count }, (_, i) =>
    body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld).toArray());
  (meshFrames[name] ??= []).push({ frame, vertices: loaded });
}

function groundPose(hips, gap) {
  const correction = gap + 0.006 - new Box3().setFromObject(scene, true).min.y;
  hips.y += correction;
  hip.position.copy(hip.parent.worldToLocal(hips.clone()));
  hip.updateWorldMatrix(false, true);
}

function pack(times, distance, roots, quaternions) {
  for (const values of Object.values(quaternions)) {
    const previous = new Quaternion(), q = new Quaternion();
    for (let i = 0; i < values.length; i += 4) {
      q.fromArray(values, i);
      assert.ok(Number.isFinite(q.lengthSq()) && q.lengthSq() > 0.9, 'Retargeted key must have a finite rotation');
      q.normalize();
      if (i && previous.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.toArray(values, i);
      previous.copy(q);
    }
  }
  return { times: times.map(time => Math.round(time * 30_000)), distance: Math.round(distance * 1_000),
    hip: roots.map(value => Math.round(value * 100)), joints: Object.fromEntries(Object.entries(quaternions)
      .map(([joint, keys]) => [joint, keys.map(value => Math.round(value * 32767))])) };
}

function retarget(stage) {
  const { name, land, loop, stride = 1 } = stage;
  const raw = motions[name === 'sprint' ? 'run' : name];
  const source = loop ? pairedGait(raw, stage) : raw;
  const start = loop ? 1 : stage.start, end = loop ? source.length - 1 : stage.end;
  const first = source[start].Hips;
  const travel = delta(first, source[end].Hips);
  const heading = Math.atan2(travel.x, travel.z);
  const referenceLength = delta(source[start].LeftUpLeg, source[start].LeftLeg).length() +
    delta(source[start].LeftLeg, source[start].LeftFoot).length();
  const scale = (bindDelta(tags[0].thigh, tags[0].calf).length() + bindDelta(tags[0].calf, tags[0].foot).length()) / referenceLength;
  const distance = Math.hypot(travel.x, travel.z) * scale * stride;
  const expectedFloor = Math.min(...source.slice(start, end + 1).map(pose => Math.min(pose.LeftToeBase.y, pose.RightToeBase.y)));
  const meanHips = source.slice(start, end + 1).reduce((sum, frame) => sum + frame.Hips.y, 0) / (end - start + 1);
  const pathHeight = land === undefined ? 0 : Math.max(...source.slice(start, land + 1).map((pose, i) =>
    pose.Hips.y - MathUtils.lerp(first.y, source[land].Hips.y, i / (land - start))));
  const frames = [], times = [], roots = [];
  const joints = loop ? gaitJointOrder : jointOrder;
  const quaternions = Object.fromEntries(joints.map(joint => [joint.name, []]));
  const metrics = { worstSoleM: 1, peakSoleM: 0, contactMaxSlipM: 0, contactSamples: 0 };
  let previousFeet;
  for (let frame = start; frame <= end; frame++) {
    const pose = source[frame];
    const phase = (frame - start) / (end - start);
    const flight = land === undefined ? 0 : Math.min(1, (frame - start) / (land - start));
    const removedJump = 4 * pathHeight * flight * (1 - flight);
    const approach = name.startsWith('turn') ? delta(source[Math.max(0, frame - 8)].Hips, source[Math.min(source.length - 1, frame + 8)].Hips) : travel;
    const facing = Math.atan2(approach.x, approach.z);
    const orient = vector => vector.applyAxisAngle(up, -facing);
    const direction = (a, b) => orient(delta(pose[a], pose[b]));
    const toLocal = point => {
      const relative = orient(delta(loop ? first : pose.Hips, point)).multiplyScalar(scale);
      relative.z = relative.z * stride - (loop ? distance * phase : 0);
      return relative;
    };
    const center = toLocal(pose.Hips);
    const hips = center.setY(bind.get(hip).position.y + (pose.Hips.y - meanHips - removedJump) * scale);
    const legs = tags.map(leg => {
      const s = leg.side;
      const ankle = toLocal(pose[s + 'Foot']);
      ankle.x = loop ? leg.sign * MathUtils.clamp(leg.sign * ankle.x + 0.025, 0.112, 0.20) : MathUtils.clamp(ankle.x, -0.32, 0.32);
      ankle.y = hips.y + (pose[s + 'Foot'].y - pose.Hips.y) * scale;
      const foot = direction(s + 'Foot', s + 'ToeBase');
      const pitch = pitchOf(foot) + referencePitch[s];
      const capturedYaw = Math.atan2(foot.x, foot.z);
      const openToes = loop ? leg.sign * rad(MathUtils.clamp((name === 'walk' ? 9.5 : 4.3) + leg.sign * capturedYaw / rad(1) * 0.18, 2, name === 'walk' ? 14 : 11)) :
        MathUtils.clamp(capturedYaw, -rad(22), rad(22));
      const horizontal = Math.cos(pitch);
      foot.set(Math.sin(openToes) * horizontal, Math.sin(pitch), Math.cos(openToes) * horizontal);
      let contact = 0;
      if (loop) {
        // Preserve the captured forefoot's horizontal position in stance.
        const toe = toLocal(plantedToe(source, frame, s + 'ToeBase'));
        const pivot = foot.clone().normalize().multiplyScalar(bindDelta(leg.foot, leg.toe).length());
        const speed = horizontalDistance(source[frame - 1][s + 'ToeBase'], pose[s + 'ToeBase']);
        contact = 1 - MathUtils.smoothstep(speed, 1.8, 5.0);
        ankle.x = MathUtils.lerp(ankle.x, leg.sign * MathUtils.clamp(leg.sign * (toe.x - pivot.x) + 0.025, 0.109, 0.20), contact);
        ankle.z = MathUtils.lerp(ankle.z, toe.z - pivot.z, contact);
      }
      const knee = direction(s + 'UpLeg', s + 'Leg').normalize();
      if (name === 'walk') knee.lerp(new Vector3(leg.sign * 0.12, 0, 1), 0.37);
      return { leg, ankle, foot, contact, knee };
    });
    const sourceClearance = Math.min(pose.LeftToeBase.y, pose.RightToeBase.y) - expectedFloor - removedJump;
    const gap = name === 'run' || name === 'sprint' ? MathUtils.clamp((sourceClearance - 9) * scale, 0, 0.069) :
      land !== undefined && frame < land ? MathUtils.clamp(sourceClearance * scale, 0, 0.11) : 0;
    const shift = 0.008 + gap - Math.min(...legs.map(({ leg, ankle, foot }) => sole(ankle, foot, leg)));
    hips.y += shift;
    hip.position.copy(hip.parent.worldToLocal(hips.clone()));
    hip.updateWorldMatrix(false, true);

    const pelvisFrame = bodyFrame(direction('RightUpLeg', 'LeftUpLeg'), up);
    worldRotation(pelvis, pelvisFrame.multiply(bind.get(pelvis).world));
    let hipDrop = 0;
    for (const { leg, ankle, contact } of legs) {
      ankle.y += shift;
      if (contact < 0.85) continue;
      const origin = world(leg.thigh);
      const reach = bindDelta(leg.thigh, leg.calf).length() + bindDelta(leg.calf, leg.foot).length() - 0.002;
      const vertical = Math.sqrt(Math.max(0, reach ** 2 - horizontalDistance(origin, ankle) ** 2));
      hipDrop = Math.max(hipDrop, origin.y - ankle.y - vertical);
    }
    if (hipDrop > 0) {
      hips.y -= hipDrop;
      hip.position.copy(hip.parent.worldToLocal(hips.clone()));
      hip.updateWorldMatrix(false, true);
    }
    const chest = bodyFrame(direction('RightArm', 'LeftArm'), direction('Hips', 'Neck'));
    if (loop) {
      const tilt = new Euler().setFromQuaternion(chest, 'YXZ');
      const lean = name === 'walk' ? 2 : name === 'run' ? 9 : 12;
      tilt.x = MathUtils.clamp(rad(lean) + tilt.x * 0.32, rad(lean - 2), rad(lean + 5));
      tilt.y = MathUtils.clamp(tilt.y * 0.58, -rad(11), rad(11));
      tilt.z = MathUtils.clamp(tilt.z * 0.58, -rad(4), rad(4));
      chest.setFromEuler(tilt);
      worldRotation(waist, new Quaternion().setFromAxisAngle(lateral, tilt.x * 0.42).multiply(bind.get(waist).world));
      worldRotation(lumbar, new Quaternion().setFromAxisAngle(lateral, tilt.x * 0.76).multiply(bind.get(lumbar).world));
    }
    worldRotation(spine, chest.clone().multiply(bind.get(spine).world));
    const neck = direction('Neck', 'Head').normalize();
    const headAim = new Quaternion().setFromEuler(new Euler(
      MathUtils.clamp(neck.z * 0.095 - rad(0.8), -rad(4), rad(3)),
      MathUtils.clamp(neck.x * 0.12, -rad(2.5), rad(2.5)),
      MathUtils.clamp(-neck.x * 0.17, -rad(2.5), rad(2.5)), 'YXZ'));
    // Let the neck share the forward chain with the torso. The head can
    // stabilize its gaze without forming a kink at the base of the neck.
    headAim.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0),
      new Euler().setFromQuaternion(chest, 'YXZ').x * 0.36));
    worldRotation(head, headAim.multiply(bind.get(head).world));
    for (const { leg, ankle, foot, knee, contact } of legs) {
      const s = leg.side;
      const arm = direction(s + 'Arm', s + 'ForeArm');
      const fore = direction(s + 'ForeArm', s + 'Hand');
      const hand = direction(s + 'Hand', s + 'HandTip').normalize();
      const upperPitch = Math.atan2(arm.z, -arm.y);
      const elbow = arm.angleTo(fore);
      if (loop) {
        const swing = name === 'walk' ? 25 : name === 'run' ? 31 : 36;
        const rhythm = -leg.sign * Math.cos(2 * Math.PI * phase + 0.16);
        const target = rad(swing) * rhythm;
        const walking = name === 'walk';
        const armPitch = MathUtils.clamp(MathUtils.lerp(upperPitch, target, 0.66) + rad(walking ? 3 : -5),
          -rad(walking ? 30 : 43), rad(walking ? 30 : 23));
        const bend = walking ? MathUtils.clamp(elbow * 0.82 + rad(8), rad(11), rad(29)) :
          MathUtils.clamp(elbow * 0.7 + rad((name === 'sprint' ? 36 : 27) + 12 * rhythm),
            rad(name === 'sprint' ? 58 : 52), rad(name === 'sprint' ? 104 : 97));
        swingArm(leg, armPitch, rad(walking ? 7 : 10), bend, rhythm, name);
      } else {
        const bracing = name === 'jump';
        orientArm(leg, MathUtils.clamp(upperPitch, rad(-32), rad(bracing ? 57 : 38)),
          rad(bracing ? 15 : 10), MathUtils.clamp(elbow, rad(15), rad(70)), hand, bracing ? 17 : 23);
      }
      solveLeg(leg, ankle, foot, knee, legLimits[name]);
      if (contact > 0.8) {
        const planted = ankle.clone().addScaledVector(foot, bindDelta(leg.foot, leg.toe).length());
        const shift = planted.sub(world(leg.toe)).setY(0).clampLength(0, 0.04);
        solveLeg(leg, ankle.clone().add(shift), foot, knee, legLimits[name]);
      }
    }
    // Use the actual deformed shoe mesh to establish floor contact after IK.
    groundPose(hips, gap);
    const feet = legs.map(({ leg }) => world(leg.toe));
    metrics.worstSoleM = Math.min(metrics.worstSoleM, gap + 0.006);
    metrics.peakSoleM = Math.max(metrics.peakSoleM, gap + 0.006);
    if (loop && previousFeet && frame < end - 2 && frame > start + 2) {
      for (const [i, tag] of tags.entries()) {
        const foot = tag.side + 'ToeBase';
        if (horizontalDistance(source[frame - 1][foot], pose[foot]) < 1.8) {
          const change = delta(previousFeet[i], feet[i]);
          metrics.contactMaxSlipM = Math.max(metrics.contactMaxSlipM, Math.hypot(change.x, change.z + distance / (end - start)));
          metrics.contactSamples++;
        }
      }
    }
    previousFeet = feet;
    for (const joint of joints) quaternions[joint.name].push(...joint.quaternion.toArray());
    roots.push(...hip.position.toArray());
    times.push(land === undefined ? phase * (stage.end - stage.start) * secondsPerFrame : frame <= land ? 0.72 * flight :
      0.72 + 0.18 * (frame - land) / (end - land));
    const previewFrame = [0, 0.25, 0.5, 0.75, 1].some(fraction => frame === Math.round(MathUtils.lerp(start, end, fraction)));
    saveFrame(name, frame, frames, previewFrame);
  }
  if (loop) {
    // The contact-normalized source ends on the mirrored start pose.
    // Copy the first packed key at the wrap to suppress numerical drift.
    for (const track of [roots, ...Object.values(quaternions)]) {
      const width = track === roots ? 3 : 4;
      track.splice(-width, width, ...track.slice(0, width));
    }
  }
  preview[name] = { frames, metrics, start: stage.start, middle: stage.middle, end: stage.end, land, distance, duration: times.at(-1) };
  return pack(times, distance, roots, quaternions);
}

/** The idle is authored for this character, with both shoe contacts holding still. */
function makeIdle() {
  const duration = 6.4, count = 32;
  const frames = [], times = [], roots = [];
  const quaternions = Object.fromEntries(jointOrder.map(joint => [joint.name, []]));
  for (let i = 0; i <= count; i++) {
    const phase = i / count;
    const slow = 2 * Math.PI * phase;
    const breath = Math.sin(2 * slow - 0.34);
    const weight = Math.cos(slow) + 0.18 * Math.sin(2 * slow);
    const hips = bind.get(hip).position.clone();
    hips.x += 0.016 + 0.035 * weight;
    hips.y += -0.0065 + 0.0025 * breath;
    hips.z -= 0.014 + 0.007 * Math.sin(slow - 0.3);
    hip.position.copy(hip.parent.worldToLocal(hips.clone()));
    hip.updateWorldMatrix(false, true);
    const setBody = (leg, pitch, yaw, roll) => worldRotation(leg,
      new Quaternion().setFromEuler(new Euler(rad(pitch), rad(yaw), rad(roll), 'YXZ')).multiply(bind.get(leg).world));
    setBody(pelvis, 0.4, -3.4 + 0.8 * weight, -1.5 - 0.8 * weight);
    setBody(spine, 0.9 + 1.35 * breath, 2.6 + 0.9 * Math.sin(slow + 0.4), 1.2 + 1.1 * weight);
    setBody(head, -0.9 + 0.65 * breath, 1.1 + 2.1 * Math.sin(slow - 0.3), -0.4 + 0.52 * weight);
    for (const leg of tags) {
      const left = leg.sign === 1;
      const foot = bind.get(leg.foot).position.clone();
      foot.x = leg.sign * (left ? 0.115 : 0.102);
      foot.z += left ? 0.048 : -0.037;
      const restDirection = bindDelta(leg.foot, leg.toe).normalize();
      const pitch = pitchOf(restDirection);
      const yaw = leg.sign * rad(left ? 6 : 9);
      const toe = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      solveLeg(leg, foot, toe, new Vector3(0.11 * leg.sign, 0, 1), legLimits.idle);
      const armPitch = rad((left ? -4 : 3.5) + 1.7 * Math.sin(slow + leg.sign * 0.5));
      const flex = rad((left ? 12 : 19) + 1.8 * weight * leg.sign);
      orientArm(leg, armPitch, rad(left ? 9 : 7), flex, armDirection(armPitch + flex - rad(5), 0),
        (left ? 27 : 22) + 2.6 * breath);
    }
    groundPose(hips, 0);
    times.push(duration * phase);
    roots.push(...hip.position.toArray());
    for (const joint of jointOrder) quaternions[joint.name].push(...joint.quaternion.toArray());
    saveFrame('idle', i, frames, i % (count / 4) === 0);
  }
  preview.idle = { frames, duration, authored: true };
  return pack(times, 0, roots, quaternions);
}

/** Plant both feet before lowering the hips, then move each leg along its bend plane. */
function makeSquat() {
  const duration = 0.86, count = 26;
  const frames = [], times = [], roots = [];
  const quaternions = Object.fromEntries(jointOrder.map(joint => [joint.name, []]));
  for (let i = 0; i <= count; i++) {
    const phase = i / count;
    const depth = MathUtils.smoothstep(phase, 0.12, 1);
    const plant = MathUtils.smoothstep(phase, 0, 0.33);
    const hips = bind.get(hip).position.clone();
    hips.y -= 0.604 * depth;
    hips.z -= 0.211 * MathUtils.smoothstep(phase, 0.08, 0.67);
    hips.z += 0.212 * MathUtils.smoothstep(phase, 0.48, 1);
    hip.position.copy(hip.parent.worldToLocal(hips.clone()));
    hip.updateWorldMatrix(false, true);

    const lean = rad(52) * MathUtils.smoothstep(phase, 0.05, 0.43)
      - rad(18) * MathUtils.smoothstep(phase, 0.55, 1);
    worldRotation(pelvis, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -lean * 0.28)
      .multiply(bind.get(pelvis).world));
    worldRotation(spine, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean)
      .multiply(bind.get(spine).world));
    worldRotation(head, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean * 0.36)
      .multiply(bind.get(head).world));
    for (const leg of tags) {
      const foot = bind.get(leg.foot).position.clone();
      foot.x = leg.sign * MathUtils.lerp(0.119, 0.264, plant);
      foot.y += Math.sin(Math.PI * plant) * 0.012;
      foot.z = MathUtils.lerp(foot.z + 0.023 * leg.sign, 0.018, plant);
      const yaw = leg.sign * rad(MathUtils.lerp(7, 41, plant));
      const pitch = pitchOf(bindDelta(leg.foot, leg.toe));
      const toe = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      solveLeg(leg, foot, toe, new Vector3(Math.sin(yaw * 1.64), 0, Math.cos(yaw * 1.64)), legLimits.squat);
      const upperPitch = rad(MathUtils.lerp(5, 20 + 3 * leg.sign, depth));
      const elbow = rad(MathUtils.lerp(12, 48 + 5 * leg.sign, depth));
      orientArm(leg, upperPitch, rad(MathUtils.lerp(8, 13, depth)), elbow,
        armDirection(upperPitch + elbow - rad(6), 0), MathUtils.lerp(25, 33, depth), MathUtils.lerp(0.30, 1.15, depth));
    }
    groundPose(hips, 0);
    times.push(duration * phase);
    roots.push(...hip.position.toArray());
    for (const joint of jointOrder) quaternions[joint.name].push(...joint.quaternion.toArray());
    saveFrame('squat', i, frames, [0, 6, 13, 20, 26].includes(i));
  }
  preview.squat = { frames, duration, authored: true };
  return pack(times, 0, roots, quaternions);
}

// The CMU performer turns before this section. Transfer the measured timing of
// hip descent, rearward travel and trunk flexion, then solve the game rig's
// planted legs against each actual seat height.
function makeSeatClips(source) {
  const { skeleton, clip } = new BVHLoader().parse(readFileSync(source, 'utf8'));
  const root = skeleton.bones[0];
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
  action.paused = true;
  function sample(time) {
    action.time = time;
    mixer.update(0);
    root.updateMatrixWorld(true);
    const b = name => world(skeleton.getBoneByName(name));
    const center = b('root');
    const side = b('lfemur').sub(b('rfemur')).normalize();
    const front = side.cross(up).normalize();
    const trunk = b('thorax').sub(center);
    const feet = b('lfoot').add(b('rfoot')).multiplyScalar(.5);
    return { y: center.y, back: feet.sub(center).dot(front), pitch: Math.atan2(trunk.dot(front), trunk.y) };
  }
  const stand = sample(1.21), sit = sample(3.04), rise = sample(7.82);
  const limit = (n, a = 0, b = 1) => MathUtils.clamp(n, a, b);
  const standHeight = stand.y;
  const settled = sample(6.61);
  const range = (value, a, b) => limit((value - a) / (b - a));
  const results = {};
  const hipAboveSeat = { street: .190, station: .205, bus: .199, metro: .203 };
  for (const [kind, height] of Object.entries({street: .4775, station: .59, bus: .4925, metro: .575})) {
    for (const [name, duration, from, to] of [
      ['sitDown', 1.55, 1.21, 3.04], ['seatedIdle', 3.2, 3.04, 6.45], ['standUp', 1.23, 6.61, 7.82],
    ]) {
      for (const [bone, rest] of bind) bone.quaternion.copy(rest.local);
      hip.position.copy(positions);
      scene.updateMatrixWorld(true);
      const keys = Object.fromEntries(jointOrder.map(joint => [joint.name, []]));
      const times = [], roots = [];
      const count = Math.ceil(duration * 30);
      for (let index = 0; index <= count; index++) {
        const phase = index / count;
        const data = sample(MathUtils.lerp(from, to, phase));
        const sitting = name === 'seatedIdle';
        const descending = name === 'sitDown';
        const depth = sitting ? 1 : descending ? range(data.y, standHeight, sit.y)
          : range(data.y, rise.y, settled.y);
        const rear = sitting ? 1 : descending ? range(data.back, stand.back, sit.back)
          : range(data.back, rise.back, settled.back);
        const rest = bind.get(hip).position;
        const hips = rest.clone();
        hips.y = MathUtils.lerp(rest.y - .01, height + hipAboveSeat[kind], depth);
        hips.z = MathUtils.lerp(-.008, -.377, rear);
        hip.position.copy(hip.parent.worldToLocal(hips.clone()));
        hip.updateWorldMatrix(false, true);
        const breath = sitting ? Math.sin(phase * Math.PI * 2) : 0;
        const lean = sitting ? rad(7 + 1.8 * breath)
          : limit((data.pitch - rad(11)) * .54, rad(3), rad(36)) * Math.sin(Math.PI * phase) +
            rad(7) * (descending ? phase : 1 - phase);
        worldRotation(pelvis, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -lean * .16).multiply(bind.get(pelvis).world));
        worldRotation(spine, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean).multiply(bind.get(spine).world));
        worldRotation(head, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean * .32).multiply(bind.get(head).world));
        for (const leg of tags) {
          const foot = bind.get(leg.foot).position.clone();
          foot.x = leg.sign * (kind === 'bus' ? .098 : .123);
          foot.z = leg.sign * .018;
          const pitch = pitchOf(bindDelta(leg.foot, leg.toe));
          const yaw = leg.sign * rad(kind === 'bus' ? 2.5 : 8);
          const toe = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
          solveLeg(leg, foot, toe, new Vector3(.10 * leg.sign, 0, 1),
            { knee: 115, down: 45, up: 35, yaw: 14, swing: 18 });
          // Elbows stay beside the torso and the palms settle against the thighs.
          const upperPitch = rad(5 + 4 * depth + 1.1 * breath);
          const elbow = rad(15 + (kind === 'station' || kind === 'metro' ? 29 : 33) * depth);
          const spread = rad(MathUtils.lerp(kind === 'bus' ? 3 : 8, -4.5, depth));
          orientArm(leg, upperPitch, spread, elbow,
            armDirection(upperPitch + elbow - rad(6), 0), 24 + 4 * depth, .4 + 1.44 * depth);
        }
        groundPose(hips, 0);
        times.push(phase * duration);
        roots.push(...hip.position.toArray());
        for (const joint of jointOrder) keys[joint.name].push(...joint.quaternion.toArray());
        saveFrame(kind + '_' + name, index, [], index % 8 === 0 || index === count);
      }
      results[kind + '_' + name] = pack(times, 0, roots, keys);
    }
  }
  return results;
}

if (seatingOnly) {
  const output = assetDirectory + '/locomotion.json';
  const data = JSON.parse(readFileSync(output, 'utf8'));
  const seating = makeSeatClips(sourceDirectory + '/14_31.bvh');
  const destination = process.argv.includes('--publish') ? output : sourceDirectory + '/locomotion.json';
  writeFileSync(destination, JSON.stringify({ ...data, clips: { ...data.clips, ...seating } }) + '\n');
  if (meshSample) writeFileSync(sourceDirectory + '/seating-mesh.json', JSON.stringify(meshFrames));
  process.exit(0);
}

const clips = {};
for (const stage of stages) {
  for (const [bone, rest] of bind) bone.quaternion.copy(rest.local);
  hip.position.copy(positions);
  scene.updateMatrixWorld(true);
  clips[stage.name] = retarget(stage);
}
for (const [bone, rest] of bind) bone.quaternion.copy(rest.local);
hip.position.copy(positions);
scene.updateMatrixWorld(true);
clips.idle = makeIdle();
for (const [bone, rest] of bind) bone.quaternion.copy(rest.local);
hip.position.copy(positions);
scene.updateMatrixWorld(true);
clips.squat = makeSquat();
// The published file carries the independently generated CMU seating clips.
const published = assetDirectory + '/locomotion.json';
if (existsSync(published)) {
  const previous = JSON.parse(readFileSync(published, 'utf8'));
  for (const [name, clip] of Object.entries(previous.clips)) {
    if (/^(street|station|bus|metro)_(sitDown|seatedIdle|standUp)$/.test(name)) clips[name] = clip;
  }
}
const data = { format: 'siberian-kino.accad-locomotion.1', clips };
writeFileSync(`${sourceDirectory}/retarget-preview.json`, JSON.stringify(preview));
if (meshSample) writeFileSync(`${sourceDirectory}/retarget-mesh.json`, JSON.stringify({ frames: meshFrames,
  indices: Array.from(body.geometry.index.array), uv: Array.from({ length: body.geometry.getAttribute('uv').count }, (_, i) =>
    [body.geometry.getAttribute('uv').getX(i), body.geometry.getAttribute('uv').getY(i)]).flat() }));
console.log(JSON.stringify(Object.fromEntries(Object.entries(preview).map(([label, { frames, ...stats }]) => [label, stats])), null, 2));
const output = process.argv.includes('--publish') ? assetDirectory : sourceDirectory;
writeFileSync(`${output}/locomotion.json`, JSON.stringify(data) + '\n');
