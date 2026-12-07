import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  MAX_SAVE_BYTES,
  SaveError,
  createSnapshot,
  createTemporarySaveStore,
  exportSave,
  parseSave,
  readSaveFile,
} from "../packages/simulation/save.ts";

const fixture = await readFile(new URL("./fixtures/p1.nsk-save.json", import.meta.url), "utf8");
const world = "p1-test-world";

test("reads a portable fixture, accepts a UTF-8 BOM, and exports a stable shape", async () => {
  const save = parseSave(fixture, world);
  assert.equal(save.tick, 125);
  assert.equal(save.x, -4.125);
  assert.equal(save.locale, "ru");
  assert.equal(save.schemaVersion, 2);
  assert.equal(save.rulesVersion, 2);
  assert.equal(save.cameraDistance, 4.25);
  assert.equal(save.jumpElapsed, 0);
  assert.equal(save.sprintRemaining, 0);
  assert.equal(save.sprintRecovery, 0);
  assert.equal(save.velocityX, 0);
  assert.equal(save.velocityZ, 0);
  assert.equal(save.driving, null);
  assert.equal(save.passenger, null);
  assert.deepEqual(parseSave(exportSave(save), world), save);
  assert.deepEqual(await readSaveFile(new Blob(["\ufeff", fixture]), world), save);
  assert.equal(Object.hasOwn(parseSave(fixture.replace('"tick": 125', '"extra": {}, "tick": 125')), "extra"), false);
});

test("portable weather preserves the clock and conditions without replacing device lighting quality", () => {
  const base = parseSave(fixture);
  assert.equal(base.environment, undefined);
  const environment = { minuteOfDay: 1305.5, mode: 'rain', running: false } as const;
  const display = { ...environment, quality: 'low' };
  const saved = createSnapshot({ ...base, environment: display });
  assert.deepEqual(parseSave(exportSave(saved)).environment, environment);
  for (const patch of [{ minuteOfDay: 1440 }, { mode: 'snow' }, { running: 'false' }])
    assert.throws(() => parseSave(JSON.stringify({ ...base, environment: { ...environment, ...patch } })), {code:'data'});
});

test("portable saves preserve mobility state and reject malformed or conflicting payloads", () => {
  const base = parseSave(fixture);
  const car = { vehicleId: "starter-car", occupied: true, speed: 4, x: -4.125, z: 9, yaw: 0 };
  const ride = { zone: "onboard", mode: "bus", routeId: "bus-8-tsvetnoy", clock: 25,
    elapsed: 3, station: 0, x: 0, z: -0.65, yaw: 0, stopRequested: true } as const;
  const driveSave = createSnapshot({ ...base, driving: car });
  const rideSave = createSnapshot({ ...base, passenger: ride });
  assert.deepEqual(parseSave(exportSave(driveSave)).driving, car);
  assert.deepEqual(parseSave(exportSave(rideSave)).passenger, ride);
  const serviceBus = { x: 72, z: 205, yaw: 0.16, rigid: { y: 1.4, steering: 0.05,
    orientation: { x: 0, y: Math.sin(0.08), z: 0, w: Math.cos(0.08) },
    velocity: { x: 0.8, y: 0.03, z: 5 }, angularVelocity: { x: 0.1, y: 0.02, z: -0.3 } } };
  const physicalRide = createSnapshot({ ...base, passenger: { ...ride, serviceBus } });
  assert.deepEqual(parseSave(exportSave(physicalRide)).passenger?.serviceBus, serviceBus);
  assert.equal(parseSave(exportSave(createSnapshot({ ...base, velocityX: 3, velocityZ: -4 }))).velocityZ, -4);
  for (const patch of [
    { driving: { ...car, vehicleId: "../starter-car" } },
    { driving: { ...car, speed: 16 } },
    { driving: { ...car, occupied: false } },
    { passenger: { ...ride, station: 2 } },
    { passenger: { ...ride, stopRequested: "true" } },
    { passenger: { ...ride, routeId: "/unknown" } },
    { passenger: { ...ride, elapsed: null } },
    { passenger: { ...ride, serviceBus: { ...serviceBus, rigid: { ...serviceBus.rigid, y: Infinity } } } },
    { passenger: { ...ride, mode: "metro", serviceBus } },
    { driving: car, passenger: ride },
    { velocityX: 6, velocityZ: 6 },
    { velocityX: 1, velocityZ: undefined },
    { driving: car, velocityX: 1 },
  ]) assert.throws(() => parseSave(JSON.stringify({ ...base, ...patch })), { code: "data" });
  const { driving, passenger, ...earlierV2 } = base;
  assert.deepEqual(parseSave(JSON.stringify(earlierV2)), base);
});

test("rejects invalid inputs without advancing the simulation", async () => {
  const save = parseSave(fixture);
  assert.throws(() => parseSave(fixture, "different-world"), { code: "world-release" });
  assert.throws(() => parseSave("{"), { code: "json" });
  for (const patch of [
    { format: "other" },
    { schemaVersion: 3 },
    { rulesVersion: 3 },
    { schemaVersion: 1 },
    { worldRelease: "../../data" },
    { x: 1_000_001 },
    { z: "3" },
    { yaw: 4 },
    { cameraYaw: -4 },
    { cameraPitch: 2 },
    { cameraDistance: 1 },
    { cameraDistance: 13 },
    { cameraDistance: undefined },
    { jumpElapsed: -0.2 },
    { jumpElapsed: 0.72 },
    { jumpElapsed: 0.1, jumpOrigin: 2.5 },
    { jumpElapsed: 0.4, jumpOrigin: 0.8, dropping: true },
    { jumpElapsed: 0.12, dropping: true },
    { jumpOrigin: 1.4 },
    { sprintRemaining: 16 },
    { sprintRecovery: -1 },
    { sprintRecovery: 11 },
    { sprintRemaining: 1, sprintRecovery: 1 },
    { tick: Number.MAX_SAFE_INTEGER + 1 },
    { tick: -1 },
    { locale: "xx" },
    { savedAt: "2026-02-31T00:00:00.000Z" },
  ]) {
    assert.throws(() => parseSave(JSON.stringify({ ...save, ...patch })), SaveError);
  }
  assert.throws(() => parseSave(fixture.replace("-4.125", "1e309")), { code: "data" });
  assert.throws(() => parseSave(exportSave(save).replace('"jumpElapsed": 0', '"jumpElapsed": 1e309')), { code: "data" });
  assert.throws(() => parseSave("я".repeat(MAX_SAVE_BYTES / 2 + 1)), { code: "size" });
  await assert.rejects(readSaveFile(new Blob([new Uint8Array([0xc0, 0xaf])])), { code: "encoding" });
  await assert.rejects(readSaveFile(new Blob([new Uint8Array(MAX_SAVE_BYTES + 1)])), { code: "size" });
  const snapshot = createSnapshot({ ...save, yaw: 4 * Math.PI + 0.5 });
  assert.ok(Math.abs(snapshot.yaw - 0.5) < 1e-12);
  assert.equal(snapshot.tick, save.tick);
  assert.equal(snapshot.cameraYaw, save.cameraYaw);
});

test("temporary mode isolates sessions, keeps both slots, and preserves state after a failed write", async () => {
  const session = createTemporarySaveStore();
  const otherSession = createTemporarySaveStore();
  const first = parseSave(fixture);
  const second = createSnapshot({ ...first, worldRelease: "new-test-world", tick: 126 });
  assert.equal(await session.loadSlot(), null);
  await session.storeSlot(first);
  await session.storeSlot(second);
  second.tick = 127;
  assert.equal((await session.loadSlot())?.tick, 126);
  assert.deepEqual(await session.loadSlot(world), first);
  await assert.rejects(session.storeSlot({ ...second, x: Infinity }), { code: "data" });
  assert.equal((await session.loadSlot())?.tick, 126);
  assert.equal(await otherSession.loadSlot(), null);
});

test("corrupted passenger stance throws SaveError and falls back to previous backup slot", () => {
  const base = parseSave(fixture);
  const badStance = JSON.stringify({
    ...base,
    passenger: {
      zone: "street", mode: "bus", routeId: "bus-8-tsvetnoy", clock: 10,
      elapsed: 0, station: 0, x: 0, z: 0, yaw: 0, stopRequested: false, squatting: true,
    },
  });
  assert.throws(() => parseSave(badStance), (err: unknown) => err instanceof SaveError && err.code === "data");
});
