import './style.css';
import { DrivingStreetLabel } from './driving-street';
import { readSurvey } from '../../../packages/world/survey';
import { StreetMap, WORLD_RELEASE, goal, type Square, type Point } from '../../../packages/world/area';
import { loadStreamedSquare, type DistrictDestination } from '../../../packages/world/streamed-square';
import { CAMERA_DISTANCE, spawnWalker, angle, jumpHeight, type Walker } from '../../../packages/simulation/walk';
import { createCitySession, type DrivingRoad } from '../../../packages/simulation/city-session';
import type { PassengerNetwork } from '../../../packages/simulation/passenger';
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
import { createSquare } from '../../../packages/render/square';
import { paintMap, paintInteriorMap, places, names, type MapMarker } from './atlas';
import { strings } from './strings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('world'),
  file = $<HTMLInputElement>('file');
type Phase = 'loading' | 'title' | 'walk' | 'pause' | 'error';
let phase: Phase = 'loading',
  overlay: 'atlas' | 'credits' | null = null;
let locale: SaveLocale = 'ru',
  languageChosen = false,
  enabled = true;
try {
  const savedLanguage = localStorage.getItem('nsk.language');
  if (savedLanguage === 'ru' || savedLanguage === 'en') {
    locale = savedLanguage;
    languageChosen = true;
  }
  enabled = localStorage.getItem('nsk.sound') !== 'off';
} catch {}
function chooseLanguage(value: SaveLocale) {
  locale = value;
  languageChosen = true;
  try {
    localStorage.setItem('nsk.language', locale);
  } catch {}
}
const t = () => strings[locale],
  audio = new StreetAudio(),
  keys = new Set<string>();
let city: ReturnType<typeof createCitySession>, actor: Walker, view: Awaited<ReturnType<typeof createSquare>> | undefined;
let districtDestinations: DistrictDestination[] = [];
let cached: SaveSnapshot | null = null,
  pending: SaveSnapshot | null = null,
  temporary = false,
  offerTemporary = false,
  storageWarning = false,
  importing = false;
let selected: string | null = null,
  arrived = false,
  lastMap = 0,
  lastFrame = 0,
  accumulator = 0,
  lastAutosave = 0;
let lastSpeed = 0,
  redraw = true,
  stickX = 0,
  stickY = 0,
  jog = false,
  jumpQueued = false,
  sprintQueued = false,
  interactQueued = false,
  downPointer: number | null = null,
  stickPointer: number | null = null;
let noticeTimer = 0,
  lastSoundGround: 'grass' | 'paving' | 'asphalt' = 'paving',
  groundAt = -1;
let streetTrafficProximity = 0;
let atlasZoom = 1,
  minimapZoom = 1;
const tickLength = 1 / 60;
const coarse = matchMedia('(pointer: coarse)').matches;
function label(id: string, value: string) {
  $(id).textContent = value;
}
function show(id: string, on: boolean) {
  $(id).hidden = !on;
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
  jog = false;
  jumpQueued = sprintQueued = false;
  interactQueued = false;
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
  const labels = [l.walkControl, l.runControl, l.sprint, l.jump, l.interact, l.look, l.zoom, l.map, l.pause];
  const shortcuts = ['WASD', 'Shift', 'R', l.space, 'E', l.mouse, l.wheel, 'M', 'Esc'];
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
  show('sheet', phase !== 'walk' && !overlay);
  show('hud', phase === 'walk' && !overlay);
  show('atlas', overlay === 'atlas');
  show('credits', overlay === 'credits');
  show('pause', phase === 'walk' && !overlay);
  show('brand', phase !== 'pause');
  show('pause-title', phase === 'pause');
  show('save', phase === 'pause' && !pending);
  show('import-card', !!pending);
  show('start', !pending);
  show('load', !!view && !pending);
  show('guide', !pending);
  label('lang', locale === 'ru' ? 'English' : 'Русский');
  label('sound', enabled ? l.soundOn : l.soundOff);
  label('scene-label', l.scene);
  label('pause-title', l.pause);
  label('intro', phase === 'pause' ? l.pausedText : l.intro);
  label('start', phase === 'error' ? l.retry : phase === 'pause' || cached ? l.resume : l.start);
  label('save', l.save);
  label('load', l.load);
  label('pause', l.pause + '  Esc');
  show('legal', phase !== 'walk' && !overlay);
  label('credits-button', l.credits);
  label('credits-heading', l.creditTitle);
  label('district', l.area);
  label('location-name', actor && city.surfaceAt(actor) === city.pocket ? l.krasnyi : l.location);
  label('atlas-title', l.place);
  label('map-caption', l.map + '  M');
  const atlasState = actor ? city.passenger() : null;
  label('atlas-eyebrow', atlasState?.mode === 'bus' ? l.busInterior
    : atlasState?.mode === 'metro' ? l.metroInterior
    : actor && city.surfaceAt(actor) === city.pocket ? l.krasnyi : l.walk);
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
  label('jog', l.runControl);
  label('jump', l.jump);
  label('sprint', l.sprint);
  $('map-zoom-in').setAttribute('aria-label', l.zoomIn);
  $('map-zoom-out').setAttribute('aria-label', l.zoomOut);
  if (phase === 'loading') status(l.loading);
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
  if (phase === 'error') status(l.failure);
  $('stops').replaceChildren();
  const routes: Readonly<Partial<Record<string, string>>> = l.atlasRoutes;
  for (const [i, marker] of mapMarkers().entries()) {
    const route = routes[marker.id];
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
  controls();
  if (actor) {
    refreshMap();
    refreshMovement();
  }
}
function mapMarkers(): MapMarker[] {
  if (!actor || !city || city.passenger().zone !== 'street') return [];
  const l = t(), { network } = city;
  if (city.surfaceAt(actor) === city.pocket)
    return [{ id: 'krasnyi', label: l.krasnyiExit, point: network.metro.stops[1].position }];
  const car = city.driving();
  return [
    ...places.map((id) => ({ id, label: names[locale][id], point: goal(city.surface.data, id) })),
    { id: 'car', label: l.car, point: [car.x, car.z] },
    { id: 'bus', label: l.busStop, point: network.bus.stops[0].boarding ?? network.bus.stops[0].position },
    { id: 'bus-destination', label: l.transitStops['Кинотеатр Маяковского'],
      point: network.bus.stops[1].boarding ?? network.bus.stops[1].position },
    { id: 'krasnyi', label: l.krasnyiExit, point: network.metro.stops[1].position },
    ...districtDestinations.map((place) => ({ id: place.id, label: place[locale], point: place.position })),
  ];
}
function refreshMap() {
  const wide = overlay === 'atlas';
  const markers = mapMarkers();
  const activity = city.activity(actor);
  if (wide || (phase === 'walk' && !overlay)) {
    const element = $<HTMLCanvasElement>(wide ? 'bigmap' : 'minimap');
    const zoom = wide ? atlasZoom : minimapZoom;
    if (activity.passenger.scene !== 'street') paintInteriorMap(element, activity.passenger, zoom);
    else {
      const pose = activity.passenger.vehiclePose ?? actor;
      const activeMap = city.surfaceAt(pose);
      paintMap(element, activeMap.data, pose, wide, selected, zoom, markers);
    }
  }
  const target = markers.find((marker) => marker.id === selected);
  show('target', !!target);
  if (!target) return;
  const [x, z] = target.point,
    dist = Math.hypot(actor.x - x, actor.z - z);
  label('target-name', target.label);
  label('distance', Math.round(dist) + ' ' + t().m);
  if (dist < 3.5 && !arrived && phase === 'walk' && !overlay) {
    arrived = true;
    feedback(t().reached + '. ' + target.label);
  }
}
const streetLabel = new DrivingStreetLabel();
function refreshMovement() {
  const l = t(), activity = city.activity(actor);
  const { driving, passenger } = activity;
  const active = actor.sprintRemaining > 0;
  const seconds = Math.ceil(active ? actor.sprintRemaining : actor.sprintRecovery);
  show('sprint-status', seconds > 0 && !driving.occupied && passenger.scene === 'street');
  if (seconds > 0) label('sprint-status', `${active ? l.sprint : l.recovering} ${seconds} ${l.second}`);
  $<HTMLButtonElement>('sprint').disabled = seconds > 0;
  show('drive-controls', driving.occupied);
  label('accelerate', l.accelerate);
  label('reverse', l.reverse);
  label('brake', l.brake);
  show('walk-controls', !driving.occupied && passenger.scene === 'street');
  const roadName = driving.occupied ? streetLabel.update(city.surfaceAt(actor).data.roads, actor.x, actor.z, performance.now()) : '';
  if (!driving.occupied) streetLabel.reset();
  const location = roadName || (activity.pocket || (passenger.scene === 'station' && passenger.state.station === 1)
    ? l.krasnyi : l.location);
  if ($('location-name').textContent !== location) {
    label('location-name', location);
    if (driving.occupied && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('location-name').animate([{ opacity: 0 }, { opacity: 1 }], 350);
  }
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
  const action = driving.occupied ? (passenger.action === 'exit-bus' ? labels['exit-bus'] : l.exitCar)
    : passenger.action !== 'none' ? labels[passenger.action]
    : passenger.scene === 'street' && city.carNear(actor) ? l.enterCar : '';
  const waiting = passenger.action === 'wait' ? `${action} ${passenger.waitSeconds} ${l.second}` : action;
  show('interact-hint', !!action);
  label('interact-hint', action && !coarse && passenger.action !== 'wait' ? 'E  ' + action : waiting);
  show('interact', !!action && passenger.action !== 'wait');
  label('interact', action);
  const ride = passenger.scene === 'bus' || passenger.scene === 'metro';
  const trip = passenger.state.mode ? city.network[passenger.state.mode] : null;
  const stop = passenger.state.station === 0 && trip && ride ? trip.stops[1].label : passenger.stop;
  const stationLabel = l.transitStops[stop as keyof typeof l.transitStops] ?? stop;
  const guidance = passenger.action !== 'none' ? ''
    : passenger.scene === 'station'
      ? passenger.state.station === 1 ? l.exitAhead
        : passenger.state.zone === 'passage' ? l.platformAhead : l.boardingAhead
      : ride && passenger.doorsOpen ? l.moveToDoor : '';
  const transit = passenger.scene !== 'street'
    ? [passenger.route, stationLabel, ride ? passenger.doorsOpen ? l.doorsOpen : l.doorsClosed : '',
      passenger.state.stopRequested ? l.stopRequested : '', guidance].filter(Boolean).join(' · ')
    : '';
  const display = driving.occupied
    ? (coarse ? l.car : l.driveGuide) + (passenger.action === 'exit-bus' ? (locale === 'ru' ? '   Z/X — поворотники' : '   Z/X — indicators') : '')
    : transit;
  show('mobility-status', !!display);
  label('mobility-status', display);
}
function changeZoom(value: number, factor: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value * factor));
}
function zoomMap(wide: boolean, factor: number) {
  if (wide) atlasZoom = changeZoom(atlasZoom, factor, 0.75, 3);
  else minimapZoom = changeZoom(minimapZoom, factor, 0.5, 3);
  refreshMap();
}
function wheelFactor(e: WheelEvent) {
  const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
  return Math.exp(-Math.max(-240, Math.min(240, e.deltaY * scale)) * 0.002);
}
function snap() {
  return createSnapshot({
    ...actor, locale, worldRelease: WORLD_RELEASE, driving: city.starterDriving(), passenger: city.passenger(),
  });
}
function saveLocal() {
  if (!actor || temporary || importing || !['walk', 'pause'].includes(phase)) return;
  const s = snap();
  cached = s;
  void storeSlot(s).catch(() => {
    if (!storageWarning) {
      storageWarning = true;
      feedback(t().localError);
    }
  });
}
function look(dx: number, dy: number) {
  if (phase !== 'walk' || overlay) return;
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
  overlay = null;
  pending = null;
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
  if (phase !== 'walk' || overlay) return;
  phase = 'pause';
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
  accumulator = 0;
  clearInput();
  audio.setPaused(true);
  unlock();
  renderUi();
}
function closeOverlay() {
  if (!overlay) return;
  overlay = null;
  clearInput();
  audio.setPaused(phase !== 'walk');
  renderUi();
  redraw = true;
  if (phase === 'walk') canvas.focus({ preventScroll: true });
}
function restore(s: SaveSnapshot, prepared: NonNullable<ReturnType<typeof city.prepare>>) {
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
    ...(s.jumpOrigin === undefined ? {} : { jumpOrigin: s.jumpOrigin }),
    ...(s.dropping ? { dropping: true as const } : {}),
    sprintRemaining: s.sprintRemaining,
    sprintRecovery: s.sprintRecovery,
    tick: s.tick,
  };
  if (view) {
    city.restore(prepared, actor, view);
    view.resetCamera();
  }
  cached = s;
  groundAt = -1;
  lastSpeed = Math.hypot(s.velocityX, s.velocityZ);
  arrived = false;
}
$('start').onclick = () => {
  if (phase === 'error') {
    location.reload();
    return;
  }
  if (phase === 'title' && cached) {
    const prepared = city.prepare(cached);
    if (prepared) restore(cached, prepared);
  }
  walk(true);
};
$('pause').onclick = pause;
$('map-button').onclick = () => openOverlay('atlas');
$('map-close').onclick = closeOverlay;
$('map-zoom-in').onclick = () => zoomMap(true, 1.25);
$('map-zoom-out').onclick = () => zoomMap(true, 1 / 1.25);
$('jump').onclick = () => (jumpQueued = true);
$('sprint').onclick = () => (sprintQueued = true);
$('credits-button').onclick = () => openOverlay('credits');
$('credits-close').onclick = closeOverlay;
$('lang').onclick = () => {
  chooseLanguage(locale === 'ru' ? 'en' : 'ru');
  renderUi();
};
$('sound').onclick = () => {
  enabled = !enabled;
  audio.setEnabled(enabled);
  audio.setPaused(phase !== 'walk' || !!overlay || document.hidden);
  if (enabled) audio.activate();
  try {
    localStorage.setItem('nsk.sound', enabled ? 'on' : 'off');
  } catch {}
  renderUi();
};
$('save').onclick = () => {
  const snapshot = snap(),
    url = URL.createObjectURL(new Blob([exportSave(snapshot)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Siberian-Kino_' + snapshot.savedAt.replace(/[:.]/g, '-') + '.nsk-save.json';
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  saveLocal();
  status(t().saved);
};
$('load').onclick = () => {
  file.value = '';
  file.click();
};
file.onchange = async () => {
  const picked = file.files?.[0];
  if (!picked) return;
  try {
    const s = await readSaveFile(picked, WORLD_RELEASE);
    if (!city.prepare(s)) {
      status(t().unsafe);
      return;
    }
    pending = s;
    offerTemporary = false;
    status();
    renderUi();
  } catch {
    status(t().bad);
  }
};
$('cancel').onclick = () => {
  pending = null;
  status();
  renderUi();
};
$('apply').onclick = async () => {
  const s = pending;
  if (!s || importing) return;
  const prepared = city.prepare(s);
  if (!prepared) {
    pending = null;
    renderUi();
    status(t().unsafe);
    return;
  }
  const btn = $<HTMLButtonElement>('apply');
  const cancel = $<HTMLButtonElement>('cancel');
  importing = true;
  btn.disabled = true;
  cancel.disabled = true;
  try {
    if (!offerTemporary) await storeSlot(s);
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
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'Escape') {
    if (e.repeat) return;
    if (overlay) {
      closeOverlay();
      return;
    }
    if (phase === 'walk') {
      e.preventDefault();
      pause();
    } else if (phase === 'pause' && !pending) {
      walk(false);
    }
    return;
  }
  if (e.code === 'KeyM' && !e.repeat) {
    if (overlay === 'atlas') closeOverlay();
    else openOverlay('atlas');
    return;
  }
  if (phase === 'walk' && !overlay && !e.repeat && (e.code === 'KeyZ' || e.code === 'KeyX')) {
    city.setBusSignal(e.code === 'KeyZ' ? -1 : 1);
  }
  if (phase === 'walk' && !overlay && e.code === 'KeyE') {
    e.preventDefault();
    if (!e.repeat) interactQueued = true;
    return;
  }
  if (phase === 'walk' && !overlay && (e.code === 'KeyR' || e.code === 'Space')) {
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    if (e.code === 'Space' && city.driving().occupied) {
      keys.add('Space');
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyR') sprintQueued = true;
    if (e.code === 'Space') jumpQueued = true;
    return;
  }
  if (
    phase === 'walk' &&
    !overlay &&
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
  if (previouslyLocked && !now && phase === 'walk' && !overlay) pause();
  previouslyLocked = now;
});
canvas.addEventListener('pointerdown', (e) => {
  if (phase === 'walk' && !overlay) {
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
  if (phase !== 'walk' || overlay || e.ctrlKey) return;
  e.preventDefault();
  actor.cameraDistance = changeZoom(actor.cameraDistance, wheelFactor(e), CAMERA_DISTANCE.min, CAMERA_DISTANCE.max);
}, { passive: false });
$('map-button').addEventListener('wheel', (e) => {
  if (phase !== 'walk' || overlay || e.ctrlKey) return;
  e.preventDefault();
  zoomMap(false, wheelFactor(e));
}, { passive: false });
$('bigmap').addEventListener('wheel', (e) => {
  if (overlay !== 'atlas' || e.ctrlKey) return;
  e.preventDefault();
  zoomMap(true, wheelFactor(e));
}, { passive: false });
window.addEventListener('blur', () => {
  clearInput();
  if (phase === 'walk' && !overlay) pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearInput();
    if (phase === 'walk' && !overlay) pause();
    saveLocal();
  }
  lastFrame = 0;
});
window.addEventListener('pagehide', saveLocal);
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
$('jog').onpointerdown = (e) => {
  jog = true;
  $('jog').setPointerCapture(e.pointerId);
};
$('jog').onlostpointercapture = () => (jog = false);
$('interact').onclick = () => (interactQueued = true);
for (const [id, key] of [['accelerate', 'KeyW'], ['reverse', 'KeyS'], ['brake', 'Space']] as const) {
  const button = $(id);
  button.onpointerdown = (e) => {
    e.preventDefault();
    keys.add(key);
    button.setPointerCapture(e.pointerId);
  };
  button.onlostpointercapture = () => keys.delete(key);
}
function frame(time: number) {
  requestAnimationFrame(frame);
  if (!view || document.hidden) return;
  const dt = lastFrame ? Math.min(0.1, (time - lastFrame) / 1000) : 0;
  lastFrame = time;
  const playing = phase === 'walk' && !overlay;
  let speed = lastSpeed;
  if (playing) {
    let vehicleImpact = 0;
    accumulator += dt;
    while (accumulator >= tickLength) {
      if (interactQueued) {
        interactQueued = false;
        const outcome = city.interact(actor, view);
        if (outcome === 'cannot-exit-bus') feedback(t().passengerActions['cannot-exit-bus']);
        if (outcome === 'cannot-exit-car') feedback(t().cannotExitCar);
        if (outcome !== 'none' && outcome !== 'wait' && outcome !== 'cannot-exit-car') {
          groundAt = -1;
          refreshMap();
          refreshMovement();
        }
      }
      const shiftHeld = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const input = {
        forward:
          +keys.has('KeyW') -
          +keys.has('KeyS') +
          (+keys.has('ArrowUp') - +keys.has('ArrowDown')) +
          stickY,
        side: +keys.has('KeyD') - +keys.has('KeyA') + stickX,
        turn: +keys.has('ArrowRight') - +keys.has('ArrowLeft'),
        run: shiftHeld || jog,
        jump: jumpQueued,
        sprint: sprintQueued,
      };
      jumpQueued = sprintQueued = false;
      speed = city.tick(actor, input, {
        throttle: +keys.has('KeyW') - +keys.has('KeyS') + (+keys.has('ArrowUp') - +keys.has('ArrowDown')),
        steer: Math.max(-1, Math.min(1, input.side)),
        brake: Number(keys.has('Space')),
        handbrake: Number(shiftHeld),
      }, tickLength, view);
      vehicleImpact = Math.max(vehicleImpact, city.drivingTelemetry().impact);
      lastSpeed = speed;
      accumulator -= tickLength;
    }
    if (groundAt < 0 || time - groundAt > 220) {
      lastSoundGround = city.surfaceAt(actor).ground(actor.x, actor.z);
      const nearest = view.trafficObstacles().reduce((best, car) =>
        Math.min(best, (actor.x-car.x)**2+(actor.z-car.z)**2), 45*45);
      streetTrafficProximity = 1 - Math.sqrt(nearest)/45;
      groundAt = time;
    }
    const passengerZone=city.passenger().zone;
    const driving = city.driving();
    const inVehicle=driving.occupied || passengerZone==='onboard' || passengerZone==='arrived';
    const vehicleSound = driving.occupied ? { ...city.drivingTelemetry(), speed: driving.speed } : undefined;
    audio.update(dt, actor.jumpElapsed>0 || inVehicle ? 0 : speed, lastSoundGround,
      inVehicle || passengerZone!=='street', streetTrafficProximity, vehicleSound, vehicleImpact);
    if (time - lastMap > 125) {
      lastMap = time;
      refreshMap();
      refreshMovement();
    }
    if (time - lastAutosave > 15000) {
      lastAutosave = time;
      saveLocal();
    }
  }
  if (playing || redraw) {
    view.draw(actor, speed, playing ? dt : 0, phase === 'title', city.activity(actor));
    redraw = false;
  }
}
window.addEventListener('resize', () => (redraw = true));
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (phase === 'walk') pause();
  phase = 'error';
  pending = null;
  renderUi();
});
async function boot() {
  renderUi();
  try {
    const worldUrl = (file: string) => new URL(import.meta.env.BASE_URL + 'world/' + file, location.href);
    const read = async <T,>(url: URL): Promise<T> => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`World HTTP ${response.status} for ${url.pathname}`);
      return response.json();
    };
    const districtUrl = worldUrl('p2/manifest.json'), transitUrl = worldUrl('p3/manifest.json');
    const [district, transit] = await Promise.all([
      loadStreamedSquare(districtUrl),
      read<{ schemaVersion: number; transit: string; streetPockets: { id: string; url: string }[] }>(transitUrl),
    ]);
    const pocketEntry = transit.streetPockets.find((item) => item.id === 'metro-krasnyi-6');
    if (transit.schemaVersion !== 1 || !pocketEntry) throw new Error('Transit manifest schema');
    const [network, pocketData, roads] = await Promise.all([
      read<PassengerNetwork & { schemaVersion: number }>(new URL(transit.transit, transitUrl)),
      read<Square>(new URL(pocketEntry.url, transitUrl)),
      district.runtimeRoads ? Promise.resolve({ schemaVersion: 1, edges: district.runtimeRoads }) :
        read<{ schemaVersion: number; edges: DrivingRoad[] }>(new URL(district.manifest.driving, districtUrl)),
    ]);
    if (network.schemaVersion !== 1 || pocketData.schemaVersion !== 1 || roads.schemaVersion !== 1)
      throw new Error('World activity schema');
    const starter = (district.manifest as typeof district.manifest & {
      starterCar: { id: string; position: Point; headingDeg: number };
    }).starterCar;
    if (!starter?.id || starter.position.length !== 2 || !starter.position.every(Number.isFinite) ||
        !Number.isFinite(starter.headingDeg)) throw new Error('Starter vehicle pose');
    const pocket = new StreetMap(pocketData);
    city = createCitySession(district, pocket, network, starter, roads.edges);
    districtDestinations = district.manifest.destinations ?? [];
    actor = spawnWalker(district.streetMap);
    const survey = readSurvey(new URLSearchParams(location.search), district.world.bounds);
    const [scene, slot] = await Promise.all([
      createSquare(canvas, district.streetMap, survey, { district, pocket, network }),
      survey ? null : loadSlot(WORLD_RELEASE, (save) => Boolean(city.prepare(save))).catch(() => null),
    ]);
    cached = slot;
    if (slot && !languageChosen) locale = slot.locale;
    view = scene;
    if (survey) {
      document.body.classList.add('survey');
      const renderSurvey = () => scene.draw(actor, 0, 0, true);
      // Reuse one renderer, one texture cache and one read-only survey session.
      Object.defineProperty(window,'nskSetSurveyPose',{value:(fields:Record<string,string>)=>{
        const next=readSurvey(new URLSearchParams({...fields,survey:'1'}),district.world.bounds);
        Object.assign(survey,next);
        renderSurvey();
      }});
      renderSurvey();
      window.addEventListener('resize', renderSurvey);
      document.documentElement.dataset.survey = 'ready';
      return;
    }
    phase = 'title';
    status();
    const button = $<HTMLButtonElement>('start');
    button.disabled = false;
    renderUi();
    requestAnimationFrame(frame);
    // Read-only observations are available only for the explicit QA launch.
    if (new URL(location.href).searchParams.has('lab')) {
      Object.defineProperty(window, 'nskProbe', {
        value: () => ({
          phase, overlay, locale, ...actor, ...view?.stats(), selected,
          jumpHeight: jumpHeight(actor), speed: lastSpeed, atlasZoom, minimapZoom,
          cameraPosition: view?.camera.position.toArray(),
          driving: city.driving(), vehicleTelemetry: city.drivingTelemetry(),
          passenger: city.passenger(), grid: city.activity(actor).grid,
        }),
        configurable: true,
      });
    }
  } catch (error) {
    console.error(error);
    phase = 'error';
    $<HTMLButtonElement>('start').disabled = false;
    renderUi();
  }
}
void boot();
