import type { Quaternion } from './rigid-world';

export const getUpDuration = 1.3;
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Bracing limbs fold under the hips before the motor extends into standing. */
export function getUpPose(age: number, prone: boolean) {
  const brace = smooth(age / .32);
  const extend = smooth((age - .52) / .78);
  const tuck = brace * (1 - extend);
  const reach = brace * (1 - smooth((age - .4) / .54));
  const elbows = prone ? -.95 : -1.17;
  return {
    torso: [.35 * tuck, 0, 0], head: [-.19 * tuck, 0, 0],
    armL: [-.89 * reach, 0, .27 * reach], armR: [-.89 * reach, 0, -.27 * reach],
    forearmL: [elbows * reach, 0, 0], forearmR: [elbows * reach, 0, 0],
    thighL: [-1.12 * tuck, 0, .10 * tuck], thighR: [-.82 * tuck, 0, -.10 * tuck],
    shinL: [1.52 * tuck, 0, 0], shinR: [1.29 * tuck, 0, 0],
    footL: [-.24 * tuck, 0, 0], footR: [-.20 * tuck, 0, 0],
  } as const;
}

export function crawlPose(age: number, confined = false) {
  const stride = Math.sin(age * 7.2);
  if (confined) return {
    ...getUpPose(.16,true),
    armL: [-.31 - .16 * stride,0,.10], armR: [-.31 + .16 * stride,0,-.10],
    forearmL: [-1.52 + .15 * stride,0,0], forearmR: [-1.52 - .15 * stride,0,0],
    thighL: [-.39 - .14 * stride,0,.035], thighR: [-.39 + .14 * stride,0,-.035],
    shinL: [.56 + .23 * stride,0,0], shinR: [.56 - .23 * stride,0,0],
  } as const;
  return {
    ...getUpPose(.16,true),
    armL: [-.65 - .32 * stride,0,.18], armR: [-.65 + .32 * stride,0,-.18],
    forearmL: [-.64 + .30 * stride,0,0], forearmR: [-.64 - .30 * stride,0,0],
    thighL: [-.40 - .20 * stride,0,.04], thighR: [-.40 + .20 * stride,0,-.04],
    shinL: [.48 + .37 * stride,0,0], shinR: [.48 - .37 * stride,0,0],
  } as const;
}

export function getUpRoot(age: number, yaw: number, prone: boolean, initialTilt: number, initialHeight: number) {
  const brace = smooth(age / .40);
  const stand = smooth((age - .38) / .92);
  const pitch = (initialTilt * (1 - brace) + (prone ? .70 : -.45) * brace) * (1 - stand);
  const half = pitch / 2, turn = yaw / 2;
  const rotation: Quaternion = {
    x: Math.cos(turn) * Math.sin(half), y: Math.sin(turn) * Math.cos(half),
    z: -Math.sin(turn) * Math.sin(half), w: Math.cos(turn) * Math.cos(half),
  };
  return { rotation, height: initialHeight + (.92 - initialHeight) * smooth((age - .17) / 1.13) };
}
