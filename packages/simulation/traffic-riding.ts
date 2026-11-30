import type { StreetMap } from '../world/area';
import type { DrivePoint, DrivingFrame, DrivingObstacle } from './driving';
import type { RigidCheckpoint } from './rigid-checkpoint';
import { sedan } from './car-ground';
import { fromTrafficLocal, rideBodyTop, rideDeck, starterDeck, toTrafficLocal, trafficBodyScale, trafficDeck, trafficShellHalfWidth,
  type RideCarFrame, type TrafficCarFrame, type VehicleDeck } from './traffic-car-body';
import { advanceWalker, angle, clearFlight, JUMP_DURATION, jumpLimit, SPRINT_SPEED, step, walkerFeetHeight, WALK_SPEED, type Motion, type Walker } from './walk';

const radius = 0.28;
const standingGrip = 5.1;
const squatGrip = 6.4;

function carrierVelocity(frame: TrafficCarFrame & { rigid?: RigidCheckpoint }, point: DrivePoint = frame, height = 0, yawRate = 0): DrivePoint {
  const dx = point.x - frame.x, dz = point.z - frame.z;
  if (frame.physical) {
    const { velocity, spin, position } = frame.physical, dy = height - position.y;
    return { x: velocity.x + spin.y * dz - spin.z * dy, z: velocity.z + spin.x * dy - spin.y * dx };
  }
  if (frame.rigid) {
    const { velocity, angularVelocity: spin, y } = frame.rigid, dy = height - y;
    return { x: velocity.x + spin.y * dz - spin.z * dy, z: velocity.z + spin.x * dy - spin.y * dx };
  }
  return { x: frame.speed * Math.sin(frame.yaw) + yawRate * dz, z: frame.speed * Math.cos(frame.yaw) - yawRate * dx };
}

export function walkerMeetsCarBody(frame: RideCarFrame, index: number, x: number, z: number, feet: number, clearance = radius) {
  const top = rideBodyTop(frame, index, x, z, clearance);
  if (top === undefined || top <= feet) return false;
  const rise = top - feet;
  if (rise >= clearance) return true;
  // The rounded foot of a vertical capsule narrows toward the sole. A low
  // edge meets that part of the capsule before it reaches the full-width side.
  const atEdge = Math.sqrt(rise * (2 * clearance - rise));
  return (rideBodyTop(frame, index, x, z, atEdge) ?? -Infinity) > feet;
}

export function unstableTrafficRide(previous: TrafficCarFrame, frame: TrafficCarFrame, dt: number) {
  const before = carrierVelocity(previous), after = carrierVelocity(frame);
  return Math.hypot(after.x - before.x, after.z - before.z) > standingGrip * dt;
}

export function createTrafficRiding(map: StreetMap) {
  let contact: { index: number; x: number; z: number; frame: RideCarFrame; velocity: DrivePoint; unstableFor: number } | undefined;
  let release: (DrivePoint & { knockedOff: boolean }) | undefined;
  let departing: number | undefined;
  let lastClear: DrivePoint | undefined;

  const ground = (x: number, z: number) => map.elevation(x, z);
  const overlaps = (x: number, z: number, clearance: number, body: DrivingObstacle) =>
    (x - body.x) ** 2 + (z - body.z) ** 2 < (clearance + body.radius) ** 2;
  function sweep(a: DrivePoint, b: DrivePoint, open: (x: number, z: number) => boolean) {
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.12));
    for (let i = 1; i <= count; i++)
      if (!open(a.x + (b.x - a.x) * i / count, a.z + (b.z - a.z) * i / count)) return false;
    return true;
  }

  function beginFlight(p: Walker, worldHeight: number, dropping: boolean) {
    if (contact) departing = contact.index;
    contact = undefined;
    delete p.vehicleRide;
    p.flightBase = worldHeight;
    if (dropping) {
      p.dropping = true;
      // Start falling on this tick without issuing a new jump request.
      p.jumpElapsed = 1e-8;
    }
  }

  function attach(p: Walker, frame: RideCarFrame, index: number, deck: { deck: VehicleDeck; height: number }) {
    clearFlight(p);
    p.velocityX = p.velocityZ = 0;
    contact = { index, ...toTrafficLocal(frame, p.x, p.z), frame: { ...frame }, velocity: carrierVelocity(frame, p, deck.height), unstableFor: 0 };
    p.vehicleRide = { index, ...deck, ...('telemetry' in frame ? { vehicleId: frame.vehicleId } : {}) };
    departing = undefined;
  }

  function restoreStarter(p: Walker, frame: DrivingFrame) {
    const deck = !frame.occupied && starterDeck(frame, p.x, p.z);
    if (deck) attach(p, { ...frame, active: true }, -1, deck);
  }

  function attachAmbient(p: Walker, frame: TrafficCarFrame, index: number) {
    const deck = trafficDeck(frame, index, p.x, p.z);
    if (!deck) return false;
    attach(p, frame, index, deck);
    return true;
  }

  function setVelocity(p: Walker, vx: number, vz: number, knockedOff = false) {
    release = { x: vx, z: vz, knockedOff };
    const limit = Math.min(1, SPRINT_SPEED / (Math.hypot(vx, vz) || 1));
    p.velocityX = vx * limit;
    p.velocityZ = vz * limit;
  }

  function sideExit(p: DrivePoint, frame: RideCarFrame, index: number, lead: number,
    canExit: (x: number, z: number) => boolean) {
    const local = toTrafficLocal(frame, p.x, p.z);
    const width = 'telemetry' in frame ? sedan.bodyHalfWidth : trafficShellHalfWidth * trafficBodyScale(index)[0];
    const preferred = local.x >= 0 ? 1 : -1;
    for (const side of [preferred, -preferred]) {
      const x = side * (width + radius + 0.24);
      const landing = fromTrafficLocal(frame, x, local.z + lead);
      if (sweep(p, landing, canExit)) return landing;
    }
    return undefined;
  }

  function update(p: Walker, input: Motion, dt: number, ambient: readonly TrafficCarFrame[], obstacles: readonly DrivingObstacle[], starter?: DrivingFrame) {
    release = undefined;
    const frames: readonly RideCarFrame[] = starter && !starter.occupied && Math.hypot(starter.x - p.x, starter.z - p.z) < 6
      ? [...ambient, { ...starter, active: true }] : ambient;
    const fixed = obstacles.filter(body => body.trafficIndex === undefined || !ambient[body.trafficIndex]?.active);
    const staticOpen = (x: number, z: number, clearance = radius) =>
      map.walkingOpen(x, z, ground(x, z), clearance) && !fixed.some(body => overlaps(x, z, clearance, body));
    const clearAtGrade = (x: number, z: number, except?: number) => staticOpen(x, z) &&
      !frames.some((frame, index) => index !== except && frame.active && rideBodyTop(frame, index, x, z, radius) !== undefined);

    if (contact && p.vehicleRide) {
      const { frame: previous, x, z } = contact;
      const index = 'telemetry' in previous ? ambient.length : contact.index;
      contact.index = index;
      const frame = frames[index];
      const height = p.vehicleRide.height;
      const next = frame?.active ? fromTrafficLocal(frame, x, z) : undefined;
      const close = next && Math.hypot(next.x - p.x, next.z - p.z) <= Math.max(1.4, 2 * Math.abs(frame.speed) * dt + 0.3);
      if (!next || !close || !sweep(p, next, (px, pz) => clearAtGrade(px, pz, index))) {
        const carried = contact.velocity;
        beginFlight(p, height, true);
        setVelocity(p, carried.x, carried.z, true);
      } else {
        const yawChange = angle(frame.yaw - previous.yaw);
        const deck = rideDeck(frame, index, next.x, next.z);
        const deckHeight = deck?.height ?? height;
        const carried = carrierVelocity(frame, next, deckHeight, yawChange / dt);
        const acceleration = Math.hypot(carried.x - contact.velocity.x, carried.z - contact.velocity.z) / dt;
        const grip = p.squatting ? squatGrip : standingGrip;
        contact.unstableFor = acceleration > grip ? contact.unstableFor + dt : Math.max(0, contact.unstableFor - 3 * dt);
        const sliding = acceleration > grip * 1.85 || contact.unstableFor > 0.10 ||
          (frame.physical?.upright ?? 1) < 0.84;
        Object.assign(p, next);
        p.yaw = angle(p.yaw + yawChange);
        p.vehicleRide.index = index;
        p.vehicleRide.height = deckHeight;
        contact.frame = { ...frame };
        contact.velocity = carried;
        if (input.jump) {
          beginFlight(p, deckHeight, false);
          const direction = Math.hypot(input.forward, input.side);
          const impulse = direction > 0.025 ? WALK_SPEED / Math.max(1, direction) : 0;
          const sin = Math.sin(p.cameraYaw), cos = Math.cos(p.cameraYaw);
          setVelocity(p, carried.x + (sin * input.forward - cos * input.side) * impulse,
            carried.z + (cos * input.forward + sin * input.side) * impulse);
        } else {
          const dropTime = Math.max(0.18, jumpLimit(deckHeight - ground(p.x, p.z), true));
          const drop = sliding && sideExit(p, frame, index, 0,
            (px, pz) => clearAtGrade(px, pz, index));
          if (drop) {
            beginFlight(p, deckHeight, true);
            setVelocity(p, carried.x + (drop.x - p.x) / dropTime * 1.12,
              carried.z + (drop.z - p.z) / dropTime * 1.12, true);
          } else {
            advanceWalker(p, { ...input, jump: false }, dt);
            return 0;
          }
        }
      }
    }

    if (contact && !p.vehicleRide) contact = undefined;
    const previousHeight = walkerFeetHeight(p, ground(p.x, p.z));
    const wasAirborne = p.jumpElapsed > 0;
    const willDrop = p.dropping;
    if (clearAtGrade(p.x, p.z)) lastClear = { x: p.x, z: p.z };
    function landingOn(frame: RideCarFrame, index: number, x: number, z: number) {
      const deck = rideDeck(frame, index, x, z);
      if (!deck || willDrop || !wasAirborne) return null;
      const carried = carrierVelocity(frame, { x, z }, deck.height);
      if (Math.hypot(p.velocityX - carried.x, p.velocityZ - carried.z) > 7.8) return null;
      const feet = walkerFeetHeight(p, ground(x, z));
      const top = rideBodyTop(frame, index, x, z, radius * 0.62) ?? deck.height;
      // The capsule reaches the higher side of the sloped plate first. Settle
      // onto the actual panel height, within the contact skin around the sole.
      const landingHeight = Math.min(top, deck.height + 0.055);
      return feet <= landingHeight && previousHeight + 0.015 >= deck.height && feet < previousHeight &&
        top <= deck.height + 0.115 ? deck : null;
    }
    const speed = step(p, willDrop ? { ...input, jump: false } : input, {
      open: staticOpen,
      elevation: ground,
      walkingOpen(x, z, feetLimit, clearance = radius) {
        if (ground(x, z) > feetLimit + 1e-6 || !staticOpen(x, z, clearance)) return false;
        const feet = walkerFeetHeight(p, ground(x, z));
        return !frames.some((frame, index) => {
          if (!frame.active || (willDrop && departing === index)) return false;
          if (departing === index && p.jumpElapsed < JUMP_DURATION / 2) {
            const takeoffDeck = rideDeck(frame, index, x, z);
            if (takeoffDeck && feet >= takeoffDeck.height) return false;
          }
          return walkerMeetsCarBody(frame, index, x, z, feet, clearance) && !landingOn(frame, index, x, z);
        });
      },
    }, dt);
    for (const [index, frame] of frames.entries()) {
      if (!frame.active) continue;
      const landed = landingOn(frame, index, p.x, p.z);
      if (!landed || !clearAtGrade(p.x, p.z, index)) continue;
      attach(p, frame, index, landed);
      return 0;
    }
    const groundHeight = ground(p.x, p.z);
    const feet = walkerFeetHeight(p, groundHeight);
    const index = frames.findIndex((frame, i) => {
      if (!frame.active || !walkerMeetsCarBody(frame, i, p.x, p.z, feet)) return false;
      const deck = rideDeck(frame, i, p.x, p.z);
      // A descending foot above an exposed panel still has a valid landing.
      // A higher panel within the shoulder-radius probe can stop advance, but
      // should not eject the character sideways while they are above a deck.
      return !deck || feet < deck.height;
    });
    if (willDrop && departing !== undefined && index === departing) {
      // Keep the feet above the carrier while the lateral impulse takes the
      // capsule off the panel. Falling begins beyond the solid body edge.
      p.flightBase = Math.max(p.flightBase ?? groundHeight, rideBodyTop(frames[index], index, p.x, p.z, radius) ?? groundHeight);
      p.jumpElapsed = 1e-8;
      p.dropping = true;
    } else if (wasAirborne && (index >= 0 || (p.jumpElapsed === 0 && !clearAtGrade(p.x, p.z)))) {
      // Resolve a moving body arriving under a descending capsule. This also
      // covers the compound shell edge where there is no rideable panel.
      const edge = index >= 0 ? sideExit(p, frames[index], index, 0, (x, z) => clearAtGrade(x, z, index)) : undefined;
      if (edge && clearAtGrade(edge.x, edge.z)) Object.assign(p, edge);
      else if (lastClear && Math.hypot(p.x - lastClear.x, p.z - lastClear.z) < 2.3 &&
          clearAtGrade(lastClear.x, lastClear.z) && sweep(p, lastClear, (x, z) => clearAtGrade(x, z, index))) Object.assign(p, lastClear);
      p.velocityX = p.velocityZ = 0;
    }
    if (p.jumpElapsed === 0) departing = undefined;
    return speed;
  }

  return { update, restoreStarter, attachAmbient, released: () => release,
    reset() { contact = departing = lastClear = release = undefined; } };
}
