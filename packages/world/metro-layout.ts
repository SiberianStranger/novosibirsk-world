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

export const metroBenchPositions = [[43, 69, 94], [43, 94]] as const;

/** Looking toward either end from the island, approaching trains are on the
 * left and departing trains on the right. Positive x runs toward decreasing z. */
export const metroDepartureEnd = (trackSide:number) => trackSide>0 ? -1 : 1;
