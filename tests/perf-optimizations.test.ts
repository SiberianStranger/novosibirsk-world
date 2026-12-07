import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachContactBody, canAdvanceFootprint, overlapContact, type DrivingContactBody } from '../packages/simulation/planar-contact';
import { createJunctionTraffic, occupiedTrafficZones, type TrafficPath } from '../packages/simulation/driving';
import { createScheduledBusTraffic } from '../packages/simulation/scheduled-buses';
import { makeNetworkBusRoutes, type PublicTransitNetwork } from '../packages/simulation/network-bus-routes';
import { environmentQuality } from '../packages/render/weather/environment-state';
import { CityRigidPhysics } from '../packages/simulation/city-rigid-physics';
import { initRigidPhysics, RigidWorld } from '../packages/simulation/rigid-world';
import { RailInfrastructure, type RailNetworkData } from '../packages/world/rail-infrastructure';
import { StreetMap, type Point, type Square } from '../packages/world/area';
import type { ScheduledBusRoute } from '../packages/simulation/city-traffic';

function makeBody(x: number, z: number): DrivingContactBody {
  return {
    x, z, velocityX: 0, velocityZ: 0, yawRate: 0,
    inverseMass: 1 / 1200, inverseInertia: 1 / 2000, restitution: 0.2,
    applyImpulse() {},
  };
}

function straightPath(length: number, xOffset = 0, zStart = 0, endsAtBoundary = true): TrafficPath {
  return {
    length,
    crossings: [],
    endsAtBoundary,
    at(distance: number) {
      const clamped = Math.max(0, Math.min(length, distance));
      return { x: xOffset, z: zStart + clamped, yaw: 0 };
    },
    speedLimitAt: () => 14,
  };
}

test('AttachedDisc tracks live body movement, preserves metadata, and maintains footprint contact invariants', () => {
  const body = makeBody(10, 20);
  const discs = attachContactBody([
    { x: 10, z: 18.5, radius: 0.9, yieldMargin: 0.4, trafficId: 'car/1' },
    { x: 10, z: 21.5, radius: 0.9, yieldMargin: 0.4, trafficId: 'car/1' },
  ], body);

  body.x = 12.5;
  body.z = 23.0;
  assert.equal(discs[0].x, 12.5);
  assert.equal(discs[0].z, 21.5);
  assert.equal(discs[1].z, 24.5);
  assert.equal(discs[0].yieldMargin, 0.4);
  assert.equal(discs[0].trafficId, 'car/1');
  discs[0].trafficId = 'tagged';
  body.x = 14.0;
  assert.equal(discs[0].x, 14.0);
  assert.equal(discs[0].trafficId, 'tagged');
  body.x = 12.5;
  discs[0].trafficId = 'car/1';

  const staticWall = [{ x: 12.5, z: 26.0, radius: 0.9 }];
  const overlappingBefore = [{ x: 12.5, z: 24.5, radius: 0.9 }];
  const deeper = [{ x: 12.5, z: 24.8, radius: 0.9 }];
  const separating = [{ x: 12.5, z: 24.3, radius: 0.9 }];

  assert.equal(canAdvanceFootprint(overlappingBefore, deeper, staticWall), false);
  assert.equal(canAdvanceFootprint(overlappingBefore, separating, staticWall), true);
  assert.equal(canAdvanceFootprint(overlappingBefore, deeper, discs, body), true);

  const pedObstacle = { x: 12.5, z: 24.6, radius: 0.4, pedestrian: true };
  const solidObstacle = { x: 12.5, z: 25.8, radius: 0.9 };
  const hitAll = overlapContact(overlappingBefore, [solidObstacle, pedObstacle]);
  assert.ok(hitAll && hitAll.other === pedObstacle);
  const hitSolid = overlapContact(overlappingBefore, [solidObstacle, pedObstacle], undefined, undefined, true);
  assert.ok(hitSolid && hitSolid.other === solidObstacle);
  const hitSeparating = overlapContact(separating, [solidObstacle], undefined, overlappingBefore);
  assert.equal(hitSeparating, undefined);
});

test('driving probe sphere-tracing detects both pedestrians and lead vehicles without skipping them', () => {
  const path = straightPath(120, 0, 0, true);
  const pedTraffic = createJunctionTraffic([{ path, distance: 5, cruise: 13.8, speed: 12 }], []);

  // Place a narrow pedestrian 24 m ahead; car must brake before reaching z=29.
  const pedestrian = [{ x: 0, z: 29, radius: 0.35, pedestrian: true }];
  for (let i = 0; i < 240; i++) pedTraffic.step(1 / 60, pedestrian);
  const afterPed = pedTraffic.states()[0];
  assert.ok(afterPed.z < 27.2, `expected car to stop before pedestrian at z=29, got z=${afterPed.z}`);
  assert.ok(afterPed.speed < 0.2, `expected car to brake for pedestrian, got speed=${afterPed.speed}`);

  // Separate traffic run with a stationary solid vehicle obstacle 30 m ahead.
  const leadTraffic = createJunctionTraffic([{ path, distance: 5, cruise: 13.8, speed: 12 }], []);
  const lead = [{ x: 0, z: 35, radius: 0.85, trafficId: 'blocker' }];
  for (let i = 0; i < 540; i++) leadTraffic.step(1 / 60, lead);
  const afterLead = leadTraffic.states()[0];
  assert.ok(afterLead.z < 33.0, `expected car to stop behind lead at z=35, got z=${afterLead.z}`);
  assert.ok(afterLead.speed < 0.2, `expected car to stop behind lead, got speed=${afterLead.speed}`);
});

test('occupiedTrafficZones returns empty outside junctions and exact ids inside crossing windows', () => {
  const path: TrafficPath = {
    ...straightPath(100),
    crossings: [
      { distance: 40, stop: 30, clear: 52, phase: 0, junction: 7 },
      { distance: 70, stop: 60, clear: 80, phase: 1, junctions: [11, 12] },
    ],
  };
  assert.deepEqual(occupiedTrafficZones(path, 10), []);
  assert.deepEqual(occupiedTrafficZones(path, 35).map(z => z.junction), [7]);
  assert.deepEqual(occupiedTrafficZones(path, 65).map(z => z.junction), [11, 12]);
  assert.deepEqual(occupiedTrafficZones(path, 90), []);
});

test('scheduled buses maintain liveSlots, extraFleetLimit, obstacles, and claim/restore parity', () => {
  const corePath = straightPath(300, 0, 0, true);
  const coreRoute: ScheduledBusRoute = {
    relation: 1,
    routeNumber: '8',
    destination: 'Centre',
    stations: [60, 200],
    stopNames: ['A', 'B'],
    initial: [10],
    path: corePath,
  };
  const extraRoutes: ScheduledBusRoute[] = Array.from({ length: 20 }, (_, i) => {
    const laneX = 30 + i * 25;
    const p = straightPath(400, laneX, 0, true);
    return {
      relation: 100 + i,
      routeNumber: String(20 + i),
      destination: `Extra ${i}`,
      stations: [100, 300],
      stopNames: ['Start', 'End'],
      initial: [0],
      path: p,
      dispatch: (observer) => Math.hypot(observer.x - laneX, observer.z - 100) < 600 ? 10 : undefined,
    };
  });

  const buses = createScheduledBusTraffic([coreRoute, ...extraRoutes], () => false);
  // Without observer, only core bus should run while extra routes remain dormant.
  for (let i = 0; i < 60; i++) buses.step(1 / 60, []);
  const noObserverActive = buses.frames().filter(f => f.active);
  assert.equal(noObserverActive.length, 1);
  assert.equal(noObserverActive[0].routeNumber, '8');
  assert.equal(buses.obstacles().length, 5);

  // With observer near extra routes (at least 135 m from spawn z=10), extra fleet caps at 14 (+1 core = 15 active).
  for (let i = 0; i < 90; i++) buses.step(1 / 60, [], { x: 200, z: 220 });
  const withObserverActive = buses.frames().filter(f => f.active);
  assert.equal(withObserverActive.length, 15);
  assert.equal(buses.obstacles().length, 15 * 5);

  // Claiming slot 0 removes it from liveSlots/obstacles; reset restores clean state.
  assert.equal(buses.claim(0), true);
  assert.equal(buses.obstacles().length, 14 * 5);

  buses.reset();
  assert.equal(buses.obstacles().length, 0);
  buses.restoreClaim(0);
  assert.equal(buses.obstacles().length, 0);
  assert.equal(buses.frames()[0].active, false);
});

test('network bus polyline sequential hint matches exact forward, reverse, and random queries', () => {
  const network: PublicTransitNetwork = {
    schemaVersion: 1,
    crs: 'EPSG:32644',
    origin: { easting: 622720, northing: 6099712 },
    stops: [
      { id: 's1', name: 'Stop 1', position: [10, 50], kind: 'platform', modes: ['bus'] },
      { id: 's2', name: 'Stop 2', position: [120, 260], kind: 'platform', modes: ['bus'] },
    ],
    routes: [
      {
        id: 'relation/999001',
        mode: 'bus',
        ref: '99',
        to: 'Stop 2',
        partial: false,
        path: [[0, 0], [0, 100], [50, 180], [120, 260], [200, 300], [320, 310]],
        stopIds: ['s1', 's2'],
        roadStopPositions: [[0, 50], [120, 260]],
      },
    ],
  };
  const routes = makeNetworkBusRoutes(network, [], []);
  assert.equal(routes.length, 1);
  const { path } = routes[0];
  const samples = Array.from({ length: 41 }, (_, i) => (path.length * i) / 40);
  const forward = samples.map(d => ({ pose: path.at(d), limit: path.speedLimitAt?.(d) }));
  const reverse = [...samples].reverse().map(d => ({ pose: path.at(d), limit: path.speedLimitAt?.(d) })).reverse();
  const scrambledOrder = [20, 0, 40, 3, 37, 15, 29, 1, 39, 11, 24, 7, 33];
  for (let i = 0; i < samples.length; i++) {
    assert.deepEqual(reverse[i], forward[i]);
  }
  for (const idx of scrambledOrder) {
    assert.deepEqual({ pose: path.at(samples[idx]), limit: path.speedLimitAt?.(samples[idx]) }, forward[idx]);
  }
});

test('environment quality tiers bound sun shadow refresh rates monotonically', () => {
  assert.ok(environmentQuality.low.sunHz <= environmentQuality.medium.sunHz);
  assert.ok(environmentQuality.medium.sunHz <= environmentQuality.high.sunHz);
  assert.ok(environmentQuality.medium.sunHz <= 4);
  assert.ok(environmentQuality.high.sunHz <= 8);
});

test('CityRigidPhysics frame cache reuses identical snapshots and invalidates on external body mutation', async () => {
  await initRigidPhysics();
  const origin: Point = [0, 0];
  const world: Square = {
    id: 'frame-cache-test', schemaVersion: 1, bounds: { minX: -120, minZ: -120, maxX: 120, maxZ: 120 },
    spawn: { position: origin, headingDeg: 0 }, roads: [], paths: [], buildings: [], points: [], surfaces: [],
    landmarks: Object.fromEntries(['monument', 'novat', 'metro'].map(id => [id, { position: origin, label: id }])) as Square['landmarks'],
  };
  const map = new StreetMap(world);
  const physics = new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), undefined, () => 'asphalt');
  try {
    physics.begin({ x: 0, z: 0 });
    physics.guide('ambient/0', { x: 0, z: 0, yaw: 0, speed: 0 }, undefined);
    physics.step(1 / 60);
    const first = physics.frame('ambient/0');
    const second = physics.frame('ambient/0');
    assert.ok(first);
    assert.equal(second, first, 'repeated frame() without state change should return cached frame');

    const body = physics.engine.vehicles.find(v => v.id === 'ambient/0')!.body;
    body.setLinvel({ x: 0, y: 0, z: 3.5 }, true);
    const mutated = physics.frame('ambient/0');
    assert.ok(mutated && mutated !== first);
    assert.ok(Math.abs(mutated.velocity.z - 3.5) < 1e-4);
  } finally {
    physics.engine.dispose();
  }
});

test('interrupted ragdoll rise with continuous steering clears moveBeforeRise and stands up', async () => {
  await initRigidPhysics();
  const world = new RigidWorld();
  try {
    world.addGround({ center: { x: 0, y: -0.5, z: 0 }, size: { x: 80, y: 1, z: 80 } });
    const ped = world.addPedestrian('player', { x: 0, y: 0, z: 0, yaw: Math.PI / 2 });
    ped.mode = 'falling';
    for (let i = 0; i < 60; i++) world.step(1 / 60);
    // Simulate an interrupted rise while the player holds forward steering continuously.
    ped.mode = 'falling';
    ped.age = 0.5;
    ped.quiet = 0;
    ped.getUp = undefined;
    ped.moveBeforeRise = true;
    const pos = ped.body.translation();
    ped.escapeOrigin = { x: pos.x, y: pos.y, z: pos.z };
    let sawRising = false, sawStanding = false;
    for (let i = 0; i < 600; i++) {
      ped.target = { x: 4, y: 0, z: 0 };
      world.step(1 / 60);
      if (ped.mode === 'rising') sawRising = true;
      if (sawRising && ped.mode === 'standing') { sawStanding = true; break; }
    }
    assert.ok(sawRising, `expected ragdoll to enter rising under continuous steering, stuck in ${ped.mode}`);
    assert.ok(sawStanding, 'expected ragdoll to complete recovery to standing');
  } finally {
    world.dispose();
  }
});

test('polyline rail platform triangulation stays planar across curved sloped segments', () => {
  const data: RailNetworkData = {
    schemaVersion: 1,
    epoch: 'test',
    nodes: {
      '1': [0, 0],
      '2': [0, 150],
      '3': [2, 170],
      '4': [4, 210],
    },
    ways: [[100, 1520, 'contact', 3000, 'ground', 0, [1, 2, 3, 4]]],
    platforms: [['way/test-strip', null, null, '0.8', null, [[2.5, 0], [2.5, 150], [4.5, 170], [6.5, 210]]]],
    stations: [],
    switches: [],
    crossings: [],
  };
  // Non-linear longitudinal grade with a crest at z=150 (matching Berdsk geometry).
  const ground = (_x: number, z: number) => z <= 150 ? -15 + (z / 150) * 1.5 : -13.5 - ((z - 150) / 60) * 0.4;
  const infra = new RailInfrastructure(data, ground);
  const plat = infra.platforms.get('way/test-strip')!;
  const left = infra.platformAt(1.5, 80);
  const mid = infra.platformAt(2.5, 80);
  const right = infra.platformAt(3.5, 80);
  assert.ok(left && mid && right && left.platform === plat);
  assert.ok(Math.abs(left.y - mid.y) < 0.01, `expected flat cross-section, got left=${left.y} mid=${mid.y}`);
  assert.ok(Math.abs(right.y - mid.y) < 0.01, `expected flat cross-section, got right=${right.y} mid=${mid.y}`);
});
