import type { Point } from '../../../packages/world/area';
import type { RegionalManifest } from '../../../packages/world/regional-world';
import type { SaveLocale } from '../../../packages/simulation/save';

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

export function regionalLocation(anchors: RegionalManifest['anchors'], [x, z]: Point, locale: SaveLocale, street = '') {
  // The city's district publications identify these Kalininsky corridors.
  // https://novo-sibirsk.ru/upload/iblock/50e/27_2_2019_.pdf#page=76
  const name = street.toLowerCase().replace(/^(улица|ул\.)\s+/u, '').replace(/\s+(улица|ул\.)$/u, '');
  if (x >= 0 && x < 13_000 && z > -15_000 && z < -1_000 &&
      ['богдана хмельницкого', 'объединения', '25 лет октября'].includes(name))
    return locale === 'ru' ? 'Калининский район' : 'Kalininsky District';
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
    if (gap <= 600 || best.id === 'novosibirsk-center' && gap <= 1400) return name;
    return locale === 'ru' ? `Окрестности · ${name}` : `Near ${name}`;
  }
  // The regional footprint reaches outside the federal subject in the southwest.
  return locale === 'ru' ? 'Приобье' : 'Ob River region';
}
