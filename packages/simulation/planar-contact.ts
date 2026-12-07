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
  /** Translate along the ground if the receiving body has room. */
  translate?(x: number, z: number): boolean;
}

type ContactDisc = Point & { radius: number; body?: DrivingContactBody; pedestrian?: boolean };

class AttachedDisc {
  readonly radius: number;
  readonly body: DrivingContactBody;
  private readonly dx: number;
  private readonly dz: number;
  constructor(x: number, z: number, radius: number, body: DrivingContactBody, originX: number, originZ: number) {
    this.dx = x - originX;
    this.dz = z - originZ;
    this.radius = radius;
    this.body = body;
  }
  get x() { return this.body.x + this.dx; }
  get z() { return this.body.z + this.dz; }
}

/**
 * Keep a sampled footprint valid when another controller separates its body in the same tick.
 * Note: `x` and `z` are prototype getters on `AttachedDisc`; read them directly or tag properties
 * in place instead of object-spreading `{ ...disc }` (which only copies own enumerable properties).
 */
export function attachContactBody<T extends ContactDisc>(discs: readonly T[], body: DrivingContactBody): T[] {
  const originX = body.x, originZ = body.z;
  const out = new Array<T>(discs.length);
  for (let i = 0; i < discs.length; i++) {
    const disc = discs[i];
    const attached = new AttachedDisc(disc.x, disc.z, disc.radius, body, originX, originZ) as unknown as T;
    for (const key in disc) {
      if (key === 'x' || key === 'z' || key === 'radius' || key === 'body') continue;
      (attached as Record<string, unknown>)[key] = (disc as Record<string, unknown>)[key];
    }
    out[i] = attached;
  }
  return out;
}

/** A move may reduce an existing overlap, but may not create or deepen one. */
export function canAdvanceFootprint(from: readonly ContactDisc[], to: readonly ContactDisc[],
  obstacles: readonly ContactDisc[], ignoreBody?: DrivingContactBody) {
  const n = to.length;
  for (let j = 0; j < obstacles.length; j++) {
    const other = obstacles[j];
    if (ignoreBody && other.body === ignoreBody) continue;
    const x = other.x, z = other.z, or = other.radius;
    for (let index = 0; index < n; index++) {
      const disc = to[index];
      const reach = disc.radius + or;
      const dx = disc.x - x, dz = disc.z - z;
      const threshold = reach * reach;
      const distance = dx * dx + dz * dz;
      if (distance >= threshold) continue;
      const before = from[index];
      const bdx = before.x - x, bdz = before.z - z;
      const beforeSq = bdx * bdx + bdz * bdz;
      if (distance + 1e-8 < (threshold < beforeSq ? threshold : beforeSq)) return false;
    }
  }
  return true;
}

export function overlapContact(footprint: readonly ContactDisc[], obstacles: readonly ContactDisc[],
  ignoreBody?: DrivingContactBody, from?: readonly ContactDisc[], solidOnly = false) {
  let contact: { disc: ContactDisc; other: ContactDisc; normal: Point; depth: number; point: Point } | undefined;
  const n = footprint.length;
  for (let j = 0; j < obstacles.length; j++) {
    const other = obstacles[j];
    if ((ignoreBody && other.body === ignoreBody) || (solidOnly && other.pedestrian)) continue;
    const x = other.x, z = other.z, or = other.radius;
    for (let index = 0; index < n; index++) {
      const disc = footprint[index];
      const dx = disc.x - x, dz = disc.z - z, reach = disc.radius + or;
      const squared = dx * dx + dz * dz;
      if (squared >= reach * reach) continue;
      if (from) {
        const before = from[index];
        const bdx = before.x - x, bdz = before.z - z;
        if (squared + 1e-8 >= bdx * bdx + bdz * bdz) continue;
      }
      const distance = Math.sqrt(squared), depth = reach - distance;
      if (contact && depth <= contact.depth) continue;
      const normal = distance > 1e-8 ? { x: dx / distance, z: dz / distance } : { x: 1, z: 0 };
      contact = { disc, other, normal, depth, point: { x: disc.x - normal.x * disc.radius, z: disc.z - normal.z * disc.radius } };
    }
  }
  return contact;
}

export function separateFootprint(own: DrivingContactBody, footprint: () => readonly ContactDisc[],
  obstacles: readonly ContactDisc[]) {
  // Pedestrian capsules follow their own support and fall controller.
  const contact = overlapContact(footprint(), obstacles, own, undefined, true);
  if (!contact || contact.depth < 0.0004 || !own.translate || own.inverseMass <= 0) return;
  const dx = contact.normal.x * Math.min(0.10, contact.depth + 0.001);
  const dz = contact.normal.z * Math.min(0.10, contact.depth + 0.001);
  const other = contact.other.body;
  const otherMass = other?.translate ? other.inverseMass : 0;
  const share = own.inverseMass / (own.inverseMass + otherMass);
  const partnerShare = 1 - share;
  const moved = own.translate(dx * share, dz * share);
  if (other?.translate && partnerShare > 0) {
    const fraction = moved ? partnerShare : 1;
    const x = -dx * fraction, z = -dz * fraction;
    const before = obstacles.filter((disc) => disc.body === other);
    const after = before.map((disc) => ({ x: disc.x + x, z: disc.z + z, radius: disc.radius }));
    if (canAdvanceFootprint(before, after, obstacles, other) && canAdvanceFootprint(before, after, footprint()) &&
        other.translate(x, z)) return;
  }
  const remaining = moved ? partnerShare : 1;
  if (remaining > 0) own.translate(dx * remaining, dz * remaining);
}

type ContactPose = Point & { yaw: number };
export type VehicleRecoil = Pick<ContactMotion, 'velocityX' | 'velocityZ' | 'yawRate'>;
const angle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));

export function createVehicleContact<T extends ContactDisc>(pose: ContactPose, footprintAt: (pose: ContactPose) => T[],
  blocked: (x: number, z: number, radius: number) => boolean, mass: number, inertia: number, restitution: number) {
  const inverseMass = 1 / mass, inverseInertia = 1 / inertia;
  let obstacles: readonly ContactDisc[] = [];
  let driveX = 0, driveZ = 0, driveYaw = 0, recoilX = 0, recoilZ = 0, recoilYaw = 0, pendingImpact = 0;
  const body: DrivingContactBody = {
    get x() { return pose.x; },
    get z() { return pose.z; },
    get velocityX() { return driveX + recoilX; },
    get velocityZ() { return driveZ + recoilZ; },
    get yawRate() { return driveYaw + recoilYaw; },
    inverseMass, inverseInertia, restitution,
    translate(x, z) {
      const moved = { x: pose.x + x, z: pose.z + z, yaw: pose.yaw };
      if (!open(moved)) return false;
      Object.assign(pose, moved);
      return true;
    },
    applyImpulse(x, z, pointX, pointZ, incoming = 0) {
      recoilX += x * inverseMass;
      recoilZ += z * inverseMass;
      recoilYaw += ((pointZ - pose.z) * x - (pointX - pose.x) * z) * inverseInertia;
      pendingImpact = Math.max(pendingImpact, incoming);
    },
  };
  function open(candidate: ContactPose) {
    const footprint = footprintAt(candidate);
    return footprint.every(({ x, z, radius }) => !blocked(x, z, radius)) &&
      canAdvanceFootprint(footprintAt(pose), footprint, obstacles, body);
  }
  function reset(next: ContactPose) {
    Object.assign(pose, next);
    driveX = driveZ = driveYaw = recoilX = recoilZ = recoilYaw = pendingImpact = 0;
    obstacles = [];
  }
  function move(delta: ContactPose, dt: number, blockers: readonly ContactDisc[], route?: ContactPose, damping = 3.6) {
    obstacles = blockers;
    separateFootprint(body, () => footprintAt(pose), obstacles);
    if (route) {
      recoilX += (route.x - pose.x) * 5.4 * dt;
      recoilZ += (route.z - pose.z) * 5.4 * dt;
      recoilYaw += angle(route.yaw - pose.yaw) * 9.5 * dt;
    }
    const decay = Math.exp(-damping * dt);
    recoilX *= decay;
    recoilZ *= decay;
    recoilYaw *= decay;
    driveX = delta.x / dt;
    driveZ = delta.z / dt;
    driveYaw = delta.yaw / dt;
    const x = pose.x, z = pose.z, yaw = pose.yaw;
    const at = (fraction: number) => ({
      x: x + body.velocityX * dt * fraction, z: z + body.velocityZ * dt * fraction,
      yaw: angle(yaw + body.yawRate * dt * fraction),
    });
    const candidate = at(1);
    if (open(candidate)) {
      Object.assign(pose, candidate);
      return true;
    }

    let low = 0, high = 1;
    for (let i = 0; i < 8; i++) {
      const mid = (low + high) / 2;
      if (open(at(mid))) low = mid;
      else high = mid;
    }
    const hit = overlapContact(footprintAt(at(high)), obstacles, body, footprintAt(pose));
    Object.assign(pose, at(low));
    const impulse = hit && contactImpulse(body, hit.other.body, hit.point, hit.normal,
      Math.min(body.restitution, hit.other.body?.restitution ?? 0.16), 0.26);
    if (impulse && hit) {
      body.applyImpulse(impulse.x, impulse.z, hit.point.x, hit.point.z, impulse.incoming);
      hit.other.body?.applyImpulse(-impulse.x, -impulse.z, hit.point.x, hit.point.z, impulse.incoming);
      recoilX += driveX;
      recoilZ += driveZ;
      recoilYaw += driveYaw;
    } else if (!hit) {
      pendingImpact = Math.max(pendingImpact, Math.hypot(body.velocityX, body.velocityZ));
      recoilX = recoilZ = recoilYaw = 0;
    }
    driveX = driveZ = driveYaw = 0;
    return false;
  }
  return {
    body, move, reset,
    moving: () => Math.abs(recoilX) + Math.abs(recoilZ) + Math.abs(recoilYaw) > 0.0005,
    recoil: (): VehicleRecoil | undefined =>
      Math.abs(recoilX) + Math.abs(recoilZ) + Math.abs(recoilYaw) > 0.0005
        ? { velocityX: recoilX, velocityZ: recoilZ, yawRate: recoilYaw } : undefined,
    restoreMotion(speed: number, motion?: VehicleRecoil) {
      driveX = Math.sin(pose.yaw) * speed;
      driveZ = Math.cos(pose.yaw) * speed;
      driveYaw = pendingImpact = 0;
      recoilX = motion?.velocityX ?? 0;
      recoilZ = motion?.velocityZ ?? 0;
      recoilYaw = motion?.yawRate ?? 0;
    },
    obstacles: () => attachContactBody(footprintAt(pose), body),
    longitudinalRecoil: () => recoilX * Math.sin(pose.yaw) + recoilZ * Math.cos(pose.yaw),
    takeImpact: () => { const value = pendingImpact; pendingImpact = 0; return value; },
  };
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
