import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AnimationClip, AnimationMixer, Box3, Euler, Group, MathUtils, Matrix4, Mesh, Quaternion, Raycaster, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bakeBusDriver, busCockpit, streetBus } from '../../packages/render/passenger-scene';
import { createMatureLocomotion, decodeMatureLocomotion } from '../../packages/render/mature-locomotion';
import { fitSolesToTerrain, soleSamples } from '../../packages/render/sole-support';
import { JUMP_APEX, JUMP_DURATION, RUN_SPEED, SPRINT_SPEED, WALK_SPEED } from '../../packages/simulation/walk';
import { createMatureVehiclePose } from '../../packages/render/mature-vehicle-pose';
import { carCockpit } from '../../packages/render/zhiguli';
import { makeMi2 } from '../../packages/render/mi2';
import { createDriving } from '../../packages/simulation/driving';
import { ambientSaveId } from '../../packages/simulation/car-takeover';
import { bailoutDuration } from '../../packages/simulation/bailout';
import { bailoutDirections, createHumanRagdoll, ragdollDirections, ragdollLocalPose, removeRagdoll } from '../../packages/simulation/human-ragdoll';
import { initRigidPhysics, RigidWorld } from '../../packages/simulation/rigid-world';
import { readRigidWalker } from '../../packages/simulation/rigid-checkpoint';

const directory = 'apps/web/public/people/mature';
const packed = JSON.parse(readFileSync(process.env.NSK_ANATOMY_MOTION ?? `${directory}/locomotion.json`, 'utf8'));
const capture = decodeMatureLocomotion(packed);

test('the unscaled mature player fits the VAZ, city bus and Mi-2 controls', async () => {
  const loader = new GLTFLoader().register(() => ({ name: 'DriverAtlas', loadTexture: async () => new Texture() }));
  const cars = new Map<number, ReturnType<typeof carCockpit>>();
  for (let index = -1; index < 30 && cars.size < 3; index++) {
    const driving = createDriving({ vehicle: { vehicleId: index < 0 ? 'starter' : ambientSaveId(index),
      x: 4, z: 3, yaw: .83 }, isBlocked: () => false, isRoad: () => true, elevationAt: () => .17 });
    const seat = carCockpit(driving.frame());
    cars.set(seat.model, seat);
  }
  assert.equal(cars.size, 3);
  const aircraft = makeMi2();
  const seated = capture.bus_seatedIdle!.clip;
  for (const lod of [0, 1, 2]) {
    const file = readFileSync(`${directory}/street-lod${lod}.glb`);
    const { scene } = await loader.parseAsync(Uint8Array.from(file).buffer, '');
    const root = new Group().add(scene);
    const pose = createMatureVehiclePose(root, scene);
    const animator = new AnimationMixer(scene);
    const action = animator.clipAction(seated).play();
    action.paused = true;
    const before = scene.getObjectByName('R_Forearm')!;
    for (const roll of [-1.05, 0, 1.05]) {
      const q = new Quaternion().setFromEuler(new Euler(.17, .83, roll, 'YXZ'));
      const position = new Vector3(4, 35, -12);
      const carrier = new Matrix4().compose(position, q, new Vector3(1, 1, 1));
      const bus = busCockpit({ position, rotation:q });
      for (const [name, anchors] of Object.entries({ ...Object.fromEntries(cars), Mi2: aircraft.pilotSeat, bus })) {
        action.time = seated.duration * .43;
        animator.update(0);
        const original = before.quaternion.clone();
        const seat = { ...anchors, carrier: name === 'bus' ? bus.carrier : carrier };
        pose.apply(seat);
        const error = pose.measure(seat);
        assert.ok(error.hip < 1e-6 && error.left.hand < .025 && error.right.hand < .025 &&
          error.left.foot < .035 && error.right.foot < .035, JSON.stringify({ name, roll, lod, error }));
        assert.deepEqual(root.scale.toArray(), [1, 1, 1]);
        assert.ok(before.quaternion.angleTo(original) > .1);
        pose.reset();
        assert.ok(before.quaternion.angleTo(original) < .001);
      }
    }
    console.log(`LOD ${lod} places two hands, two soles and the pelvis at all five vehicle seats in roll`);
  }
});

test('an aircraft release opens asymmetric limbs and seeds those same directions in Rapier', async () => {
  const end = { age: bailoutDuration, side: -1 as const };
  const orientation = new Quaternion().setFromEuler(new Euler(0, 1.1, .15, 'YXZ'));
  const early = bailoutDirections(orientation, { ...end, age: .07 });
  const developed = bailoutDirections(orientation, end);
  const vector = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z);
  assert.ok(vector(early.armL).angleTo(vector(developed.armL)) > .48);
  assert.ok(vector(early.armR).angleTo(vector(developed.armR)) > .66);
  assert.ok(vector(early.shinL).angleTo(vector(developed.shinL)) > .35);
  const knee = (side: 'L' | 'R') => vector(developed[`shin${side}`]).angleTo(vector(developed[`thigh${side}`]));
  assert.ok(Math.abs(knee('L') - knee('R')) > .18);
  await initRigidPhysics();
  const world = new RigidWorld();
  try {
    const pedestrian = world.addPedestrian('seeded', { x: 0, y: 20, z: 0, yaw: 1.1 });
    pedestrian.body.lockRotations(false, true);
    pedestrian.body.setRotation(orientation, true);
    const velocity = { x: 8, y: -5, z: 10 };
    pedestrian.body.setLinvel(velocity, true);
    const rig = createHumanRagdoll(world.world, pedestrian.body, end);
    const actual = ragdollDirections(rig);
    assert.deepEqual([...rig.bodies.keys()], ['pelvis', 'torso', 'head', 'armL', 'forearmL', 'thighL',
      'shinL', 'footL', 'armR', 'forearmR', 'thighR', 'shinR', 'footR']);
    for (const [name, direction] of Object.entries(developed)) {
      assert.ok(vector(direction).distanceTo(vector(actual[name])) < .000001, name);
      assert.ok(vector(velocity).distanceTo(vector(rig.bodies.get(name)!.linvel())) < .000001, name);
    }
    const checkpoint = { mode: 'standing', age: .3, y: 20, orientation, velocity,
      angularVelocity: { x: 0, y: 0, z: 0 }, steering: 0, bailout: { ...end, age: .3 } };
    assert.deepEqual(readRigidWalker(checkpoint)?.bailout, checkpoint.bailout);
    assert.equal(readRigidWalker({ ...checkpoint, bailout: { ...end, age: 2 } }), undefined);
    const saved = { ...checkpoint, mode:'falling', y:rig.pelvis.translation().y,
      orientation:rig.pelvis.rotation(), joints:ragdollLocalPose(rig) };
    const decoded = readRigidWalker(JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(decoded?.joints, saved.joints);
    assert.equal(readRigidWalker({ ...saved, joints:{ ...saved.joints, unexpected:orientation } }),undefined);
    assert.equal(readRigidWalker({ ...saved, joints:{ ...saved.joints, head:{ x:0,y:0,z:0,w:0 } } }),undefined);
    const pelvis = rig.pelvis.translation();
    removeRagdoll(world.world, rig);
    pedestrian.body.setTranslation(pelvis,true);
    pedestrian.body.setRotation(saved.orientation,true);
    const restored = createHumanRagdoll(world.world,pedestrian.body,undefined,decoded?.joints);
    assert.ok(vector(restored.pelvis.translation()).distanceTo(vector(pelvis)) < 1e-5);
    for (const [name, direction] of Object.entries(ragdollDirections(restored))) {
      assert.ok(vector(direction).distanceTo(vector(actual[name])) < 1e-4,name);
    }
    removeRagdoll(world.world,restored);
  } finally {
    world.dispose();
  }
});

const limits = {
  squat: [147, 26, 34, 31, 67],
  seated: [116, 46, 36, 15, 19],
  idle: [27, 19, 17, 19, 20], walk: [84, 34, 24, 21, 27],
  run: [120, 43, 27, 23, 27], sprint: [124, 46, 27, 23, 27],
  jump: [127, 45, 29, 25, 34], stop: [93, 36, 25, 23, 30],
  turnLeft: [91, 36, 25, 27, 34], turnRight: [91, 36, 25, 27, 34],
  blend: [133, 50, 34, 32, 40], squatBlend: [147, 50, 34, 32, 67],
} as const;
type Style = keyof typeof limits;

function collectShoeEdges(mesh: SkinnedMesh) {
  const { geometry, skeleton } = mesh;
  const weight = geometry.getAttribute('skinWeight'), index = geometry.getAttribute('skinIndex');
  const shoes = new Set(skeleton.bones.flatMap((bone, i) => /_(Foot|ToeBase)$/.test(bone.name) ? [i] : []));
  const shins = new Set(skeleton.bones.flatMap((bone, i) => /_Calf$/.test(bone.name) ? [i] : []));
  const samples = new Map<number, { point: Vector3; rigid: boolean }>();
  for (let i = 0; i < weight.count; i++) {
    let shoe = 0, shin = 0;
    for (let slot = 0; slot < 4; slot++) {
      const bone = index.getComponent(i, slot);
      const amount = weight.getComponent(i, slot);
      if (shoes.has(bone)) shoe += amount;
      if (shins.has(bone)) shin += amount;
    }
    if (shoe + shin < 0.87) continue;
    const point = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
    if (point.y < 0.20) samples.set(i, { point, rigid: shoe > 0.87 });
  }
  const edges: { a: number; b: number; length: number; rigid: boolean }[] = [];
  const visited = new Set<string>();
  const triangles = geometry.index!;
  for (let i = 0; i < triangles.count; i += 3) for (let edge = 0; edge < 3; edge++) {
    const a = triangles.getX(i + edge), b = triangles.getX(i + (edge + 1) % 3);
    const p = samples.get(a), q = samples.get(b);
    if (!p || !q) continue;
    const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
    if (visited.has(key)) continue;
    visited.add(key);
    const length = p.point.distanceTo(q.point);
    if (length > 0.009) edges.push({ a, b, length, rigid: p.rigid && q.rigid });
  }
  assert.ok(edges.length >= 30, 'the asset supplies real shoemaking and ankle-cuff edges');
  assert.ok(edges.some(edge => edge.rigid) && edges.some(edge => !edge.rigid), 'both sole and cuff are represented');
  return edges;
}

function soleHull(points: Vector3[]) {
  const turn = (a: Vector3, b: Vector3, c: Vector3) =>
    (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const half = (vertices: Vector3[]) => {
    const chain: Vector3[] = [];
    for (const vertex of vertices) {
      while (chain.length >= 2 && turn(chain.at(-2)!, chain.at(-1)!, vertex) <= 0) chain.pop();
      chain.push(vertex);
    }
    return chain.slice(0, -1);
  };
  points.sort((a, b) => a.x - b.x || a.z - b.z);
  return [...half(points), ...half(points.reverse())];
}

test('the player clips and live gait blends keep the knee, ankle and skinned shoe inside the rig envelope at all LODs', async () => {
  const diagnostics: string[] = [];
  for (const lod of [0, 1, 2]) {
    const file = readFileSync(`${directory}/street-lod${lod}.glb`);
    const loader = new GLTFLoader().register(() => ({ name: 'AnatomyAtlas', loadTexture: async () => new Texture() }));
    const { scene, animations } = await loader.parseAsync(Uint8Array.from(file).buffer, '');
    const root = new Group().add(scene);
    root.updateMatrixWorld(true);
    const mesh = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    assert.ok(mesh instanceof SkinnedMesh);
    const sampledEdges = collectShoeEdges(mesh);
    const samples = soleSamples(mesh);
    const bone = (name: string) => scene.getObjectByName(name)!;
    const position = (name: string) => bone(name).getWorldPosition(new Vector3());
    const direction = (a: string, b: string) => position(b).sub(position(a)).normalize();
    const pitch = (v: Vector3) => Math.atan2(v.y, Math.hypot(v.x, v.z));
    const degrees = MathUtils.radToDeg;
    const anatomy = ['L', 'R'].map(side => {
      const hip = `${side}_Thigh`, knee = `${side}_Calf`, ankle = `${side}_Foot`, toe = `${side}_ToeBase`;
      const y = direction(ankle, knee), along = direction(ankle, toe);
      const z = along.clone().addScaledVector(y, -along.dot(y)).normalize();
      const basis = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z));
      const neutralPitch = pitch(along.applyQuaternion(basis.clone().invert()));
      const neutralCalf = bone(knee).getWorldQuaternion(new Quaternion());
      const relativeBasis = neutralCalf.invert().multiply(basis);
      return { hip, knee, ankle, toe, relativeBasis, neutralPitch };
    });
    const wrists = ['L', 'R'].map((side, i) => {
      const hand = bone(`${side}_Hand`);
      const sign = i === 0 ? 1 : -1;
      // In the source hand frame +Y runs toward the fingers and mirrored
      // +X is palm-side. The thumb base sits obliquely across that frame.
      const palmNormal = new Vector3(sign, 0, 0);
      const tipBones = ['Index3', 'Mid3', 'Ring3', 'Pinky3'].map(name => {
        const index = mesh.skeleton.bones.findIndex(joint => joint.name === `${side}_${name}`);
        assert.ok(index >= 0, `LOD ${lod} carries the source ${side}_${name} joint`);
        return index;
      });
      const index = mesh.geometry.getAttribute('skinIndex'), weight = mesh.geometry.getAttribute('skinWeight');
      const tips = tipBones.map(boneIndex => Array.from({ length: index.count }, (_, row) => row).filter(row => {
        for (let slot = 0; slot < 4; slot++) {
          if (index.getComponent(row, slot) === boneIndex && weight.getComponent(row, slot) > 0.58) return true;
        }
        return false;
      }));
      assert.ok(tips.every(vertices => vertices.length > 0), `LOD ${lod} retains weighted ${side} fingertip geometry`);
      const knuckles = ['Index1', 'Mid1', 'Ring1', 'Pinky1'].map(name => bone(`${side}_${name}`));
      return { side, hand, sign, palmNormal, tips, knuckles };
    });
    const gripReach = { walk: [] as number[], run: [] as number[], sprint: [] as number[] };
    const torsoPitch = { walk: [] as number[], run: [] as number[], sprint: [] as number[] };
    let greatestDorsiflexion = 0, deepestKnee = 0, maximumCuff = 0, soleLow = 1, maximumGroundLift = 0;
    const vertex = new Vector3(), a = new Vector3(), b = new Vector3();
    const previous = new Map<string, Quaternion>();

    // Approximate the projected centre of mass with de Leva's male segment
    // fractions and this avatar's joint locations (rather than a skin origin).
    function squatSupport(label: string) {
      const part = (start: string, end: string, t: number, mass: number) =>
        position(start).lerp(position(end), t).multiplyScalar(mass);
      const centre = part('Pelvis', 'NeckTwist01', 0.56, 0.4346).addScaledVector(position('Head'), 0.0694);
      for (const side of ['L', 'R']) {
        for (const [a, b, t, mass] of [
          ['Thigh', 'Calf', 0.4095, 0.1416], ['Calf', 'Foot', 0.4459, 0.0433],
          ['Foot', 'ToeBase', 0.5, 0.0137], ['Upperarm', 'Forearm', 0.5772, 0.0271],
          ['Forearm', 'Hand', 0.4574, 0.0162], ['Hand', 'Index1', 0.5, 0.0061],
        ] as const) centre.add(part(`${side}_${a}`, `${side}_${b}`, t, mass));
      }
      const soles = samples.map(index => mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld));
      const floor = Math.min(...soles.map(v => v.y));
      const hull = soleHull(soles.filter(v => v.y <= floor + 0.026));
      assert.ok(hull.length >= 3, `${label} has a sole support polygon`);
      const margin = Math.min(...hull.map((a, i) => {
        const b = hull[(i + 1) % hull.length];
        return ((b.x - a.x) * (centre.z - a.z) - (b.z - a.z) * (centre.x - a.x)) /
          Math.hypot(b.x - a.x, b.z - a.z);
      }));
      assert.ok(margin >= 0, `${label} estimated mass projection outside support by ${(-margin * 1000).toFixed(0)} mm (mass z ${centre.z.toFixed(3)}, sole z ${Math.min(...hull.map(v => v.z)).toFixed(3)} to ${Math.max(...hull.map(v => v.z)).toFixed(3)})`);
      return { margin, heel: Math.min(...hull.map(v => v.z)), centre: centre.z };
    }

    function observe(style: Style, label: string, skin: boolean) {
      root.updateMatrixWorld(true);
      const [maxKnee, plantar, dorsi, maxYaw, maxSwing] = limits[style];
      for (const { hip, knee, ankle, toe, relativeBasis, neutralPitch } of anatomy) {
        const thigh = direction(hip, knee), shin = direction(knee, ankle);
        const kneeFlex = degrees(thigh.angleTo(shin));
        const worldBasis = bone(knee).getWorldQuaternion(new Quaternion()).multiply(relativeBasis);
        const foot = direction(ankle, toe).applyQuaternion(worldBasis.invert());
        const ankleFlex = degrees(pitch(foot) - neutralPitch);
        const yaw = degrees(Math.atan2(foot.x, foot.z));
        assert.ok(kneeFlex <= maxKnee, `${label} ${knee} flex ${kneeFlex.toFixed(1)}°`);
        assert.ok(ankleFlex >= -plantar && ankleFlex <= dorsi, `${label} ${ankle} flex ${ankleFlex.toFixed(1)}°`);
        assert.ok(Math.abs(yaw) <= maxYaw, `${label} ${ankle} yaw ${yaw.toFixed(1)}°`);
        if (kneeFlex > 7) {
          const axis = direction(hip, ankle);
          const expected = new Vector3(0, 0, 1).addScaledVector(axis, -axis.z).normalize();
          const actual = thigh.clone().addScaledVector(axis, -thigh.dot(axis)).normalize();
          const swing = degrees(expected.angleTo(actual));
          assert.ok(swing <= maxSwing, `${label} ${knee} bend plane ${swing.toFixed(1)}°`);
        }
        deepestKnee = Math.max(deepestKnee, kneeFlex);
        greatestDorsiflexion = Math.max(greatestDorsiflexion, ankleFlex);
        for (const name of [hip, knee, ankle]) {
          const rotation = bone(name).quaternion;
          assert.ok(Math.abs(rotation.length() - 1) < 0.002, `${label} ${name} must stay a finite unit rotation`);
          const last = previous.get(name);
          if (last) assert.ok(rotation.angleTo(last) < 0.86, `${label} ${name} rotation discontinuity`);
          previous.set(name, rotation.clone());
        }
      }
      if (style === 'walk' || style === 'run' || style === 'sprint') {
        const stance = position('L_Foot').x - position('R_Foot').x;
        assert.ok(stance >= 0.17, `${label} the ankle paths preserve hip-width separation`);
        const trunk = position('NeckTwist01').sub(position('Pelvis'));
        const lean = degrees(Math.atan2(trunk.z, trunk.y));
        torsoPitch[style].push(lean);
        const [minElbow, maxElbow] = style === 'walk' ? [10, 33] : style === 'run' ? [49, 100] : [55, 106];
        for (const { side, hand, sign, palmNormal, tips, knuckles } of wrists) {
          const rotation = hand.getWorldQuaternion(new Quaternion());
          const normal = palmNormal.clone().applyQuaternion(rotation);
          assert.ok(normal.y <= 0 && normal.x * sign < -0.60, `${label} ${hand.name} palm faces in and down`);
          const forearm = direction(`${side}_Forearm`, hand.name);
          const flexion = degrees(direction(`${side}_Upperarm`, `${side}_Forearm`).angleTo(forearm));
          assert.ok(flexion > minElbow && flexion < maxElbow, `${label} ${hand.name} elbow flex ${flexion.toFixed(1)}°`);
          const alongPalm = new Vector3(0, 1, 0).applyQuaternion(rotation);
          assert.ok(degrees(alongPalm.angleTo(forearm)) < 9, `${label} ${hand.name} wrist follows its forearm`);
          if (!skin) continue;
          const reach = tips.map((vertices, digit) => {
            const origin = position(knuckles[digit].name);
            const offsets = vertices.map(index => mesh.getVertexPosition(index, vertex)
              .applyMatrix4(mesh.matrixWorld).sub(origin).dot(alongPalm));
            return Math.max(...offsets);
          });
          gripReach[style].push(reach.reduce((sum, value) => sum + value, 0) / reach.length);
        }
      }
      for (const index of samples) {
        mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
        assert.ok(vertex.toArray().every(Number.isFinite), `${label} skinned sole is finite`);
        if (style === 'blend' || style === 'squatBlend') assert.ok(vertex.y >= 0.005, `${label} skinned sole crosses the walking surface`);
        else soleLow = Math.min(soleLow, vertex.y);
      }
      if (!skin) return;
      for (const edge of sampledEdges) {
        mesh.getVertexPosition(edge.a, a).applyMatrix4(mesh.matrixWorld);
        mesh.getVertexPosition(edge.b, b).applyMatrix4(mesh.matrixWorld);
        const ratio = a.distanceTo(b) / edge.length;
        assert.ok(edge.rigid ? ratio > 0.76 && ratio < 1.27 : ratio > 0.39 && ratio < 1.66,
          `${label} ${edge.rigid ? 'shoe' : 'cuff'} edge ratio ${ratio.toFixed(2)}`);
        if (!edge.rigid) maximumCuff = Math.max(maximumCuff, ratio);
      }
    }

    for (const [style, { clip }] of Object.entries(capture)) {
      assert.ok(clip.validate());
      const mixer = new AnimationMixer(scene), action = mixer.clipAction(clip).play();
      action.paused = true;
      previous.clear();
      for (let frame = 0; frame <= 48; frame++) {
        action.time = frame * clip.duration / 48;
        mixer.update(0);
        const label = `LOD ${lod} ${style} frame ${frame}`;
        observe(style.includes('_') ? 'seated' : style as Style, label, frame % 4 === 0);
        if (style === 'squat') squatSupport(label);
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    }
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    assert.ok(Math.min(...torsoPitch.run) > 7 && Math.max(...torsoPitch.run) < 11, `LOD ${lod} has a modest run lean`);
    assert.ok(Math.min(...torsoPitch.sprint) > 9 && Math.max(...torsoPitch.sprint) < 14, `LOD ${lod} leans into the sprint`);
    assert.ok(mean(gripReach.walk) - mean(gripReach.run) > 0.006, `LOD ${lod} actually curls its running fingertips`);
    assert.ok(mean(gripReach.run) - mean(gripReach.sprint) > 0.012, `LOD ${lod} closes the hand further in sprint`);
    console.log(JSON.stringify({ lod, torsoPitch: Object.fromEntries(Object.entries(torsoPitch).map(([name, values]) =>
      [name, [Math.min(...values), Math.max(...values)]])), fingertipReachMm: Object.fromEntries(Object.entries(gripReach)
      .map(([name, values]) => [name, 1000 * mean(values)])) }));

    const idle = AnimationClip.findByName(animations, 'Idle')!;
    const animator = createMatureLocomotion(scene, idle, capture);
    const tick = 1 / 60;
    let yaw = 0;
    previous.clear();
    const play = (frames: number, speed: number, turn = 0, jumping = false, squatting = false, checkBalance = squatting) => {
      for (let frame = 0; frame < frames; frame++) {
        const elapsed = jumping ? (frame + 1) * tick : 0;
        const jump = elapsed < JUMP_DURATION ? elapsed : 0;
        const progress = jump / JUMP_DURATION;
        root.position.y = 0.01 + 4 * JUMP_APEX * progress * (1 - progress);
        animator.update(tick, speed, jump, yaw += turn, squatting);
        if (jump === 0) {
          fitSolesToTerrain(root, mesh, samples, () => 0, 0);
          maximumGroundLift = Math.max(maximumGroundLift, root.position.y - 0.01);
        }
        observe(checkBalance ? 'squatBlend' : 'blend', `LOD ${lod} live ${speed}/${turn}/${jump.toFixed(2)}`, frame % 7 === 0);
        if (checkBalance) squatSupport(`LOD ${lod} ${squatting ? 'squat down' : 'rise'} frame ${frame}`);
      }
    };
    play(45, 0);
    play(70, WALK_SPEED);
    play(40, (WALK_SPEED + RUN_SPEED) / 2);
    play(85, RUN_SPEED);
    play(74, SPRINT_SPEED);
    play(50, SPRINT_SPEED, 0, true);
    play(39, 0);
    play(35, WALK_SPEED, 0.08);
    play(26, WALK_SPEED, -0.08);
    play(53, 0, 0, true);
    play(39, 0);
    const standingHip = position('Hip').y;
    play(68, 0, 0, false, true);
    const seatedHip = position('Hip').y;
    const support = squatSupport(`LOD ${lod} live squat hold`);
    // The rig has no coccyx joint: 35 mm behind the pelvis pivot locates the
    // base of the spine on this mesh. It should project next to the heel line.
    const coccyx = position('Pelvis').z - 0.035;
    assert.ok(Math.abs(coccyx - support.heel) <= 0.02, `LOD ${lod} lower spine stays above the heel line`);
    if (lod === 0) console.log(`Held LOD0 squat: heel z ${support.heel.toFixed(3)}, lower spine z ${coccyx.toFixed(3)}, mass z ${support.centre.toFixed(3)} m`);
    assert.ok(standingHip - seatedHip > 0.57, `LOD ${lod} the animated squat lowers the hips`);
    const ankles = ['L_Foot', 'R_Foot'].map(position);
    play(72, 0, 0, false, true);
    assert.ok(Math.abs(position('Hip').y - seatedHip) < 0.001, `LOD ${lod} the squat holds the final pose`);
    for (const [i, foot] of ['L_Foot', 'R_Foot'].entries())
      assert.ok(position(foot).distanceTo(ankles[i]) < 0.001, `LOD ${lod} ${foot} stays planted in the squat`);
    play(72, 0, 0, false, false, true);
    assert.ok(Math.abs(position('Hip').y - standingHip) < 0.05, `LOD ${lod} rising returns to the standing height`);
    assert.ok(soleLow > -0.056, `LOD ${lod} lowest uncorrected interpolation sole ${soleLow.toFixed(3)} m`);

    fitSolesToTerrain(root, mesh, samples, (x, z) => x * 0.15 + z * 0.08, 0);
    root.updateMatrixWorld(true);
    for (const index of samples) {
      mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
      assert.ok(vertex.y - vertex.x * 0.15 - vertex.z * 0.08 >= 0.005, `LOD ${lod} shoe follows a sloped walking support`);
    }
    diagnostics.push(`LOD ${lod}: toe-up ${greatestDorsiflexion.toFixed(1)}°, knee ${deepestKnee.toFixed(1)}°, max cuff ${maximumCuff.toFixed(2)}×, ground correction ${(maximumGroundLift * 1000).toFixed(0)} mm`);
    animator.dispose();
    mesh.geometry.dispose();
    mesh.skeleton.dispose();
  }
  console.log(diagnostics.join(' / '));
});

test('every autonomous bus uses the default civilian NPC, with both hands on the wheel', async () => {
  const loader = new GLTFLoader().register(() => ({ name: 'AnatomyAtlas', loadTexture: async () => new Texture() }));
  async function readAsset(path: string) {
    return loader.parseAsync(Uint8Array.from(readFileSync(path)).buffer, '');
  }
  const { scene, animations } = await readAsset('apps/web/public/people/civilian.glb');
  const actor = new Group().add(scene);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(AnimationClip.findByName(animations, 'Idle')!).play();
  mixer.update(0);
  actor.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(scene, true);
  const scale = 1.72 / (bounds.max.y - bounds.min.y);
  scene.scale.setScalar(scale);
  scene.position.y = -bounds.min.y * scale;
  actor.updateMatrixWorld(true);
  const driver = bakeBusDriver(actor, AnimationClip.findByName(animations, 'Sitting')!);
  const error = driver.userData.gripError as number[];
  assert.ok(error.length === 2 && error.every(value => value < .025), JSON.stringify(error));
  const triangles = (root: Group) => {
    let count = 0;
    root.traverse(object => {
      if (object instanceof Mesh) count += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
    });
    return count;
  };
  const player = await readAsset(`${directory}/street-lod2.glb`);
  assert.equal(triangles(driver), triangles(actor));
  assert.ok(triangles(driver) < triangles(player.scene) * .30, 'the civilian is lighter than the lowest-detail player mesh');
  const service = streetBus('8', undefined, driver);
  const fleet = streetBus('21', 'Городская остановка', driver);
  const bodyMeshes = driver.children as Mesh[];
  service.driver!.children.forEach((body, i) => {
    assert.equal((body as Mesh).geometry, bodyMeshes[i].geometry);
    assert.equal((fleet.driver!.children[i] as Mesh).material, bodyMeshes[i].material);
  });
  for (const bus of [service, fleet]) {
    assert.ok(bus.driver && bus.group.getObjectByName('Bus steering wheel'));
    bus.group.updateMatrixWorld(true);
    const box = new Box3().setFromObject(bus.driver, true);
    assert.ok(box.max.y > 1.82 && box.max.y < 2.67 && box.max.z < 5.1, JSON.stringify(box));
    const forward = new Raycaster(new Vector3(.58, 2.01, 6.4), new Vector3(0, 0, -1));
    const hits = forward.intersectObject(bus.group, true);
    const glass = hits.findIndex(({ object }) => object instanceof Mesh && !Array.isArray(object.material) &&
      object.material.name === 'Bus passenger glazing' && object.material.transparent);
    const driverHit = hits.findIndex(({ object }) => object.parent === bus.driver);
    assert.ok(glass >= 0 && driverHit > glass, 'the seated driver can be seen head-on through the windshield');
  }
  mixer.stopAllAction();
});
