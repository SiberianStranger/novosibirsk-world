import { gearClearance, landingHeight, helicopter, clearAircraft, neutralFlight, operaApron, parkedMi2, type FlightInput } from './aircraft';
import { cityAirspace } from '../world/airspace';
import { frameProfile } from '../diagnostics/frame-profile';
import { insideSurface, polyBounds, roadLookup, StreetMap, type Point, type Surface, type Way } from '../world/area';
import type { DistrictZone, loadStreamedSquare } from '../world/streamed-square';
import { createDriving, type DriveInput, type DrivingObstacle, type DrivingSnapshot, type DrivingSurface, type ParkedTrafficFrame } from './driving';
import { createPassenger, metroTrip, type PassengerNetwork, type PassengerPoint,
  type PassengerPresentation, type PassengerSnapshot } from './passenger';
import { createTrams } from './tram';
import { createRailBoarding, type RailPassengerSave } from './rail-boarding';
import { createRegionalRailService } from './regional-rail-service';
import { makeNetworkBusRoutes, type PublicTransitNetwork } from './network-bus-routes';
import { mappedSignalSites } from './network-traffic-signals';
import { metroCabinPoint, metroCabinRotation } from '../world/metro-layout';
import { metroBerthSide, metroFrames, metroStationKind } from '../world/metro-dzerzhinskaya';
import { streetMetroMouths } from '../world/metro-entrances';
import { stationCourtCut } from '../world/station-corridor';
import type { BusSignal } from './bus-driving';
import { makeCityTraffic, makeScheduledBusRoutes } from './city-traffic';
import { createScheduledBusTraffic } from './scheduled-buses';
import { legacyVazModelAt, vazModelAt, type VazModel } from './vaz-profiles';
import { fallTiming, pedestrianMass, type PedestrianFall } from './pedestrian-contact';
import { advanceBailout, type BailoutPose } from './bailout';
import type { StreetCharacterIntent } from './street-character';
import type { SaveSnapshot } from './save';
import { starterDeck, type TrafficCarFrame } from './traffic-car-body';
import { createTrafficRiding, walkerMeetsCarBody } from './traffic-riding';
import { advanceWalker, angle, clearFlight, RUN_SPEED, SPRINT_SPEED, SPRINT_TAPER, step, WALK_SPEED,
  walkerFeetHeight, type Motion, type Walker } from './walk';
import type { CityRigidPhysics } from './city-rigid-physics';
import { ambientIndex, ambientNativeId, ambientSaveId, boardingSpeed, canTakeTrafficCar, driverDoorReach,
  driverExitDuration, parkedIndex, parkedNativeId, parkedSaveId, planTrafficDriverExit, presentDriverExit,
  type DriverExit, type SteeringSide } from './car-takeover';

type District = Pick<Awaited<ReturnType<typeof loadStreamedSquare>>, 'world' | 'streetMap' | 'update'>;
type StarterCar = { id: string; position: Point; headingDeg: number };
export type DrivingRoad = { points: Point[]; width: number };
type Traffic = {
  trafficStep(dt: number, obstacles: readonly DrivingObstacle[]): void;
  trafficGreen?(phase: 0 | 1): boolean;
  trafficObstacles(): readonly DrivingObstacle[];
  peopleDoorOccupancy?(): ReadonlySet<number>;
  pedestrianObstacles?(): readonly DrivingObstacle[];
  streetCharacters?(): readonly StreetCharacterIntent[];
  trafficCars?(): readonly TrafficCarFrame[];
  claimTraffic?(index: number): boolean;
  restoreTrafficClaims?(indices: readonly number[]): void;
  parkedTrafficCars?(): readonly ParkedTrafficFrame[];
  claimParkedTraffic?(index: number): boolean;
  restoreParkedTrafficClaims?(indices: readonly number[]): void;
  reseatTraffic(obstacles: readonly DrivingObstacle[]): void;
  syncPhysicalTraffic?(): void;
};

export function createDrivingGround(map: StreetMap, roads: readonly DrivingRoad[]) {
  const onRoad = roadLookup([...map.data.roads.filter((road) => !road.layer), ...roads], 0.45);
  const onPath = roadLookup(map.data.paths);
  const size = 32;
  const cells = new Map<string, { polygon: Surface; loose: boolean }[]>();
  for (const polygon of map.data.surfaces) {
    const loose = ['park', 'grass', 'wood'].includes(polygon.kind);
    if (!loose && !['parking', 'paving', 'memorial'].includes(polygon.kind)) continue;
    const entry = { polygon, loose };
    const b = polyBounds(polygon.rings[0]);
    for (let x = Math.floor(b.minX / size); x <= Math.floor(b.maxX / size); x++) {
      for (let z = Math.floor(b.minZ / size); z <= Math.floor(b.maxZ / size); z++) {
        const key = `${x},${z}`;
        const entries = cells.get(key) ?? [];
        entries.push(entry);
        cells.set(key, entries);
      }
    }
  }
  return {
    surfaceAt(x: number, z: number): DrivingSurface {
      if (map.regional && !map.legacyCovered(x, z)) {
        const ground = map.regional.ground(x, z);
        return ground === 'grass' ? 'loose' : ground;
      }
      if (onRoad(x, z)) return 'asphalt';
      const entries = cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`);
      if (!entries || onPath(x, z)) return 'paving';
      let ground: DrivingSurface = 'paving';
      for (const { polygon, loose } of entries) {
        if (!insideSurface(x, z, polygon)) continue;
        if (!loose) return 'paving';
        ground = 'loose';
      }
      return ground;
    },
    elevationAt: (x: number, z: number) => map.elevation(x, z),
  };
}

function clearOfVehicles(x: number, z: number, radius: number, obstacles: readonly DrivingObstacle[]) {
  return !obstacles.some((body) => (x - body.x) ** 2 + (z - body.z) ** 2 < (radius + body.radius) ** 2);
}

/**
 * Exact 4 m open-cell accelerator for static `surface.ambientDrivingOpen(x, z, r)`.
 * If the 4x4 m cell center is open with `r + 2.84 m` (> half-diagonal 2*sqrt(2)),
 * every point inside the cell is strictly contained in that open disk.
 * Non-radius-monotone point checks (metro mouths, station court, waterfront)
 * bypass the cell cache and always call `ambientDrivingOpen` directly.
 */
function makeAmbientBlocked(surface: StreetMap) {
  const halfDiag = 0.72;
  const unsafeBoxes: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  for (const mouth of streetMetroMouths) {
    const b = polyBounds(mouth.line);
    const pad = mouth.width + 6;
    unsafeBoxes.push({ minX: b.minX - pad, maxX: b.maxX + pad, minZ: b.minZ - pad, maxZ: b.maxZ + pad });
  }
  const courtB = polyBounds(stationCourtCut);
  unsafeBoxes.push({ minX: courtB.minX - 10, maxX: courtB.maxX + 10, minZ: courtB.minZ - 10, maxZ: courtB.maxZ + 10 });
  if (surface.waterfront) {
    const wb = surface.waterfront.bounds;
    unsafeBoxes.push({ minX: wb.minX - 6, maxX: wb.maxX + 6, minZ: wb.minZ - 6, maxZ: wb.maxZ + 6 });
  }
  const cellOverlapsUnsafe = (ix: number, iz: number) => {
    for (let i = 0; i < unsafeBoxes.length; i++) {
      const b = unsafeBoxes[i];
      if (ix + 1 >= b.minX && ix <= b.maxX && iz + 1 >= b.minZ && iz <= b.maxZ) return true;
    }
    return false;
  };
  const busCache = new Map<number, number>();
  const caches = new Map<number, Map<number, number>>([[122, busCache]]);
  return (x: number, z: number, radius: number): boolean => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return true;
    const ix = Math.floor(x), iz = Math.floor(z);
    const key = (ix + 131072) * 262144 + (iz + 131072);
    let cache: Map<number, number>;
    if (radius === 1.22) {
      cache = busCache;
    } else {
      const rKey = Math.round(radius * 100);
      let c = caches.get(rKey);
      if (!c) { c = new Map(); caches.set(rKey, c); }
      cache = c;
    }
    let state = cache.get(key);
    if (state === 1) return false;
    if (state === undefined) {
      if (cache.size >= 65536) cache.clear();
      state = !cellOverlapsUnsafe(ix, iz) && surface.ambientDrivingOpen(ix + 0.5, iz + 0.5, radius + halfDiag) ? 1 : 0;
      cache.set(key, state);
      if (state === 1) return false;
    }
    return !surface.ambientDrivingOpen(x, z, radius);
  };
}

export function createCitySession(
  district: District, pocket: StreetMap, network: PassengerNetwork,
  starter: StarterCar, roads: readonly DrivingRoad[],
  createPhysics?: (ground: ReturnType<typeof createDrivingGround>) => CityRigidPhysics,
  publicTransit?: PublicTransitNetwork,
  northernRoads?: readonly Way[],
  northernPaths?: readonly Way[],
  tramsEnabled = false,
) {
  const surface = district.streetMap;
  const drivingGround = createDrivingGround(surface, roads);
  const physics = createPhysics?.(drivingGround), starterId = `owned/${starter.id}`;
  const trams = tramsEnabled ? createTrams({
    height: (x,z) => surface.elevation(x,z), covered: (x,z) => surface.covered(x,z),
    open: (x,z,radius) => surface.open(x,z,radius),
  }) : undefined;
  const railway = surface.railway;
  let platformOpenRev = -1;
  const platformOpenCache = new Map<string, boolean>();
  const platformOpenCached = (x: number, z: number, y: number) => {
    const rev = surface.regional?.revision ?? 0;
    if (rev !== platformOpenRev) {
      platformOpenRev = rev;
      platformOpenCache.clear();
    }
    const key = `${x},${z},${y}`;
    let result = platformOpenCache.get(key);
    if (result === undefined) {
      if (platformOpenCache.size >= 512) platformOpenCache.clear();
      result = !surface.covered(x, z) || surface.walkingOpen(x, z, y + .04, .22);
      platformOpenCache.set(key, result);
    }
    return result;
  };
  const regionalRail = railway && createRegionalRailService(railway, {
    hooks: {
      covered: (x,z) => surface.covered(x,z),
      platformOpen: platformOpenCached,
    },
  });
  const rail = regionalRail && railway && createRailBoarding(regionalRail, railway,
    (x,z,y) => surface.covered(x,z) && surface.walkingOpen(x,z,y + .04,.22));
  const initialRailFleet = regionalRail?.snapshot();
  let railFrameCache: {
    x: number; z: number; pinned?: string; revision: number; carry: number; allStopped: boolean;
    frames: ReturnType<NonNullable<typeof regionalRail>['frames']>;
  } | undefined;
  let tramFrameCache: { x: number; z: number; tickId: number; frames: ReturnType<NonNullable<typeof trams>['frames']> } | undefined;
  let simTickId = 0;
  function invalidateTransitCaches() {
    railFrameCache = undefined;
    tramFrameCache = undefined;
  }
  function getRailFrames(focus: { x: number; z: number }, pinned?: string) {
    if (!regionalRail) return [];
    const rev = surface.regional?.revision ?? 0;
    const c = railFrameCache;
    if (c && c.pinned === pinned && c.revision === rev &&
        Math.abs(focus.x - c.x) < 10 && Math.abs(focus.z - c.z) < 10 &&
        (c.carry === 0 || (c.allStopped && c.carry < 0.099))) {
      return c.frames;
    }
    const frames = regionalRail.frames(focus, pinned);
    const allStopped = frames.every(train => train.speed === 0 && (train.cars.every(car => car.doorSeconds === 0 || car.doorSeconds >= 1.3)));
    railFrameCache = { x: focus.x, z: focus.z, pinned, revision: rev, carry: 0, allStopped, frames };
    return frames;
  }
  function getTramFrames(focus: { x: number; z: number }) {
    if (!trams) return [];
    const c = tramFrameCache;
    if (c && c.tickId === simTickId && c.x === focus.x && c.z === focus.z) return c.frames;
    const frames = trams.frames(focus);
    tramFrameCache = { x: focus.x, z: focus.z, tickId: simTickId, frames };
    return frames;
  }
  const zeroDrive = { throttle: 0, steer: 0, brake: 0 };
  const coreBusRoutes = makeScheduledBusRoutes(district.world.roads, district.world.playableCells,
    publicTransit?.stops.filter(stop => stop.kind === 'platform' && stop.modes.includes('bus')));
  const { roads: mappedRoads, paths, playableCells } = district.world;
  const sites = publicTransit ? mappedSignalSites(makeCityTraffic(mappedRoads, paths, playableCells).seeds.map(seed => seed.path), paths) : undefined;
  const localBusNetwork = makeNetworkBusRoutes(publicTransit, mappedRoads, coreBusRoutes.map(route => route.relation ?? 0), sites,
    (x, z) => surface.regional?.covered(x, z, 0) ? surface.regional.localMap?.(x, z).roads : undefined,
    northernRoads, northernPaths);
  const ambientBlocked = makeAmbientBlocked(surface);
  const scheduledBuses = createScheduledBusTraffic([...coreBusRoutes, ...localBusNetwork], ambientBlocked, physics);
  const startPose = {
      vehicleId: starter.id, x: starter.position[0], z: starter.position[1],
      yaw: Math.PI - (starter.headingDeg * Math.PI) / 180,
      model: 0 as VazModel,
  };
  const newDriving = (vehicle = startPose, steeringSide?: SteeringSide) => createDriving({
    vehicle, steeringSide,
    exitClear: (id,landing,door) => physics?.clearVehicleExit(nativeId(id),landing,door) ?? true,
    exitVelocity: (id, seat) => physics?.vehiclePointVelocity(nativeId(id), seat),
    isBlocked: (x, z, radius) => !surface.drivingOpen(x, z, radius),
    isAccessBlocked: (x, z, radius) => !surface.open(x, z, radius),
    isLoaded: (x, z) => surface.covered(x, z),
    ...drivingGround,
  });
  const terrainAirspace = cityAirspace(surface);
  let roadContacts: readonly DrivingObstacle[] = [];
  const airspace = {
    ...terrainAirspace,
    blocked(x:number,z:number,y:number,radius:number) {
      return terrainAirspace.blocked(x,z,y,radius) || roadContacts.length > 0 &&
        y <= terrainAirspace.floor(x,z)+2.9 && !clearOfVehicles(x,z,radius,roadContacts);
    },
    landable(x:number,z:number,radius:number) {
      return terrainAirspace.landable(x,z,radius) && clearOfVehicles(x,z,radius,roadContacts);
    },
  };
  const initialAircraft = () => parkedMi2(surface.elevation(operaApron.x,operaApron.z));
  let air = helicopter(initialAircraft(),airspace);
  const newPassenger = () => createPassenger(network, {
    ...drivingGround, isBlocked: (x, z, radius) => !surface.open(x, z, radius),
    isMetroExitBlocked: (x, z, radius) => !surfaceAt({ x, z }).open(x, z, radius),
    isLoaded: (x, z) => surface.covered(x, z),
  }, physics, scheduledBuses);
  let driving = newDriving(), passenger = newPassenger();
  type Car = ReturnType<typeof newDriving>;
  let parked = new Map<string, Car>();
  let handover: DriverExit | undefined;
  const cars = () => [driving, ...parked.values()];
  const ownedObstacles = (except?: Car) => cars().filter(car => car !== except).flatMap(car => car.obstacles());
  const parkedObstacles = () => [...parked.values()].flatMap(car => car.obstacles());
  const nativeId = (id: string) => {
    const index = ambientIndex(id);
    const parked = parkedIndex(id);
    return index !== undefined ? ambientNativeId(index) : parked !== undefined ? parkedNativeId(parked) : starterId;
  };
  const starterVehicle = () => parked.get(starter.id) ?? driving;
  function selectDriving(next: Car) {
    if (driving === next) return;
    parked.delete(next.snapshot().vehicleId);
    parked.set(driving.snapshot().vehicleId, driving);
    driving = next;
  }
  const blockAccess = (x: number, z: number, radius: number) => !surface.open(x, z, radius);
  let airborneBailout: BailoutPose | undefined;
  let pedestrianImpact = 0;
  let pedestrianRecovery = 0;
  let pedestrianFall: PedestrianFall | undefined;
  const riding = createTrafficRiding(surface);
  let grid: DistrictZone = district.update(district.world.spawn.position);

  function surfaceAt({ x, z }: { x: number; z: number }) {
    const districtBounds = district.world.bounds;
    if (x >= districtBounds.minX && x < districtBounds.maxX && z >= districtBounds.minZ && z < districtBounds.maxZ)
      return surface;
    const bounds = pocket.data.bounds;
    return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ ? pocket : surface;
  }
  function accessibleParked(actor: Walker) {
    return cars().find(entry => entry.canEnter(actor));
  }
  function parkingCandidate(actor: Walker, traffic?: Traffic) {
    if (!traffic?.claimParkedTraffic || surfaceAt(actor) !== surface) return;
    for (const [index, frame] of (traffic.parkedTrafficCars?.() ?? []).entries()) {
      if (!frame.active || Math.hypot(actor.x - frame.x, actor.z - frame.z) > 2.7) continue;
      const body = frame.physical;
      if (body && (body.upright < .85 || body.wheels.filter(wheel => wheel.planted).length < 2) ||
        Math.abs(body?.speed ?? frame.speed) > boardingSpeed) continue;
      const side: SteeringSide = 'right';
      if (!driverDoorReach(actor, frame, side, blockAccess) && !driverDoorReach(actor, frame, 'left', blockAccess)) continue;
      const id = parkedSaveId(index);
      const model = frame.model ?? 0;
      const next = newDriving({ ...frame, vehicleId: id, model });
      const rigid = body && { y: body.position.y, orientation: body.rotation, velocity: body.velocity,
        angularVelocity: body.spin, steering: body.steering };
      if (next.restore({ vehicleId: id, x: frame.x, z: frame.z, yaw: frame.yaw, speed: 0,
        model, occupied: false, ...(rigid ? { rigid } : {}) }) && next.canEnter(actor)) return { next, index };
    }
  }
  function takeoverCandidate(actor: Walker, traffic?: Traffic) {
    if (!traffic?.claimTraffic || surfaceAt(actor) !== surface || actor.squatting) return;
    const other = [...ownedObstacles(), ...passenger.busObstacles(), ...scheduledBuses.obstacles(),
      ...(traffic.pedestrianObstacles?.() ?? [])];
    const trafficObstacles = traffic.trafficObstacles();
    for (const [index, frame] of (traffic.trafficCars?.() ?? []).entries()) {
      if (!frame.steeringSide || !canTakeTrafficCar(frame) || !driverDoorReach(actor, frame, frame.steeringSide, blockAccess)) continue;
      const exit = planTrafficDriverExit(frame, frame.steeringSide, actor, blockAccess,
        [...other, ...trafficObstacles.filter(obstacle => obstacle.trafficIndex !== index)]);
      if (exit) return { index, frame, exit, steeringSide: frame.steeringSide };
    }
  }
  function carAction(actor: Walker, traffic?: Traffic) {
    if (handover && handover.elapsed < driverExitDuration) return 'handover' as const;
    if (actor.vehicleRide || actor.dropping || actor.jumpElapsed > 0 || pedestrianFall || actor.squatting) return;
    if (accessibleParked(actor) || parkingCandidate(actor, traffic)) return 'enter' as const;
    if (takeoverCandidate(actor, traffic)) return 'takeover' as const;
    if (physics?.canRightOverturnedCar(actor)) return 'right' as const;
  }
  const travelPose = (actor: Walker) => {
    if (rail?.rider()) return actor;
    const tram = trams?.riding();
    if (tram) return tram;
    const ride = passenger.presentation(actor);
    if (ride.scene === 'station') {
      const {state}=ride;
      const kind=metroStationKind(state.routeId,state.station);
      const [x,z]=kind==='lenin'||kind==='krasny'&&!state.metroTransfer?metroTrip(network,state.routeId).stops[state.station].position:
        metroFrames[kind].world(state.x,state.z);
      return { x, z };
    }
    return ride.vehiclePose ?? actor;
  };
  const aboveStreet = (actor: Walker) => {
    const elevation = surface.supportElevation(actor.x,actor.z,actor.rigidFeet??Infinity);
    return walkerFeetHeight(actor, elevation) - elevation;
  };

  function prepare(save: SaveSnapshot, traffic?: Traffic) {
    if (save.tramRide && !trams) return null;
    if (save.rail) {
      if (!rail || !railway) return null;
      // The geometry is shared. A rejected checkpoint must leave live signals untouched.
      const stagedInfrastructure = Object.create(railway) as typeof railway;
      stagedInfrastructure.setCrossingClosed = () => false;
      stagedInfrastructure.setSwitchRoute = () => false;
      const staged = createRegionalRailService(stagedInfrastructure);
      if (!staged.restore(save.rail.service) || save.rail.rider && !rail.validate(save.rail.rider, staged.frame)) return null;
      if (save.rail.rider) {
        const stagedRider = createRailBoarding(staged, railway, () => true);
        stagedRider.restore(save.rail.rider);
        const pose = stagedRider.presentation()?.world;
        if (!pose || Math.hypot(pose.x - save.x, pose.z - save.z) > .05) return null;
      }
    }
    const frames = traffic?.trafficCars?.();
    const parkingFrames = traffic?.parkedTrafficCars?.();
    const restoreCar = (snapshot?: DrivingSnapshot | null) => {
      const id = snapshot?.vehicleId ?? starter.id;
      const index = ambientIndex(id);
      const source = index === undefined ? undefined : frames?.[index];
      const parking = parkedIndex(id);
      const parkingSource = parking === undefined ? undefined : parkingFrames?.[parking];
      if (id !== starter.id && !source?.steeringSide && !parkingSource) return;
      const model = snapshot?.model ?? parkingSource?.model ?? (index === undefined ? 0 : legacyVazModelAt(index));
      const pose = snapshot ? { x: snapshot.x, z: snapshot.z, yaw: snapshot.yaw, vehicleId: id, model } : startPose;
      const side = source && (snapshot?.steeringSide ?? source.steeringSide);
      const car = newDriving(pose, side);
      if (car.restore(snapshot ?? car.snapshot())) return car;
    };
    const nextDriving = restoreCar(save.driving), nextPassenger = newPassenger();
    if (!nextDriving || !nextPassenger.restore(save.passenger ?? nextPassenger.snapshot())) return null;
    const nextParked = new Map<string, Car>();
    for (const snapshot of save.parkedCars ?? []) {
      if (snapshot.occupied || snapshot.vehicleId === nextDriving.snapshot().vehicleId || nextParked.has(snapshot.vehicleId)) return null;
      const car = restoreCar(snapshot);
      if (!car) return null;
      nextParked.set(snapshot.vehicleId, car);
    }
    if (nextDriving.snapshot().vehicleId !== starter.id && !nextParked.has(starter.id)) return null;
    const otherCars = [...nextParked.values()].flatMap(car => car.obstacles());
    const car = nextDriving.snapshot(), ride = nextPassenger.snapshot(), bus = nextPassenger.busFrame();
    const parked = { ...nextDriving.frame(), active: true };
    const deck = save.vehicleDeck && starterDeck(parked, save.x, save.z);
    if (save.vehicleDeck && (!deck || deck.deck !== save.vehicleDeck)) return null;
    if (bus && bus.occupied && car.occupied) return null;
    if (bus && nextDriving.obstacles().some((disc) =>
      !clearOfVehicles(disc.x, disc.z, disc.radius, nextPassenger.busObstacles()))) return null;
    const aircraft = save.aircraft;
    if (aircraft && (!terrainAirspace.ready(aircraft.x,aircraft.z,8.6) ||
        !clearAircraft(terrainAirspace,aircraft,aircraft.x,aircraft.y,aircraft.z) ||
        aircraft.y < terrainAirspace.floor(aircraft.x,aircraft.z)-.05 ||
        aircraft.grounded && ((terrainAirspace.roof?.(aircraft.x,aircraft.z,1.7,aircraft.y+.4)===undefined &&
          !terrainAirspace.landable(aircraft.x,aircraft.z,1.7)) ||
          Math.abs(aircraft.y-landingHeight(terrainAirspace,aircraft.x,aircraft.z,aircraft.y)-gearClearance(aircraft.pitch,aircraft.roll))>.15))) return null;
    const active = aircraft?.occupied ? aircraft : bus?.occupied ? bus : car;
    if (active.occupied) {
      if (ride.zone !== 'street' || save.jumpElapsed > 0 ||
          Math.hypot(active.x - save.x, active.z - save.z) > 0.001 ||
          Math.abs(angle(active.yaw - save.yaw)) > 0.001) return null;
    } else if (!save.rail?.rider) {
      const map = surfaceAt(save);
      const ground = map.elevation(save.x, save.z);
      if (save.flightBase !== undefined && Math.abs(save.flightBase - ground) > 5) return null;
      const native = physics && map === surface && ride.zone === 'street' ? save.rigidWalker : undefined;
      const upright = native ? 1 - 2 * (native.orientation.x ** 2 + native.orientation.z ** 2) : 1;
      const feet = native ? native.y - 0.28 - 0.54 * (native.mode === 'standing' ? 1 : Math.abs(upright))
        : walkerFeetHeight(save, ground);
      const contactSkin = native && !deck ? 0.032 : 0;
      const regionalRoof=native && !map.legacyCovered(save.x,save.z) &&
        terrainAirspace.roof?.(save.x,save.z,.25,feet+contactSkin)!==undefined &&
        !terrainAirspace.blocked(save.x,save.z,feet+.2,.25);
      if (!regionalRoof && !map.walkingOpen(save.x, save.z, deck ? deck.height : feet + contactSkin, 0.28 - contactSkin) ||
          (ride.zone !== 'street' && save.jumpElapsed > 0) ||
          (ride.zone === 'street' && map === surface &&
          (!clearOfVehicles(save.x, save.z, 0.28, [...otherCars, ...nextPassenger.busObstacles()]) ||
            !deck && walkerMeetsCarBody(parked, -1, save.x, save.z, feet)))) return null;
      if (ride.mode) {
        const stops = ride.mode === 'bus'
          ? network.bus.stops.slice(0, ride.zone === 'arrived' ? 2 : 1)
          : metroTrip(network,ride.routeId).stops;
        if (ride.ambientBus) {
          const origin = nextPassenger.ambientOrigin();
          if (!origin || Math.hypot(origin.x - save.x, origin.z - save.z) > 6) return null;
        }
        if (ride.mode === 'bus' && !ride.ambientBus && bus && Math.hypot(bus.x - save.x, bus.z - save.z) > 6) return null;
        if (ride.mode === 'metro' && !nextPassenger.isMetroStreetAnchor(save)) return null;
        if (ride.mode === 'bus' && !ride.ambientBus && !bus && !stops.some((stop) => [stop.boarding ?? stop.position, stop.streetSpawn ?? stop.position]
          .some(([x, z]) => Math.hypot(x - save.x, z - save.z) <= 2.701))) return null;
      }
    }
    return { aircraft: aircraft ?? initialAircraft(), driving: nextDriving, parked: nextParked, passenger: nextPassenger,
      vehicleDeck: save.vehicleDeck, tramRide: save.tramRide, rail: save.rail };
  }

  function playerObstacle(actor: Walker): DrivingObstacle {
    const mass = pedestrianMass;
    return { x: actor.x, z: actor.z, radius: pedestrianFall ? 0.38 : 0.28, pedestrian: true, body: {
        get x() { return actor.x; },
        get z() { return actor.z; },
        get velocityX() { return actor.velocityX; },
        get velocityZ() { return actor.velocityZ; },
        yawRate: 0, inverseMass: 1 / mass, inverseInertia: 0, restitution: 0,
        applyImpulse(x, z, _atX, _atZ, incomingSpeed = 0) {
          if (incomingSpeed < 1 || pedestrianFall && pedestrianFall.age < 0.12) return;
          const vx = actor.velocityX + x / mass, vz = actor.velocityZ + z / mass;
          const limit = Math.min(1, SPRINT_SPEED / Math.max(1e-6, Math.hypot(vx, vz)));
          actor.velocityX = vx * limit;
          actor.velocityZ = vz * limit;
          pedestrianImpact = Math.max(pedestrianImpact, incomingSpeed);
          pedestrianRecovery = Math.max(pedestrianRecovery, Math.min(0.57, 0.16 + incomingSpeed * 0.035));
          if (incomingSpeed >= 2.8 && (!pedestrianFall || pedestrianFall.age >= fallTiming(pedestrianFall.speed).rise))
            pedestrianFall = { direction: Math.atan2(x, z), age: 0, speed: Math.min(18, incomingSpeed) };
        },
    } };
  }

  function vehicleMeetsPlayer(actor: Walker) {
    return surfaceAt(actor) === surface && !actor.vehicleRide && !actor.dropping && aboveStreet(actor) < 0.78;
  }

  function trafficExclusions(actor: Walker, focus = travelPose(actor),
    busObstacles = scheduledBuses.obstacles(),
    tramObs = trams?.obstacles(focus) ?? [],
    railObs = regionalRail?.roadObstacles(focus) ?? []): DrivingObstacle[] {
    const car = ownedObstacles();
    const exclusions: DrivingObstacle[] = [...(physics ? car.map((disc) => ({ x: disc.x, z: disc.z, radius: disc.radius, ...(disc.yieldMargin ? { yieldMargin: disc.yieldMargin } : {}) })) : car),
      ...passenger.busObstacles(), ...busObstacles, ...tramObs, ...railObs];
    if (!air.state.occupied && !driving.snapshot().occupied && !passenger.busFrame()?.occupied &&
        !trams?.riding() && !rail?.rider() && passenger.snapshot().zone === 'street' && vehicleMeetsPlayer(actor))
      exclusions.push(physics ? { x: actor.x, z: actor.z, radius: 0.28, pedestrian: true } : playerObstacle(actor));
    return exclusions;
  }

  function restore(prepared: NonNullable<ReturnType<typeof prepare>>, actor: Walker, traffic: Traffic) {
    invalidateTransitCaches();
    physics?.reset();
    delete actor.rigidFeet;
    ({ driving, parked, passenger } = prepared);
    trams?.restore(prepared.tramRide);
    if (prepared.rail) regionalRail?.restore(prepared.rail.service);
    else if (initialRailFleet) regionalRail?.restore(initialRailFleet);
    rail?.restore(prepared.rail?.rider);
    air = helicopter({ ...prepared.aircraft },airspace);
    handover = undefined;
    traffic.restoreTrafficClaims?.(cars().flatMap(car => {
      const index = ambientIndex(car.snapshot().vehicleId);
      return index === undefined ? [] : [index];
    }));
    traffic.restoreParkedTrafficClaims?.(cars().flatMap(car => {
      const index = parkedIndex(car.snapshot().vehicleId);
      return index === undefined ? [] : [index];
    }));
    scheduledBuses.reset();
    passenger.resumeAmbient();
    actor.squatting = prepared.rail?.rider?.squatting ?? prepared.tramRide?.squatting ?? passenger.snapshot().squatting === true;
    airborneBailout = actor.rigidWalker?.mode === 'standing' ? actor.rigidWalker.bailout : undefined;
    pedestrianImpact = pedestrianRecovery = 0;
    pedestrianFall = undefined;
    riding.reset();
    if (prepared.vehicleDeck) riding.restoreStarter(actor, driving.frame());
    const exclusions = trafficExclusions(actor);
    if (actor.dropping && surfaceAt(actor) === surface)
      exclusions.push({ x: actor.x, z: actor.z, radius: 0.42 });
    traffic.reseatTraffic(exclusions);
    const position = travelPose(actor);
    grid = district.update([position.x, position.z]);
  }

  function removeStreetBody(actor: Walker) {
    physics?.removePedestrian();
    delete actor.rigidFeet;
    delete actor.rigidWalker;
  }

  function seatPlayer(actor: Walker, car: DrivingSnapshot) {
    removeStreetBody(actor);
    Object.assign(actor, { x: car.x, z: car.z, yaw: car.yaw, cameraYaw: car.yaw, velocityX: 0, velocityZ: 0, squatting: false });
    clearFlight(actor);
  }

  function advanceHandover(actor: Walker, dt: number) {
    if (!handover) return false;
    const entering = handover.elapsed < driverExitDuration;
    handover.elapsed += dt;
    if (handover.elapsed >= 4) handover = undefined;
    if (entering && handover && handover.elapsed >= driverExitDuration &&
        !pedestrianFall && driving.enter(actor)) seatPlayer(actor, driving.snapshot());
    return entering;
  }

  function walkIntoTransit(actor: Walker, from: PassengerPoint, motion: Motion, obstacles: readonly DrivingObstacle[],
    attempted?: PassengerPoint) {
    if (motion.jump || Math.hypot(motion.side, motion.forward) < 0.025 ||
        actor.vehicleRide || actor.dropping || actor.squatting || pedestrianFall) return;
    const body = physics?.pedestrianFrame();
    const height = surfaceAt(actor).supportElevation(actor.x,actor.z,actor.rigidFeet??Infinity);
    const aboveStreet = body ? body.foot.y - height : walkerFeetHeight(actor, height) - height;
    if (aboveStreet > 0.24 || body && body.mode !== 'standing') return;
    const sin = Math.sin(actor.cameraYaw), cos = Math.cos(actor.cameraYaw);
    const railTurn = rail?.board(rail.reach({ x: actor.x, y: height + aboveStreet, z: actor.z },actor.yaw,
      { x: sin * motion.forward - cos * motion.side, z: cos * motion.forward + sin * motion.side }));
    const tramTurn = railTurn ?? trams?.board({ ...from, yaw: actor.yaw }, attempted ?? actor);
    const turn = tramTurn ?? passenger.enterMetroOnFoot(from, actor) ??
      passenger.enterBusOnFoot({ ...from, yaw: actor.yaw }, actor, obstacles, height + aboveStreet, attempted);
    if (turn === undefined) return;
    removeStreetBody(actor);
    clearFlight(actor);
    actor.velocityX = actor.velocityZ = 0;
    actor.cameraYaw = angle(actor.cameraYaw + turn);
  }

  function railMovement(actor: Walker, motion: Motion, dt: number, traffic: Traffic) {
    const result = rail?.walk(dt,motion);
    if (!result) return 0;
    if (result.landing) {
      const { x, y, z, yaw, carYaw } = result.landing;
      Object.assign(actor, { x, z, yaw, cameraYaw: angle(carYaw + actor.cameraYaw), squatting: false,
        velocityX: 0, velocityZ: 0 });
      clearFlight(actor);
      actor.rigidFeet = y;
      traffic.reseatTraffic(trafficExclusions(actor));
    } else {
      const riding = rail?.presentation();
      if (result.yawDelta !== undefined) actor.cameraYaw = angle(actor.cameraYaw + result.yawDelta);
      if (riding) Object.assign(actor, { x: riding.world.x, z: riding.world.z,
        yaw: angle(riding.car.yaw + riding.rider.yaw), squatting: riding.rider.squatting });
    }
    return result.speed;
  }

  function railBoardingHint(actor: Walker) {
    if (!rail || trams?.riding() || air.state.occupied || driving.snapshot().occupied ||
        passenger.busFrame()?.occupied || passenger.snapshot().zone !== 'street' || actor.squatting ||
        actor.vehicleRide || actor.jumpElapsed || actor.dropping || pedestrianFall) return;
    const y = actor.rigidFeet ?? surface.supportElevation(actor.x,actor.z,Infinity);
    return rail.reach({ x: actor.x, y, z: actor.z },actor.yaw);
  }

  function tramMovement(actor: Walker, motion: Motion, dt: number, traffic: Traffic) {
    const before = trams?.presentation();
    if (!before || !trams) return 0;
    const exit = trams.walk(dt, motion);
    if (exit) {
      Object.assign(actor, { x: exit.x, z: exit.z, yaw: exit.yaw, velocityX: 0, velocityZ: 0, squatting: false });
      const orbit = angle(actor.cameraYaw);
      // An interior view along the aisle would put the street camera against
      // the open doorway. Keep an outward camera, or turn it onto the platform.
      const streetOrbit = Math.sin(orbit) >= .62 ? orbit : Math.PI / 2 + Math.sign(Math.cos(orbit)) * .22;
      actor.cameraYaw = angle(exit.yawDelta + streetOrbit);
      clearFlight(actor);
      traffic.reseatTraffic(trafficExclusions(actor));
      return 0;
    }
    const after = trams.presentation()!.cab;
    actor.squatting = after.squatting;
    return dt > 0 ? Math.hypot(after.x - before.cab.x, after.z - before.cab.z) / dt : 0;
  }

  function passengerMovement(actor: Walker, before: PassengerSnapshot, dt: number, traffic: Traffic,
    obstacles: readonly DrivingObstacle[]) {
    const after = passenger.snapshot();
    actor.squatting = after.squatting === true;
    const inCoach = (ride: PassengerSnapshot) => ride.mode === 'metro' &&
      (ride.zone === 'onboard' || ride.zone === 'arrived');
    let from: PassengerPoint = before, to: PassengerPoint = after;
    if (before.mode==='metro' && after.mode==='metro' && before.routeId!==after.routeId) {
      const a=metroStationKind(before.routeId,before.station),b=metroStationKind(after.routeId,after.station);
      if (a!=='lenin' && b!=='lenin') {
        const [x,z]=metroFrames[b].local(...metroFrames[a].world(before.x,before.z));
        from={x,z};
        actor.cameraYaw=angle(actor.cameraYaw+metroFrames[a].yaw-metroFrames[b].yaw);
      }
    }
    if (inCoach(before) !== inCoach(after)) {
      const cabin = inCoach(before) ? before : after;
      const station = inCoach(before) ? after : before;
      const side = metroBerthSide(station.routeId,station.station,cabin.metroOrigin!);
      const point = metroCabinPoint(cabin.x, cabin.z, side);
      if (inCoach(before)) from = point;
      else to = point;
      actor.cameraYaw = angle(actor.cameraYaw + metroCabinRotation(side));
    }
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const speed = dt > 0 ? Math.min(RUN_SPEED, distance / dt) : 0;
    const exit = passenger.exitMetroOnFoot(before) ?? passenger.exitBusOnFoot(obstacles);
    if (exit) {
      Object.assign(actor, exit.pose);
      actor.cameraYaw = angle(actor.cameraYaw + exit.yawDelta);
      actor.velocityX = Math.sin(actor.yaw) * speed;
      actor.velocityZ = Math.cos(actor.yaw) * speed;
      traffic.reseatTraffic(trafficExclusions(actor));
    }
    return speed;
  }

  function interact(actor: Walker, traffic: Traffic) {
    invalidateTransitCaches();
    if (rail?.rider()) {
      rail.alight();
      return 'none';
    }
    const railwayTurn = rail?.board(railBoardingHint(actor));
    if (railwayTurn !== undefined) {
      removeStreetBody(actor);
      clearFlight(actor);
      actor.velocityX = actor.velocityZ = 0;
      actor.cameraYaw = angle(actor.cameraYaw + railwayTurn);
      return 'none';
    }
    if (trams?.riding()) return 'none';
    if (air.state.occupied) {
      const nearby = [...traffic.trafficObstacles(),...ownedObstacles(),...passenger.busObstacles(),
        ...scheduledBuses.obstacles(),...(traffic.pedestrianObstacles?.() ?? [])];
      const exit = air.exit((x,z) => clearOfVehicles(x,z,.35,nearby));
      if (!exit) return 'cannot-exit-aircraft';
      // Look back at the cabin from the chosen door. The walking camera then
      // starts outside the aircraft, including when the opposite door is used.
      const {x,z,yaw,feet,velocityX,velocityY,velocityZ,bailout}=exit;
      Object.assign(actor,{x,z,yaw,velocityX,velocityZ,rigidFeet:feet,cameraYaw: Math.atan2(air.state.x-x,air.state.z-z)});
      if(physics) {
        actor.rigidWalker={y:feet+.82,orientation:{x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},
          velocity:{x:velocityX,y:velocityY,z:velocityZ},angularVelocity:{x:0,y:0,z:0},steering:0,mode:'standing',age:0};
      }
      if(bailout) {
        const left = (x - air.state.x) * Math.cos(yaw) - (z - air.state.z) * Math.sin(yaw);
        airborneBailout = physics ? { age: 0, side: left < 0 ? -1 : 1, source: 'aircraft' } : undefined;
        if (actor.rigidWalker && airborneBailout) actor.rigidWalker.bailout = airborneBailout;
        actor.jumpElapsed=1e-8;
        if(!physics) {actor.flightBase=feet; actor.dropping=true;}
      }
      return 'exited-aircraft';
    }
    if (handover && handover.elapsed < driverExitDuration) return 'none';
    const car = driving.snapshot();
    const people = traffic.pedestrianObstacles?.() ?? [];
    if (car.occupied) {
      const landing = driving.exit([...parkedObstacles(), ...traffic.trafficObstacles(), ...passenger.busObstacles(), ...scheduledBuses.obstacles(), ...people]);
      if (!landing) return 'cannot-exit-car';
      Object.assign(actor, landing);
      const release = landing as typeof landing & { yaw?: number; velocityX?: number; velocityZ?: number;
        bailout?: boolean; rigidFeet?: number; velocityY?: number;
        side?: -1 | 1; angularVelocity?: { x: number; y: number; z: number } };
      if (physics && release.bailout && release.rigidFeet !== undefined) {
        removeStreetBody(actor);
        clearFlight(actor);
        airborneBailout = { age: 0, side: release.side ?? -1, source: 'road' };
        actor.jumpElapsed = 1e-8;
        actor.rigidFeet = release.rigidFeet;
        const yaw = release.yaw ?? actor.yaw;
        actor.rigidWalker = { y: release.rigidFeet + .82,
          orientation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
          velocity: { x: release.velocityX ?? 0, y: release.velocityY ?? 0, z: release.velocityZ ?? 0 },
          angularVelocity: release.angularVelocity ?? { x: 0, y: 0, z: 0 },
          steering: 0, mode: 'standing', age: 0, bailout: airborneBailout };
      }
      return 'exited-car';
    }
    const oldRide = passenger.snapshot();
    if (oldRide.zone === 'street') {
      const body = physics?.pedestrianFrame();
      const airborne = body ? !body.grounded &&
        (Math.abs(body.velocity.y) > 0.85 || body.foot.y > surface.elevation(actor.x, actor.z) + 0.18) : actor.jumpElapsed > 0;
      if (airborne || actor.vehicleRide || actor.dropping || pedestrianFall || actor.squatting) return 'none';
    }
    if (oldRide.zone === 'street' && !passenger.busFrame()?.occupied && air.nearDoor(actor.x,actor.z,actor.rigidFeet??surface.elevation(actor.x,actor.z))) {
      air.state.occupied = true;
      removeStreetBody(actor);
      clearFlight(actor);
      Object.assign(actor,{ x:air.state.x, z:air.state.z, yaw:air.state.yaw, cameraYaw:angle(air.state.yaw+.51), velocityX:0, velocityZ:0 });
      return 'entered-aircraft';
    }
    const ride = passenger.interact(actor, [...traffic.trafficObstacles(), ...ownedObstacles(),
      ...scheduledBuses.obstacles(passenger.ambientDoorSlot(actor)), ...people]);
    if (ride.result === 'drive-bus') {
      removeStreetBody(actor);
      const bus = passenger.busFrame()!;
      actor.x = bus.x;
      actor.z = bus.z;
      actor.yaw = actor.cameraYaw = bus.yaw;
      actor.velocityX = actor.velocityZ = 0;
      actor.jumpElapsed = 0;
      return ride.result;
    }
    if (ride.result === 'none' && oldRide.zone === 'street') {
      const parkedCar = accessibleParked(actor);
      if (parkedCar?.enter(actor)) {
        selectDriving(parkedCar);
        seatPlayer(actor, driving.snapshot());
        return 'entered-car';
      }
      const bay = parkingCandidate(actor, traffic);
      if (bay?.next.enter(actor) && traffic.claimParkedTraffic?.(bay.index)) {
        selectDriving(bay.next);
        seatPlayer(actor, driving.snapshot());
        return 'entered-car';
      }
      const candidate = takeoverCandidate(actor, traffic);
      if (candidate) {
        const { index, frame, exit, steeringSide } = candidate;
        const id = ambientSaveId(index);
        const model = frame.model ?? frame.physical?.model ?? vazModelAt(index);
        const next = newDriving({ ...frame, vehicleId: id, model }, steeringSide);
        const body = frame.physical;
        const rigid = body && { y: body.position.y, orientation: body.rotation, velocity: body.velocity,
          angularVelocity: body.spin, steering: body.steering };
        if (next.restore({ vehicleId: id, x: frame.x, z: frame.z, yaw: frame.yaw, speed: 0, model,
          occupied: false, ...(rigid ? { rigid } : {}) }) && traffic.claimTraffic?.(index)) {
          selectDriving(next);
          handover = exit;
          actor.yaw = exit.reachYaw;
          return 'car-handover';
        }
      }
    }
    if (ride.position) {
      actor.squatting = ride.snapshot.squatting === true;
      Object.assign(actor, ride.position);
      actor.velocityX = actor.velocityZ = 0;
      actor.cameraYaw = actor.yaw;
      traffic.reseatTraffic(trafficExclusions(actor));
    } else if (ride.snapshot.zone !== oldRide.zone) {
      if (oldRide.zone === 'street') removeStreetBody(actor);
      actor.velocityX = actor.velocityZ = 0;
      actor.cameraYaw = ride.snapshot.yaw;
      actor.jumpElapsed = 0;
    }
    return ride.result;
  }

  function tick(actor: Walker, motion: Motion, controls: DriveInput, dt: number, traffic: Traffic, flight: FlightInput = neutralFlight) {
    if (air.state.occupied || air.state.rpm > 0 || !air.state.grounded || air.state.velocityX || air.state.velocityZ || Math.abs(air.state.pitch)+Math.abs(air.state.roll)>.0001) {
      roadContacts = air.state.occupied && air.state.y < airspace.floor(air.state.x,air.state.z)+5 ?
        [...traffic.trafficObstacles(),...ownedObstacles(),...passenger.busObstacles(),...scheduledBuses.obstacles(),
          ...(traffic.pedestrianObstacles?.() ?? [])] : [];
      air.step(dt,flight);
    }
    if (air.state.occupied) {
      Object.assign(actor,{ x: air.state.x, z: air.state.z, yaw: air.state.yaw });
      motion = {side:0,forward:0,turn:0,run:false};
    }
    if (advanceHandover(actor, dt)) {
      motion = { side: 0, forward: 0, turn: motion.turn, run: false };
      controls = { throttle: 0, brake: 1, steer: 0 };
    }
    if (physics) return tickRigid(physics, actor, motion, controls, dt, traffic);
    pedestrianImpact = 0;
    traffic.trafficStep(dt, trafficExclusions(actor));
    const roadVehicles = traffic.trafficObstacles();
    const people = traffic.pedestrianObstacles?.() ?? [];
    const car = driving.snapshot(), bus = passenger.busFrame(), controlled = bus?.occupied ? bus : car;
    const ride = passenger.snapshot();
    const map = surfaceAt(actor);
    const tramRide = Boolean(trams?.riding());
    const railRide = Boolean(rail?.rider());
    const walking = !air.state.occupied && !controlled.occupied && !tramRide && !railRide && ride.zone === 'street';
    const person = walking && vehicleMeetsPlayer(actor) ? [playerObstacle(actor)] : [];
    regionalRail?.tick(dt, travelPose(actor), [...roadVehicles, ...ownedObstacles(), ...scheduledBuses.obstacles(), ...people, ...person]);
    trams?.step(dt, travelPose(actor), [...roadVehicles, ...ownedObstacles(), ...scheduledBuses.obstacles(), ...person, ...people]);
    const railVehicles = [...trams?.obstacles(travelPose(actor)) ?? [],
      ...regionalRail?.roadObstacles(travelPose(actor)) ?? []];
    scheduledBuses.step(dt, [...roadVehicles, ...railVehicles, ...ownedObstacles(), ...passenger.busObstacles(), ...person, ...people],
      travelPose(actor), traffic.trafficGreen, passenger.ambientReservation(), traffic.peopleDoorOccupancy?.());
    const obstacles = [...roadVehicles, ...railVehicles, ...scheduledBuses.obstacles()];
    for (const entry of cars()) {
      if (!entry.snapshot().occupied)
        entry.step(dt, zeroDrive, [...obstacles, ...ownedObstacles(entry), ...passenger.busObstacles(), ...person, ...people]);
    }
    const viewSin=Math.sin(actor.cameraYaw),viewCos=Math.cos(actor.cameraYaw);
    const passengerMotion=ride.zone==='street'&&!tramRide&&!railRide?motion:{...motion,
      side:viewCos*motion.side-viewSin*motion.forward,forward:viewCos*motion.forward+viewSin*motion.side};
    passenger.step(dt, !controlled.occupied ? passengerMotion : undefined, [...obstacles, ...ownedObstacles(), ...person, ...people]);
    let speed = 0;
    if (walking) {
      const from = { x: actor.x, z: actor.z };
      const input = pedestrianRecovery > 0 || pedestrianFall ? { side: 0, forward: 0, turn: motion.turn, run: false } : motion;
      pedestrianRecovery = Math.max(0, pedestrianRecovery - dt);
      if (pedestrianFall) {
        pedestrianFall.age += dt;
        if (pedestrianFall.age >= fallTiming(pedestrianFall.speed).end) pedestrianFall = undefined;
      }
      speed = map === surface
        ? riding.update(actor, input, dt, traffic.trafficCars?.() ?? [], [...passenger.busObstacles(), ...obstacles, ...parkedObstacles()], driving.frame())
        : step(actor, input, map, dt);
      walkIntoTransit(actor, from, input, [...roadVehicles, ...ownedObstacles(), ...people]);
    } else {
      // The same game tick advances jump and recovery, without translating along the street.
      actor.velocityX = actor.velocityZ = 0;
      step(actor, { side: 0, forward: 0, turn: motion.turn, run: false }, map, dt);
      if (controlled.occupied) {
        const moved = bus?.occupied ? passenger.driveBus(dt, controls, [...obstacles, ...ownedObstacles(), ...people])!
          : driving.step(dt, controls, [...obstacles, ...parkedObstacles(), ...passenger.busObstacles(), ...people]);
        actor.x = moved.x;
        actor.z = moved.z;
        actor.yaw = moved.yaw;
        actor.cameraYaw = angle(actor.cameraYaw + angle(moved.yaw - controlled.yaw));
        speed = Math.hypot(moved.speed, moved.dynamics?.lateralSpeed ?? 0);
      } else if (air.state.occupied) {
        speed = Math.hypot(air.state.velocityX,air.state.velocityZ);
      } else {
        speed = railRide ? railMovement(actor, passengerMotion, dt, traffic) : tramRide ? tramMovement(actor, passengerMotion, dt, traffic) :
          passengerMovement(actor, ride, dt, traffic, [...roadVehicles, ...ownedObstacles(), ...people]);
      }
    }
    const position = travelPose(actor);
    grid = district.update([position.x, position.z]);
    return speed;
  }

  function tickRigid(world: CityRigidPhysics, actor: Walker, motion: Motion, controls: DriveInput, dt: number, traffic: Traffic) {
    simTickId++;
    const car = driving.snapshot(), bus = passenger.busFrame(), ride = passenger.snapshot();
    const controlled = bus?.occupied ? bus : car;
    const tramRide = Boolean(trams?.riding());
    const railRide = Boolean(rail?.rider());
    const walking = !air.state.occupied && !controlled.occupied && !tramRide && !railRide && ride.zone === 'street';
    const street = surfaceAt(actor) === surface;
    pedestrianImpact = 0;
    const focus = travelPose(actor);
    const rigidPrepareAt = frameProfile.stamp();
    world.begin(focus);
    world.setParkedAircraft(air.state.grounded && !air.state.occupied && world.near(air.state) ? air.state : undefined);
    frameProfile.record('rigidPrepare', rigidPrepareAt);
    const preBusObs = scheduledBuses.obstacles();
    const preTramObs = trams?.obstacles(focus) ?? [];
    const preRailObs = regionalRail?.roadObstacles(focus) ?? [];
    traffic.trafficStep(dt, trafficExclusions(actor, focus, preBusObs, preTramObs, preRailObs));
    const rawOwned = ownedObstacles();
    const owned = rawOwned.map((disc) => ({
      x: disc.x, z: disc.z, radius: disc.radius, ...(disc.yieldMargin ? { yieldMargin: disc.yieldMargin } : {}),
      trafficMotion: disc.body ? { x: disc.body.velocityX, z: disc.body.velocityZ } : undefined,
    }));
    const roadVehicles = traffic.trafficObstacles(), people = traffic.pedestrianObstacles?.() ?? [];
    const person = walking && street ? [{ x: actor.x, z: actor.z, radius: .28, pedestrian: true as const }] : [];
    const railAndTramRoad = [...roadVehicles, ...owned, ...preBusObs, ...people, ...person];
    if (regionalRail) {
      regionalRail.tick(dt, focus, railAndTramRoad);
      if (railFrameCache) {
        railFrameCache.carry += dt;
        if (!railFrameCache.allStopped || railFrameCache.carry >= 0.099) railFrameCache = undefined;
      }
    }
    trams?.step(dt, focus, railAndTramRoad);
    tramFrameCache = undefined;
    const railVehicles = [...(trams ? trams.obstacles(focus) : []),
      ...(regionalRail ? regionalRail.roadObstacles(focus) : [])];
    if (trams || regionalRail) {
      const pinnedRail = rail?.rider()?.runId;
      world.syncTrams(getTramFrames(focus), getRailFrames(focus, pinnedRail).flatMap(train => train.cars));
      if (regionalRail) world.syncRailwayGates(regionalRail.crossingBoxes(focus));
    }
    const busesAt = frameProfile.stamp();
    scheduledBuses.step(dt, [...roadVehicles, ...railVehicles, ...owned, ...passenger.busObstacles(), ...people],
      focus, traffic.trafficGreen, passenger.ambientReservation(), traffic.peopleDoorOccupancy?.());
    frameProfile.record('scheduledBuses', busesAt);
    const obstacles = [...roadVehicles, ...railVehicles, ...scheduledBuses.obstacles()];
    const sin = Math.sin(actor.cameraYaw), cos = Math.cos(actor.cameraYaw);
    const passengerMotion = ride.zone === 'street' && !tramRide && !railRide ? motion : { ...motion,
      side: cos * motion.side - sin * motion.forward, forward: cos * motion.forward + sin * motion.side };
    const passengerSimulationAt = frameProfile.stamp();
    passenger.step(dt, !controlled.occupied ? passengerMotion : undefined, [...obstacles, ...owned, ...people]);
    frameProfile.record('passengerSimulation', passengerSimulationAt);
    const input = { ...controls, steer: -controls.steer };
    for (const entry of cars()) {
      const state = entry.snapshot(), id = nativeId(state.vehicleId);
      const removed = !state.occupied && world.hibernateParked(id);
      if (removed || !state.occupied && !world.near(state) && !world.hasVehicle(id)) continue;
      const demand = state.occupied ? input : handover && handover.elapsed < driverExitDuration && entry === driving
        ? { throttle: 0, brake: 1, steer: 0 } : zeroDrive;
      world.drive(id, { ...state, sideways: state.dynamics?.lateralSpeed, yawRate: state.dynamics?.yawRate },
        demand, 'sedan', entry.driveForce(demand, dt), false, !state.occupied && !state.coasting);
    }
    if (bus?.occupied) passenger.driveBus(dt, input, obstacles);

    const oldX = actor.x, oldZ = actor.z;
    if (walking && !street || controlled.occupied) actor.squatting = false;
    if (motion.squat && walking && street && !airborneBailout) {
      const capsule = world.pedestrianFrame();
      if (actor.vehicleRide || (capsule ? capsule.mode === 'standing' && capsule.grounded : actor.jumpElapsed === 0))
        actor.squatting = !actor.squatting;
    }
    const crouched = actor.squatting === true;
    const nativePerson = walking && street && !actor.vehicleRide;
    let attempted: PassengerPoint | undefined;
    if (nativePerson) {
      const priorFlight = actor.jumpElapsed;
      advanceWalker(actor, { ...motion, jump: false, sprint: !crouched && motion.sprint }, dt);
      const magnitude = Math.hypot(motion.side, motion.forward);
      const burst = Math.min(1, actor.sprintRemaining / SPRINT_TAPER), base = motion.run ? RUN_SPEED : WALK_SPEED;
      const speed = crouched ? 0 : base + (SPRINT_SPEED - base) * burst;
      const gain = magnitude < 0.025 ? 0 : speed / Math.max(1, magnitude);
      const s = Math.sin(actor.cameraYaw), c = Math.cos(actor.cameraYaw);
      const vx = (s * motion.forward - c * motion.side) * gain, vz = (c * motion.forward + s * motion.side) * gain;
      if (!crouched && !airborneBailout && magnitude > 0.025) actor.yaw = Math.atan2(vx, vz);
      attempted = { x: actor.x + vx * dt, z: actor.z + vz * dt };
      const person = world.pedestrian(actor, { x: vx, y: 0, z: vz }, !!motion.jump && !crouched && !airborneBailout, priorFlight);
      if (airborneBailout) {
        airborneBailout = advanceBailout(airborneBailout, dt, motion.forward, motion.side);
        person.flightPose = airborneBailout;
        person.bailoutSeed = airborneBailout;
        if (person.mode !== 'standing' || (person.grounded && airborneBailout.age > .034) ||
            (person.contactImpulse > 31 && airborneBailout.age > .04)) {
          person.bailoutSeed = airborneBailout;
          const source = airborneBailout.source;
          airborneBailout = undefined;
          person.flightPose = undefined;
          person.body.lockRotations(false, true);
          if (person.mode === 'standing') {
            const speed = source === 'road' ? 2.15 : .85;
            person.body.setAngvel({ x: speed * Math.cos(actor.yaw), y: .21, z: -speed * Math.sin(actor.yaw) }, true);
          }
          person.mode = 'falling';
          person.age = person.quiet = 0;
        }
      }
      if (motion.jump && !crouched && person.launched && priorFlight === 0)
        actor.flightBase = surface.supportElevation(actor.x,actor.z,actor.rigidFeet??Infinity);
    } else {
      removeStreetBody(actor);
      if (walking && street) {
        const onDeck = !!actor.vehicleRide;
        riding.update(actor, crouched ? { ...motion, side: 0, forward: 0, jump: false, sprint: false } : motion, dt,
          traffic.trafficCars?.() ?? [], [...passenger.busObstacles(), ...obstacles, ...parkedObstacles()], driving.frame());
        if (onDeck && !actor.vehicleRide) {
          actor.squatting = false;
          const release = riding.released();
          const vx = release?.x ?? actor.velocityX, vz = release?.z ?? actor.velocityZ;
          const roll = release?.knockedOff ? 2.1 / Math.max(1, Math.hypot(vx, vz)) : 0;
          const y = walkerFeetHeight(actor, surface.elevation(actor.x, actor.z)) + 0.82;
          actor.rigidWalker = { y, orientation: { x: 0, y: Math.sin(actor.yaw / 2), z: 0, w: Math.cos(actor.yaw / 2) },
            velocity: { x: vx, y: motion.jump && !crouched ? Math.sqrt(2 * 9.81 * 1.06) : 0, z: vz },
            angularVelocity: { x: vz * roll, y: 0, z: -vx * roll }, mode: release?.knockedOff ? 'falling' : 'standing',
            steering: 0, age: 0 };
        }
      } else if (walking) step(actor, motion, surfaceAt(actor), dt);
      else {
        actor.velocityX = actor.velocityZ = 0;
        advanceWalker(actor, { side: 0, forward: 0, turn: motion.turn, run: false }, dt);
      }
    }
    const rigidStepAt = frameProfile.stamp();
    if (traffic.streetCharacters) world.registerStreetCharacters(traffic.streetCharacters(), dt);
    world.step(dt);
    frameProfile.record('rigidStep', rigidStepAt);
    const syncAt = frameProfile.stamp();
    traffic.syncPhysicalTraffic?.();
    scheduledBuses.syncPhysical();
    passenger.syncPhysical();
    frameProfile.record('rigidTrafficSync', syncAt);
    let driven: ReturnType<CityRigidPhysics['frame']>;
    for (const entry of cars()) {
      const body = world.frame(nativeId(entry.snapshot().vehicleId));
      if (body) entry.observe(body, dt);
      if (entry === driving) driven = body;
    }
    if (nativePerson) {
      const p = world.pedestrianFrame(airborneBailout);
      if (p) {
        const factor = Math.min(1, SPRINT_SPEED / Math.max(0.001, Math.hypot(p.velocity.x, p.velocity.z)));
        const departing = airborneBailout ?? p.bailoutSeed;
        Object.assign(actor, { x: p.position.x, z: p.position.z, rigidFeet: p.foot.y, yaw: p.yaw,
          velocityX: Math.abs(p.velocity.x) < 0.001 ? 0 : p.velocity.x * factor,
          velocityZ: Math.abs(p.velocity.z) < 0.001 ? 0 : p.velocity.z * factor,
          rigidWalker: { y: p.position.y, orientation: p.rotation, velocity: p.velocity, angularVelocity: p.angularVelocity,
            steering: 0, mode: p.mode, age: Math.min(120, p.age), ...(departing ? { bailout: departing } : {}),
            ...(p.joints ? { joints: p.joints } : {}) } });
        const starterFrame = driving.frame();
        if (p.airborne && p.mode === 'standing' && p.velocity.y < 0.42) {
          if (!starterFrame.occupied && driven && driven.upright > 0.9 && starterDeck(starterFrame, actor.x, actor.z) &&
              world.pedestrianSupportedBy(nativeId(starterFrame.vehicleId))) riding.restoreStarter(actor, starterFrame);
          if (!actor.vehicleRide) {
            for (const [index, frame] of (traffic.trafficCars?.() ?? []).entries()) {
              const body = frame.physical;
              if (frame.active && body && body.upright > 0.9 && Math.hypot(frame.x - actor.x, frame.z - actor.z) < 3 &&
                  world.pedestrianSupportedBy(body.id) && riding.attachAmbient(actor, frame, index)) break;
            }
          }
          if (actor.vehicleRide) removeStreetBody(actor);
        }
        if (!p.airborne || actor.vehicleRide) clearFlight(actor);
        else actor.jumpElapsed = Math.max(dt, actor.jumpElapsed);
        pedestrianImpact = p.contactImpulse / pedestrianMass;
        if (p.mode !== 'standing') actor.squatting = false;
        pedestrianFall = airborneBailout ? { direction: actor.yaw, age: airborneBailout.age,
          speed: Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z), bodyDriven: true, airborneBailout: true,
          directions: p.directions, orientations: p.orientations } :
          p.mode === 'standing' ? undefined : { direction: Math.atan2(p.velocity.x, p.velocity.z),
          age: p.age, speed: Math.min(18, Math.hypot(p.velocity.x, p.velocity.z) + 3), bodyDriven: true, directions: p.directions,
          orientations: p.orientations, recoveryFloor: p.recoveryFloor,
          ...(p.mode === 'rising' ? { recovering: true as const } : {}) };
      }
    } else if (controlled.occupied) {
      const live = passenger.busFrame()?.occupied ? passenger.busFrame()! : driving.frame();
      Object.assign(actor, { x: live.x, z: live.z, yaw: live.yaw });
      actor.cameraYaw = angle(actor.cameraYaw + angle(live.yaw - controlled.yaw));
    }
    const streetSpeed = nativePerson ? Math.hypot(actor.velocityX, actor.velocityZ) : 0;
    const access = [...roadVehicles, ...owned, ...people];
    if (walking) walkIntoTransit(actor, { x: oldX, z: oldZ }, motion, access, attempted);
    const interiorSpeed = !air.state.occupied && !walking && !controlled.occupied
      ? (railRide ? railMovement(actor, passengerMotion, dt, traffic) : tramRide ? tramMovement(actor, passengerMotion, dt, traffic) : passengerMovement(actor, ride, dt, traffic, access)) : 0;
    const position = travelPose(actor);
    grid = district.update([position.x, position.z]);
    if (controlled.occupied) {
      const live = passenger.busFrame()?.occupied ? passenger.busFrame()! : driving.frame();
      return live.physical ? Math.hypot(live.physical.velocity.x, live.physical.velocity.z) : Math.abs(live.speed);
    }
    if (air.state.occupied) return Math.hypot(air.state.velocityX,air.state.velocityZ);
    if (nativePerson) return streetSpeed;
    if (!walking) return interiorSpeed;
    return Math.hypot(actor.x - oldX, actor.z - oldZ) / dt;
  }

  return {
    network, surface, pocket, surfaceAt, travelPose, carAction, prepare, restore, interact, tick, physics,
    aircraft: () => air.state, aircraftEngine: () => air.toggleEngine(),
    aircraftNear: (actor: Walker) => air.nearDoor(actor.x,actor.z,actor.rigidFeet??surface.elevation(actor.x,actor.z)),
    carNear: (actor: Walker) => Boolean(accessibleParked(actor)),
    starterDriving: () => starterVehicle().snapshot(),
    saveCars: () => ({ driving: driving.snapshot(), parkedCars: [...parked.values()].map(car => car.snapshot()) }),
    driving: () => {
      const bus = passenger.busFrame();
      return bus?.occupied ? bus : driving.snapshot();
    },
    drivingTelemetry: () => {
      const bus = passenger.busFrame();
      return bus?.occupied ? bus.telemetry : driving.telemetry();
    },
    passenger: () => passenger.snapshot(),
    tramSnapshot: () => trams?.snapshot(),
    toggleTramSeat: () => trams?.seat(),
    toggleRailSeat: () => rail?.seat(),
    railSnapshot: (): RailPassengerSave | undefined => regionalRail && { service: regionalRail.snapshot(), rider: rail?.snapshot() },
    railBoardingHint,
    pedestrianImpact: () => pedestrianImpact,
    rightOverturnedCar: (actor: Walker) => !driving.snapshot().occupied && passenger.snapshot().zone === 'street' &&
      !actor.squatting && !actor.dropping && !actor.vehicleRide && !pedestrianFall &&
      (physics?.rightOverturnedCar(actor) ?? false),
    setBusSignal: (direction: BusSignal) => passenger.setBusSignal(direction),
    activity: (actor: Walker) => {
      const car = driving.frame();
      const bus = passenger.busFrame();
      const controlled = bus?.occupied ? bus : car;
      const tramRide = trams?.presentation();
      const legacyRide = passenger.presentation(controlled.occupied && !bus?.occupied ? undefined : actor);
      const present: PassengerPresentation = tramRide ? {
        ...legacyRide, scene: 'tram', vehiclePose: tramRide.frame, action: 'none', doorsOpen: tramRide.canExit,
        route: '13', direction: tramRide.frame.destination, stop: tramRide.stop.label,
        state: { ...legacyRide.state, ...tramRide.cab, zone: 'onboard', routeId: `tram-${tramRide.frame.route}` },
      } : legacyRide;
      return {
        aircraft: air.state, aircraftLandingBlocked: air.landingBlocked, driving: controlled, car, starterCar: starterVehicle().frame(),
        acquiredCars: cars().flatMap(entry => {
          const frame = entry.frame(), index = ambientIndex(frame.vehicleId);
          if (index !== undefined) return [{ index, frame, parked: false }];
          const bay = parkedIndex(frame.vehicleId);
          return bay === undefined ? [] : [{ index: bay, frame, parked: true }];
        }),
        departingDriver: handover ? presentDriverExit(handover) : undefined,
        passenger: present,
        tramRide,
        railRide: rail?.presentation(),
        railSeatAvailable: rail?.canSit() ?? false,
        railTrains: getRailFrames(travelPose(actor), rail?.rider()?.runId),
        trams: getTramFrames(travelPose(actor)),
        scheduledBuses: scheduledBuses.frames(),
        pedestrianFall,
        pedestrianPhysics: physics?.pedestrianFrame(),
        streetCharacters: physics?.streetCharacterFrames(),
        pocket: surfaceAt(actor) === pocket, grid,
      };
    },
  };
}
