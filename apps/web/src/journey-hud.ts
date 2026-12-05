import type { SaveLocale } from '../../../packages/simulation/save';
import { allMetroLines, type MetroPortal, type PassengerNetwork, type PassengerPresentation } from '../../../packages/simulation/passenger';
import type { Point } from '../../../packages/world/area';
import type { MapMarker } from './atlas';
import { strings } from './strings';

const englishEntrances: Record<string, string> = {
  'lenin-2': 'Theatre Square',
  'lenin-1-bank': 'Bank of Russia (bank side)',
  'lenin-1-west': 'Bank of Russia (west side)',
  'lenin-3': 'Local History Museum',
  'lenin-4': 'City Hall',
  'krasny-6': '66 Krasny Prospekt',
  'sibirskaya-1': 'Michurina Street, north of Gogol Street',
  'sibirskaya-2': 'Central Market, south of Gogol Street',
  'garina-1': 'Chelyuskintsev Street and station square',
  'garina-2': 'Vokzalnaya Magistral and Novosibirsk Hotel',
  'garina-3': 'Suburban railway terminal and ticket offices',
  'garina-4': 'Novosibirsk-Glavny railway station, Lenin and Shamshurina streets',
};

export function transitStopName(name: string, locale: SaveLocale) {
  const names: Readonly<Partial<Record<string, string>>> = strings[locale].transitStops;
  if(locale==='en'&&name==='Сибирская')return 'Sibirskaya';
  if(locale==='en'&&name==='Площадь Гарина-Михайловского')return 'Ploshchad Garina-Mikhaylovskogo';
  return names[name] ?? name;
}

function entranceName(portal: MetroPortal, locale: SaveLocale, exiting = false) {
  if (locale === 'en') return `${exiting ? 'Exit' : 'Entrance'} ${portal.number} · ${englishEntrances[portal.id] ?? portal.label}`;
  const side = portal.id === 'lenin-1-west' ? ' (западная сторона)' : portal.id === 'lenin-1-bank' ? ' (со стороны банка)' : '';
  return `${exiting ? 'Выход' : 'Вход'} № ${portal.number} · ${portal.label}${side}`;
}

export function metroEntrances(network: PassengerNetwork, locale: SaveLocale): MapMarker[] {
  return allMetroLines(network).flatMap(line=>line.stops).flatMap((stop) => (stop.portals ?? []).map((portal) => ({
    id: 'metro-' + portal.id, point: portal.position,
    label: `${transitStopName(stop.label, locale)} · ${entranceName(portal, locale)}`,
  })));
}

const copy = {
  ru: {
    here: 'Сейчас', next: 'Следующая', arriving: 'До прибытия', remaining: 'Осталось',
    busEta: 'До прибытия по расписанию', arrival: 'Прибыли', departure: 'Отправление',
    moving: 'В пути', approaching: 'Подъезжаем', waiting: 'Ожидание поезда', boarding: 'Посадка', passage: 'Переход',
    metroDoor: 'Для выхода подойдите к ближайшей открытой двери.',
    busDoor: 'Для выхода подойдите к открытой двери в середине салона.',
    exitOrBoard: 'К выходам на улицу ведёт переход от платформы.',
  },
  en: {
    here: 'Now at', next: 'Next stop', arriving: 'Arrival in', remaining: 'Remaining',
    busEta: 'Scheduled arrival in', arrival: 'Arrived', departure: 'Departing',
    moving: 'En route', approaching: 'Approaching', waiting: 'Waiting for the train', boarding: 'Boarding', passage: 'Passage',
    metroDoor: 'Walk to the nearest open door to get off.',
    busDoor: 'Walk to the open door in the middle of the bus to get off.',
    exitOrBoard: 'Follow the passage from the platform to the street exits.',
  },
};

function duration(seconds: number, locale: SaveLocale) {
  const rounded = Math.ceil(Math.max(0, seconds));
  if (rounded < 60) return `${rounded} ${strings[locale].second}`;
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
}

export function journeyHud(passenger: PassengerPresentation, network: PassengerNetwork, locale: SaveLocale, streetPose: Point) {
  const { state, scene, metroJourney, ambientJourney, action, doorsOpen } = passenger;
  const busAtCurb = scene === 'street' && (action === 'board' || action === 'wait');
  if (scene === 'street' && !metroJourney?.portal && action !== 'enter-metro' && !busAtCurb) return null;
  const l = strings[locale], c = copy[locale];
  const station = (value: string) => transitStopName(value, locale);
  const route = scene === 'bus' || busAtCurb ? `${locale === 'ru' ? 'Автобус' : 'Bus'} ${passenger.route}`
    : locale === 'en' ? ({'Ленинская линия':'Leninskaya Line','Дзержинская линия':'Dzerzhinskaya Line'}[passenger.route]??passenger.route) : passenger.route;
  const lines = { route, stops: '', status: '', direction: '' };
  if (busAtCurb) {
    const [start, target] = network.bus.stops;
    lines.stops = `${c.here} ${station(ambientJourney?.start ?? start.label)} · ${c.next} ${station(ambientJourney?.target ?? target.label)}`;
    lines.status = action === 'board' ? `${c.boarding} · ${l.doorsOpen}`
      : `${l.passengerActions.wait} ${duration(passenger.waitSeconds, locale)}`;
    return lines;
  }
  const [x, z] = scene === 'street' ? streetPose : [state.x, state.z];
  const gap = (portal: MetroPortal) => {
    const point = scene === 'street' ? portal.position : portal.corridor[0];
    return Math.hypot(x - point[0], z - point[1]);
  };
  const portal = allMetroLines(network).flatMap(line=>line.stops).flatMap((stop) => stop.portals ?? [])
    .filter(({ label }) => label === metroJourney?.portal)
    .sort((a, b) => gap(a) - gap(b))[0];
  if (scene === 'street') {
    lines.stops = station(passenger.stop);
    lines.direction = portal ? entranceName(portal, locale) : l.passengerActions['enter-metro'];
    return lines;
  }
  if (metroJourney) {
    if (state.metroTransfer) {
      lines.status=c.passage;
      lines.stops=locale==='ru'?'Красный проспект ↔ Сибирская':'Krasny Prospekt ↔ Sibirskaya';
      lines.direction=state.metroTransfer==='vestibule'?(locale==='ru'?'Общий вестибюль':'Shared vestibule'):'';
      return lines;
    }
    const { phase, current, next, remainingSeconds, remainingMeters } = metroJourney;
    const moving = phase === 'departing' || phase === 'en-route' || phase === 'approaching';
    const now = current ? `${c.here} ${station(current)}` : '';
    const nextStop = next ? `${c.next} ${station(next)}` : '';
    lines.stops = [now, nextStop].filter(Boolean).join(' · ');
    const stages = { waiting: c.waiting, boarding: c.boarding, departing: c.departure,
      'en-route': c.moving, approaching: c.approaching, arrived: c.arrival };
    lines.status = [state.zone === 'passage' ? c.passage : stages[phase],
      scene === 'metro' || scene === 'station' && state.zone === 'platform' ? doorsOpen ? l.doorsOpen : l.doorsClosed : '',
      moving ? `${c.arriving} ${duration(remainingSeconds, locale)} · ${c.remaining} ${Math.ceil(remainingMeters)} ${l.m}`
        : passenger.waitSeconds > 0 ? `${l.passengerActions.wait} ${duration(passenger.waitSeconds, locale)}` : '',
    ].filter(Boolean).join(' · ');
    lines.direction = scene === 'metro' && doorsOpen && action !== 'alight' ? c.metroDoor
      : action === 'exit-street' ? portal ? entranceName(portal, locale, true) : l.exitAhead
      : scene === 'station' && state.zone === 'passage' ? l.platformAhead
      : scene === 'station' && phase === 'arrived' ? c.exitOrBoard
      : scene === 'station' && state.zone === 'platform' ? doorsOpen ? l.boardingAhead : c.exitOrBoard : '';
    return lines;
  }
  const [start, target] = network.bus.stops;
  const arrived = state.zone === 'arrived', travelling = !arrived && (ambientJourney ? !doorsOpen : state.elapsed >= 0);
  const originName = station(ambientJourney?.start ?? start.label);
  const targetName = station(ambientJourney?.target ?? target.label);
  lines.stops = arrived ? `${c.here} ${targetName}`
    : [travelling ? '' : `${c.here} ${originName}`, `${c.next} ${targetName}`].filter(Boolean).join(' · ');
  const seconds = passenger.travelSeconds - Math.max(state.elapsed, 0);
  lines.status = [arrived ? c.arrival : travelling ? c.moving : c.boarding,
    doorsOpen ? l.doorsOpen : l.doorsClosed,
    travelling && seconds > 0 ? `${c.busEta} ${duration(seconds, locale)}` : '',
    state.stopRequested ? l.stopRequested : '',
  ].filter(Boolean).join(' · ');
  lines.direction = doorsOpen && action !== 'alight' ? c.busDoor : '';
  return lines;
}
