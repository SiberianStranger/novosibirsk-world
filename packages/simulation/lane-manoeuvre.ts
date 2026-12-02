import type { DrivePose, DrivingObstacle } from './driving';

export interface LaneShift {
  start: number;
  end: number;
  from: number;
  to: number;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function laneOffsetAt(shift: LaneShift, station: number) {
  const t = clamp((station - shift.start) / (shift.end - shift.start));
  const blend = t ** 3 * (10 + t * (-15 + 6 * t));
  return shift.from + (shift.to - shift.from) * blend;
}

export function shiftedLanePose(at: (station: number) => DrivePose, station: number, offsetAt: (station: number) => number) {
  const position = (d: number) => {
    const p = at(d), offset = offsetAt(d);
    return { x: p.x + offset * Math.cos(p.yaw), z: p.z - offset * Math.sin(p.yaw), yaw: p.yaw };
  };
  const pose = position(station);
  const a = position(station - .5), b = position(station + .5);
  return { ...pose, yaw: Math.hypot(b.x - a.x, b.z - a.z) > .01 ? Math.atan2(b.x - a.x, b.z - a.z) : pose.yaw };
}

export function laneSweep(at: (station: number) => DrivePose, start: number, end: number,
  footprint: (pose: DrivePose) => readonly DrivingObstacle[]) {
  const steps = Math.max(1, Math.ceil((end - start) / 3));
  return Array.from({ length: steps + 1 }, (_, step) => footprint(at(start + (end - start) * step / steps))).flat();
}

export function laneSweepBlocker(at: (station: number) => DrivePose, start: number, end: number,
  footprint: (pose: DrivePose) => readonly DrivingObstacle[], obstacles: readonly DrivingObstacle[],
  blocked: (x: number, z: number, radius: number) => boolean, pace: number) {
  const commitments = obstacles.flatMap(obstacle => obstacle.trafficSweep ?? []);
  const steps = Math.max(1, Math.ceil((end - start) / 2));
  for (let step = 0; step <= steps; step++) {
    const distance = (end - start) * step / steps, arrival = distance / pace;
    const discs = footprint(at(start + distance));
    for (const disc of discs) {
      if (blocked(disc.x, disc.z, disc.radius)) return 'terrain';
      if (commitments.some(reserved => (disc.x - reserved.x) ** 2 + (disc.z - reserved.z) ** 2 <
          (disc.radius + reserved.radius) ** 2)) return 'reservation';
      for (const obstacle of obstacles) {
        const vx = obstacle.trafficMotion?.x ?? obstacle.body?.velocityX ?? 0;
        const vz = obstacle.trafficMotion?.z ?? obstacle.body?.velocityZ ?? 0;
        // Check its current position as well as the rolling gap. A driver in
        // the target lane gets space to continue without having to brake hard.
        const relief = 0.24;
        const limit = (disc.radius + obstacle.radius + relief) ** 2;
        const early = Math.max(0, arrival - .6), late = arrival + .6;
        const dx = disc.x - obstacle.x, dz = disc.z - obstacle.z;
        const t = Math.max(early, Math.min(late, (dx * vx + dz * vz) / (vx * vx + vz * vz || 1)));
        if (dx ** 2 + dz ** 2 < limit || (dx - vx * t) ** 2 + (dz - vz * t) ** 2 < limit)
          return obstacle.trafficId ?? (obstacle.pedestrian ? 'pedestrian' : 'vehicle');
      }
    }
  }
}
