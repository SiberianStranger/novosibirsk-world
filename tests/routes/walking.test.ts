import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { jumpHeight, spawnWalker, step, type Motion, type Walker } from "../../packages/simulation/walk";
import { createSnapshot, exportSave, parseSave } from "../../packages/simulation/save";
import { paintMap } from "../../apps/web/src/atlas";
import { createCitySession, type DrivingRoad } from "../../packages/simulation/city-session";
import type { PassengerNetwork } from "../../packages/simulation/passenger";
import { loadStreamedSquare } from "../../packages/world/streamed-square";
import { goal, insideSurface, OPERA_ID, StreetMap, type Point, type Square } from "../../packages/world/area";

const world = JSON.parse(readFileSync("apps/web/public/world/lenin-square.json", "utf8")) as Square;
const map = new StreetMap(world);
const dt = 1 / 60;
const walkSpeed = 1.52;
const walking = { turn: 0, run: false };
const opera = world.buildings.find((building) => building.id === OPERA_ID);
assert.ok(opera, "the theatre footprint is published");

// These are the waypoints recorded in data/derived/README.md.
const metro: Point[] = [[41.05, -209.86], [57.99, -204.89], goal(world, "metro")];
const novat: Point[] = [
  ...metro.slice(0, 2),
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
  assert.ok(map.open(actor.x, actor.z), "walk remained at a traversable point");
  assert.ok(moved <= (input.run ? 4.2 : walkSpeed) * dt + 1e-12, "no movement jump");
  assert.equal(speed, moved / dt);
  return moved;
}

function follow(actor: Walker, points: Point[]): number {
  let travelled = 0;
  for (const point of points) {
    const limit = Math.ceil((distance(actor, point) + 1) / (walkSpeed * dt));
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
  ["metro entrance 2", metro, 88.83],
  ["NOVAT approach", novat, 270.66],
  ["monument approach", [goal(world, "monument")], 14.09],
] as const) {
  test(`reaches ${name} at normal walking speed along the documented route`, (context) => {
    const actor = spawnWalker(map);
    const travelled = follow(actor, [...checkpoints]);
    assert.ok(Math.abs(travelled - documentedLength) < .15, `walked ${travelled.toFixed(2)} m`);
    context.diagnostic(`${travelled.toFixed(2)} m in ${actor.tick} ticks`);
  });
}

test("walks immediately across paved open ground without treating the square as a wall", () => {
  const actor = spawnWalker(map);
  const input = motionTowards(actor, metro[0]);
  for (let n = 0; n < 300; n++) {
    const moved = advance(actor, input);
    assert.ok(Math.abs(moved - walkSpeed * dt) < 1e-12);
    assert.equal(map.ground(actor.x, actor.z), "paving");
  }
  assert.ok(Math.abs(distance(actor, world.spawn.position) - 7.6) < 1e-9);
});

test("blocks the NOVAT wall and permits walking around the outer wing", () => {
  const actor = spawnWalker(map);
  follow(actor, novat);
  const wall: Point = [205, -140.78];
  assert.ok(insideSurface(wall[0], wall[1], opera));
  const input = motionTowards(actor, [wall[0], actor.z]);
  for (let n = 0; n < 300; n++) advance(actor, input);
  assert.ok(actor.x > 201, "walked to the theatre wall");
  assert.ok(actor.x < 202.2, "did not pass the theatre wall");
  assert.equal(advance(actor, input), 0);
  follow(actor, [[196, -139], [193, -173], [211, -174], [222, -171]]);
  assert.ok(actor.z < -170, "continued around the wing");
});

test("blocks the raised granite dais and permits walking around its end", () => {
  const actor = spawnWalker(map);
  // Local plan measurements for the granite dais, in east and south coordinates.
  const around = (u: number, v: number): Point => [
    78.25 + u * Math.cos(.176) + v * Math.sin(.176),
    -115.34 - u * Math.sin(.176) + v * Math.cos(.176),
  ];
  follow(actor, [goal(world, "monument"), around(-7, 0)]);
  const center = around(0, 0);
  assert.ok(!map.open(...center));
  const input = motionTowards(actor, center);
  for (let n = 0; n < 300; n++) advance(actor, input);
  assert.ok(distance(actor, center) > 4.5, "did not cross the dais");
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

test("sprint is faster than run for 900 ticks, then recovers for 600 ticks", () => {
  const moving = { ...motionTowards(spawnWalker(map), metro[0]), run: true };
  const jog = step(spawnWalker(map), moving, map, dt);
  const actor = spawnWalker(map);
  const fast = step(actor, { ...moving, sprint: true }, map, dt);
  assert.ok(Math.abs(jog - 4.2) < 1e-9);
  assert.ok(Math.abs(fast - 6.7) < 1e-9);
  const still = { ...walking, side: 0, forward: 0 };
  for (let tick = 1; tick < 899; tick++) step(actor, still, map, dt);
  assert.ok(actor.sprintRemaining > 0);
  assert.ok(Math.abs(step(actor, moving, map, dt) - fast) < 1e-9);
  assert.equal(actor.sprintRemaining, 0);
  assert.equal(actor.sprintRecovery, 10);
  assert.ok(Math.abs(step(actor, { ...moving, sprint: true }, map, dt) - jog) < 1e-9);
  for (let tick = 1; tick < 600; tick++) step(actor, still, map, dt);
  assert.equal(actor.sprintRecovery, 0);
  assert.ok(Math.abs(step(actor, { ...moving, sprint: true }, map, dt) - fast) < 1e-9);
});

test("jump rises, peaks and lands once, and a save restores the exact airborne sprint state", () => {
  const actor = spawnWalker(map);
  actor.cameraDistance = 8;
  const still = { ...walking, side: 0, forward: 0 };
  step(actor, { ...still, jump: true, sprint: true }, map, dt);
  assert.ok(jumpHeight(actor) > 0);
  const heights = [jumpHeight(actor)];
  for (let tick = 1; tick < 21; tick++) {
    step(actor, { ...still, jump: tick === 5 }, map, dt);
    heights.push(jumpHeight(actor));
  }
  assert.ok(heights.every((height, index) => index === 0 || height > heights[index - 1]));
  assert.ok(jumpHeight(actor) > 0.63);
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

test("an airborne sprint cannot cross the NOVAT wall", () => {
  const actor = spawnWalker(map);
  follow(actor, novat);
  const towardsWall = motionTowards(actor, [205, actor.z]);
  for (let tick = 0; tick < 300; tick++) advance(actor, towardsWall);
  const x = actor.x;
  for (let tick = 0; tick < 50; tick++) {
    step(actor, { ...towardsWall, sprint: tick === 0, jump: tick === 0 }, map, dt);
    assert.ok(map.open(actor.x, actor.z));
    assert.ok(actor.x < 202.2);
  }
  assert.equal(actor.x, x);
});

test("both map arrows follow body yaw and remain anchored during zoom", () => {
  const actor = spawnWalker(map);
  const turns: number[] = [];
  const anchors: Point[] = [];
  const context = new Proxy({
    rotate: (value: number) => turns.push(value),
    translate: (x: number, y: number) => anchors.push([x, y]),
  }, { get: (target, property) => Reflect.get(target, property) ?? (() => {}) });
  for (const wide of [false, true]) {
    const canvas = { width: 244, height: 164, getContext: () => context } as unknown as HTMLCanvasElement;
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      actor.yaw = yaw;
      actor.cameraYaw = yaw + 0.75;
      paintMap(canvas, world, actor, wide, null);
      actor.cameraYaw -= 1.4;
      paintMap(canvas, world, actor, wide, null, 2);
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
  }
});

test("city restore validates activities before swapping and opens the mapped station pocket", async () => {
  const root = new URL("file:///siberian-kino/world/");
  const read = (path: string) => readFileSync("apps/web/public/world/" + path, "utf8");
  const district = await loadStreamedSquare(new URL("p2/manifest.json", root), {
    fetch: async (input) => new Response(read(new URL(String(input)).pathname.slice(root.pathname.length))),
  });
  const { starterCar, edges } = JSON.parse(read("p2/driving.json")) as {
    starterCar: { id: string; position: Point; headingDeg: number };
    edges: DrivingRoad[];
  };
  const network = JSON.parse(read("p3/transit.json")) as PassengerNetwork;
  const pocket = new StreetMap(JSON.parse(read("p3/metro-krasnyi-6.json")) as Square);
  const city = createCitySession(district, pocket, network, starterCar, edges);
  const actor = spawnWalker(district.streetMap);
  const traffic = { trafficStep() {}, trafficObstacles: () => [], reseatTraffic() {} };
  const car = city.driving();
  const initial = createSnapshot({ ...actor, locale: "ru", worldRelease: "p2-test-world", driving: car });
  assert.ok(city.prepare(initial));
  assert.equal(city.prepare({ ...initial, driving: { ...car, vehicleId: "another-car" } }), null);
  assert.equal(city.prepare({ ...initial, driving: { ...car, occupied: true } }), null);
  assert.deepEqual(city.driving(), car);
  assert.equal(city.passenger().zone, "street");

  const [x, z] = network.metro.stops[1].streetSpawn!;
  Object.assign(actor, { x, z });
  assert.equal(city.surfaceAt(actor), pocket);
  assert.equal(city.interact(actor, traffic), "enter-metro");
  assert.equal(city.passenger().station, 1);
  const saved = createSnapshot({ ...initial, ...actor, passenger: city.passenger() });
  const loaded = city.prepare(parseSave(exportSave(saved)));
  assert.ok(loaded);
  city.restore(loaded, actor, traffic);
  assert.equal(city.interact(actor, traffic), "exit-street");
  assert.deepEqual([actor.x, actor.z], [x, z]);
  assert.equal(city.surfaceAt(actor), pocket);
});
