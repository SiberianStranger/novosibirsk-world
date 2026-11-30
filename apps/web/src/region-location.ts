import type { Point } from '../../../packages/world/area';
import type { RegionalManifest } from '../../../packages/world/regional-world';
import type { SaveLocale } from '../../../packages/simulation/save';
import geography from './novosibirsk-districts.json';

type Boundary = typeof geography.city;
type Membership = 'outside' | 'inside' | 'border';

// Coordinates are stored to the nearest metre. Treat a metre on either
// side of an edge as an uncertain boundary, including shared district edges.
const BORDER_METRES = 1;

function membership(boundary: Boundary, x: number, z: number): Membership {
  const [xMin, zMin, xMax, zMax] = boundary.bounds;
  if (x < xMin - BORDER_METRES || x > xMax + BORDER_METRES ||
      z < zMin - BORDER_METRES || z > zMax + BORDER_METRES) return 'outside';

  let inside = false;
  for (const polygon of boundary.polygons) {
    let insidePolygon = false;
    for (const ring of polygon) {
      let insideRing = false;
      for (let current = 0, previous = ring.length - 2; current < ring.length; previous = current, current += 2) {
        const ax = ring[previous], az = ring[previous + 1];
        const bx = ring[current], bz = ring[current + 1];
        const dx = bx - ax, dz = bz - az;
        if (Math.min(ax, bx) - BORDER_METRES <= x && x <= Math.max(ax, bx) + BORDER_METRES &&
            Math.min(az, bz) - BORDER_METRES <= z && z <= Math.max(az, bz) + BORDER_METRES) {
          const lengthSquared = dx * dx + dz * dz;
          const t = lengthSquared ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / lengthSquared)) : 0;
          const offsetX = x - ax - t * dx, offsetZ = z - az - t * dz;
          if (offsetX * offsetX + offsetZ * offsetZ <= BORDER_METRES * BORDER_METRES) return 'border';
        }
        if ((az > z) !== (bz > z) && x < ax + (z - az) * dx / dz) insideRing = !insideRing;
      }
      if (insideRing) insidePolygon = !insidePolygon;
    }
    if (insidePolygon) inside = true;
  }
  return inside ? 'inside' : 'outside';
}

function cityLocation(x: number, z: number, locale: SaveLocale): string | undefined {
  const city = locale === 'ru' ? 'Новосибирск' : 'Novosibirsk';
  let district: string | undefined;
  for (const boundary of geography.districts) {
    const position = membership(boundary, x, z);
    if (position === 'border') return city;
    if (position === 'inside') {
      if (district) return city;
      district = boundary.name[locale];
    }
  }
  if (district && membership(geography.akademgorodok, x, z) === 'inside') {
    const locality = locale === 'ru' ? 'Академгородок' : 'Akademgorodok';
    return locality + ', ' + district;
  }
  return district ?? (membership(geography.city, x, z) !== 'outside' ? city : undefined);
}

const russianAnchors: Readonly<Partial<Record<string, string>>> = {
  'novosibirsk-center': 'Центр Новосибирска',
  zaeltsovsky: 'Заельцовский парк',
  'left-bank': 'Площадь Маркса',
  ob: 'Обь',
  tolmachevo: 'Аэропорт Толмачёво',
  'bypass-west': 'Северный объезд у Прокудского',
  'bypass-ob': 'Мост Северного объезда через Обь',
  'bypass-east': 'Северный объезд у Сокура',
  pashino: 'Пашино',
  kolyvan: 'Колывань',
  bugrinsky: 'Бугринский мост',
  krasnoobsk: 'Краснообск и ВАСХНИЛ',
  pervomaisky: 'Первомайский район',
  'hydroelectric-dam': 'Новосибирская ГЭС',
  seyatel: 'Сеятель',
  akademgorodok: 'Академгородок',
  koltsovo: 'Кольцово',
  berdsk: 'Бердск',
  'berdsk-bay': 'Бердский залив',
  ordynskoye: 'Ордынское',
  'kamen-na-obi': 'Камень-на-Оби',
};

export function regionalLocation(anchors: RegionalManifest['anchors'], [x, z]: Point, locale: SaveLocale, _street = '') {
  const city = cityLocation(x, z, locale);
  if (city) return city;
  let best: RegionalManifest['anchors'][number] | undefined;
  let gap = Infinity;
  for (const anchor of anchors) {
    const distance = Math.hypot(x - anchor.position[0], z - anchor.position[1]);
    if (distance < gap) {
      best = anchor;
      gap = distance;
    }
  }
  if (best && gap <= 2000) {
    const name = locale === 'ru' ? best.ru ?? russianAnchors[best.id] ?? best.name : best.name;
    if (gap <= 600) return name;
    return locale === 'ru' ? `Окрестности · ${name}` : `Near ${name}`;
  }
  // The regional footprint reaches outside the federal subject in the southwest.
  return locale === 'ru' ? 'Приобье' : 'Ob River region';
}
