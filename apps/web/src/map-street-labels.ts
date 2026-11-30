import { segmentDistance, type Point, type Way } from '../../../packages/world/area';
import type { SaveLocale } from '../../../packages/simulation/save';

type Box = { point: Point; angle: number; halfWidth: number; halfHeight: number };
const latin = 'a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya'.split(' ');
const transliterated = new Map<string, string>();
const shortRoadTypes: Record<string, string> = {
  'улица': 'ул.', 'проспект': 'пр-т', 'переулок': 'пер.', 'бульвар': 'бул.', 'шоссе': 'ш.',
};
function shortName(name: string) {
  return name.split(' ').map((word) => shortRoadTypes[word.toLowerCase()] ?? word).join(' ');
}
function localized(name: string, locale: SaveLocale) {
  if (locale === 'ru') return name;
  const cached = transliterated.get(name);
  if (cached !== undefined) return cached;
  const result = name.replace(/[а-яё]/giu, (letter) => {
    const lower = letter.toLowerCase();
    const replacement = latin[lower === 'ё' ? 6 : lower.charCodeAt(0) - 1072 + Number(lower > 'е')];
    return replacement === '_' ? '' : letter === lower ? replacement : replacement[0].toUpperCase() + replacement.slice(1);
  });
  transliterated.set(name, result);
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

export function paintStreetLabels(context: CanvasRenderingContext2D, roads: readonly Way[], project: (point: Point) => Point,
  player: Point, markers: readonly Point[], width: number, height: number, scale: number, locale: SaveLocale) {
  const obstacles: Box[] = [
    { point: player, angle: 0, halfWidth: 13, halfHeight: 14 },
    { point: [width - 18, 14], angle: 0, halfWidth: 15, halfHeight: 9 },
    ...markers.map((point) => ({ point, angle: 0, halfWidth: 8, halfHeight: 8 })),
  ];
  const fontSize = scale >= 1.65 ? 15 : 14;
  context.font = `600 ${fontSize}px sans-serif`;
  const names = new Map<string, number>();
  const candidates: (Box & { name: string; roadName: string; score: number; textWidth: number })[] = [];
  for (const road of roads) {
    if (!road.name) continue;
    const roadName = road.name;
    for (const display of new Set([roadName, shortName(roadName)])) {
      const name = localized(display, locale);
      let textWidth = names.get(name);
      if (textWidth === undefined) {
        textWidth = context.measureText(name)?.width;
        if (!Number.isFinite(textWidth)) continue;
        names.set(name, textWidth);
      }
      const halfHeight = fontSize / 2 + 2;
      for (let i = 1; i < road.points.length; i++) {
        const a = project(road.points[i - 1]), b = project(road.points[i]);
        const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
        let angle = Math.atan2(dy, dx);
        if (angle > Math.PI / 2) angle -= Math.PI;
        if (angle < -Math.PI / 2) angle += Math.PI;
        const clearance = Math.max(0, segmentDistance(player[0], player[1], a, b) - road.width * scale / 2);
        for (const displayedWidth of [textWidth, textWidth * 0.8]) {
          const halfWidth = displayedWidth / 2 + 4;
          const inset = halfWidth / length;
          if (inset > 0.5) continue;
          const px = extents({ point: a, angle, halfWidth, halfHeight }, 0) + 3;
          const py = extents({ point: a, angle, halfWidth, halfHeight }, Math.PI / 2) + 3;
          // A long segment can enter from outside the map. Limit candidate centers to the visible part.
          let min = inset, max = 1 - inset;
          for (const [start, delta, padding, size] of [[a[0], dx, px, width], [a[1], dy, py, height]]) {
            if (delta === 0) {
              if (start < padding || start > size - padding) max = -1;
            } else {
              const entry = (padding - start) / delta, exit = (size - padding - start) / delta;
              min = Math.max(min, Math.min(entry, exit));
              max = Math.min(max, Math.max(entry, exit));
            }
          }
          if (min > max) continue;
          for (const pos of [0.5, 0, 1]) {
            const along = min + (max - min) * pos;
            const point: Point = [a[0] + dx * along, a[1] + dy * along];
            candidates.push({ point, angle, halfWidth, halfHeight, name, roadName, textWidth: displayedWidth,
              score: clearance + Math.hypot(point[0] - player[0], point[1] - player[1]) * 0.12 +
                (display === roadName ? 0 : 6) + (displayedWidth === textWidth ? 0 : 11) });
          }
        }
      }
    }
  }
  const placed = new Set<string>();
  for (const candidate of candidates.sort((a, b) => a.score - b.score)) {
    if (placed.has(candidate.roadName) || obstacles.some((box) => overlaps(candidate, box))) continue;
    const { point, angle, name } = candidate;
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
    placed.add(candidate.roadName);
    obstacles.push(candidate);
    if (placed.size === 4) break;
  }
}
