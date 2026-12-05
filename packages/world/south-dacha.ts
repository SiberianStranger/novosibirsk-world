import { insideSurface, type Building, type Point, type Surface } from './area';

const southPrivateHousing = new Set(['r4_4', 'r5_4', 'r5_5', 'r6_6']);

export function lowRiseSites({ id, surfaces }: { id: string; surfaces: readonly Surface[] }) {
  return surfaces.filter(surface => surface.kind === 'allotments' ||
    surface.kind === 'residential' && southPrivateHousing.has(id));
}

const smallBuildings = new Set(['detached', 'house', 'yes', 'residential']);
const wallColors = [[.66, .51, .36], [.78, .67, .50], [.54, .63, .45], [.56, .63, .73], [.66, .59, .46]];
const roofColors = [[.37, .43, .44], [.47, .28, .24], [.34, .40, .34], [.36, .36, .39]];

export function dachaProfile(house: Building, allotments: readonly Surface[]) {
  if (house.part || house.baseHeight > 0 || (house.levels ?? 1) > 2) return;
  const plotHouse = house.kind === 'allotment_house';
  if (!plotHouse && !smallBuildings.has(house.kind)) return;
  const points = house.rings[0].slice(0, -1);
  if (points.length < 3) return;
  let x = 0, z = 0, area = 0;
  for (const [index, point] of points.entries()) {
    const next = points[(index + 1) % points.length];
    x += point[0]; z += point[1];
    area += (point[0] - points[0][0]) * (next[1] - points[0][1]) -
      (point[1] - points[0][1]) * (next[0] - points[0][0]);
  }
  const size = Math.abs(area) / 2;
  if (size < 8 || size > (plotHouse ? 210 : 125)) return;
  x /= points.length; z /= points.length;
  if (!plotHouse && !allotments.some(plot =>
    (plot.kind === 'allotments' || house.kind === 'detached' && plot.kind === 'residential') &&
    insideSurface(x, z, plot))) return;
  // Known floor counts and explicit total heights take precedence over the generic eight-metre fallback.
  const identity = Array.from(house.id).reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
  const levels = house.levels ?? (house.heightSource === 'osm-height' && house.height >= 6.3 ? 2 : 1);
  const known = house.heightSource === 'osm-height';
  const ridge = known ? house.height : levels * 2.60 + Math.min(2.25, .86 + Math.sqrt(size) * .105);
  const rise = known ? Math.min(2.05, Math.max(.35, ridge - levels * 2.28)) : ridge - levels * 2.60;
  return { ridge, eave: ridge - rise, roof: roofColors[identity >>> 6 & 3], wall: wallColors[identity % wallColors.length],
    shape: points.length === 4 && house.rings.length === 1 ? 'gable' : 'flat' };
}

/** Plan coordinates of the four eaves and two ends of a rectangular ridge. */
export function dachaGable(ring: readonly Point[]) {
  const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const start = length(ring[0], ring[1]) + length(ring[2], ring[3]) <
    length(ring[1], ring[2]) + length(ring[3], ring[0]) ? 0 : 1;
  const corners = [0, 1, 2, 3].map(i => ring[(i + start) % 4]);
  const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return { corners, ridge: [midpoint(corners[0], corners[1]), midpoint(corners[2], corners[3])] };
}
