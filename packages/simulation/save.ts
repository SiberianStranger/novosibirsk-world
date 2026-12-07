import { mi2, type AircraftState } from './aircraft';
import { CAMERA_DISTANCE, jumpLimit, SPRINT_DURATION, SPRINT_RECOVERY, SPRINT_SPEED, type Walker } from "./walk";
import { readDrivingDynamics, starterCar } from "./car-physics";
import { isVazModel } from "./vaz-profiles";
import type { DrivingSnapshot } from "./driving";
import type { PassengerSnapshot } from "./passenger";
import { readRailPassengerSave } from './rail-passenger-save';
import type { RailPassengerSave } from './rail-boarding';
import { readTramRide, type TramRideSave } from "./tram";
import { readBusDriveState } from "./bus-driving";
import { readAmbientBus } from "./scheduled-buses";
import { readRigidCheckpoint, readRigidVehicle, readRigidWalker, type RigidWalkerCheckpoint } from "./rigid-checkpoint";
import { streetLevels } from "../world/street-levels";
import type { VehicleDeck } from "./traffic-car-body";
import type { EnvironmentSettings } from "../render/weather/environment-state";

export const SAVE_FORMAT = "novosibirsk-world.save";
export const SAVE_SCHEMA_VERSION = 2;
export const SAVE_RULES_VERSION = 2;
export const MAX_SAVE_BYTES = 8 * 1024 * 1024;

export type SaveLocale = "ru" | "en";
type SavedEnvironment = Pick<EnvironmentSettings, "minuteOfDay" | "mode" | "running">;

export interface SaveState {
  worldRelease: string;
  x: number;
  z: number;
  velocityX?: number;
  velocityZ?: number;
  yaw: number;
  cameraYaw: number;
  cameraPitch: number;
  cameraDistance: number;
  jumpElapsed: number;
  jumpOrigin?: number;
  flightBase?: number;
  dropping?: true;
  vehicleDeck?: VehicleDeck;
  rigidWalker?: RigidWalkerCheckpoint;
  sprintRemaining: number;
  sprintRecovery: number;
  tick: number;
  locale: SaveLocale;
  driving?: DrivingSnapshot | null;
  parkedCars?: DrivingSnapshot[];
  aircraft?: AircraftState;
  passenger?: PassengerSnapshot | null;
  tramRide?: TramRideSave;
  rail?: RailPassengerSave;
  environment?: SavedEnvironment;
}

export interface SaveSnapshot extends SaveState {
  format: typeof SAVE_FORMAT;
  schemaVersion: typeof SAVE_SCHEMA_VERSION;
  rulesVersion: typeof SAVE_RULES_VERSION;
  savedAt: string;
  velocityX: number;
  velocityZ: number;
  driving: DrivingSnapshot | null;
  passenger: PassengerSnapshot | null;
}

export type SaveErrorCode =
  | "size"
  | "encoding"
  | "json"
  | "format"
  | "schema"
  | "world-release"
  | "data"
  | "read"
  | "storage";

export class SaveError extends Error {
  readonly code: SaveErrorCode;

  constructor(code: SaveErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SaveError";
    this.code = code;
  }
}

export interface SaveStore {
  storeSlot(save: SaveSnapshot): Promise<void>;
  loadSlot(expectedWorldRelease?: string): Promise<SaveSnapshot | null>;
}

const WORLD_COORDINATE_LIMIT = 1_000_000;
const DB_NAME = "novosibirsk-world-saves";
const STORE_NAME = "slots";
const WORLD_RELEASE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/u;
const ACTIVITY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/u;
const UTC_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

function boundedNumber(value: unknown, limit: number, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new SaveError("data", `Invalid save field: ${field}`);
  }
  return value === 0 ? 0 : value;
}

function inRange(value: unknown, min: number, max: number, field: string): number {
  const number = boundedNumber(value, max, field);
  if (number < min) throw new SaveError("data", `Invalid save field: ${field}`);
  return number;
}

function normalizeYaw(value: number): number {
  // A continuous camera can accumulate whole turns during a session.
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return Number.NaN;
  if (Math.abs(value) <= Math.PI) return value;
  const turn = 2 * Math.PI;
  return ((value % turn + 3 * Math.PI) % turn) - Math.PI;
}

function activityRecord(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new SaveError("data", "Invalid activity.");
  return value as Record<string, unknown>;
}

function activityId(value: unknown, field: string) {
  if (typeof value !== "string" || !ACTIVITY_ID.test(value))
    throw new SaveError("data", `Invalid save field: ${field}`);
  return value;
}

function environmentSnapshot(value: unknown): SavedEnvironment | undefined {
  if (value === undefined) return;
  const record = activityRecord(value);
  const mode = record?.mode;
  const minuteOfDay = record?.minuteOfDay;
  const running = record?.running;
  if ((mode !== 'clear' && mode !== 'cloudy' && mode !== 'rain' && mode !== 'fog') ||
      typeof minuteOfDay !== 'number' || !Number.isFinite(minuteOfDay) || minuteOfDay < 0 || minuteOfDay >= 1440 ||
      typeof running !== 'boolean') throw new SaveError('data', 'Invalid time or weather.');
  return { minuteOfDay, mode, running };
}

function drivingSnapshot(value: unknown): DrivingSnapshot | null {
  const record = activityRecord(value);
  if (!record) return null;
  if (typeof record.occupied !== "boolean") throw new SaveError("data", "Invalid vehicle occupancy.");
  const dynamics = record.dynamics === undefined ? null : readDrivingDynamics(record.dynamics);
  const rigid = record.rigid === undefined ? undefined : readRigidCheckpoint(record.rigid);
  if (record.rigid !== undefined && !rigid) throw new SaveError("data", "Invalid rigid-body state.");
  if (record.dynamics !== undefined && !dynamics) throw new SaveError("data", "Invalid vehicle dynamics.");
  const { steeringSide, model } = record;
  if (steeringSide !== undefined && steeringSide !== 'left' && steeringSide !== 'right')
    throw new SaveError("data", "Invalid steering side.");
  if (model !== undefined && !isVazModel(model)) throw new SaveError("data", "Invalid car model.");
  const speed = inRange(record.speed, dynamics ? -starterCar.maxSpeed : -4.2, dynamics ? starterCar.maxSpeed : 15, "driving.speed");
  if (!record.occupied && (speed !== 0 || (dynamics && (dynamics.lateralSpeed !== 0 || dynamics.yawRate !== 0))))
    throw new SaveError("data", "Invalid parked vehicle motion.");
  if (record.coasting !== undefined && (record.coasting !== true || record.occupied))
    throw new SaveError("data", "Invalid unattended vehicle state.");
  return {
    vehicleId: activityId(record.vehicleId, "driving.vehicleId"),
    x: boundedNumber(record.x, WORLD_COORDINATE_LIMIT, "driving.x"),
    z: boundedNumber(record.z, WORLD_COORDINATE_LIMIT, "driving.z"),
    yaw: boundedNumber(record.yaw, Math.PI, "driving.yaw"),
    speed,
    occupied: record.occupied,
    ...(record.coasting ? { coasting: true } : {}),
    ...(model === undefined ? {} : { model }),
    ...(steeringSide ? { steeringSide } : {}),
    ...(dynamics ? { dynamics } : {}),
    ...(rigid ? { rigid } : {}),
  };
}

function aircraftSnapshot(value: unknown): AircraftState | undefined {
  const r = activityRecord(value);
  if (!r) return;
  if (r.id !== mi2.id || typeof r.grounded !== 'boolean' || typeof r.occupied !== 'boolean' || typeof r.running !== 'boolean')
    throw new SaveError('data','Invalid aircraft identity or mode.');
  const n = (key:string, max:number) => boundedNumber(r[key],max,'aircraft.'+key);
  const s = { id:mi2.id, x:n('x',WORLD_COORDINATE_LIMIT), z:n('z',WORLD_COORDINATE_LIMIT), y:n('y',4000),
    yaw:n('yaw',Math.PI), pitch:n('pitch',1.08), roll:n('roll',1.42), rpm:inRange(r.rpm,0,1,'aircraft.rpm'),
    velocityX:n('velocityX',56),velocityZ:n('velocityZ',56),velocityY:n('velocityY',40),
    ...(r.rollRate===undefined?{}:{rollRate:n('rollRate',.53)}),
    ...(r.pitchRate===undefined?{}:{pitchRate:n('pitchRate',8)}),
    ...(r.yawRate===undefined?{}:{yawRate:n('yawRate',1.2)}),
    ...(r.longitudinalCyclic===undefined?{}:{longitudinalCyclic:n('longitudinalCyclic',1)}),
    ...(r.lateralCyclic===undefined?{}:{lateralCyclic:n('lateralCyclic',1)}),
    ...(r.heldCyclic===undefined?{}:{heldCyclic:inRange(r.heldCyclic,0,4,'aircraft.heldCyclic')}),
    ...(r.rotorLoad===undefined?{}:{rotorLoad:inRange(r.rotorLoad,0,23,'aircraft.rotorLoad')}),
    occupied:r.occupied,grounded:r.grounded,running:r.running };
  if (!s.occupied && s.running ||
      Math.hypot(s.velocityX,s.velocityZ)>mi2.maxSpeed+.01)
    throw new SaveError('data','Invalid aircraft motion.');
  return s;
}

function parkedCarSnapshots(value: unknown, active: DrivingSnapshot | null) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 128) throw new SaveError("data", "Invalid parked vehicles.");
  const ids = new Set(active ? [active.vehicleId] : []);
  return value.map((item) => {
    const car = drivingSnapshot(item);
    if (!car || car.occupied || ids.has(car.vehicleId)) throw new SaveError("data", "Invalid parked vehicle.");
    ids.add(car.vehicleId);
    return car;
  });
}

function passengerSnapshot(value: unknown): PassengerSnapshot | null {
  const record = activityRecord(value);
  if (!record) return null;
  const { zone, mode, station, stopRequested, metroOrigin, metroTransfer, squatting } = record;
  if (zone !== "street" && zone !== "passage" && zone !== "platform" && zone !== "onboard" && zone !== "arrived")
    throw new SaveError("data", "Invalid passenger zone.");
  if ((mode !== null && mode !== "bus" && mode !== "metro") || (station !== 0 && station !== 1) ||
      typeof stopRequested !== "boolean")
    throw new SaveError("data", "Invalid passenger mode, station or request.");
  if (squatting !== undefined && (typeof squatting !== "boolean" || mode === null || zone === "street"))
    throw new SaveError("data", "Invalid passenger stance.");
  if (metroOrigin !== undefined && ((metroOrigin !== 0 && metroOrigin !== 1) ||
      mode !== "metro" || (zone !== "onboard" && zone !== "arrived")))
    throw new SaveError("data", "Invalid metro origin.");
  if (metroTransfer !== undefined && ((metroTransfer !== "central" && metroTransfer !== "vestibule") ||
      mode !== "metro" || zone !== "passage"))
    throw new SaveError("data", "Invalid metro transfer.");
  const clock = inRange(record.clock, 0, Number.MAX_SAFE_INTEGER, "passenger.clock");
  const busClock = record.busClock === undefined ? undefined : inRange(record.busClock, 0, clock + 1e-6, "passenger.busClock");
  const bus = record.bus === undefined ? undefined : readBusDriveState(record.bus);
  const serviceBus = record.serviceBus === undefined ? undefined : readRigidVehicle(record.serviceBus);
  const ambientBus = record.ambientBus === undefined ? undefined : readAmbientBus(record.ambientBus);
  if (bus === null || bus?.occupied && zone !== "street")
    throw new SaveError("data", "Invalid bus state.");
  if (record.serviceBus !== undefined && (!serviceBus || bus || mode !== "bus" || zone !== "onboard" && zone !== "arrived"))
    throw new SaveError("data", "Invalid service bus state.");
  if (record.ambientBus !== undefined && (!ambientBus || serviceBus || mode !== "bus" ||
      (zone !== "onboard" && zone !== "arrived") || Math.abs(ambientBus.x) > WORLD_COORDINATE_LIMIT ||
      Math.abs(ambientBus.z) > WORLD_COORDINATE_LIMIT))
    throw new SaveError("data", "Invalid scheduled bus state.");
  return {
    zone, mode, station, stopRequested,
    routeId: record.routeId === null ? null : activityId(record.routeId, "passenger.routeId"),
    clock,
    elapsed: boundedNumber(record.elapsed, Number.MAX_SAFE_INTEGER, "passenger.elapsed"),
    x: boundedNumber(record.x, WORLD_COORDINATE_LIMIT, "passenger.x"),
    z: boundedNumber(record.z, WORLD_COORDINATE_LIMIT, "passenger.z"),
    yaw: boundedNumber(record.yaw, Math.PI, "passenger.yaw"),
    ...(busClock !== undefined ? { busClock } : {}),
    ...(metroOrigin !== undefined ? { metroOrigin } : {}),
    ...(metroTransfer !== undefined ? { metroTransfer } : {}),
    ...(squatting !== undefined ? { squatting } : {}),
    ...(bus ? { bus } : {}),
    ...(serviceBus ? { serviceBus } : {}),
    ...(ambientBus ? { ambientBus } : {}),
  };
}

function validatedSnapshot(value: unknown, expectedWorldRelease?: string): SaveSnapshot {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new SaveError("format", "Expected a save object.");
  }

  const record = value as Record<string, unknown>;
  if (record.format !== SAVE_FORMAT) {
    throw new SaveError("format", "Unrecognized save format.");
  }
  const legacy = record.schemaVersion === 1 && record.rulesVersion === 1;
  if (!legacy && (record.schemaVersion !== SAVE_SCHEMA_VERSION || record.rulesVersion !== SAVE_RULES_VERSION)) {
    throw new SaveError("schema", "Unsupported save schema or rules version.");
  }

  const { worldRelease, locale, tick, savedAt } = record;
  if (typeof worldRelease !== "string" || !WORLD_RELEASE_PATTERN.test(worldRelease)) {
    throw new SaveError("world-release", "Invalid world release identifier.");
  }
  if (expectedWorldRelease !== undefined && worldRelease !== expectedWorldRelease) {
    throw new SaveError("world-release", "This save belongs to a different world release.");
  }
  if (locale !== "ru" && locale !== "en") {
    throw new SaveError("data", "Unsupported save locale.");
  }
  if (typeof tick !== "number" || !Number.isSafeInteger(tick) || tick < 0) {
    throw new SaveError("data", "Invalid simulation tick.");
  }
  if (
    typeof savedAt !== "string" ||
    !UTC_TIMESTAMP_PATTERN.test(savedAt) ||
    !Number.isFinite(Date.parse(savedAt)) ||
    new Date(savedAt).toISOString() !== savedAt
  ) {
    throw new SaveError("data", "Invalid UTC save timestamp.");
  }

  const cameraDistance = legacy
    ? CAMERA_DISTANCE.initial
    : inRange(record.cameraDistance, CAMERA_DISTANCE.min, CAMERA_DISTANCE.max, "cameraDistance");
  const hasVelocity = !legacy && (record.velocityX !== undefined || record.velocityZ !== undefined);
  const velocityX = hasVelocity ? boundedNumber(record.velocityX, SPRINT_SPEED + 1e-9, "velocityX") : 0;
  const velocityZ = hasVelocity ? boundedNumber(record.velocityZ, SPRINT_SPEED + 1e-9, "velocityZ") : 0;
  const jumpOrigin = legacy || record.jumpOrigin === undefined ? undefined : inRange(record.jumpOrigin, 0.01, 2, "jumpOrigin");
  const flightBase = legacy || record.flightBase === undefined ? undefined : boundedNumber(record.flightBase, 1024, "flightBase");
  const dropping = !legacy && record.dropping === true;
  // Regional flight bases use the local terrain elevation. The map-dependent landing check runs when restoring.
  const regionalFlight = flightBase !== undefined && (flightBase < streetLevels.base || flightBase > 3);
  const flightTime = regionalFlight ? jumpLimit(32, dropping) :
    jumpLimit((jumpOrigin ?? 0) + (flightBase === undefined ? 0 : flightBase - streetLevels.base), dropping);
  const jumpElapsed = legacy ? 0 : inRange(record.jumpElapsed, 0, flightTime, "jumpElapsed");
  const sprintRemaining = legacy ? 0 : inRange(record.sprintRemaining, 0, SPRINT_DURATION, "sprintRemaining");
  const sprintRecovery = legacy ? 0 : inRange(record.sprintRecovery, 0, SPRINT_RECOVERY, "sprintRecovery");
  if (jumpElapsed >= flightTime || ((jumpOrigin !== undefined || flightBase !== undefined) && jumpElapsed === 0) ||
      (!legacy && record.dropping !== undefined && (!dropping || jumpOrigin === undefined && flightBase === undefined)) ||
      (sprintRemaining > 0 && sprintRecovery > 0))
    throw new SaveError("data", "Invalid movement state.");
  const driving = legacy ? null : drivingSnapshot(record.driving);
  const parkedCars = parkedCarSnapshots(record.parkedCars, driving);
  const passenger = legacy ? null : passengerSnapshot(record.passenger);
  const tramRide = legacy || record.tramRide === undefined ? undefined : readTramRide(record.tramRide);
  const aircraft = legacy ? undefined : aircraftSnapshot(record.aircraft);
  const rail = legacy || record.rail === undefined ? undefined : readRailPassengerSave(record.rail);
  const environment = legacy ? undefined : environmentSnapshot(record.environment);
  if ((!legacy && record.rail !== undefined && !rail) || rail?.rider &&
      (tramRide || aircraft?.occupied || driving?.occupied || passenger?.bus?.occupied ||
      passenger && passenger.zone !== 'street' || record.rigidWalker || record.vehicleDeck ||
      jumpElapsed || velocityX || velocityZ))
    throw new SaveError('data', 'Invalid railway passenger state.');
  if ((!legacy && record.tramRide !== undefined && !tramRide) || tramRide &&
      (aircraft?.occupied || driving?.occupied || passenger?.bus?.occupied || passenger && passenger.zone !== 'street' ||
      record.rigidWalker || record.vehicleDeck || jumpElapsed || velocityX || velocityZ))
    throw new SaveError('data', 'Invalid tram passenger state.');
  if (aircraft?.occupied && (driving?.occupied || passenger?.bus?.occupied || passenger && passenger.zone !== 'street' ||
      record.rigidWalker || record.vehicleDeck || jumpElapsed || velocityX || velocityZ))
    throw new SaveError('data','Conflicting pilot state.');
  const rigidWalker = legacy || record.rigidWalker === undefined ? undefined : readRigidWalker(record.rigidWalker);
  if ((!legacy && record.rigidWalker !== undefined && !rigidWalker) ||
      (rigidWalker && (driving?.occupied || passenger?.bus?.occupied || passenger && passenger.zone !== 'street')))
    throw new SaveError("data", "Invalid physical walker state.");
  const vehicleDeck = legacy ? undefined : record.vehicleDeck;
  if (vehicleDeck !== undefined && ((vehicleDeck !== "bonnet" && vehicleDeck !== "roof") || !driving || driving.occupied ||
      jumpElapsed > 0 || passenger?.bus?.occupied || passenger && passenger.zone !== "street"))
    throw new SaveError("data", "Invalid standing vehicle deck.");
  const speed = Math.hypot(velocityX, velocityZ);
  if (speed > SPRINT_SPEED + 1e-9 ||
      (speed > 0 && (driving?.occupied || passenger?.bus?.occupied || (passenger && passenger.zone !== "street"))))
    throw new SaveError("data", "Invalid walking velocity.");
  if (driving?.occupied && passenger && passenger.zone !== "street")
    throw new SaveError("data", "Conflicting vehicle and passenger states.");
  if (passenger?.bus?.occupied && driving?.occupied)
    throw new SaveError("data", "Conflicting bus and movement states.");
  if (jumpElapsed > 0 && (driving?.occupied || passenger?.bus?.occupied || (passenger && passenger.zone !== "street")))
    throw new SaveError("data", "Conflicting activity and airborne states.");

  return {
    format: SAVE_FORMAT,
    schemaVersion: SAVE_SCHEMA_VERSION,
    rulesVersion: SAVE_RULES_VERSION,
    worldRelease,
    savedAt,
    tick: tick === 0 ? 0 : tick,
    x: boundedNumber(record.x, WORLD_COORDINATE_LIMIT, "x"),
    z: boundedNumber(record.z, WORLD_COORDINATE_LIMIT, "z"),
    velocityX,
    velocityZ,
    yaw: boundedNumber(record.yaw, Math.PI, "yaw"),
    cameraYaw: boundedNumber(record.cameraYaw, Math.PI, "cameraYaw"),
    cameraPitch: boundedNumber(record.cameraPitch, Math.PI / 2, "cameraPitch"),
    cameraDistance,
    jumpElapsed,
    ...(jumpOrigin === undefined ? {} : { jumpOrigin }),
    ...(flightBase === undefined ? {} : { flightBase }),
    ...(dropping ? { dropping: true } : {}),
    ...(vehicleDeck === undefined ? {} : { vehicleDeck }),
    ...(rigidWalker ? { rigidWalker } : {}),
    sprintRemaining,
    sprintRecovery,
    driving,
    ...(aircraft ? { aircraft } : {}),
    ...(parkedCars.length ? { parkedCars } : {}),
    passenger,
    ...(tramRide ? { tramRide } : {}),
    ...(rail ? { rail } : {}),
    ...(environment ? { environment } : {}),
    locale,
  };
}

export function createSnapshot(state: SaveState & Pick<Walker, "vehicleRide">): SaveSnapshot {
  // Ambient cars have no durable identity across sessions. A saved rider
  // resumes at the same height as a fall while traffic clears that position.
  const ride = state.vehicleRide;
  const attachedToStarter = ride?.vehicleId !== undefined && ride.vehicleId === state.driving?.vehicleId;
  const fall = ride && !attachedToStarter;
  return validatedSnapshot({
    worldRelease: state.worldRelease,
    x: state.x,
    z: state.z,
    velocityX: ride ? 0 : state.velocityX,
    velocityZ: ride ? 0 : state.velocityZ,
    yaw: normalizeYaw(state.yaw),
    cameraYaw: normalizeYaw(state.cameraYaw),
    cameraPitch: state.cameraPitch,
    cameraDistance: state.cameraDistance,
    jumpElapsed: fall ? 1e-8 : state.rigidWalker ? 0 : state.jumpElapsed,
    jumpOrigin: state.rigidWalker ? undefined : state.jumpOrigin,
    flightBase: fall ? ride.height : state.rigidWalker ? undefined : state.flightBase,
    dropping: fall ? true : state.rigidWalker ? undefined : state.dropping,
    vehicleDeck: attachedToStarter ? ride.deck : state.vehicleDeck,
    rigidWalker: ride ? undefined : state.rigidWalker,
    sprintRemaining: state.sprintRemaining,
    sprintRecovery: state.sprintRecovery,
    driving: state.driving,
    aircraft: state.aircraft,
    parkedCars: state.parkedCars,
    passenger: state.passenger,
    tramRide: state.tramRide,
    rail: state.rail,
    environment: state.environment,
    tick: state.tick,
    locale: state.locale,
    format: SAVE_FORMAT,
    schemaVersion: SAVE_SCHEMA_VERSION,
    rulesVersion: SAVE_RULES_VERSION,
    savedAt: new Date().toISOString(),
  });
}

export function parseSave(text: string, expectedWorldRelease?: string): SaveSnapshot {
  if (text.length > MAX_SAVE_BYTES || new TextEncoder().encode(text).length > MAX_SAVE_BYTES) {
    throw new SaveError("size", "The save exceeds 8 MiB.");
  }

  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (cause) {
    throw new SaveError("json", "The save is not valid JSON.", { cause });
  }
  return validatedSnapshot(data, expectedWorldRelease);
}

export function exportSave(save: SaveSnapshot): string {
  return `${JSON.stringify(validatedSnapshot(save), null, 2)}\n`;
}

export async function readSaveFile(file: Blob, expectedWorldRelease?: string): Promise<SaveSnapshot> {
  if (file.size > MAX_SAVE_BYTES) throw new SaveError("size", "The save exceeds 8 MiB.");

  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch (cause) {
    throw new SaveError("read", "The save file couldn't be read.", { cause });
  }
  if (bytes.byteLength > MAX_SAVE_BYTES) throw new SaveError("size", "The save exceeds 8 MiB.");

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new SaveError("encoding", "The save file is not UTF-8.", { cause });
  }
  return parseSave(text, expectedWorldRelease);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const fail = (cause?: unknown) =>
      reject(new SaveError("storage", "The save database couldn't be opened.", { cause }));
    let request: IDBOpenDBRequest;
    try {
      request = globalThis.indexedDB.open(DB_NAME, 1);
    } catch (cause) {
      fail(cause);
      return;
    }
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      fail();
    };
    request.onerror = () => fail(request.error);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) database.close();
      else resolve(database);
    };
  });
}

async function withSlots<T>(
  mode: IDBTransactionMode,
  operation: (slots: IDBObjectStore, complete: (result: T) => void) => void,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      let result: T;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new Error("Save transaction aborted."));
      operation(transaction.objectStore(STORE_NAME), (value) => { result = value; });
    });
  } catch (cause) {
    throw new SaveError("storage", "The save transaction couldn't be completed.", { cause });
  } finally {
    database.close();
  }
}

function parseSlot(raw: unknown, expectedWorldRelease?: string): SaveSnapshot {
  if (typeof raw !== "string") throw new SaveError("format", "Invalid save slot data.");
  return parseSave(raw, expectedWorldRelease);
}

function selectSlot(
  current: unknown,
  previous: unknown,
  expectedWorldRelease?: string,
  accepts?: (save: SaveSnapshot) => boolean,
): SaveSnapshot | null {
  let firstError: SaveError | undefined;
  for (const raw of [current, previous]) {
    if (raw === undefined) continue;
    try {
      const save = parseSlot(raw, expectedWorldRelease);
      if (accepts && !accepts(save)) throw new SaveError("data", "Invalid saved game state.");
      return save;
    } catch (error) {
      if (!(error instanceof SaveError)) throw error;
      firstError ??= error;
    }
  }
  if (firstError) throw firstError;
  return null;
}

export async function storeSlot(save: SaveSnapshot, replace = false): Promise<void> {
  const encoded = exportSave(save);
  return withSlots("readwrite", (slots) => {
    if (replace) {
      slots.delete("previous");
      slots.put(encoded, "current");
      return;
    }
    const current = slots.get("current");
    current.onsuccess = () => {
      if (typeof current.result === "string") {
        let validCurrent = false;
        try {
          parseSlot(current.result);
          validCurrent = true;
        } catch {
          // Preserve the previous slot when current is damaged.
        }
        if (validCurrent) slots.put(current.result, "previous");
      }
      slots.put(encoded, "current");
    };
  });
}

export async function loadSlot(
  expectedWorldRelease?: string,
  accepts?: (save: SaveSnapshot) => boolean | Promise<boolean>,
): Promise<SaveSnapshot | null> {
  const slots = await withSlots<[unknown, unknown]>("readonly", (store, complete) => {
    const current = store.get("current");
    const previous = store.get("previous");
    previous.onsuccess = () => complete([current.result, previous.result]);
  });
  let firstError: unknown;
  for (const raw of slots) {
    if (raw === undefined) continue;
    try {
      const save = parseSlot(raw, expectedWorldRelease);
      if (!accepts || await accepts(save)) return save;
      firstError ??= new SaveError("data", "Invalid saved game state.");
    } catch (error) { firstError ??= error; }
  }
  if (firstError) throw firstError;
  return null;
}

export function createTemporarySaveStore(): SaveStore {
  let current: string | undefined;
  let previous: string | undefined;
  return {
    async storeSlot(save) {
      const encoded = exportSave(save);
      previous = current;
      current = encoded;
    },
    async loadSlot(expectedWorldRelease) {
      return selectSlot(current, previous, expectedWorldRelease);
    },
  };
}
