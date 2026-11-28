export type TransitPoint = [number, number];
export type TransitMode = 'bus' | 'metro';
export type PassengerZone = 'street' | 'passage' | 'platform' | 'onboard' | 'arrived';
export type PassengerAction = 'none' | 'enter-metro' | 'exit-street' | 'wait' | 'board' | 'request-stop' | 'alight';
type PassengerStop = { label: string; position: TransitPoint; boarding?: TransitPoint; streetSpawn?: TransitPoint };
export interface PassengerTrip {
  id: string;
  route: string;
  direction: string;
  stops: [PassengerStop, PassengerStop];
  path: TransitPoint[];
  headway: number;
  dwell: number;
  travelSeconds: number;
}
export type PassengerNetwork = Record<TransitMode, PassengerTrip>;
export interface PassengerSnapshot {
  zone: PassengerZone;
  mode: TransitMode | null;
  routeId: string | null;
  station: 0 | 1;
  clock: number;
  elapsed: number;
  x: number;
  z: number;
  yaw: number;
  stopRequested: boolean;
}
export interface PassengerMotion { side: number; forward: number }
export interface PassengerPoint { x: number; z: number }
export interface PassengerPose extends PassengerPoint { yaw: number }
export interface PassengerPresentation {
  state: PassengerSnapshot;
  scene: 'street' | 'station' | 'bus' | 'metro';
  action: PassengerAction;
  waitSeconds: number;
  direction: string;
  route: string;
  stop: string;
  doorsOpen: boolean;
  progress: number;
  travelSeconds: number;
  vehiclePose: PassengerPose | null;
  busPose: PassengerPose | null;
  busDoorsOpen: boolean;
}

const initial: PassengerSnapshot = {
  zone: 'street', mode: null, routeId: null, station: 0,
  clock: 0, elapsed: 0, x: 0, z: 0, yaw: 0, stopRequested: false,
};
const atPlatform = 14;
const boardingGate = { x: 3.1, z: 25.8 };
const near = (person: PassengerPoint | undefined, [x, z]: TransitPoint, radius: number) =>
  Boolean(person && Math.hypot(person.x - x, person.z - z) <= radius);
const limit = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : 0));

export function stationFloor(z: number) {
  return z < atPlatform ? -3.25 * limit((z - 1.2) / 11.8, 0, 1) : -3.25;
}

function stationOpen(x: number, z: number) {
  if (z < 0.2 || z > 34.8) return false;
  return Math.abs(x) <= (z < 15 ? 1.27 : 4.25);
}

function pathSampler(points: TransitPoint[]) {
  let length = 0;
  const segments = points.slice(1).flatMap(([x, z], i) => {
    const start = points[i], dx = x - start[0], dz = z - start[1], span = Math.hypot(dx, dz);
    if (span < 1e-4) return [];
    const segment = { start, dx, dz, span, from: length };
    length += span;
    return [segment];
  });
  if (!length) throw new Error('Passenger route requires two separate path points');
  return (fraction: number): PassengerPose => {
    const distance = length * limit(fraction, 0, 1);
    const s = segments.find((segment) => segment.from + segment.span > distance) ?? segments[segments.length - 1];
    const t = (distance - s.from) / s.span;
    return { x: s.start[0] + s.dx * t, z: s.start[1] + s.dz * t, yaw: Math.atan2(s.dx, s.dz) };
  };
}

export function createPassenger(network: PassengerNetwork) {
  const busAt = pathSampler(network.bus.path);
  const metroAt = pathSampler(network.metro.path);
  let state: PassengerSnapshot = { ...initial };
  const snapshot = () => ({ ...state });
  const trip = () => network[state.mode ?? 'bus'];
  const cycle = (mode: TransitMode) => state.clock % network[mode].headway;
  const waiting = (mode: TransitMode) => cycle(mode) < network[mode].dwell ? 0 : network[mode].headway - cycle(mode);
  const boardable = () => Math.hypot(state.x - boardingGate.x, state.z - boardingGate.z) <= 1.55;
  const curb = (stop: PassengerTrip['stops'][number]) => stop.boarding ?? stop.position;
  const nearEntrance = (person: PassengerPoint | undefined, stop: PassengerStop) => near(person, stop.position, 2.7) ||
    Boolean(stop.streetSpawn && near(person, stop.streetSpawn, 2.7));

  function streetAction(person?: PassengerPoint): PassengerAction {
    if (network.metro.stops.some((stop) => nearEntrance(person, stop))) return 'enter-metro';
    if (near(person, curb(network.bus.stops[0]), 2.7)) return waiting('bus') ? 'wait' : 'board';
    return 'none';
  }
  function prompt(person?: PassengerPoint): PassengerAction {
    if (state.zone === 'street') return streetAction(person);
    if (state.zone === 'passage' && state.z <= 1.45) return 'exit-street';
    if (state.zone === 'platform' && state.station === 0 && boardable()) return waiting('metro') ? 'wait' : 'board';
    if (Math.abs(state.z) <= 1.42 && (state.zone === 'arrived' || (state.zone === 'onboard' && state.elapsed < 0))) return 'alight';
    if (state.zone === 'onboard' && state.mode === 'bus' && !state.stopRequested) return 'request-stop';
    return 'none';
  }

  function street(stop: PassengerTrip['stops'][number]): PassengerPoint {
    state = { ...initial, clock: state.clock };
    const [x, z] = stop.streetSpawn ?? curb(stop);
    return { x, z };
  }

  function interact(person?: PassengerPoint): { result: PassengerAction; position?: PassengerPoint; snapshot: PassengerSnapshot } {
    const result = prompt(person);
    let position: PassengerPoint | undefined;
    if (result === 'enter-metro') {
      state = { ...initial, clock: state.clock, zone: 'passage', mode: 'metro', routeId: network.metro.id, z: 0.42,
        station: nearEntrance(person, network.metro.stops[1]) ? 1 : 0 };
    } else if (result === 'exit-street') {
      position = street(network.metro.stops[state.station]);
    } else if (result === 'board') {
      const mode = state.zone === 'street' ? 'bus' : 'metro';
      state = { ...initial, clock: state.clock, zone: 'onboard', mode, routeId: network[mode].id,
        elapsed: cycle(mode) - network[mode].dwell, z: -0.65 };
    } else if (result === 'request-stop') {
      state.stopRequested = true;
    } else if (result === 'alight') {
      const arrived = state.zone === 'arrived' ? 1 : 0;
      if (state.mode === 'bus') position = street(network.bus.stops[arrived]);
      else state = { ...initial, clock: state.clock, zone: 'platform', mode: 'metro', routeId: network.metro.id,
        station: arrived, x: boardingGate.x, z: boardingGate.z, yaw: Math.PI };
    }
    return { result, position, snapshot: snapshot() };
  }

  function step(dt: number, motion?: PassengerMotion) {
    if (!Number.isFinite(dt) || dt <= 0) return snapshot();
    dt = Math.min(dt, 0.25);
    state.clock += dt;
    if (state.zone === 'onboard') {
      state.elapsed = Math.min(trip().travelSeconds, state.elapsed + dt);
      if (state.elapsed >= trip().travelSeconds - 1e-9) {
        state.elapsed = trip().travelSeconds;
        state.zone = 'arrived';
        state.station = 1;
      }
    }
    if (!motion || state.zone === 'street') return snapshot();
    const side = limit(motion.side, -1, 1), forward = limit(motion.forward, -1, 1);
    const norm = Math.max(1, Math.hypot(side, forward));
    const dx = -side * (dt * 1.57) / norm, dz = forward * (dt * 1.57) / norm;
    if (Math.abs(dx) + Math.abs(dz) < 1e-6) return snapshot();
    const { x, z } = state;
    if (state.zone === 'passage' || state.zone === 'platform') {
      if (stationOpen(x + dx, z)) state.x += dx;
      if (stationOpen(state.x, z + dz)) state.z += dz;
      state.zone = state.z >= atPlatform ? 'platform' : 'passage';
    } else {
      const bus = state.mode === 'bus';
      state.x = limit(x + dx, bus ? -0.6 : -0.76, bus ? 0.6 : 0.76);
      state.z = limit(z + dz, bus ? -3.45 : -6.7, bus ? 3.4 : 6.7);
    }
    if (x !== state.x || z !== state.z) state.yaw = Math.atan2(state.x - x, state.z - z);
    return snapshot();
  }

  function restore(value: PassengerSnapshot) {
    if (!value || !['street', 'passage', 'platform', 'onboard', 'arrived'].includes(value.zone) ||
        (value.station !== 0 && value.station !== 1) || typeof value.stopRequested !== 'boolean' ||
        ![value.x, value.z, value.yaw, value.clock, value.elapsed].every(Number.isFinite) || value.clock < 0) return false;
    if (value.zone === 'street') {
      if (value.mode !== null || value.routeId !== null || value.station !== 0 || value.elapsed !== 0 || value.stopRequested)
        return false;
    } else {
      if (value.mode !== 'bus' && value.mode !== 'metro') return false;
      const service = network[value.mode];
      if (value.routeId !== service.id || (value.stopRequested && value.mode !== 'bus')) return false;
      if (value.zone === 'passage' || value.zone === 'platform') {
        if (value.mode !== 'metro' || value.elapsed !== 0 || !stationOpen(value.x, value.z) ||
            (value.zone === 'platform') !== (value.z >= atPlatform)) return false;
      } else {
        const bus = value.mode === 'bus';
        if (Math.abs(value.x) > (bus ? 0.6 : 0.76) || value.z < (bus ? -3.45 : -6.7) ||
            value.z > (bus ? 3.4 : 6.7) || value.elapsed < -service.dwell ||
            value.elapsed > service.travelSeconds || (value.zone === 'arrived') !== (value.station === 1) ||
            (value.zone === 'arrived') !== (value.elapsed >= service.travelSeconds)) return false;
      }
    }
    state = { zone: value.zone, mode: value.mode, routeId: value.routeId, station: value.station, clock: value.clock,
      elapsed: value.elapsed, x: value.x, z: value.z, yaw: value.yaw, stopRequested: value.stopRequested };
    return true;
  }

  function presentation(person?: PassengerPoint): PassengerPresentation {
    const scene = state.zone === 'street' ? 'street'
      : state.zone === 'passage' || state.zone === 'platform' ? 'station' : state.mode!;
    const action = prompt(person);
    const selected = state.zone === 'street' && action === 'enter-metro' ? network.metro : trip();
    const stop = state.zone === 'street' && nearEntrance(person, network.metro.stops[1]) ? selected.stops[1]
      : selected.stops[state.station];
    const progress = limit(state.elapsed / selected.travelSeconds, 0, 1);
    const easing = (t: number) => t - Math.sin(2 * Math.PI * t) / (2 * Math.PI);
    const busPhase = cycle('bus') - network.bus.dwell;
    const busProgress = state.mode === 'bus' ? progress : limit(busPhase / network.bus.travelSeconds, 0, 1);
    const busPose = state.mode === 'bus' || busPhase <= network.bus.travelSeconds + 5
      ? busAt(easing(busProgress)) : null;
    const vehiclePose = scene === 'metro' ? metroAt(easing(progress)) : scene === 'bus' ? busPose : null;
    return { state: snapshot(), scene, action, waitSeconds: action === 'wait' ? Math.ceil(waiting(state.mode ?? 'bus')) : 0,
      direction: selected.direction, route: selected.route, stop: stop.label,
      doorsOpen: (state.zone === 'platform' && state.station === 0 && !waiting('metro')) ||
        state.zone === 'arrived' || (state.zone === 'onboard' && state.elapsed < 0),
      progress, travelSeconds: selected.travelSeconds, vehiclePose, busPose,
      busDoorsOpen: busPhase < 0 || (busPhase >= network.bus.travelSeconds && busPhase <= network.bus.travelSeconds + 5) };
  }

  return { snapshot, step, interact, restore, presentation };
}
