import assert from "node:assert/strict";
import { plazaEntranceWalk } from "../../packages/world/metro-entrances";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AnimationClip, Box3, Group, Raycaster, SkinnedMesh, Texture, Vector3 } from "three";
import { makePlazaPaving, plazaPavingId } from "../../packages/render/plaza-paving";
import { parkPlanting } from "../../packages/render/park-canopy";
import { readSurvey } from "../../packages/world/survey";
import type { TextureLoader } from "three";
import { makeSquarePerimeter } from "../../packages/render/square-perimeter";
import { leninaStreet } from "../../packages/render/lenina-street";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createMatureLocomotion, decodeMatureLocomotion } from "../../packages/render/mature-locomotion";
import { fitSolesToTerrain, soleSamples } from "../../packages/render/sole-support";
import { makeMonument } from "../../packages/render/landmarks";
import { JUMP_DURATION, jumpHeight, RUN_SPEED, SPRINT_DURATION, SPRINT_RECOVERY, SPRINT_SPEED, spawnWalker, step,
  walkerFeetHeight, walkerFlightTime, WALK_SPEED, type Motion, type Walker } from "../../packages/simulation/walk";
import { createSnapshot, exportSave, parseSave } from "../../packages/simulation/save";
import { AtlasViewport, RegionalAtlas, easeMinimapScale, paintMinimap } from "../../apps/web/src/atlas";
import { TransitMapLayer } from "../../apps/web/src/transit-map";
import { paintStreetLabels, streetAnchors } from "../../apps/web/src/map-street-labels";
import { OblastStream, type OblastCatalog } from "../../packages/world/oblast-stream";
import { RegionalWorld, type RegionalManifest } from "../../packages/world/regional-world";
import { leninSquare, StreetLabel } from "../../apps/web/src/driving-street";
import { createCitySession, type DrivingRoad } from "../../packages/simulation/city-session";
import { createJunctionTraffic } from "../../packages/simulation/driving";
import { urbanBus } from "../../packages/simulation/bus-driving";
import { createScheduledBusTraffic } from "../../packages/simulation/scheduled-buses";
import { fromTrafficLocal, starterDeck, toTrafficLocal, trafficBodyTop, trafficDeck } from "../../packages/simulation/traffic-car-body";
import { createTrafficRiding, unstableTrafficRide, walkerMeetsCarBody } from "../../packages/simulation/traffic-riding";
import type { PassengerNetwork } from "../../packages/simulation/passenger";
import { loadStreamedSquare } from "../../packages/world/streamed-square";
import { goal, insideSurface, OPERA_ID, segmentDistance, StreetMap, type Point, type Square } from "../../packages/world/area";
import { landmarkLocal, landmarkWorld, memorialPlacement, operaDoorWallX, operaPlacement } from "../../packages/world/street-levels";

const world = JSON.parse(readFileSync("apps/web/public/world/lenin-square.json", "utf8")) as Square;
const map = new StreetMap(world);
const dt = 1 / 60;
const walking = { turn: 0, run: false };
const still = { ...walking, side: 0, forward: 0 };
const opera = world.buildings.find((building) => building.id === OPERA_ID);
assert.ok(opera, "the theatre footprint is published");

// These are the waypoints recorded in data/derived/README.md.
const metro: Point[] = [...plazaEntranceWalk.slice(1), [57.99, -204.89], goal(world, "metro")];
const novat: Point[] = [
  ...metro.slice(0, -1),
  [83.05, -168.87], [87.01, -152.43], [96.76, -130.02], [119.43, -133.67],
  [169.15, -141.69], [173.89, -142.45], [183.38, -143.98], goal(world, "novat"),
];

function distance(actor: Walker, [x, z]: Point): number {
  return Math.hypot(actor.x - x, actor.z - z);
}

function motionTowards(actor: Walker, [x, z]: Point): Motion {
  const dx = x - actor.x;
  const dz = z - actor.z;
  const length = Math.hypot(dx, dz);
  const sin = Math.sin(actor.cameraYaw);
  const cos = Math.cos(actor.cameraYaw);
  return { ...walking, forward: (dx * sin + dz * cos) / length, side: (-dx * cos + dz * sin) / length };
}

function advance(actor: Walker, input: Motion): number {
  const { x, z, tick } = actor;
  const speed = step(actor, input, map, dt);
  const moved = Math.hypot(actor.x - x, actor.z - z);
  assert.equal(actor.tick, tick + 1);
  assert.ok(map.walkingOpen(actor.x, actor.z, walkerFeetHeight(actor, map.elevation(actor.x, actor.z))), "walk remained at a traversable point");
  assert.ok(moved <= (input.run ? RUN_SPEED : WALK_SPEED) * dt + 1e-12, "no movement jump");
  assert.equal(speed, moved / dt);
  return moved;
}

function follow(actor: Walker, points: Point[]): number {
  let travelled = 0;
  for (const point of points) {
    const limit = Math.ceil((distance(actor, point) + 1) / (WALK_SPEED * dt));
    let ticks = 0;
    while (distance(actor, point) > 0.04 && ticks++ < limit) {
      travelled += advance(actor, motionTowards(actor, point));
    }
    assert.ok(
      distance(actor, point) <= 0.04,
      `failed to reach ${point}; stopped at ${actor.x.toFixed(3)}, ${actor.z.toFixed(3)}`,
    );
  }
  return travelled;
}

test("20 fresh spawns begin at the published point on unobstructed paving", () => {
  const original = spawnWalker(map);
  for (let n = 0; n < 20; n++) {
    const actor = spawnWalker(map);
    assert.deepEqual(actor, original);
    assert.deepEqual([actor.x, actor.z], world.spawn.position);
    assert.equal(map.ground(actor.x, actor.z), "paving");
    assert.ok(map.open(actor.x, actor.z));
    assert.equal(advance(actor, { ...walking, side: 0, forward: 0 }), 0);
    assert.ok(advance(actor, { ...walking, side: 0, forward: 1 }) > 0);
  }
});

for (const [name, checkpoints, documentedLength] of [
  ["metro entrance 2", metro, 89.06],
  ["NOVAT approach", novat, 270.89],
  ["monument approach", [goal(world, "monument")], 14.09],
] as const) {
  test(`reaches ${name} at normal walking speed along the documented route`, (context) => {
    const actor = spawnWalker(map);
    const travelled = follow(actor, [...checkpoints]);
    assert.ok(Math.abs(travelled - documentedLength) < .15, `walked ${travelled.toFixed(2)} m`);
    context.diagnostic(`${travelled.toFixed(2)} m in ${actor.tick} ticks`);
  });
}

test("accelerates promptly on paving and comes to a controlled stop", () => {
  const actor = spawnWalker(map);
  const input = motionTowards(actor, metro[0]);
  let previous = 0;
  for (let n = 0; n < 300; n++) {
    const moved = advance(actor, input);
    assert.ok(moved + 1e-12 >= previous);
    if (n > 6) assert.ok(Math.abs(moved - WALK_SPEED * dt) < 1e-12);
    assert.equal(map.ground(actor.x, actor.z), "paving");
    previous = moved;
  }
  assert.ok(distance(actor, world.spawn.position) > 7.5);
  assert.ok(distance(actor, world.spawn.position) < 7.6);
  assert.ok(advance(actor, still) > 0);
  for (let n = 0; n < 5; n++) advance(actor, still);
  assert.equal(advance(actor, still), 0);
});

test("climbs the NOVAT steps, stops at the entrance wall and permits walking around the outer wing", () => {
  const actor = spawnWalker(map);
  follow(actor, novat);
  const wall = landmarkWorld(operaPlacement, operaDoorWallX + 0.4, 1.1);
  assert.ok(insideSurface(wall[0], wall[1], opera));
  follow(actor, [landmarkWorld(operaPlacement, -90, 1.1)]);
  const input = motionTowards(actor, wall);
  for (let n = 0; n < 480; n++) advance(actor, input);
  const local = landmarkLocal(operaPlacement, actor.x, actor.z);
  assert.ok(local.x > operaDoorWallX - 0.32 && local.x < operaDoorWallX - 0.28);
  assert.equal(map.elevation(actor.x, actor.z), 0.98);
  assert.equal(advance(actor, input), 0);
  follow(actor, [[196, -139], [193, -173], [211, -174], [222, -171]]);
  assert.ok(actor.z < -170, "continued around the wing");
});

test("walks onto the lower granite tiers and stops at a statue pedestal", () => {
  const actor = spawnWalker(map);
  // Local plan measurements for the granite dais, in east and south coordinates.
  const around = (u: number, v: number) => landmarkWorld(memorialPlacement, u, v);
  follow(actor, [goal(world, "monument"), around(-7, 0)]);
  const center = around(0, 0);
  assert.ok(!map.open(...center));
  const input = motionTowards(actor, center);
  for (let n = 0; n < 300; n++) advance(actor, input);
  assert.equal(map.elevation(actor.x, actor.z), 0.63, "the lower tiers support the actor");
  assert.ok(distance(actor, center) > 3.19, "did not cross the statue pedestal");
  assert.ok(advance(actor, input) < 1e-9);
  follow(actor, [around(-7, 0), around(-7, -23), around(7, -23), around(7, 0)]);
  assert.ok(actor.x > center[0], "reached the far side without stepping onto the dais");
});

test("30 and 60 Hz frames feed identical 60 Hz simulation ticks and state", () => {
  const end = (fps: number) => {
    const actor = spawnWalker(map);
    let accumulator = 0;
    let lastFrame = 100;
    // An elapsed interval not exactly on a tick boundary avoids judging wall-clock
    // floating-point rounding as a difference in the gameplay step.
    for (let n = 1; n <= fps * 6; n++) {
      const time = 100 + (n * 1000) / fps + (n === fps * 6 ? 3 : 0);
      const elapsed = Math.min(.10, (time - lastFrame) / 1000);
      lastFrame = time;
      accumulator += elapsed;
      while (accumulator >= dt) {
        const input = {
          turn: actor.tick < 60 ? .25 : 0,
          forward: 1,
          side: actor.tick > 165 ? -.375 : 0,
          run: actor.tick >= 220,
        };
        advance(actor, input);
        accumulator -= dt;
      }
    }
    return actor;
  };
  const low = end(30);
  const high = end(60);
  assert.equal(low.tick, 360);
  assert.deepEqual(low, high);
});

test("sprint reaches a faster gait, tapers by 15 seconds and recovers for 10 seconds", () => {
  const track = { open: () => true };
  const actor = spawnWalker(map);
  const moving = { ...motionTowards(actor, metro[0]), run: true };
  assert.ok(step(actor, moving, track, dt) < WALK_SPEED);
  for (let tick = 1; tick < 30; tick++) step(actor, moving, track, dt);
  assert.ok(Math.abs(step(actor, moving, track, dt) - RUN_SPEED) < 1e-9);

  const accelerating = step(actor, { ...moving, sprint: true }, track, dt);
  assert.ok(accelerating > RUN_SPEED && accelerating < SPRINT_SPEED);
  for (let tick = 1; tick < SPRINT_DURATION / dt - 1; tick++) {
    const speed = step(actor, moving, track, dt);
    if (tick === 60) assert.ok(Math.abs(speed - SPRINT_SPEED) < 1e-9);
  }
  assert.ok(actor.sprintRemaining > 0);
  assert.ok(Math.abs(step(actor, moving, track, dt) - RUN_SPEED) < 1e-9);
  assert.equal(actor.sprintRemaining, 0);
  assert.equal(actor.sprintRecovery, SPRINT_RECOVERY);
  assert.ok(Math.abs(step(actor, { ...moving, sprint: true }, track, dt) - RUN_SPEED) < 1e-9);
  for (let tick = 1; tick < SPRINT_RECOVERY / dt; tick++) step(actor, moving, track, dt);
  assert.equal(actor.sprintRecovery, 0);
  assert.ok(step(actor, { ...moving, sprint: true }, track, dt) > RUN_SPEED);
});

test("jump rises, peaks and lands once, and a save restores the exact airborne sprint state", () => {
  const actor = spawnWalker(map);
  actor.cameraDistance = 8;
  const moving = { ...motionTowards(actor, metro[0]), run: true };
  for (let tick = 0; tick < 60; tick++) step(actor, { ...moving, sprint: tick === 0 }, map, dt);
  const launchX = actor.x, launchZ = actor.z;
  step(actor, { ...still, jump: true }, map, dt);
  assert.ok(jumpHeight(actor) > 0);
  const heights = [jumpHeight(actor)];
  for (let tick = 1; tick < 21; tick++) {
    step(actor, { ...still, jump: tick === 5 }, map, dt);
    heights.push(jumpHeight(actor));
  }
  assert.ok(heights.every((height, index) => index === 0 || height > heights[index - 1]));
  assert.ok(jumpHeight(actor) > 0.63);
  assert.ok(Math.hypot(actor.x - launchX, actor.z - launchZ) > 2, "jump carries sprint momentum after input release");
  const snapshot = createSnapshot({ ...actor, locale: "ru", worldRelease: "p1-test-world" });
  const loaded = parseSave(exportSave(snapshot));
  assert.deepEqual(loaded, snapshot);
  const { format, schemaVersion, rulesVersion, savedAt, locale, worldRelease, driving, passenger, ...restored } = loaded;
  assert.deepEqual(restored, actor);
  let previousHeight = jumpHeight(actor);
  for (let tick = 21; tick < 50; tick++) {
    step(actor, still, map, dt);
    step(restored, still, map, dt);
    assert.deepEqual(restored, actor);
    if (tick > 22) assert.ok(jumpHeight(actor) <= previousHeight);
    previousHeight = jumpHeight(actor);
  }
  assert.equal(actor.jumpElapsed, 0);
  assert.equal(jumpHeight(actor), 0);
});

test("an airborne sprint cannot cross the NOVAT wall behind the steps", () => {
  const actor = spawnWalker(map);
  follow(actor, novat);
  follow(actor, [landmarkWorld(operaPlacement, -90, 1.1)]);
  const towardsWall = motionTowards(actor, landmarkWorld(operaPlacement, operaDoorWallX + 0.4, 1.1));
  for (let tick = 0; tick < 480; tick++) advance(actor, towardsWall);
  const x = actor.x;
  for (let tick = 0; tick < 50; tick++) {
    step(actor, { ...towardsWall, sprint: tick === 0, jump: tick === 0 }, map, dt);
    assert.ok(map.walkingOpen(actor.x, actor.z, walkerFeetHeight(actor, map.elevation(actor.x, actor.z))));
    assert.ok(landmarkLocal(operaPlacement, actor.x, actor.z).x < operaDoorWallX);
  }
  assert.ok(actor.x >= x && actor.x - x < 0.005, "the jump can only close the last few millimetres to the wall");
  assert.ok(!map.walkingOpen(actor.x + 0.01, actor.z, 2), "the wall still blocks the capsule immediately ahead");
});

test("three cold-start approaches land on the actual parked starter bonnet and its save restores the deck", async () => {
  const { starterCar } = JSON.parse(readFileSync("apps/web/public/world/p2/manifest.json", "utf8"));
  const network = JSON.parse(readFileSync("apps/web/public/world/p3/transit.json", "utf8")) as PassengerNetwork;
  const district = { world, streetMap: map, update: () => ({ center: "c0_-1" }) } as Parameters<typeof createCitySession>[0];
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const controls = { throttle: 0, steer: 0, brake: 0 };
  const bytes = readFileSync("apps/web/public/scenery/cars/vaz-2101.glb");
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  const panel = scene.getObjectByName("paint0")!;
  for (const [launch, aim, run] of [
    [[0, 3.17], [0, 1.65], true],
    [[1.42, 1.49], [0, 1.49], false],
    [[-1.74, 2.45], [0, 1.65], true],
  ] as const) {
    const actor = spawnWalker(map);
    const city = createCitySession(district, map, network, starterCar, []);
    const car = city.starterDriving();
    const tick = (input: Motion) => city.tick(actor, input, controls, dt, traffic);
    const [start, destination] = [fromTrafficLocal(car, ...launch), fromTrafficLocal(car, ...aim)];
    const directionX = start.x - destination.x, directionZ = start.z - destination.z;
    const distance = Math.hypot(directionX, directionZ);
    const point: Point = [destination.x, destination.z];
    for (const target of [...plazaEntranceWalk.slice(1), [start.x + directionX * 1.42 / distance, start.z + directionZ * 1.42 / distance]] as Point[]) {
      for (let i = 0; i < 3500 && Math.hypot(actor.x - target[0], actor.z - target[1]) > 0.045; i++)
        tick({ ...motionTowards(actor, target), run: true });
      assert.ok(Math.hypot(actor.x - target[0], actor.z - target[1]) <= 0.045, "reachable on foot from spawn");
    }
    for (let i = 0; i < 40; i++) tick(still);
    const beforeLaunch = () => (actor.x - start.x) * directionX + (actor.z - start.z) * directionZ > 0;
    for (let i = 0; i < 150 && beforeLaunch(); i++) tick({ ...motionTowards(actor, point), run });
    assert.ok(!beforeLaunch() && !city.starterDriving().occupied && !actor.vehicleRide);
    const input = { ...motionTowards(actor, point), run };
    const pace = Math.hypot(actor.velocityX, actor.velocityZ);
    assert.ok(Math.abs(pace - (run ? RUN_SPEED : WALK_SPEED)) < 1e-6);
    for (let i = 0; i < 60 && !actor.vehicleRide; i++) tick({ ...input, jump: i === 0 });
    assert.equal(actor.vehicleRide?.deck, "bonnet", JSON.stringify({ launch, local: toTrafficLocal(car, actor.x, actor.z) }));
    assert.equal(actor.vehicleRide?.vehicleId, starterCar.id);
    const deck = starterDeck(city.activity(actor).car, actor.x, actor.z);
    assert.ok(Math.abs(actor.vehicleRide!.height - deck!.height) < 1e-9);
    const state = city.activity(actor).car;
    panel.position.set(state.x, state.telemetry.groundHeight + state.telemetry.bodyHeave, state.z);
    panel.rotation.set(state.telemetry.bodyPitch, state.yaw, state.telemetry.bodyRoll, "YXZ");
    panel.updateMatrixWorld(true);
    const ray = new Raycaster(new Vector3(actor.x, 2, actor.z), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(panel, true)[0];
    assert.ok(hit && Math.abs(hit.point.y - deck!.height) < 0.018, "the sole stands on the rendered panel");
    for (let i = 0; i < 24; i++) tick(still);
    assert.ok(Math.abs(actor.vehicleRide!.height - deck!.height) < 1e-9);
    const saved = parseSave(exportSave(createSnapshot({ ...actor, locale: "ru", worldRelease: "p1-test-world",
      driving: city.starterDriving(), passenger: city.passenger() })));
    assert.equal(saved.vehicleDeck, "bonnet");
    assert.equal(saved.jumpElapsed, 0);
    const restarted = createCitySession(district, map, network, starterCar, []);
    const prepared = restarted.prepare(saved);
    assert.ok(prepared);
    const restored = { ...spawnWalker(map), ...saved };
    restarted.restore(prepared, restored, traffic);
    assert.ok(Math.abs(walkerFeetHeight(restored, map.elevation(restored.x, restored.z)) - deck!.height) < 1e-9);
    assert.equal(restarted.interact(restored, traffic), "none", "E does not enter through the hood");
    if (launch[0] !== 0) continue;
    const center = fromTrafficLocal(car, 0, 0);
    const roof = { ...motionTowards(actor, [center.x, center.z]), run: true };
    tick({ ...roof, jump: true });
    assert.equal(actor.flightBase, deck?.height);
    for (let i = 0; i < 60 && !actor.vehicleRide; i++) tick(roof);
    assert.equal(actor.vehicleRide?.deck, "roof");
    ray.ray.origin.set(actor.x, 2, actor.z);
    const roofHit = ray.intersectObject(panel, true)[0];
    assert.ok(roofHit && Math.abs(roofHit.point.y - actor.vehicleRide!.height) < .025, "the sole stands on the VAZ roof");
  }
});

test("normal jumps reach the bonnet and roof of a moving traffic car and a route slowdown keeps its rider", () => {
  const track = Object.assign(Object.create(map) as StreetMap, {
    walkingOpen: () => true,
    elevation: () => 0,
  });
  let speedLimit = 5;
  const traffic = createJunctionTraffic([{
    path: { length: 400, at: z => ({ x: 0, z, yaw: 0 }), crossings: [], speedLimitAt: () => speedLimit },
    distance: 40, cruise: 5,
  }]);
  for (let frame = 0; frame < 200; frame++) traffic.step(dt);
  const actor = spawnWalker(track);
  const start = traffic.states()[0];
  Object.assign(actor, { x: -2.1, z: start.z + start.speed * (0.53 + 8 * dt) + 1.45, yaw: Math.PI / 2, cameraYaw: Math.PI / 2 });
  const riding = createTrafficRiding(track);
  const tick = (motion: Motion) => {
    const person = actor.vehicleRide || actor.dropping || walkerFeetHeight(actor, 0) >= 0.78 ? [] : [{ x: actor.x, z: actor.z, radius: 0.28 }];
    traffic.step(dt, person);
    riding.update(actor, motion, dt, traffic.states(), traffic.obstacles());
  };
  for (let frame = 0; frame < 8; frame++) tick({ ...still, forward: 1, run: true });
  for (let frame = 0; frame < 45 && !actor.vehicleRide; frame++) tick({ ...still, forward: 1, run: true, jump: frame === 0 });
  assert.equal(actor.vehicleRide?.deck, "bonnet");
  const bonnet = traffic.states()[0], local = toTrafficLocal(bonnet, actor.x, actor.z);
  assert.ok(bonnet.speed > 3, "the car is already moving at the first contact");
  for (let frame = 0; frame < 24; frame++) tick(still);
  const carried = traffic.states()[0];
  assert.ok(carried.z - bonnet.z > 1.5);
  assert.deepEqual(toTrafficLocal(carried, actor.x, actor.z), local);
  assert.equal(actor.vehicleRide?.height, trafficDeck(carried, 0, actor.x, actor.z)!.height);

  const saved = parseSave(exportSave(createSnapshot({ ...actor, locale: "ru", worldRelease: "p1-test-world" })));
  assert.equal(saved.dropping, true);
  assert.equal(saved.flightBase, actor.vehicleRide?.height);
  assert.equal(Object.hasOwn(saved, "vehicleRide"), false);

  actor.cameraYaw = Math.PI;
  tick({ ...still, forward: 1, jump: true });
  assert.equal(actor.vehicleRide, undefined);
  for (let frame = 0; frame < 60 && !actor.vehicleRide; frame++) tick({ ...still, forward: 1 });
  assert.equal(actor.vehicleRide?.deck, "roof");
  assert.ok(actor.vehicleRide!.height > 1.25);
  assert.ok(actor.x < 0, "the nearest shoulder is on the left");
  const beforeBraking = traffic.states()[0].speed;
  speedLimit = 1;
  for (let frame = 0; frame < 17; frame++) tick(still);
  assert.ok(traffic.states()[0].speed < beforeBraking - 0.25);
  assert.equal(actor.vehicleRide?.deck, "roof");
});

test("a ground-level jump cannot go through the side or windshield of a traffic car", () => {
  const track = Object.assign(Object.create(map) as StreetMap, { walkingOpen: () => true, elevation: () => 0 });
  const traffic = createJunctionTraffic([{
    path: { length: 400, at: z => ({ x: 0, z, yaw: 0 }), crossings: [] }, distance: 40, cruise: 0,
  }]);
  const actor = spawnWalker(track);
  Object.assign(actor, { x: -1.5, z: 40, yaw: Math.PI / 2, cameraYaw: Math.PI / 2 });
  const riding = createTrafficRiding(track);
  for (let frame = 0; frame < 60; frame++) {
    riding.update(actor, { ...still, forward: 1, run: true, jump: frame === 0 }, dt, traffic.states(), traffic.obstacles());
    assert.equal(actor.vehicleRide, undefined);
    assert.ok(!walkerMeetsCarBody(traffic.states()[0], 0, actor.x, actor.z, walkerFeetHeight(actor, 0)),
      "the descending capsule does not pass into the shell");
  }
  assert.equal(jumpHeight(actor), 0);
  assert.ok(actor.x > -1.4 && actor.x < -1.03, "the capsule approaches the rendered body and stops at its edge");
});

test("a street jump stays outside a moving low-floor bus and below its roof", () => {
  const track = Object.assign(Object.create(map) as StreetMap, { walkingOpen: () => true, elevation: () => 0 });
  const buses = createScheduledBusTraffic([{
    path: { length: 150, at: z => ({ x: 0, z, yaw: 0 }) }, initial: [39], stations: [], destination: "Test",
  }], () => false);
  const actor = spawnWalker(track);
  Object.assign(actor, { x: -1.83, z: 42, yaw: Math.PI / 2, cameraYaw: Math.PI / 2 });
  const riding = createTrafficRiding(track);
  for (let i = 0; i < 42; i++) {
    buses.step(dt, []);
    riding.update(actor, { ...still, forward: 1, run: true, jump: i === 0 }, dt, [], buses.obstacles());
    assert.ok(walkerFeetHeight(actor, 0) < urbanBus.roofHeight);
    assert.equal(actor.vehicleRide, undefined);
    assert.ok(actor.x < -urbanBus.width / 2, "the bus side remains solid during the jump");
  }
  const frame = buses.frames()[0];
  assert.ok(frame.active && frame.speed > 0 && frame.pose.z > 42);
});

test("traffic-car footing tolerates straight-line speed and gives way under hard acceleration, braking or turn", () => {
  const before = { x: 0, z: 0, yaw: 0, speed: 5, active: true };
  const next = { ...before, z: 5 * dt };
  assert.equal(unstableTrafficRide(before, { ...next, speed: before.speed + 1.8 * dt }, dt), false);
  assert.equal(unstableTrafficRide(before, { ...next, speed: before.speed + 6.4 * dt }, dt), true);
  assert.equal(unstableTrafficRide(before, { ...next, speed: before.speed - 7.2 * dt }, dt), true);
  assert.equal(unstableTrafficRide(before, { ...next, yaw: 0.012 }, dt), false);
  assert.equal(unstableTrafficRide(before, { ...next, yaw: 0.032 }, dt), true);
  const fast = { ...before, speed: 16 };
  assert.equal(unstableTrafficRide(fast, { ...fast, z: fast.speed * dt }, dt), false);
});

test("a standing or squatting rider keeps bonnet support at steady road speed and carries it into a fall", () => {
  let leftBlocked = false;
  const track = Object.assign(Object.create(map) as StreetMap, { walkingOpen: (x: number) => !leftBlocked || x > -1.05, elevation: () => 0 });
  for (const squatting of [false, true]) {
    leftBlocked = false;
    const riding = createTrafficRiding(track);
    const actor = Object.assign(spawnWalker(track), { x: -0.2, z: 11.58, squatting });
    const car = { x: 0, z: 10, yaw: 0, speed: 16, active: true };
    assert.ok(riding.attachAmbient(actor, car, 0));
    for (let frame = 0; frame < 120; frame++) {
      car.z += car.speed * dt;
      riding.update(actor, still, dt, [car], []);
      assert.equal(actor.vehicleRide?.deck, "bonnet");
      assert.ok(Math.abs(actor.z - car.z - 1.58) < 1e-5);
    }
    leftBlocked = true;
    for (let frame = 0; frame < 16 && actor.vehicleRide; frame++) {
      car.speed -= 8.8 * dt;
      car.z += car.speed * dt;
      riding.update(actor, still, dt, [car], []);
    }
    assert.equal(actor.vehicleRide, undefined);
    assert.ok(riding.released()?.knockedOff && riding.released()!.z > 11);
    for (let frame = 0; frame < 60 && actor.jumpElapsed > 0; frame++) {
      car.z += car.speed * dt;
      riding.update(actor, still, dt, [car], []);
    }
    assert.ok(actor.x > 1.1, "the rider falls towards the clear shoulder");
    assert.equal(trafficBodyTop(car, 0, actor.x, actor.z, 0.28), 0);
  }
});

test("the player rig plays captured gaits and grounds the mesh during walk and landing", async () => {
  const file = readFileSync("apps/web/public/people/mature/street-lod2.glb");
  const captures = decodeMatureLocomotion(JSON.parse(readFileSync("apps/web/public/people/mature/locomotion.json", "utf8")));
  assert.ok(captures.walk.distance < captures.run.distance);
  assert.ok(captures.sprint.distance > captures.run.distance);
  for (const { clip } of Object.values(captures)) assert.ok(clip.validate(), clip.name);
  const loader = new GLTFLoader().register(() => ({
    name: "TestAtlas",
    loadTexture: async () => new Texture(),
  }));
  const { scene, animations } = await loader.parseAsync(Uint8Array.from(file).buffer, "");
  const root = new Group().add(scene);
  root.updateMatrixWorld(true);
  let body!: SkinnedMesh;
  scene.traverse(object => { if (object instanceof SkinnedMesh) body = object; });
  const soleIndices = soleSamples(body);
  assert.ok(soleIndices.length >= 12);
  const idle = AnimationClip.findByName(animations, "Idle");
  assert.ok(idle);
  assert.ok(captures.idle && captures.idle.clip.duration >= 6, "the player has a full authored idle cycle");
  const index = scene.getObjectByName("L_Index1")!;
  const relaxedHand = index.quaternion.clone();
  const hip = scene.getObjectByName("Hip")!;
  const rig = createMatureLocomotion(scene, idle, captures);
  const pose = () => ["Hip", "L_Thigh", "R_Calf", "L_Forearm"].flatMap((name) => scene.getObjectByName(name)!.quaternion.toArray());
  const footHeight = () => Math.min(...["L_Foot", "R_Foot"].map((name) =>
    scene.getObjectByName(name)!.getWorldPosition(new Vector3()).y,
  ));
  const sole = () => new Box3().setFromObject(scene, true).min.y;
  const settled = (speed: number) => {
    for (let frame = 0; frame < 50; frame++) rig.update(dt, speed, 0, 0);
  };
  rig.update(0, 0, 0, 0);
  const leftWeight = hip.getWorldPosition(new Vector3()).x;
  assert.ok(index.quaternion.angleTo(relaxedHand) > 0.24, "the hand has visible flexion in idle");
  for (let frame = 0; frame < 192; frame++) rig.update(dt, 0, 0, 0);
  assert.ok(leftWeight - hip.getWorldPosition(new Vector3()).x > 0.055, "the hips shift between planted ankles");
  settled(WALK_SPEED);
  const walk = pose();
  assert.ok(Math.abs(sole()) < 0.025, "the walking sole meets the reference floor");
  for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
    const ankle = scene.getObjectByName(`${side}_Foot`)!.getWorldPosition(new Vector3());
    const toe = scene.getObjectByName(`${side}_ToeBase`)!.getWorldPosition(new Vector3()).sub(ankle);
    assert.ok(sign * Math.atan2(toe.x, toe.z) > 0.025, `${side} foot points slightly outward`);
  }
  for (let frame = 0; frame < 9; frame++) rig.update(dt, WALK_SPEED, 0, 0.09 * (frame + 1));
  assert.notDeepEqual(pose(), walk);
  settled(RUN_SPEED);
  const run = pose();
  assert.notDeepEqual(run, walk);
  settled(SPRINT_SPEED);
  assert.notDeepEqual(pose(), run);
  rig.update(0, SPRINT_SPEED, 0.34); // The pose also updates on a paused, restored frame.
  assert.ok(footHeight() > 0.14, "both feet lift during the jump");
  rig.update(dt, 0, 0);
  assert.ok(Math.abs(sole()) < 0.025, "a foot returns to ground contact at landing");
  settled(0);
  assert.ok(Math.abs(sole()) < 0.025, "the landing blend returns to idle");

  const monument = makeMonument();
  monument.position.set(memorialPlacement.x, memorialPlacement.y, memorialPlacement.z);
  monument.rotation.y = memorialPlacement.yaw;
  monument.updateMatrixWorld(true);
  const up = new Vector3(0, -1, 0), point = new Vector3();
  const supportAt = (x: number, z: number) => map.elevation(x, z);
  const actor = spawnWalker(map);
  const [x, z] = landmarkWorld(memorialPlacement, -12.1, -13);
  Object.assign(actor, { x, z, yaw: Math.PI / 2 + memorialPlacement.yaw, cameraYaw: Math.PI / 2 + memorialPlacement.yaw });
  const riding = createTrafficRiding(map);
  const ahead = { ...still, forward: 1 };
  const replay = (state: Walker, speed: number) => {
    const support = supportAt(state.x, state.z);
    const feet = walkerFeetHeight(state, support);
    root.position.set(state.x, feet + 0.01, state.z);
    root.rotation.y = state.yaw;
    const phase = state.jumpElapsed > 0 ? Math.min(1, state.jumpElapsed / walkerFlightTime(state, support)) : 0;
    rig.update(dt, speed, JUMP_DURATION * phase, state.yaw);
    fitSolesToTerrain(root, body, soleIndices, supportAt, support);
    root.updateMatrixWorld(true);
    for (const index of soleIndices) {
      body.getVertexPosition(index, point).applyMatrix4(body.matrixWorld);
      assert.ok(point.y + 1e-6 >= supportAt(point.x, point.z), "no sampled sole vertex sinks into the granite");
    }
  };
  const tick = (input: Motion) => replay(actor, riding.update(actor, input, dt, [], []));
  for (let frame = 0; frame < 257; frame++) tick(ahead);
  assert.equal(supportAt(actor.x, actor.z), 0.28, "walking input puts the player on the public apron");
  const apron = new Raycaster(new Vector3(actor.x, 2, actor.z), up).intersectObject(monument, true)[0];
  assert.ok(apron && Math.abs(apron.point.y - 0.28) < 1e-6);
  for (let frame = 0; frame < 14; frame++) tick({ ...ahead, run: true, jump: frame === 0 });
  assert.equal(actor.flightBase, 0.28);
  const saved = parseSave(exportSave(createSnapshot({ ...actor, locale: "ru", worldRelease: "p1-test-world" })));
  assert.equal(walkerFeetHeight(saved, supportAt(saved.x, saved.z)), walkerFeetHeight(actor, supportAt(actor.x, actor.z)));
  const restored: Walker = { ...actor, ...saved };
  const resume = createTrafficRiding(map);
  let landingY = 0;
  for (let frame = 0; frame < 60; frame++) {
    const input = frame < 20 ? { ...ahead, run: true } : still;
    const wasAirborne = actor.jumpElapsed > 0;
    tick(input);
    resume.update(restored, input, dt, [], []);
    assert.equal(walkerFeetHeight(restored, supportAt(restored.x, restored.z)), walkerFeetHeight(actor, supportAt(actor.x, actor.z)));
    assert.deepEqual([restored.x, restored.z], [actor.x, actor.z]);
    if (wasAirborne && actor.jumpElapsed === 0) landingY = supportAt(actor.x, actor.z);
  }
  assert.equal(landingY, 0.63, "the jump lands on the raised terrace");
  const deck = new Raycaster(new Vector3(actor.x, 2, actor.z), up).intersectObject(monument, true)[0];
  assert.ok(deck && Math.abs(deck.point.y - landingY) < 1e-6);
  const grounded = parseSave(exportSave(createSnapshot({ ...actor, locale: "ru", worldRelease: "p1-test-world" })));
  assert.equal(grounded.flightBase, undefined);
  assert.equal(walkerFeetHeight(grounded, supportAt(grounded.x, grounded.z)), landingY);
  rig.dispose();
});

test("the minimap arrow follows body yaw and remains anchored during zoom", () => {
  const actor = spawnWalker(map);
  const turns: number[] = [];
  const anchors: Point[] = [];
  const context = new Proxy({
    rotate: (value: number) => turns.push(value),
    translate: (x: number, y: number) => anchors.push([x, y]),
  }, { get: (target, property) => Reflect.get(target, property) ?? (() => {}) });
  const canvas = { width: 244, height: 164, getContext: () => context } as unknown as HTMLCanvasElement;
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    actor.yaw = yaw;
    actor.cameraYaw = yaw + 0.75;
    paintMinimap(canvas, world, actor, null);
    actor.cameraYaw -= 1.4;
    paintMinimap(canvas, world, actor, null, 2);
    const [original, zoomed] = anchors.splice(0);
    assert.ok(original);
    assert.deepEqual(zoomed, original);
    const bodyForward = [Math.sin(yaw), Math.cos(yaw)];
    const drawTurns = turns.splice(0);
    assert.equal(drawTurns.length, 2);
    for (const turn of drawTurns) {
      assert.ok(Math.abs(Math.sin(turn) - bodyForward[0]) < 1e-12);
      assert.ok(Math.abs(-Math.cos(turn) - bodyForward[1]) < 1e-12);
    }
  }
});

test("minimap labels real street segments in Russian and English and avoid player and waypoint icons", () => {
  const tiles = ["c0_-1", "c0_-2", "c-1_-1", "c-1_-2"];
  const roads = tiles.flatMap((id) => (JSON.parse(readFileSync(`apps/web/public/world/p2/cells/${id}.json`, "utf8")) as Pick<Square, "roads">).roads);
  const roadWorld = { ...world, roads: [...new Map(roads.map((road) => [road.id, road])).values()] };
  const labels: { name: string; x: number; y: number; angle: number }[] = [];
  let labelX = 0, labelY = 0, labelAngle = 0;
  const labelContext = new Proxy({
    measureText: (text: string) => ({ width: text.length * 7 }),
    translate: (x: number, y: number) => { labelX = x; labelY = y; },
    rotate: (angle: number) => { labelAngle = angle; },
    fillText: (name: string) => {
      if (name !== "N ↑") labels.push({ name, x: labelX, y: labelY, angle: labelAngle });
    },
  }, { get: (target, property) => Reflect.get(target, property) ?? (() => {}) });
  const minimap = { width: 244, height: 164, getContext: () => labelContext } as unknown as HTMLCanvasElement;
  const avenuePose = { x: 21.77, z: -249, yaw: Math.PI };
  paintMinimap(minimap, roadWorld, avenuePose, null, 1, []);
  assert.ok(labels.some(({ name }) => /^Красный (проспект|пр-т)$/.test(name)), JSON.stringify(labels));
  assert.equal(new Set(labels.map(({ name }) => name)).size, labels.length, "a divided street gets one label");
  for (const { x, y, angle } of labels) {
    assert.ok(Math.abs(angle) <= Math.PI / 2, "road text is upright");
    assert.ok(Math.abs(x - 122) > 13 || Math.abs(y - 82) > 14, "no road label is centered on the player");
  }
  const origin = labels.find(({ name }) => name.startsWith("Красный"))!;
  labels.length = 0;
  paintMinimap(minimap, roadWorld, { ...avenuePose, x: avenuePose.x + 1, z: avenuePose.z + 1 }, null, 1, []);
  const moved = labels.find(({ name }) => name === origin.name)!;
  assert.ok(moved && Math.abs(moved.x - origin.x + 1.28) < .001 && Math.abs(moved.y - origin.y + 1.28) < .001,
    "small changes in camera position preserve the world-space label anchor");
  const marker: Point = [avenuePose.x + (origin.x - 122) / 1.28, avenuePose.z + (origin.y - 82) / 1.28];
  labels.length = 0;
  paintMinimap(minimap, roadWorld, avenuePose, null, 1, [{ id: "test", point: marker, label: "" }]);
  assert.ok(labels.every(({ x, y }) => Math.hypot(origin.x - x, origin.y - y) > 7));
  const neighboringViews = [[-13, -263], [8, -218], [81, -230], [105, -230], [-60, -227], [28, -304],
    [55, -180], [15, -181], [65, -208], [40, -258], [-34, -182], [92, -215]]
    .map(([x, z]) => {
      labels.length = 0;
      const local = roadWorld.roads.filter((road) => road.name &&
        road.points.some(([rx, rz]) => Math.abs(rx - x) < 140 && Math.abs(rz - z) < 140));
      paintStreetLabels(labelContext as unknown as CanvasRenderingContext2D, local,
        ([rx, rz]) => [122 + (rx - x) * 1.28, 82 + (rz - z) * 1.28], [122, 82], [], 244, 164, 1.28, "ru");
      return labels.map(({ name }) => name);
    });
  assert.ok(neighboringViews.some((names) => names.length >= 2), JSON.stringify(neighboringViews));
  labels.length = 0;
  paintMinimap(minimap, roadWorld, avenuePose, null, 1.35, [], "en");
  assert.ok(labels.some(({ name }) => /^Krasnyy (prospekt|pr-t)$/.test(name)), JSON.stringify(labels));

});

test("city restore preserves transit saves and crosses former district edges", async () => {
  const root = new URL("file:///siberian-kino/world/");
  const read = (path: string) => readFileSync("apps/web/public/world/" + path, "utf8");
  const district = await loadStreamedSquare(new URL("p2/manifest.json", root), {
    fetch: async (input) => new Response(read(new URL(String(input)).pathname.slice(root.pathname.length))),
  });
  assert.equal(district.metrics.fetchedCells, 259);
  assert.equal(district.metrics.fetchedPackages, 62);
  assert.ok(district.metrics.peakInFlight <= 4);
  const legacyGround = (x: number, z: number) => {
    const world = district.streetMap.data;
    const near = (way: Square["roads"][number]) => way.points.slice(1).some((point, i) =>
      segmentDistance(x, z, way.points[i], point) < way.width / 2);
    if (world.roads.some(way => (!way.layer || way.layer === 0) && near(way))) return "asphalt";
    if (world.paths.some(near) || world.surfaces.some(surface =>
      ["parking", "paving", "memorial"].includes(surface.kind) && insideSurface(x, z, surface))) return "paving";
    return world.surfaces.some(surface =>
      ["park", "grass", "wood"].includes(surface.kind) && insideSurface(x, z, surface)) ? "grass" : "paving";
  };
  for (const [x, z] of [[110, -160], [-470, -3340], [2270, -5280]]) {
    for (let dx = -16; dx <= 16; dx += 4) for (let dz = -16; dz <= 16; dz += 4)
      assert.equal(district.streetMap.ground(x + dx, z + dz), legacyGround(x + dx, z + dz));
  }
  const testGround = new StreetMap({ ...world, roads: [{ id: "boundary", kind: "residential", points: [[0, 0], [30, 0]], width: 8 }],
    paths: [], surfaces: [{ id: "grass", kind: "grass", rings: [[[-5, -5], [35, -5], [35, 5], [-5, 5]]] }] });
  assert.equal(testGround.ground(12, 3.99999), "asphalt");
  assert.equal(testGround.ground(12, 4), "grass");

  const street = new StreetLabel(), avenue = "Красный проспект";
  const atlasStart = spawnWalker(district.streetMap);
  assert.equal(street.update(district.world, atlasStart.x, atlasStart.z, 0), leninSquare);
  assert.equal(street.update(district.world, -13, -263, 100), leninSquare, "a brief position change preserves the title");
  assert.equal(street.update(district.world, -13, -263, 1400), avenue);
  assert.equal(street.update(district.world, -24, -263, 1600), avenue);
  assert.equal(street.update(district.world, -24, -263, 2900), avenue, "the western frontage belongs to the avenue");
  assert.equal(street.update(district.world, 37, -263, 3100), avenue);
  assert.equal(street.update(district.world, 37, -263, 4400), avenue, "the eastern frontage belongs to the avenue");
  assert.equal(street.update(district.world, district.world.bounds.minX, district.world.bounds.minZ, 4600), avenue);
  assert.equal(street.update(district.world, district.world.bounds.minX, district.world.bounds.minZ, 5900), "",
    "unrelated parts of the district are not named Lenin Square");
  const { starterCar, edges } = JSON.parse(read("p2/driving.json")) as {
    starterCar: { id: string; position: Point; headingDeg: number };
    edges: (DrivingRoad & { id: string; rightLanePoints: [Point, Point] })[];
  };
  const network = JSON.parse(read("p3/transit.json")) as PassengerNetwork;
  const pocket = new StreetMap(JSON.parse(read("p3/metro-krasnyi-6.json")) as Square);
  assert.ok(district.runtimeRoads && district.runtimeRoads.length < edges.length);
  const city = createCitySession(district, pocket, network, starterCar, district.runtimeRoads);
  const actor = spawnWalker(district.streetMap);
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const car = city.driving();
  const initial = createSnapshot({ ...actor, locale: "ru", worldRelease: "p2-test-world", driving: car });
  assert.ok(city.prepare(initial));
  assert.equal(city.prepare({ ...initial, driving: { ...car, vehicleId: "another-car" } }), null);
  assert.equal(city.prepare({ ...initial, driving: { ...car, occupied: true } }), null);
  assert.deepEqual(city.driving(), car);
  assert.equal(city.passenger().zone, "street");

  const seam = district.cells.get("c-1_-3")!.portals.find((portal) =>
    portal.wayId === "way/448509195" && portal.peer === "c-1_-2")!;
  const footway = district.world.paths.find((way) => way.id === seam.wayId)!;
  const ia = footway.points.findIndex(([, z]) => z < seam.position[1]);
  const [a, b] = [footway.points[ia - 1], footway.points[ia]];
  const onPath = (z: number): Point => [a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]), z];
  const [startX, startZ] = onPath(-510);
  Object.assign(actor, { x: startX, z: startZ });
  const through = onPath(-514);
  for (let tick = 0; tick < 240 && distance(actor, through) > 0.04; tick++)
    city.tick(actor, motionTowards(actor, through), { throttle: 0, brake: 0, steer: 0 }, dt, traffic);
  assert.ok(distance(actor, through) <= 0.04, "walker crosses the former playable limit along the mapped sidewalk");
  assert.equal(city.activity(actor).grid.center, "c-1_-3");

  const [x, z] = network.metro.stops[1].streetSpawn!;
  Object.assign(actor, { x, z });
  assert.equal(city.surfaceAt(actor), district.streetMap);
  assert.equal(city.interact(actor, traffic), "enter-metro");
  assert.equal(city.passenger().station, 1);
  const saved = createSnapshot({ ...initial, ...actor, passenger: city.passenger() });
  const loaded = city.prepare(parseSave(exportSave(saved)));
  assert.ok(loaded);
  city.restore(loaded, actor, traffic);
  assert.equal(city.interact(actor, traffic), "exit-street");
  assert.deepEqual([actor.x, actor.z], [x, z]);
  assert.equal(city.surfaceAt(actor), district.streetMap);
  assert.equal(city.activity(actor).pocket, false);
  assert.equal(city.activity(actor).grid.center, "c-1_-5");

  const [terraceX, terraceZ] = landmarkWorld(memorialPlacement, -3.6, -13);
  const onTerrace = parseSave(exportSave({ ...initial, x: terraceX, z: terraceZ }));
  assert.equal(district.streetMap.elevation(terraceX, terraceZ), 0.63);
  assert.ok(city.prepare(onTerrace), "the raised terrace is valid when restoring a grounded save");
  const inFlight = parseSave(exportSave({ ...onTerrace, jumpElapsed: 0.34, flightBase: 0.28 }));
  assert.ok(city.prepare(inFlight), "the jump keeps world height when it crosses the terrace");

  const destinations = district.manifest.destinations!;
  assert.deepEqual(destinations.map(place => place.id), [
    "station", "circus", "market", "aura", "river-station", "embankment", "gagarinskaya", "kalinina",
    "nevsky-cathedral", "gorodskoye-nachalo",
  ]);
  for (const place of destinations) {
    const [x, z] = place.position;
    const pose = parseSave(exportSave({ ...initial, x, z }));
    const restored = city.prepare(pose);
    assert.ok(restored, `portable save restores the ${place.id} exterior`);
    Object.assign(actor, spawnWalker(district.streetMap), { x, z });
    city.restore(restored, actor, traffic);
    const path = district.world.paths.find(way => way.points.some(([px, pz]) => x === px && z === pz))!;
    const at = path.points.findIndex(([px, pz]) => x === px && z === pz);
    const [nx, nz] = path.points[at + 1] ?? path.points[at - 1];
    const ratio = Math.min(1, 1.5 / Math.hypot(nx - x, nz - z));
    const point: Point = [x + ratio * (nx - x), z + ratio * (nz - z)];
    for (let tick = 0; tick < 150 && distance(actor, point) > 0.06; tick++)
      city.tick(actor, motionTowards(actor, point), { throttle: 0, brake: 0, steer: 0 }, dt, traffic);
    assert.ok(distance(actor, point) <= 0.06, `walker follows the mapped ${place.id} approach`);
  }

  assert.ok(district.streetMap.covered(512, 2820));
  assert.ok(!district.streetMap.open(512, 2820), "the mapped Ob surface is impassable off the deck");
  assert.ok(district.streetMap.open(794.58, 2638.12), "the mapped bridge deck remains open above the river");
  assert.ok(!district.streetMap.covered(-1024, 1800), "the atlas envelope includes areas outside its playable mask");

  const southPath = district.world.paths.find(way => way.id === "way/414666600")!;
  const [southA, southB] = southPath.points;
  Object.assign(actor, spawnWalker(district.streetMap), { x: southA[0], z: southA[1] });
  for (let tick = 0; tick < 600 && distance(actor, southB) > 0.06; tick++)
    city.tick(actor, motionTowards(actor, southB), { throttle: 0, brake: 0, steer: 0 }, dt, traffic);
  assert.ok(distance(actor, southB) <= 0.06, "walker crosses the former southern edge by Sverdlova Street");
  assert.equal(city.activity(actor).grid.center, "c0_3");

  for (const [edgeId, axis, lead, crossed, expectedCell] of [
    ["25657592/8/-1", 0, -761, (p: Walker) => p.x <= -770, "c-4_-2"],
    ["252715809/0/1", 1, 761, (p: Walker) => p.z >= 770, "c3_3"],
    ["264491952/17/1", 1, 764, (p: Walker) => p.z >= 782, "c0_3"],
    ["130618745/1/1", 1, 1269, (p: Walker) => p.z >= 1292, "c1_5"],
    ["94933023/7/1", 1, 766, (p: Walker) => p.z >= 785, "c-4_3"],
    ["157842837/5/1", 1, -1785, (p: Walker) => p.z <= -1794, "c-2_-8"],
  ] as const) {
    const [a, b] = edges.find(edge => edge.id === edgeId)!.rightLanePoints;
    const fraction = (lead - a[axis]) / (b[axis] - a[axis]);
    const x = a[0] + (b[0] - a[0]) * fraction, z = a[1] + (b[1] - a[1]) * fraction;
    const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const driving = { ...car, x, z, yaw, speed: 0, occupied: true };
    const carSave = parseSave(exportSave({ ...initial, x, z, yaw, cameraYaw: yaw, driving }));
    const carLoad = city.prepare(carSave);
    assert.ok(carLoad);
    Object.assign(actor, carSave);
    city.restore(carLoad, actor, traffic);
    for (let tick = 0; tick < 300 && !crossed(actor); tick++)
      city.tick(actor, { ...walking, forward: 0, side: 0 }, { throttle: 1, brake: 0, steer: 0 }, dt, traffic);
    assert.ok(crossed(actor), `drives across the former boundary via ${edgeId}`);
    assert.equal(city.activity(actor).grid.center, expectedCell);
  }
});

test("the mapped plaza changes paving after the memorial and keeps the monument opening", () => {
  const cell = JSON.parse(readFileSync("apps/web/public/world/p2/cells/c0_-1.json", "utf8"));
  for (const surfaces of [world.surfaces, cell.surfaces as Square["surfaces"]]) {
    const plaza = surfaces.find(s => s.id === plazaPavingId)!;
    const group = makePlazaPaving(plaza, new Texture(), new Texture(), new Texture());
    group.updateMatrixWorld(true);
    const hit = (x: number, z: number) => {
      const ray = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0));
      return ray.intersectObjects(group.children)[0]?.object.name;
    };
    assert.equal(hit(97.86, -121.29), "memorial slabs");
    assert.equal(hit(100.25, -121.71), "light stone band");
    assert.equal(hit(113, -123.9), "square and bar paving");
    assert.equal(hit(181, -139), "theatre quarter fans");
    assert.equal(hit(74, -121), undefined);
    assert.equal(hit(52, -185), undefined);
  }
});

test("Gosbank steps down around its open yard and Lenina parking clears the traffic lanes", () => {
  const cell: Square = JSON.parse(readFileSync("apps/web/public/world/p2/cells/c-1_-1.json", "utf8"));
  const loader = { load: () => new Texture() } as TextureLoader;
  const ids = new Set(["way/77790917", "way/45311830", "way/45311829", "relation/339464"]);
  const buildings = makeSquarePerimeter(cell, loader).filter(model => ids.has(model.id));
  assert.equal(buildings.length, 4);
  const roofs = buildings.map(model => model.mass);
  roofs.forEach(group => group.updateMatrixWorld(true));
  const height = (x: number, z: number) => new Raycaster(new Vector3(x, 60, z), new Vector3(0, -1, 0))
    .intersectObjects(roofs, true)[0]?.point.y;
  assert.ok(height(-75, -137)! > 21);
  // The pitched roof at this point is 0.94 m above the surveyed low return eave.
  assert.ok(Math.abs(height(-99,-157)!-11.291)<.025);
  assert.ok(height(-97, -112)! < 16 && height(-97, -112)! > 13);
  assert.equal(height(-102, -133), undefined);
  assert.equal(height(-80, -49), undefined);
  const curb = leninaStreet(cell.roads);
  assert.ok(curb.cars.length >= 25 && curb.trees.length >= 7);
  for (const p of [...curb.cars, ...curb.trees]) assert.ok(!cell.buildings.some(b => insideSurface(p.x, p.z, b)));
});

test("the theatre alleys meet mapped walks under the canopy and all trunks clear them", () => {
  const map = new StreetMap(world);
  const alleys = map.data.paths.filter(p => p.id.startsWith("study/theatre-alley-"));
  assert.equal(alleys.length, 4);
  const planting = parkPlanting(map.data);
  assert.equal(planting.firs.filter(([x,z]) => x>=60 && x<=77 && z>=-176 && z<=-153).length, 6);
  const theatreFirs = planting.firs.filter(([x]) => x > 0);
  assert.equal(theatreFirs.length, 14);
  assert.ok(theatreFirs.every(([, , height]) => height >= 11 && height <= 18));
  for (const alley of alleys) {
    for (const end of [alley.points[0], alley.points.at(-1)!]) {
      const dist = Math.min(...world.paths.flatMap(p => p.points.slice(1).map((q,i) => segmentDistance(...end,p.points[i],q))));
      assert.ok(dist < .02, alley.id + ' ends ' + dist + ' m from a mapped path');
    }
    for (let i=1; i<alley.points.length; i++) {
      const a=alley.points[i-1],b=alley.points[i];
      assert.equal(map.ground((a[0]+b[0])/2,(a[1]+b[1])/2),'paving');
      assert.ok(planting.crowns.every(p => segmentDistance(p.x,p.z,a,b) >= alley.width/2+.84));
      assert.ok(planting.firs.every(([x,z]) => segmentDistance(x,z,a,b) >= alley.width/2+.84));
    }
  }
  assert.equal(new StreetMap(map.data).data.paths.length,map.data.paths.length);
});

test("a north-up survey can look vertically down using a known ground span", () => {
  const params=new URLSearchParams('survey=1&x=112&z=-192.33&height=220&heading=357.9&pitch=-90&hfov=60&span=158.7');
  const view=readSurvey(params,world.bounds)!;
  assert.equal(view.pitch,-90); assert.equal(view.span,158.7);
  params.set('span','-1');assert.throws(()=>readSurvey(params,world.bounds));
});

test("Business House glazing has one filtered face per opening and the university sign faces its mapped entrance", () => {
  const load = {load: (url:string) => { const texture=new Texture();texture.name=url;return texture; }} as TextureLoader;
  const subset={...world,buildings:world.buildings.filter(b=>["relation/339464","way/29110443"].includes(b.id))};
  const models=makeSquarePerimeter(subset,load);
  const business=models.find(m=>m.id==="relation/339464")!, university=models.find(m=>m.id==="way/29110443")!;
  const panes=business.mass.children.find(o=>(o as any).material.name==='Business House five-bay glazing') as any;
  assert.equal(panes.geometry.getAttribute('position').count,20);
  assert.equal(panes.geometry.index.count,30);
  assert.ok(panes.material.map.generateMipmaps);
  assert.ok(panes.material.map.anisotropy>=4);
  assert.ok(!panes.material.transparent);
  const ps=panes.geometry.getAttribute('position'),ns=panes.geometry.getAttribute('normal');
  for (let i=0;i<20;i+=4) {
    const p=new Vector3().fromBufferAttribute(ps,i).lerp(new Vector3().fromBufferAttribute(ps,i+3),.41);
    const n=new Vector3().fromBufferAttribute(ns,i);
    const hits=new Raycaster(p.clone().addScaledVector(n,4),n.clone().negate()).intersectObjects([business.mass,business.detail],true);
    const pane=hits.find(h=>h.object===panes)!;
    assert.ok(pane);
    const competing=hits.filter(h=>h.object!==panes&&Math.abs(h.distance-pane.distance)<.35);
    assert.equal(competing.length,0,'no backing face, glass or mullion competes at the shopfront depth');
  }
  const sign=university.mass.children.find(o=>(o as any).material.name==='University entrance inscription') as any;
  const signPos=sign.geometry.getAttribute('position'), normal=new Vector3().fromBufferAttribute(sign.geometry.getAttribute('normal'),0);
  assert.ok(normal.x<-.97&&normal.z>.15&&normal.z<.21);
  assert.equal(signPos.count,4);
  const left=new Vector3().fromBufferAttribute(signPos,0),right=new Vector3().fromBufferAttribute(signPos,1);
  assert.ok(Math.abs(left.distanceTo(right)-13.1)<.002);
  assert.ok(Math.hypot(left.x-25.48,left.z+286.43)<1.25);
  assert.ok(left.y>4&&left.y<4.1);
  assert.ok(sign.material.map.name.endsWith('university-sign.webp'));
});


test("street label points stay in world space across panning and reversed way geometry", () => {
  const road = { id: "straight-avenue", kind: "primary", name: "Красный проспект", width: 15,
    points: [[-300, 25], [0, 25], [300, 25]] as Point[] };
  const anchors = streetAnchors(road);
  assert.equal(anchors.length, 15);
  assert.deepEqual(anchors, streetAnchors({ ...road, points: [...road.points].reverse() }));
  const seen: Point[] = [];
  const context = new Proxy({
    measureText: () => ({ width: 78 }),
    translate: (x: number, y: number) => seen.push([x, y]),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  for (const [centerX, scale] of [[2, 1.28], [8, 1.28], [8, 0.9]]) {
    seen.length = 0;
    paintStreetLabels(context as unknown as CanvasRenderingContext2D, [road],
      ([x, z]) => [122 + (x - centerX) * scale, 82 + z * scale], [122, 82], [], 244, 164, scale, "ru");
    assert.ok(seen.length > 0);
    for (const [x, y] of seen) {
      assert.ok(anchors.some(({ point }) => Math.hypot(point[0] - centerX - (x - 122) / scale,
        point[1] - (y - 82) / scale) < 1e-8), "displayed text uses a fixed world anchor");
    }
  }
});

test("one label per named street keeps the same anchor while the view pans, zooms and rotates", () => {
  const main = { id: "road-one", kind: "primary", name: "Бердское шоссе", width: 15,
    points: [[-240,0],[240,0]] as Point[] };
  const opposite = { ...main, id: "road-two", name: "шоссе Бердское", points: [[-150,12],[170,12]] as Point[] };
  const positions: Point[] = [];
  const context = new Proxy({
    measureText: () => ({width:92}),
    translate: (x:number,y:number) => positions.push([x,y]),
  }, {get:(target,key)=>Reflect.get(target,key)??(()=>{})});
  const pins = new Map<string,Point>();
  let anchor: Point | undefined;
  for (const [dx,dz,scale,angle] of [[0,0,.8,0],[-12,8,1.14,0],[8,3,.83,Math.PI/4]]) {
    positions.length = 0;
    const project = ([x,z]:Point):Point => [310+scale*((x-dx)*Math.cos(angle)-(z-dz)*Math.sin(angle)),
      210+scale*((x-dx)*Math.sin(angle)+(z-dz)*Math.cos(angle))];
    paintStreetLabels(context as unknown as CanvasRenderingContext2D,[opposite,main],project,[600,410],[],
      620,420,scale,'ru',pins);
    assert.equal(positions.length,1);
    const point = [...pins.values()][0];
    assert.ok(point);
    anchor ??= point;
    assert.deepEqual(point,anchor);
    assert.deepEqual(positions[0],project(anchor));
  }
});

test("a northbound label keeps one world position and angle, or hides as the player crosses it", () => {
  const road = { id: "northbound-avenue", kind: "primary", name: "Красный проспект", width: 15,
    points: [[0, -300], [0, 300]] as Point[] };
  const painted: Point[] = [];
  const angles: number[] = [];
  const context = new Proxy({
    measureText: () => ({ width: 96 }),
    translate: (x: number, y: number) => painted.push([x, y]),
    rotate: (angle: number) => angles.push(angle),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  for (const [centerX, centerZ] of [[0, 0], [3, 3], [-31, 3], [-62, -2]]) {
    painted.length = 0;
    angles.length = 0;
    paintStreetLabels(context as unknown as CanvasRenderingContext2D, [road],
      ([x, z]) => [122 + (x - centerX) * 1.28, 82 + (z - centerZ) * 1.28], [122, 82], [], 244, 164, 1.28, "ru");
    assert.equal(painted.length, centerX === -31 ? 0 : 1);
    for (const [i, [x, y]] of painted.entries()) {
      assert.ok(Math.abs((x - 122) / 1.28 + centerX + 31) < 1e-8);
      assert.ok(Math.abs((y - 82) / 1.28 + centerZ) < 1e-8);
      assert.equal(angles[i], Math.PI / 2);
    }
  }
});

test("Atlas viewport fits the province and zooms under the cursor while vehicle minimap eases", () => {
  const viewport = new AtlasViewport({ minX: -500_000, maxX: 100_000, minZ: -170_000, maxZ: 150_000 }, 700, 480);
  assert.ok(viewport.project([-500_000, 0])[0] >= 20);
  assert.ok(viewport.project([100_000, 0])[0] <= 680);
  const cursor: Point = [430, 280];
  const hit = viewport.unproject(cursor);
  viewport.zoomAt(5, cursor);
  assert.ok(Math.hypot(...viewport.project(hit).map((n, i) => n - cursor[i])) < 1e-9);
  viewport.pan(40, -60);
  assert.deepEqual(viewport.project(hit).map(Math.round), [470, 220]);
  viewport.zoomAt(0.01);
  assert.equal(viewport.zoom, 1);
  assert.deepEqual(viewport.center, [-200_000, -10_000]);
  const fast = easeMinimapScale(1, 30, 1 / 60);
  assert.ok(fast > 0.95 && fast < 1);
  assert.equal(fast, easeMinimapScale(1, -30, 1 / 60));
  const settled = easeMinimapScale(fast, 30, 3);
  assert.ok(settled > 0.44 && settled < 0.46);
  assert.equal(easeMinimapScale(settled, 31, 1 / 60), settled);
  const stopped = easeMinimapScale(settled, 0, 1 / 60);
  assert.ok(stopped > settled && stopped < 0.5);
});


test("Atlas bus overlay culls distant geometry and reveals stops with zoom", () => {
  const stop = { id: "stop", name: "Дом Ленина", position: [0, 0] as [number, number],
    kind: "platform", modes: ["bus"] };
  const route = { id: "bus-8", mode: "bus", ref: "8", to: "", partial: false, stopIds: [stop.id],
    path: [[-35, 0], [35, 0]] as [number, number][], roadStopPositions: [stop.position] };
  const layer = new TransitMapLayer({ schemaVersion: 1, crs: "EPSG:32644",
    origin: { easting: 622720, northing: 6099712 },
    stops: [stop, { ...stop, id: "remote-stop", position: [9000, 0] }],
    routes: [route, { ...route, id: "bus-9", partial: true, path: [[-35, 10], [35, 10]], stopIds: [] },
      { ...route, id: "remote-bus", path: [[8900, 0], [9100, 0]], stopIds: ["remote-stop"] },
      { ...route, id: "tram", mode: "tram" }] });
  const view = new AtlasViewport({ minX: -10000, maxX: 10000, minZ: -10000, maxZ: 10000 }, 700, 480);
  const overview = layer.project(view);
  assert.equal(overview.complete.length, 2);
  assert.equal(overview.partial.length, 1);
  assert.equal(overview.stops.length, 0);
  view.zoom = 8;
  assert.deepEqual(layer.project(view).stops, [{ point: [350, 240], label: "" }]);
  view.zoom = 30;
  const close = layer.project(view);
  assert.deepEqual(close.complete, [[[326.9, 240], [373.1, 240]]]);
  assert.equal(close.partial.length, 1);
  assert.deepEqual(close.stops, [{ point: [350, 240], label: "Дом Ленина · 8" }]);
});

test("province Atlas reuses its coverage image and paints zoomed geometry without additional fetches", () => {
  const root = new URL("https://example.invalid/world/");
  const catalog = JSON.parse(readFileSync("apps/web/public/world/oblast/catalog.json", "utf8")) as OblastCatalog;
  const manifest = JSON.parse(readFileSync("apps/web/public/world/region/manifest.json", "utf8")) as RegionalManifest;
  let fetched = 0;
  const unexpectedFetch = async () => { fetched++; throw new Error("Atlas should reuse resident geometry"); };
  const oblast = new OblastStream(catalog, root, unexpectedFetch);
  const region = new RegionalWorld({ ...manifest, bounds: catalog.bounds }, root, map, unexpectedFetch, oblast);
  let coverageImages = 0, composites = 0, liveStrokes = 0;
  const rotation: number[] = [];
  const context = new Proxy({
    drawImage: () => { composites++; },
    stroke: () => { liveStrokes++; },
    rotate: (angle: number) => { rotation.push(angle); },
    measureText: (name: string) => ({ width: name.length * 5 }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  const canvas = { width: 700, height: 480, getContext: () => context, ownerDocument: {
    createElement: () => ({ getContext: () => ({
      createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      putImageData: ({ data }: ImageData) => {
        coverageImages++;
        const covered = data.reduce((total, value, i) => total + Number(i % 4 === 3 && value === 255), 0);
        assert.ok(covered > 42_000);
        assert.ok(data.byteLength < 500_000, "coverage uses one pixel per terrain tile");
      },
    }) }),
  } } as unknown as HTMLCanvasElement;
  const atlas = new RegionalAtlas(canvas, region);
  const actor = spawnWalker(map);
  atlas.paint(actor, null, [], "ru");
  atlas.paint(actor, null, [], "ru");
  assert.deepEqual(rotation, [Math.PI - actor.yaw]);
  assert.equal(composites, 1, "stationary overview does not redraw");
  assert.equal(liveStrokes, 1, "overview only needs the player outline");
  atlas.view.center = [actor.x, actor.z];
  atlas.view.zoomAt(0.52 / atlas.view.scale);
  atlas.paint(actor, null, [], "ru");
  assert.equal(composites, 2);
  assert.ok(liveStrokes > 2, "local vector geometry is visible when zoomed in");
  assert.equal(coverageImages, 1);
  assert.equal(fetched, 0);
});
