import { busDoorAccess, busFootprint, busLanding, busSpaceOpen, createBusContact, createBusDriving,
  nearBusDoor, planDriverEgress, readBusDriveState, urbanBus, type BusDriveState, type BusSignal } from './bus-driving';
import type { DriveInput, DrivingObstacle, DrivingOptions } from './driving';
import type { CityRigidFrame, CityRigidPhysics } from './city-rigid-physics';

export type TransitPoint = [number, number];
export type TransitMode = 'bus' | 'metro';
export type PassengerZone = 'street' | 'passage' | 'platform' | 'onboard' | 'arrived';
export type PassengerAction = 'none' | 'enter-metro' | 'exit-street' | 'wait' | 'board' | 'request-stop' | 'alight' |
  'drive-bus' | 'exit-bus' | 'cannot-exit-bus';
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
  busClock?: number;
  bus?: BusDriveState;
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
  busSignal: BusSignal;
  driverExit: (PassengerPose & { height: number }) | null;
  driverHandover: number;
  busSpeed: number;
  busPhysical?: NonNullable<CityRigidFrame>;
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

type BusGround = Omit<DrivingOptions, 'vehicle'>;

export function createPassenger(network: PassengerNetwork, ground: BusGround = { isBlocked: () => false }, physics?: CityRigidPhysics) {
  const busAt = pathSampler(network.bus.path);
  const metroAt = pathSampler(network.metro.path);
  let state: PassengerSnapshot = { ...initial };
  let busClock = 0;
  let manual: ReturnType<typeof createBusDriving> | null = null;
  const physicalId = 'service/' + network.bus.id;
  const stopControls = { throttle: 0, steer: 0, brake: 1 };
  let appliedControls: DriveInput = stopControls;
  const snapshot = (): PassengerSnapshot => ({ ...state,
    ...(busClock === state.clock ? {} : { busClock }), ...(manual ? { bus: manual.snapshot() } : {}) });
  const trip = () => network[state.mode ?? 'bus'];
  const cycle = (mode: TransitMode) => (mode === 'bus' ? busClock : state.clock) % network[mode].headway;
  const waiting = (mode: TransitMode) => cycle(mode) < network[mode].dwell ? 0 : network[mode].headway - cycle(mode);
  const boardable = () => Math.hypot(state.x - boardingGate.x, state.z - boardingGate.z) <= 1.55;
  const curb = (stop: PassengerTrip['stops'][number]) => stop.boarding ?? stop.position;
  const nearEntrance = (person: PassengerPoint | undefined, stop: PassengerStop) => near(person, stop.position, 2.7) ||
    Boolean(stop.streetSpawn && near(person, stop.streetSpawn, 2.7));
  const easing = (t: number) => t - Math.sin(2 * Math.PI * t) / (2 * Math.PI);
  const busPoseAt = (phase: number) => busAt(easing(limit(phase / network.bus.travelSeconds, 0, 1)));
  const phaseAt = (clock: number) => clock % network.bus.headway - network.bus.dwell;
  const busPhase = () => state.mode === 'bus' ? state.elapsed : phaseAt(busClock);
  const scheduledPose = busPoseAt(-network.bus.dwell);
  const scheduledBus = createBusContact(scheduledPose, ground.isBlocked);
  const busSpeed = () => {
    const frame = physics?.frame(physicalId);
    if (frame) return Math.hypot(frame.velocity.x, frame.velocity.z);
    const body = manual?.body ?? scheduledBus.body;
    return Math.hypot(body.velocityX, body.velocityZ);
  };
  const busStable = () => {
    const frame = physics?.frame(physicalId);
    if (frame && (frame.upright < 0.65 || Math.abs(frame.velocity.y) > 0.45 || Math.abs(frame.spin.y) > 0.20)) return false;
    return busSpeed() < 0.35 && Math.abs((manual?.body ?? scheduledBus.body).yawRate) < 0.2;
  };
  const offCourse = (nominal: PassengerPose) => {
    const turn = scheduledPose.yaw - nominal.yaw;
    return scheduledBus.moving() || Math.hypot(scheduledPose.x - nominal.x, scheduledPose.z - nominal.z) > 1e-6 ||
      Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 1e-6;
  };
  const liveBus = () => {
    const phase = busPhase();
    if (manual) return manual.frame();
    if (phase > network.bus.travelSeconds + 5) return null;
    const frame = physics?.frame(physicalId);
    if (frame) return { x: frame.position.x, z: frame.position.z, yaw: frame.yaw };
    const nominal = busPoseAt(phase);
    return offCourse(nominal) ? { ...scheduledPose } : nominal;
  };
  const streetBusStopped = () => busStable() && (manual ? !manual.frame().occupied : busPhase() < 0 ||
    (busPhase() >= network.bus.travelSeconds && busPhase() <= network.bus.travelSeconds + 5));
  const onRoad = ground.isRoad ?? (ground.surfaceAt && ((x: number, z: number) => ground.surfaceAt!(x, z) === 'asphalt'));

  function streetAction(person?: PassengerPoint): PassengerAction {
    if (manual?.frame().occupied) return 'exit-bus';
    if (network.metro.stops.some((stop) => nearEntrance(person, stop))) return 'enter-metro';
    const bus = liveBus();
    if (bus && streetBusStopped()) {
      if (nearBusDoor(person, bus, 1)) return 'drive-bus';
      if ((manual || busPhase() < 0) && nearBusDoor(person, bus, -1)) return 'board';
    }
    if (!manual && near(person, curb(network.bus.stops[0]), 2.7) && waiting('bus')) return 'wait';
    return 'none';
  }
  function prompt(person?: PassengerPoint): PassengerAction {
    if (state.zone === 'street') return streetAction(person);
    if (state.zone === 'passage' && state.z <= 1.45) return 'exit-street';
    if (state.zone === 'platform' && state.station === 0 && boardable()) return waiting('metro') ? 'wait' : 'board';
    const parkedBus = state.mode === 'bus' && manual && !manual.frame().occupied;
    if (parkedBus && state.x > 0.18 && state.z >= 2.85) return 'drive-bus';
    if (Math.abs(state.z) <= 1.42 && (parkedBus || state.zone === 'arrived' ||
        (state.zone === 'onboard' && state.elapsed < 0))) return 'alight';
    if (state.zone === 'onboard' && state.mode === 'bus' && !state.stopRequested) return 'request-stop';
    return 'none';
  }

  function street(stop: PassengerTrip['stops'][number]): PassengerPoint {
    state = { ...initial, clock: state.clock };
    const [x, z] = stop.streetSpawn ?? curb(stop);
    return { x, z };
  }

  function interact(person?: PassengerPoint, obstacles: readonly DrivingObstacle[] = []):
    { result: PassengerAction; position?: PassengerPoint; snapshot: PassengerSnapshot } {
    const result = prompt(person);
    let position: PassengerPoint | undefined;
    const cannotExit = () => ({ result: 'cannot-exit-bus' as const, snapshot: snapshot() });
    if (result === 'drive-bus') {
      const pose = liveBus()!;
      if (state.zone === 'street' && (!person || !busDoorAccess(person, pose, 1, ground.isBlocked, obstacles)))
        return { result: 'none', snapshot: snapshot() };
      if (manual) manual.occupy();
      else {
        const driverExit = planDriverEgress(pose, ground.isBlocked, obstacles, onRoad);
        if (!driverExit) return { result: 'none', snapshot: snapshot() };
        manual = createBusDriving({ ...pose, speed: 0, steer: 0, remainder: 0, signal: 0, occupied: true,
          driverExit, handover: 0 }, ground, network.bus.id);
      }
      state = { ...initial, clock: state.clock };
    } else if (result === 'exit-bus') {
      const bus = manual!.frame();
      if (!busStable() || Math.abs(bus.speed) > 0.3 || manual!.snapshot().handover < 1) return cannotExit();
      const landing = busLanding(bus, -1, urbanBus.passengerDoor, ground.isBlocked, obstacles, onRoad);
      if (!landing) return cannotExit();
      manual!.park();
      position = landing;
    } else if (result === 'enter-metro') {
      state = { ...initial, clock: state.clock, zone: 'passage', mode: 'metro', routeId: network.metro.id, z: 0.42,
        station: nearEntrance(person, network.metro.stops[1]) ? 1 : 0 };
    } else if (result === 'exit-street') {
      position = street(network.metro.stops[state.station]);
    } else if (result === 'board') {
      const mode = state.zone === 'street' ? 'bus' : 'metro';
      if (mode === 'bus' && (!person || !busDoorAccess(person, liveBus()!, -1, ground.isBlocked, obstacles)))
        return { result: 'none', snapshot: snapshot() };
      const phase = mode === 'bus' ? busPhase() : cycle(mode) - network[mode].dwell;
      state = { ...initial, clock: state.clock, zone: 'onboard', mode, routeId: network[mode].id,
        elapsed: manual && mode === 'bus' ? 0 : phase, z: -0.65 };
    } else if (result === 'request-stop') {
      state.stopRequested = true;
    } else if (result === 'alight') {
      const arrived = state.zone === 'arrived' ? 1 : 0;
      if (state.mode === 'bus') {
        if (!busStable()) return cannotExit();
        const pose = liveBus()!;
        if (manual) {
          const landing = busLanding(pose, -1, urbanBus.passengerDoor, ground.isBlocked, obstacles, onRoad);
          if (!landing) return cannotExit();
          state = { ...initial, clock: state.clock };
          position = landing;
        } else {
          const curbPoint = curb(network.bus.stops[arrived]);
          const landing = { x: curbPoint[0], z: curbPoint[1] };
          if (!busDoorAccess(landing, pose, -1, ground.isBlocked, obstacles)) return cannotExit();
          position = street(network.bus.stops[arrived]);
        }
      }
      else state = { ...initial, clock: state.clock, zone: 'platform', mode: 'metro', routeId: network.metro.id,
        station: arrived, x: boardingGate.x, z: boardingGate.z, yaw: Math.PI };
    }
    return { result, position, snapshot: snapshot() };
  }

  function step(dt: number, motion?: PassengerMotion, obstacles: readonly DrivingObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return snapshot();
    dt = Math.min(dt, 0.25);
    state.clock += dt;
    manual?.advanceDriver(dt, obstacles);
    if (manual && physics) {
      appliedControls = stopControls;
      physics.drive(physicalId, manual.snapshot(), appliedControls, 'bus');
    }
    let busDelta = 0;
    if (!manual) {
      const currentPhase = busPhase();
      const next = phaseAt(busClock + dt);
      const base = busPoseAt(currentPhase), target = busPoseAt(next);
      const difference = target.yaw - base.yaw;
      if (physics && (physics.frame(physicalId) || physics.near(base))) {
        const end = network.bus.travelSeconds;
        const stage = state.mode === 'bus' && state.zone === 'arrived' ? end : currentPhase;
        if (stage > end + 5 && state.mode !== 'bus') {
          physics.remove(physicalId);
          scheduledBus.reset(target);
          busClock += dt;
        } else {
          const goal = busPoseAt(stage + 0.85);
          const pace = Math.hypot(goal.x - base.x, goal.z - base.z) / 0.85;
          if (pace > 0.08) physics.guide(physicalId, { ...scheduledPose, speed: busSpeed() }, { ...goal, speed: pace }, 'bus');
          else physics.drive(physicalId, { ...scheduledPose, speed: busSpeed() }, stopControls, 'bus');
          const live = physics.frame(physicalId);
          if (!live || Math.hypot(live.position.x - base.x, live.position.z - base.z) < 3.5) {
            busClock += dt;
            busDelta = dt;
          }
        }
      } else if (state.mode === 'bus' && state.zone === 'arrived') {
        scheduledBus.move({ x: 0, z: 0, yaw: 0 }, dt, obstacles, base);
      } else {
        let advanced = false;
        if (next > network.bus.travelSeconds + 5 || next < currentPhase) {
          advanced = next > network.bus.travelSeconds + 5 || busSpaceOpen(target, ground.isBlocked, obstacles);
          if (advanced) scheduledBus.reset(target);
        } else if (!busSpaceOpen(target, ground.isBlocked, obstacles)) {
          scheduledBus.move({ x: 0, z: 0, yaw: 0 }, dt, obstacles, base);
        } else {
          advanced = scheduledBus.move({ x: target.x - base.x, z: target.z - base.z,
            yaw: Math.atan2(Math.sin(difference), Math.cos(difference)) }, dt, obstacles, base);
        }
        if (advanced) {
          busClock += dt;
          busDelta = dt;
        }
      }
    }
    if (state.zone === 'onboard') {
      state.elapsed = Math.min(trip().travelSeconds, state.elapsed + (state.mode === 'bus' ? busDelta : dt));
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
    const bus = value.bus === undefined ? undefined : readBusDriveState(value.bus);
    const clock = value.busClock ?? value.clock;
    if ((value.bus !== undefined && !bus) || !Number.isFinite(clock) || clock < 0 || clock > value.clock + 1e-6 ||
        (bus && (!busSpaceOpen(bus, ground.isBlocked, []) ||
          ground.isBlocked(bus.driverExit.x, bus.driverExit.z, 0.28) ||
          (bus.occupied && value.zone !== 'street')))) return false;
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
    busClock = clock;
    manual = bus ? createBusDriving(bus, ground, network.bus.id) : null;
    scheduledBus.reset(busPoseAt(busPhase()));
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
    const bus = manual?.snapshot();
    const busPose = liveBus();
    const vehiclePose = scene === 'metro' ? metroAt(easing(progress)) : scene === 'bus' ? busPose : null;
    return { state: snapshot(), scene, action, waitSeconds: action === 'wait' ? Math.ceil(waiting(state.mode ?? 'bus')) : 0,
      direction: selected.direction, route: selected.route, stop: stop.label,
      doorsOpen: (state.zone === 'platform' && state.station === 0 && !waiting('metro')) ||
        state.zone === 'arrived' || (state.zone === 'onboard' &&
          (state.elapsed < 0 || state.mode === 'bus' && Boolean(bus && !bus.occupied))),
      progress, travelSeconds: selected.travelSeconds, vehiclePose, busPose,
      busDoorsOpen: streetBusStopped(), busSignal: bus?.signal ?? 0, driverExit: manual?.driverPosition() ?? null,
      driverHandover: bus?.handover ?? 1,
      busSpeed: manual || offCourse(busPoseAt(busPhase())) ? busSpeed() : 0,
      busPhysical: physics?.frame(physicalId) };
  }

  function busObstacles(): DrivingObstacle[] {
    const bus = liveBus(), driver = manual?.driverPosition();
    return [...(bus ? (physics?.frame(physicalId) ? busFootprint(bus) : manual?.obstacles() ?? scheduledBus.obstacles()) : []),
      ...(driver ? [{ ...driver, radius: 0.3 }] : [])];
  }
  const driveBus = (dt: number, controls: DriveInput, obstacles: readonly DrivingObstacle[]) => {
    if (physics && manual) {
      const stateBus = manual.snapshot();
      appliedControls = stateBus.handover >= 1 ? controls : stopControls;
      physics.drive(physicalId, stateBus, appliedControls, 'bus');
      return manual.frame();
    }
    const driver = manual?.driverPosition();
    return manual?.step(dt, controls, driver ? [...obstacles, { ...driver, radius: 0.3 }] : obstacles);
  };

  function syncPhysical() {
    const frame = physics?.frame(physicalId);
    if (!frame) return;
    if (manual) manual.observe(frame, appliedControls);
    else {
      Object.assign(scheduledPose, { x: frame.position.x, z: frame.position.z, yaw: frame.yaw });
      scheduledBus.restoreMotion(frame.speed);
    }
  }

  return { snapshot, step, interact, restore, presentation, busObstacles, driveBus, syncPhysical,
    busFrame: () => manual?.frame(),
    setBusSignal: (direction: BusSignal) => manual?.signal(direction) };
}
