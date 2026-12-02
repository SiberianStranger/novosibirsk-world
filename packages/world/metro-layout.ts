/** Passenger-space dimensions in metres. The origin and first gate retain the P3 save coordinate frame. */
export const metroLayout = {
  hallStart: 14,
  hallEnd: 114,
  platformWidth: 10,
  platformWalkHalfWidth: 4.75,
  passageWidth: 4.4,
  trackX: 6.48,
  railHeadBelowPlatform: 1.1,
  carLength: 18.86,
  carPitch: 19.21,
  carWidth: 2.70,
  carHeightAboveFloor: 2.72,
  carCount: 4,
  clearDoorWidth: 1.38,
  doorOffsets: [-7.05,-2.35,2.35,7.05],
  firstCarZ: 28.15,
  firstDoorZ: 25.8,
  cabinDoorOffset: 2.35,
  boardingX: 4.1,
  cabinWalkHalfWidth: .91,
  cabinWalkHalfLength: 8.55,
  leninCrown: 8.45,
  leninVaultLength: 80,
  krasnyCeiling: 5.45,
  transferStart: 66,
  transferEnd: 77.4,
  transferHalfWidth: 1.07,
} as const;

export const metroSeatTop = .575;
export const metroSeatSections = Array.from({ length: metroLayout.doorOffsets.length + 1 }, (_, i) => {
  const half = metroLayout.carLength / 2;
  const lo = i === 0 ? -half + .12 : metroLayout.doorOffsets[i - 1] + metroLayout.clearDoorWidth / 2;
  const hi = i === metroLayout.doorOffsets.length ? half - .12 : metroLayout.doorOffsets[i] - metroLayout.clearDoorWidth / 2;
  return { z: (lo + hi) / 2, span: hi - lo, length: hi - lo - .42 };
});

export const metroBenchPositions = [[43, 69, 94], [43, 94]] as const;

export type MetroTrackSide = -1 | 1;

// Station origins face inward from their opposite geographic vestibules.
// A train departs its origin along local -Z and arrives along local +Z.
export const metroTrackSide = (station: 0 | 1, origin: 0 | 1): MetroTrackSide => station === origin ? 1 : -1;
export const metroTrackZ = (z: number, side: MetroTrackSide) =>
  side === 1 ? z : metroLayout.hallStart + metroLayout.hallEnd - z;
export const metroCabinRotation = (side: MetroTrackSide) => side === 1 ? Math.PI : 0;
export const metroCabinCoordinate = (stationZ: number, side: MetroTrackSide) =>
  metroLayout.firstDoorZ - metroTrackZ(stationZ, side);
export const metroCabinPoint = (x: number, z: number, side: MetroTrackSide) =>
  ({ x: side * (metroLayout.trackX - x), z: metroTrackZ(metroLayout.firstDoorZ - z, side) });

/** Positive x runs toward decreasing z, negative x toward increasing z. */
export const metroDepartureEnd = (trackSide:number) => trackSide>0 ? -1 : 1;

/** Opposing services use the same headway, staggered by half an interval. */
export function metroPlatformPhase(clock:number,headway:number,track:MetroTrackSide){
  return ((clock-(track<0?headway/2:0))%headway+headway)%headway;
}


/** Stable departure visit. For a rider, elapsed is measured since doors closed. */
export const metroDepartureRun = (clock: number, headway: number, elapsed = 0) =>
  Math.floor((clock - elapsed + 1e-5) / headway);
