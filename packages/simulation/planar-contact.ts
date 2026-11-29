type Point = { x: number; z: number };

interface ContactMotion extends Point {
  velocityX: number;
  velocityZ: number;
  yawRate: number;
  inverseMass: number;
  inverseInertia: number;
}

export interface DrivingContactBody extends ContactMotion {
  restitution: number;
  applyImpulse(impulseX: number, impulseZ: number, pointX: number, pointZ: number, incomingNormalSpeed?: number): void;
}

/** Compute the normal and Coulomb-limited tangent impulse on the first body. */
export function contactImpulse(a: ContactMotion, b: ContactMotion | undefined, point: Point, normal: Point,
  restitution: number, friction: number) {
  const tx = -normal.z, tz = normal.x;
  const arx = point.x - a.x, arz = point.z - a.z;
  const brx = b ? point.x - b.x : 0, brz = b ? point.z - b.z : 0;
  const normalA = arz * normal.x - arx * normal.z;
  const normalB = brz * normal.x - brx * normal.z;
  const tangentA = arz * tx - arx * tz;
  const tangentB = brz * tx - brx * tz;
  const relativeX = a.velocityX + a.yawRate * arz - ((b?.velocityX ?? 0) + (b?.yawRate ?? 0) * brz);
  const relativeZ = a.velocityZ - a.yawRate * arx - ((b?.velocityZ ?? 0) - (b?.yawRate ?? 0) * brx);
  const incoming = -(relativeX * normal.x + relativeZ * normal.z);
  if (incoming <= 0) return null;

  const inverseMass = a.inverseMass + (b?.inverseMass ?? 0);
  const inverseInertiaA = a.inverseInertia, inverseInertiaB = b?.inverseInertia ?? 0;
  const bounce = incoming > 1.15 ? restitution : 0;
  const jn = incoming * (1 + bounce)
    / (inverseMass + normalA ** 2 * inverseInertiaA + normalB ** 2 * inverseInertiaB);
  const slide = relativeX * tx + relativeZ * tz
    + jn * (normalA * tangentA * inverseInertiaA + normalB * tangentB * inverseInertiaB);
  const tangentMass = inverseMass + tangentA ** 2 * inverseInertiaA + tangentB ** 2 * inverseInertiaB;
  const jt = Math.max(-jn * friction, Math.min(jn * friction, -slide / tangentMass));
  return { x: normal.x * jn + tx * jt, z: normal.z * jn + tz * jt, incoming };
}
