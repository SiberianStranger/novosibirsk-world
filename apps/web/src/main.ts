import { pilotControls } from './flight-controls';
import { flightLabels, flightReadout } from './flight-hud';
import './style.css';
import { frameProfile } from '../../../packages/diagnostics/frame-profile';
import { createBrowserDiagnosticSession, diagnosticError, rendererDetails } from './diagnostic-session';
import { loadRegionalWorld, type RegionalFlight, type RegionalWorld } from '../../../packages/world/regional-world';
import { StreetLabel, leninSquare } from './driving-street';
import { readSurvey } from '../../../packages/world/survey';
import { StreetMap, WORLD_RELEASE, goal, type Square, type Point } from '../../../packages/world/area';
import { loadStreamedSquare, type DistrictDestination } from '../../../packages/world/streamed-square';
import { CAMERA_DISTANCE, spawnWalker, angle, jumpHeight, walkerFeetHeight, type Walker } from '../../../packages/simulation/walk';
import { canTakeTrafficCar, driverSide } from '../../../packages/simulation/car-takeover';
import { fromTrafficLocal } from '../../../packages/simulation/traffic-car-body';
import type { PublicTransitNetwork } from '../../../packages/simulation/network-bus-routes';
import { createCitySession, type DrivingRoad } from '../../../packages/simulation/city-session';
import { busSeats, createSeating, metroSeats, nearbySeat, metroStationSeats } from '../../../packages/simulation/seating';
import { metroTrip, stationOpen, type PassengerNetwork } from '../../../packages/simulation/passenger';
import { dzerzhinskaya, metroStationKind } from '../../../packages/world/metro-dzerzhinskaya';
import {
  createSnapshot,
  exportSave,
  readSaveFile,
  storeSlot,
  loadSlot,
  type SaveSnapshot,
  type SaveLocale,
} from '../../../packages/simulation/save';
import { StreetAudio } from '../../../packages/simulation/street-audio';
import { tramBoarding, tramRouteForCar } from '../../../packages/simulation/tram';
import { createSquare } from '../../../packages/render/square';
import { defaultEnvironment, type EnvironmentQuality, type EnvironmentSettings } from '../../../packages/render/weather/environment-state';
import type { NorthCorridor } from '../../../packages/render/north-street-furniture';
import { paintMinimap, paintInteriorMap, RegionalAtlas, easeMinimapScale, places, names, type MapMarker } from './atlas';
import { localizedStreetName } from './map-street-labels';
import { version as gameVersion } from '../../../package.json';
import { starterCar } from '../../../packages/simulation/car-physics';
import { strings } from './strings';
import { journeyHud, metroEntrances, transitStopName } from './journey-hud';
import { regionalLocation } from './region-location';
import { allowLoadingPaint, createLoadingMonitor, type LoadCounts, type LoadStage } from './loading';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('world'),
  file = $<HTMLInputElement>('file');
const labMode = new URLSearchParams(location.search).get('lab');
const labEnabled = labMode !== null;
if (labMode === 'profile') Object.defineProperty(window, 'nskFrameProfile', {
  value: { start: frameProfile.start, finish: frameProfile.finish,
    requestCensus: frameProfile.requestCensus, readCensus: frameProfile.readCensus },
});
type Phase = 'loading' | 'title' | 'walk' | 'pause' | 'error';
let phase: Phase = 'loading',
  overlay: 'atlas' | 'credits' | null = null;
let loadStage: LoadStage = 'startup';
let loadCounts: LoadCounts = {};
let loadFailure: 'loadError' | 'loadStalled' | 'loadWebGL' = 'loadError';
let loadingMonitor: ReturnType<typeof createLoadingMonitor> | undefined;
let locale: SaveLocale = 'ru',
  languageChosen = false,
  enabled = true,
  soundVolume = 1,
  mapTransparency = 25,
  lightingQuality: EnvironmentQuality = defaultEnvironment.quality,
  diagnosticsEnabled = false;
try {
  const savedLanguage = localStorage.getItem('nsk.language');
  if (savedLanguage === 'ru' || savedLanguage === 'en') {
    locale = savedLanguage;
    languageChosen = true;
  }
  enabled = localStorage.getItem('nsk.sound') !== 'off';
  diagnosticsEnabled = localStorage.getItem('nsk.diagnostics') === 'on';
  const savedVolume = Number(localStorage.getItem('nsk.soundVolume') ?? 1);
  if (Number.isFinite(savedVolume)) soundVolume = Math.max(0, Math.min(1, savedVolume));
  const savedTransparency = Number(localStorage.getItem('nsk.mapTransparency') ?? 25);
  if (Number.isFinite(savedTransparency)) mapTransparency = Math.round(Math.max(0, Math.min(80, savedTransparency)) / 5) * 5;
  const savedLighting = localStorage.getItem('nsk.lightingQuality');
  if (savedLighting === 'low' || savedLighting === 'medium' || savedLighting === 'high') lightingQuality = savedLighting;
} catch {}
const sessionLog = createBrowserDiagnosticSession(gameVersion, WORLD_RELEASE);
frameProfile.setSessionSink(diagnosticsEnabled ? sessionLog : undefined);
let unlimitedSprint = false;
let turboEnabled = false;

function diagnosticSettings() {
  return { locale, sound: enabled, volume: soundVolume, mapTransparency, debug: diagnosticsEnabled,
    viewportWidth: innerWidth, viewportHeight: innerHeight, pixelRatio: devicePixelRatio };
}

function clearUnlimitedSprint() {
  if (!unlimitedSprint) return;
  unlimitedSprint = false;
  if (actor) actor.sprintRemaining = actor.sprintRecovery = 0;
}

function queueSprint() {
  if (!diagnosticsEnabled) {
    sprintQueued = true;
    return;
  }
  if (!actor || city.driving().occupied || city.passenger().zone !== 'street') return;
  if (unlimitedSprint) clearUnlimitedSprint();
  else unlimitedSprint = true;
  sessionLog.event('debug-action', { action: 'unlimited-sprint', enabled: unlimitedSprint });
  refreshMovement();
}
function chooseLanguage(value: SaveLocale) {
  locale = value;
  languageChosen = true;
  sessionLog.event('settings', { action: 'language', locale });
  try {
    localStorage.setItem('nsk.language', locale);
  } catch {}
}
const t = () => strings[locale],
  audio = new StreetAudio(renderAudioUi),
  keys = new Set<string>();
let city: ReturnType<typeof createCitySession>, actor: Walker, view: Awaited<ReturnType<typeof createSquare>> | undefined;
let region: RegionalWorld;
let labRestoredDriving: SaveSnapshot['driving'];
let labRestoredPassenger: SaveSnapshot['passenger'];
let labSaveImportError: string | undefined;
let districtDestinations: DistrictDestination[] = [];
let cached: SaveSnapshot | null = null,
  pending: SaveSnapshot | null = null,
  temporary = false,
  offerTemporary = false,
  storageWarning = false,
  importing = false,
  restarting = false,
  pausePanel: 'main' | 'settings' | 'restart' = 'main';
let saveQueue = Promise.resolve();
let selected: string | null = null,
  arrived = false,
  lastMap = 0,
  lastAtlasFrame = 0,
  lastFrame = 0,
  accumulator = 0,
  lastAutosave = 0;
let lastSpeed = 0,
  redraw = true,
  stickX = 0,
  stickY = 0,
  walkHeld = false,
  jumpQueued = false,
  sprintQueued = false,
  squatQueued = false,
  interactQueued = false,
  seatQueued = false,
  downPointer: number | null = null,
  stickPointer: number | null = null;
const seating = createSeating();
let noticeTimer = 0,
  lastSoundGround: 'grass' | 'paving' | 'asphalt' = 'paving',
  groundAt = -1;
let streetTrafficProximity = 0;
let minimapZoom = 1, minimapAutoScale = 1, lastMinimapFrame = 0;
let regionalAtlas: RegionalAtlas | undefined;
let atlasFollowPlayer = false, atlasResetCity = false;
let atlasTransit: PublicTransitNetwork | undefined;
const bigMap = $<HTMLCanvasElement>('bigmap');
let atlasMarkers: MapMarker[] = [];
let atlasStopsKey = '',
  unlockingMap = false;
const tickLength = 1 / 60;
const coarse = matchMedia('(pointer: coarse)').matches;
function label(id: string, value: string) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}
function show(id: string, on: boolean) {
  const element = $(id);
  if (element.hidden === on) element.hidden = !on;
}
function feedback(message: string) {
  label('notice', message);
  show('notice', true);
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => show('notice', false), 3000);
}
function status(message = '') {
  label('status', message);
}
function clearInput() {
  keys.clear();
  stickX = stickY = 0;
  walkHeld = false;
  jumpQueued = sprintQueued = squatQueued = false;
  interactQueued = seatQueued = false;
  downPointer = null;
  stickPointer = null;
  $('stick').firstElementChild?.removeAttribute('style');
}
function controls() {
  const element = $('guide');
  element.replaceChildren();
  if (coarse) {
    element.textContent = t().touchGuide;
    return;
  }
  const l = t();
  const labels = [l.runControl, l.walkControl, l.sprint, l.jump, l.squat, l.interact, l.look, l.zoom, l.map, l.pause];
  const shortcuts = ['WASD', 'Shift', 'R', l.space, 'C', 'E', l.mouse, l.wheel, 'M', 'Esc'];
  for (const [i, key] of shortcuts.entries()) {
    const hint = document.createElement('span'),
      cap = document.createElement('kbd');
    cap.textContent = key;
    hint.append(cap, document.createTextNode(labels[i]));
    element.append(hint);
  }
}
function renderUi() {
  const l = t();
  document.documentElement.lang = locale;
  document.body.classList.toggle('paused', phase === 'pause');
  document.body.classList.toggle('map-open', overlay === 'atlas');
  show('sheet', (phase === 'title' || phase === 'pause') && !overlay);
  renderLoading();
  show('hud', phase === 'walk');
  show('atlas', overlay === 'atlas');
  show('credits', overlay === 'credits');
  show('pause', phase === 'walk');
  if (phase !== 'walk') show('turbo', false);
  show('current-location', phase === 'walk' && !overlay);
  show('brand', phase !== 'pause');
  show('pause-title', phase === 'pause');
  const pauseActions = phase === 'pause' && pausePanel === 'main' && !pending;
  show('save', pauseActions);
  show('save-debug', diagnosticsEnabled && !pending && pausePanel === 'main' && phase !== 'walk' && phase !== 'loading');
  show('restart', pauseActions);
  show('settings', phase === 'pause' && pausePanel !== 'restart' && !pending);
  show('game-settings', !pending && (phase === 'title' || (phase === 'pause' && pausePanel === 'settings')));
  show('restart-card', phase === 'pause' && pausePanel === 'restart');
  show('import-card', !!pending);
  show('start', !pending && pausePanel === 'main');
  show('load', !!view && !pending && pausePanel === 'main');
  show('guide', !pending && pausePanel === 'main');
  label('lang', locale === 'ru' ? 'English' : 'Русский');
  renderAudioUi();
  renderEnvironmentUi();
  label('scene-label', l.scene);
  label('pause-title', l.pause);
  label('intro', phase === 'pause' ? l.pausedText : l.intro);
  label('start', phase === 'error' ? l.retry : phase === 'pause' || cached ? l.resume : l.start);
  label('save', l.save);
  label('settings', pausePanel === 'settings' ? l.close : l.settings);
  label('restart', l.restart);
  label('restart-confirm', l.restart);
  label('restart-cancel', l.cancel);
  label('restart-prompt', l.restartPrompt);
  label('map-transparency-label', l.mapTransparency);
  renderMapTransparency();
  label('diagnostics-label', locale === 'ru' ? 'Отладочный режим' : 'Debug mode');
  label('save-debug', locale === 'ru' ? 'Сохранить отладочные данные' : 'Save debug data');
  show('debug-controls', diagnosticsEnabled);
  label('debug-controls', locale === 'ru' ? 'R — бесконечный спринт. T — турбо за рулём.'
    : 'R toggles unlimited sprint. T toggles turbo in a car.');
  $<HTMLInputElement>('diagnostics-setting').checked = diagnosticsEnabled;
  show('diagnostics', diagnosticsEnabled && phase === 'walk' && !overlay);
  label('load', l.load);
  label('pause', l.pause + '  Esc');
  show('legal', phase !== 'walk' && !overlay);
  label('credits-button', l.credits);
  label('credits-heading', l.creditTitle);
  label('atlas-title', locale === 'ru' ? 'Атлас' : 'Atlas');
  label('map-overview', locale === 'ru' ? 'Вся область' : 'Entire region');
  label('map-player', locale === 'ru' ? 'К игроку' : 'Find player');
  label('atlas-bus-routes', locale === 'ru' ? 'Автобусы' : 'Bus routes');
  label('atlas-bus-complete', locale === 'ru' ? 'Полный маршрут' : 'Complete route');
  label('atlas-bus-partial', locale === 'ru' ? 'Участок маршрута' : 'Mapped section');
  bigMap.setAttribute('aria-label', locale === 'ru' ? 'Карта Новосибирской области' : 'Novosibirsk Oblast map');
  label('map-caption', l.map + '  M');
  label('apply', offerTemporary ? l.temporary : l.apply);
  label('cancel', l.cancel);
  $('map-close').setAttribute('aria-label', l.close);
  $('credits-close').setAttribute('aria-label', l.close);
  if (overlay === 'credits') {
    const frame = $<HTMLIFrameElement>('credits-list');
    frame.title = l.credits;
    if (!frame.getAttribute('src')) frame.src = import.meta.env.BASE_URL + 'licenses/credits.html';
  }
  $('map-button').setAttribute('aria-label', l.map);
  label('walk-slow', l.walkControl);
  label('jump', l.jump);
  label('sprint', l.sprint);
  label('squat', l.squat);
  $('map-zoom-in').setAttribute('aria-label', l.zoomIn);
  $('map-zoom-out').setAttribute('aria-label', l.zoomOut);
  if (pending) {
    label(
      'preview',
      [
        l.location,
        new Date(pending.savedAt).toLocaleString(locale),
        pending.locale === 'ru' ? 'Русский' : 'English',
      ].join('\n'),
    );
  }
  controls();
  if (actor) {
    refreshMap();
    refreshMovement();
  }
}

function renderLoading() {
  const error = phase === 'error';
  const active = phase === 'loading' || error;
  show('loading-screen', active);
  if (!active) return;
  const l = t();
  label('loading-title', l.loading);
  label('loading-stage', l.loadStage[loadStage]);
  label('loading-counts', (Object.keys(loadCounts) as (keyof LoadCounts)[]).map((kind) => {
    const { loaded, total } = loadCounts[kind]!;
    return `${l.loadCount[kind]} ${loaded}/${total}`;
  }).join('  ·  '));
  label('loading-hint', l.loadHint);
  label('loading-error', l[loadFailure]);
  label('loading-retry', l.retry);
  label('save-debug-error', locale === 'ru' ? 'Сохранить отладочные данные' : 'Save debug data');
  show('loading-error', error);
  show('loading-retry', error);
  show('save-debug-error', error && diagnosticsEnabled);
  show('loading-bar', !error);
  const bar = $<HTMLProgressElement>('loading-bar');
  const { textures, models } = loadCounts;
  const selected = loadCounts.packages ?? loadCounts.records ?? loadCounts.geometry ?? (textures && models && {
    loaded: textures.loaded + models.loaded, total: textures.total + models.total,
  });
  if (selected) {
    bar.max = selected.total;
    bar.value = selected.loaded;
  } else {
    bar.removeAttribute('value');
  }
}
function renderMapTransparency() {
  $<HTMLInputElement>('map-transparency').value = String(mapTransparency);
  label('map-transparency-value', `${mapTransparency}%`);
  $('atlas').style.setProperty('--map-opacity', String(1 - mapTransparency / 100));
}
function renderAtlasStops(markers: MapMarker[]) {
  const l = t();
  const key = JSON.stringify([locale, selected, markers.map(({ id }) => id)]);
  if (key === atlasStopsKey) return;
  atlasStopsKey = key;
  $('stops').replaceChildren();
  const routes: Readonly<Partial<Record<string, string>>> = l.atlasRoutes;
  let metroGroup = false;
  for (const [i, marker] of markers.entries()) {
    const isPortal = marker.id.startsWith('metro-');
    const route = isPortal && !metroGroup ? l.metroInterior : routes[marker.id];
    metroGroup ||= isPortal;
    if (route) {
      const group = document.createElement('strong');
      group.className = 'atlas-route';
      group.textContent = route;
      $('stops').append(group);
    }
    const button = document.createElement('button');
    button.textContent = i + 1 + '  ' + marker.label;
    button.classList.toggle('selected', selected === marker.id);
    button.onclick = () => {
      selected = marker.id;
      arrived = false;
      closeOverlay();
      refreshMap();
    };
    $('stops').append(button);
  }
  if (selected) {
    const button = document.createElement('button');
    button.textContent = l.off;
    button.onclick = () => {
      selected = null;
      closeOverlay();
    };
    $('stops').append(button);
  }
}

function renderAudioUi() {
  const l = t();
  const soundButton = $('sound');
  const status = { off: l.soundMuted, waiting: l.soundWaiting, playing: l.soundReady,
    unavailable: l.soundUnavailable }[audio.status];
  label('sound', enabled ? l.soundOn : l.soundOff);
  label('sound-status', status);
  label('sound-volume-label', l.soundVolume);
  label('sound-level', `${Math.round(soundVolume * 100)}%`);
  $<HTMLInputElement>('sound-volume').value = String(Math.round(soundVolume * 100));
  soundButton.title = status;
  soundButton.setAttribute('aria-pressed', String(enabled));
  show('sound-settings', phase !== 'loading' && !pending);
}

const environmentCopy = {
  ru: {
    group: 'Время и погода', time: 'Время суток', weather: 'Погода', quality: 'Качество освещения',
    running: 'Ход игровых часов', modes: ['Ясно', 'Облачно', 'Дождь', 'Туман'],
    levels: ['Низкое', 'Среднее', 'Высокое'],
  },
  en: {
    group: 'Time and weather', time: 'Time of day', weather: 'Weather', quality: 'Lighting quality',
    running: 'Advance game clock', modes: ['Clear', 'Cloudy', 'Rain', 'Fog'],
    levels: ['Low', 'Medium', 'High'],
  },
};

function renderEnvironmentUi() {
  const settings = view?.environment.get() ?? { ...defaultEnvironment, quality: lightingQuality };
  const copy = environmentCopy[locale];
  label('environment-label', copy.group);
  label('daylight-label', copy.time);
  label('weather-label', copy.weather);
  label('weather-quality-label', copy.quality);
  label('daylight-running-label', copy.running);
  const minute = Math.floor(settings.minuteOfDay);
  label('daylight-value', [Math.floor(minute / 60), minute % 60].map(value => String(value).padStart(2,'0')).join(':'));
  $<HTMLInputElement>('daylight-minute').value = String(minute);
  $<HTMLInputElement>('daylight-running').checked = settings.running;
  const modes = $<HTMLSelectElement>('weather-mode');
  Array.from(modes.options).forEach((option,i) => { option.textContent = copy.modes[i]; });
  modes.value = settings.mode;
  const quality = $<HTMLSelectElement>('weather-quality');
  Array.from(quality.options).forEach((option,i) => { option.textContent = copy.levels[i]; });
  quality.value = settings.quality;
}

function setEnvironment(patch: Partial<EnvironmentSettings>) {
  view?.environment.set(patch, { immediate: true });
  redraw = true;
  renderEnvironmentUi();
  saveLocal();
}

function toggleTurbo() {
  if (!diagnosticsEnabled || phase !== 'walk' || overlay || !city.driving().occupied || city.passenger().bus?.occupied) return;
  turboEnabled = !turboEnabled;
  sessionLog.event('debug-action', { action: 'turbo', enabled: turboEnabled });
  refreshMovement();
}
function mapMarkers(): MapMarker[] {
  if (!actor || !city || city.passenger().zone !== 'street') return [];
  const l = t(), { network } = city;
  const entrances = metroEntrances(network, locale);
  if (!network.metro.stops[1].portals?.length)
    entrances.push({ id: 'krasnyi', label: l.krasnyiExit, point: network.metro.stops[1].position });
  if (city.surfaceAt(actor) === city.pocket)
    return entrances.filter(({ point }) => city.surfaceAt({ x: point[0], z: point[1] }) === city.pocket);
  const car = city.driving();
  return [
    ...places.filter((id) => id !== 'metro' || !network.metro.stops[0].portals?.length)
      .map((id) => ({ id, label: names[locale][id], point: goal(city.surface.data, id) })),
    { id: 'car', label: l.car, point: [car.x, car.z] },
    { id: 'opera-mi2', label: locale === 'ru' ? 'Ми-2' : 'Mi-2', point: [city.aircraft().x, city.aircraft().z] },
    { id: 'bus', label: l.busStop, point: network.bus.stops[0].boarding ?? network.bus.stops[0].position },
    { id: 'bus-destination', label: l.transitStops['Кинотеатр Маяковского'],
      point: network.bus.stops[1].boarding ?? network.bus.stops[1].position },
    ...entrances,
    ...districtDestinations.map((place) => ({ id: place.id, label: place[locale], point: place.position })),
  ];
}
type CityActivity = ReturnType<typeof city.activity>;
function drawMap(activity: CityActivity, markers: readonly MapMarker[]) {
  const wide = overlay === 'atlas';
  const pose = activity.passenger.vehiclePose ?? actor;
  if (wide) {
    if (!regionalAtlas) {
      regionalAtlas = new RegionalAtlas(bigMap, region, atlasTransit);
      $<HTMLButtonElement>('atlas-bus-routes').disabled = !regionalAtlas.hasBusRoutes;
    }
    if (atlasResetCity) {
      regionalAtlas.view.reset();
      regionalAtlas.view.zoomAt(.52 / regionalAtlas.view.scale);
      atlasResetCity = false;
    }
    if (atlasFollowPlayer && (regionalAtlas.view.center[0] !== pose.x || regionalAtlas.view.center[1] !== pose.z))
      regionalAtlas.view.center = [pose.x, pose.z];
    regionalAtlas.paint(pose, selected, markers, locale, activity.pocket ? city.pocket.data : undefined);
    return;
  }
  const mapAt = frameProfile.stamp();
  const element = $<HTMLCanvasElement>('minimap');
  if (activity.passenger.scene !== 'street') paintInteriorMap(element, activity.passenger, minimapZoom, city.network);
  else paintMinimap(element, activity.pocket ? city.pocket.data : region.localMap(pose.x, pose.z),
    pose, selected, minimapZoom * minimapAutoScale, markers, locale);
  frameProfile.record('minimapPaint', mapAt);
}
function refreshMap(paint = true) {
  const wide = overlay === 'atlas';
  const markers = mapMarkers();
  const activity = city.activity(actor);
  if (wide || (phase === 'walk' && !overlay)) {
    if (wide) {
      atlasMarkers = markers;
      renderAtlasStops(markers);
      label('atlas-eyebrow', locale === 'ru' ? 'Новосибирская область' : 'Novosibirsk Oblast');
    }
    if (paint) drawMap(activity, markers);
  }
  const target = markers.find((marker) => marker.id === selected);
  show('target', !!target);
  if (!target) return;
  const [x, z] = target.point,
    dist = Math.hypot(actor.x - x, actor.z - z);
  label('target-name', target.label);
  label('distance', Math.round(dist) + ' ' + t().m);
  if (dist < 3.5 && !arrived && phase === 'walk') {
    arrived = true;
    feedback(t().reached + '. ' + target.label);
  }
}
const streetLabel = new StreetLabel();
function seatContext({ passenger, pocket }: CityActivity) {
  const { state } = passenger;
  return [passenger.scene, passenger.scene === 'station' ? state.station : null, state.routeId, passenger.ambientBusSlot, !!pocket].join('/');
}

function eligibleForSeat(activity: CityActivity) {
  return !activity.railRide && !activity.aircraft.occupied && !activity.driving.occupied && !activity.pocket && !activity.departingDriver &&
    !activity.pedestrianFall && !actor.squatting &&
    !actor.vehicleRide && !actor.dropping && actor.jumpElapsed === 0 && !activity.pedestrianPhysics?.airborne;
}

function seatCandidate(activity: CityActivity) {
  if (!view || !eligibleForSeat(activity)) return;
  const { passenger } = activity;
  const available = <T extends import('../../../packages/simulation/seating').Seat>(seats: readonly T[]) =>
    seats.filter(place => !view?.peopleSeatTaken(passenger,place));
  if (passenger.scene === 'street') {
    const ground = city.surfaceAt(actor);
    const obstacles = [...view.pedestrianObstacles(), ...view.trafficObstacles()];
    return nearbySeat(available(view.streetSeats), actor, (x, z) =>
      !ground.open(x, z, .22) || obstacles.some(npc =>
        Math.hypot(npc.x - x, npc.z - z) < npc.radius + .30));
  }
  if (passenger.scene === 'station' && passenger.state.zone === 'platform') {
    const {state}=passenger;
    const kind=metroStationKind(state.routeId,state.station);
    return nearbySeat(available(metroStationSeats(kind)),state,(x,z)=>
      !stationOpen(x,z,metroTrip(city.network,state.routeId).stops[state.station].portals,state.station,kind));
  }
  if (passenger.scene === 'metro') return nearbySeat(available(metroSeats), passenger.state, x => Math.abs(x) > .92);
  if (passenger.scene === 'bus') return nearbySeat(available(busSeats), passenger.state, x => Math.abs(x) > .61);
}

function refreshMovement() {
  const l = t(), activity = city.activity(actor);
  const { driving, passenger } = activity;
  show('turbo',diagnosticsEnabled && !overlay && activity.car.occupied);
  label('turbo',locale === 'ru' ? 'Турбо T' : 'Turbo T');
  $('turbo').setAttribute('aria-pressed', String(turboEnabled));
  const active = actor.sprintRemaining > 0;
  const seconds = Math.ceil(active ? actor.sprintRemaining : actor.sprintRecovery);
  show('sprint-status', seconds > 0 && !activity.railRide && !driving.occupied && passenger.scene === 'street');
  if (seconds > 0) label('sprint-status', unlimitedSprint
    ? locale === 'ru' ? 'Бесконечный спринт' : 'Unlimited sprint'
    : `${active ? l.sprint : l.recovering} ${seconds} ${l.second}`);
  $<HTMLButtonElement>('sprint').disabled = !diagnosticsEnabled && seconds > 0;
  $('squat').setAttribute('aria-pressed', String('squatting' in actor && actor.squatting === true));
  show('drive-controls', driving.occupied);
  label('accelerate', l.accelerate);
  label('reverse', l.reverse);
  label('brake', l.brake);
  show('walk-controls', !activity.aircraft.occupied && !driving.occupied && passenger.scene === 'street');
  const air = activity.aircraft, fl = flightLabels[locale];
  show('air-controls',air.occupied);
  show('flight-hud',air.occupied);
  if (air.occupied) {
    label('flight-values',flightReadout(air,city.surface.elevation(air.x,air.z),locale));
    label('flight-keys',activity.aircraftLandingBlocked ? fl.blocked : coarse ? '' : fl.keys);
    label('air-engine',air.running ? fl.stop : fl.start);
    label('air-up',fl.up); label('air-down',fl.down); label('air-left',fl.left); label('air-right',fl.right);
  }
  const rail = activity.railRide, ru = locale === 'ru';
  const pose = rail?.world ?? (passenger.scene === 'station' ? city.travelPose(actor) : passenger.vehiclePose ?? actor);
  const locationKey = !rail && passenger.scene === 'street'
    ? streetLabel.update(activity.pocket ? city.pocket.data : region.localMap(pose.x, pose.z), pose.x, pose.z, performance.now()) : '';
  if (rail || passenger.scene !== 'street') streetLabel.reset();
  const districtName = regionalLocation(region.manifest.anchors, [pose.x, pose.z], locale, locationKey);
  const location = rail ? (rail.car.model === 'tvz-61-4447' ? (ru ? 'Пассажирский вагон' : 'Passenger coach') : (ru ? 'Электричка ЭД4М' : 'ED4M commuter train'))
    : passenger.scene === 'tram' ? `${locale === 'ru' ? 'Трамвай №' : 'Tram'} ${activity.tramRide?.frame.route ?? '13'}`
    : passenger.scene === 'bus' ? l.busInterior : passenger.scene === 'metro' ? l.metroInterior
    : passenger.scene === 'station' ? transitStopName(passenger.stop,locale)
    : locationKey === leninSquare ? l.location
    : locationKey ? localizedStreetName(locationKey, locale) : activity.pocket ? l.krasnyi : districtName;
  label('district', districtName);
  show('district', districtName !== location);
  label('location-name', location);
  if (diagnosticsEnabled && phase === 'walk' && !overlay) refreshDiagnostics(activity);
  show('speedometer', driving.occupied);
  if (driving.occupied) {
    const kmh = Math.round(3.6 * Math.hypot(driving.speed, driving.dynamics?.lateralSpeed ?? 0));
    label('speed-value', String(kmh));
    label('speed-unit', l.kmh);
    const gear = driving.telemetry.gear;
    label('gear-value', gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear));
    $('speed-needle').style.transform = 'rotate(' + (-135 + Math.min(kmh, 200) * 1.35) + 'deg)';
  }
  const labels = l.passengerActions;
  const carAction = !rail && passenger.scene === 'street' ? city.carAction(actor, view) : undefined;
  const streetBusBoarding = passenger.scene === 'street' && passenger.action === 'board';
  const boardAir = !driving.occupied && passenger.scene === 'street' && city.aircraftNear(actor);
  const rightCar = carAction === 'right' && !air.occupied && !boardAir && !driving.occupied &&
    (passenger.action === 'none' || streetBusBoarding);
  const railBoard = !rail && city.railBoardingHint(actor);
  const action = rail ? rail.canExit && !rail.rider.seat && !rail.rider.transition ? (ru ? 'Выйти на платформу' : 'Step onto platform') : ''
    : railBoard ? (ru ? 'Войти в вагон' : 'Board train')
    : air.occupied ? (air.grounded ? fl.exit : '') : boardAir ? fl.enter : driving.occupied ? (passenger.action === 'exit-bus' ? labels['exit-bus'] : l.exitCar)
    : passenger.action !== 'none' && !streetBusBoarding ? labels[passenger.action]
    : carAction === 'handover' ? l.waitCarDriver : carAction === 'takeover' ? l.takeCar
    : carAction === 'enter' ? l.enterCar : rightCar ? (locale === 'ru' ? 'Поставить машину на колёса' : 'Right the car') : '';
  const waiting = passenger.action === 'wait' ? `${action} ${passenger.waitSeconds} ${l.second}` : action;
  const readyToInteract = !!action && passenger.action !== 'wait' && carAction !== 'handover';
  const vehicleSeat = rail ? activity.railSeatAvailable ? rail.rider : undefined : activity.tramRide?.cab;
  const seatLabel = vehicleSeat ? vehicleSeat.seat !== undefined
    ? (ru ? 'Встать' : 'Stand up') : (ru ? 'Сесть у свободного места' : 'Sit by a free seat')
    : seating.hint ? (ru ? 'Встать' : 'Stand up') :
    !seating.occupied && seatCandidate(activity) ? (ru ? 'Сесть' : 'Sit') : '';
  show('seat-hint', !!seatLabel && !coarse);
  label('seat-hint', seatLabel ? 'F  ' + seatLabel : '');
  show('seat-action', !!seatLabel && coarse);
  label('seat-action', seatLabel);
  const regularActionAvailable = !seating.occupied || passenger.action === 'request-stop';
  show('interact-hint', !!action && regularActionAvailable);
  label('interact-hint', readyToInteract && !coarse ? (rightCar ? 'P  ' : 'E  ') + action : waiting);
  show('interact', readyToInteract && regularActionAvailable);
  label('interact', action);
  $('interact').dataset.rightCar = rightCar ? 'true' : '';
  const tram = activity.tramRide;
  const journey = rail ? {
    route: location,
    stops: rail.train.next ? (ru ? 'Следующая остановка  ' : 'Next stop  ') + transitStopName(rail.train.next.name, locale)
      : rail.train.stop ? transitStopName(rail.train.stop.name,locale) : '',
    status: rail.train.stop && Object.values(rail.car.doors).some(open => open > .9)
      ? (ru ? 'Двери открыты' : 'Doors open')
      : rail.car.nextExit && rail.car.nextExit !== rail.train.next?.name
        ? (ru ? 'Выход из этого вагона · ' : 'Exit from this car · ') + transitStopName(rail.car.nextExit,locale)
        : Math.round(rail.train.speed * 3.6) + ' ' + l.kmh,
    direction: transitStopName(rail.train.destination,locale) + ' · ' +
      (rail.train.remaining / 1000).toLocaleString(ru ? 'ru-RU' : 'en', { maximumFractionDigits: 1 }) +
      (ru ? ' км · Игровое расписание' : ' km · Simulated timetable'),
  } : tram ? {
    route: `${locale === 'ru' ? 'Трамвай' : 'Tram'} ${tram.frame.route} · ${tram.frame.number}`,
    stops: `${locale === 'ru' ? 'Следующая остановка' : 'Next stop'}  ${tram.next.label}`,
    status: tram.canExit ? tram.stop.access === 'historical-stop'
      ? (locale === 'ru' ? 'Двери открыты' : 'Doors open')
      : (locale === 'ru' ? 'Двери открыты. Посадочный край восстановлен.' : 'Doors open. Boarding edge reconstructed.') :
      `${Math.round(tram.frame.speed * 3.6)} ${l.kmh}`,
    direction: `${tramRouteForCar(tram.frame.id).destination(tram.frame.s + 2, locale)}${tram.frame.evidence === 'reconstruction'
      ? (locale === 'ru' ? ' · Реконструкция выпуска' : ' · Reconstructed service assignment') : ''}`,
  } : !driving.occupied && journeyHud(passenger, city.network, locale, [actor.x, actor.z]);
  show('journey', Boolean(journey));
  if (journey) {
    label('journey-route', journey.route);
    label('journey-stops', journey.stops);
    label('journey-status', journey.status);
    label('journey-direction', journey.direction);
  }
  const display = driving.occupied
    ? (coarse ? l.car : l.driveGuide) + (passenger.action === 'exit-bus' ? (locale === 'ru' ? '   Z/X — поворотники' : '   Z/X — indicators') : '')
    : (tram || rail) ? (locale === 'ru' ? 'F — сесть или встать. C — присесть. Выход через открытую дверь.'
      : 'F — sit or stand. C — crouch. Leave through an open door.') : '';
  show('mobility-status', !!display);
  label('mobility-status', display);
}
let lastColliderRead = -Infinity;
let lastColliderDescription: string | undefined;
function refreshDiagnostics({ driving, passenger, pocket }: CityActivity) {
  const ru = locale === 'ru', meters = ru ? 'м' : 'm';
  const vehicle = driving.occupied;
  const pose = vehicle ? driving : passenger.vehiclePose ?? actor;
  const { x, z } = pose;
  const ground = city.surfaceAt(pose).elevation(x, z);
  const y = vehicle ? driving.physical?.position.y ??
    driving.telemetry.groundHeight + driving.telemetry.bodyHeave + starterCar.centreHeight :
    passenger.scene === 'street' ? walkerFeetHeight(actor, ground) : undefined;
  const speed = vehicle ? Math.hypot(driving.speed, driving.dynamics?.lateralSpeed ?? 0) : lastSpeed;
  const size = region.manifest.tileSize;
  const localCells = region.legacy.data.playableCells;
  const tile = pocket ? city.pocket.data.id : localCells && region.legacy.legacyCovered(x, z)
    ? `c${Math.floor(x / localCells.size)}_${Math.floor(z / localCells.size)}`
    : `r${Math.floor(x / size)}_${Math.floor(z / size)}`;
  const physics = city.physics;
  const now = performance.now();
  if (physics && y !== undefined && now - lastColliderRead >= 600) {
    lastColliderRead = now;
    lastColliderDescription = undefined;
    const engine = physics.engine;
    const origin = physics.report().origin;
    const self = vehicle ? engine.vehicles.find(({ id }) => id === driving.vehicleId)?.body : engine.pedestrians[0]?.body;
    const centerY = vehicle ? y : actor.rigidWalker?.y ?? y + 0.82;
    const point = { x: x - origin.x, y: centerY - origin.y, z: z - origin.z };
    const nearest = engine.world.projectPoint(point, true, undefined, undefined, undefined, self, candidate => !candidate.isSensor());
    if (nearest) {
      const distance = Math.hypot(point.x - nearest.point.x, point.y - nearest.point.y, point.z - nearest.point.z);
      const handle = new DataView(new ArrayBuffer(8));
      handle.setFloat64(0, nearest.collider.handle, true);
      lastColliderDescription = `#${handle.getUint32(0, true)}.${handle.getUint32(4, true)} · ${distance.toFixed(2)} ${meters}`;
    }
  }
  label('diagnostics', [
    `FPS ${sessionLog.fps()?.toFixed(1) ?? '—'}`,
    `v${gameVersion}  ·  ${tile}  ·  ${(Math.abs(speed) * 3.6).toFixed(1)} ${t().kmh}`,
    `X ${x.toFixed(2)}   Z ${z.toFixed(2)}${y === undefined ? '' : `   Y ${y.toFixed(2)}`}`,
    y === undefined ? '' : `${ru ? 'Рельеф' : 'Ground'} ${ground.toFixed(2)} ${meters}  ·  ΔY ${(y - ground).toFixed(2)} ${meters}`,
    physics && y !== undefined && lastColliderDescription
      ? `${ru ? 'Ближайший коллайдер' : 'Nearest collider'} ${lastColliderDescription}` : '',
  ].filter(Boolean).join('\n'));
}
function changeZoom(value: number, factor: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value * factor));
}
function zoomMap(wide: boolean, factor: number, cursor?: Point) {
  if (wide) {
    atlasFollowPlayer = false;
    regionalAtlas?.view.zoomAt(factor, cursor);
  }
  else minimapZoom = changeZoom(minimapZoom, factor, 0.5, 3);
  refreshMap();
}
function wheelFactor(e: WheelEvent) {
  const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
  return Math.exp(-Math.max(-240, Math.min(240, e.deltaY * scale)) * 0.002);
}
function recoverOutOfBoundsActor() {
  if (!actor) return;
  if (!Number.isFinite(actor.x) || !Number.isFinite(actor.z) || Math.abs(actor.x) > 950_000 || Math.abs(actor.z) > 950_000) {
    const safe = spawnWalker(city.surface);
    Object.assign(actor, { x: safe.x, z: safe.z, velocityX: 0, velocityZ: 0, rigidWalker: undefined, rigidFeet: undefined, jumpElapsed: 0 });
    city.physics?.removePedestrian();
    return;
  }
  if (actor.rigidWalker && (!Number.isFinite(actor.rigidWalker.y) || Math.abs(actor.rigidWalker.y) > 3800)) {
    const groundY = city.surfaceAt(actor).elevation(actor.x, actor.z);
    actor.rigidWalker = undefined;
    actor.rigidFeet = Number.isFinite(groundY) ? groundY : 0;
    actor.jumpElapsed = 0;
    city.physics?.removePedestrian();
  }
}
function snap() {
  const exit = seating.releasePose;
  const standing = exit ? { x: exit.x, z: exit.z, yaw: angle(exit.yaw), rigidWalker: undefined, velocityX: 0, velocityZ: 0 } : {};
  return createSnapshot({
    ...actor, ...standing, ...(unlimitedSprint ? { sprintRemaining: 0, sprintRecovery: 0 } : {}),
    locale, worldRelease: WORLD_RELEASE, ...city.saveCars(), aircraft: city.aircraft(), passenger: city.passenger(),
    tramRide: city.tramSnapshot(),
    rail: city.railSnapshot(),
    environment: view?.environment.get(),
  });
}
function saveLocal() {
  if (!actor || temporary || importing || restarting || !['walk', 'pause'].includes(phase)) return;
  recoverOutOfBoundsActor();
  let s: SaveSnapshot;
  try {
    s = snap();
  } catch (error) {
    sessionLog.event('save', { action: 'snapshot-failed', type: diagnosticError(error) });
    if (!storageWarning) {
      storageWarning = true;
      feedback(t().localError);
    }
    return;
  }
  cached = s;
  void queueSave(s).catch(() => {
    if (!storageWarning) {
      storageWarning = true;
      feedback(t().localError);
    }
  });
}
function queueSave(snapshot: SaveSnapshot, replace = false) {
  const written = saveQueue.then(() => storeSlot(snapshot, replace));
  void written.then(() => sessionLog.event('save', { action: replace ? 'restart-slot' : 'store-slot', tick: snapshot.tick }),
    error => sessionLog.event('save', { action: 'store-failed', type: diagnosticError(error) }));
  saveQueue = written.catch(() => {});
  return written;
}
function look(dx: number, dy: number) {
  if (phase !== 'walk') return;
  actor.cameraYaw = angle(actor.cameraYaw - dx * 0.003);
  actor.cameraPitch = Math.max(-0.17, Math.min(0.95, actor.cameraPitch + dy * 0.003));
}
function unlock() {
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}
function lock() {
  if (coarse || !canvas.requestPointerLock) return;
  try {
    const request = canvas.requestPointerLock();
    if (request) request.catch(() => {});
  } catch {}
}
function walk(requestLock: boolean) {
  if (!view) return;
  phase = 'walk';
  sessionLog.event('phase', { action: 'resume' });
  overlay = null;
  pending = null;
  pausePanel = 'main';
  redraw = true;
  accumulator = 0;
  clearInput();
  status();
  audio.setEnabled(enabled);
  audio.setPaused(false);
  if (enabled) audio.activate();
  renderUi();
  canvas.focus({ preventScroll: true });
  if (requestLock) lock();
}
function pause() {
  if (phase !== 'walk') return;
  phase = 'pause';
  sessionLog.event('phase', { action: 'pause' });
  overlay = null;
  pausePanel = 'main';
  clearInput();
  audio.setPaused(true);
  unlock();
  status();
  saveLocal();
  renderUi();
}
function openOverlay(id: 'atlas' | 'credits') {
  if (overlay || phase === 'loading' || (id === 'atlas' && phase !== 'walk')) return;
  overlay = id;
  if (id === 'atlas') {
    atlasFollowPlayer = atlasResetCity = true;
    sessionLog.event('atlas', { action: 'open-city' });
    regionalAtlas?.invalidate();
  }
  if (id === 'credits') audio.setPaused(true);
  if (document.pointerLockElement === canvas) unlockingMap = id === 'atlas';
  downPointer = null;
  unlock();
  renderUi();
}
function closeOverlay() {
  if (!overlay) return;
  overlay = null;
  audio.setPaused(phase !== 'walk');
  if (phase === 'walk' && enabled) audio.activate();
  renderUi();
  redraw = true;
  if (phase === 'walk') canvas.focus({ preventScroll: true });
}
async function prepareSave(s: SaveSnapshot) {
  const vehicles = [s.driving, ...(s.parkedCars ?? []), s.passenger?.bus, s.passenger?.serviceBus, s.passenger?.ambientBus]
    .filter((v): v is NonNullable<typeof v> => v != null);
  await region.prepare([s, ...vehicles, ...(s.aircraft ? [s.aircraft] : []),
    ...(s.tramRide ? [tramRouteForCar(s.tramRide.car).sample(s.tramRide.motion.s)] : [])]);
  return city.prepare(s, view);
}
function restore(s: SaveSnapshot, prepared: NonNullable<ReturnType<typeof city.prepare>>) {
  clearUnlimitedSprint();
  turboEnabled = false;
  sessionLog.restored();
  sessionLog.event('save', { action: 'restore', tick: s.tick });
  view?.resetPeople();
  seating.clear();
  actor = {
    x: s.x,
    z: s.z,
    velocityX: s.velocityX,
    velocityZ: s.velocityZ,
    yaw: s.yaw,
    cameraYaw: s.cameraYaw,
    cameraPitch: s.cameraPitch,
    cameraDistance: s.cameraDistance,
    jumpElapsed: s.jumpElapsed,
    ...(s.flightBase === undefined ? {} : { flightBase: s.flightBase }),
    ...(s.jumpOrigin === undefined ? {} : { jumpOrigin: s.jumpOrigin }),
    ...(s.dropping ? { dropping: true as const } : {}),
    ...(s.rigidWalker ? { rigidWalker: s.rigidWalker } : {}),
    sprintRemaining: s.sprintRemaining,
    sprintRecovery: s.sprintRecovery,
    tick: s.tick,
  };
  if (view) {
    view.environment.set({ ...(s.environment ?? defaultEnvironment), quality: lightingQuality }, { immediate: true });
    city.restore(prepared, actor, view);
    view.resetCamera();
    if (labEnabled) {
      labRestoredDriving = city.driving();
      labRestoredPassenger = city.passenger();
    }
  }
  const focus = city.travelPose(actor);
  streamRegion(focus);
  region.releasePins();
  cached = s;
  groundAt = -1;
  lastSpeed = Math.hypot(s.velocityX, s.velocityZ);
  arrived = false;
  streetLabel.reset();
}
$('start').onclick = async () => {
  if (phase === 'error') {
    location.reload();
    return;
  }
  if (phase === 'title' && cached) {
    const prepared = await prepareSave(cached).catch(() => null);
    if (!prepared) { status(t().unsafe); return; }
    if (prepared) restore(cached, prepared);
  }
  walk(true);
};
$('pause').onclick = pause;
$('settings').onclick = () => {
  pausePanel = pausePanel === 'settings' ? 'main' : 'settings';
  renderUi();
};
$('restart').onclick = () => {
  pausePanel = 'restart';
  status();
  renderUi();
  $('restart-cancel').focus();
};
$('restart-cancel').onclick = () => {
  if (restarting) return;
  pausePanel = 'main';
  status();
  renderUi();
  $('restart').focus();
};
$('restart-confirm').onclick = async () => {
  if (restarting || phase !== 'pause' || pausePanel !== 'restart') return;
  const fresh = createSnapshot({ ...spawnWalker(city.surface), locale, worldRelease: WORLD_RELEASE });
  const prepared = city.prepare(fresh);
  if (!prepared) {
    status(t().unsafe);
    return;
  }
  restarting = true;
  const confirm = $<HTMLButtonElement>('restart-confirm'), cancel = $<HTMLButtonElement>('restart-cancel');
  confirm.disabled = cancel.disabled = true;
  try {
    await queueSave(fresh, true);
    temporary = false;
    storageWarning = false;
    selected = null;
    lastAutosave = performance.now();
    restore(fresh, prepared);
    walk(false);
  } catch {
    status(t().localError);
  } finally {
    restarting = false;
    confirm.disabled = cancel.disabled = false;
  }
};
$('map-button').onclick = () => openOverlay('atlas');
$('map-close').onclick = closeOverlay;
$('map-zoom-in').onclick = () => zoomMap(true, 1.25);
$('map-zoom-out').onclick = () => zoomMap(true, 1 / 1.25);
$('jump').onclick = () => (jumpQueued = true);
$('sprint').onclick = queueSprint;
$('squat').onclick = () => (squatQueued = true);
$('credits-button').onclick = () => openOverlay('credits');
$('credits-close').onclick = closeOverlay;
$('lang').onclick = () => {
  chooseLanguage(locale === 'ru' ? 'en' : 'ru');
  renderUi();
};
$('turbo').onclick = toggleTurbo;
$<HTMLInputElement>('daylight-minute').oninput = (event) =>
  setEnvironment({minuteOfDay:Number((event.currentTarget as HTMLInputElement).value),running:false});
$<HTMLInputElement>('daylight-running').onchange = (event) =>
  setEnvironment({ running:(event.currentTarget as HTMLInputElement).checked });
$<HTMLSelectElement>('weather-mode').onchange = (event) =>
  setEnvironment({ mode:(event.currentTarget as HTMLSelectElement).value as EnvironmentSettings['mode'] });
$<HTMLSelectElement>('weather-quality').onchange = (event) => {
  lightingQuality = (event.currentTarget as HTMLSelectElement).value as EnvironmentQuality;
  try { localStorage.setItem('nsk.lightingQuality', lightingQuality); } catch {}
  setEnvironment({quality:lightingQuality});
};
$('sound').onclick = () => {
  enabled = !enabled;
  sessionLog.event('settings', { action: 'sound', enabled });
  audio.setEnabled(enabled);
  audio.setPaused(phase !== 'walk' || document.hidden);
  if (enabled) audio.activate();
  try {
    localStorage.setItem('nsk.sound', enabled ? 'on' : 'off');
  } catch {}
  renderAudioUi();
};
$<HTMLInputElement>('sound-volume').oninput = (event) => {
  soundVolume = Number((event.currentTarget as HTMLInputElement).value) / 100;
  audio.setVolume(soundVolume);
  if (enabled && soundVolume > 0) audio.activate();
  try {
    localStorage.setItem('nsk.soundVolume', String(soundVolume));
  } catch {}
  renderAudioUi();
};
$<HTMLInputElement>('map-transparency').oninput = (event) => {
  mapTransparency = Number((event.currentTarget as HTMLInputElement).value);
  renderMapTransparency();
  try {
    localStorage.setItem('nsk.mapTransparency', String(mapTransparency));
  } catch {}
};
function downloadJson(contents: string, filename: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$('save').onclick = () => {
  const snapshot = snap();
  downloadJson(exportSave(snapshot), 'Siberian-Kino_' + snapshot.savedAt.replace(/[:.]/g, '-') + '.nsk-save.json');
  sessionLog.event('save', { action: 'export', tick: snapshot.tick });
  saveLocal();
  status(t().saved);
};
let exportingDiagnostics = false;
async function saveDebugData() {
  if (exportingDiagnostics || !diagnosticsEnabled || phase === 'walk' || phase === 'loading') return;
  exportingDiagnostics = true;
  sessionLog.event('debug-action', { action: 'export' });
  try {
    const current = actor && view ? captureDiagnosticState(city.activity(actor)) : { phase };
    const report = await sessionLog.export(diagnosticSettings(), current);
    downloadJson(JSON.stringify(report, null, 2) + '\n',
      'Siberian-Kino_' + new Date().toISOString().replace(/[:.]/g, '-') + '.nsk-debug.json');
    status(locale === 'ru' ? 'Отладочные данные сохранены.' : 'Debug data saved.');
  } finally {
    exportingDiagnostics = false;
  }
}
$('save-debug').onclick = saveDebugData;
$('save-debug-error').onclick = saveDebugData;
$('load').onclick = () => {
  file.value = '';
  file.click();
};
file.onchange = async () => {
  const picked = file.files?.[0];
  if (!picked) return;
  if (labEnabled) labSaveImportError = undefined;
  try {
    const s = await readSaveFile(picked, WORLD_RELEASE);
    const prepared = await prepareSave(s);
    if (file.files?.[0] !== picked) return;
    if (!prepared) {
      sessionLog.event('save', { action: 'import-rejected', reason: 'placement' });
      region.releasePins();
      status(t().unsafe);
      return;
    }
    pending = s;
    sessionLog.event('save', { action: 'import-validated', tick: s.tick });
    offerTemporary = false;
    status();
    renderUi();
  } catch (error) {
    if (file.files?.[0] === picked) {
      sessionLog.event('save', { action: 'import-failed', type: diagnosticError(error) });
      if (labEnabled) labSaveImportError = error instanceof Error ? error.message : String(error);
      region.releasePins();
      status(t().bad);
    }
  }
};
$('cancel').onclick = () => {
  pending = null;
  region.releasePins();
  status();
  renderUi();
};
$('apply').onclick = async () => {
  const s = pending;
  if (!s || importing) return;
  const btn = $<HTMLButtonElement>('apply');
  const cancel = $<HTMLButtonElement>('cancel');
  importing = true;
  btn.disabled = true;
  cancel.disabled = true;
  if (enabled) audio.activate();
  try {
    const prepared = await prepareSave(s).catch(() => null);
    if (!prepared) {
      pending = null;
      region.releasePins();
      renderUi();
      status(t().unsafe);
      return;
    }
    if (!offerTemporary) await queueSave(s);
    temporary = offerTemporary;
    offerTemporary = false;
    restore(s, prepared);
    chooseLanguage(s.locale);
    walk(false);
    feedback(t().loaded);
  } catch {
    offerTemporary = true;
    renderUi();
    status(t().temp);
  } finally {
    importing = false;
    btn.disabled = false;
    cancel.disabled = false;
  }
};
document.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (e.repeat) return;
    if (overlay) {
      closeOverlay();
      return;
    }
    if (phase === 'walk') {
      e.preventDefault();
      pause();
    } else if (phase === 'pause' && !pending && !restarting) {
      if (pausePanel === 'restart') $('restart-cancel').click();
      else if (pausePanel === 'settings') $('settings').click();
      else walk(false);
    }
    return;
  }
  if (e.target instanceof HTMLInputElement) return;
  if (phase === 'walk' && !overlay && e.code === 'KeyP' && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    if (!e.repeat) rightNearbyCar();
    return;
  }
  if (phase === 'walk' && !e.repeat && audio.status === 'waiting') audio.activate();
  if (e.code === 'KeyM' && !e.repeat) {
    if (overlay === 'atlas') closeOverlay();
    else openOverlay('atlas');
    return;
  }
  if (phase === 'walk' && !overlay && city.aircraft().occupied) {
    if (e.code === 'KeyI') {
      e.preventDefault();
      if (!e.repeat) city.aircraftEngine();
      return;
    }
    if (['KeyZ','KeyX','Space','ShiftLeft','ShiftRight','ControlLeft','ControlRight','KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) {
      e.preventDefault();
      keys.add(e.code);
      return;
    }
  }
  if (phase === 'walk' && !e.repeat && (e.code === 'KeyZ' || e.code === 'KeyX')) {
    city.setBusSignal(e.code === 'KeyZ' ? -1 : 1);
  }
  if (phase === 'walk' && !overlay && diagnosticsEnabled && e.code === 'KeyT') {
    e.preventDefault();
    if (!e.repeat) toggleTurbo();
    return;
  }
  if (phase === 'walk' && !overlay && e.code === 'KeyF') {
    e.preventDefault();
    if (!e.repeat) seatQueued = true;
    return;
  }
  if (phase === 'walk' && !overlay && e.code === 'KeyC') {
    e.preventDefault();
    if (!e.repeat) squatQueued = true;
    return;
  }
  if (phase === 'walk' && e.code === 'KeyE') {
    e.preventDefault();
    if (!e.repeat) interactQueued = true;
    return;
  }
  if (phase === 'walk' && (e.code === 'KeyR' || e.code === 'Space')) {
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    if (e.code === 'Space' && city.driving().occupied) {
      keys.add('Space');
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyR') queueSprint();
    if (e.code === 'Space') jumpQueued = true;
    return;
  }
  if (
    phase === 'walk' &&
    [
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'ShiftLeft',
      'ShiftRight',
    ].includes(e.code)
  ) {
    e.preventDefault();
    keys.add(e.code);
  }
});
document.addEventListener('keyup', (e) => keys.delete(e.code));
let previouslyLocked = false;
document.addEventListener('pointerlockchange', () => {
  const now = document.pointerLockElement === canvas;
  if (!now) {
    if (previouslyLocked && !unlockingMap && phase === 'walk') pause();
    unlockingMap = false;
  }
  previouslyLocked = now;
});
canvas.addEventListener('pointerdown', (e) => {
  if (phase === 'walk') {
    downPointer = e.pointerId;
    if (!document.pointerLockElement) canvas.setPointerCapture(e.pointerId);
  }
});
window.addEventListener('pointermove', (e) => {
  if (document.pointerLockElement === canvas || e.pointerId === downPointer)
    look(e.movementX, e.movementY);
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerId === downPointer) downPointer = null;
});
canvas.addEventListener('pointercancel', () => (downPointer = null));
canvas.addEventListener('wheel', (e) => {
  if (phase !== 'walk' || e.ctrlKey) return;
  e.preventDefault();
  actor.cameraDistance = changeZoom(actor.cameraDistance, wheelFactor(e), CAMERA_DISTANCE.min, CAMERA_DISTANCE.max);
}, { passive: false });
$('map-button').addEventListener('wheel', (e) => {
  if (phase !== 'walk' || overlay || e.ctrlKey) return;
  e.preventDefault();
  zoomMap(false, wheelFactor(e));
}, { passive: false });
function mapPointer(event: MouseEvent): Point {
  const bounds = bigMap.getBoundingClientRect();
  return [(event.clientX - bounds.left) * bigMap.width / bounds.width,
    (event.clientY - bounds.top) * bigMap.height / bounds.height];
}
bigMap.addEventListener('wheel', (event) => {
  if (overlay !== 'atlas' || event.ctrlKey) return;
  event.preventDefault();
  zoomMap(true, wheelFactor(event), mapPointer(event));
}, { passive: false });
let mapDrag: { pointer: number; point: Point } | undefined;
bigMap.onpointerdown = (event) => {
  if (event.button !== 0 || mapDrag) return;
  mapDrag = { pointer: event.pointerId, point: mapPointer(event) };
  bigMap.setPointerCapture(event.pointerId);
};
bigMap.onpointermove = (event) => {
  if (mapDrag?.pointer !== event.pointerId || overlay !== 'atlas') return;
  const point = mapPointer(event);
  if (point[0] !== mapDrag.point[0] || point[1] !== mapDrag.point[1]) atlasFollowPlayer = false;
  regionalAtlas?.view.pan(point[0] - mapDrag.point[0], point[1] - mapDrag.point[1]);
  mapDrag.point = point;
};
bigMap.onlostpointercapture = (event) => {
  if (mapDrag?.pointer === event.pointerId) mapDrag = undefined;
};
bigMap.onkeydown = (event) => {
  const offset: Record<string, Point> = { ArrowLeft: [54, 0], ArrowRight: [-54, 0], ArrowUp: [0, 54], ArrowDown: [0, -54] };
  const step = offset[event.key];
  if (!step) return;
  event.preventDefault();
  event.stopPropagation();
  atlasFollowPlayer = false;
  regionalAtlas?.view.pan(...step);
};
$('map-overview').onclick = () => {
  atlasFollowPlayer = atlasResetCity = false;
  regionalAtlas?.view.reset();
  sessionLog.event('atlas', { action: 'open-oblast' });
  refreshMap();
};
$('map-player').onclick = () => {
  atlasFollowPlayer = atlasResetCity = true;
  sessionLog.event('atlas', { action: 'find-player' });
  refreshMap();
};
$('atlas-bus-routes').onclick = () => {
  if (!regionalAtlas?.hasBusRoutes) return;
  regionalAtlas.setBusRoutesVisible(!regionalAtlas.busRoutesVisible);
  $('atlas-bus-routes').setAttribute('aria-pressed', String(regionalAtlas.busRoutesVisible));
  show('atlas-bus-legend', regionalAtlas.busRoutesVisible);
  refreshMap();
};
$<HTMLInputElement>('diagnostics-setting').onchange = (event) => {
  diagnosticsEnabled = (event.currentTarget as HTMLInputElement).checked;
  if (!diagnosticsEnabled) {
    clearUnlimitedSprint();
    turboEnabled = false;
  }
  frameProfile.setSessionSink(diagnosticsEnabled ? sessionLog : undefined);
  sessionLog.event('settings', { action: 'debug', enabled: diagnosticsEnabled });
  try { localStorage.setItem('nsk.diagnostics', diagnosticsEnabled ? 'on' : 'off'); } catch {}
  renderUi();
};
window.addEventListener('blur', () => {
  clearInput();
  if (phase === 'walk') pause();
});
document.addEventListener('visibilitychange', () => {
  sessionLog.event('visibility', { hidden: document.hidden });
  sessionLog.breakFrames();
  if (document.hidden) {
    sessionLog.flush();
    clearInput();
    if (phase === 'walk') pause();
    saveLocal();
  }
  lastFrame = 0;
});
window.addEventListener('pagehide', saveLocal);
window.addEventListener('pagehide', sessionLog.flush);
const stick = $('stick');
function moveStick(e: PointerEvent) {
  const r = stick.getBoundingClientRect(),
    dx = (e.clientX - r.x - r.width / 2) / 32,
    dy = (e.clientY - r.y - r.height / 2) / 32,
    n = Math.max(1, Math.hypot(dx, dy));
  stickX = dx / n;
  stickY = -dy / n;
  (stick.firstElementChild as HTMLElement).style.transform =
    'translate(' + stickX * 23 + 'px,' + -stickY * 23 + 'px)';
}
stick.onpointerdown = (e) => {
  stickPointer = e.pointerId;
  stick.setPointerCapture(e.pointerId);
  moveStick(e);
};
stick.onpointermove = (e) => {
  if (stickPointer === e.pointerId) moveStick(e);
};
stick.onlostpointercapture = () => {
  stickPointer = null;
  stickX = stickY = 0;
  stick.firstElementChild?.removeAttribute('style');
};
$('walk-slow').onpointerdown = (e) => {
  walkHeld = true;
  $('walk-slow').setPointerCapture(e.pointerId);
};
$('walk-slow').onlostpointercapture = () => (walkHeld = false);
function rightNearbyCar() {
  if (phase !== 'walk' || overlay) return;
  const accepted = !seating.occupied && city.rightOverturnedCar(actor);
  if (diagnosticsEnabled) sessionLog.event('debug-action', { action: 'right-car', accepted });
  if (accepted) feedback(locale === 'ru' ? 'Машина подтолкнута.' : 'Car pushed.');
}
$('interact').onclick = () => {
  if ($('interact').dataset.rightCar === 'true') rightNearbyCar();
  else interactQueued = true;
};
$('seat-action').onclick = () => (seatQueued = true);
$('air-engine').onclick = () => city.aircraftEngine();
for (const [id, key] of [['air-up','ShiftLeft'],['air-down','ControlLeft'],['air-left','KeyZ'],['air-right','KeyX'],['accelerate', 'KeyW'], ['reverse', 'KeyS'], ['brake', 'Space']] as const) {
  const button = $(id);
  button.onpointerdown = (e) => {
    e.preventDefault();
    keys.add(key);
    button.setPointerCapture(e.pointerId);
  };
  button.onlostpointercapture = () => keys.delete(key);
}
function captureDiagnosticState(activity: CityActivity) {
  const { passenger, driving, pedestrianPhysics } = activity;
  const aircraft = city.aircraft();
  const position = aircraft.occupied ? aircraft : passenger.vehiclePose ?? actor;
  const nearby = (pose: { x: number; z: number }) =>
    (pose.x - position.x) ** 2 + (pose.z - position.z) ** 2 < 90 ** 2;
  let carsNearby = 0, stoppedCars = 0, busesNearby = 0, stoppedBuses = 0, openBuses = 0;
  for (const car of view?.trafficCars() ?? []) if (car.active && nearby(car)) {
    carsNearby++;
    if (Math.abs(car.speed) < .3) stoppedCars++;
  }
  for (const bus of activity.scheduledBuses) if (bus.active && nearby(bus.pose)) {
    busesNearby++;
    if (Math.abs(bus.speed) < .3) stoppedBuses++;
    if (bus.open) openBuses++;
  }
  const stream = region.metrics, physics = city.physics;
  return {
    phase, overlay, mode: aircraft.occupied ? 'pilot' : driving.occupied ? 'driver' : activity.railRide ? 'rail' : passenger.scene, passengerZone: activity.railRide ? 'onboard' : passenger.state.zone,
    x: position.x, z: position.z, y: activity.railRide?.world.y ?? (aircraft.occupied ? aircraft.y : pedestrianPhysics?.foot.y ?? driving.physical?.position.y ?? null),
    speed: activity.railRide ? activity.railRide.train.speed : driving.occupied ? driving.speed : passenger.scene === 'street' ? lastSpeed :
      passenger.scene === 'bus' ? passenger.passengerBusPhysical?.speed ?? null : null,
    cameraYaw: actor.cameraYaw, cameraPitch: actor.cameraPitch, cameraDistance: actor.cameraDistance,
    squatting: !!actor.squatting, unlimitedSprint, tick: actor.tick, nativeTicks: physics?.engine.ticks ?? 0,
    regionalResident: region.resident.size, regionalLoaded: stream.fetched, regionalEvictions: stream.evictions,
    regionalFailures: stream.failures, regionalBytes: stream.fetchedBytes,
    overviewResident: region.overview.resident.size, overviewFailures: region.overview.metrics.failures,
    carsNearby, stoppedCars, busesNearby, stoppedBuses, openBuses,
    upright: driving.physical?.upright ?? null, pedestrianMode: pedestrianPhysics?.mode ?? null,
  };
}

let lastDiagnosticMode = '', lastDiagnosticFall = false, lastDiagnosticRollover = false, lastDiagnosticImpact = -Infinity;
function recordGameplayDiagnostics(time: number, activity: CityActivity, impact: number) {
  const { passenger, driving, pedestrianFall } = activity;
  const mode = city.aircraft().occupied ? 'pilot' : driving.occupied ? 'driver' : passenger.scene;
  if (mode !== lastDiagnosticMode) {
    lastDiagnosticMode = mode;
    sessionLog.event('phase', { action: 'change-mode', mode, zone: passenger.state.zone });
  }
  const rolled = driving.occupied && !!driving.physical && driving.physical.upright < .65;
  if (rolled && !lastDiagnosticRollover)
    sessionLog.event('physics', { action: 'rollover', x: actor.x, z: actor.z, speed: driving.speed });
  lastDiagnosticRollover = rolled;
  if (pedestrianFall && !lastDiagnosticFall)
    sessionLog.event('physics', { action: 'pedestrian-fall', x: actor.x, z: actor.z, speed: pedestrianFall.speed });
  lastDiagnosticFall = !!pedestrianFall;
  if (impact > .35 && time - lastDiagnosticImpact > 650) {
    lastDiagnosticImpact = time;
    sessionLog.event('traffic', { action: 'vehicle-impact', x: actor.x, z: actor.z, impact });
  }
  if (sessionLog.wantsState(time)) sessionLog.state(captureDiagnosticState(activity));
}

function streamRegion(focus:{x:number;z:number}) {
  const aircraft=(city as typeof city & {aircraft?:()=>RegionalFlight & {x:number;z:number;occupied:boolean;grounded:boolean}}).aircraft?.();
  if (aircraft?.occupied && !aircraft.grounded) region.update(aircraft.x,aircraft.z,aircraft);
  else region.update(focus.x,focus.z);
}
function frame(time: number) {
  requestAnimationFrame(frame);
  if (!view || document.hidden) return;
  sessionLog.frame(time, phase === 'walk');
  frameProfile.begin(time);
  const elapsed = lastFrame ? (time - lastFrame) / 1000 : 0;
  const dt = Math.min(.1, elapsed);
  lastFrame = time;
  const playing = phase === 'walk';
  let speed = lastSpeed;
  let vehicleImpact = 0;
  let simulated = 0;
  if (playing) {
    const streamAt = frameProfile.stamp();
    const focus = city.travelPose(actor);
    streamRegion(focus);
    frameProfile.record('regionUpdate', streamAt);
    const simulationAt = frameProfile.stamp();
    const simStart = performance.now();
    // Keep fixed-step gameplay near wall time during GPU-bound slow frames
    // (up to 0.2 s / 12 ticks) while capping simulation CPU work after 6 ticks
    // at 100 ms so CPU-bound devices cannot enter a catch-up spiral.
    accumulator = Math.min(accumulator + Math.min(.2, elapsed), .2);
    let ticksThisFrame = 0;
    while (accumulator >= tickLength) {
      if (ticksThisFrame >= 6 && performance.now() - simStart >= 100) {
        accumulator = 0;
        break;
      }
      ticksThisFrame++;
      if (ticksThisFrame === 1) city.physics?.setClimate(view.environment.getClimate());
      let seatedStopRequest = false;
      if (seatQueued || seating.occupied) {
        const activity = city.activity(actor);
        const context = seatContext(activity);
        const position = activity.passenger.scene === 'street' ? actor : activity.passenger.state;
        seating.step(tickLength, context, !eligibleForSeat(activity), activity.passenger.scene === 'street' ? undefined : position);
        seatedStopRequest = activity.passenger.action === 'request-stop';
        if (seatQueued) {
          if (activity.railRide) city.toggleRailSeat();
          else if (activity.tramRide) city.toggleTramSeat();
          else seating.toggle(seatCandidate(activity), position, context);
        }
        seatQueued = false;
      }
      if (interactQueued && (!seating.occupied || seatedStopRequest)) {
        interactQueued = false;
        const outcome = city.interact(actor, view);
        if (outcome === 'cannot-exit-aircraft') feedback(flightLabels[locale].denied);
        if (outcome === 'cannot-exit-bus') feedback(t().passengerActions['cannot-exit-bus']);
        if (outcome === 'cannot-exit-car') feedback(t().cannotExitCar);
        if (outcome !== 'none' && outcome !== 'wait' && outcome !== 'cannot-exit-car') {
          groundAt = -1;
          refreshMap();
          refreshMovement();
        }
      }
      const shiftHeld = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const pilot=city.aircraft().occupied ? pilotControls(keys,actor,tickLength,stickX,stickY) : undefined;
      const input = {
        forward:
          +keys.has('KeyW') -
          +keys.has('KeyS') +
          (+keys.has('ArrowUp') - +keys.has('ArrowDown')) +
          stickY,
        side: +keys.has('KeyD') - +keys.has('KeyA') + stickX,
        turn: +keys.has('ArrowRight') - +keys.has('ArrowLeft'),
        run: !shiftHeld && !walkHeld,
        jump: jumpQueued,
        sprint: sprintQueued,
        unlimitedSprint: unlimitedSprint && !actor.squatting,
        squat: squatQueued,
      };
      jumpQueued = sprintQueued = squatQueued = interactQueued = false;
      if (input.forward || input.side || input.jump) seating.requestRise();
      const seatPose = seating.pose();
      if (seatPose?.kind === 'street' && city.physics && 'placeSeatedPedestrian' in city.physics) {
        const physics = city.physics as typeof city.physics & {
          placeSeatedPedestrian(x: number, z: number, yaw: number, feetY?: number): boolean;
        };
        if (!physics.placeSeatedPedestrian(seatPose.x, seatPose.z, seatPose.yaw, seatPose.motion ? seatPose.floor : undefined))
          seating.clear();
      }
      const movement = seating.occupied
        ? { side: 0, forward: 0, turn: input.turn, run: false, squat: false, jump: false, sprint: false } : input;
      speed = city.tick(actor, movement, {
        throttle: +keys.has('KeyW') - +keys.has('KeyS') + (+keys.has('ArrowUp') - +keys.has('ArrowDown')),
        steer: Math.max(-1, Math.min(1, input.side)),
        brake: Number(keys.has('Space')),
        handbrake: Number(shiftHeld),
        turbo: diagnosticsEnabled && turboEnabled,
      }, tickLength, view, pilot);
      vehicleImpact = Math.max(vehicleImpact, city.drivingTelemetry().impact);
      lastSpeed = speed;
      accumulator -= tickLength;
      simulated += tickLength;
      frameProfile.tick();
      sessionLog.tick();
    }
    frameProfile.record('simulation', simulationAt);
    const hudAt = frameProfile.stamp();
    if (groundAt < 0 || time - groundAt > 220) {
      lastSoundGround = city.surfaceAt(actor).ground(actor.x, actor.z);
      const nearest = view.trafficObstacles().reduce((best, car) =>
        Math.min(best, (actor.x-car.x)**2+(actor.z-car.z)**2), 45*45);
      streetTrafficProximity = 1 - Math.sqrt(nearest)/45;
      groundAt = time;
    }
    const driving = city.driving();
    const mapSpeed = city.aircraft().occupied ? Math.hypot(city.aircraft().velocityX,city.aircraft().velocityZ) : driving.occupied ? Math.hypot(driving.speed, driving.dynamics?.lateralSpeed ?? 0) : 0;
    const previousScale = minimapAutoScale;
    minimapAutoScale = easeMinimapScale(previousScale, mapSpeed, dt);
    if (time - lastMap > 125) {
      lastMap = lastMinimapFrame = time;
      refreshMap(overlay !== 'atlas');
      refreshMovement();
    } else if (!overlay && minimapAutoScale !== previousScale && time - lastMinimapFrame >= 55) {
      lastMinimapFrame = time;
      drawMap(city.activity(actor), mapMarkers());
    }

    frameProfile.record('hud', hudAt);
    if (time - lastAutosave > 15000) {
      lastAutosave = time;
      saveLocal();
    }
  }
  if (playing || redraw) {
    const activity = city.activity(actor);
    if (playing) recordGameplayDiagnostics(time, activity, vehicleImpact);
    if (playing) {
      const { passenger, driving } = activity;
      const inVehicle = !!activity.railRide || activity.aircraft.occupied || driving.occupied || passenger.scene === 'bus' ||
        passenger.scene === 'metro' || passenger.scene === 'tram';
      const vehicleSound = driving.occupied ? { ...city.drivingTelemetry(), speed: driving.speed } : undefined;
      const closestTram = activity.tramRide ? { frame: activity.tramRide.frame, distance: 0 } :
        activity.trams.map(frame => ({ frame, distance: Math.hypot(frame.x-actor.x,frame.z-actor.z) }))
          .filter(candidate => candidate.distance < 58).sort((a,b) => a.distance-b.distance)[0];
      const envStats = view.environment.stats();
      const air = activity.aircraft;
      const airDist = air.occupied ? 0 : Math.hypot(air.x - actor.x, air.y - (actor.rigidFeet ?? 0), air.z - actor.z);
      const nearestRail = activity.railRide
        ? { speedMps: activity.railRide.train.speed, distanceM: 0, aboard: true, wheelDistanceM: activity.railRide.train.distance }
        : activity.railTrains.flatMap(train => train.cars[0] ? [{
            speedMps: train.speed,
            distanceM: Math.hypot(train.cars[0].x - actor.x, train.cars[0].z - actor.z),
            aboard: false,
          }] : []).sort((a, b) => a.distanceM - b.distanceM)[0];
      audio.update(dt, actor.jumpElapsed > 0 || inVehicle ? 0 : speed, lastSoundGround,
        inVehicle || passenger.scene === 'station', streetTrafficProximity, vehicleSound, vehicleImpact,
        passenger, closestTram?.frame, closestTram?.distance, {
          minuteOfDay: envStats.minuteOfDay,
          solarAltitudeDeg: envStats.solarAltitude,
          rainIntensity: envStats.rainIntensity,
          wetness: envStats.wetness,
          windSpeedMps: envStats.windVector.speedMps,
          windGustMps: envStats.windVector.gustMps,
          altitudeAgl: air.occupied ? Math.max(0, air.y - city.surface.elevation(air.x, air.z)) : 0,
          helicopter: { rpm: air.rpm, running: air.running, occupied: air.occupied, distanceM: airDist,
            velocityY: air.velocityY, speedMps: Math.hypot(air.velocityX, air.velocityZ) },
          rail: nearestRail && (nearestRail.aboard || nearestRail.distanceM < 95) ? nearestRail : undefined,
        });
    }
    const eligible = eligibleForSeat(activity);
    const seat = eligible ? seating.pose() : undefined;
    const drawAt = frameProfile.stamp();
    view.draw(actor, speed, playing ? dt : 0, phase === 'title', activity, seat, eligible ? seating.seatAnchor : undefined, simulated);
    frameProfile.record('draw', drawAt);
    if (overlay === 'atlas' && time - lastAtlasFrame >= 32) {
      lastAtlasFrame = time;
      const atlasAt = frameProfile.stamp();
      drawMap(activity, atlasMarkers);
      frameProfile.record('atlasPaint', atlasAt);
    }
    redraw = false;
  }
  frameProfile.end();
}
window.addEventListener('resize', () => (redraw = true));
canvas.addEventListener('webglcontextlost', (e) => {
  sessionLog.event('webgl', { action: 'context-lost' });
  e.preventDefault();
  if (phase === 'walk') pause();
  loadStage = 'firstFrame';
  loadCounts = {};
  loadFailure = 'loadWebGL';
  loadingMonitor?.cancel(new Error('WebGL context lost'));
  phase = 'error';
  pending = null;
  renderUi();
});
canvas.addEventListener('webglcontextrestored', () => sessionLog.event('webgl', { action: 'context-restored' }));
async function boot() {
  sessionLog.event('startup', { action: 'boot' });
  let recordedStage: LoadStage | undefined;
  document.documentElement.dataset.bootStarted = 'true';
  const monitor = createLoadingMonitor((stage, counts) => {
    loadStage = stage;
    loadCounts = counts;
    if (stage !== recordedStage) {
      recordedStage = stage;
      sessionLog.event('loading', { action: 'stage', stage });
    }
    renderLoading();
  });
  loadingMonitor = monitor;
  monitor.update('startup');
  renderUi();
  try {
    await allowLoadingPaint();
    monitor.update('district');
    const worldUrl = (file: string) => new URL(import.meta.env.BASE_URL + 'world/' + file, location.href);
    const read = async <T,>(url: URL): Promise<T> => {
      const response = await fetch(url, { signal: monitor.signal });
      if (!response.ok) throw new Error(`World HTTP ${response.status} for ${url.pathname}`);
      return response.json();
    };
    const districtUrl = worldUrl('p2/manifest.json'), transitUrl = worldUrl('p3/manifest.json');
    const [district, transit] = await monitor.wait(Promise.all([
      loadStreamedSquare(districtUrl, {
        signal: monitor.signal, onPackages: (loaded, total) => monitor.update('district', 'packages', loaded, total),
      }),
      read<{ schemaVersion: number; transit: string; streetPockets: { id: string; url: string }[] }>(transitUrl),
    ]));
    const pocketEntry = transit.streetPockets.find((item) => item.id === 'metro-krasnyi-6');
    if (transit.schemaVersion !== 1 || !pocketEntry) throw new Error('Transit manifest schema');
    const transitFiles = district.runtimeRoads ? 4 : 5;
    let transitLoaded = 0;
    monitor.update('transit', 'records', transitLoaded, transitFiles);
    const transitFile = <T,>(file: Promise<T>) => file.then((value) => {
      monitor.update('transit', 'records', ++transitLoaded, transitFiles);
      return value;
    });
    const [baseNetwork, pocketData, publicTransit, roads, northCorridor] = await monitor.wait(Promise.all([
      transitFile(read<PassengerNetwork & { schemaVersion: number }>(new URL(transit.transit, transitUrl))),
      transitFile(read<Square>(new URL(pocketEntry.url, transitUrl))),
      transitFile(read<PublicTransitNetwork>(worldUrl('transit/network.json')).catch(() => undefined)),
      district.runtimeRoads ? Promise.resolve({ schemaVersion: 1, edges: district.runtimeRoads }) :
        transitFile(read<{ schemaVersion: number; edges: DrivingRoad[] }>(new URL(district.manifest.driving, districtUrl))),
      transitFile(read<NorthCorridor>(worldUrl('transit/north-corridor.json'))),
    ]));
    atlasTransit = publicTransit;
    if (baseNetwork.schemaVersion !== 1 || pocketData.schemaVersion !== 1 || roads.schemaVersion !== 1)
      throw new Error('World activity schema');
    const network={...baseNetwork,metroLines:[dzerzhinskaya]};
    const starter = (district.manifest as typeof district.manifest & {
      starterCar: { id: string; position: Point; headingDeg: number };
    }).starterCar;
    if (!starter?.id || starter.position.length !== 2 || !starter.position.every(Number.isFinite) ||
        !Number.isFinite(starter.headingDeg)) throw new Error('Starter vehicle pose');
    monitor.update('region');
    await allowLoadingPaint();
    const pocket = new StreetMap(pocketData);
    region = await monitor.wait(loadRegionalWorld(worldUrl('region/manifest.json'), district.streetMap, monitor.signal));
    region.onDiagnostic = event => sessionLog.event('stream', { ...event });
    district.streetMap.regional = region;
    const railwayTask=import('../../../packages/world/city-rail-infrastructure').then(({loadCityRailInfrastructure}) =>
      loadCityRailInfrastructure(new URL(import.meta.env.BASE_URL, location.href).href, (x,z) =>
        district.streetMap.legacyCovered(x,z) ? district.streetMap.terrainElevation(x,z) :
          region.tileAt(x,z)?.terrain(x,z) ?? NaN));
    void railwayTask.catch(() => {});
    monitor.update('simulation');
    await allowLoadingPaint();
    const query = new URLSearchParams(location.search);
    const survey = readSurvey(query, query.get('grounded')==='1' ? region.manifest.bounds : district.world.bounds);
    const native = !survey && !query.has('planar') ? await monitor.wait((async () => {
      const [{ CityRigidPhysics }, { initRigidPhysics }] = await Promise.all([
        import('../../../packages/simulation/city-rigid-physics'), import('../../../packages/simulation/rigid-world'),
      ]);
      await initRigidPhysics();
      return CityRigidPhysics;
    })()) : undefined;
    district.streetMap.railway=await monitor.wait(railwayTask);
    city = createCitySession(district, pocket, network, starter, roads.edges, native ? ground =>
      new native(district.streetMap, (x, z) => district.streetMap.legacyCovered(x, z), region, ground.surfaceAt) : undefined,
      publicTransit, northCorridor.roads, northCorridor.paths, true);
    districtDestinations = district.manifest.destinations ?? [];
    actor = spawnWalker(district.streetMap);
    const slotTask = survey ? Promise.resolve(null) :
      loadSlot(WORLD_RELEASE, async (save) => Boolean(await prepareSave(save))).catch(() => null);
    monitor.update('assemble');
    await allowLoadingPaint();
    const scene = await monitor.wait(createSquare(canvas, district.streetMap, survey, { district, pocket, network, publicTransit, northCorridor, region, physics: city.physics,
      takeoverFixture: labMode === 'takeover',
      signal: monitor.signal,
      onAssembly: (loaded, total) => monitor.update('assemble', 'geometry', loaded, total),
      onAssets: (kind, loaded, total) => monitor.update('assets', kind, loaded, total),
    }));
    if (!survey) monitor.update('savedSlot');
    const slot = await monitor.wait(slotTask);
    cached = slot;
    if (slot && !languageChosen) locale = slot.locale;
    view = scene;
    scene.environment.set({quality:lightingQuality}, {immediate:true});
    monitor.update('firstFrame');
    await allowLoadingPaint();
    monitor.signal.throwIfAborted();
    if (survey) {
      document.body.classList.add('survey');
      const renderSurvey = () => scene.draw(actor, 0, 0, true);
      // Reuse one renderer, one texture cache and one read-only survey session.
      const setSurveyPose = async (fields:Record<string,string>) => {
        const grounded = fields.grounded==='1';
        const next=readSurvey(new URLSearchParams({...fields,survey:'1'}),grounded ? region.manifest.bounds : district.world.bounds)!;
        if(grounded) {
          await region.prepare([next]);
          if(!district.streetMap.covered(next.x,next.z))throw new Error('Survey position outside prepared map');
          next.height+=district.streetMap.elevation(next.x,next.z);
        }
        Object.assign(survey,{span:undefined,metro:undefined,metroDoors:undefined},next);
        renderSurvey();
        if(grounded) {
          const optional=scene as typeof scene & {prepareSurveyDetail?:(x:number,z:number)=>Promise<void>};
          await optional.prepareSurveyDetail?.(next.x,next.z);
          // Regional meshes are assembled one tile per frame in the shipping renderer.
          for(let i=0;i<=region.resident.size;i++)renderSurvey();
        }
        return {camera:[scene.camera.position.x,scene.camera.position.y,scene.camera.position.z],stats:scene.stats()};
      };
      Object.defineProperty(window,'nskSetSurveyPose',{value:setSurveyPose});
      Object.defineProperty(window, 'nskSetSurveyEnvironment', { value: (
        patch: Parameters<typeof scene.environment.set>[0], steps = 0, immediate = true,
      ) => {
        scene.environment.set(patch, { immediate });
        if (!steps) renderSurvey();
        for (let i = 0; i < Math.min(steps, 180); i++) scene.draw(actor, 0, 1 / 30, true);
        return scene.stats();
      } });
      if(query.get('grounded')==='1'){
        const fields:Record<string,string>={};query.forEach((v,k)=>{fields[k]=v;});
        await setSurveyPose(fields);
      }
      else renderSurvey();
      show('loading-screen', false);
      window.addEventListener('resize', renderSurvey);
      document.documentElement.dataset.survey = 'ready';
      return;
    }
    scene.draw(actor, 0, 0, true, city.activity(actor));
    const gl = canvas.getContext('webgl2');
    if (gl?.isContextLost()) throw new Error('WebGL context lost');
    if (gl) sessionLog.setRenderer(rendererDetails(gl));
    sessionLog.event('startup', { action: 'ready' });
    redraw = false;
    phase = 'title';
    status();
    const button = $<HTMLButtonElement>('start');
    button.disabled = false;
    renderUi();
    requestAnimationFrame(frame);
    // Read-only observations are available only for the explicit QA launch.
    if (labEnabled) {
      Object.defineProperty(window,'nskSetRoadLightingPass',{value:scene.setRoadLightingPass,configurable:true});
      Object.defineProperty(window,'nskTramSeatContacts',{value:()=>view?.tramSeatContacts(),configurable:true});
      Object.defineProperty(window, 'nskProbe', {
        value: () => {
          const walkingGround = city.surfaceAt(actor).elevation(actor.x, actor.z);
          const activity = city.activity(actor);
          const railInfra = city.surface.railway, bridge = railInfra?.ways.get(25770565);
          const bridgePoint = bridge && activity.railRide && railInfra?.project(bridge,activity.railRide.car.x,activity.railRide.car.z);
          const deck = !activity.railRide && railInfra?.platformAt(actor.x,actor.z,(actor.rigidFeet??Infinity)+.04);
          const fixture = labMode === 'takeover' && view?.trafficCars().at(-1);
          const takeover = fixture && view ? {
            fixture: { ...fromTrafficLocal(fixture, -1.65, 0.28), yaw: fixture.yaw, index: view.trafficCars().length - 1 },
            driver: activity.departingDriver,
            starter: city.starterDriving(),
            action: city.carAction(actor, view),
            transitAction: activity.passenger.action,
          } : undefined;
          const naturalTraffic = labMode === 'takeover-natural' && view ? view.trafficCars().flatMap((car, index) => {
            if (!car.active || !car.steeringSide || Math.hypot(actor.x - car.x, actor.z - car.z) > 120) return [];
            const door = fromTrafficLocal(car, driverSide(car.steeringSide) * 1.54, 0.28);
            const atDoor = { ...actor, ...door, jumpElapsed: 0, vehicleRide: undefined, dropping: undefined, squatting: false };
            const eligible = canTakeTrafficCar(car) && city.carAction(atDoor, view) === 'takeover' &&
              city.activity(atDoor).passenger.action === 'none';
            return [{ index, ...door, yaw: car.yaw, speed: car.speed, eligible }];
          }) : undefined;
          const parkedApproaches = labMode === 'parking' && view ? view.parkedTrafficCars().flatMap((car,index) => {
            if (!car.active) return [];
            return [-1,1].flatMap(side => {
              const door=fromTrafficLocal(car,side*1.56,.28), start=fromTrafficLocal(car,side*2.55,.28);
              const yaw=Math.atan2(door.x-start.x,door.z-start.z);
              const atDoor={...actor,...door,jumpElapsed:0,vehicleRide:undefined,dropping:undefined,squatting:false};
              if (![0,.25,.5,.75,1].every(t=>city.surface.open(
                start.x+(door.x-start.x)*t,start.z+(door.z-start.z)*t,.29)) ||
                city.carAction(atDoor,view)!=='enter') return [];
              return [{index,model:car.model ?? 0,door,start,yaw}];
            });
          }) : undefined;
          return {
            seating: seating.pose(),
            peopleTrace: view?.peopleTrace(),
            streetCharacterTrace: [...(activity.streetCharacters ?? [])].map(([id, frame]) => ({ id, ...frame })),
            seatCandidate: seatCandidate(activity),
            seatEligible: eligibleForSeat(activity),
            seatQueued,
            streetSeats: view?.streetSeats,
            stopShelters: view?.stopShelters(),
            buses: activity.scheduledBuses.flatMap((bus, slot) => bus.active ? [{
              slot, pose: bus.pose, route: bus.routeNumber, destination: bus.destination,
              partial: bus.partial, speed: bus.speed, open: bus.open,
            }] : []),
            transitAction: activity.passenger.action,
            tramRide: activity.tramRide,
            railRide: activity.railRide,
            railDispatch: city.railSnapshot()?.service,
            railSeatAvailable: activity.railSeatAvailable,
            railCarVisible: activity.railRide && view?.railCarVisible(activity.railRide.car.id),
            railBridge: bridgePoint && bridge && bridgePoint.distance < 2.5 &&
              bridgePoint.s > .07 * bridge.length && bridgePoint.s < .93 * bridge.length,
            railTrains: activity.railTrains,
            railBoarding: city.railBoardingHint(actor),
            railStandingPlatform: deck && Math.abs((actor.rigidFeet??deck.y)-deck.y)<=.04 ? deck.platform.id : undefined,

            trams: activity.trams.map(frame => ({ ...frame, usableDoors: tramBoarding(frame, {
              height: (x,z) => city.surface.elevation(x,z), covered: (x,z) => city.surface.covered(x,z),
              open: (x,z,radius) => city.surface.open(x,z,radius),
            }) })),
            tramLegacyCovered: activity.tramRide ? city.surface.legacyCovered(activity.tramRide.frame.x,activity.tramRide.frame.z) : undefined,
            takeover,
            naturalTraffic,
            parkedApproaches,
            parkedAction: labMode === 'parking' ? city.carAction(actor,view) : undefined,
            naturalDriver: labMode === 'takeover-natural' ? activity.departingDriver : undefined,
            regional: { ...region.metrics, oblast: region.oblast?.metrics, resident: [...region.resident.keys()],
              flight: region.flightView, overview: { ...region.overview.metrics, resident: [...region.overview.resident.keys()] } },
            phase, overlay, locale, ...actor, ...view?.stats(), selected,
            jumpHeight: jumpHeight(actor), walkingGround, walkingFeet: walkerFeetHeight(actor, walkingGround),
            speed: lastSpeed, atlasZoom: regionalAtlas?.view.zoom ?? 1, atlasCenter: regionalAtlas?.view.center,
            atlasFollowPlayer,
            minimapZoom, minimapAutoScale, mapTransparency, diagnosticsEnabled,
            cameraPosition: view?.camera.position.toArray(),
            cameraProjection: view?.camera.projectionMatrix.toArray(),
            cameraView: view?.camera.matrixWorldInverse.toArray(),
            aircraft: { ...city.aircraft() }, driving: city.driving(), vehicleTelemetry: city.drivingTelemetry(),
            cityPhysics: city.physics?.report(),
            physicalDrive: activity.driving.physical,
            restoredDriving: labRestoredDriving,
            restoredPassenger: labRestoredPassenger, pedestrianPhysics: city.physics?.pedestrianFrame(), saveImportError: labSaveImportError,
            passenger: city.passenger(), grid: activity.grid,
          };
        },
        configurable: true,
      });
    }
  } catch (error) {
    console.error(error);
    monitor.cancel(new Error('Startup failed'));
    if (phase !== 'error') {
      loadFailure = monitor.timedOut ? 'loadStalled' : error instanceof Error && /webgl/i.test(error.message) ? 'loadWebGL' : 'loadError';
    }
    phase = 'error';
    sessionLog.event('startup', { action: 'failed', stage: loadStage, type: diagnosticError(error), reason: loadFailure });
    $<HTMLButtonElement>('start').disabled = false;
    renderUi();
  } finally {
    monitor.close();
    loadingMonitor = undefined;
  }
}
audio.setPaused(true);
audio.setVolume(soundVolume);
audio.setEnabled(enabled);
void boot();
