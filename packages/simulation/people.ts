import { angle } from './walk';
import { seatMotionDuration, type Seat, type SeatedPose } from './seating';

export type PersonSpace = 'street' | `station/${number}` | `bus/${number}` | `metro/${number}`;
export type PersonPoint = { x: number; z: number; y?: number };
export type PersonPose = PersonPoint & { yaw: number; space: PersonSpace; tripRun?: number };
export type PersonAction = 'walk' | 'wait' | 'seat' | 'board' | 'ride' | 'alight' | 'leave';
export interface PersonFrame extends PersonPose {
  id: string;
  action: PersonAction;
  speed: number;
  seat?: SeatedPose & { height: number };
}

type Course = { points: readonly PersonPoint[]; cursor: number; pace: number; blocked: number };
type SeatUse = { place: Seat; phase: 'sitDown' | 'seatedIdle' | 'standUp'; time: number };
export interface Person<Plan> {
  id: string;
  plan: Plan;
  pose: PersonPose;
  action: PersonAction;
  speed: number;
  course?: Course;
  seated?: SeatUse;
}

const distance = (a: PersonPoint, b: PersonPoint) => Math.hypot(a.x - b.x, a.z - b.z);

export function personClear(point: PersonPoint, crowd: readonly PersonPoint[], clearance: number, from?: PersonPoint) {
  return crowd.every(other => {
    const next = (point.x-other.x)**2+(point.z-other.z)**2;
    return next >= clearance**2 || (from !== undefined &&
      next > (from.x-other.x)**2+(from.z-other.z)**2+1e-6);
  });
}

/** Try walkable points on successively wider rings; defer when a neighborhood is full. */
export function peopleSpawnPoint(preferred:PersonPoint, clear:(p:PersonPoint)=>boolean):PersonPoint|undefined {
  if (clear(preferred)) return preferred;
  for (const radius of [.8,1.4,2.1,2.8]) for (let octant=0;octant<8;octant++){
    const heading=octant*Math.PI/4;
    const point={x:preferred.x+Math.sin(heading)*radius,z:preferred.z+Math.cos(heading)*radius};
    if (clear(point)) return point;
  }
}

export function personWalk<Plan>(person: Person<Plan>, action: PersonAction, points: readonly PersonPoint[], pace = 1.26) {
  person.action = action;
  person.course = points.length ? { points, cursor: 0, pace, blocked: 0 } : undefined;
}

export function personWait<Plan>(person: Person<Plan>, action: PersonAction) {
  person.course = undefined;
  person.speed = 0;
  person.action = action;
}

/** Switch frames only at an explicit doorway or portal seam. */
export function personTransfer<Plan>(person: Person<Plan>, pose: PersonPose) {
  person.pose = { ...pose };
  person.course = undefined;
}

export function personSit<Plan>(person: Person<Plan>, place: Seat) {
  person.seated = { place, phase: 'sitDown', time: 0 };
  personWait(person, 'seat');
}

export function personRise<Plan>(person: Person<Plan>) {
  const seat = person.seated;
  if (seat?.phase === 'seatedIdle') {
    seat.phase = 'standUp';
    seat.time = 0;
  }
  return !seat;
}

function integrate<Plan>(person: Person<Plan>, dt: number, canWalk: (person: Person<Plan>, point: PersonPoint) => boolean,
  reroute?: (person: Person<Plan>, obstruction: PersonPoint) => void) {
  const { pose, course, seated } = person;
  person.speed = 0;
  if (course) {
    let remaining = dt * course.pace;
    while (remaining > 1e-5 && person.course) {
      const target = course.points[course.cursor];
      const span = distance(pose, target);
      const step = Math.min(remaining, span);
      const blend = span > 1e-6 ? step / span : 1;
      const next = {
        x: pose.x + (target.x - pose.x) * blend,
        z: pose.z + (target.z - pose.z) * blend,
        y: target.y === undefined ? undefined : (pose.y ?? 0) + (target.y - (pose.y ?? 0)) * blend,
      };
      if (!canWalk(person, next)) {
        if ((course.blocked += dt) >= .65) {
          course.blocked = 0;
          reroute?.(person,next);
        }
        break;
      }
      course.blocked = 0;
      if (span > 1e-5) {
        const yaw = Math.atan2(target.x - pose.x, target.z - pose.z);
        pose.yaw = angle(pose.yaw + Math.max(-dt * 7, Math.min(dt * 7, angle(yaw - pose.yaw))));
      }
      Object.assign(pose, next);
      person.speed += step / dt;
      remaining -= step;
      if (step >= span - 1e-5 && ++course.cursor >= course.points.length) person.course = undefined;
    }
  } else if (seated) {
    seated.time += dt;
    pose.yaw = angle(pose.yaw + Math.max(-dt * 7, Math.min(dt * 7, angle(seated.place.yaw - pose.yaw))));
    if (seated.phase !== 'seatedIdle' && seated.time >= seatMotionDuration[seated.phase]) {
      if (seated.phase === 'sitDown') { seated.phase = 'seatedIdle'; seated.time = 0; }
      else person.seated = undefined;
    }
  }
}

export function personFrame<Plan>(person: Person<Plan>): PersonFrame {
  const { id, pose, speed, action, seated } = person;
  const seat = seated && { ...seated.place, motion: seated.phase, time: seated.time, speed: 0,
    weight: seated.phase === 'sitDown' ? Math.min(1,seated.time / .18)
      : seated.phase === 'standUp' ? Math.min(1,(seatMotionDuration.standUp - seated.time) / .17) : 1 };
  return { ...pose, id, speed, action, seat };
}

/** Shared reservation keys are scoped to a particular stop, car, or door. */
export function createPeopleResources() {
  const owners = new Map<string, string>();
  const lines = new Map<string, string[]>();
  return {
    claim(key: string, id: string) {
      const holder = owners.get(key);
      if (holder && holder !== id) return false;
      owners.set(key, id);
      return true;
    },
    release(key: string, id: string) { if (owners.get(key) === id) owners.delete(key); },
    holder(key: string) { return owners.get(key); },
    join(key: string, id: string) {
      let line = lines.get(key);
      if (!line) lines.set(key, line = []);
      if (!line.includes(id)) line.push(id);
      return line.indexOf(id);
    },
    rank(key: string, id: string) { return lines.get(key)?.indexOf(id) ?? -1; },
    leave(key: string, id: string) {
      const line = lines.get(key);
      if (!line) return;
      const index = line.indexOf(id);
      if (index >= 0) line.splice(index, 1);
      if (!line.length) lines.delete(key);
    },
    clear() { owners.clear(); lines.clear(); },
    sizes: () => ({ reservations: owners.size, queues: lines.size }),
  };
}

/** Simulation never depends on which IDs have a visible character. */
export function createPeople<Plan, Inputs>(options: {
  budget: number;
  canWalk(person: Person<Plan>, point: PersonPoint, inputs: Inputs): boolean;
  decide(person: Person<Plan>, inputs: Inputs, seconds: number): void;
  coarse?(person: Person<Plan>, inputs: Inputs): boolean;
  externallyDriven?(person: Person<Plan>, inputs: Inputs): boolean;
  reroute?(person: Person<Plan>, obstruction: PersonPoint): void;
}) {
  const people = new Map<string, Person<Plan>>();
  let debt = 0;
  let seconds = 0;
  let ticks = 0, nearSteps = 0, farSteps = 0;
  return {
    add(id: string, pose: PersonPose, plan: Plan) {
      if (people.size >= options.budget || people.has(id)) return false;
      people.set(id, { id, pose: { ...pose }, plan, speed: 0, action: 'wait' });
      return true;
    },
    reset() { people.clear(); debt = seconds = ticks = nearSteps = farSteps = 0; },
    step(dt: number, inputs: Inputs) {
      debt += Math.min(.25, Math.max(0, dt));
      const step = 1 / 30;
      while (debt >= step) {
        debt -= step;
        seconds += step;
        ticks++;
        for (const person of people.values()) {
          if (options.externallyDriven?.(person, inputs)) continue;
          const far = options.coarse?.(person,inputs) ?? false;
          if (far && ticks % 3 !== 0) continue;
          if (far) farSteps++;
          else nearSteps++;
          options.decide(person, inputs, seconds);
          integrate(person, far ? step * 3 : step, (actor, point) => options.canWalk(actor, point, inputs),options.reroute);
        }
      }
    },
    frames: () => Array.from(people.values(), personFrame),
    entries: () => people.values(),
    has: (id:string) => people.has(id),
    stats: () => ({ people: people.size, ticks, nearSteps, farSteps }),
  };
}
