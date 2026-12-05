import { metroBenchPositions, metroLayout, metroSeatSections, metroSeatTop } from '../world/metro-layout';
import { urbanBus } from './bus-driving';
import { angle } from './walk';
import { dzerzhinskyBenchZ, type MetroStationKind } from '../world/metro-dzerzhinskaya';

export type SeatKind = 'street' | 'station' | 'bus' | 'metro' | 'tram';
type Pose = { x: number; z: number; yaw: number };
export interface Seat extends Pose {
  kind: SeatKind;
  approach: Pose;
  height: number;
  floor?: number;
}
export type SeatMotion = 'sitDown' | 'seatedIdle' | 'standUp';
export interface SeatedPose extends Pose {
  kind: SeatKind;
  motion?: SeatMotion;
  time: number;
  weight: number;
  floor?: number;
  speed: number;
}

export const busFloor = urbanBus.floorHeight;
export const busPassengerDoorWidth = urbanBus.doorWidth;
export const busSeatRows = [-4.26, -3.13, -2.04, 1.19, 2.27, 3.5] as const;
export const busSeatX = .89;
export const busDriverSeatSide = 1;
export const hasBusPassengerSeat = (side: number, z: number) => side !== busDriverSeatSide || z < 3.5;
export const busSeatHeight = (z: number) =>
  Math.abs(Math.abs(z) - urbanBus.wheelbase / 2) < .75 ? 1.22 : 1.03;

function seat(kind: SeatKind, x: number, z: number, yaw: number, height: number, room: number): Seat {
  const approach = { x: x + Math.sin(yaw) * room, z: z + Math.cos(yaw) * room, yaw };
  return { kind, x, z, yaw, height, approach };
}

/** x and z identify the position of the planted feet, in the scene's coordinates. */
export function streetBenchSeats(x: number, z: number, yaw: number, floor = 0): Seat[] {
  return [-.41, .41].map(offset => {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    return { ...seat('street', x + c * offset + s * .44, z - s * offset + c * .44, yaw, .4775, .06), floor };
  });
}

const benchSeats = (positions:readonly number[]) => positions.flatMap(z => [-1, 1].flatMap(side =>
  [-.26, .26].map(offset => seat('station', side * 1.32, z + offset, side * Math.PI / 2, .59, .02))));
export const stationSeats = metroBenchPositions.map(benchSeats);
const dzerzhinskySeats = {
  sibirskaya:benchSeats(dzerzhinskyBenchZ.sibirskaya),
  garina:dzerzhinskyBenchZ.garina.flatMap(z=>[-1,1].flatMap(side=>
    [-.23,.23].map(offset=>seat('station',side*1.53,z+offset,-side*Math.PI/2,.52,.06)))),
};
export const metroStationSeats = (kind:MetroStationKind) => kind==='lenin'?stationSeats[0]:
  kind==='krasny'?stationSeats[1]:dzerzhinskySeats[kind];

export const metroSeats = Array.from({ length: metroLayout.carCount }, (_, index) => {
  const carCenter = -metroLayout.cabinDoorOffset - index * metroLayout.carPitch;
  return metroSeatSections.flatMap(({ z, length }) => {
    if (length < .5) return [];
    const count = Math.floor(length / .58);
    return [-1, 1].flatMap(side => Array.from({ length: count }, (_, position) =>
      seat('metro', side * .402, carCenter - z + (position + .5 - count / 2) * .58, -side * Math.PI / 2, metroSeatTop, .10)));
  });
}).flat();

export const busSeats = [-1, 1].flatMap(side => busSeatRows.flatMap(z => {
  if (!hasBusPassengerSeat(side, z)) return [];
  // Seats above wheel housings need a separate raised foot support.
  if (busSeatHeight(z) > 1.03 || z < -3.6 || z > 2.9) return [];
  const door = side < 0 ? urbanBus.passengerDoor : urbanBus.driverDoor;
  const width = side < 0 ? busPassengerDoorWidth : .82;
  if (Math.abs(z - door) < .48 + width / 2) return [];
  return [{ ...seat('bus', side * busSeatX, z + .50, 0, 1.0825 - busFloor, 0),
    approach: { x: side * .44, z: z + .50, yaw: 0 } }];
}));

export function nearbySeat(seats: readonly Seat[], pose: Pose, blocked: (x: number, z: number) => boolean) {
  let best = .73;
  let nearest: Seat | undefined;
  for (const place of seats) {
    const dx = pose.x - place.approach.x;
    const dz = pose.z - place.approach.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= best) continue;
    const front = (pose.x - place.x) * Math.sin(place.yaw) + (pose.z - place.z) * Math.cos(place.yaw);
    if (front < -.075 || blocked(place.approach.x, place.approach.z)) continue;
    if ([.25, .5, .75].some(t => blocked(pose.x - t * dx, pose.z - t * dz))) continue;
    best = distance;
    nearest = place;
  }
  return nearest;
}

export const seatMotionDuration: Record<SeatMotion, number> = { sitDown: 1.55, seatedIdle: 3.2, standUp: 1.23 };
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function createSeating() {
  let active: { place: Seat; start: Pose; context: string; phase: 'approach' | SeatMotion | 'leave'; time: number } | undefined;
  let requestedRise = false;

  function clear() {
    active = undefined;
    requestedRise = false;
  }

  return {
    clear,
    get occupied() { return active !== undefined; },
    get seatAnchor() { return active?.place; },
    get releasePose() { return active?.place.kind === 'street' ? active.start : undefined; },
    requestRise() {
      if (active?.phase === 'seatedIdle') requestedRise = true;
    },
    get hint() { return active && active.phase !== 'standUp' && active.phase !== 'leave'; },
    toggle(place: Seat | undefined, start: Pose, context: string) {
      if (active) {
        if (active.phase !== 'standUp' && active.phase !== 'leave') requestedRise = true;
      } else if (place) {
        active = { place, start: { ...start }, context, phase: 'approach', time: 0 };
      }
    },
    step(dt: number, context: string, interrupted = false, standingPose?: Pose) {
      if (!active) return;
      if (active.context !== context || interrupted) return clear();
      active.time += dt;
      switch (active.phase) {
        case 'approach':
          if (active.time >= .58) { active.phase = 'sitDown'; active.time -= .58; }
          break;
        case 'sitDown':
          if (active.time >= seatMotionDuration.sitDown) { active.phase = 'seatedIdle'; active.time = 0; }
          break;
        case 'seatedIdle':
          if (requestedRise) { active.phase = 'standUp'; active.time = 0; }
          break;
        case 'standUp':
          if (active.time >= seatMotionDuration.standUp) {
            active.phase = 'leave';
            active.time = 0;
            if (standingPose) active.start = { ...standingPose };
          }
          break;
        case 'leave':
          if (active.time >= .48) clear();
          break;
      }
    },
    pose(): SeatedPose | undefined {
      if (!active) return;
      const { place, start, phase, time } = active;
      const end = { x: place.x, z: place.z, yaw: place.yaw, kind: place.kind, floor: place.floor, speed: 0, time, weight: 1 };
      if (phase === 'approach' || phase === 'leave') {
        const entering = phase === 'approach';
        const t = time / (entering ? .58 : .48);
        const from = entering ? start : place, to = entering ? place : start;
        const blend = smooth(t);
        const speed = Math.hypot(to.x - from.x, to.z - from.z) * 6 * t * (1 - t) / (entering ? .58 : .48);
        return { ...end, x: lerp(from.x, to.x, blend), z: lerp(from.z, to.z, blend),
          yaw: from.yaw + angle(to.yaw - from.yaw) * blend, speed };
      }
      return { ...end, motion: phase, weight: phase === 'sitDown' ? smooth(Math.min(1, time / .18))
        : phase === 'standUp' ? smooth(Math.min(1, (seatMotionDuration.standUp - time) / .17)) : 1 };
    },
  };
}

/** Match the camera to the descending head while preserving player-controlled orbit. */
export function seatedCameraDepth(seat: SeatedPose | undefined) {
  if (seat?.motion === 'seatedIdle') return 1;
  if (seat?.motion === 'sitDown') return smooth(Math.min(1, seat.time / seatMotionDuration.sitDown));
  if (seat?.motion === 'standUp') return smooth(Math.max(0, 1 - seat.time / seatMotionDuration.standUp));
  return 0;
}
