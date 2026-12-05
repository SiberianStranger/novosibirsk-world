import type { DrivePoint, DrivePose, DrivingObstacle } from './driving';
import { fromTrafficLocal, toTrafficLocal, type TrafficCarFrame } from './traffic-car-body';

export type SteeringSide = 'left' | 'right';
export type DriverExit = { points: [DrivePoint, DrivePoint, DrivePoint]; elapsed: number; yaw: number; reachYaw: number; reachArm: SteeringSide };

export const ambientSaveId = (index: number) => `ambient:${index}`;
export const ambientNativeId = (index: number) => `ambient/${index}`;
export function ambientIndex(id: string) {
  const match = /^ambient:(0|[1-9][0-9]{0,5})$/.exec(id);
  return match ? Number(match[1]) : undefined;
}
export const parkedSaveId = (index: number) => `parked:${index}`;
export const parkedNativeId = (index: number) => `parked/${index}`;
export function parkedIndex(id: string) {
  const match = /^parked:(0|[1-9][0-9]{0,5})$/.exec(id);
  return match ? Number(match[1]) : undefined;
}
export const boardingSpeed = .85;

export function driverSide(side: SteeringSide) { return side === 'left' ? 1 : -1; }

export function driverDoorReach(person: DrivePoint, car: DrivePose, side: SteeringSide,
  blocked: (x: number, z: number, radius: number) => boolean) {
  const local = toTrafficLocal(car, person.x, person.z);
  const x = driverSide(side) * local.x;
  if (x < 1.02 || x > 2.2 || Math.abs(local.z - 0.28) > 0.9) return false;
  const door = fromTrafficLocal(car, driverSide(side) * 1.02, 0.28);
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    if (blocked(person.x + (door.x - person.x) * t, person.z + (door.z - person.z) * t, 0.22)) return false;
  }
  return true;
}

export function canTakeTrafficCar(frame: TrafficCarFrame) {
  if (!frame.active || !frame.steeringSide || Math.abs(frame.speed) > 0.45) return false;
  const body = frame.physical;
  return !body || body.upright > 0.9 &&
    Math.hypot(body.velocity.x, body.velocity.z) <= 0.45 && Math.abs(body.spin.y) < 0.22 &&
    body.wheels.filter(wheel => wheel.planted).length >= 2;
}

export function planTrafficDriverExit(car: DrivePose, side: SteeringSide, actor: DrivePoint,
  blocked: (x: number, z: number, radius: number) => boolean,
  obstacles: readonly DrivingObstacle[]): DriverExit | undefined {
  const sign = driverSide(side);
  const seat = fromTrafficLocal(car, sign * 0.44, 0.28);
  for (const direction of [1, -1]) {
    const threshold = fromTrafficLocal(car, sign * 1.38, 0.28 + direction * 0.52);
    const landing = fromTrafficLocal(car, sign * 1.8, 0.28 + direction * 1.6);
    const points = [threshold, landing] as const;
    const clear = points.every((point, index) => {
      const from = index === 0 ? fromTrafficLocal(car, sign, 0.28) : threshold;
      for (let i = 1; i <= 5; i++) {
        const t = i / 5;
        const x = from.x + (point.x - from.x) * t, z = from.z + (point.z - from.z) * t;
        if (blocked(x, z, 0.26) || index === 1 && i === 5 && Math.hypot(x - actor.x, z - actor.z) < 0.56 ||
            obstacles.some(body => Math.hypot(x - body.x, z - body.z) < body.radius + 0.26)) return false;
      }
      return true;
    });
    if (clear) return { points: [seat, threshold, landing], elapsed: 0,
      yaw: Math.atan2(landing.x - threshold.x, landing.z - threshold.z),
      reachYaw: Math.atan2(seat.x - actor.x, seat.z - actor.z), reachArm: side === 'right' ? 'left' : 'right' };
  }
}

export const driverExitDuration = 1.28;
const reachEnd = 0.28, pullEnd = 0.78;

function progress(time: number, start: number, end: number) {
  return Math.max(0, Math.min(1, (time - start) / (end - start)));
}
const smooth = (t: number) => t * t * (3 - 2 * t);

export function presentDriverExit(exit: DriverExit) {
  const pulling = exit.elapsed < pullEnd;
  const phase = pulling ? progress(exit.elapsed, reachEnd, pullEnd) : progress(exit.elapsed, pullEnd, driverExitDuration);
  const t = smooth(phase);
  const [from, to] = pulling ? exit.points : exit.points.slice(1);
  const dx = to.x - from.x, dz = to.z - from.z;
  const reach = smooth(progress(exit.elapsed, 0, reachEnd)) * (1 - smooth(progress(exit.elapsed, pullEnd, 1.06)));
  const yank = pulling ? Math.sin(phase * Math.PI) : 0;
  return { x: from.x + dx * t, z: from.z + dz * t, yaw: Math.atan2(dx, dz),
    height: pulling ? (1 - t) * 0.31 : 0,
    speed: pulling || phase === 1 ? 0 : 1.38,
    reach, reachYaw: exit.reachYaw, reachArm: exit.reachArm, yank,
  };
}
