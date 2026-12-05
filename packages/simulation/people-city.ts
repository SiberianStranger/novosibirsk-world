import { localPeoplePath } from './people-path';
import { busPoint, urbanBus } from './bus-driving';
import { createPeople, createPeopleResources, peopleSpawnPoint, personClear, personRise, personSit, personTransfer, personWait, personWalk,
  type Person, type PersonAction, type PersonPoint, type PersonSpace } from './people';
import { corridorGate, metroPortalStreetGate, stationFloor, stationOpen, type PassengerNetwork, type PassengerPresentation } from './passenger';
import type { ScheduledBusFrame } from './scheduled-buses';
import { busFloor, busSeats, metroSeats, streetBenchSeats, type Seat } from './seating';
import { metroCabinPoint, metroDepartureRun, metroLayout, metroTrackSide } from '../world/metro-layout';
import { plazaEntranceWalk, streetMetroMouths } from '../world/metro-entrances';
import type { StreetCharacterFrame } from './street-character';

export interface PeopleStop {
  id: string;
  benchX: number;
  benchZ: number;
  yaw: number;
  groundY: number;
}
type FleetVisit = ScheduledBusFrame & {
  currentStop?: number;
  platformId?: string;
  platform?: { x: number; z: number };
  visit?: number;
};
type Stage = 'seek' | 'bench' | 'queue' | 'door' | 'enter' | 'cabin' | 'ride' | 'exit' | 'away' | 'done';
type BusPlan = {
  mode: 'bus'; stage: Stage; stop: PeopleStop; queue: string; ready: PersonPoint; seat?: string; place?: Seat;
  slot?: number; origin?: number; visit?: number; deadline?: number; blockedVisit?: {slot:number;visit:number|undefined};
};
type MetroPlan = {
  mode: 'metro'; stage: Stage; station: 0 | 1; wake: number; run?: number; seat?: string; place?: Seat;
};
type Plan = BusPlan | MetroPlan;
interface Inputs {
  passenger: PassengerPresentation;
  buses: readonly FleetVisit[];
  observer?: PersonPoint;
  streetCrowd?: readonly PersonPoint[];
  alighting?: ReadonlySet<number>;
  streetCharacters?: ReadonlyMap<string, StreetCharacterFrame>;
}
type Agent = Person<Plan>;
const peopleBudget = 24;
const tripLimit = 10;
const busStreetThreshold = -1.57;
const trainDoor = metroLayout.carWidth / 2;
const busDoorZ = urbanBus.passengerDoor;
const point = (x: number, z: number, y?: number): PersonPoint => ({ x, z, y });
const gap = (a: PersonPoint, b: PersonPoint) => Math.hypot(a.x - b.x,a.z - b.z);
const busSpace = (slot: number): PersonSpace => `bus/${slot}`;
const trainSpace = (origin: number): PersonSpace => `metro/${origin}`;
const hallSpace = (station: number): PersonSpace => `station/${station}`;
const seatKey = (space: PersonSpace, seat: Seat, run?: number) =>
  `seat/${space}/${run ?? '-'}/${seat.x.toFixed(2)}/${seat.z.toFixed(2)}`;
const busDoor = (slot: number) => `door/bus/${slot}`;
const trainDoorKey = (origin: number, run?: number) => `door/metro/${origin}/${run}`;

export function createCityPeople(network: PassengerNetwork, ground: {
  open(x: number, z: number, streetDoor: boolean): boolean;
  elevation(x: number, z: number): number;
}) {
  const resources = createPeopleResources();
  const busyBusDoors = new Set<number>();
  const counts = { boardedBus: 0, leftBus: 0, boardedMetro: 0, leftMetro: 0, enteredMetro: 0, exitedMetro: 0 };
  const portals = network.metro.stops.map((stop, index) =>
    stop.portals?.find(portal => portal.id === (index === 0 ? 'lenin-2' : 'krasny-6')));
  let playerSeat: { space: PersonSpace; pose: Seat; run?:number } | undefined;
  let seededStops = 0;
  let streetCrowd: readonly PersonPoint[] = [];
  let populationRetry = 0;
  const stopAllocations = new Map<string,number>();
  const legacyVisits = new Map<number,{ stop: number; pose: PersonPoint }>();
  const seeded = new Set<string>();

  function reserveSeat(person: Agent, seats: readonly Seat[]) {
    const { plan, pose } = person;
    for (const place of [...seats].sort((a, b) => gap(a.approach,pose) - gap(b.approach,pose))) {
      if (seatTaken(pose.space,place,pose.tripRun)) continue;
      const key = seatKey(pose.space,place,pose.tripRun);
      if (!resources.claim(key,person.id)) continue;
      plan.seat = key;
      plan.place = place;
      return place;
    }
  }

  function releaseSeat(person: Agent) {
    if (person.plan.seat) resources.release(person.plan.seat,person.id);
    person.plan.seat = person.plan.place = undefined;
  }

  function seatTaken(space: PersonSpace, place: Seat, run?: number) {
    return !!resources.holder(seatKey(space,place,run)) ||
      playerSeat?.space === space && playerSeat.run===run && gap(playerSeat.pose,place) < .23;
  }

  function cabinSeat(person: Agent, seats: readonly Seat[], y = 0) {
    const place = reserveSeat(person,seats);
    if (!place) { personWait(person,'ride'); return; }
    personWalk(person,'walk',[{ ...place.approach,y },{ ...place,y }],.92);
  }

  function walkStreet(person: Agent, action: PersonAction, targets: readonly PersonPoint[], pace: number, curb = false) {
    let point: PersonPoint = person.pose;
    const route: PersonPoint[] = [];
    const crowd = [...streetCrowd,...streetPeople(person.id)];
    for (const target of targets) {
      const segment = localPeoplePath(point,target,(x,z)=>ground.open(x,z,curb) &&
        personClear({x,z},crowd,.65));
      route.push(...(segment ?? [target]));
      point = target;
    }
    personWalk(person,action,route,pace);
  }

  function startBus(person: Agent, plan: BusPlan, bus: FleetVisit, slot: number, seconds: number) {
    if (!resources.claim(busDoor(slot),person.id)) return;
    busyBusDoors.add(slot);
    plan.slot = slot;
    plan.origin = bus.currentStop;
    plan.visit = bus.visit;
    plan.stage = 'door';
    plan.deadline = seconds + 8;
    const threshold = busPoint(bus.pose,busStreetThreshold,busDoorZ);
    const curb = busPoint(bus.pose,busStreetThreshold - .65,busDoorZ);
    walkStreet(person,'board',[curb,threshold],1.55,true);
  }

  function endBusDoor(person: Agent, slot: number) {
    const door = busDoor(slot);
    if (resources.holder(door) !== person.id) return;
    resources.release(door,person.id);
    busyBusDoors.delete(slot);
  }

  function busDecision(person: Agent, plan: BusPlan, inputs: Inputs, seconds: number) {
    const { buses } = inputs;
    const rank = resources.rank(plan.queue,person.id);
    const visit = buses.findIndex((bus,slot) => bus.active && !bus.controlled && bus.open && bus.currentStop !== undefined &&
      !inputs.alighting?.has(slot) && !(plan.blockedVisit?.slot===slot && plan.blockedVisit.visit===bus.visit) &&
      (bus.platformId ? bus.platformId === plan.stop.id :
        gap(bus.platform ?? busPoint(bus.pose,-2.2,busDoorZ),point(plan.stop.benchX,plan.stop.benchZ)) < 15));
    const active = plan.slot === undefined ? undefined : buses[plan.slot];
    switch (plan.stage) {
      case 'seek': {
        const queuePosition = resources.join(plan.queue,person.id);
        plan.stage = 'bench';
        const seat = queuePosition === 0 ? reserveSeat(person,streetBenchSeats(plan.stop.benchX,plan.stop.benchZ,plan.stop.yaw,plan.stop.groundY)) : undefined;
        walkStreet(person,'walk',seat ? [seat.approach,seat] : [plan.ready],1.05);
        return;
      }
      case 'bench':
        if (person.course) return;
        if (visit >= 0) {
          if (!personRise(person)) return;
          releaseSeat(person);
          plan.stage = 'queue';
          const offset = Math.max(0,rank) * .54;
          walkStreet(person,'walk',[point(plan.ready.x + Math.cos(plan.stop.yaw)*offset,
            plan.ready.z - Math.sin(plan.stop.yaw)*offset)],1.18,true);
        } else if (plan.place && !person.seated) personSit(person,plan.place);
        else if (!plan.place) personWait(person,'wait');
        return;
      case 'queue':
        if (person.course || rank !== 0) return;
        if (visit >= 0) startBus(person,plan,buses[visit],visit,seconds);
        else { plan.stage = 'bench'; personWait(person,'wait'); }
        return;
      case 'door': {
        if (!active?.open || seconds >= (plan.deadline ?? Infinity)) {
          endBusDoor(person,plan.slot!);
          plan.blockedVisit={slot:plan.slot!,visit:plan.visit};
          plan.stage = 'queue';
          walkStreet(person,'walk',[plan.ready],1.22,true);
          return;
        }
        if (person.course) return;
        const groundY = ground.elevation(person.pose.x,person.pose.z);
        const busY = active.physical ? active.physical.position.y - 1.34 : .05;
        personTransfer(person,{ space: busSpace(plan.slot!), x: busStreetThreshold,z:busDoorZ,y:groundY-busY,yaw: Math.PI/2 });
        plan.stage = 'enter';
        personWalk(person,'board',[point(-.90,busDoorZ,.40),point(-.46,busDoorZ,busFloor),point(0,busDoorZ,busFloor)],1.2);
        return;
      }
      case 'enter':
        if (person.course) return;
        endBusDoor(person,plan.slot!);
        resources.leave(plan.queue,person.id);
        counts.boardedBus++;
        plan.stage = 'cabin';
        cabinSeat(person,busSeats,busFloor);
        return;
      case 'cabin':
        if (person.course) return;
        if (plan.place) personSit(person,plan.place);
        plan.stage = 'ride';
        return;
      case 'ride':
        if (!active?.open || active.currentStop === undefined || active.currentStop === plan.origin ||
          !personRise(person)) return;
        if (!resources.claim(busDoor(plan.slot!),person.id)) return;
        busyBusDoors.add(plan.slot!);
        releaseSeat(person);
        plan.stage = 'exit';
        personWalk(person,'alight',[point(0,busDoorZ,busFloor),point(-.46,busDoorZ,busFloor),
          point(-.90,busDoorZ,.40),point(busStreetThreshold,busDoorZ,.05)],1.3);
        return;
      case 'exit': {
        if (person.course || !active) return;
        const outside = busPoint(active.pose,busStreetThreshold,busDoorZ);
        const clear = busPoint(active.pose,busStreetThreshold - 1,busDoorZ);
        personTransfer(person,{ ...outside,space:'street',yaw: active.pose.yaw - Math.PI/2 });
        counts.leftBus++;
        plan.stage = 'away';
        plan.deadline = seconds + 2.5;
        const back = busPoint(active.pose,busStreetThreshold - 1.2,busDoorZ - 4);
        walkStreet(person,'leave',[clear,active.platform ?? back],1.25,true);
        return;
      }
      case 'away':
        if (!person.course || person.course.cursor > 0 || seconds >= (plan.deadline ?? 0)) endBusDoor(person,plan.slot!);
        if (!person.course) { plan.stage = 'done'; personWait(person,'wait'); }
    }
  }

  function metroMouth(station: 0 | 1) {
    const portal = portals[station];
    if (!portal) return;
    const all = network.metro.stops[station].portals ?? [];
    const gate = metroPortalStreetGate(portal,all);
    const mouth = streetMetroMouths.find(mouth => mouth.id === portal.id);
    if (!gate || !mouth) return;
    const paths = mouth.line.slice(0,-1).map(([x,z]) => point(x,z));
    const street = [...paths,point(gate.x,gate.z)];
    if (station === 0) street.unshift(...plazaEntranceWalk.slice(0,2).map(([x,z])=>point(x,z)));
    if (station === 1 && portal.streetSpawn) street.unshift(point(...portal.streetSpawn));
    const corridor = portal.corridor.map(([x,z])=>point(x,z));
    const matching = corridor.findIndex(({x,z},index)=> index>0 && stationFloor(z,x,all,station) <= gate.height+.10);
    const start = matching >= 0 ? matching : 0;
    const connector = corridorGate(portal,gate.height);
    const path = [connector,...corridor.slice(Math.max(1,start))];
    return { gate, street, path, corridorYaw:connector.yaw };
  }

  const mouths = [metroMouth(0),metroMouth(1)] as const;
  function lineToTrain(station: 0|1, origin: 0|1) {
    const platform = metroCabinPoint(trainDoor,0,metroTrackSide(station,origin));
    return { platform, wait: point(Math.sign(platform.x)*3.85,platform.z) };
  }

  function metroDecision(person: Agent, plan: MetroPlan, inputs: Inputs, seconds: number) {
    if (seconds < plan.wake) return;
    const { passenger } = inputs;
    const { station } = plan;
    const destination = (1-station) as 0|1;
    const mouth = mouths[station], exit = mouths[destination];
    if (!mouth || !exit) return;
    const { platform, wait } = lineToTrain(station,station);
    const clock = passenger.state.clock;
    const transit = network.metro;
    const run = metroDepartureRun(clock,transit.headway);
    const phase = clock-run*transit.headway;
    const visibleHall = passenger.scene === 'station' && passenger.state.station === station;
    const doors = visibleHall ? passenger.doorsOpen && passenger.metroBerthOrigin === station : phase < transit.dwell - 2;
    const inSameTrain = passenger.scene === 'metro' && passenger.state.metroOrigin === station &&
      metroDepartureRun(clock,transit.headway,passenger.state.elapsed) === plan.run;
    const arrives = inSameTrain ? passenger.state.zone === 'arrived'
      : plan.run!==undefined && clock >= plan.run*transit.headway + transit.dwell + transit.travelSeconds;
    switch (plan.stage) {
      case 'seek':
        plan.stage = 'door';
        walkStreet(person,'walk',mouth.street.slice(1),1.26,true);
        return;
      case 'door':
        if (person.course) return;
        personTransfer(person,{ ...mouth.path[0],space:hallSpace(station),yaw:mouth.corridorYaw });
        counts.enteredMetro++;
        plan.stage = 'queue';
        const queuePosition = resources.join(`queue/metro/${station}`,person.id);
        personWalk(person,'walk',[...mouth.path.slice(1),point(0,17),point(wait.x,17),
          point(wait.x,wait.z + queuePosition * .64)],1.46);
        return;
      case 'queue':
        if (person.course || resources.rank(`queue/metro/${station}`,person.id) !== 0) return;
        if (gap(person.pose,wait) > .05) {
          personWalk(person,'walk',[wait],.95);
          return;
        }
        personWait(person,'wait');
        if (!doors || !resources.claim(trainDoorKey(station,run),person.id)) return;
        plan.run=run;
        plan.stage = 'enter';
        personWalk(person,'board',[platform],1.58);
        return;
      case 'enter':
        if (!doors && person.course) {
          resources.release(trainDoorKey(station,plan.run),person.id);
          plan.stage = 'queue';
          personWalk(person,'board',[wait],1.44);
          return;
        }
        if (person.course) return;
        personTransfer(person,{ x:trainDoor,z:0,space:trainSpace(station),tripRun:plan.run,yaw:-Math.PI/2 });
        plan.stage = 'cabin';
        personWalk(person,'board',[point(.62,0)],1.4);
        return;
      case 'cabin':
        if (person.course) return;
        resources.release(trainDoorKey(station,plan.run),person.id);
        resources.leave(`queue/metro/${station}`,person.id);
        counts.boardedMetro++;
        plan.stage = 'ride';
        cabinSeat(person,metroSeats.filter(place => Math.abs(place.z) < 6));
        return;
      case 'ride':
        if (person.course) return;
        if (arrives) {
          if (!personRise(person) || !resources.claim(trainDoorKey(station,plan.run),person.id)) return;
          releaseSeat(person);
          plan.stage = 'exit';
          personWalk(person,'alight',[point(.52,person.pose.z),point(.52,0),point(trainDoor,0)],1.38);
        } else if (plan.place && !person.seated) personSit(person,plan.place);
        return;
      case 'exit': {
        if (person.course) return;
        resources.release(trainDoorKey(station,plan.run),person.id);
        counts.leftMetro++;
        const arrival = lineToTrain(destination,station);
        personTransfer(person,{ ...arrival.platform,space:hallSpace(destination),yaw: Math.PI/2 });
        plan.stage = 'away';
        personWalk(person,'alight',[arrival.wait,point(arrival.wait.x,17),point(0,17),...[...exit.path].reverse()],1.45);
        return;
      }
      case 'away':
        if (person.course) return;
        counts.exitedMetro++;
        personTransfer(person,{ ...exit.gate,space:'street',yaw:exit.gate.yaw+Math.PI,y:undefined });
        plan.stage = 'done';
        walkStreet(person,'leave',[...exit.street.slice(0,-1)].reverse(),1.25,true);
        return;
      case 'done':
        if (!person.course) personWait(person,'wait');
    }
  }

  const people = createPeople<Plan,Inputs>({
    budget: peopleBudget,
    externallyDriven(person, inputs) {
      if (person.pose.space !== 'street') return false;
      const frame = inputs.streetCharacters?.get(person.id);
      if (!frame) return false;
      Object.assign(person.pose, { x: frame.x, y: frame.fall ? undefined : frame.y, z: frame.z, yaw: frame.yaw });
      return true;
    },
    coarse(person,inputs) {
      if (person.action === 'board' || person.action === 'alight') return false;
      if (person.pose.space === 'street') return !!inputs.observer && gap(person.pose,inputs.observer) > 105;
      return person.pose.space !== spaceForPlayer(inputs.passenger) || person.pose.tripRun!==playerRun(inputs.passenger);
    },
    canWalk(person, next) {
      if (person.pose.space === 'street') return ground.open(next.x,next.z,
        person.action === 'board' || person.action === 'leave' || person.plan.mode === 'metro' || person.plan.stage === 'queue') &&
        personClear(next,streetCrowd,.64,person.pose) &&
        clearOfStreetPeople(person,next);
      if (person.pose.space.startsWith('station')) {
        const station = Number(person.pose.space.split('/')[1]) as 0|1;
        if (person.action === 'board' || person.action === 'alight') {
          if (Math.abs(next.x) > metroLayout.platformWalkHalfWidth && next.z > metroLayout.hallStart) return true;
        }
        return stationOpen(next.x,next.z,network.metro.stops[station].portals,station);
      }
      return true;
    },
    reroute(person,obstruction) {
      const course=person.course;
      if (!course || person.pose.space!=='street') return;
      if (personClear(obstruction,streetCrowd,.64,person.pose) && clearOfStreetPeople(person,obstruction)) return;
      const targets=course.points.slice(course.cursor);
      walkStreet(person,person.action,targets,course.pace,
        person.action==='board' || person.action==='leave' || person.plan.mode==='metro' || person.plan.stage==='queue');
    },
    decide(person, inputs, seconds) {
      if (person.plan.mode === 'bus') busDecision(person,person.plan,inputs,seconds);
      else metroDecision(person,person.plan,inputs,seconds);
    },
  });

  const streetPeople = (ignore?:string) => Array.from(people.entries()).flatMap(person =>
    person.id!==ignore && person.pose.space==='street' ? [person.pose] : []);

  function clearOfStreetPeople(person:Agent, point:PersonPoint) {
    for (const other of people.entries()) {
      if (other===person || other.pose.space!=='street') continue;
      const next=(point.x-other.pose.x)**2+(point.z-other.pose.z)**2;
      if (next>=.57**2) continue;
      const before=(person.pose.x-other.pose.x)**2+(person.pose.z-other.pose.z)**2;
      if (next<=before+1e-6) return false;
    }
    return true;
  }

  function addStreetPerson(id:string, preferred:PersonPoint, yaw:number, plan:Plan, observer:PersonPoint,
    others:readonly PersonPoint[]) {
    const crowd=[observer,...others,...streetPeople(id)];
    const start=peopleSpawnPoint(preferred,p => ground.open(p.x,p.z,false) && personClear(p,crowd,.78));
    return start!==undefined && people.add(id,{...start,space:'street',yaw},plan);
  }

  function seed(stops: readonly PeopleStop[], observer: PersonPoint, current: PassengerPresentation,
    others:readonly PersonPoint[] = []) {
    if (current.state.clock < populationRetry) return;
    populationRetry=current.state.clock+.5;
    if (current.state.clock > 0) for (const station of [0,1] as const) {
      const mouth = mouths[station];
      if (!mouth || seeded.has(`metro/${station}`) || gap(mouth.street[0],observer) > 130) continue;
      let count=0;
      for(let i=0;i<2;i++){
        const id=`commuter/metro/${station}/${i}`;
        if(people.has(id) || addStreetPerson(id,mouth.street[0],0,
          {mode:'metro',stage:'seek',station,wake:3+i*7},observer,others)) count++;
      }
      if(count===2) seeded.add(`metro/${station}`);
    }
    // Seed a small population at public shelters. Far districts retain IDs and
    // travel state but never allocate further render rigs.
    for (const stop of stops) {
      const allocation=stopAllocations.get(stop.id);
      if ((!allocation && seededStops >= tripLimit) || seeded.has(stop.id) ||
        gap(point(stop.benchX,stop.benchZ),observer) > 110) continue;
      const demand=allocation??(seededStops<3?2:1);
      let count=0;
      const forward = (d: number,lateral = 0) => point(stop.benchX + Math.sin(stop.yaw)*d + Math.cos(stop.yaw)*lateral,
        stop.benchZ + Math.cos(stop.yaw)*d - Math.sin(stop.yaw)*lateral);
      for (let i=0;i<demand;i++) {
        const id = `commuter/stop/${stop.id}/${i}`;
        if(people.has(id) || addStreetPerson(id,forward(1.24,i*.69),stop.yaw,
          {mode:'bus',stage:'seek',stop,queue:`stop/${stop.id}`,ready:forward(1.24,i === 0 ? -.36 : 1.05)},observer,others)) count++;
      }
      if(count&&!allocation){ stopAllocations.set(stop.id,demand); seededStops++; }
      if(count===demand) seeded.add(stop.id);
    }
  }

  const spaceForPlayer = (passenger: PassengerPresentation): PersonSpace | undefined =>
    passenger.scene === 'bus' ? passenger.ambientBusSlot === undefined ? undefined : busSpace(passenger.ambientBusSlot)
      : passenger.scene === 'metro' ? trainSpace(passenger.state.metroOrigin ?? passenger.state.station)
      : passenger.scene === 'station' ? hallSpace(passenger.state.station) : 'street';
  const playerRun = (passenger:PassengerPresentation) => passenger.scene === 'metro'
    ? metroDepartureRun(passenger.state.clock,network.metro.headway,passenger.state.elapsed) : undefined;
  return {
    seed,
    step(dt: number, inputs: Inputs) {
      const player=inputs.passenger.scene==='street' ? inputs.observer : undefined;
      streetCrowd=player ? [player,...(inputs.streetCrowd??[])] : inputs.streetCrowd??[];
      const buses = inputs.buses.map((bus,slot) => {
        if (bus.currentStop !== undefined || !bus.open) return bus;
        const prior = legacyVisits.get(slot);
        const stop = prior && gap(prior.pose,bus.pose)<14 ? prior.stop : (prior?.stop ?? -1)+1;
        if (stop !== prior?.stop) legacyVisits.set(slot,{stop,pose:bus.pose});
        return { ...bus,currentStop:stop,visit:stop };
      });
      const alighting = new Set<number>();
      for (const {plan} of people.entries()) if (plan.mode==='bus' && plan.slot!==undefined &&
        (plan.stage==='ride' || plan.stage==='exit' || plan.stage==='away' && busyBusDoors.has(plan.slot))) {
        const next=buses[plan.slot];
        if (next?.open && next.currentStop!==undefined && next.currentStop!==plan.origin) alighting.add(plan.slot);
      }
      people.step(dt,{ ...inputs,buses,alighting });
    },
    frames:people.frames,
    streetCharacters() {
      return Array.from(people.entries()).flatMap(person => person.pose.space === 'street' && !person.seated &&
        person.action !== 'board' && person.action !== 'alight' && person.action !== 'leave'
        ? [{ ...person.pose, id: person.id, speed: person.speed }] : []);
    },
    setPlayerSeat(passenger: PassengerPresentation, pose?: Seat) {
      const space = spaceForPlayer(passenger);
      playerSeat = pose && space ? {space,pose,run:playerRun(passenger)} : undefined;
    },
    playerSeatTaken(passenger: PassengerPresentation, place: Seat) {
      const space = spaceForPlayer(passenger);
      return !!space && seatTaken(space,place,playerRun(passenger));
    },
    streetObstacles() {
      return Array.from(people.entries()).flatMap(person => person.pose.space === 'street' &&
        person.action !== 'board' && person.action !== 'leave'
        ? [{ x:person.pose.x,z:person.pose.z,radius:.25,pedestrian:true as const }] : []);
    },
    doorOccupancy: () => busyBusDoors,
    stats: () => ({ ...people.stats(),...counts,...resources.sizes(),doorHolds:busyBusDoors.size }),
    reset() {
      people.reset(); resources.clear(); playerSeat=undefined; seeded.clear(); stopAllocations.clear();
      busyBusDoors.clear(); legacyVisits.clear(); seededStops = populationRetry = 0; streetCrowd=[];
      Object.keys(counts).forEach(key => counts[key as keyof typeof counts] = 0);
    },
  };
}
