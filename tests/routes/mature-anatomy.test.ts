import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AnimationClip, AnimationMixer, Group, MathUtils, Matrix4, Quaternion, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createMatureLocomotion, decodeMatureLocomotion } from '../../packages/render/mature-locomotion';
import { fitSolesToTerrain, soleSamples } from '../../packages/render/sole-support';
import { JUMP_APEX, JUMP_DURATION, RUN_SPEED, SPRINT_SPEED, WALK_SPEED } from '../../packages/simulation/walk';

const directory = 'apps/web/public/people/mature';
const packed = JSON.parse(readFileSync(process.env.NSK_ANATOMY_MOTION ?? `${directory}/locomotion.json`, 'utf8'));
const capture = decodeMatureLocomotion(packed);
const limits = {
  squat: [147, 26, 32, 29, 26],
  idle: [27, 19, 17, 19, 20], walk: [84, 34, 24, 21, 27],
  run: [120, 43, 27, 23, 27], sprint: [124, 46, 27, 23, 27],
  jump: [127, 45, 29, 25, 34], stop: [93, 36, 25, 23, 30],
  turnLeft: [91, 36, 25, 27, 34], turnRight: [91, 36, 25, 27, 34],
  blend: [147, 50, 34, 32, 40],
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
      const palmNormal = direction(hand.name, `${side}_Index1`)
        .cross(direction(hand.name, `${side}_Thumb1`)).normalize().multiplyScalar(sign);
      palmNormal.applyQuaternion(hand.getWorldQuaternion(new Quaternion()).invert());
      return { hand, sign, palmNormal };
    });
    let greatestDorsiflexion = 0, deepestKnee = 0, maximumCuff = 0, soleLow = 1, maximumGroundLift = 0;
    const vertex = new Vector3(), a = new Vector3(), b = new Vector3();
    const previous = new Map<string, Quaternion>();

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
        for (const { hand, sign, palmNormal } of wrists) {
          const normal = palmNormal.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()));
          assert.ok(normal.y < 0.16 && normal.x * sign < -0.60, `${label} ${hand.name} palm stays mostly medial`);
        }
      }
      for (const index of samples) {
        mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
        assert.ok(vertex.toArray().every(Number.isFinite), `${label} skinned sole is finite`);
        if (style === 'blend') assert.ok(vertex.y >= 0.005, `${label} skinned sole crosses the walking surface`);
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
        observe(style as Style, `LOD ${lod} ${style} frame ${frame}`, frame % 4 === 0);
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    }

    const idle = AnimationClip.findByName(animations, 'Idle')!;
    const animator = createMatureLocomotion(scene, idle, capture);
    const tick = 1 / 60;
    let yaw = 0;
    previous.clear();
    const play = (frames: number, speed: number, turn = 0, jumping = false, squatting = false) => {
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
        observe('blend', `LOD ${lod} live ${speed}/${turn}/${jump.toFixed(2)}`, frame % 7 === 0);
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
    assert.ok(standingHip - seatedHip > 0.57, `LOD ${lod} the animated squat lowers the hips`);
    const ankles = ['L_Foot', 'R_Foot'].map(position);
    play(72, 0, 0, false, true);
    assert.ok(Math.abs(position('Hip').y - seatedHip) < 0.001, `LOD ${lod} the squat holds the final pose`);
    for (const [i, foot] of ['L_Foot', 'R_Foot'].entries())
      assert.ok(position(foot).distanceTo(ankles[i]) < 0.001, `LOD ${lod} ${foot} stays planted in the squat`);
    play(72, 0);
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
