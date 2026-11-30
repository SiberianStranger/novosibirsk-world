import { busDoorAccess, busFootprint, busLanding, busSpaceOpen, createBusContact, createBusDriving,
  nearBusDoor, planDriverEgress, readBusDriveState, urbanBus, type BusDriveState, type BusSignal } from './bus-driving';
import type { DriveInput, DrivingObstacle, DrivingOptions } from './driving';
import type { CityRigidFrame, CityRigidPhysics } from './city-rigid-physics';
import { readRigidVehicle, rigidVehicleCheckpoint, type RigidVehicleCheckpoint } from './rigid-checkpoint';
import { projectingDistance } from './route-projection';
import { metroBenchPositions, metroLayout as metro } from '../world/metro-layout';
import { metroStreetStair } from '../world/metro-entrances';

export type TransitPoint = [number, number];
export type TransitMode = 'bus' | 'metro';
export type PassengerZone = 'street' | 'passage' | 'platform' | 'onboard' | 'arrived';
export type PassengerAction = 'none' | 'enter-metro' | 'exit-street' | 'wait' | 'board' | 'request-stop' | 'alight' |
  'drive-bus' | 'exit-bus' | 'cannot-exit-bus';
export interface MetroPortal {
  id: string;
  number: string;
  label: string;
  position: TransitPoint;
  streetSpawn?: TransitPoint;
  corridor: [number, number, number][];
}
type PassengerStop = {
  label: string;
  position: TransitPoint;
  boarding?: TransitPoint;
  streetSpawn?: TransitPoint;
  portals?: MetroPortal[];
};
export interface PassengerTrip {
  id: string;
  route: string;
  direction: string;
  reverseDirection?: string;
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
  metroOrigin?: 0 | 1;
  busClock?: number;
  bus?: BusDriveState;
  serviceBus?: RigidVehicleCheckpoint;
}
export interface PassengerMotion { side: number; forward: number; run?: boolean }
export interface PassengerPoint { x: number; z: number }
export interface PassengerPose extends PassengerPoint { yaw: number }
export interface MetroJourney {
  phase: 'waiting' | 'boarding' | 'departing' | 'en-route' | 'approaching' | 'arrived';
  current: string | null;
  next: string | null;
  remainingMeters: number;
  remainingSeconds: number;
  lengthMeters: number;
  portal?: string;
}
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
  metroJourney?: MetroJourney;
}

const initial: PassengerSnapshot = {
  zone: 'street', mode: null, routeId: null, station: 0,
  clock: 0, elapsed: 0, x: 0, z: 0, yaw: 0, stopRequested: false,
};
const platformFloor = -3.25;
const passageHalfWidth = metro.passageWidth / 2 - 0.2;
const isPlatform = (z: number) => z >= metro.hallStart && z <= metro.hallEnd;
const otherStation = (station: 0 | 1): 0 | 1 => station === 0 ? 1 : 0;
const near = (person: PassengerPoint | undefined, [x, z]: TransitPoint, radius: number) =>
  Boolean(person && Math.hypot(person.x - x, person.z - z) <= radius);
const limit = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : 0));

const defaultCorridor: MetroPortal['corridor'] = [[0, 0.2, 0], [0, 1.2, 0],
  [0, 13, platformFloor], [0, metro.hallStart, platformFloor]];

function passageAt(x: number, z: number, portals: readonly MetroPortal[]) {
  let nearest = Infinity;
  let height: number | undefined;
  const corridors = portals.length ? portals.map(portal => portal.corridor) : [defaultCorridor];
  for (const corridor of corridors) {
    for (let index = 1; index < corridor.length; index++) {
      const [sx, sz, sy] = corridor[index - 1], [ex, ez, ey] = corridor[index];
      const dx = ex - sx, dz = ez - sz;
      const t = ((x - sx) * dx + (z - sz) * dz) / (dx * dx + dz * dz);
      if (!Number.isFinite(t) || t < -1e-6 || t > 1.000001) continue;
      const distance = Math.hypot(x - sx - t * dx, z - sz - t * dz);
      if (distance <= passageHalfWidth && distance < nearest) {
        nearest = distance;
        height = sy + t * (ey - sy);
      }
    }
  }
  return height;
}

export function stationFloor(z: number, x = 0, portals: readonly MetroPortal[] = [], station?: 0 | 1) {
  if (station === 1 && Math.abs(x) < metro.transferHalfWidth && z >= metro.transferStart && z < metro.transferEnd) {
    const stair = Math.min(18, Math.floor((z - metro.transferStart) / .43));
    return platformFloor - stair * .105;
  }
  return isPlatform(z) ? platformFloor : passageAt(x, z, portals) ?? (z <= 0.2 ? 0 : platformFloor);
}

export function stationOpen(x: number, z: number, portals: readonly MetroPortal[] = [], station?: 0 | 1) {
  if(station===0){
    if(Math.abs(Math.abs(x)-1.24)<.24&&Math.abs(z-4.30)<.55)return false;
    if(Math.abs(Math.abs(x)-.68)<.18&&z>9.02&&z<12.88)return false;
  }
  if (station !== undefined && isPlatform(z)) {
    if (Math.abs(x) < 1.09 && metroBenchPositions[station].some(center => Math.abs(center - z) < .61)) return false;
    if (station === 1) {
      const row = Math.round((z - metro.hallStart - 4.8) / 6);
      if (row >= 0 && row < 16 && Math.hypot(Math.abs(x) - 2.81, z - (metro.hallStart + 4.8 + row * 6)) < .69) return false;
      const nearRailing = Math.abs(Math.abs(x) - (metro.transferHalfWidth + .06)) < .24;
      if (nearRailing && z > metro.transferStart - .18 && z < metro.transferEnd + .2) return false;
      if (Math.abs(x) < metro.transferHalfWidth + .28 && Math.abs(z - metro.transferEnd) < .28) return false;
    }
  }
  if (isPlatform(z)) return Math.abs(x) <= metro.platformWalkHalfWidth;
  return z >= 0.2 && passageAt(x, z, portals) !== undefined;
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
  const at = (fraction: number): PassengerPose => {
    const distance = length * limit(fraction, 0, 1);
    const s = segments.find((segment) => segment.from + segment.span > distance) ?? segments[segments.length - 1];
    const t = (distance - s.from) / s.span;
    return { x: s.start[0] + s.dx * t, z: s.start[1] + s.dz * t, yaw: Math.atan2(s.dx, s.dz) };
  };
  return { at, length };
}

const metroCarCenters = Array.from({ length: metro.carCount }, (_, index) =>
  -metro.cabinDoorOffset - index * metro.carPitch);
const metroDoorCenters = metroCarCenters.flatMap(z => metro.doorOffsets.map(offset => z + offset));
const closestMetroDoor = (z: number) => metroDoorCenters.reduce((best, door) =>
  Math.abs(door - z) < Math.abs(best - z) ? door : best);
const cabinCenter = (z: number) => metroCarCenters.find(center => Math.abs(z - center) <= metro.cabinWalkHalfLength);
const metroDoorTolerance = metro.clearDoorWidth / 2 + 0.28;
const metroAcceleration = 0.85;

function metroMotion(length: number, duration: number) {
  const ramp = 2 * length / metroAcceleration / (duration + Math.sqrt(duration ** 2 - 4 * length / metroAcceleration));
  if (!(ramp > 0)) throw new Error('Metro travel time is too short for the mapped path');
  const cruiseSpeed = ramp * metroAcceleration;
  const rampDistance = cruiseSpeed * ramp / 2;
  const distance = (elapsed: number) => {
    const t = limit(elapsed, 0, duration);
    if (t < ramp) return metroAcceleration * t * t / 2;
    if (t > duration - ramp) return length - metroAcceleration * (duration - t) ** 2 / 2;
    return rampDistance + cruiseSpeed * (t - ramp);
  };
  const time = (fromOrigin: number) => {
    if (fromOrigin < rampDistance) return Math.sqrt(2 * fromOrigin / metroAcceleration);
    if (fromOrigin > length - rampDistance) return duration - Math.sqrt(2 * (length - fromOrigin) / metroAcceleration);
    return ramp + (fromOrigin - rampDistance) / cruiseSpeed;
  };
  return { distance, time };
}

type PassengerGround = Omit<DrivingOptions, 'vehicle'> & {
  isMetroExitBlocked?: (x: number, z: number, radius: number) => boolean;
};

export function createPassenger(network: PassengerNetwork, ground: PassengerGround = { isBlocked: () => false }, physics?: CityRigidPhysics) {
  const { at: busAt, length: busLength } = pathSampler(network.bus.path);
  const busPath = { length: busLength, at: (distance: number) => busAt(distance / busLength) };
  const { at: metroAt, length: metroLength } = pathSampler(network.metro.path);
  const metroTravel = metroMotion(metroLength, network.metro.travelSeconds);
  const portals = (station: 0 | 1): readonly MetroPortal[] => {
    const stop = network.metro.stops[station];
    return stop.portals?.length ? stop.portals : [{
      id: `metro-${station}`, number: '', label: stop.label,
      position: stop.position, streetSpawn: stop.streetSpawn, corridor: defaultCorridor,
    }];
  };
  const stationPortals = [portals(0), portals(1)] as const;
  const streetEntrance = (person?: PassengerPoint) => {
    const stair=person&&metroStreetStair(person.x,person.z);
    for (const station of [0, 1] as const) {
      const portal = stationPortals[station].find(exit => stair?.id===exit.id||near(person, exit.position, 2.7) ||
        Boolean(exit.streetSpawn && near(person, exit.streetSpawn, 2.7)));
      if (portal) return { station, portal, surfaceHeight:stair?.id===portal.id?stair.height:0 };
    }
  };
  let state: PassengerSnapshot = { ...initial };
  let busClock = 0;
  let busDistance: number | undefined;
  let busPhysicalElapsed: number | undefined;
  let serviceBody: RigidVehicleCheckpoint | undefined;
  let manual: ReturnType<typeof createBusDriving> | null = null;
  const physicalId = 'service/' + network.bus.id;
  const stopControls = { throttle: 0, steer: 0, brake: 1 };
  let appliedControls: DriveInput = stopControls;
  const snapshot = (): PassengerSnapshot => ({ ...state,
    ...(busClock === state.clock ? {} : { busClock }), ...(manual ? { bus: manual.snapshot() } : {}),
    ...(!manual && state.mode === 'bus' && serviceBody ? { serviceBus: serviceBody } : {}) });
  const trip = () => network[state.mode ?? 'bus'];
  const cycle = (mode: TransitMode) => (mode === 'bus' ? busClock : state.clock) % network[mode].headway;
  const waiting = (mode: TransitMode) => cycle(mode) < network[mode].dwell ? 0 : network[mode].headway - cycle(mode);
  const stationDoor = () => closestMetroDoor(metro.firstDoorZ - state.z);
  const boardable = () => state.x >= metro.boardingX - 1.1 &&
    Math.abs(metro.firstDoorZ - state.z - stationDoor()) <= metroDoorTolerance;
  const metroExit = () => stationPortals[state.station].find(portal => {
    const [x, z] = portal.corridor[0];
    return Math.hypot(state.x - x, state.z - z) <= 1.3;
  });
  const atCabinDoor = () => state.x >= 0.18 &&
    Math.abs(state.z - closestMetroDoor(state.z)) <= metroDoorTolerance;
  const curb = (stop: PassengerTrip['stops'][number]) => stop.boarding ?? stop.position;
  const easing = (t: number) => t - Math.sin(2 * Math.PI * t) / (2 * Math.PI);
  const distanceAtPhase = (phase: number) => busLength * easing(limit(phase / network.bus.travelSeconds, 0, 1));
  const phaseAtDistance = (distance: number) => {
    const fraction = distance / busLength;
    let low = 0, high = 1;
    for (let i = 0; i < 18; i++) {
      const middle = (low + high) / 2;
      if (easing(middle) < fraction) low = middle;
      else high = middle;
    }
    return (low + high) * network.bus.travelSeconds / 2;
  };
  const busPoseAt = (phase: number) => busAt(easing(limit(phase / network.bus.travelSeconds, 0, 1)));
  const phaseAt = (clock: number) => clock % network.bus.headway - network.bus.dwell;
  const busPhase = () => state.mode === 'bus' ? state.elapsed : busPhysicalElapsed ?? phaseAt(busClock);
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
    if (serviceBody && state.mode === 'bus') return serviceBody;
    const nominal = busPoseAt(phase);
    return offCourse(nominal) ? { ...scheduledPose } : nominal;
  };
  const streetBusStopped = () => busStable() && (manual ? !manual.frame().occupied : busPhase() < 0 ||
    (busPhase() >= network.bus.travelSeconds && busPhase() <= network.bus.travelSeconds + 5));
  const onRoad = ground.isRoad ?? (ground.surfaceAt && ((x: number, z: number) => ground.surfaceAt!(x, z) === 'asphalt'));

  function streetAction(person?: PassengerPoint): PassengerAction {
    if (manual?.frame().occupied) return 'exit-bus';
    if (streetEntrance(person)) return 'enter-metro';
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
    if (state.zone === 'passage' && metroExit()) return 'exit-street';
    if (state.zone === 'platform' && boardable()) return waiting('metro') ? 'wait' : 'board';
    if (state.mode === 'metro') {
      return (state.zone === 'arrived' || (state.zone === 'onboard' && state.elapsed < 0)) && atCabinDoor()
        ? 'alight' : 'none';
    }
    const parkedBus = state.mode === 'bus' && manual && !manual.frame().occupied;
    if (parkedBus && state.x > 0.18 && state.z >= 2.85) return 'drive-bus';
    if (Math.abs(state.z) <= 1.42 && (parkedBus || state.zone === 'arrived' ||
        (state.zone === 'onboard' && state.elapsed < 0))) return 'alight';
    if (state.zone === 'onboard' && state.mode === 'bus' && !state.stopRequested) return 'request-stop';
    return 'none';
  }

  function street(stop: PassengerStop | MetroPortal): PassengerPoint {
    state = { ...initial, clock: state.clock };
    const [x, z] = stop.streetSpawn ?? ('boarding' in stop ? curb(stop) : stop.position);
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
      const { station, portal, surfaceHeight } = streetEntrance(person)!;
      let [[x,z],[towardsX,towardsZ]]=portal.corridor;
      if(surfaceHeight<-.25){
        for(let i=1;i<portal.corridor.length;i++){
          const [ax,az,ay]=portal.corridor[i-1],[bx,bz,by]=portal.corridor[i];
          if(by>=ay||surfaceHeight<by||surfaceHeight>ay)continue;
          const t=(surfaceHeight-ay)/(by-ay);
          x=ax+(bx-ax)*t;z=az+(bz-az)*t;towardsX=x+bx-ax;towardsZ=z+bz-az;break;
        }
      }
      state = { ...initial, clock: state.clock, zone: 'passage', mode: 'metro', routeId: network.metro.id,
        x, z, station, yaw: Math.atan2(towardsX - x, towardsZ - z) };
    } else if (result === 'exit-street') {
      const portal = metroExit()!;
      const [x, z] = portal.streetSpawn ?? portal.position;
      if ((ground.isMetroExitBlocked ?? ground.isBlocked)(x, z, 0.28))
        return { result: 'none', snapshot: snapshot() };
      position = street(portal);
    } else if (result === 'board') {
      const mode = state.zone === 'street' ? 'bus' : 'metro';
      if (mode === 'bus' && (!person || !busDoorAccess(person, liveBus()!, -1, ground.isBlocked, obstacles)))
        return { result: 'none', snapshot: snapshot() };
      const phase = mode === 'bus' ? busPhase() : cycle(mode) - network[mode].dwell;
      const { station } = state;
      const door = mode === 'metro' ? stationDoor() : -0.65;
      state = { ...initial, clock: state.clock, zone: 'onboard', mode, routeId: network[mode].id,
        elapsed: manual && mode === 'bus' ? 0 : phase, z: door,
        ...(mode === 'metro' ? { station, metroOrigin: station, x: 0.64, yaw: -Math.PI / 2 } : {}) };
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
        station: state.station, x: metro.boardingX, z: metro.firstDoorZ - closestMetroDoor(state.z), yaw: -Math.PI / 2 };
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
      const stateBus = manual.snapshot();
      if (stateBus.occupied || physics.near(stateBus) || (physics.frame(physicalId) && !physics.hibernateParked(physicalId)))
        physics.drive(physicalId, stateBus, appliedControls, 'bus');
    }
    let busDelta = 0;
    if (!manual) {
      const currentPhase = busPhase();
      const next = phaseAt(busClock + dt);
      const base = busPoseAt(currentPhase), target = busPoseAt(next);
      const difference = target.yaw - base.yaw;
      if (physics && (physics.frame(physicalId) || physics.near(serviceBody ?? base))) {
        const end = network.bus.travelSeconds;
        if (currentPhase > end + 5 && state.mode !== 'bus') {
          physics.remove(physicalId);
          scheduledBus.reset(target);
          busDistance = busPhysicalElapsed = undefined;
          serviceBody = undefined;
          busClock += dt;
        } else {
          const registration = { ...scheduledPose, ...serviceBody, speed: busSpeed() };
          busDistance ??= distanceAtPhase(currentPhase);
          const remaining = busLength - busDistance;
          if (currentPhase < 0 || currentPhase >= end || remaining < 0.65) {
            physics.drive(physicalId, registration, stopControls, 'bus');
            if (currentPhase >= end && state.mode !== 'bus') busPhysicalElapsed = currentPhase + dt;
          } else {
            const lookAhead = 4.5 + 0.52 * busSpeed();
            const goal = busPath.at(busDistance + lookAhead);
            const speed = Math.min(8.6, Math.sqrt(2 * 1.25 * remaining));
            physics.guide(physicalId, registration, { ...goal, speed }, 'bus');
          }
          busClock += dt;
          if (currentPhase < 0) busDelta = dt;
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
        state.station = state.mode === 'metro' ? otherStation(state.metroOrigin!) : 1;
      }
    }
    if (!motion || state.zone === 'street') return snapshot();
    const side = limit(motion.side, -1, 1), forward = limit(motion.forward, -1, 1);
    const norm = Math.max(1, Math.hypot(side, forward));
    const speed = motion.run && (state.zone === 'passage' || state.zone === 'platform') ? 2.55 : 1.57;
    const dx = -side * (dt * speed) / norm, dz = forward * (dt * speed) / norm;
    if (Math.abs(dx) + Math.abs(dz) < 1e-6) return snapshot();
    const { x, z } = state;
    if (state.zone === 'passage' || state.zone === 'platform') {
      const routes = stationPortals[state.station];
      const increments = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / .20);
      for (let i = 0; i < increments; i++) {
        if (stationOpen(state.x + dx / increments, state.z, routes, state.station)) state.x += dx / increments;
        if (stationOpen(state.x, state.z + dz / increments, routes, state.station)) state.z += dz / increments;
      }
      state.zone = isPlatform(state.z) ? 'platform' : 'passage';
    } else {
      const bus = state.mode === 'bus';
      const halfWidth = bus ? 0.6 : metro.cabinWalkHalfWidth;
      const center = bus ? 0 : cabinCenter(z)!;
      state.x = limit(x + dx, -halfWidth, halfWidth);
      state.z = limit(z + dz, bus ? -3.45 : center - metro.cabinWalkHalfLength,
        bus ? 3.4 : center + metro.cabinWalkHalfLength);
    }
    if (x !== state.x || z !== state.z) state.yaw = Math.atan2(state.x - x, state.z - z);
    return snapshot();
  }

  function restore(value: PassengerSnapshot) {
    if (!value || !['street', 'passage', 'platform', 'onboard', 'arrived'].includes(value.zone) ||
        (value.station !== 0 && value.station !== 1) || typeof value.stopRequested !== 'boolean' ||
        ![value.x, value.z, value.yaw, value.clock, value.elapsed].every(Number.isFinite) || value.clock < 0) return false;
    const bus = value.bus === undefined ? undefined : readBusDriveState(value.bus);
    const savedService = value.serviceBus === undefined ? undefined : readRigidVehicle(value.serviceBus);
    const clock = value.busClock ?? value.clock;
    const ride = value.zone === 'onboard' || value.zone === 'arrived';
    if (value.metroOrigin !== undefined && (value.mode !== 'metro' || !ride ||
        (value.metroOrigin !== 0 && value.metroOrigin !== 1))) return false;
    if ((value.serviceBus !== undefined && (!savedService || bus || !ride || value.mode !== 'bus' ||
        ground.isLoaded && !ground.isLoaded(savedService.x, savedService.z))) ||
        (value.bus !== undefined && !bus) || !Number.isFinite(clock) || clock < 0 || clock > value.clock + 1e-6 ||
        (bus && (!busSpaceOpen(bus, ground.isBlocked, []) ||
          ground.isBlocked(bus.driverExit.x, bus.driverExit.z, 0.28) ||
          (bus.occupied && value.zone !== 'street')))) return false;
    let { elapsed, x, z, metroOrigin } = value;
    if (value.zone === 'street') {
      if (value.mode !== null || value.routeId !== null || value.station !== 0 || value.elapsed !== 0 || value.stopRequested)
        return false;
    } else {
      if (value.mode !== 'bus' && value.mode !== 'metro') return false;
      const service = network[value.mode];
      if (value.routeId !== service.id || (value.stopRequested && value.mode !== 'bus')) return false;
      if (value.zone === 'passage' || value.zone === 'platform') {
        if (value.mode !== 'metro' || value.elapsed !== 0 ||
            !stationOpen(value.x, value.z, stationPortals[value.station]) ||
            (value.zone === 'platform') !== isPlatform(value.z)) return false;
        // An older platform checkpoint can occupy the footprint of a new column or railing.
        if (!stationOpen(x, z, stationPortals[value.station], value.station)) x = (x < 0 ? -1 : 1) * 1.76;
      } else {
        if (value.elapsed < -service.dwell || value.elapsed > service.travelSeconds ||
            (value.zone === 'arrived') !== (value.elapsed >= service.travelSeconds)) return false;
        if (value.mode === 'bus') {
          if (Math.abs(value.x) > 0.6 || value.z < -3.45 || value.z > 3.4 ||
              (value.zone === 'arrived') !== (value.station === 1)) return false;
        } else if (metroOrigin === undefined) {
          if (Math.abs(value.x) > 0.76 || Math.abs(value.z) > 6.7 ||
              (value.zone === 'arrived') !== (value.station === 1)) return false;
          metroOrigin = 0;
          z = limit(z, metroCarCenters[0] - metro.cabinWalkHalfLength, metroCarCenters[0] + metro.cabinWalkHalfLength);
          // Retain the old checkpoint's distance rather than the clock time
          // from its original sinusoidal movement curve.
          if (value.zone === 'onboard' && elapsed >= 0)
            elapsed = metroTravel.time(metroLength * easing(elapsed / service.travelSeconds));
        } else if (Math.abs(value.x) > metro.cabinWalkHalfWidth || cabinCenter(value.z) === undefined ||
            value.station !== (value.zone === 'arrived' ? otherStation(metroOrigin) : metroOrigin)) return false;
      }
    }
    state = { zone: value.zone, mode: value.mode, routeId: value.routeId, station: value.station, clock: value.clock,
      elapsed, x, z, yaw: value.yaw, stopRequested: value.stopRequested,
      ...(metroOrigin !== undefined ? { metroOrigin } : {}) };
    busClock = clock;
    busDistance = busPhysicalElapsed = undefined;
    serviceBody = savedService;
    manual = bus ? createBusDriving(bus, ground, network.bus.id) : null;
    scheduledBus.reset(serviceBody ? { x: serviceBody.x, z: serviceBody.z, yaw: serviceBody.yaw } : busPoseAt(busPhase()));
    return true;
  }

  function presentation(person?: PassengerPoint): PassengerPresentation {
    const scene = state.zone === 'street' ? 'street'
      : state.zone === 'passage' || state.zone === 'platform' ? 'station' : state.mode!;
    const action = prompt(person);
    const entrance = action === 'enter-metro' ? streetEntrance(person) : undefined;
    const selected = entrance ? network.metro : trip();
    const stopIndex = entrance?.station ?? state.station;
    const stop = selected.stops[stopIndex];
    const isMetro = selected === network.metro;
    const origin = state.metroOrigin ?? stopIndex;
    const target = otherStation(origin);
    const distance = isMetro ? metroTravel.distance(state.elapsed) : 0;
    const progress = isMetro ? distance / metroLength : limit(state.elapsed / selected.travelSeconds, 0, 1);
    const bus = manual?.snapshot();
    const busPose = liveBus();
    const vehiclePose = scene === 'metro' ? metroAt(origin === 0 ? progress : 1 - progress) : scene === 'bus' ? busPose : null;
    if (scene === 'metro' && origin === 1 && vehiclePose)
      vehiclePose.yaw = Math.atan2(-Math.sin(vehiclePose.yaw), -Math.cos(vehiclePose.yaw));
    const doorsOpen = (state.zone === 'platform' && !waiting('metro')) ||
      state.zone === 'arrived' || (state.zone === 'onboard' &&
        (state.elapsed < 0 || state.mode === 'bus' && Boolean(bus && !bus.occupied)));
    const remainingMeters = metroLength - distance;
    const moving = scene === 'metro' && state.zone === 'onboard' && state.elapsed >= 0;
    const phase: MetroJourney['phase'] = state.zone === 'arrived' ? 'arrived'
      : moving ? (remainingMeters < 180 ? 'approaching' : state.elapsed < 8 ? 'departing' : 'en-route')
      : doorsOpen ? 'boarding' : 'waiting';
    const portal = entrance?.portal ?? (state.zone === 'passage' ? metroExit() : undefined);
    return { state: snapshot(), scene, action, waitSeconds: action === 'wait' ? Math.ceil(waiting(state.mode ?? 'bus')) : 0,
      direction: isMetro && origin === 1 ? selected.reverseDirection ?? selected.stops[0].label : selected.direction,
      route: selected.route, stop: stop.label, doorsOpen,
      progress, travelSeconds: selected.travelSeconds, vehiclePose, busPose,
      busDoorsOpen: streetBusStopped(), busSignal: bus?.signal ?? 0, driverExit: manual?.driverPosition() ?? null,
      driverHandover: bus?.handover ?? 1,
      busSpeed: manual || offCourse(busPoseAt(busPhase())) ? busSpeed() : 0,
      busPhysical: physics?.frame(physicalId),
      ...(isMetro ? { metroJourney: {
        phase, current: moving ? null : stop.label,
        next: phase === 'arrived' ? null : selected.stops[target].label,
        remainingMeters, remainingSeconds: selected.travelSeconds - Math.max(state.elapsed, 0),
        lengthMeters: metroLength, ...(portal ? { portal: portal.label } : {}),
      } } : {}) };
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
      serviceBody = rigidVehicleCheckpoint(frame);
      scheduledBus.restoreMotion(frame.speed);
      if (busDistance === undefined || busPhase() < 0 || busPhase() >= network.bus.travelSeconds) return;
      busDistance = Math.max(busDistance, projectingDistance(busPath, busDistance, frame.position));
      const end = network.bus.travelSeconds;
      const arrived = busLength - busDistance < 1.15 && Math.hypot(frame.velocity.x, frame.velocity.z) < 0.42;
      busPhysicalElapsed = arrived ? end : Math.min(end - 0.00001, phaseAtDistance(busDistance));
      if (state.mode === 'bus' && state.zone === 'onboard') {
        state.elapsed = busPhysicalElapsed;
        if (arrived) {
          state.zone = 'arrived';
          state.station = 1;
        }
      }
    }
  }

  return { snapshot, step, interact, restore, presentation, busObstacles, driveBus, syncPhysical,
    busFrame: () => manual?.frame(),
    setBusSignal: (direction: BusSignal) => manual?.signal(direction) };
}
