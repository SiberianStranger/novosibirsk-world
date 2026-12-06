import type { RailPassengerSave, RailRider } from './rail-boarding';

const object = (input: unknown): Record<string, unknown> | undefined => input !== null && typeof input === 'object' &&
  !Array.isArray(input) ? input as Record<string, unknown> : undefined;
const id = (input: unknown): input is string => typeof input === 'string' && /^[a-z0-9/_-]{1,120}$/i.test(input);
const number = (input: unknown, min: number, max: number): input is number => typeof input === 'number' &&
  Number.isFinite(input) && input >= min && input <= max;

export function readRailPassengerSave(input: unknown): RailPassengerSave | undefined {
  const value = object(input), fleet = object(value?.service);
  if (!fleet || fleet.version !== 1 || !number(fleet.time, 0, Number.MAX_SAFE_INTEGER) ||
      !number(fleet.carry, 0, .10) || !Array.isArray(fleet.trains) || fleet.trains.length > 64) return;
  const trains: RailPassengerSave['service']['trains'] = [];
  for (const source of fleet.trains) {
    const row = object(source), motion = object(row?.motion);
    if (!row || !motion || !id(row.id) || !id(row.routeId) || (row.blockId !== undefined && !id(row.blockId))) return;
    const { direction, s, previousS, speed, acceleration, stopIndex, nextIndex, dwell, doorsHeld, due, wait, active } = motion;
    if ((direction !== 1 && direction !== -1) || !number(s, 0, 2e6) || !number(previousS, 0, 2e6) ||
        !number(speed, 0, 100) || !number(acceleration, -2, 2) || !number(stopIndex, 0, 1e4) ||
        !number(nextIndex, -1, 1e4) || !number(dwell, 0, 90) || !number(doorsHeld, 0, 6) ||
        !number(due, 0, Number.MAX_SAFE_INTEGER) || !number(wait, 0, Number.MAX_SAFE_INTEGER) || typeof active !== 'boolean') return;
    trains.push({ id: row.id, routeId: row.routeId, blockId: row.blockId,
      motion: { direction, s, previousS, speed, acceleration, stopIndex, nextIndex, dwell, doorsHeld, due, wait, active } });
  }
  const service = { version: 1 as const, time: fleet.time, carry: fleet.carry, trains };
  if (value!.rider === undefined) return { service };
  const saved = object(value!.rider);
  if (!saved) return;
  const { runId, carId, x, z, yaw, seat, squatting } = saved;
  if (!id(runId) || !id(carId) || !trains.some(t => t.id === runId && t.motion.active) || !number(x, -4, 4) ||
      !number(z, -18, 18) || !number(yaw, -Math.PI, Math.PI) || typeof squatting !== 'boolean' || (seat !== undefined && !id(seat))) return;
  const rider: RailRider = { runId, carId, x, z, yaw, squatting, ...(seat ? { seat } : {}) };
  if (saved.transition !== undefined) {
    const t = object(saved.transition);
    if (!t || typeof t.alighting !== 'boolean' || !number(t.elapsed, 0, 5) || !Array.isArray(t.points) ||
        t.points.length < 2 || t.points.length > 9 || seat || squatting ||
        (t.doorId !== 'front-left' && t.doorId !== 'front-right' && t.doorId !== 'rear-left' && t.doorId !== 'rear-right')) return;
    const points = [];
    for (const point of t.points) {
      const p = object(point);
      if (!p || !number(p.x, -4, 4) || !number(p.y, -.5, 4) || !number(p.z, -18, 18)) return;
      points.push({ x: p.x, y: p.y, z: p.z });
    }
    rider.transition = { doorId: t.doorId, alighting: t.alighting, elapsed: t.elapsed, points };
  }
  if (saved.gangway !== undefined) {
    const link=object(saved.gangway);
    if (!link || !id(link.carId) || link.carId===carId || !number(link.progress,0,1) || seat || rider.transition) return;
    rider.gangway={carId:link.carId,progress:link.progress};
  }
  return { service, rider };
}
