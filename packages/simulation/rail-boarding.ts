import { ed4mGangway, railGangwayEnd, railStock, type RailStockDoor, type RailStockId, type RailStockInterior, type RailStockSeat } from '../world/rail-stock';
import type { RailInfrastructure } from '../world/rail-infrastructure';
import type { RailCarFrame, RailPose, RailServiceSnapshot, RailTrainFrame, RailXYZ } from './rail-service';

interface RailAccess {
  frames(focus?: { x: number; z: number }, pinnedRunId?: string): RailTrainFrame[];
  frame(runId: string): RailTrainFrame | undefined;
  holdDoor(runId: string, carId: string, doorId: RailStockDoor['id']): boolean;
}

interface DoorTransition {
  doorId: RailStockDoor['id'];
  alighting: boolean;
  elapsed: number;
  points: RailXYZ[];
}

export interface RailRider {
  runId: string;
  carId: string;
  x: number;
  z: number;
  yaw: number;
  squatting: boolean;
  seat?: string;
  transition?: DoorTransition;
  gangway?: { carId: string; progress: number };
}

export interface RailPassengerSave {
  service: RailServiceSnapshot;
  rider?: RailRider;
}

export interface RailRideFrame {
  rider: RailRider;
  train: RailTrainFrame;
  car: RailCarFrame;
  local: RailXYZ;
  world: RailXYZ;
  canExit: boolean;
}

const footRadius = .24;
const theta = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const span = (a: RailXYZ, b: RailXYZ) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

// Same YXZ basis as the stock renderer, with positive pitch raising the nose.
function rotate(x: number, y: number, z: number, axis: 'x' | 'y' | 'z', angle: number): RailXYZ {
  const c = Math.cos(angle), s = Math.sin(angle);
  if (axis === 'x') return { x, y: y * c - z * s, z: y * s + z * c };
  if (axis === 'y') return { x: x * c + z * s, y, z: z * c - x * s };
  return { x: x * c - y * s, y: x * s + y * c, z };
}

export function railWorld(car: RailPose, p: RailXYZ): RailXYZ {
  const r = rotate(p.x, p.y, p.z, 'z', car.roll);
  const t = rotate(r.x, r.y, r.z, 'x', -car.pitch);
  const w = rotate(t.x, t.y, t.z, 'y', car.yaw);
  return { x: w.x + car.x, y: w.y + car.y, z: w.z + car.z };
}

function railLocal(car: RailPose, p: RailXYZ): RailXYZ {
  const r = rotate(p.x - car.x, p.y - car.y, p.z - car.z, 'y', -car.yaw);
  const t = rotate(r.x, r.y, r.z, 'x', car.pitch);
  return rotate(t.x, t.y, t.z, 'z', -car.roll);
}

export function railGangwayBetween(a: RailCarFrame, b: RailCarFrame) {
  const endAt = (car: RailCarFrame, other: RailCarFrame) => {
    const end = (Math.sin(car.yaw)*(other.x-car.x) + Math.cos(car.yaw)*(other.z-car.z) > 0 ? 1 : -1) as -1 | 1;
    if (!railGangwayEnd(car.model,end)) return;
    const spec = railStock[car.model], z = end * spec.bodyLengthM / 2;
    const y = spec.interior!.floorY;
    return { car,end,z,y,edge:railWorld(car,{x:0,y,z}) };
  };
  const from=endAt(a,b), to=endAt(b,a);
  if (!from || !to || span(from.edge,to.edge) > 1.45 || Math.abs(from.edge.y-to.edge.y)>.32) return;
  return { from,to };
}

function connectedGangway(train: RailTrainFrame, car: RailCarFrame, target: string) {
  const index=train.cars.indexOf(car);
  const next=[train.cars[index-1],train.cars[index+1]].find(other=>other?.id===target);
  return next && railGangwayBetween(car,next);
}

function gangwayPosition(rider: RailRider, link: NonNullable<ReturnType<typeof railGangwayBetween>>) {
  const start=railWorld(link.from.car,{x:rider.x,y:link.from.y,z:rider.z});
  const end=railWorld(link.to.car,{x:0,y:link.to.y,z:link.to.z-link.to.end*ed4mGangway.setback});
  const t=rider.gangway!.progress;
  return { length:span(start,end), point:{ x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t,z:start.z+(end.z-start.z)*t } };
}

export function railInteriorOpen(interior: RailStockInterior, x: number, z: number, radius = footRadius) {
  const inside = (x: number, z: number) => interior.areas.some(a =>
    x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ);
  return inside(x, z) && inside(x - radius, z) && inside(x + radius, z) &&
    inside(x, z - radius) && inside(x, z + radius);
}

export function railOccupiedSeatIds(model: RailStockId) {
  return (railStock[model].interior?.seats ?? []).filter((_, i) => i % 7 === 2).map(seat => seat.id);
}

function reachableSeat(rider: RailRider, car: RailCarFrame, layout: RailStockInterior) {
  const occupied = railOccupiedSeatIds(car.model);
  let best: RailStockSeat | undefined, distance = Infinity;
  for (const seat of layout.seats) {
    if (occupied.includes(seat.id) || Math.hypot(seat.standX - rider.x, seat.standZ - rider.z) >= .48) continue;
    const reach = Math.hypot(seat.x - rider.x, seat.z - rider.z);
    if (reach < distance) { best = seat; distance = reach; }
  }
  return best;
}

function duration(points: RailXYZ[]) { return points.slice(1).reduce((sum, p, i) => sum + span(points[i], p), 0) / 1.22; }

function transitPoint(transition: DoorTransition): RailXYZ {
  let distance = transition.elapsed * 1.22;
  for (let i = 1; i < transition.points.length; ++i) {
    const a = transition.points[i - 1], b = transition.points[i];
    const length = span(a, b);
    if (length <= distance) { distance -= length; continue; }
    const t = distance / length;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  }
  return transition.points.at(-1)!;
}

/** Compute one supported foot path through a metre-scale stock doorway. */
export function railDoorPath(car: RailPose & Pick<RailCarFrame,'model'>, door: RailStockDoor, z: number,
  platformId: string, infra: Pick<RailInfrastructure,'platformAt'>,
  open: (x:number,z:number,y:number)=>boolean = () => true) {
  if (Math.abs(z - door.z) > door.width / 2 - footRadius) return;
  const layout = railStock[car.model].interior;
  if (!layout) return;
  const underBody=railWorld(car,{x:door.x-.12*door.side,y:door.y,z});
  const overlap=infra.platformAt(underBody.x,underBody.z);
  if (overlap?.platform.id===platformId && overlap.y>underBody.y-.30) return;
  for (let offset = .26; offset <= .86; offset += .10) {
    const outer = railWorld(car,{ x:door.x + offset * door.side,y:door.y,z });
    const support = infra.platformAt(outer.x,outer.z);
    if (!support || support.platform.id !== platformId || !open(outer.x,outer.z,support.y)) continue;
    const landing = railLocal(car,{ ...outer,y:support.y });
    // A platform can be a few centimetres above the nearest usable tread.
    // Keep that tread as support and test the actual next rise and reach.
    const steps = door.steps.filter(step => (landing.x-step.x)*door.side > .04 && step.y >= landing.y-.14);
    const inside = { x:door.x-.62*door.side,y:layout.floorY,z };
    if (!railInteriorOpen(layout,inside.x,z)) continue;
    const points = [landing,...steps.map(step=>({ ...step,z })),inside];
    if (points.slice(1).some((point,i) => Math.abs(point.y-points[i].y) > .39 || span(point,points[i]) > .92)) continue;
    return points;
  }
}

export function createRailBoarding(service: RailAccess, infra: Pick<RailInfrastructure, 'platformAt'>,
  open: (x: number, z: number, y: number) => boolean) {
  let rider: RailRider | undefined;

  function atDoor(train: RailTrainFrame, car: RailCarFrame, door: RailStockDoor, z: number) {
    if (train.speed > .05 || !train.stop?.platformId || (car.doors[door.id] ?? 0) < .9) return;
    return railDoorPath(car,door,z,train.stop.platformId,infra,open);
  }

  function current(saved = rider, lookup = service.frame) {
    if (!saved) return;
    const train = lookup(saved.runId), car = train?.cars.find(item => item.id === saved.carId);
    const layout = car && railStock[car.model].interior;
    if (train && car && layout) return { train, car, layout };
  }

  function approach(person: RailXYZ, points: RailXYZ[]) {
    if (span(person,points[0]) < .04) points[0] = person;
    else points.unshift(person);
    return points;
  }

  function reach(person: RailXYZ, yaw: number, velocity?: { x: number; z: number }) {
    if (rider) return;
    const support = infra.platformAt(person.x, person.z);
    if (!support || Math.abs(support.y - person.y) > .24) return;
    for (const train of service.frames(person)) for (const car of train.cars) {
      if (car.onwardExitUnavailable || Math.hypot(person.x - car.x, person.z - car.z) > 16) continue;
      const local = railLocal(car, person);
      for (const door of railStock[car.model].interior?.doors ?? []) {
        if (velocity) {
          // World input is sampled before the native capsule step. Testing
          // its endpoint against the post-step actor would see zero intent
          // on an unobstructed approach, and a hard gate at a wide platform gap.
          const inward = -(velocity.x * Math.cos(car.yaw) - velocity.z * Math.sin(car.yaw)) * door.side;
          if (inward < .025) continue;
        }
        const points = atDoor(train, car, door, local.z);
        if (!points || (local.x - door.x) * door.side < .16 || span(local, points[0]) > .40) continue;
        if (span(local,points[0]) >= .04) {
          const middle = railWorld(car,{ x: (local.x + points[0].x) / 2, y: (local.y + points[0].y) / 2, z: local.z });
          const deck = infra.platformAt(middle.x,middle.z);
          if (!deck || deck.platform.id !== support.platform.id || !open(middle.x,middle.z,deck.y)) continue;
        }
        return { train, car, door, points: approach(local,points), yaw };
      }
    }
  }

  function board(candidate: ReturnType<typeof reach>) {
    if (!candidate || rider) return;
    const { train, car, door, points, yaw } = candidate;
    if (!service.holdDoor(train.id, car.id, door.id)) return;
    rider = { runId: train.id, carId: car.id, x: points[0].x, z: points[0].z,
      yaw: theta(yaw - car.yaw), squatting: false,
      transition: { doorId: door.id, alighting: false, elapsed: 0, points } };
    return -car.yaw;
  }

  function exit(rider: RailRider, car: RailCarFrame, train: RailTrainFrame, layout: RailStockInterior) {
    for (const door of layout.doors) {
      const points = atDoor(train, car, door, rider.z);
      if (points && Math.abs(rider.x - points.at(-1)!.x) <= .25) return { door, points };
    }
  }

  function alight() {
    const frame = current();
    if (!rider || rider.seat || rider.transition || rider.gangway || !frame) return false;
    const { car, train, layout } = frame;
    const allowed = exit(rider, car, train, layout);
    if (!allowed || !service.holdDoor(train.id, car.id, allowed.door.id)) return false;
    const points = allowed.points.reverse();
    points[0] = { x: rider.x, y: layout.floorY, z: rider.z };
    rider.transition = { doorId: allowed.door.id, alighting: true, elapsed: 0, points };
    rider.squatting = false;
    return true;
  }

  function walk(dt: number, motion: { side: number; forward: number; squat?: boolean }) {
    const frame = current();
    if (!rider || !frame) return { speed: 0 };
    const { car, train, layout } = frame;
    if (rider.gangway) {
      const link=connectedGangway(train,car,rider.gangway.carId);
      if (!link) return { speed:0 };
      const speed=1.30, { length }=gangwayPosition(rider,link);
      rider.gangway.progress += speed*dt / Math.max(.25,length);
      if (rider.gangway.progress < 1) return { speed };
      const yawDelta=theta(car.yaw-link.to.car.yaw);
      Object.assign(rider,{carId:link.to.car.id,x:0,z:link.to.z-link.to.end*ed4mGangway.setback,
        yaw:link.to.end===1 ? Math.PI : 0});
      delete rider.gangway;
      return { speed,yawDelta };
    }
    const moving = rider.transition;
    if (moving) {
      service.holdDoor(train.id, car.id, moving.doorId);
      const before = transitPoint(moving);
      moving.elapsed += dt;
      const location = transitPoint(moving);
      rider.x = location.x;
      rider.z = location.z;
      rider.yaw = Math.atan2(moving.points.at(-1)!.x - moving.points[0].x, 0);
      if (moving.elapsed >= duration(moving.points)) {
        if (moving.alighting) {
          const landing = { ...railWorld(car, location), yaw: theta(rider.yaw + car.yaw), carYaw: car.yaw };
          rider = undefined;
          return { speed: 0, landing };
        }
        delete rider.transition;
      }
      return { speed: dt ? span(before, location) / dt : 0 };
    }
    if (rider.seat) return { speed: 0 };
    if (motion.squat) rider.squatting = !rider.squatting;
    const speed = rider.squatting ? .84 : 1.55;
    const dx = -motion.side * speed * dt, dz = motion.forward * speed * dt;
    if (Math.hypot(dx, dz) > .001) rider.yaw = Math.atan2(dx, dz);
    const x = rider.x, z = rider.z;
    if (Math.abs(x) < ed4mGangway.width / 2 - footRadius && Math.abs(dz) > .001 &&
        Math.abs(z) >= railStock[car.model].bodyLengthM / 2 - ed4mGangway.setback - .018) {
      const index=train.cars.indexOf(car);
      for (const other of [train.cars[index-1],train.cars[index+1]]) {
        const link=other && railGangwayBetween(car,other);
        if (!link || link.from.end !== Math.sign(dz) || z*dz <= 0) continue;
        rider.gangway={ carId:other.id,progress:0 };
        rider.yaw=dz>0 ? 0 : Math.PI;
        return { speed:0 };
      }
    }
    const toward = exit(rider, car, train, layout);
    if (toward && dx * toward.door.side > .0005 && (x - toward.points.at(-1)!.x) * toward.door.side >= -.04 && alight())
      return { speed: 0 };
    if (railInteriorOpen(layout, x + dx, z)) rider.x += dx;
    if (railInteriorOpen(layout, rider.x, z + dz)) rider.z += dz;
    return { speed: dt ? Math.hypot(rider.x - x, rider.z - z) / dt : 0 };
  }

  function seat() {
    const frame = current();
    if (!rider || !frame || rider.transition || rider.gangway) return false;
    const { layout, car } = frame;
    const selected = rider.seat ? layout.seats.find(place => place.id === rider!.seat) : reachableSeat(rider,car,layout);
    if (!selected) return false;
    if (rider.seat) {
      rider.x = selected.standX;
      rider.z = selected.standZ;
      delete rider.seat;
    } else {
      Object.assign(rider, { seat: selected.id, x: selected.x, z: selected.z, yaw: theta(selected.yaw), squatting: false });
    }
    return true;
  }

  function presentation(): RailRideFrame | undefined {
    const frame = current();
    if (!rider || !frame) return;
    const { layout, car, train } = frame;
    const link = rider.gangway && connectedGangway(train,car,rider.gangway.carId);
    const local = link ? railLocal(car,gangwayPosition(rider,link).point)
      : rider.transition ? transitPoint(rider.transition) : { x:rider.x,y:layout.floorY,z:rider.z };
    return { rider, train, car, local, world: railWorld(car, local), canExit: !rider.gangway && Boolean(exit(rider, car, train, layout)) };
  }

  function validate(saved: RailRider, lookup: RailAccess['frame']) {
    const frame = current(saved, lookup);
    if (!frame) return false;
    const { car, train, layout } = frame;
    if (car.onwardExitUnavailable && !Object.values(car.doors).some(value => value > .9)) return false;
    if (saved.gangway) {
      const link=connectedGangway(train,car,saved.gangway.carId);
      return Boolean(link && !saved.seat && !saved.transition && Math.abs(saved.x)<ed4mGangway.width/2-footRadius &&
        Math.abs(saved.z-(link.from.z-link.from.end*ed4mGangway.setback))<.08);
    }
    if (saved.transition) {
      const transition = saved.transition;
      const door = layout.doors.find(item => item.id === transition.doorId);
      const points = door && atDoor(train, car, door, transition.points[0].z);
      if (!points || saved.seat || transition.elapsed > duration(transition.points) ||
          transition.points.some(p => Math.abs(p.z - door.z) > door.width / 2 - footRadius)) return false;
      const start = transition.points[0];
      const startOK = transition.alighting ? span(start,points.at(-1)!) < .26 : span(start,points[0]) <= .40;
      const check = transition.alighting ? points.reverse() : approach(start,points);
      return startOK && check.length === transition.points.length &&
        check.every((p, i) => i === 0 || span(p,transition.points[i]) < .015);
    }
    if (!saved.seat) return railInteriorOpen(layout, saved.x, saved.z);
    return !saved.squatting && !railOccupiedSeatIds(car.model).includes(saved.seat) &&
      layout.seats.some(p => p.id === saved.seat && Math.hypot(p.x - saved.x, p.z - saved.z) < .01 && Math.abs(theta(p.yaw - saved.yaw)) < .02);
  }

  function canSit() {
    const frame = current();
    return !!(rider && !rider.transition && !rider.gangway && frame && (rider.seat || reachableSeat(rider,frame.car,frame.layout)));
  }

  return { reach, board, alight, walk, seat, canSit, presentation, validate,
    rider: () => rider,
    snapshot: () => rider && structuredClone(rider),
    restore: (next?: RailRider) => { rider = next && structuredClone(next); },
  };
}
