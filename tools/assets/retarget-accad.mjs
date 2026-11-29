import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { AnimationMixer, Box3, LoopOnce, MathUtils, Matrix4, Quaternion, Texture, Vector3 } from 'three';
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
const stages = [
  { name: 'walk', start: 49, end: 83, loop: true },
  { name: 'run', start: 18, end: 39, loop: true },
  { name: 'sprint', start: 18, end: 39, loop: true, stride: 1.18 },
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
const tags = sides.map(side => {
  const p = `${side[0]}_`;
  return { side, thigh: node(p + 'Thigh'), calf: node(p + 'Calf'), foot: node(p + 'Foot'), toe: node(p + 'ToeBase'),
    upper: node(p + 'Upperarm'), fore: node(p + 'Forearm'), hand: node(p + 'Hand'), index: node(p + 'Index1') };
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

function solveLeg({ thigh, calf, foot, toe }, ankle, footOrientation, bendDirection) {
  const origin = world(thigh);
  const upper = bindDelta(thigh, calf).length(), lower = bindDelta(calf, foot).length();
  const ray = delta(origin, ankle);
  const distance = MathUtils.clamp(ray.length(), 0.22, upper + lower - 0.0005);
  const axis = ray.normalize();
  const bend = bendDirection.clone().addScaledVector(axis, -bendDirection.dot(axis));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(axis, -axis.z);
  bend.normalize();
  const reach = (upper * upper + distance * distance - lower * lower) / (2 * distance);
  const knee = origin.clone().addScaledVector(axis, reach).addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - reach * reach)));
  align(thigh, calf, delta(origin, knee));
  align(calf, foot, delta(world(calf), origin.clone().addScaledVector(axis, distance)));
  align(foot, toe, footOrientation);
}

const motions = Object.fromEntries(Object.entries(files).map(([label, file]) => [label, readMotion(file)]));
const pitchOf = direction => Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
const referencePitch = Object.fromEntries(tags.map(leg => {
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
const jointOrder = [pelvis, spine, head, ...tags.flatMap(leg => [leg.upper, leg.fore, leg.hand, leg.thigh, leg.calf, leg.foot])];
const preview = {};
const meshFrames = {};
const body = scene.getObjectByProperty('isSkinnedMesh', true);
assert.ok(body, 'the mature GLB supplies a skinned body');
const meshSample = process.argv.includes('--preview-mesh');
const horizontalDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function retarget(stage) {
  const { name, start, end, land, loop, stride = 1 } = stage;
  const source = motions[name === 'sprint' ? 'run' : name];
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
  const quaternions = Object.fromEntries(jointOrder.map(joint => [joint.name, []]));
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
      ankle.x = MathUtils.clamp(ankle.x, -0.32, 0.32);
      ankle.y = hips.y + (pose[s + 'Foot'].y - pose.Hips.y) * scale;
      const foot = direction(s + 'Foot', s + 'ToeBase');
      const pitch = pitchOf(foot) + referencePitch[s];
      foot.setY(0).normalize().multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
      if (loop) {
        // Preserve the captured forefoot's horizontal position in stance.
        const toe = toLocal(pose[s + 'ToeBase']);
        const pivot = foot.clone().normalize().multiplyScalar(bindDelta(leg.foot, leg.toe).length());
        const speed = horizontalDistance(source[frame - 1][s + 'ToeBase'], pose[s + 'ToeBase']);
        const contact = 1 - MathUtils.smoothstep(speed, 1.8, 5.0);
        ankle.x = MathUtils.lerp(ankle.x, toe.x - pivot.x, contact);
        ankle.z = MathUtils.lerp(ankle.z, toe.z - pivot.z, contact);
      }
      return { leg, ankle, foot, knee: direction(s + 'UpLeg', s + 'Leg').normalize() };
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
    const chest = bodyFrame(direction('RightArm', 'LeftArm'), direction('Hips', 'Neck'));
    if (name === 'sprint') chest.premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.09));
    worldRotation(spine, chest.multiply(bind.get(spine).world));
    const neck = direction('Neck', 'Head');
    const headAim = new Quaternion().setFromUnitVectors(up, neck.normalize());
    worldRotation(head, headAim.multiply(bind.get(head).world));
    for (const { leg, ankle, foot, knee } of legs) {
      const s = leg.side;
      align(leg.upper, leg.fore, direction(s + 'Arm', s + 'ForeArm'));
      align(leg.fore, leg.hand, direction(s + 'ForeArm', s + 'Hand'));
      align(leg.hand, leg.index, direction(s + 'Hand', s + 'HandTip'));
      ankle.y += shift;
      solveLeg(leg, ankle, foot, knee);
    }
    // Use the actual deformed shoe mesh to establish floor contact after IK.
    const box = new Box3().setFromObject(scene, true);
    const correction = gap + 0.006 - box.min.y;
    const feet = legs.map(({ leg }) => world(leg.toe));
    hips.y += correction;
    hip.position.copy(hip.parent.worldToLocal(hips.clone()));
    hip.updateWorldMatrix(false, true);
    feet.forEach(foot => { foot.y += correction; });
    metrics.worstSoleM = Math.min(metrics.worstSoleM, box.min.y + correction);
    metrics.peakSoleM = Math.max(metrics.peakSoleM, box.min.y + correction);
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
    for (const joint of jointOrder) quaternions[joint.name].push(...joint.quaternion.toArray());
    roots.push(...hip.position.toArray());
    times.push(land === undefined ? (frame - start) * secondsPerFrame : frame <= land ? 0.72 * flight :
      0.72 + 0.18 * (frame - land) / (end - land));
    if ([0, 0.25, 0.5, 0.75, 1].some(fraction => frame === Math.round(MathUtils.lerp(start, end, fraction))) && meshSample) {
      const vertex = new Vector3();
      const loaded = Array.from({ length: body.geometry.getAttribute('position').count }, (_, i) =>
        body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld).toArray());
      (meshFrames[name] ??= []).push({ frame, vertices: loaded });
    }
    frames.push(Object.fromEntries([...bind.keys()].map(joint => [joint.name, world(joint).toArray()])));
  }
  if (loop) {
    // Distribute the small differences at the two measured left contacts over
    // the final four frames, before closing the runtime loop on the first pose.
    for (const track of [roots, ...Object.values(quaternions)]) {
      const stride = track === roots ? 3 : 4;
      for (let k = 0; k < 4; k++) {
        const offset = track.length - (4 - k) * stride;
        const t = (k + 1) / 4;
        if (stride === 3) for (let j = 0; j < stride; j++) track[offset + j] = MathUtils.lerp(track[offset + j], track[j], t);
        else {
          const q = new Quaternion().fromArray(track, offset).slerp(new Quaternion().fromArray(track), t);
          q.toArray(track, offset);
        }
      }
    }
  }
  preview[name] = { frames, metrics, start, end, land, distance, duration: times.at(-1) };
  // Compact signed quantization keeps the animation sidecar independent of GLB LOD.
  return { times: times.map(time => Math.round(time * 30_000)), distance: Math.round(distance * 1_000),
    hip: roots.map(value => Math.round(value * 100)), joints: Object.fromEntries(Object.entries(quaternions)
      .map(([joint, keys]) => [joint, keys.map(value => Math.round(value * 32767))])) };
}

const clips = {};
for (const stage of stages) {
  for (const [bone, rest] of bind) bone.quaternion.copy(rest.local);
  hip.position.copy(positions);
  scene.updateMatrixWorld(true);
  clips[stage.name] = retarget(stage);
}
const data = { format: 'siberian-kino.accad-locomotion.1', clips };
writeFileSync(`${sourceDirectory}/retarget-preview.json`, JSON.stringify(preview));
if (meshSample) writeFileSync(`${sourceDirectory}/retarget-mesh.json`, JSON.stringify({ frames: meshFrames,
  indices: Array.from(body.geometry.index.array), uv: Array.from({ length: body.geometry.getAttribute('uv').count }, (_, i) =>
    [body.geometry.getAttribute('uv').getX(i), body.geometry.getAttribute('uv').getY(i)]).flat() }));
console.log(JSON.stringify(Object.fromEntries(Object.entries(preview).map(([label, { frames, ...stats }]) => [label, stats])), null, 2));
if (process.argv.includes('--publish')) writeFileSync(`${assetDirectory}/locomotion.json`, JSON.stringify(data) + '\n');
