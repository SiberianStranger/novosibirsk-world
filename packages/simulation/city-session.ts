import { segmentDistance, StreetMap, type Point } from '../world/area';
import type { DistrictZone, loadStreamedSquare } from '../world/streamed-square';
import { createDriving, type DriveInput, type DrivingObstacle } from './driving';
import { createPassenger, type PassengerNetwork } from './passenger';
import type { SaveSnapshot } from './save';
import { angle, step, type Motion, type Walker } from './walk';

type District = Awaited<ReturnType<typeof loadStreamedSquare>>;
type StarterCar = { id: string; position: Point; headingDeg: number };
export type DrivingRoad = { points: Point[]; width: number };
type Traffic = {
  trafficStep(dt: number, obstacles: readonly DrivingObstacle[]): void;
  trafficObstacles(): readonly DrivingObstacle[];
  reseatTraffic(obstacles: readonly DrivingObstacle[]): void;
};

function roadLookup(edges: readonly DrivingRoad[]) {
  const size = 16;
  const cells = new Map<string, { a: Point; b: Point; radius: number }[]>();
  for (const edge of edges) {
    const radius = edge.width / 2 + 0.45;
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

function clearOfVehicles(x: number, z: number, radius: number, obstacles: readonly DrivingObstacle[]) {
  return !obstacles.some((body) => (x - body.x) ** 2 + (z - body.z) ** 2 < (radius + body.radius) ** 2);
}

export function createCitySession(
  district: District, pocket: StreetMap, network: PassengerNetwork,
  starter: StarterCar, roads: readonly DrivingRoad[],
) {
  const surface = district.streetMap;
  const isRoad = roadLookup(roads);
  const newDriving = () => createDriving({
    vehicle: {
      vehicleId: starter.id, x: starter.position[0], z: starter.position[1],
      yaw: Math.PI - (starter.headingDeg * Math.PI) / 180,
    },
    isBlocked: (x, z, radius) => !surface.open(x, z, radius),
    isRoad,
  });
  let driving = newDriving(), passenger = createPassenger(network);
  let walkingObstacles: readonly DrivingObstacle[] = [];
  let grid: DistrictZone = district.update(district.world.spawn.position);
  let steer = 0, brake = 0;
  // Keep the street's height and surface rules while adding moving collision discs.
  const walkSurface: StreetMap = Object.create(surface);
  walkSurface.open = (x, z, radius = 0.28) =>
    surface.open(x, z, radius) && clearOfVehicles(x, z, radius, walkingObstacles);

  const surfaceAt = ({ x, z }: { x: number; z: number }) => {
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
    const nextDriving = newDriving(), nextPassenger = createPassenger(network);
    if (!nextDriving.restore(save.driving ?? nextDriving.snapshot()) ||
        !nextPassenger.restore(save.passenger ?? nextPassenger.snapshot())) return null;
    const car = nextDriving.snapshot(), ride = nextPassenger.snapshot();
    if (car.occupied) {
      if (ride.zone !== 'street' || save.jumpElapsed > 0 ||
          Math.hypot(car.x - save.x, car.z - save.z) > 0.001 ||
          Math.abs(angle(car.yaw - save.yaw)) > 0.001) return null;
    } else {
      const map = surfaceAt(save);
      if (!map.open(save.x, save.z) || (ride.zone !== 'street' && save.jumpElapsed > 0) ||
          (ride.zone === 'street' && map === surface &&
          !clearOfVehicles(save.x, save.z, 0.28, nextDriving.obstacles()))) return null;
      if (ride.mode) {
        const stops = ride.mode === 'bus' ? [network.bus.stops[0]] : network.metro.stops;
        if (!stops.some((stop) => [stop.boarding ?? stop.position, stop.streetSpawn ?? stop.position]
          .some(([x, z]) => Math.hypot(x - save.x, z - save.z) <= 2.701))) return null;
      }
    }
    return { driving: nextDriving, passenger: nextPassenger };
  }

  function trafficExclusions(actor: Walker): DrivingObstacle[] {
    const exclusions = driving.obstacles();
    if (!driving.snapshot().occupied && passenger.snapshot().zone === 'street' && surfaceAt(actor) === surface)
      exclusions.push({ x: actor.x, z: actor.z, radius: 0.28 });
    return exclusions;
  }

  function restore(prepared: NonNullable<ReturnType<typeof prepare>>, actor: Walker, traffic: Traffic) {
    ({ driving, passenger } = prepared);
    traffic.reseatTraffic(trafficExclusions(actor));
    const position = travelPose(actor);
    grid = district.update([position.x, position.z]);
    steer = brake = 0;
  }

  function interact(actor: Walker, traffic: Traffic) {
    const car = driving.snapshot();
    if (car.occupied) {
      const landing = driving.exit(traffic.trafficObstacles());
      if (!landing) return 'cannot-exit-car';
      Object.assign(actor, landing);
      return 'exited-car';
    }
    const oldRide = passenger.snapshot();
    if (oldRide.zone === 'street' && actor.jumpElapsed > 0) return 'none';
    const ride = passenger.interact(actor);
    if (ride.result === 'none' && oldRide.zone === 'street' && driving.enter(actor)) {
      actor.x = car.x;
      actor.z = car.z;
      actor.yaw = actor.cameraYaw = car.yaw;
      actor.jumpElapsed = 0;
      return 'entered-car';
    }
    if (ride.position) {
      Object.assign(actor, ride.position);
      actor.cameraYaw = actor.yaw;
      traffic.reseatTraffic(trafficExclusions(actor));
    } else if (ride.snapshot.zone !== oldRide.zone) {
      actor.cameraYaw = ride.snapshot.yaw;
      actor.jumpElapsed = 0;
    }
    return ride.result;
  }

  function tick(actor: Walker, motion: Motion, controls: DriveInput, dt: number, traffic: Traffic) {
    traffic.trafficStep(dt, trafficExclusions(actor));
    const obstacles = traffic.trafficObstacles();
    const car = driving.snapshot();
    const ride = passenger.snapshot();
    const map = surfaceAt(actor);
    const walking = !car.occupied && ride.zone === 'street';
    steer = car.occupied ? controls.steer : 0;
    brake = car.occupied ? controls.brake : 0;
    passenger.step(dt, !car.occupied ? motion : undefined);
    let speed = 0;
    if (walking) {
      walkingObstacles = [...driving.obstacles(), ...obstacles];
      speed = step(actor, motion, map === surface ? walkSurface : map, dt);
    } else {
      // The same game tick advances jump and recovery, without translating along the street.
      step(actor, { side: 0, forward: 0, turn: motion.turn, run: false }, map, dt);
      if (car.occupied) {
        const moved = driving.step(dt, controls, obstacles);
        actor.x = moved.x;
        actor.z = moved.z;
        actor.yaw = moved.yaw;
        actor.cameraYaw = angle(actor.cameraYaw + angle(moved.yaw - car.yaw));
        speed = Math.abs(moved.speed);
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
    driving: () => driving.snapshot(),
    passenger: () => passenger.snapshot(),
    activity: (actor: Walker) => {
      const car = driving.snapshot();
      return {
        driving: car, steer, brake, passenger: passenger.presentation(car.occupied ? undefined : actor),
        pocket: surfaceAt(actor) === pocket, grid,
      };
    },
  };
}
