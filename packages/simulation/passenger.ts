import { busDoorAccess, busFootprint, busLanding, busSpaceOpen, createBusContact, createBusDriving,
  busLocalPoint, busDoorThreshold, busDoorHalfClearance, busPoint, nearBusDoor, planDriverEgress, readBusDriveState, urbanBus, type BusDriveState, type BusSignal } from './bus-driving';
import type { DriveInput, DrivePose, DrivingObstacle, DrivingOptions } from './driving';
import type { CityRigidFrame, CityRigidPhysics } from './city-rigid-physics';
import { readRigidVehicle, rigidVehicleCheckpoint, type RigidVehicleCheckpoint } from './rigid-checkpoint';
import { projectingDistance } from './route-projection';
import { metroBenchPositions, metroCabinCoordinate, metroCabinPoint, metroCabinRotation, metroLayout as metro,
  type MetroTrackSide } from '../world/metro-layout';
import { metroStreetStair, streetMetroGate } from '../world/metro-entrances';
import { dzerzhinskayaId, dzerzhinskyBenchZ, dzerzhinskyColumnX, dzerzhinskyColumnZ, metroBerthSide, metroFrames, metroPassageLevel,
  metroStationKind, metroStationY, metroTransferOpen, metroTransfers, transferNodes, type MetroStationKind,
  type MetroTransferId } from '../world/metro-dzerzhinskaya';
import { RUN_SPEED } from './walk';
import { readAmbientBus, type AmbientBusCheckpoint, type AmbientBusSeat, type ScheduledBusTraffic } from './scheduled-buses';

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
  reversePath?: TransitPoint[];
  headway: number;
  dwell: number;
  travelSeconds: number;
}
export type PassengerNetwork = Record<TransitMode, PassengerTrip> & { metroLines?: readonly PassengerTrip[] };
export const allMetroLines = (network: PassengerNetwork) => [network.metro,...network.metroLines ?? []];
export const metroTrip = (network: PassengerNetwork, routeId: string | null) =>
  network.metroLines?.find(line => line.id === routeId) ?? network.metro;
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
  squatting?: boolean;
  metroOrigin?: 0 | 1;
  metroTransfer?: MetroTransferId;
  busClock?: number;
  bus?: BusDriveState;
  serviceBus?: RigidVehicleCheckpoint;
  ambientBus?: AmbientBusCheckpoint;
}
export interface PassengerMotion { side: number; forward: number; run?: boolean; squat?: boolean }
export interface PassengerPoint { x: number; z: number }
export interface PassengerPose extends PassengerPoint { yaw: number }
export interface PassengerWalkExit {
  pose: PassengerPose;
  yawDelta: number;
}
export interface MetroJourney {
  phase: 'waiting' | 'boarding' | 'departing' | 'en-route' | 'approaching' | 'arrived';
  current: string | null;
  next: string | null;
  remainingMeters: number;
  remainingSeconds: number;
  lengthMeters: number;
  speedMps?: number;
  portal?: string;
}
export interface PassengerPresentation {
  controlledBusSlot?: number;
  separateServiceBus?: { pose: DrivePose | null; physical?: CityRigidFrame; speed: number };
  state: PassengerSnapshot;
  scene: 'street' | 'station' | 'bus' | 'metro' | 'tram';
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
  passengerBusPhysical?: CityRigidFrame;
  metroJourney?: MetroJourney;
  metroBerthOrigin?: 0 | 1;
  metroDepartureSeconds?: number;
  ambientBusSlot?: number;
  ambientJourney?: { start: string; target: string };
}

const initial: PassengerSnapshot = {
  zone: 'street', mode: null, routeId: null, station: 0,
  clock: 0, elapsed: 0, x: 0, z: 0, yaw: 0, stopRequested: false,
};
// Portal survey heights are the original entrance datum. The train hall lies
// below the galleries crossing both tracks, with the extra descent on the
// central approach after each crossing.
const entranceDatumFloor = -3.25;
const hallDrop = 2.85;
const platformFloor = entranceDatumFloor - hallDrop;
const passageFloor = (z:number, surveyY:number) => surveyY - hallDrop *
  Math.max(0,Math.min(1,(z-(metro.hallStart-6))/6,((metro.hallEnd+8)-z)/8));
const passageHalfWidth = metro.passageWidth / 2 - 0.2;
const isPlatform = (z: number) => z >= metro.hallStart && z <= metro.hallEnd;
const otherStation = (station: 0 | 1): 0 | 1 => station === 0 ? 1 : 0;
const near = (person: PassengerPoint | undefined, [x, z]: TransitPoint, radius: number) =>
  Boolean(person && Math.hypot(person.x - x, person.z - z) <= radius);
const limit = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : 0));

const defaultCorridor: MetroPortal['corridor'] = [[0, 0.2, 0], [0, 1.2, 0],
  [0, 13, entranceDatumFloor], [0, metro.hallStart, entranceDatumFloor]];

export function metroPortalStreetGate(portal: MetroPortal, stationPortals: readonly MetroPortal[]) {
  const fork = portal.corridor.slice(1).find(([x, z]) => stationPortals.some(other => other.id !== portal.id &&
    other.corridor.some(([ox, oz]) => x === ox && z === oz)));
  return streetMetroGate(portal.id, portal.position, portal.streetSpawn, Math.min(0, fork?.[2] ?? -Infinity));
}

export function corridorGate(portal: MetroPortal, height: number): PassengerPose {
  const [[x, z], [bx, bz]] = portal.corridor;
  if (portal.id.startsWith('sibirskaya-') || portal.id.startsWith('garina-'))
    return { x, z, yaw: Math.atan2(bx-x,bz-z) };
  if (height < -0.25) {
    for (let index = 1; index < portal.corridor.length; index++) {
      const [sx, sz, sy] = portal.corridor[index - 1], [ex, ez, ey] = portal.corridor[index];
      const high=passageFloor(sz,sy),low=passageFloor(ez,ey);
      if(low>=high||height<low||height>high)continue;
      let left=0,right=1;
      for(let step=0;step<22;step++){
        const mid=(left+right)/2;
        if(passageFloor(sz+mid*(ez-sz),sy+mid*(ey-sy))>height)left=mid;
        else right=mid;
      }
      const t=(left+right)/2;
      return { x: sx + (ex - sx) * t, z: sz + (ez - sz) * t, yaw: Math.atan2(ex - sx, ez - sz) };
    }
  }
  return { x, z, yaw: Math.atan2(bx - x, bz - z) };
}

function gateCrossing(from: PassengerPoint, to: PassengerPoint, gate: PassengerPose,
  halfWidth: number, direction: -1 | 1) {
  const nx = Math.sin(gate.yaw), nz = Math.cos(gate.yaw);
  const before = ((from.x - gate.x) * nx + (from.z - gate.z) * nz) * direction;
  const after = ((to.x - gate.x) * nx + (to.z - gate.z) * nz) * direction;
  if (before > 0 || after <= 0) return;
  const t = -before / (after - before);
  const lateral = (from.x + (to.x - from.x) * t - gate.x) * nz -
    (from.z + (to.z - from.z) * t - gate.z) * nx;
  if (Math.abs(lateral) <= halfWidth) return { lateral, advance: after * direction };
}

function gatePosition(gate: PassengerPose, lateral: number, advance: number): PassengerPoint {
  const nx = Math.sin(gate.yaw), nz = Math.cos(gate.yaw);
  return { x: gate.x + lateral * nz + advance * nx, z: gate.z - lateral * nx + advance * nz };
}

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
        height = passageFloor(sz+t*dz, sy+t*(ey-sy));
      }
    }
  }
  return height;
}

export function stationFloor(z: number, x = 0, portals: readonly MetroPortal[] = [], station?: 0 | 1,
  kind?: MetroStationKind, transfer?: MetroTransferId) {
  if (transfer && (kind === 'krasny' || kind === 'sibirskaya'))
    return metroPassageLevel(x,z,transferNodes(transfer,kind),metroTransfers[transfer].widths,0,true) ?? metroStationY(kind);
  if (kind === 'garina' || kind === 'sibirskaya') {
    if (isPlatform(z) && Math.abs(x) <= metro.platformWidth/2) return metroStationY(kind);
    return portals.map(p=>metroPassageLevel(x,z,p.corridor,undefined,0,true)).find(y=>y!==undefined) ?? metroStationY(kind);
  }
  if (station === 1 && Math.abs(x) < metro.transferHalfWidth && z >= metro.transferStart && z < metro.transferEnd) {
    const stair = Math.min(18, Math.floor((z - metro.transferStart) / .43));
    return platformFloor - stair * .105;
  }
  return isPlatform(z) ? platformFloor : passageAt(x, z, portals) ?? (z <= 0.2 ? 0 : platformFloor);
}

export function stationOpen(x: number, z: number, portals: readonly MetroPortal[] = [], station?: 0 | 1,
  kind?: MetroStationKind, transfer?: MetroTransferId) {
  if (transfer && (kind === 'krasny' || kind === 'sibirskaya'))
    return metroTransferOpen(transfer,kind,x,z);
  if (kind === 'garina' || kind === 'sibirskaya') {
    if (isPlatform(z) && Math.abs(x)<=metro.platformWalkHalfWidth) {
      if (dzerzhinskyBenchZ[kind].some(center=>kind==='garina'?
        Math.abs(x)<dzerzhinskyColumnX&&Math.hypot(Math.abs(x)-dzerzhinskyColumnX,center-z)<1.05:
        Math.abs(x)<1.09&&Math.abs(center-z)<.61)) return false;
      if (dzerzhinskyColumnZ(kind).some(center=>Math.abs(Math.abs(x)-dzerzhinskyColumnX)<.67&&Math.abs(center-z)<.67)) return false;
      if (kind==='sibirskaya' && z>57.4 && z<75 && Math.abs(x)<1.98) return false;
      return true;
    }
    return portals.some(p=>metroPassageLevel(x,z,p.corridor,undefined,.2,true)!==undefined);
  }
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
const metroCabinSpans = metroCarCenters.map(center => ({
  front: center - metro.cabinWalkHalfLength,
  rear: center + metro.cabinWalkHalfLength,
}));
const cabinSpan = (z: number) => metroCabinSpans.find(({ front, rear }) => z >= front && z <= rear);
const metroDoorTolerance = metro.clearDoorWidth / 2 + 0.28;
const metroDoorClearance = metro.clearDoorWidth / 2 - 0.28;
const metroCabinDoorX = metro.carWidth / 2;
const metroPlatformDoorX = metro.trackX - metroCabinDoorX;
const fitsMetroDoor = (z: number) => Math.abs(z - closestMetroDoor(z)) <= metroDoorClearance;
const metroBridge = (x: number, z: number, side: MetroTrackSide = x < 0 ? -1 : 1) =>
  x * side > metro.platformWalkHalfWidth && x * side <= metroPlatformDoorX &&
    isPlatform(z) && fitsMetroDoor(metroCabinCoordinate(z, side));
const normalizeYaw = (yaw: number) => Math.atan2(Math.sin(yaw), Math.cos(yaw));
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
  const speed = (elapsed: number) => {
    const t = limit(elapsed, 0, duration);
    return metroAcceleration * Math.min(t, ramp, duration - t);
  };
  return { distance, time, speed };
}

type PassengerGround = Omit<DrivingOptions, 'vehicle'> & {
  isMetroExitBlocked?: (x: number, z: number, radius: number) => boolean;
};

export function createPassenger(network: PassengerNetwork, ground: PassengerGround = { isBlocked: () => false },
  physics?: CityRigidPhysics, fleet?: ScheduledBusTraffic) {
  const { at: busAt, length: busLength } = pathSampler(network.bus.path);
  const busPath = { length: busLength, at: (distance: number) => busAt(distance / busLength) };
  const services = new Map(allMetroLines(network).map(line => {
    const routes = [pathSampler(line.path),pathSampler(line.reversePath ?? [...line.path].reverse())] as const;
    const profiles = routes.map(({length})=>metroMotion(length,line.travelSeconds));
    const portals = line.stops.map((stop,station): readonly MetroPortal[] => stop.portals?.length ? stop.portals : [{
      id: `metro-${station}`, number: '', label: stop.label,
      position: stop.position, streetSpawn: stop.streetSpawn, corridor: defaultCorridor,
    }]);
    return [line.id,{line,routes,profiles,portals}] as const;
  }));
  const metroService = (id: string | null) => services.get(id ?? '') ?? services.get(network.metro.id)!;
  const enabledTransfer = services.has(dzerzhinskayaId);
  const gates = Array.from(services.values()).flatMap(({line,portals}) => ([0,1] as const).flatMap(station =>
    portals[station].flatMap(portal => {
      const street = metroPortalStreetGate(portal, portals[station]);
      if (!street) return [];
      const kind = metroStationKind(line.id,station);
      const entrance = corridorGate(portal, street.height);
      const inset=gatePosition(entrance,0,.35);
      const slopeDrop=Math.abs(stationFloor(inset.z,inset.x,[portal],station,kind)-street.height);
      const advance=street.height < -.25 || line.id === dzerzhinskayaId ? 0 : .35*Math.min(1,.025/Math.max(.025,slopeDrop));
      const passage={...entrance,...gatePosition(entrance,0,advance)};
      return [{ line,station, portal, street, passage }];
    })));
  const transferEnds = (['central','vestibule'] as const).map(id=>({
    id,
    ends: (['krasny','sibirskaya'] as const).map((kind,index)=>{
      const nodes=transferNodes(id,kind);
      const [x,z]=index?nodes.at(-1)!:nodes[0];
      const [ax,az]=index?nodes.at(-2)!:nodes[1];
      const widths=metroTransfers[id].widths;
      return {kind,gate:{x,z,yaw:Math.atan2(ax-x,az-z)},width:(index?widths.at(-1)!:widths[0])-.23,
        routeId:index?dzerzhinskayaId:network.metro.id,station:(index?0:1) as 0|1};
    }),
  }));
  const streetEntrance = (person?: PassengerPoint) => {
    const stair=person&&metroStreetStair(person.x,person.z);
    for (const {line,portals} of services.values()) for (const station of [0, 1] as const) {
      const portal = portals[station].find(exit => stair?.id===exit.id||near(person, exit.position, 2.7) ||
        Boolean(exit.streetSpawn && near(person, exit.streetSpawn, 2.7)));
      if (portal) return { line, station, portal, surfaceHeight:stair?.id===portal.id?stair.height:0 };
    }
  };
  let state: PassengerSnapshot = { ...initial };
  let metroStationHoldUntil = 0;
  let arrivalBerthOrigin: 0 | 1 | undefined;
  let ambientSeat: AmbientBusSeat | undefined;
  let savedAmbient: AmbientBusCheckpoint | undefined;
  let busClock = 0;
  let busDistance: number | undefined;
  let busPhysicalElapsed: number | undefined;
  let serviceBody: RigidVehicleCheckpoint | undefined;
  let manual: ReturnType<typeof createBusDriving> | null = null;
  const physicalId = 'service/' + network.bus.id;
  const manualSlot = () => manual?.scheduledSlot;
  const manualId = () => {
    const slot = manualSlot();
    return slot === undefined ? physicalId : fleet!.nativeId(slot);
  };
  const stopControls = { throttle: 0, steer: 0, brake: 1 };
  let appliedControls: DriveInput = stopControls;
  const aboardService = () => state.mode === 'bus' && !ambientSeat && !manual;
  let walkExit: PassengerWalkExit | undefined;
  const ambientRide = () => ambientSeat && fleet?.rideDetails(ambientSeat);
  const snapshot = (): PassengerSnapshot => ({ ...state,
    ...(busClock === state.clock ? {} : { busClock }), ...(manual ? { bus: manual.snapshot() } : {}),
    ...(!manual && aboardService() && serviceBody ? { serviceBus: serviceBody } : {}),
    ...(ambientSeat ? { ambientBus: savedAmbient ?? fleet!.capture(ambientSeat) } : {}) });
  const activeMetro = () => metroService(state.routeId);
  const trip = () => state.mode === 'metro' ? activeMetro().line : network.bus;
  const serviceFor = (mode: TransitMode) => mode === 'metro' ? activeMetro().line : network.bus;
  const cycle = (mode: TransitMode) => (mode === 'bus' ? busClock : state.clock) % serviceFor(mode).headway;
  const waiting = (mode: TransitMode) => cycle(mode) < serviceFor(mode).dwell ? 0 : serviceFor(mode).headway - cycle(mode);
  const departingArrival = () => arrivalBerthOrigin !== undefined && arrivalBerthOrigin !== state.station &&
    state.clock >= metroStationHoldUntil && state.clock < metroStationHoldUntil + 9;
  const platformDoorsOpen = () => state.clock < metroStationHoldUntil || !departingArrival() && !waiting('metro');
  const berthOrigin = () => state.clock < metroStationHoldUntil || departingArrival()
    ? arrivalBerthOrigin ?? state.station : state.station;
  const readyToBoard = () => platformDoorsOpen() && berthOrigin() === state.station;
  const cabinDoorsOpen = () => state.zone === 'arrived' || (state.zone === 'onboard' && state.elapsed < 0);
  const boardingSide = () => metroBerthSide(state.routeId,state.station,state.station);
  const stationDoor = () => closestMetroDoor(metroCabinCoordinate(state.z, boardingSide()));
  const boardable = () => state.x*boardingSide() >= metro.boardingX - 1.1 &&
    Math.abs(metroCabinCoordinate(state.z, boardingSide()) - stationDoor()) <= metroDoorTolerance;
  const metroExit = () => state.metroTransfer ? undefined : activeMetro().portals[state.station].find(portal => {
    const [x, z] = portal.corridor[0];
    return Math.hypot(state.x - x, state.z - z) <= 1.3;
  });
  const atCabinDoor = () => state.x >= 0.18 &&
    Math.abs(state.z - closestMetroDoor(state.z)) <= metroDoorTolerance;
  const setPassage = (line: PassengerTrip, station: 0 | 1, pose: PassengerPose) => {
    state = { ...initial, clock: state.clock, zone: 'passage', mode: 'metro', routeId: line.id,
      station, ...pose };
  };
  const boardMetro = (pose: PassengerPose) => {
    const station = state.station;
    const elapsed = waiting('metro') ? -1.5 : cycle('metro') - activeMetro().line.dwell;
    state = { ...initial, clock: state.clock, zone: 'onboard', mode: 'metro', routeId: state.routeId,
      station, metroOrigin: station, elapsed, ...pose };
  };
  const alightMetro = (pose: PassengerPose) => {
    const station = state.station;
    arrivalBerthOrigin = state.metroOrigin!;
    metroStationHoldUntil = state.clock + 1.5;
    state = { ...initial, clock: state.clock, zone: 'platform', mode: 'metro', routeId: state.routeId,
      station, ...pose };
  };
  function enterMetroOnFoot(from: PassengerPoint, to: PassengerPoint) {
    if (state.zone !== 'street') return;
    for (const { line, station, street, passage } of gates) {
      const crossed = gateCrossing(from, to, street, street.halfWidth, 1);
      if (!crossed) continue;
      const pose = gatePosition(passage, crossed.lateral, crossed.advance);
      if (!stationOpen(pose.x,pose.z,metroService(line.id).portals[station],station,metroStationKind(line.id,station))) continue;
      setPassage(line, station, { ...pose, yaw: passage.yaw });
      return normalizeYaw(passage.yaw - street.yaw);
    }
  }
  function exitMetroOnFoot(from: PassengerSnapshot): PassengerWalkExit | undefined {
    if (from.zone !== 'passage' || state.zone !== 'passage' || from.metroTransfer || state.metroTransfer) return;
    for (const { line,station, street, passage } of gates) {
      if (line.id !== state.routeId || station !== state.station) continue;
      const crossed = gateCrossing(from, state, passage, street.halfWidth, -1);
      if (!crossed) continue;
      const position = gatePosition(street, crossed.lateral, crossed.advance);
      if ((ground.isMetroExitBlocked ?? ground.isBlocked)(position.x, position.z, 0.28)) continue;
      const yawDelta = normalizeYaw(street.yaw - passage.yaw);
      const yaw = normalizeYaw(state.yaw + yawDelta);
      state = { ...initial, clock: state.clock };
      return { pose: { ...position, yaw }, yawDelta };
    }
  }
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
  const busPhase = () => aboardService() ? state.elapsed : busPhysicalElapsed ?? phaseAt(busClock);
  const scheduledPose = busPoseAt(-network.bus.dwell);
  const scheduledBus = createBusContact(scheduledPose, ground.isBlocked);
  const busSpeed = () => {
    const frame = physics?.frame(manualId());
    if (frame) return Math.hypot(frame.velocity.x, frame.velocity.z);
    const body = manual?.body ?? scheduledBus.body;
    return Math.hypot(body.velocityX, body.velocityZ);
  };
  const serviceSpeed = () => {
    const frame = physics?.frame(physicalId);
    return frame ? Math.hypot(frame.velocity.x, frame.velocity.z) : Math.hypot(scheduledBus.body.velocityX, scheduledBus.body.velocityZ);
  };
  const busStable = () => {
    const frame = physics?.frame(manualId());
    if (frame && (frame.upright < 0.65 || Math.abs(frame.velocity.y) > 0.45 || Math.abs(frame.spin.y) > 0.20)) return false;
    return busSpeed() < 0.35 && Math.abs((manual?.body ?? scheduledBus.body).yawRate) < 0.2;
  };
  const offCourse = (nominal: PassengerPose) => {
    const turn = scheduledPose.yaw - nominal.yaw;
    return scheduledBus.moving() || Math.hypot(scheduledPose.x - nominal.x, scheduledPose.z - nominal.z) > 1e-6 ||
      Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 1e-6;
  };
  const liveServiceBus = () => {
    const phase = busPhase();
    if (phase > network.bus.travelSeconds + 5) return null;
    const frame = physics?.frame(physicalId);
    if (frame) return { x: frame.position.x, z: frame.position.z, yaw: frame.yaw };
    if (serviceBody && aboardService()) return serviceBody;
    const nominal = busPoseAt(phase);
    return offCourse(nominal) ? { ...scheduledPose } : nominal;
  };
  const liveBus = () => manual?.frame() ?? liveServiceBus();
  const streetBusStopped = () => busStable() && (manual ? !manual.frame().occupied : busPhase() < 0 ||
    (busPhase() >= network.bus.travelSeconds && busPhase() <= network.bus.travelSeconds + 5));
  const onRoad = ground.isRoad ?? (ground.surfaceAt && ((x: number, z: number) => ground.surfaceAt!(x, z) === 'asphalt'));
  function boardBus(pose: PassengerPose, seat?: AmbientBusSeat) {
    const phase = busPhase();
    const end = network.bus.travelSeconds;
    const arrived = !seat && !manual && phase >= end;
    ambientSeat = seat;
    state = { ...initial, clock: state.clock, mode: 'bus', routeId: network.bus.id,
      zone: arrived ? 'arrived' : 'onboard', station: arrived ? 1 : 0,
      elapsed: seat || manual ? 0 : Math.min(end, phase), ...pose };
  }

  function boardingAmbient(person?: PassengerPoint) {
    const service = liveBus();
    if (service && streetBusStopped() && nearBusDoor(person, service, -1)) return;
    return fleet?.atDoor(person);
  }

  function enterBusOnFoot(from: PassengerPose, to: PassengerPoint,
    obstacles: readonly DrivingObstacle[], feet: number, attempted?: PassengerPoint) {
    if (state.zone !== 'street' || manual?.frame().occupied) return;
    const tryDoor = (pose: PassengerPose, seat?: AmbientBusSeat) => {
      const a = busLocalPoint(pose, from), b = busLocalPoint(pose, to);
      const threshold = -busDoorThreshold;
      // At the shell contact the native capsule may finish just outside the doorway.
      if (attempted && b.x >= threshold - 0.10 && b.x < threshold && b.x >= a.x - 0.012) {
        const intend = busLocalPoint(pose, attempted);
        if (intend.x > a.x) {
          b.x = Math.min(intend.x, b.x + 0.10);
          b.z = intend.z;
        }
      }
      if (a.x > threshold + 0.10 || b.x <= threshold || b.x <= a.x) return;
      const t = Math.max(0, (threshold - a.x) / (b.x - a.x));
      const z = a.z + (b.z - a.z) * t;
      if (Math.abs(z - urbanBus.passengerDoor) > busDoorHalfClearance) return;
      const outside = busPoint(pose, threshold - 0.12, z);
      const sill = busPoint(pose, -urbanBus.width / 2, z);
      const neighbours = [...obstacles, ...(fleet?.obstacles(seat?.slot) ?? [])];
      const clear = (p: PassengerPoint) => !ground.isBlocked(p.x, p.z, 0.16) &&
        !neighbours.some(body => Math.hypot(p.x - body.x, p.z - body.z) < 0.27 + body.radius);
      if (!clear(outside) || !clear(sill)) return;
      const floor = ground.elevationAt?.(outside.x, outside.z);
      if (floor !== undefined && Math.abs(floor - feet) > 0.7) return;
      const turn = normalizeYaw(-pose.yaw);
      boardBus({ x: Math.max(-busDoorThreshold, b.x), z, yaw: normalizeYaw(from.yaw + turn) }, seat);
      return turn;
    };
    for (const door of fleet?.openDoors() ?? []) {
      const turn = tryDoor(door.pose, door.seat);
      if (turn !== undefined) return turn;
    }
    const pose = liveBus();
    if (pose && streetBusStopped()) return tryDoor(pose);
  }

  function exitBusOnFoot(obstacles: readonly DrivingObstacle[] = []): PassengerWalkExit | undefined {
    if (!walkExit || state.mode !== 'bus') return;
    const exit = walkExit;
    walkExit = undefined;
    if (ground.isBlocked(exit.pose.x, exit.pose.z, 0.28) ||
        [...obstacles, ...(fleet?.obstacles(ambientSeat?.slot) ?? [])]
          .some(body => Math.hypot(exit.pose.x - body.x, exit.pose.z - body.z) < body.radius + 0.28)) return;
    ambientSeat = undefined;
    state = { ...initial, clock: state.clock };
    return exit;
  }

  function streetAction(person: PassengerPoint | undefined, explicit: boolean): PassengerAction {
    if (manual?.frame().occupied) return 'exit-bus';
    const entrance = streetEntrance(person);
    if (entrance && (explicit || !gates.some(gate => gate.portal === entrance.portal))) return 'enter-metro';
    const bus = liveBus();
    if (bus && streetBusStopped()) {
      if (nearBusDoor(person, bus, 1)) return 'drive-bus';
      if (nearBusDoor(person, bus, -1)) return 'board';
    }
    if (!manual && fleet?.atDriverDoor(person)) return 'drive-bus';
    if (fleet?.atDoor(person)) return 'board';
    if (!manual && near(person, curb(network.bus.stops[0]), 2.7) && waiting('bus')) return 'wait';
    return 'none';
  }
  function prompt(person?: PassengerPoint, explicit = false): PassengerAction {
    if (state.zone === 'street') return streetAction(person, explicit);
    const exit = state.zone === 'passage' ? metroExit() : undefined;
    if (exit && (explicit || !gates.some(gate => gate.portal === exit))) return 'exit-street';
    if (state.zone === 'platform' && boardable() && !(platformDoorsOpen() && berthOrigin()!==state.station))
      return readyToBoard() ? 'board' : 'wait';
    if (state.mode === 'metro') {
      return cabinDoorsOpen() && atCabinDoor() ? 'alight' : 'none';
    }
    if (ambientSeat) {
      const detail = ambientRide();
      if (detail?.open && Math.abs(state.z) <= 1.42) return 'alight';
      if (detail?.throughService && detail.open) return 'none';
      return state.zone === 'onboard' && !state.stopRequested ? 'request-stop' : 'none';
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
    const result = prompt(person, true);
    let position: PassengerPoint | undefined;
    const cannotExit = () => ({ result: 'cannot-exit-bus' as const, snapshot: snapshot() });
    if (result === 'drive-bus') {
      const scheduled = !manual ? fleet?.atDriverDoor(person) : undefined;
      const local = liveBus();
      const scheduledSource = scheduled && (!local || !streetBusStopped() || !nearBusDoor(person, local, 1)) ? scheduled : undefined;
      const pose = scheduledSource?.frame.pose ?? local;
      if (!pose) return { result: 'none', snapshot: snapshot() };
      if (state.zone === 'street' && (!person || !busDoorAccess(person, pose, 1, ground.isBlocked, obstacles)))
        return { result: 'none', snapshot: snapshot() };
      if (manual) manual.occupy();
      else {
        const driverExit = planDriverEgress(pose, ground.isBlocked, obstacles, onRoad, Boolean(scheduledSource));
        if (!driverExit) return { result: 'none', snapshot: snapshot() };
        const body = scheduledSource?.frame.physical;
        const rigid = body && { y: body.position.y, orientation: body.rotation, velocity: body.velocity,
          angularVelocity: body.spin, steering: body.steering };
        if (scheduledSource && !fleet!.claim(scheduledSource.slot)) return { result: 'none', snapshot: snapshot() };
        manual = createBusDriving({ ...pose, speed: 0, steer: 0, remainder: 0, signal: 0, occupied: true,
          driverExit, handover: 0, ...(scheduledSource ? { scheduledSlot: scheduledSource.slot } : {}),
          ...(rigid ? { rigid } : {}) }, ground, scheduledSource ? fleet!.nativeId(scheduledSource.slot) : network.bus.id);
        if (body) manual.observe(body, stopControls);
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
      const { line, station, portal, surfaceHeight } = streetEntrance(person)!;
      setPassage(line, station, corridorGate(portal, surfaceHeight));
    } else if (result === 'exit-street') {
      const portal = metroExit()!;
      const [x, z] = portal.streetSpawn ?? portal.position;
      if ((ground.isMetroExitBlocked ?? ground.isBlocked)(x, z, 0.28))
        return { result: 'none', snapshot: snapshot() };
      position = street(portal);
    } else if (result === 'board') {
      if (state.zone === 'street') {
        const board = boardingAmbient(person);
        const pose = board ? fleet?.rideDetails(board)?.frame.pose : liveBus();
        if (!person || !pose || !busDoorAccess(person, pose, -1, ground.isBlocked, obstacles))
          return { result: 'none', snapshot: snapshot() };
        boardBus({ x: 0, z: -0.65, yaw: 0 }, board);
      } else boardMetro({ x: 0.64, z: stationDoor(), yaw: -Math.PI / 2 });
    } else if (result === 'request-stop') {
      state.stopRequested = true;
    } else if (result === 'alight') {
      const arrived = state.zone === 'arrived' ? 1 : 0;
      if (ambientSeat) {
        const detail = ambientRide();
        if (!detail?.open) return cannotExit();
        const landing = busLanding(detail.frame.pose, -1, urbanBus.passengerDoor, ground.isBlocked, obstacles, onRoad);
        if (!landing) return cannotExit();
        position = landing;
        ambientSeat = undefined;
        state = { ...initial, clock: state.clock };
      } else if (state.mode === 'bus') {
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
      else {
        const side = metroBerthSide(state.routeId,state.station, state.metroOrigin!);
        alightMetro({ ...metroCabinPoint(metro.trackX - metro.boardingX, closestMetroDoor(state.z), side),
          yaw: -Math.PI / 2 * side });
      }
    }
    if (result === 'drive-bus' || result === 'exit-bus') publishControlledBus();
    return { result, position, snapshot: snapshot() };
  }

  const busPassengerDoor = () => {
    if (ambientSeat) return ambientRide()?.open ? ambientRide()?.frame.pose : null;
    return streetBusStopped() && (manual || state.elapsed < 0 || state.zone === 'arrived') ? liveBus() : null;
  };

  function walkTransfer(kind: 'krasny' | 'sibirskaya', next: PassengerPoint, yaw: number) {
    for (const {id,ends} of transferEnds) {
      if (!state.metroTransfer) {
        const end=ends.find(end=>end.kind===kind)!;
        if (!gateCrossing(state,next,end.gate,end.width,1)) continue;
        Object.assign(state,next,{metroTransfer:id,zone:'passage',yaw});
        arrivalBerthOrigin=undefined;
        metroStationHoldUntil=0;
        return true;
      }
      if (id!==state.metroTransfer) continue;
      const frame=metroFrames[kind];
      for (const end of ends) {
        const dest=metroFrames[end.kind];
        const [x,z]=dest.local(...frame.world(state.x,state.z));
        const [nx,nz]=dest.local(...frame.world(next.x,next.z));
        if (!gateCrossing({x,z},{x:nx,z:nz},end.gate,end.width,-1)) continue;
        Object.assign(state,{x:nx,z:nz,zone:'platform',metroTransfer:undefined,station:end.station,
          routeId:end.routeId,yaw:normalizeYaw(yaw+frame.yaw-dest.yaw)});
        return true;
      }
    }
    return false;
  }

  function step(dt: number, motion?: PassengerMotion, obstacles: readonly DrivingObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return snapshot();
    dt = Math.min(dt, 0.25);
    walkExit = undefined;
    state.clock += dt;
    manual?.advanceDriver(dt, obstacles);
    if (manual && physics) {
      appliedControls = stopControls;
      const stateBus = manual.snapshot(), id = manualId();
      if (stateBus.occupied || physics.near(stateBus) || (physics.hasVehicle(id) && !physics.hibernateParked(id)))
        physics.drive(id, stateBus, appliedControls, 'bus', undefined, false, !stateBus.occupied);
    }
    let busDelta = 0;
    if (!manual || manualSlot() !== undefined) {
      const currentPhase = busPhase();
      const next = phaseAt(busClock + dt);
      const base = busPoseAt(currentPhase), target = busPoseAt(next);
      const difference = target.yaw - base.yaw;
      if (physics && (physics.hasVehicle(physicalId) || physics.near(serviceBody ?? base))) {
        const end = network.bus.travelSeconds;
        if (currentPhase > end + 5 && !aboardService() && !(physics.frame(physicalId)?.impactRecovery)) {
          physics.remove(physicalId);
          scheduledBus.reset(target);
          busDistance = busPhysicalElapsed = undefined;
          serviceBody = undefined;
          busClock += dt;
        } else {
          const registration = { ...scheduledPose, ...serviceBody, speed: serviceSpeed() };
          busDistance ??= distanceAtPhase(currentPhase);
          const remaining = busLength - busDistance;
          if (currentPhase < 0 || currentPhase >= end || remaining < 0.65) {
            physics.drive(physicalId, registration, stopControls, 'bus',undefined,true);
            if (currentPhase >= end && !aboardService()) busPhysicalElapsed = currentPhase + dt;
          } else {
            const lookAhead = 4.5 + 0.52 * serviceSpeed();
            const goal = busPath.at(busDistance + lookAhead);
            const speed = Math.min(8.6, Math.sqrt(2 * 1.25 * remaining));
            physics.guide(physicalId, registration, { ...goal, speed }, 'bus');
          }
          busClock += dt;
          if (currentPhase < 0) busDelta = dt;
        }
      } else if (aboardService() && state.zone === 'arrived') {
        const localObstacles = obstacles.filter(o => Math.abs(o.x - base.x) < 22 && Math.abs(o.z - base.z) < 22);
        scheduledBus.move({ x: 0, z: 0, yaw: 0 }, dt, localObstacles, base);
      } else {
        const localObstacles = obstacles.filter(o => Math.abs(o.x - base.x) < 22 && Math.abs(o.z - base.z) < 22);
        let advanced = false;
        if (next > network.bus.travelSeconds + 5 || next < currentPhase) {
          advanced = next > network.bus.travelSeconds + 5 || busSpaceOpen(target, ground.isBlocked, localObstacles);
          if (advanced) scheduledBus.reset(target);
        } else if (!busSpaceOpen(target, ground.isBlocked, localObstacles)) {
          scheduledBus.move({ x: 0, z: 0, yaw: 0 }, dt, localObstacles, base);
        } else {
          advanced = scheduledBus.move({ x: target.x - base.x, z: target.z - base.z,
            yaw: Math.atan2(Math.sin(difference), Math.cos(difference)) }, dt, localObstacles, base);
        }
        if (advanced) {
          busClock += dt;
          busDelta = dt;
        }
      }
    }
    if (state.zone === 'onboard' && ambientSeat) {
      const detail = ambientRide();
      if (detail?.open) {
        const arrival = detail.throughService ? detail.lastStop : ambientSeat.origin + 1;
        if (detail.currentStop === arrival) {
          state.zone = 'arrived';
          state.station = 1;
        } else if (detail.throughService && detail.currentStop > ambientSeat.origin) {
          state.stopRequested = false;
        }
      } else if (!detail?.open) state.elapsed += dt;
    } else if (state.zone === 'onboard') {
      state.elapsed = Math.min(trip().travelSeconds, state.elapsed + (state.mode === 'bus' ? busDelta : dt));
      if (state.elapsed >= trip().travelSeconds - 1e-9) {
        state.elapsed = trip().travelSeconds;
        state.zone = 'arrived';
        state.station = state.mode === 'metro' ? otherStation(state.metroOrigin!) : 1;
      }
    }
    if (state.mode === 'bus' && state.x < -0.6 && !busPassengerDoor()) state.x = -0.6;
    if (state.mode === 'metro') {
      if (state.zone === 'platform' && Math.abs(state.x) > metro.platformWalkHalfWidth &&
          (!platformDoorsOpen() || !metroBridge(state.x, state.z, metroBerthSide(state.routeId,state.station,berthOrigin()))))
        state.x = Math.sign(state.x) * metro.platformWalkHalfWidth;
      if (state.zone === 'onboard' && !cabinDoorsOpen() && state.x > metro.cabinWalkHalfWidth)
        state.x = metro.cabinWalkHalfWidth;
    }
    if (motion?.squat && state.mode && state.zone !== 'street') state.squatting = !state.squatting;
    if (!motion || state.zone === 'street' || state.squatting) return snapshot();
    const side = limit(motion.side, -1, 1), forward = limit(motion.forward, -1, 1);
    const norm = Math.max(1, Math.hypot(side, forward));
    const speed = motion.run && state.mode === 'metro' ? RUN_SPEED : 1.57;
    const dx = -side * (dt * speed) / norm, dz = forward * (dt * speed) / norm;
    if (Math.abs(dx) + Math.abs(dz) < 1e-6) return snapshot();
    const { x, z } = state;
    if (state.zone === 'passage' || state.zone === 'platform') {
      const routes = activeMetro().portals[state.station];
      const kind = metroStationKind(state.routeId,state.station);
      const increments = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / .10);
      const open = state.zone === 'platform' && platformDoorsOpen();
      const side = metroBerthSide(state.routeId,state.station,berthOrigin());
      const stationWalkOpen = (sx: number, sz: number) =>
        stationOpen(sx, sz, routes, state.station,kind,state.metroTransfer) || open && metroBridge(sx, sz, side);
      for (let i = 0; i < increments; i++) {
        const nextX = state.x + dx / increments;
        const nextZ = state.z + dz / increments;
        if(enabledTransfer && (kind==='krasny'||kind==='sibirskaya') &&
          walkTransfer(kind,{x:nextX,z:nextZ},Math.atan2(dx,dz))) return snapshot();
        if (open && readyToBoard() && state.x*side > metro.platformWalkHalfWidth && nextX*side > metroPlatformDoorX &&
            fitsMetroDoor(metroCabinCoordinate(state.z,side))) {
          boardMetro({ x: metro.trackX-nextX*side,z:metroCabinCoordinate(state.z,side),
            yaw:normalizeYaw(Math.atan2(dx,dz)+metroCabinRotation(side)) });
          return snapshot();
        }
        if (stationWalkOpen(nextX, state.z)) state.x = nextX;
        if (stationWalkOpen(state.x,nextZ)) state.z = nextZ;
      }
      state.zone = !state.metroTransfer && isPlatform(state.z) && Math.abs(state.x)<=metroPlatformDoorX ? 'platform' : 'passage';
    } else {
      const bus = state.mode === 'bus';
      const halfWidth = bus ? 0.6 : metro.cabinWalkHalfWidth;
      const span = bus ? { front: -3.45, rear: 3.4 } : cabinSpan(z);
      if (!span) return snapshot();
      if (bus) {
        const door = busPassengerDoor();
        const nextX = x + dx;
        const fits = (doorZ: number) => Math.abs(doorZ - urbanBus.passengerDoor) <= busDoorHalfClearance;
        const nextZ = limit(z + dz, span.front, span.rear);
        if (door && nextX < -busDoorThreshold && x >= -busDoorThreshold && fits(z) && fits(nextZ)) {
          walkExit = { pose: { ...busPoint(door, -busDoorThreshold - 0.04, nextZ),
            yaw: normalizeYaw(Math.atan2(dx, dz) + door.yaw) }, yawDelta: door.yaw };
        }
        state.x = limit(nextX, door && fits(z) ? -busDoorThreshold : -halfWidth, halfWidth);
        if (state.x >= -halfWidth || fits(nextZ)) state.z = nextZ;
        if (x !== state.x || z !== state.z) state.yaw = Math.atan2(state.x - x, state.z - z);
        return snapshot();
      }
      const openDoor = cabinDoorsOpen() && fitsMetroDoor(z);
      if (openDoor && x + dx > metroCabinDoorX) {
        const side = metroBerthSide(state.routeId,state.station,state.metroOrigin!);
        const at = metroCabinPoint(Math.min(x + dx, metro.trackX - metro.platformWalkHalfWidth), z, side);
        alightMetro({ ...at, yaw: normalizeYaw(Math.atan2(dx, dz) + metroCabinRotation(side)) });
        return snapshot();
      }
      state.x = limit(x + dx, -halfWidth, openDoor ? metroCabinDoorX : halfWidth);
      const nextZ = limit(z + dz, span.front, span.rear);
      if (state.x <= halfWidth || fitsMetroDoor(nextZ)) state.z = nextZ;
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
    const fleetBus = value.ambientBus === undefined ? undefined : readAmbientBus(value.ambientBus);
    const clock = value.busClock ?? value.clock;
    if (value.squatting !== undefined && (typeof value.squatting !== 'boolean' || !value.mode || value.zone === 'street')) return false;
    const ride = value.zone === 'onboard' || value.zone === 'arrived';
    const kind=metroStationKind(value.routeId,value.station);
    if (value.metroTransfer !== undefined && (!enabledTransfer || value.mode !== 'metro' || value.zone !== 'passage' ||
        (value.metroTransfer!=='central' && value.metroTransfer!=='vestibule') ||
        (kind!=='krasny' && kind!=='sibirskaya'))) return false;
    if (value.metroOrigin !== undefined && (value.mode !== 'metro' || !ride ||
        (value.metroOrigin !== 0 && value.metroOrigin !== 1))) return false;
    if (value.ambientBus !== undefined && (!fleetBus || !fleet?.accepts(fleetBus, value.zone === 'arrived') ||
        value.mode !== 'bus' || !ride || value.serviceBus !== undefined)) return false;
    if ((value.serviceBus !== undefined && (!savedService || bus || !ride || value.mode !== 'bus' ||
        ground.isLoaded && !ground.isLoaded(savedService.x, savedService.z))) ||
        (value.bus !== undefined && !bus) || !Number.isFinite(clock) || clock < 0 || clock > value.clock + 1e-6 ||
        (bus && (bus.scheduledSlot !== undefined && (!fleet?.hasSlot(bus.scheduledSlot) || fleetBus?.slot === bus.scheduledSlot) ||
          !busSpaceOpen(bus, ground.isBlocked, []) ||
          ground.isBlocked(bus.driverExit.x, bus.driverExit.z, 0.28) ||
          (bus.occupied && value.zone !== 'street')))) return false;
    let { elapsed, x, z, metroOrigin } = value;
    if (value.zone === 'street') {
      if (value.mode !== null || value.routeId !== null || value.station !== 0 || value.elapsed !== 0 || value.stopRequested)
        return false;
    } else {
      if (value.mode !== 'bus' && value.mode !== 'metro') return false;
      const metroLine=metroService(value.routeId);
      const service = value.mode==='metro' ? metroLine.line : network.bus;
      if (value.routeId !== service.id || (value.stopRequested && value.mode !== 'bus')) return false;
      if (value.zone === 'passage' || value.zone === 'platform') {
        const portals=metroLine.portals[value.station];
        const authored=kind==='sibirskaya'||kind==='garina'||Boolean(value.metroTransfer);
        if (value.mode !== 'metro' || value.elapsed !== 0 ||
            (!stationOpen(value.x,value.z,portals,authored?value.station:undefined,authored?kind:undefined,value.metroTransfer) &&
              !(value.zone==='platform'&&metroBridge(value.x,value.z))) ||
            (value.zone === 'platform') !== (!value.metroTransfer&&isPlatform(value.z)&&Math.abs(value.x)<=metroPlatformDoorX)) return false;
        // An older platform checkpoint can occupy the footprint of a new column or railing.
        if (!authored && !metroBridge(x,z) && !stationOpen(x,z,portals,value.station)) x = (x < 0 ? -1 : 1) * 1.76;
      } else {
        if (fleetBus ? value.elapsed < 0 : value.elapsed < -service.dwell || value.elapsed > service.travelSeconds ||
            (value.zone === 'arrived') !== (value.elapsed >= service.travelSeconds)) return false;
        if (value.mode === 'bus') {
          if (value.x > 0.6 || value.x < -busDoorThreshold ||
              (value.x < -0.6 && Math.abs(value.z - urbanBus.passengerDoor) > busDoorHalfClearance) ||
              value.z < -3.45 || value.z > 3.4 ||
              (value.zone === 'arrived') !== (value.station === 1)) return false;
        } else if (metroOrigin === undefined) {
          if (Math.abs(value.x) > 0.76 || Math.abs(value.z) > 6.7 ||
              (value.zone === 'arrived') !== (value.station === 1)) return false;
          metroOrigin = 0;
          z = limit(z, metroCabinSpans[0].front, metroCabinSpans[0].rear);
          // Retain the old checkpoint's distance rather than the clock time
          // from its original sinusoidal movement curve.
          if (value.zone === 'onboard' && elapsed >= 0)
            elapsed = metroLine.profiles[0].time(metroLine.routes[0].length * easing(elapsed / service.travelSeconds));
        } else {
          const limitX = (value.zone === 'arrived' || value.elapsed < 0) && fitsMetroDoor(z)
            ? metroCabinDoorX : metro.cabinWalkHalfWidth;
          if (x < -metro.cabinWalkHalfWidth || x > limitX || !cabinSpan(z) ||
              value.station !== (value.zone === 'arrived' ? otherStation(metroOrigin) : metroOrigin)) return false;
        }
      }
    }
    state = { zone: value.zone, mode: value.mode, routeId: value.routeId, station: value.station, clock: value.clock,
      elapsed, x, z, yaw: value.yaw, stopRequested: value.stopRequested,
      ...(value.squatting !== undefined ? { squatting: value.squatting } : {}),
      ...(value.metroTransfer !== undefined ? { metroTransfer: value.metroTransfer } : {}),
      ...(metroOrigin !== undefined ? { metroOrigin } : {}) };
    metroStationHoldUntil = value.zone === 'platform' && metroBridge(x, z) ? value.clock + 1.5 : 0;
    arrivalBerthOrigin = value.zone === 'platform' && metroBridge(x, z)
      ? (x < 0 ? otherStation(value.station) : value.station) : undefined;
    ambientSeat = fleetBus && { slot: fleetBus.slot, origin: fleetBus.origin };
    savedAmbient = fleetBus;
    busClock = clock;
    busDistance = busPhysicalElapsed = undefined;
    serviceBody = savedService;
    manual = bus ? createBusDriving(bus, ground, bus.scheduledSlot === undefined ? network.bus.id : fleet!.nativeId(bus.scheduledSlot)) : null;
    scheduledBus.reset(serviceBody ? { x: serviceBody.x, z: serviceBody.z, yaw: serviceBody.yaw } : busPoseAt(busPhase()));
    return true;
  }

  function presentation(person?: PassengerPoint): PassengerPresentation {
    const scene = state.zone === 'street' ? 'street'
      : state.zone === 'passage' || state.zone === 'platform' ? 'station' : state.mode!;
    const action = prompt(person);
    const selectedAmbient = ambientSeat ?? (scene === 'street' && action === 'board' ? boardingAmbient(person) : undefined);
    const fleetTrip = selectedAmbient && fleet?.rideDetails(selectedAmbient);
    const entrance = scene === 'street' ? streetEntrance(person) : undefined;
    const selected = entrance?.line ?? trip();
    const stopIndex = entrance?.station ?? state.station;
    const stop = selected.stops[stopIndex];
    const isMetro = selected !== network.bus;
    const origin = state.metroOrigin ?? stopIndex;
    const target = otherStation(origin);
    const selectedMetro=metroService(selected.id);
    const { at: metroAt, length: metroLength } = selectedMetro.routes[origin];
    const metroTravel = selectedMetro.profiles[origin];
    const distance = isMetro ? metroTravel.distance(state.elapsed) : 0;
    const progress = isMetro ? distance / metroLength : fleetTrip?.progress ?? limit(state.elapsed / selected.travelSeconds, 0, 1);
    const bus = manual?.snapshot();
    const busPose = liveBus();
    const vehiclePose = scene === 'metro' ? metroAt(progress) : scene === 'bus' ? fleetTrip?.frame.pose ?? busPose : null;
    const doorsOpen = fleetTrip ? fleetTrip.open : (state.zone === 'platform' && platformDoorsOpen()) ||
      state.zone === 'arrived' || (state.zone === 'onboard' &&
        (state.elapsed < 0 || state.mode === 'bus' && Boolean(bus && !bus.occupied)));
    const remainingMeters = metroLength - distance;
    const moving = scene === 'metro' && state.zone === 'onboard' && state.elapsed >= 0;
    const incoming=state.zone==='arrived' ||
      state.zone==='platform'&&platformDoorsOpen()&&berthOrigin()!==state.station;
    const phase: MetroJourney['phase'] = incoming ? 'arrived'
      : moving ? (remainingMeters < 180 ? 'approaching' : state.elapsed < 8 ? 'departing' : 'en-route')
      : doorsOpen ? 'boarding' : 'waiting';
    const portal = entrance?.portal ?? (state.zone === 'passage' ? metroExit() : undefined);
    return { state: snapshot(), scene, action, waitSeconds: action === 'wait' ? Math.ceil(waiting(state.mode ?? 'bus')) : 0,
      direction: fleetTrip?.destination ?? (isMetro && origin === 1 ? selected.reverseDirection ?? selected.stops[0].label : selected.direction),
      route: fleetTrip?.routeNumber ?? selected.route,
      stop: fleetTrip ? state.zone === 'arrived' ? fleetTrip.target : fleetTrip.start : stop.label,
      doorsOpen, progress, travelSeconds: fleetTrip ? 0 : selected.travelSeconds, vehiclePose, busPose,
      busDoorsOpen: streetBusStopped(), busSignal: bus?.signal ?? 0, driverExit: manual?.driverPosition() ?? null,
      driverHandover: bus?.handover ?? 1,
      busSpeed: manual || offCourse(busPoseAt(busPhase())) ? busSpeed() : 0,
      busPhysical: physics?.frame(manualId()),
      ...(bus?.scheduledSlot !== undefined ? { controlledBusSlot: bus.scheduledSlot, separateServiceBus: {
        pose: liveServiceBus(), physical: physics?.frame(physicalId), speed: serviceSpeed(),
      } } : {}),
      passengerBusPhysical: scene === 'bus' ? fleetTrip?.frame.physical ?? (!fleetTrip ? physics?.frame(manualId()) : undefined) : undefined,
      ...(fleetTrip ? { ambientJourney: { start: fleetTrip.start, target: fleetTrip.target } } : {}),
      ...(ambientSeat ? { ambientBusSlot: ambientSeat.slot } : {}),
      ...(scene === 'station' ? { metroBerthOrigin: berthOrigin() } : {}),
      ...(scene === 'station' && departingArrival() ? { metroDepartureSeconds: state.clock - metroStationHoldUntil } : {}),
      ...(isMetro ? { metroJourney: {
        phase, current: moving ? null : stop.label,
        next: phase === 'arrived' ? null : selected.stops[target].label,
        remainingMeters, remainingSeconds: selected.travelSeconds - Math.max(state.elapsed, 0),
        lengthMeters: metroLength, speedMps: moving ? metroTravel.speed(state.elapsed) : 0,
        ...(portal ? { portal: portal.label } : {}),
      } } : {}) };
  }

  function busObstacles(): DrivingObstacle[] {
    const bus = liveBus(), driver = manual?.driverPosition();
    const separate = manualSlot() === undefined ? undefined : liveServiceBus();
    return [...(bus ? (physics?.hasVehicle(manualId()) ? busFootprint(bus) : manual?.obstacles() ?? scheduledBus.obstacles()) : []),
      ...(separate ? busFootprint(separate) : []),
      ...(driver ? [{ ...driver, radius: 0.3 }] : [])];
  }
  const driveBus = (dt: number, controls: DriveInput, obstacles: readonly DrivingObstacle[]) => {
    if (physics && manual) {
      const stateBus = manual.snapshot();
      appliedControls = stateBus.handover >= 1 ? controls : stopControls;
      physics.drive(manualId(), stateBus, appliedControls, 'bus');
      return manual.frame();
    }
    const driver = manual?.driverPosition();
    const result = manual?.step(dt, controls, driver ? [...obstacles, { ...driver, radius: 0.3 }] : obstacles);
    publishControlledBus();
    return result;
  };

  function publishControlledBus() {
    const slot = manualSlot(), frame = manual?.frame();
    if (slot !== undefined && frame) fleet!.presentClaim(slot, frame, frame.speed, frame.physical, manual!.snapshot().signal,
      !frame.occupied && streetBusStopped() && Boolean(busLanding(frame, -1, urbanBus.passengerDoor,
        ground.isBlocked, fleet!.obstacles(), onRoad)));
  }

  function syncPhysical() {
    if (manual) {
      const frame = physics?.frame(manualId());
      if (frame) manual.observe(frame, appliedControls);
      publishControlledBus();
      if (manualSlot() === undefined) return;
    }
    const frame = physics?.frame(physicalId);
    if (!frame) return;
    {
      Object.assign(scheduledPose, { x: frame.position.x, z: frame.position.z, yaw: frame.yaw });
      serviceBody = rigidVehicleCheckpoint(frame);
      scheduledBus.restoreMotion(frame.speed);
      if (busDistance === undefined || busPhase() < 0 || busPhase() >= network.bus.travelSeconds) return;
      busDistance = Math.max(busDistance, projectingDistance(busPath, busDistance, frame.position));
      const end = network.bus.travelSeconds;
      const arrived = busLength - busDistance < 1.15 && busStable();
      busPhysicalElapsed = arrived ? end : Math.min(end - 0.00001, phaseAtDistance(busDistance));
      if (aboardService() && state.zone === 'onboard') {
        state.elapsed = busPhysicalElapsed;
        if (arrived) {
          state.zone = 'arrived';
          state.station = 1;
        }
      }
    }
  }

  return { snapshot, step, interact, restore, presentation, busObstacles, driveBus, syncPhysical,
    enterBusOnFoot, exitBusOnFoot, enterMetroOnFoot, exitMetroOnFoot, isMetroStreetAnchor: (person: PassengerPoint) => Boolean(streetEntrance(person)),
    ambientReservation: () => ambientSeat,
    ambientDoorSlot: (person: PassengerPoint) => ambientSeat?.slot ??
      (state.zone === 'street' ? fleet?.atDriverDoor(person)?.slot ?? boardingAmbient(person)?.slot : undefined),
    ambientOrigin: () => ambientSeat && fleet?.startPose(ambientSeat),
    resumeAmbient: () => {
      const slot = manualSlot();
      if (slot !== undefined) {
        fleet!.restoreClaim(slot);
        publishControlledBus();
      }
      if (!savedAmbient) return;
      fleet!.resume(savedAmbient, state.zone === 'arrived');
      savedAmbient = undefined;
    },
    busFrame: () => manual?.frame(),
    setBusSignal: (direction: BusSignal) => manual?.signal(direction) };
}
