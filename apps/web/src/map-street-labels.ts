import { type Point, type Way } from '../../../packages/world/area';
import type { SaveLocale } from '../../../packages/simulation/save';

type Box = { point: Point; angle: number; halfWidth: number; halfHeight: number };
const latin = 'a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya'.split(' ');

const shortRoadTypes: Record<string, string> = {
  'улица': 'ул.', 'проспект': 'пр-т', 'переулок': 'пер.', 'бульвар': 'бул.', 'шоссе': 'ш.',
};
const shortTypes = new Set(Object.values(shortRoadTypes));
function shortName(name: string) {
  return name.split(' ').map((word) => shortRoadTypes[word.toLowerCase()] ?? word).join(' ');
}
export function localizedStreetName(name: string, locale: SaveLocale) {
  if (locale === 'ru') return name;
  const result = name.replace(/[а-яё]/giu, (letter) => {
    const lower = letter.toLowerCase();
    const replacement = latin[lower === 'ё' ? 6 : lower.charCodeAt(0) - 1072 + Number(lower > 'е')];
    return replacement === '_' ? '' : letter === lower ? replacement : replacement[0].toUpperCase() + replacement.slice(1);
  });
  return result;
}

function extents(box: Box, angle: number) {
  const relative = box.angle - angle;
  return Math.abs(Math.cos(relative)) * box.halfWidth + Math.abs(Math.sin(relative)) * box.halfHeight;
}
function overlaps(a: Box, b: Box) {
  const dx = b.point[0] - a.point[0], dy = b.point[1] - a.point[1];
  return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].every((angle) =>
    Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) < extents(a, angle) + extents(b, angle));
}

type StreetAnchor = { point: Point; angle: number };
export type StreetLabelPins = Map<string, Point>;
const anchorsByRoad = new WeakMap<Way, StreetAnchor[]>();

export function streetAnchors(road: Way): readonly StreetAnchor[] {
  const saved = anchorsByRoad.get(road);
  if (saved) return saved;
  const anchors: StreetAnchor[] = [];
  const points = road.points;
  const first = points[0], last = points.at(-1);
  // Orient both versions of a way the same way if the source reverses its vertices.
  const ordered = first && last && (first[0] > last[0] || first[0] === last[0] && first[1] > last[1])
    ? [...points].reverse() : points;
  const segments = ordered.slice(1).map((end, i) => {
    const begin = ordered[i];
    const dx = end[0] - begin[0], dz = end[1] - begin[1];
    return { begin, dx, dz, length: Math.hypot(dx, dz) };
  });
  const length = segments.reduce((sum, segment) => sum + segment.length, 0);
  if (length >= 6) {
    const setback = Math.max(31, road.width / 2 + 6);
    const count = Math.ceil(length / 42);
    const interval = length / count;
    let distance = interval / 2, start = 0;
    for (const segment of segments) {
      const { begin, dx, dz, length: span } = segment;
      let angle = Math.atan2(dz, dx);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      while (span > 0 && distance < start + span && distance < length) {
        const t = (distance - start) / span;
        // The lettering has one world-space position on the side of the road.
        anchors.push({ point: [begin[0] + dx * t - Math.sin(angle) * setback,
          begin[1] + dz * t + Math.cos(angle) * setback], angle });
        distance += interval;
      }
      start += span;
    }
  }
  anchorsByRoad.set(road, anchors);
  return anchors;
}

export function paintStreetLabels(context: CanvasRenderingContext2D, roads: readonly Way[], project: (point: Point) => Point,
  player: Point, markers: readonly Point[], width: number, height: number, _scale: number, locale: SaveLocale, pins?: StreetLabelPins) {
  const obstacles: Box[] = [
    { point: player, angle: 0, halfWidth: 9, halfHeight: 10 },
    { point: [width - 18, 14], angle: 0, halfWidth: 15, halfHeight: 9 },
    ...markers.map((point) => ({ point, angle: 0, halfWidth: 7, halfHeight: 7 })),
  ];
  const fontSize = width >= 400 ? 12 : 13;
  context.font = `600 ${fontSize}px sans-serif`;
  const widths = new Map<string, number>();
  const candidates: (Box & { key: string; name: string; road: Way; worldPoint: Point; textWidth: number })[] = [];
  for (const road of roads) {
    if (!road.name) continue;
    const short = shortName(road.name.trim().replace(/\s+/g, ' '));
    const words = short.toLowerCase().split(' ');
    const kind = words.findIndex(word => shortTypes.has(word));
    if (kind >= 0) words.push(...words.splice(kind, 1));
    const key = words.join(' ');
    const name = localizedStreetName(short, locale);
    let textWidth = widths.get(name);
    if (textWidth === undefined) {
      const measured = context.measureText(name)?.width;
      if (!Number.isFinite(measured) || measured <= 0) continue;
      textWidth = Math.min(width * 0.48, measured);
      widths.set(name, textWidth);
    }
    for (const anchor of streetAnchors(road)) {
      const point = project(anchor.point);
      const along = project([anchor.point[0]+Math.cos(anchor.angle),anchor.point[1]+Math.sin(anchor.angle)]);
      let angle = Math.atan2(along[1]-point[1],along[0]-point[0]);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      const candidate = { point, angle, halfWidth: textWidth / 2 + 3,
        halfHeight: fontSize / 2 + 1, key, name, road, worldPoint: anchor.point, textWidth };
      const x = extents(candidate, 0) + 2, y = extents(candidate, Math.PI / 2) + 2;
      if (point[0] >= x && point[0] <= width - x && point[1] >= y && point[1] <= height - y)
        candidates.push(candidate);
    }
  }
  // Priority is independent of the camera position, including ties between fragments of a street.
  candidates.sort((a, b) => b.road.width - a.road.width || a.road.id.localeCompare(b.road.id)
    || a.worldPoint[0] - b.worldPoint[0] || a.worldPoint[1] - b.worldPoint[1]);
  const reserved = new Set<string>();
  for (const [key,pin] of pins ?? []) {
    const [x,y] = project(pin);
    if (x < 0 || x > width || y < 0 || y > height) pins?.delete(key);
  }
  for (const candidate of candidates) {
    const { point, angle, name, key, worldPoint } = candidate;
    if (reserved.has(key)) continue;
    const previous = pins?.get(key);
    if (previous && Math.hypot(previous[0]-worldPoint[0],previous[1]-worldPoint[1]) > .01) continue;
    reserved.add(key);
    pins?.set(key,worldPoint);
    if (obstacles.some((box) => overlaps(candidate, box))) continue;
    context.save();
    context.translate(...point);
    context.rotate(angle);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineWidth = 3;
    context.strokeStyle = '#29332e';
    context.fillStyle = '#f0edda';
    context.strokeText(name, 0, 0, candidate.textWidth);
    context.fillText(name, 0, 0, candidate.textWidth);
    context.restore();
    obstacles.push(candidate);
  }
}
