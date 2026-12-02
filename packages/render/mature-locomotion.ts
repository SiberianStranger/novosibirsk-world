import * as THREE from 'three';
import { angle, JUMP_DURATION, RUN_SPEED, SPRINT_SPEED, WALK_SPEED } from '../simulation/walk';

import type { SeatedPose, SeatKind, SeatMotion } from '../simulation/seating';

const LANDING_DURATION = 0.18;
const motions = ['walk', 'run', 'sprint', 'jump', 'stop', 'turnLeft', 'turnRight'] as const;
type Motion = typeof motions[number];
type QuantizedClip = { times: number[]; distance: number; hip: number[]; joints: Record<string, number[]> };
type DecodedClip = { clip: THREE.AnimationClip; distance: number };
type SeatClip = `${SeatKind}_${SeatMotion}`;
const seatClips: SeatClip[] = ['street', 'station', 'bus', 'metro'].flatMap(kind =>
  ['sitDown', 'seatedIdle', 'standUp'].map(motion => `${kind}_${motion}` as SeatClip));
type StationaryMotion = 'idle' | 'squat' | SeatClip;
type Mocap = Record<Motion, DecodedClip> & Partial<Record<StationaryMotion, DecodedClip>>;

export function decodeMatureLocomotion(value: unknown): Mocap {
  const data = value as { format?: string; clips?: Partial<Record<Motion | StationaryMotion, QuantizedClip>> };
  if (data?.format !== 'siberian-kino.accad-locomotion.1') throw new Error('Unknown player motion format.');
  const decoded = {} as Mocap;
  const names: (Motion | StationaryMotion)[] = [...motions];
  for (const name of ['idle', 'squat', ...seatClips] as const) if (data.clips?.[name]) names.push(name);
  for (const name of names) {
    const entry = data.clips?.[name];
    if (!entry || entry.times.length < 2 || !Number.isFinite(entry.distance) ||
        !(!motions.includes(name as Motion) ? entry.distance === 0 : entry.distance > 0) || entry.hip.length !== 3 * entry.times.length ||
        !entry.hip.every(Number.isFinite))
      throw new Error(`Player motion is incomplete: ${name}`);
    if (entry.times[0] !== 0 || !entry.times.every((time, i) => Number.isFinite(time) && (!i || time > entry.times[i - 1])))
      throw new Error(`Player motion has invalid key times: ${name}`);
    const times = entry.times.map(time => time / 30_000);
    const tracks: THREE.KeyframeTrack[] = [
      new THREE.VectorKeyframeTrack('Hip.position', times, entry.hip.map(value => value / 100)),
    ];
    for (const [bone, keys] of Object.entries(entry.joints)) {
      if (keys.length !== 4 * times.length) throw new Error(`Player motion has bad keys: ${name}/${bone}`);
      const rotations = new Float32Array(keys.length);
      const q = new THREE.Quaternion(), previous = new THREE.Quaternion();
      for (let i = 0; i < keys.length; i += 4) {
        q.set(keys[i], keys[i + 1], keys[i + 2], keys[i + 3]);
        const length = q.length();
        if (!Number.isFinite(length) || Math.abs(length / 32767 - 1) > 0.005)
          throw new Error(`Player motion has an invalid rotation: ${name}/${bone}`);
        q.normalize();
        if (i && previous.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        q.toArray(rotations, i);
        previous.copy(q);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, rotations));
    }
    decoded[name] = { clip: new THREE.AnimationClip(name, times.at(-1), tracks), distance: entry.distance / 1000 };
  }
  return decoded;
}

export function createMatureLocomotion(model: THREE.Object3D, idleClip: THREE.AnimationClip, captures: Mocap) {
  const mixer = new THREE.AnimationMixer(model);
  const idle = mixer.clipAction(captures.idle?.clip ?? idleClip).play();
  const actions = {} as Record<Motion, THREE.AnimationAction>;
  for (const name of motions) {
    const action = mixer.clipAction(captures[name].clip).play().setEffectiveWeight(0);
    action.paused = true;
    actions[name] = action;
  }
  const squat = captures.squat && mixer.clipAction(captures.squat.clip).setLoop(THREE.LoopOnce, 1)
    .play().setEffectiveWeight(0);
  if (squat) squat.paused = true;
  const sitting = new Map<SeatClip, THREE.AnimationAction>();
  for (const name of seatClips) {
    const clip = captures[name]?.clip;
    if (!clip) continue;
    const action = mixer.clipAction(clip).play().setEffectiveWeight(0);
    action.paused = true;
    sitting.set(name, action);
  }
  let squatTime = 0;
  let pace = 0, phase = 0, landing = LANDING_DURATION;
  let lastYaw: number | undefined, previousSpeed = 0;
  let stopAge = 1, turnAge = 1, turn: 'turnLeft' | 'turnRight' = 'turnLeft';

  return {
    update(dt: number, speed: number, jumpElapsed: number, yaw?: number, squatting = false, seat?: SeatedPose) {
      const step = Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, 0.1) : 0;
      speed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
      pace = THREE.MathUtils.damp(pace, speed, 17, step);
      const moving = THREE.MathUtils.smoothstep(pace, 0.04, 0.55);
      const running = THREE.MathUtils.smoothstep(pace, WALK_SPEED, RUN_SPEED);
      const sprinting = THREE.MathUtils.smoothstep(pace, RUN_SPEED, SPRINT_SPEED);
      // A full cycle travels the retargeted distance between two left contacts.
      // Use filtered travel speed to keep cadence smooth across short obstructions.
      const gaitDistance = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(captures.walk.distance, captures.run.distance, running),
        captures.sprint.distance, sprinting,
      );
      phase = (phase + step * pace / gaitDistance) % 1;
      for (const name of ['walk', 'run', 'sprint'] as const) actions[name].time = phase * captures[name].clip.duration;

      landing = jumpElapsed > 0 ? 0 : Math.min(LANDING_DURATION, landing + step);
      actions.jump.time = jumpElapsed > 0 ? jumpElapsed : JUMP_DURATION + landing;
      const jumpWeight = jumpElapsed > 0
        ? THREE.MathUtils.smoothstep(jumpElapsed, 0, 0.08)
        : 1 - THREE.MathUtils.smoothstep(landing, 0.04, LANDING_DURATION);

      const yawChange = yaw !== undefined && lastYaw !== undefined ? angle(yaw - lastYaw) : 0;
      lastYaw = yaw;
      if (jumpElapsed === 0 && step > 0 && Math.abs(yawChange) / step > 3.5 && speed > 0.55 && speed < RUN_SPEED) {
        const direction = yawChange > 0 ? 'turnLeft' : 'turnRight';
        if (turnAge > 0.42 || direction !== turn) {
          turn = direction;
          turnAge = 0;
        }
      }
      turnAge += step;
      if (jumpElapsed > 0 || speed > 1.2) stopAge = 1;
      if (jumpElapsed === 0 && previousSpeed >= 0.9 && speed < 0.9) stopAge = 0;
      stopAge += step;
      previousSpeed = speed;
      actions[turn].time = Math.min(captures[turn].clip.duration, turnAge * 1.85);
      actions.stop.time = Math.min(captures.stop.clip.duration, 0.22 + stopAge * 1.45);
      const turnWeight = 0.62 * THREE.MathUtils.smoothstep(turnAge, 0, 0.10) *
        (1 - THREE.MathUtils.smoothstep(turnAge, 0.23, 0.45)) * moving;
      const stopWeight = 0.68 * THREE.MathUtils.smoothstep(stopAge, 0, 0.065) *
        (1 - THREE.MathUtils.smoothstep(stopAge, 0.14, 0.36));
      let squatWeight = 0;
      if (squat) {
        const duration = squat.getClip().duration;
        squatTime = THREE.MathUtils.clamp(squatTime + step * (squatting && jumpElapsed === 0 ? 1 : -1.12), 0, duration);
        squat.time = squatTime;
        squatWeight = THREE.MathUtils.smoothstep(squatTime, 0, 0.19) * (1 - jumpWeight);
        squat.setEffectiveWeight(squatWeight);
      }
      const grounded = 1 - jumpWeight - squatWeight;
      const transition = Math.max(stopWeight, turnWeight);
      const gait = grounded * (1 - transition);
      const stopping = stopWeight >= turnWeight;
      idle.setEffectiveWeight(gait * (1 - moving));
      actions.walk.setEffectiveWeight(gait * moving * (1 - running));
      actions.run.setEffectiveWeight(gait * moving * running * (1 - sprinting));
      actions.sprint.setEffectiveWeight(gait * moving * running * sprinting);
      actions.jump.setEffectiveWeight(jumpWeight);
      actions.stop.setEffectiveWeight(stopping ? grounded * transition : 0);
      actions.turnLeft.setEffectiveWeight(!stopping && turn === 'turnLeft' ? grounded * transition : 0);
      actions.turnRight.setEffectiveWeight(!stopping && turn === 'turnRight' ? grounded * transition : 0);
      const currentSeat = seat?.motion && sitting.get(`${seat.kind}_${seat.motion}`);
      const seatWeight = currentSeat && seat ? seat.weight : 0;
      if (currentSeat && seat) {
        currentSeat.time = seat.motion === 'seatedIdle' ? seat.time % currentSeat.getClip().duration :
          Math.min(seat.time, currentSeat.getClip().duration);
      }
      for (const action of sitting.values()) action.setEffectiveWeight(action === currentSeat ? seatWeight : 0);
      if (seatWeight > 0) {
        for (const action of [idle, squat, ...Object.values(actions)]) {
          if (action) action.setEffectiveWeight(action.getEffectiveWeight() * (1 - seatWeight));
        }
      }
      mixer.update(step);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
    },
  };
}

