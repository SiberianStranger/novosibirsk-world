import { insideRing, insideSurface, OPERA_ID, polyBounds, segmentDistance, StreetMap, type Point, type Surface } from '../world/area';
import { containsGroundBox, curbExtraWidth, landmarkLocal, memorialApron, memorialApronHeight, memorialDais,
  memorialDaisNosing, memorialPlacement, operaPavement, plazaPavingId, streetLevels } from '../world/street-levels';
import type { DistrictZone, loadStreamedSquare } from '../world/streamed-square';
import { createDriving, type DriveInput, type DrivingObstacle, type DrivingSurface } from './driving';
import { createPassenger, type PassengerNetwork } from './passenger';
import type { BusSignal } from './bus-driving';
import { makeScheduledBusRoutes } from './city-traffic';
import { createScheduledBusTraffic } from './scheduled-buses';
import { fallTiming, pedestrianMass, type PedestrianFall } from './pedestrian-contact';
import type { SaveSnapshot } from './save';
import type { TrafficCarFrame } from './traffic-car-body';
import { createTrafficRiding } from './traffic-riding';
import { angle, jumpHeight, SPRINT_SPEED, step, type Motion, type Walker } from './walk';

type District = Awaited<ReturnType<typeof loadStreamedSquare>>;
type StarterCar = { id: string; position: Point; headingDeg: number };
export type DrivingRoad = { points: Point[]; width: number };
type Traffic = {
  trafficStep(dt: number, obstacles: readonly DrivingObstacle[]): void;
  trafficObstacles(): readonly DrivingObstacle[];
  pedestrianObstacles?(): readonly DrivingObstacle[];
  trafficCars?(): readonly TrafficCarFrame[];
  reseatTraffic(obstacles: readonly DrivingObstacle[]): void;
};

function roadLookup(edges: readonly DrivingRoad[], margin = 0) {
  const size = 16;
  const cells = new Map<string, { a: Point; b: Point; radius: number }[]>();
  for (const edge of edges) {
    const radius = edge.width / 2 + margin;
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1], b = edge.points[i];
      for (let x = Math.floor((Math.min(a[0], b[0]) - radius) / size);
        x <= Math.floor((Math.max(a[0], b[0]) + radius) / size); x++) {
        for (let z = Math.floor((Math.min(a[1], b[1]) - radius) / size);
          z <= Math.floor((Math.max(a[1], b[1]) + radius) / size); z++) {
          const key = `${x},${z}`;
          const segments = cells.get(key) ?? [];
          segments.push({ a, b, radius });
          cells.set(key, segments);
        }
      }
    }
  }
  return (x: number, z: number) => Boolean(cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`)?.some(
    ({ a, b, radius }) => segmentDistance(x, z, a, b) <= radius,
  ));
}

export function createDrivingGround(map: StreetMap, roads: readonly DrivingRoad[]) {
  const onRoad = roadLookup([...map.data.roads.filter((road) => !road.layer), ...roads], 0.45);
  const onPath = roadLookup(map.data.paths);
  const roadRibbons = map.data.roads.filter((road) => (road.layer ?? 0) >= 0);
  const onRoadRibbon = roadLookup(roadRibbons);
  const onCurb = roadLookup(roadRibbons, curbExtraWidth / 2);
  const onPathRibbon = roadLookup(map.data.paths.filter((path) => (path.layer ?? 0) >= 0));
  const hasOpera = map.data.buildings.some((building) => building.id === OPERA_ID);
  const hasMemorial = map.data.surfaces.some((surface) => surface.kind === 'memorial');
  const size = 32;
  const cells = new Map<string, { polygon: Surface; loose: boolean; height: number }[]>();
  for (const polygon of map.data.surfaces) {
    const loose = ['park', 'grass', 'wood'].includes(polygon.kind);
    if (!loose && !['parking', 'paving', 'memorial'].includes(polygon.kind)) continue;
    const height = polygon.id === plazaPavingId ? streetLevels.plaza :
      streetLevels[polygon.kind as 'park' | 'wood' | 'grass' | 'parking' | 'paving'] ?? streetLevels.base;
    const entry = { polygon, loose, height };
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
    elevationAt(x: number, z: number) {
      let height: number = onRoadRibbon(x, z) ? streetLevels.road : onCurb(x, z) ? streetLevels.curb
        : onPathRibbon(x, z) ? streetLevels.path : streetLevels.base;
      const entries = cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`);
      for (const entry of entries ?? []) {
        if (entry.height > height && insideSurface(x, z, entry.polygon)) height = entry.height;
      }
      if (hasOpera) height = Math.max(height, operaPavement(x, z));
      if (hasMemorial && Math.abs(x - memorialPlacement.x) < 17 && Math.abs(z - memorialPlacement.z) < 24) {
        const local = landmarkLocal(memorialPlacement, x, z);
        if (containsGroundBox(memorialDaisNosing, local.x, local.z)) return memorialPlacement.y + memorialDaisNosing.height;
        if (containsGroundBox(memorialDais, local.x, local.z)) return memorialPlacement.y + memorialDais.height;
        if (insideRing(local.x, local.z, memorialApron)) height = Math.max(height, memorialPlacement.y + memorialApronHeight);
      }
      return height;
    },
  };
}

function clearOfVehicles(x: number, z: number, radius: number, obstacles: readonly DrivingObstacle[]) {
  return !obstacles.some((body) => (x - body.x) ** 2 + (z - body.z) ** 2 < (radius + body.radius) ** 2);
}

export function createCitySession(
  district: District, pocket: StreetMap, network: PassengerNetwork,
  starter: StarterCar, roads: readonly DrivingRoad[],
) {
  const surface = district.streetMap;
  const drivingGround = createDrivingGround(surface, roads);
  const scheduledBuses = createScheduledBusTraffic(makeScheduledBusRoutes(district.world.roads, district.world.playableCells),
    (x, z, radius) => surface.covered(x, z) && !surface.open(x, z, radius));
  const newDriving = () => createDriving({
    vehicle: {
      vehicleId: starter.id, x: starter.position[0], z: starter.position[1],
      yaw: Math.PI - (starter.headingDeg * Math.PI) / 180,
    },
    isBlocked: (x, z, radius) => !surface.drivingOpen(x, z, radius),
    isAccessBlocked: (x, z, radius) => !surface.open(x, z, radius),
    ...drivingGround,
  });
  const newPassenger = () => createPassenger(network, {
    ...drivingGround, isBlocked: (x, z, radius) => !surface.open(x, z, radius),
  });
  let driving = newDriving(), passenger = newPassenger();
  let pedestrianImpact = 0;
  let pedestrianRecovery = 0;
  let pedestrianFall: PedestrianFall | undefined;
  const riding = createTrafficRiding(surface);
  let grid: DistrictZone = district.update(district.world.spawn.position);

  const surfaceAt = ({ x, z }: { x: number; z: number }) => {
    const districtBounds = district.world.bounds;
    if (x >= districtBounds.minX && x < districtBounds.maxX && z >= districtBounds.minZ && z < districtBounds.maxZ)
      return surface;
    const bounds = pocket.data.bounds;
    return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ ? pocket : surface;
  };
  const carNear = ({ x, z }: { x: number; z: number }) => {
    const car = driving.snapshot();
    const dx = x - car.x, dz = z - car.z;
    return Math.abs(dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw)) <= 2.25 &&
      Math.abs(dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw)) <= 2.55;
  };
  const travelPose = (actor: Walker) => passenger.presentation(actor).vehiclePose ?? actor;

  function prepare(save: SaveSnapshot) {
    const nextDriving = newDriving(), nextPassenger = newPassenger();
    if (!nextDriving.restore(save.driving ?? nextDriving.snapshot()) ||
        !nextPassenger.restore(save.passenger ?? nextPassenger.snapshot())) return null;
    const car = nextDriving.snapshot(), ride = nextPassenger.snapshot(), bus = nextPassenger.busFrame();
    if (bus && bus.occupied && car.occupied) return null;
    if (bus && nextDriving.obstacles().some((disc) =>
      !clearOfVehicles(disc.x, disc.z, disc.radius, nextPassenger.busObstacles()))) return null;
    const active = bus?.occupied ? bus : car;
    if (active.occupied) {
      if (ride.zone !== 'street' || save.jumpElapsed > 0 ||
          Math.hypot(active.x - save.x, active.z - save.z) > 0.001 ||
          Math.abs(angle(active.yaw - save.yaw)) > 0.001) return null;
    } else {
      const map = surfaceAt(save);
      if (!map.open(save.x, save.z) || (ride.zone !== 'street' && save.jumpElapsed > 0) ||
          (ride.zone === 'street' && map === surface &&
          !clearOfVehicles(save.x, save.z, 0.28, [...nextDriving.obstacles(), ...nextPassenger.busObstacles()]))) return null;
      if (ride.mode) {
        const stops = ride.mode === 'bus' ? [network.bus.stops[0]] : network.metro.stops;
        if (ride.mode === 'bus' && bus && Math.hypot(bus.x - save.x, bus.z - save.z) > 6) return null;
        if (!(ride.mode === 'bus' && bus) && !stops.some((stop) => [stop.boarding ?? stop.position, stop.streetSpawn ?? stop.position]
          .some(([x, z]) => Math.hypot(x - save.x, z - save.z) <= 2.701))) return null;
      }
    }
    return { driving: nextDriving, passenger: nextPassenger };
  }

  function trafficExclusions(actor: Walker): DrivingObstacle[] {
    const exclusions = [...driving.obstacles(), ...passenger.busObstacles(), ...scheduledBuses.obstacles()];
    if (!driving.snapshot().occupied && !passenger.busFrame()?.occupied &&
        passenger.snapshot().zone === 'street' && surfaceAt(actor) === surface &&
        !actor.vehicleRide && !actor.dropping && jumpHeight(actor) < 0.78) {
      const mass = pedestrianMass;
      exclusions.push({ x: actor.x, z: actor.z, radius: pedestrianFall ? 0.38 : 0.28, pedestrian: true, body: {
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
      } });
    }
    return exclusions;
  }

  function restore(prepared: NonNullable<ReturnType<typeof prepare>>, actor: Walker, traffic: Traffic) {
    ({ driving, passenger } = prepared);
    scheduledBuses.reset();
    pedestrianImpact = pedestrianRecovery = 0;
    pedestrianFall = undefined;
    riding.reset();
    const exclusions = trafficExclusions(actor);
    if (actor.dropping && surfaceAt(actor) === surface)
      exclusions.push({ x: actor.x, z: actor.z, radius: 0.42 });
    traffic.reseatTraffic(exclusions);
    const position = travelPose(actor);
    grid = district.update([position.x, position.z]);
  }

  function interact(actor: Walker, traffic: Traffic) {
    const car = driving.snapshot();
    const people = traffic.pedestrianObstacles?.() ?? [];
    if (car.occupied) {
      const landing = driving.exit([...traffic.trafficObstacles(), ...passenger.busObstacles(), ...scheduledBuses.obstacles(), ...people]);
      if (!landing) return 'cannot-exit-car';
      Object.assign(actor, landing);
      return 'exited-car';
    }
    const oldRide = passenger.snapshot();
    if (oldRide.zone === 'street' && (actor.jumpElapsed > 0 || actor.vehicleRide || actor.dropping || pedestrianFall)) return 'none';
    const ride = passenger.interact(actor, [...traffic.trafficObstacles(), ...driving.obstacles(), ...scheduledBuses.obstacles(), ...people]);
    if (ride.result === 'drive-bus') {
      const bus = passenger.busFrame()!;
      actor.x = bus.x;
      actor.z = bus.z;
      actor.yaw = actor.cameraYaw = bus.yaw;
      actor.velocityX = actor.velocityZ = 0;
      actor.jumpElapsed = 0;
      return ride.result;
    }
    if (ride.result === 'none' && oldRide.zone === 'street' && driving.enter(actor)) {
      actor.x = car.x;
      actor.z = car.z;
      actor.velocityX = actor.velocityZ = 0;
      actor.yaw = actor.cameraYaw = car.yaw;
      actor.jumpElapsed = 0;
      return 'entered-car';
    }
    if (ride.position) {
      Object.assign(actor, ride.position);
      actor.velocityX = actor.velocityZ = 0;
      actor.cameraYaw = actor.yaw;
      traffic.reseatTraffic(trafficExclusions(actor));
    } else if (ride.snapshot.zone !== oldRide.zone) {
      actor.velocityX = actor.velocityZ = 0;
      actor.cameraYaw = ride.snapshot.yaw;
      actor.jumpElapsed = 0;
    }
    return ride.result;
  }

  function tick(actor: Walker, motion: Motion, controls: DriveInput, dt: number, traffic: Traffic) {
    pedestrianImpact = 0;
    traffic.trafficStep(dt, trafficExclusions(actor));
    const roadVehicles = traffic.trafficObstacles();
    const people = traffic.pedestrianObstacles?.() ?? [];
    const car = driving.snapshot(), bus = passenger.busFrame(), controlled = bus?.occupied ? bus : car;
    const ride = passenger.snapshot();
    const map = surfaceAt(actor);
    const walking = !controlled.occupied && ride.zone === 'street';
    const person = walking && !actor.vehicleRide && !actor.dropping && jumpHeight(actor) < 0.78
      ? [{ x: actor.x, z: actor.z, radius: 0.28 }] : [];
    scheduledBuses.step(dt, [...roadVehicles, ...driving.obstacles(), ...passenger.busObstacles(), ...person, ...people], actor);
    const obstacles = [...roadVehicles, ...scheduledBuses.obstacles()];
    passenger.step(dt, !controlled.occupied ? motion : undefined, [...obstacles, ...driving.obstacles(), ...person, ...people]);
    let speed = 0;
    if (walking) {
      const input = pedestrianRecovery > 0 || pedestrianFall ? { side: 0, forward: 0, turn: motion.turn, run: false } : motion;
      pedestrianRecovery = Math.max(0, pedestrianRecovery - dt);
      if (pedestrianFall) {
        pedestrianFall.age += dt;
        if (pedestrianFall.age >= fallTiming(pedestrianFall.speed).end) pedestrianFall = undefined;
      }
      speed = map === surface
        ? riding.update(actor, input, dt, traffic.trafficCars?.() ?? [], [...driving.obstacles(), ...passenger.busObstacles(), ...obstacles])
        : step(actor, input, map, dt);
    } else {
      // The same game tick advances jump and recovery, without translating along the street.
      actor.velocityX = actor.velocityZ = 0;
      step(actor, { side: 0, forward: 0, turn: motion.turn, run: false }, map, dt);
      if (controlled.occupied) {
        const moved = bus?.occupied ? passenger.driveBus(dt, controls, [...obstacles, ...driving.obstacles(), ...people])!
          : driving.step(dt, controls, [...obstacles, ...passenger.busObstacles(), ...people]);
        actor.x = moved.x;
        actor.z = moved.z;
        actor.yaw = moved.yaw;
        actor.cameraYaw = angle(actor.cameraYaw + angle(moved.yaw - controlled.yaw));
        speed = Math.hypot(moved.speed, moved.dynamics?.lateralSpeed ?? 0);
      } else {
        const moved = passenger.snapshot();
        speed = Math.hypot(moved.x - ride.x, moved.z - ride.z) / dt;
      }
    }
    const position = travelPose(actor);
    grid = district.update([position.x, position.z]);
    return speed;
  }

  return {
    network, surface, pocket, surfaceAt, carNear, prepare, restore, interact, tick,
    starterDriving: () => driving.snapshot(),
    driving: () => {
      const bus = passenger.busFrame();
      return bus?.occupied ? bus : driving.snapshot();
    },
    drivingTelemetry: () => {
      const bus = passenger.busFrame();
      return bus?.occupied ? bus.telemetry : driving.telemetry();
    },
    passenger: () => passenger.snapshot(),
    pedestrianImpact: () => pedestrianImpact,
    setBusSignal: (direction: BusSignal) => passenger.setBusSignal(direction),
    activity: (actor: Walker) => {
      const car = driving.frame();
      const bus = passenger.busFrame();
      const controlled = bus?.occupied ? bus : car;
      return {
        driving: controlled, car, passenger: passenger.presentation(controlled.occupied && !bus?.occupied ? undefined : actor),
        scheduledBuses: scheduledBuses.frames(),
        pedestrianFall,
        pocket: surfaceAt(actor) === pocket, grid,
      };
    },
  };
}
