import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createStreetTraffic } from '../../packages/render/street-props';
import { urbanBus } from '../../packages/simulation/bus-driving';
import { createDrivingGround } from '../../packages/simulation/city-session';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { kalininaWestMerge, makeScheduledBusRoutes } from '../../packages/simulation/city-traffic';
import { createJunctionTraffic, trafficGates, vehicleFootprint, type DrivePose, type TrafficWait } from '../../packages/simulation/driving';
import { makeNetworkBusRoutes, type PublicTransitNetwork } from '../../packages/simulation/network-bus-routes';
import { mappedSignalSites } from '../../packages/simulation/network-traffic-signals';
import { createPedestrianContact } from '../../packages/simulation/pedestrian-contact';
import { projectingDistance } from '../../packages/simulation/route-projection';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { createScheduledBusTraffic } from '../../packages/simulation/scheduled-buses';
import { advanceWalkLink, confirmedCrossings, crossingClear, walkLine } from '../../packages/world/pedestrian-crossings';
import { auditCirculation } from './traffic-continuity';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import type { Way } from '../../packages/world/area';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { vazModelAt } from '../../packages/simulation/vaz-profiles';

const args = new Map(process.argv.slice(2).map(arg => {
  const split = arg.indexOf('=');
  return split === -1 ? [arg, 'true'] : [arg.slice(0, split), arg.slice(split + 1)];
}));
const seconds = Number(args.get('--seconds') ?? 480);
const seed = Number(args.get('--seed') ?? 0);
const native = args.has('--native');
const scenario = args.get('--scenario') ?? 'normal';
const allowed = ['--seconds', '--seed', '--native', '--scenario', '--output', '--site', '--assert-flow', '--assert-gosbank', '--network', '--trace'];
if (!Number.isSafeInteger(seconds) || seconds <= 0 || !Number.isSafeInteger(seed) || seed < 0 ||
  !['normal', 'dense', 'obstruction', 'west-merge-replay', 'south-fork-replay'].includes(scenario) ||
  [...args.keys()].some(key => !allowed.includes(key)) ||
  !['plaza', 'gosbank', 'city-hall', 'chapel', 'spawn', 'kalinina'].includes(args.get('--site') ?? 'plaza')) {
  throw new Error('Use --seconds=N --seed=N --scenario=normal|dense|obstruction|west-merge-replay|south-fork-replay --site=plaza|gosbank|city-hall|chapel|spawn|kalinina [--native] [--network] [--assert-flow] [--assert-gosbank] [--output=FILE] [--trace=FILE]');
}
const ringReplay = scenario === 'west-merge-replay' ? { car: 408, speed: 6, carX: -642, carZ: -3390,
  bus: 2265, busX: -621, busZ: -3393 }
  : scenario === 'south-fork-replay' ? { car: 7010, speed: 7, carX: -593, carZ: -3417,
    bus: 2230, busX: -597, busZ: -3418 } : undefined;
if (ringReplay && (!native || !args.has('--network') || args.get('--site') !== 'kalinina'))
  throw new Error('The ring replay requires --native --network --site=kalinina');
const dt = native ? 1 / 30 : 1 / 8;
const base = new URL('file:///siberian-kino/world/');
const worldRoot = 'apps/web/public/world/';
const fetchWorld: typeof fetch = async input =>
  new Response(readFileSync(worldRoot + new URL(String(input)).pathname.slice(base.pathname.length)));
const { world, streetMap } = await loadStreamedSquare(new URL('p2/manifest.json', base), { fetch: fetchWorld });
console.error(JSON.stringify({ loaded: true, roads: world.roads.length }));
const site = args.get('--site') ?? 'plaza';
if (args.has('--assert-gosbank') && (!native || site !== 'gosbank' || !args.has('--network') || seconds < 120))
  throw new Error('The Gosbank flow assertion requires --native --network --site=gosbank and at least 120 seconds');
const [spawnX, spawnZ] = world.spawn.position;
const center = site === 'kalinina' ? { x: -631, z: -3341, yaw: 0 } : site === 'spawn' ? { x: spawnX, z: spawnZ, yaw: 0 }
  : site === 'chapel' ? { x: 94, z: 212, yaw: 0 } : site === 'gosbank' ? { x: 24, z: -125, yaw: -Math.PI / 2 }
    : site === 'city-hall' ? { x: 48, z: 20, yaw: Math.PI / 2 }
    : { x: 4, z: -210, yaw: 0 };
const north = site === 'kalinina' ? JSON.parse(readFileSync(worldRoot + 'transit/north-corridor.json', 'utf8')) as
  { roads: Way[]; paths: Way[] } : undefined;
const region = north ? new RegionalWorld(JSON.parse(readFileSync(worldRoot + 'region/manifest.json', 'utf8')) as RegionalManifest,
  new URL('region/manifest.json', base), streetMap, fetchWorld) : undefined;
if (region) {
  streetMap.regional = region;
  region.update(center.x, center.z);
  await region.settled();
}
const ground = createDrivingGround(streetMap, []);
if (native) await initRigidPhysics();
const physics = native ? new CityRigidPhysics(streetMap, (x, z) => streetMap.legacyCovered(x, z), region, ground.surfaceAt) : undefined;
const blocked = (x: number, z: number, radius: number) => !streetMap.ambientDrivingOpen(x, z, radius);
const { seeds, parked } = createStreetTraffic(world, blocked);
let random = seed >>> 0;
const uniform = () => {
  random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
  return random / 2 ** 32;
};
if (seed) for (const car of seeds) car.distance = Math.max(0, Math.min(car.path.length, car.distance + 12 * (uniform() - .5)));
const catalog: PublicTransitNetwork | undefined = args.has('--network')
  ? JSON.parse(readFileSync('apps/web/public/world/transit/network.json', 'utf8')) : undefined;
const routes = makeScheduledBusRoutes(world.roads, world.playableCells,
  catalog?.stops.filter(stop => stop.kind === 'platform' && stop.modes.includes('bus')));
if (seed) for (const route of routes) route.initial = route.initial.map(distance =>
  Math.max(0, Math.min(route.path.length, distance + 24 * (uniform() - .5))));
if (scenario === 'dense') {
  for (const path of new Set(seeds.map(car => car.path))) {
    const stations = [0, ...seeds.filter(car => car.path === path).map(car => car.distance), path.length]
      .sort((a, b) => a - b);
    const gaps = stations.slice(1).map((d, i) => ({ size: d - stations[i], center: (d + stations[i]) / 2 }))
      .sort((a, b) => b.size - a.size);
    for (const { center } of gaps.slice(0, 2)) seeds.push({ path, distance: center, cruise: 11, model: vazModelAt(seeds.length) });
  }
  for (const route of routes) route.initial.push(route.path.length * (.42 + .11 * uniform()));
}
const paths = [...new Set(seeds.map(car => car.path))];
const extra = makeNetworkBusRoutes(catalog, world.roads, routes.map(route => route.relation ?? 0), mappedSignalSites(paths, world.paths),
  region ? (x, z) => region.covered(x, z, 0) ? region.localMap(x, z).roads : undefined : undefined,
  north?.roads, north?.paths);
const eligible = extra.filter(route => route.dispatch?.(center) !== undefined);
const dispatched = new Set<string>();
const movingLabels = new Set<string>();
const openDoors = new Set<number>();
const stopsServed = new Map<number, number>();
let peakExtra = 0;
// These stations are the upstream initial poses of the measured native
// cross-lock. The controllers, mapped paths and regional terrain are unchanged.
const replayBus = ringReplay ? eligible.find(route => route.relation === 18674224 &&
  Math.hypot(route.path.at(ringReplay.bus).x - ringReplay.busX, route.path.at(ringReplay.bus).z - ringReplay.busZ) < 9) : undefined;
const replayCar = ringReplay ? paths.find(path =>
  Math.hypot(path.at(ringReplay.car).x - ringReplay.carX, path.at(ringReplay.car).z - ringReplay.carZ) < 5) : undefined;
if (ringReplay && (!replayCar || !replayBus)) throw new Error('Ring witness no longer matches the published paths');
const carRoster = replayCar && ringReplay ? [{ path: replayCar, distance: ringReplay.car, speed: ringReplay.speed, cruise: 12 }] : seeds;
const cars = createJunctionTraffic(carRoster, ringReplay ? [] : parked, blocked, physics);
const fleet = replayBus && ringReplay ? [{ ...replayBus, initial: [ringReplay.bus], dispatch: undefined, stations: [], berths: [] }]
  : [...routes, ...extra];
const busSlots = fleet.flatMap(route => route.initial.map(() => route));
const buses = createScheduledBusTraffic(fleet, blocked, physics);
const busContacts: { slots: number[]; first: number; last: number; depth: number; poses: DrivePose[] }[] = [];
const currentContacts = new Map<string, (typeof busContacts)[number]>();
function bodyOverlap(a: DrivePose, b: DrivePose) {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.hypot(dx, dz) >= Math.hypot(urbanBus.length, urbanBus.width)) return 0;
  const separation = (axis: number) => {
    const reach = (pose: DrivePose) => (urbanBus.length * Math.abs(Math.cos(axis - pose.yaw)) +
      urbanBus.width * Math.abs(Math.sin(axis - pose.yaw))) / 2;
    return reach(a) + reach(b) - Math.abs(dx * Math.sin(axis) + dz * Math.cos(axis));
  };
  return Math.min(separation(a.yaw), separation(a.yaw + Math.PI / 2),
    separation(b.yaw), separation(b.yaw + Math.PI / 2));
}
function observeBusContacts(time: number) {
  const active = buses.frames().flatMap((bus, slot) => bus.active && Math.hypot(bus.pose.x - center.x, bus.pose.z - center.z) < 100
    ? [{ slot, pose: bus.pose }] : []);
  const touching = new Set<string>();
  for (const [index, a] of active.entries()) for (const b of active.slice(index + 1)) {
    const depth = bodyOverlap(a.pose, b.pose);
    // The shells have rounded corners and a little native solver slop.
    if (depth < .18) continue;
    const key = `${a.slot}/${b.slot}`;
    touching.add(key);
    const previous = currentContacts.get(key);
    if (previous) {
      previous.last = time;
      if (depth <= previous.depth) continue;
      Object.assign(previous, { depth, poses: [a.pose, b.pose] });
    } else {
      const contact = { slots: [a.slot, b.slot], first: time, last: time, depth, poses: [a.pose, b.pose] };
      currentContacts.set(key, contact);
      busContacts.push(contact);
    }
  }
  for (const key of currentContacts.keys()) if (!touching.has(key)) currentContacts.delete(key);
}
const observations = new Map<string, { pose: DrivePose; anchor: number; since: number; distance: number; inactive: number;
  active: boolean; wait?: TrafficWait; routeDistance: number; speed: number }>();
const localBusTravel = new Map<string, number>();
const localCarSlots = new Set<number>();
let movingCarSeconds = 0, peakMovingCars = 0;
const pendingCycles = new Map<string, { since: number; last: number }>();
const cycles: { members: string[]; since: number; until: number }[] = [];
// Kalinina verification covers the ring and its approaches. The authored
// traffic portals can lie inside the independently loaded regional terrain.
const focusRadius = 150;
const circulationTransitions: (ReturnType<typeof auditCirculation> & { time: number; id: string; scheduledDispatch: boolean })[] = [];
const violations: { time: number; id: string; type: string }[] = [];
const release = { time: 90, blocking: new Set<string>(), cleared: new Set<string>() };
const obstructionId = 'player';
const events: { time: number; id: string; secondsStopped: number; x: number; z: number;
  routeDistance: number; speed: number; wait?: TrafficWait }[] = [];
const replayProgress = { car: 0, bus: 0 };
const trace = args.get('--trace');
if (trace) writeFileSync(trace, '');
const obstructionApproaches = paths.flatMap(path => (site === 'kalinina' ? trafficGates(path) : path.crossings)
  .map(crossing => ({ path, crossing })));
const obstructionApproach = obstructionApproaches
  .filter(({ crossing }) => site === 'kalinina' ? crossing.junction === kalininaWestMerge : crossing.phase === 1)
  .sort((a, b) => Math.hypot(a.path.at(a.crossing.distance).x - center.x, a.path.at(a.crossing.distance).z - center.z) -
    Math.hypot(b.path.at(b.crossing.distance).x - center.x, b.path.at(b.crossing.distance).z - center.z))[0];
const obstructionStart = obstructionApproach.crossing.distance + 7;
const obstructionPose = obstructionApproach.path.at(obstructionStart);
let obstructionStation = obstructionStart;
const isObstruction = scenario === 'obstruction';
const walkers = confirmedCrossings(world).map(({ path, phase }) => {
  const line = walkLine(path.points), contact = createPedestrianContact();
  const [x, z] = line.at(0).point;
  const walker = { line, id: path.id, phase, distance: 0, direction: 1, legs: 0, contact };
  contact.reset({ x, z });
  Object.defineProperty(contact.obstacle, 'crossing', { get() {
    if (walker.distance === 0 || walker.distance === line.length) return undefined;
    const [x, z] = line.at(walker.distance).point;
    return Math.hypot(contact.position.x - x, contact.position.z - z) < .85 ? path.id : undefined;
  } });
  return walker;
});
function observe({ id, wait, distance: routeDistance, speed }: ReturnType<typeof cars.inspect>[number], pose: DrivePose, active: boolean, elapsed: number) {
  const last = observations.get(id);
  const step = last ? Math.hypot(last.pose.x - pose.x, last.pose.z - pose.z) : 0;
  if (site === 'gosbank' && active && last?.active && id.startsWith('scheduled/') &&
      Math.hypot(pose.x - center.x, pose.z - center.z) < 94 && Math.hypot(last.pose.x - center.x, last.pose.z - center.z) < 94)
    localBusTravel.set(id, (localBusTravel.get(id) ?? 0) + step);
  const advanced = !last || !active || !last.active || routeDistance - last.anchor > 1;
  const route = id.startsWith('scheduled/') ? busSlots[Number(id.slice('scheduled/'.length))] : undefined;
  if (route?.dispatch && active) dispatched.add(id);
  if (last && last.active !== active) {
    const ambientSlot = id.startsWith('ambient/') ? Number(id.slice('ambient/'.length)) : -1;
    const path = carRoster[ambientSlot]?.path;
    const event = auditCirculation(last, { active, pose, routeDistance }, path, streetMap, center, focusRadius);
    circulationTransitions.push({ time: elapsed, id, scheduledDispatch: Boolean(route?.dispatch), ...event });
    if (!route?.dispatch && event.violation) violations.push({ time: elapsed, id, type: event.violation });
  }
  if (last?.active && active && step > 17)
    violations.push({ time: elapsed, id, type: 'discontinuous motion' });
  if (isObstruction && elapsed <= release.time && wait?.blocker === obstructionId)
    release.blocking.add(id);
  if (isObstruction && elapsed > release.time && release.blocking.has(id) &&
      Math.hypot(pose.x - center.x, pose.z - center.z) > 49 && active && advanced) release.cleared.add(id);
  const since = advanced ? elapsed : last.since;
  const distance = (last?.distance ?? 0) + (last?.active && active ? step : 0);
  const inactive = (last?.inactive ?? 0) + (last?.active && !active ? 1 : 0);
  if (active && wait?.reason !== 'terminal' && !advanced && elapsed - since >= 32 && (elapsed - since) % 16 === 0)
    events.push({ time: elapsed, id, secondsStopped: elapsed - since, x: pose.x, z: pose.z, routeDistance, speed, wait });
  observations.set(id, { pose, active, since, distance, inactive, wait, routeDistance, speed,
    anchor: advanced ? routeDistance : last!.anchor });
}
function waitGraph(elapsed: number) {
  const stopped = new Map([...observations].filter(([, state]) => state.active && elapsed - state.since >= 4));
  const found = new Set<string>();
  for (const origin of stopped.keys()) {
    const chain: string[] = [];
    let id: string | undefined = origin;
    while (id && stopped.has(id) && !chain.includes(id)) {
      chain.push(id);
      id = stopped.get(id)?.wait?.blocker;
    }
    if (!id || !chain.includes(id)) continue;
    const members = chain.slice(chain.indexOf(id)).sort();
    const key = members.join(',');
    found.add(key);
    const known = pendingCycles.get(key);
    pendingCycles.set(key, { since: known?.since ?? elapsed, last: elapsed });
  }
  for (const [key, { since, last }] of pendingCycles) {
    if (found.has(key)) continue;
    if (last - since >= 12) cycles.push({ members: key.split(','), since, until: last });
    pendingCycles.delete(key);
  }
}

for (let tick = 0; tick < seconds / dt; tick++) {
  const time = tick * dt;
  physics?.begin(center);
  const external = walkers.map(walker => walker.contact.obstacle);
  if (isObstruction) {
    const move = time >= release.time;
    const actual = physics?.frame(obstructionId);
    if (actual) obstructionStation = projectingDistance(obstructionApproach.path, obstructionStation, actual.position);
    else if (move && !physics) obstructionStation = Math.min(obstructionApproach.path.length, obstructionStation + dt * 7);
    if (move) {
      const goal = obstructionApproach.path.at(Math.min(obstructionApproach.path.length, obstructionStation + 9));
      physics?.guide(obstructionId, { ...obstructionPose, speed: 0 }, { ...goal, speed: 7 });
    } else {
      physics?.drive(obstructionId, { ...obstructionPose, speed: 0 }, { throttle: 0, steer: 0, brake: 1 });
    }
    const pose = actual ? { ...actual.position, yaw: actual.yaw } : obstructionApproach.path.at(obstructionStation);
    external.push(...vehicleFootprint(pose).map(disc => ({ ...disc, trafficId: obstructionId })));
  }
  const obstruction = external.filter(disc => !disc.pedestrian);
  cars.step(dt, [...external, ...buses.obstacles()]);
  const carObstacles = cars.obstacles();
  buses.step(dt, [...external, ...carObstacles], center, cars.isGreen);
  const obstacles = [...obstruction, ...carObstacles, ...buses.obstacles()];
  for (const walker of walkers) {
    const { line, contact } = walker;
    const [x, z] = line.at(walker.distance).point;
    const onRoute = Math.hypot(contact.position.x - x, contact.position.z - z) < .045;
    const next = onRoute && !contact.fall() ? advanceWalkLink(line, walker.distance, walker.direction * 1.55 * dt,
      cars.isWalkGreen(walker.phase, line.length / 1.55) && crossingClear(line, walker.distance, obstacles)) : walker.distance;
    const [tx, tz] = line.at(next).point;
    contact.advance(dt, { x: tx, z: tz }, onRoute ? 1.55 : 1.8, obstacles,
      (x, z) => streetMap.open(x, z, contact.obstacle.radius));
    if (next === walker.distance || Math.hypot(contact.position.x - tx, contact.position.z - tz) > 1e-5) continue;
    walker.distance = next;
    if (next === 0 || next === line.length) {
      walker.direction *= -1;
      walker.legs++;
    }
  }
  physics?.step(dt);
  cars.syncPhysical();
  buses.syncPhysical();
  if (site === 'gosbank' || site === 'city-hall') observeBusContacts(time + dt);
  if ((tick + 1) % Math.round(1 / dt) !== 0) continue;
  const elapsed = Math.round(time + dt);
  const carStatuses = cars.inspect(), busStatuses = buses.inspect();
  if (ringReplay) {
    replayProgress.car = Math.max(replayProgress.car, carStatuses[0].distance);
    replayProgress.bus = Math.max(replayProgress.bus, busStatuses[0].distance);
  }
  let movingCars = 0;
  cars.states().forEach((state, index) => {
    if (state.active && state.speed > 1 && Math.hypot(state.x - center.x, state.z - center.z) < 150) {
      localCarSlots.add(index);
      movingCars++;
    }
    observe(carStatuses[index], state, state.active, elapsed);
  });
  movingCarSeconds += movingCars;
  peakMovingCars = Math.max(peakMovingCars, movingCars);
  const busFrames = buses.frames();
  peakExtra = Math.max(peakExtra, busFrames.filter((state, index) => state.active && busSlots[index].dispatch).length);
  busFrames.forEach((state, index) => {
    if (busSlots[index].dispatch && state.active && state.speed > .8 &&
        Math.hypot(state.pose.x - center.x, state.pose.z - center.z) < 300) movingLabels.add(state.routeNumber);
    if (state.open && !openDoors.has(index)) {
      stopsServed.set(index, (stopsServed.get(index) ?? 0) + 1);
      openDoors.add(index);
    } else if (!state.open) openDoors.delete(index);
    if (busSlots[index].dispatch && !state.active && !observations.has(busStatuses[index].id)) return;
    observe(busStatuses[index], state.pose, state.active, elapsed);
  });
  waitGraph(elapsed);
  if (trace) appendFileSync(trace, JSON.stringify({ time: elapsed, vehicles: [...observations].map(([id, state]) => ({
    id, active: state.active, x: state.pose.x, z: state.pose.z, yaw: state.pose.yaw, station: state.routeDistance,
    speed: state.speed, secondsStopped: elapsed - state.since, wait: state.wait,
  })) }) + '\n');
  if (elapsed % 30 === 0) console.error(JSON.stringify({ elapsed, events: events.length }));
}
for (const [key, { since, last }] of pendingCycles)
  if (last - since >= 12) cycles.push({ members: key.split(','), since, until: last });
const gridlock = [...observations].flatMap(([id, state]) => state.active && state.wait?.reason !== 'terminal' && seconds - state.since >= 64
  ? [{ id, secondsStopped: seconds - state.since, pose: state.pose, wait: state.wait }]
  : []);
const gosbank = site === 'gosbank' ? {
  busTravel: Object.fromEntries(localBusTravel),
  longWaits: events.filter(event => event.secondsStopped >= 64 && Math.hypot(event.x - center.x, event.z - center.z) < 118),
  overlap: busContacts.filter(contact => contact.depth > .45 || contact.last - contact.first > .5),
} : undefined;
const result = { scenario, site, center, seed, native, seconds, busContacts, gosbank,
  replayProgress: ringReplay ? replayProgress : undefined, fleet: { cars: carRoster.length, parked: parked.length,
  carModels: [0, 1, 2].map(model => carRoster.filter(car => car.model === model).length),
  localCarTraffic: { radius: 150, peakMovingCars, meanMovingCars: movingCarSeconds / seconds, uniqueMovingCars: localCarSlots.size,
    uniqueMovingModels: [0, 1, 2].map(model => [...localCarSlots].filter(slot => carRoster[slot].model === model).length) },
  baseBuses: ringReplay ? 1 : routes.reduce((sum, route) => sum + route.initial.length, 0),
  stopsServed: Object.fromEntries(stopsServed),
  network: catalog ? { sections: extra.length, signalSections: extra.filter(route => route.path.crossings.length).length,
    eligible: eligible.map(route => ({ route: route.routeNumber, relation: route.relation, signalGates: route.path.crossings.length,
      terminal: route.path.at(route.path.length) })),
    dispatched: dispatched.size, peakExtra, movingLabels: [...movingLabels].sort() } : undefined,
}, paths: paths.map(path => trafficGates(path).map(crossing => ({
  ...crossing, pose: path.at(crossing.distance),
}))), buses: routes.map(route => ({ route: route.routeNumber, junctions: route.path.crossings.map(c => ({ ...c, pose: route.path.at(c.distance) })), stations: route.stations.map(distance => route.path.at(distance)) })),
  crosswalks: walkers.map(walker => ({ id: walker.id, legs: walker.legs, pose: walker.contact.position })), physics: physics?.report(), vehicles: Object.fromEntries(observations), events, cycles, gridlock, violations,
  circulation: { focusRadius, transitions: circulationTransitions,
    coveredAuthoredPortals: circulationTransitions.filter(event => event.authoredPortal && event.regionalCovered).length },
  release: isObstruction ? { time: release.time, blocking: [...release.blocking], cleared: [...release.cleared] } : undefined };
const output = args.get('--output');
if (output) writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
else console.log(JSON.stringify(result));
const replayCleared = !ringReplay ||
  (replayProgress.car >= ringReplay.car + 80 && replayProgress.bus >= ringReplay.bus + 75);
if (args.has('--assert-flow') && (!replayCleared || cycles.length || gridlock.length || violations.length ||
  (catalog && !ringReplay && !dispatched.size) ||
  (isObstruction && (!release.blocking.size || release.cleared.size !== release.blocking.size)))) {
  console.error(JSON.stringify({ gridlock: gridlock.length, cycles: cycles.length, violations: violations.length,
    blocked: release.blocking.size, cleared: release.cleared.size }));
  process.exitCode = 1;
}
if (args.has('--assert-gosbank') && gosbank && (gosbank.longWaits.length || gosbank.overlap.length || violations.length ||
    [...localBusTravel.values()].filter(distance => distance >= 25).length < 3)) {
  console.error(JSON.stringify({ gosbank, violations }));
  process.exitCode = 1;
}
