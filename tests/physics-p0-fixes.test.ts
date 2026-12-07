import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import Rapier from 'rapier-rigid';
import { StreetMap, type Square } from '../packages/world/area';
import { cityAirspace } from '../packages/world/airspace';
import { loadStreamedSquare } from '../packages/world/streamed-square';
import { RegionalWorld, type RegionalManifest } from '../packages/world/regional-world';
import { obBridgeLength, obBridgeSection, obBridgeUnderside, obBridges, obRampHeight, obRoadBridges } from '../packages/world/ob-bridges';
import { RailInfrastructure } from '../packages/world/rail-infrastructure';
import { clearAircraft, helicopter, neutralFlight, parkedMi2, type FlightInput } from '../packages/simulation/aircraft';
import { CityPhysicalTerrain } from '../packages/simulation/city-physical-terrain';
import { CityRigidPhysics } from '../packages/simulation/city-rigid-physics';
import { createHumanRagdoll, humanJointMeasurements } from '../packages/simulation/human-ragdoll';
import { createRailRoadCrossings } from '../packages/simulation/rail-road-crossings';
import { readRigidCheckpoint } from '../packages/simulation/rigid-checkpoint';
import {
  initRigidPhysics,
  RigidWorld,
  rigidBus,
  rigidPose,
  rigidSpeed,
  rigidStep,
  rigidVazProfiles,
  rigidVehicleFrame,
  zeroDrive,
} from '../packages/simulation/rigid-world';
import { SaveError, createSnapshot, createTemporarySaveStore, exportSave, parseSave } from '../packages/simulation/save';
import { createScheduledBusTraffic } from '../packages/simulation/scheduled-buses';
import { createTrams, tramModels } from '../packages/simulation/tram';
import { advanceBailout } from '../packages/simulation/bailout';
import { busPoint, urbanBus } from '../packages/simulation/bus-driving';

await initRigidPhysics();

const base = new URL('https://phys-p0.test/world/');
const fetchLocal: typeof fetch = async input =>
  new Response(await readFile('apps/web/public' + new URL(input instanceof Request ? input.url : input).pathname));
const streamed = await loadStreamedSquare(new URL('p2/manifest.json', base), { fetch: fetchLocal });
const regionalManifest = JSON.parse(readFileSync('apps/web/public/world/region/manifest.json', 'utf8')) as RegionalManifest;
const fixtureSave = parseSave(readFileSync('tests/fixtures/p1.nsk-save.json', 'utf8'));

test('[P0-1a] water cutouts install welded silt riverbeds, apply buoyancy/hydrodynamic drag, and recover submerged players', async () => {
  const map = new StreetMap(streamed.world);
  const region = new RegionalWorld(regionalManifest, new URL('region/manifest.json', base), map, fetchLocal);
  map.regional = region;
  const city = new CityRigidPhysics(map, (x, z) => map.legacyCovered(x, z), region, () => 'asphalt');
  try {
    // 1. Legacy Ob River water off Mikhailovskaya Embankment (815, 2340).
    const waterSpot = { x: 815, z: 2340 };
    await region.prepare([waterSpot]);
    city.begin(waterSpot);
    city.step(1 / 60);
    assert.equal(city.terrain.waterLevelAt(waterSpot.x, waterSpot.z), 0, 'Ob River water surface is registered at y = 0');
    const origin = city.report().origin;
    const bedHit = city.engine.world.castRay(
      new Rapier.Ray({ x: waterSpot.x - origin.x, y: 5 - origin.y, z: waterSpot.z - origin.z }, { x: 0, y: -1, z: 0 }),
      20, true, Rapier.QueryFilterFlags.ONLY_FIXED,
    );
    assert.ok(bedHit && bedHit.timeOfImpact > 6 && bedHit.timeOfImpact < 9,
      `expected submerged riverbed ~2.65 m below water, got ${bedHit?.timeOfImpact}`);

    // Drop a VAZ-2101 into the river: engine floods, hydrodynamic drag arrests plunge, never drops to -Infinity.
    const car = city.drive('river-car', { x: waterSpot.x, z: waterSpot.z, yaw: 0, speed: 12, model: 0, occupied: true },
      { throttle: 1, steer: 0, brake: 0 });
    assert.ok(car);
    car.body.setTranslation({ x: waterSpot.x - origin.x, y: 1.2 - origin.y, z: waterSpot.z - origin.z }, true);
    for (let i = 0; i < 6 * 60; i++) {
      city.drive('river-car', { x: waterSpot.x, z: waterSpot.z, yaw: 0, speed: 0, model: 0, occupied: true },
        { throttle: 1, steer: 0, brake: 0 });
      city.step(1 / 60);
    }
    const carFrame = city.frame('river-car')!;
    assert.ok(carFrame.position.y > -4 && carFrame.position.y < 1, `car settled on riverbed/water at y=${carFrame.position.y}`);
    assert.ok(Math.hypot(carFrame.velocity.x, carFrame.velocity.z) < 0.5, 'flooded engine + water drag arrests car');
    assert.ok(readRigidCheckpoint({
      y: carFrame.position.y,
      orientation: carFrame.rotation,
      velocity: carFrame.velocity,
      angularVelocity: carFrame.spin,
      steering: carFrame.steering,
    }), 'submerged vehicle checkpoint stays strictly valid for autosave/pause');

    // 2. Player walks/jumps from dry embankment onto water and recovers to dry bank after 2.5 s submersion.
    const dryBank = { x: 830, z: 2290 };
    city.begin(dryBank);
    assert.equal(city.terrain.waterLevelAt(dryBank.x, dryBank.z), undefined);
    const player = city.pedestrian({ x: dryBank.x, z: dryBank.z, yaw: 0 }, { x: 0, y: 0, z: 0 }, false);
    for (let i = 0; i < 30; i++) city.step(1 / 60);
    assert.ok(player.grounded && player.lastDryPose, 'player records dry shoreline pose');

    // Plunge player into Ob River water within 220 m of dry bank.
    const curOrigin = city.report().origin;
    player.body.setTranslation({ x: waterSpot.x - curOrigin.x, y: -0.4 - curOrigin.y, z: waterSpot.z - curOrigin.z }, true);
    player.body.setLinvel({ x: 0, y: -12, z: 0 }, true);
    let recoveredDry = false;
    for (let i = 0; i < 5 * 60; i++) {
      city.step(1 / 60);
      const pf = city.pedestrianFrame()!;
      assert.ok(pf.position.y > -5, `player never falls into bottomless void (y=${pf.position.y})`);
      if (i > 60 && city.terrain.waterLevelAt(pf.position.x, pf.position.z) === undefined && pf.mode === 'standing') {
        recoveredDry = true;
        break;
      }
    }
    assert.ok(recoveredDry, 'submerged player recovers safely to dry shoreline after 2.5 s');
  } finally {
    city.engine.dispose();
  }
});

test('[P0-1b] all 8 elevated Ob bridge ramps carry outer curbs and parapets that prevent cars from falling off', () => {
  const map = new StreetMap(streamed.world);
  const world = new RigidWorld();
  const terrain = new CityPhysicalTerrain(world, map, () => true);
  const origin = { x: 0, y: 0, z: 0 };
  try {
    const ramps = obBridges.filter(b => b.ramp);
    assert.equal(ramps.length, 8);
    let elevatedRamps = 0, guardedRamps = 0;
    for (const ramp of ramps) {
      const len = obBridgeLength(ramp);
      let hasElevatedDeck = false, hitParapet = false;
      for (let s = 2; s < len - 2; s += 3) {
        const sec = obBridgeSection(ramp, s);
        if (ramp.surfaceRange && (s < ramp.surfaceRange[0] + 1 || s > ramp.surfaceRange[1] - 1)) continue;
        const deckY = obRampHeight(sec.x, sec.z, sec.y);
        if (deckY <= 0.25) continue;
        hasElevatedDeck = true;
        terrain.sync({ x: sec.x, y: deckY, z: sec.z }, origin, []);
        world.step();
        for (const side of [-1, 1]) {
          const ray = new Rapier.Ray({ x: sec.x, y: deckY + 0.65, z: sec.z }, { x: sec.nx * side, y: 0, z: sec.nz * side });
          const hit = world.world.castRay(ray, ramp.width / 2 + 0.8, true, Rapier.QueryFilterFlags.ONLY_FIXED);
          if (hit && Math.abs(hit.timeOfImpact - ramp.width / 2) < 0.65) hitParapet = true;
        }
      }
      if (hasElevatedDeck) {
        elevatedRamps++;
        if (hitParapet) guardedRamps++;
      }
    }
    // 7 ramps emit elevated ramp decks (zyryanovskaya-on's own surfaceRange stays at grade y=0.055 m and merges into voskhod-on).
    assert.equal(elevatedRamps, 7);
    assert.equal(guardedRamps, 7, 'every elevated Ob ramp deck carries physical side curbs and parapets');

    // Physical crash test: steer a VAZ-2101 at 45 km/h into the outer edge of 15 m high rechnoi-north-on ramp.
    const highRamp = ramps.find(r => r.id === 'rechnoi-north-on')!;
    const sec = obBridgeSection(highRamp, obBridgeLength(highRamp) * 0.88);
    const deckY = obRampHeight(sec.x, sec.z, sec.y);
    assert.ok(deckY > 10, `expected elevated ramp section >10 m, got ${deckY}`);
    terrain.sync({ x: sec.x, y: deckY, z: sec.z }, origin, []);
    const tangentYaw = Math.atan2(sec.nz, -sec.nx);
    // Aim 22 degrees outward toward the unmerged outer drop-off.
    const car = world.addVehicle('ramp-guard-test', { x: sec.x, y: deckY, z: sec.z, yaw: tangentYaw + 0.38 }, rigidVazProfiles[0]);
    for (let i = 0; i < 30; i++) world.step();
    const heading = { x: Math.sin(tangentYaw + 0.38), z: Math.cos(tangentYaw + 0.38) };
    car.body.setLinvel({ x: heading.x * (45 / 3.6), y: 0, z: heading.z * (45 / 3.6) }, true);
    for (let i = 0; i < 180; i++) world.step();
    const endPos = car.body.translation();
    assert.ok(endPos.y > deckY - 1.5, `ramp parapet kept VAZ on elevated deck (y=${endPos.y} vs deck=${deckY})`);
  } finally {
    terrain.clear();
    world.dispose();
  }
});

test('[P0-1c] corrupted passenger stance throws SaveError so backup slot recovery succeeds', async () => {
  const store = createTemporarySaveStore();
  const valid = createSnapshot({ ...fixtureSave, tick: 42 });
  await store.storeSlot(valid);
  const second = createSnapshot({ ...fixtureSave, tick: 99 });
  await store.storeSlot(second);
  // Corrupt passenger stance on street: must throw SaveError('data'), not raw Error.
  const corrupted = exportSave(second).replace(
    '"passenger": null',
    '"passenger": {"zone":"street","mode":"bus","routeId":"bus-8","clock":5,"elapsed":0,"station":0,"x":0,"z":0,"yaw":0,"stopRequested":false,"squatting":true}',
  );
  assert.throws(() => parseSave(corrupted), (err: unknown) => err instanceof SaveError && err.code === 'data');
});

test('[P0-2] Mi-2 flies cleanly under Ob bridges, respects Bugrinsky 70 m arch, descends with engine off, and models autorotation/IGE/ETL', async () => {
  const map = new StreetMap(streamed.world);
  const region = new RegionalWorld(regionalManifest, new URL('region/manifest.json', base), map, fetchLocal);
  map.regional = region;
  const space = cityAirspace(map);

  // 1. Fly UNDER Oktyabrsky Bridge between river piers (pier 3 at west+384 and pier 4 at west+512).
  const okt = obRoadBridges.find(b => b.id === 'oktyabrsky')!;
  const midSpanS = (okt.piers[3].s + okt.piers[4].s) / 2;
  const spanSec = obBridgeSection(okt, midSpanS);
  await region.prepare([{ x: spanSec.x, z: spanSec.z }]);
  assert.ok(spanSec.y > 20, `Oktyabrsky deck is elevated (${spanSec.y} m)`);
  assert.ok(space.floor(spanSec.x, spanSec.z) < 1, `airspace floor under bridge is river level (${space.floor(spanSec.x, spanSec.z)}), not deck!`);
  const soffit = spanSec.y - obBridgeUnderside(okt, midSpanS);
  assert.equal(space.blocked(spanSec.x, spanSec.z, 8, 7.3), false, 'clear airspace at +8 m under Oktyabrsky bridge');
  assert.equal(space.blocked(spanSec.x, spanSec.z, soffit + 0.5, 2.2), true, 'bridge girder slab itself blocks collision');

  // Fly actual Mi-2 dynamically underneath Oktyabrsky Bridge along the river channel (perpendicular to bridge axis).
  const riverYaw = Math.atan2(spanSec.nx, spanSec.nz);
  const underState = {
    ...parkedMi2(8),
    x: spanSec.x - spanSec.nx * 35,
    z: spanSec.z - spanSec.nz * 35,
    y: 8,
    yaw: riverYaw,
    velocityX: spanSec.nx * 18,
    velocityZ: spanSec.nz * 18,
    grounded: false,
    occupied: true,
    running: true,
    rpm: 1,
  };
  const underHeli = helicopter(underState, space);
  for (let i = 0; i < 4 * 60; i++) underHeli.step(1 / 60, neutralFlight);
  const travelledAlongRiver = (underState.x - spanSec.x) * spanSec.nx + (underState.z - spanSec.z) * spanSec.nz;
  assert.ok(travelledAlongRiver > 20 && underState.y < soffit - 3 && underState.y > 4,
    `Mi-2 flew cleanly underneath Oktyabrsky Bridge without invisible wall (crossed=${travelledAlongRiver.toFixed(1)} m, y=${underState.y.toFixed(2)} m)`);

  // 2. Bugrinsky 70 m arch 3D air-collision envelope.
  const bug = obRoadBridges.find(b => b.id === 'bugrinsky')!;
  const archMidS = (bug.arch![0] + bug.arch![1]) / 2;
  const bugSec = obBridgeSection(bug, archMidS);
  await region.prepare([{ x: bugSec.x, z: bugSec.z }]);
  const crownY = bugSec.y + 0.34 + 70;
  const ribLat = bug.carriageway / 2 + 0.17 - 3.42;
  assert.equal(space.blocked(bugSec.x, bugSec.z, bugSec.y - 10, 7.3), false, 'clear under Bugrinsky deck');
  assert.equal(space.blocked(bugSec.x, bugSec.z, crownY, 2.2), true, 'Bugrinsky 70 m arch crown blocks collision');
  assert.equal(space.blocked(bugSec.x + bugSec.nx * ribLat, bugSec.z + bugSec.nz * ribLat, bugSec.y + 28, 2.2), true,
    'Bugrinsky arch rib & stay-cable plane blocks collision');
  assert.equal(space.blocked(bugSec.x, bugSec.z, crownY + 8, 7.3), false, 'clear above Bugrinsky 70 m arch');

  // 3. Unpowered (rpm = 0, running = false) Mi-2 over water & steep slope descends naturally instead of levitating at +1 m.
  for (const [label, env] of [
    ['water', { ready: () => true, blocked: () => false, landable: () => false, floor: () => 0 }],
    ['steep-slope', { ready: () => true, blocked: () => false, landable: () => false, floor: (x: number) => x * 0.35 }],
  ] as const) {
    const dead = { ...parkedMi2(10), x: 0, z: 0, y: 10, grounded: false, occupied: true, running: false, rpm: 0 };
    const heli = helicopter(dead, env);
    for (let i = 0; i < 4 * 60; i++) heli.step(1 / 60, neutralFlight);
    const groundY = env.floor(dead.x, dead.z);
    assert.ok(dead.y <= groundY + 0.15 && dead.grounded,
      `unpowered Mi-2 over ${label} descended to surface (y=${dead.y}, floor=${groundY}) instead of levitating at +1 m`);
  }

  // 4. Autorotation, IGE, and ETL verification.
  const auto = { ...parkedMi2(180), y: 180, grounded: false, occupied: true, running: false, rpm: 1, velocityY: -6 };
  const freeSpace = { ready: () => true, blocked: () => false, landable: () => true, floor: () => 0 };
  const autoHeli = helicopter(auto, freeSpace);
  for (let i = 0; i < 6 * 60; i++) autoHeli.step(1 / 60, { ...neutralFlight, collective: -0.2 });
  assert.ok(auto.rpm > 0.78, `autorotative inflow sustained rotor RPM at ${auto.rpm.toFixed(3)} after 6 s engine-off glide`);

  const runFlight = (alt: number, speedZ: number, ticks: number, input: Partial<FlightInput> = {}) => {
    const st = { ...parkedMi2(alt), y: alt, velocityZ: speedZ, grounded: false, occupied: true, running: true, rpm: 1 };
    const h = helicopter(st, freeSpace);
    for (let i = 0; i < ticks; i++) h.step(1 / 60, { ...neutralFlight, ...input });
    return { load: st.rotorLoad!, vy: st.velocityY };
  };
  const igeNear = runFlight(1.8, 0, 12, { collective: 0.2 });
  const igeFar = runFlight(80, 0, 12, { collective: 0.2 });
  assert.ok(igeNear.load > igeFar.load + 0.20 && igeNear.vy > igeFar.vy + 0.02,
    `IGE boosts near-ground rotor load (${igeNear.load.toFixed(3)} vs ${igeFar.load.toFixed(3)}) and climb rate`);
  const etlMove = runFlight(80, 20, 12, { collective: 0.2 });
  assert.ok(etlMove.load > igeFar.load + 0.12 && etlMove.vy > igeFar.vy + 0.015,
    `ETL boosts translational flight rotor load (${etlMove.load.toFixed(3)} vs ${igeFar.load.toFixed(3)})`);
  region.releasePins();
});

test('[P0-3a] 30 m high-drop onto fixed terrain triggers ragdoll while 1.5 m hop stays smoothly upright', () => {
  const world = new RigidWorld();
  world.addGround({ center: { x: 0, y: -0.5, z: 0 }, size: { x: 80, y: 1, z: 80 } });
  try {
    // 1.5 m hop: stays standing throughout.
    const hop = world.addPedestrian('hop-1.5m', { x: -4, y: 1.5, z: 0, yaw: 0 });
    let hopFell = false;
    for (let i = 0; i < 240; i++) {
      world.step();
      if (hop.mode !== 'standing') hopFell = true;
    }
    assert.equal(hopFell, false, '1.5 m drop stays smoothly in standing mode');
    assert.ok(hop.grounded);

    // 30 m rooftop/bridge drop: triggers articulated ragdoll on ground impact, then recovers to standing.
    const plunge = world.addPedestrian('drop-30m', { x: 4, y: 30, z: 0, yaw: 0 });
    let fell = false, hadRagdoll = false, rose = false;
    for (let i = 0; i < 12 * 120; i++) {
      world.step();
      if (plunge.mode === 'falling') fell = true;
      if (plunge.ragdoll) hadRagdoll = true;
      if (plunge.mode === 'rising') rose = true;
      if (fell && rose && plunge.mode === 'standing' && plunge.grounded) break;
    }
    assert.ok(fell && hadRagdoll, '30 m drop onto static terrain triggered articulated ragdoll');
    assert.ok(rose && plunge.mode === 'standing', 'pedestrian recovered from 30 m drop ragdoll back to standing');
  } finally {
    world.dispose();
  }
});

test('[P0-3b] 13-body native spherical ragdoll eliminates gimbal frames and bounds 200 km/h axial lumbar compression', () => {
  const world = new RigidWorld();
  world.addGround({ center: { x: 0, y: -0.5, z: 0 }, size: { x: 60, y: 1, z: 60 } });
  // Solid horizontal ceiling slab to test pure 200 km/h (+Y / head-into-torso-into-pelvis) axial spine compression!
  world.addGround({ center: { x: 0, y: 4.5, z: 0 }, size: { x: 20, y: 0.6, z: 20 } });
  try {
    const p = world.addPedestrian('axial-200', { x: 0, y: 0.5, z: 0, yaw: 0 });
    p.body.lockRotations(false, true);
    p.body.setLinvel({ x: 0, y: 200 / 3.6, z: 1.5 }, true);
    const rig = createHumanRagdoll(world.world, p.body);
    p.ragdoll = rig;
    p.body = rig.pelvis;
    p.mode = 'falling';

    assert.equal(rig.bodies.size, 13, '13 anatomical bodies');
    assert.equal(rig.frames.length, 0, '0 intermediate 0.52 kg gimbal bodies (44:1 mass ratio eliminated)');
    assert.equal(world.world.impulseJoints.len(), 12, '12 direct native joints');

    let peakLumbarDrift = 0, peakLumbarPitchOvershoot = 0, peakLumbarTwistOvershoot = 0;
    for (let i = 0; i < 360; i++) {
      world.step();
      if (!p.ragdoll) break;
      for (const m of humanJointMeasurements(p.ragdoll)) {
        assert.ok(m.angles.every(Number.isFinite) && Number.isFinite(m.drift));
        if (m.name === 'torso') {
          peakLumbarDrift = Math.max(peakLumbarDrift, m.drift);
          peakLumbarPitchOvershoot = Math.max(peakLumbarPitchOvershoot, m.limits[0][0] - m.angles[0], m.angles[0] - m.limits[0][1]);
          peakLumbarTwistOvershoot = Math.max(peakLumbarTwistOvershoot, m.limits[1][0] - m.angles[1], m.angles[1] - m.limits[1][1]);
        }
      }
    }
    assert.ok(peakLumbarDrift < 0.04, `200 km/h axial compression lumbar drift bounded to ${peakLumbarDrift.toFixed(4)} m (< 4 cm)`);
    assert.ok(peakLumbarPitchOvershoot < 0.05 && peakLumbarTwistOvershoot < 0.05,
      `200 km/h axial lumbar overshoot bounded (pitch=${peakLumbarPitchOvershoot.toFixed(4)}, twist=${peakLumbarTwistOvershoot.toFixed(4)})`);
  } finally {
    world.dispose();
  }
});

test('[P0-3c] under-chassis pinning escape extracts a trapped ragdoll after 3.5 s and restores standing', () => {
  const world = new RigidWorld();
  world.addGround({ center: { x: 0, y: -0.5, z: 0 }, size: { x: 80, y: 1, z: 80 } });
  // Simulate a low chassis ceiling (0.34 m clearance) sealed on all 4 sides by overlapping wheel/bumper skirts
  // so limb crawling physically cannot exit the enclosure and only the 3.5 s under-chassis escape can extract it.
  world.addGround({ center: { x: 0, y: 0.44, z: 0 }, size: { x: 2.2, y: 0.20, z: 2.8 } });
  world.addGround({ center: { x: -1.05, y: 0.22, z: 0 }, size: { x: 0.24, y: 0.60, z: 2.8 } });
  world.addGround({ center: { x: 1.05, y: 0.22, z: 0 }, size: { x: 0.24, y: 0.60, z: 2.8 } });
  world.addGround({ center: { x: 0, y: 0.22, z: -1.35 }, size: { x: 2.2, y: 0.60, z: 0.24 } });
  world.addGround({ center: { x: 0, y: 0.22, z: 1.35 }, size: { x: 2.2, y: 0.60, z: 0.24 } });
  try {
    const trapped = world.addPedestrian('pinned-under-chassis', { x: 0, y: 0, z: 0, yaw: 0 });
    trapped.body.lockRotations(false, true);
    trapped.body.setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, true);
    trapped.body.setTranslation({ x: 0, y: 0.16, z: 0 }, true);
    trapped.mode = 'falling';

    let escapedAt = -1;
    for (let i = 0; i < 8 * 120; i++) {
      world.step();
      if (trapped.mode === 'standing' && trapped.grounded) {
        escapedAt = (i + 1) * rigidStep;
        break;
      }
    }
    assert.ok(escapedAt >= 3.5 && escapedAt < 7.5,
      `trapped under-chassis ragdoll escaped after 3.5 s timeout and stood up at t=${escapedAt.toFixed(2)} s`);
    const pos = trapped.body.translation();
    assert.ok(Math.abs(pos.x) > 1.1 || Math.abs(pos.z) > 1.4, `extracted outside chassis footprint (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`);
  } finally {
    world.dispose();
  }
});

test('[P1-3d] road bailout applies quadratic air drag, normal-mode propulsion clamps unloaded wheels, and rigidBus applies aeroDrag/ABS', () => {
  const world = new RigidWorld();
  world.addGround({ center: { x: 0, y: -0.5, z: 0 }, size: { x: 120, y: 1, z: 800 } });
  try {
    // 1. Road bailout at 200 km/h experiences physical aerodynamic drag (not 0 N vacuum).
    const flyer = world.addPedestrian('road-bailout', { x: -15, y: 40, z: 0, yaw: 0 });
    flyer.flightPose = { source: 'road', age: 0.1, side: -1 };
    const v0 = 200 / 3.6;
    flyer.body.setLinvel({ x: 0, y: -5, z: v0 }, true);
    for (let i = 0; i < 60; i++) {
      flyer.flightPose = advanceBailout(flyer.flightPose!, rigidStep, 0, 0);
      world.step();
    }
    const vzAfterHalfSec = flyer.body.linvel().z;
    assert.ok(vzAfterHalfSec < v0 - 0.7 && vzAfterHalfSec > v0 - 3.5,
      `200 km/h road bailout decelerated under quadratic air drag (${v0.toFixed(2)} -> ${vzAfterHalfSec.toFixed(2)} m/s in 0.5 s)`);

    // 2. Airborne normal-mode car (!turbo) clamps wheel engine force to 0 (normalLoad * grip) instead of Infinity.
    const airborneCar = world.addVehicle('airborne-car', { x: 15, y: 12, z: 0, yaw: 0 }, rigidVazProfiles[0]);
    airborneCar.input = { throttle: 1, steer: 0, brake: 0, turbo: false };
    world.step(); // substep 1 solves suspension (planted = 0)
    world.step(); // substep 2 applies normalLoad = 0 clamp
    for (let w = 0; w < 4; w++) {
      assert.equal(airborneCar.controller.wheelEngineForce(w), 0, `unloaded wheel ${w} propulsion clamped to 0 in normal mode`);
    }

    // 3. rigidBus applies quadratic aeroDrag on road (decelerating faster at 22 m/s under throttle-off/high-speed than linearDamping alone).
    const bus = world.addVehicle('aero-bus', { x: 0, y: 0, z: -200, yaw: 0 }, rigidBus);
    for (let i = 0; i < 60; i++) world.step();
    bus.body.setLinvel({ x: 0, y: 0, z: 22 }, true);
    bus.input = { throttle: 0.01, steer: 0, brake: 0 }; // tiny throttle disables coasting brake to isolate aeroDrag + damping
    const speedBefore = rigidSpeed(bus);
    for (let i = 0; i < 120; i++) world.step();
    const speedAfter = rigidSpeed(bus);
    const linearOnlyUpper = speedBefore * Math.exp(-0.046) + 0.25;
    assert.ok(speedAfter < linearOnlyUpper - 0.05,
      `rigidBus decelerated with quadratic aeroDrag (${speedBefore.toFixed(2)} -> ${speedAfter.toFixed(2)} m/s < ${linearOnlyUpper.toFixed(2)})`);
  } finally {
    world.dispose();
  }
});

test('[P0-4] hijacking one scheduled bus never locks out hijacking other buses, and releaseClaim restores route service', () => {
  const mkRoute = (x: number, num: string) => ({
    path: { length: 200, at: (z: number) => ({ x, z, yaw: 0 }), crossings: [] },
    stations: [20, 160],
    stopNames: ['Start', 'End'],
    initial: [19.4],
    destination: 'End',
    routeNumber: num,
  });
  const fleet = createScheduledBusTraffic([mkRoute(0, '8'), mkRoute(12, '21')], () => false);
  const redLightBlockers = [
    { x: 0, z: 34, radius: 1.4 },
    { x: 12, z: 34, radius: 1.4 },
  ];
  for (let i = 0; i < 40; i++) fleet.step(0.1, redLightBlockers, { x: 6, z: 24 });
  const frames0 = fleet.frames();
  assert.ok(frames0[0].active && frames0[1].active);

  const door0 = busPoint(frames0[0].pose, 1.95, urbanBus.driverDoor);
  const door1 = busPoint(frames0[1].pose, 1.95, urbanBus.driverDoor);
  assert.equal(fleet.atDriverDoor(door0)?.slot, 0);
  assert.equal(fleet.claim(0), true);
  assert.equal(fleet.isClaimed(0), true);

  // While bus 0 is hijacked, bus 1's driver door MUST still be available (no singleton lock!).
  assert.equal(fleet.atDriverDoor(door1)?.slot, 1, 'second bus remains hijackable while first bus is claimed');

  // Drive bus 0 forward to z = 55, then abandon/release it and hijack bus 1!
  fleet.presentClaim(0, { x: 0, z: 55, yaw: 0 }, 0, undefined, 0, true);
  assert.equal(fleet.releaseClaim(0), true);
  assert.equal(fleet.isClaimed(0), false);
  assert.equal(fleet.claim(1), true);
  assert.equal(fleet.isClaimed(1), true);

  // Step fleet: released bus 0 resumes autonomous movement along its route from z = 55!
  for (let i = 0; i < 40; i++) fleet.step(0.1, [], { x: 6, z: 55 });
  assert.ok(fleet.frames()[0].active && fleet.frames()[0].pose.z > 58,
    `released bus 0 resumed route service at z=${fleet.frames()[0].pose.z}`);
});

test('[P0-5a] double-track level crossings place barriers outside the outer track envelope along the road and hold for straddling vehicles', () => {
  // Double-track mainline (4.1 m track spacing: Track 1 at x = 0, Track 2 at x = 4.1) crossed by an oblique road.
  const infra = new RailInfrastructure({
    schemaVersion: 1,
    epoch: '2022-01-31',
    nodes: {
      '10': [0, -40], '11': [0, 0], '12': [0, 40],
      '20': [4.1, -40], '21': [4.1, 1.4], '22': [4.1, 40],
    },
    ways: [
      [101, 1520, 'contact', 3000, 'ground', 0, [10, 11, 12]],
      [102, 1520, 'contact', 3000, 'ground', 0, [20, 21, 22]],
    ],
    platforms: [],
    stations: [],
    switches: [],
    crossings: [
      [11, 'level_crossing', 'yes'],
      [21, 'level_crossing', 'yes'],
    ],
  }, () => 0);

  const crossings = createRailRoadCrossings(infra);
  const focus = { x: 2, z: 0.7 };

  // A car stuck between Track 1 and Track 2 (x = 2.05) marks BOTH tracks occupied!
  assert.equal(crossings.clear(11, [{ x: 2.05, z: 0.7, radius: 0.8 }]), false);
  assert.equal(crossings.clear(21, [{ x: 2.05, z: 0.7, radius: 0.8 }]), false);

  // Close BOTH tracks: cluster emits ONLY 2 outer barriers, NEVER placing Track 1's barrier across Track 2!
  infra.setCrossingClosed(11, true);
  infra.setCrossingClosed(21, true);
  const settledBoxes = crossings.boxes(focus);
  assert.equal(settledBoxes.length, 2, 'double-track cluster emits exactly 2 outer barriers (not 4)');
  for (const box of settledBoxes) {
    assert.ok(box.x < -3.5 || box.x > 7.6,
      `barrier at x=${box.x.toFixed(2)} sits strictly outside outer track envelope [0, 4.1], never trapping vehicles between rails`);
  }

  // Smooth lowering & straddling-vehicle hold: reset closure via open -> step -> close with straddling car.
  infra.setCrossingClosed(11, false);
  infra.setCrossingClosed(21, false);
  crossings.step(2.0, []);
  assert.equal(crossings.boxes(focus).length, 0);

  const straddlingCar = { x: settledBoxes[0].x, z: settledBoxes[0].z, radius: 1.1 };
  infra.setCrossingClosed(11, true);
  for (let i = 0; i < 120; i++) crossings.step(1 / 60, [straddlingCar]);
  const heldBoxes = crossings.boxes(focus);
  assert.equal(heldBoxes.length, 2);
  assert.ok(heldBoxes[0].bottom > 2.2,
    `lowering barrier held safely above straddling vehicle roof (bottom=${heldBoxes[0].bottom.toFixed(2)} m) instead of impaling it`);

  // Once straddling vehicle clears, gate finishes lowering smoothly to closed height.
  for (let i = 0; i < 150; i++) crossings.step(1 / 60, []);
  assert.ok(Math.abs(crossings.boxes(focus)[0].bottom - settledBoxes[0].bottom) < 0.02, 'barrier finished lowering smoothly once clear');
});

test('[P1-5b] tram forward obstacle check covers the full 7.66 m front bumper with zero blind spot', () => {
  const ground = { height: () => 0, covered: () => true, open: () => true };
  const fleet = createTrams(ground, new Set(['13']));
  // Advance until tram-3135 finishes initial dwell and starts rolling.
  const opera = { x: 407, z: -242 };
  let rolling = fleet.frames(opera).find(c => c.id === 'tram-3135')!;
  for (let i = 0; i < 60 * 35 && rolling.speed < 2.5; i++) {
    fleet.step(1 / 60, rolling, []);
    rolling = fleet.frames(rolling).find(c => c.id === 'tram-3135')!;
  }
  assert.ok(rolling.speed >= 2.5);
  const spec = tramModels[rolling.model];
  const frontHalf = spec.length / 2; // 7.665 m on 71-619K
  // Place stationary car nose 0.35 m ahead of the 7.665 m front bumper (inside old d=6..7.665 blind zone!).
  const obstacleDist = frontHalf + 0.35 + 0.9;
  const blocker = {
    x: rolling.x + Math.sin(rolling.yaw) * obstacleDist,
    z: rolling.z + Math.cos(rolling.yaw) * obstacleDist,
    radius: 0.9,
  };
  fleet.step(1 / 60, rolling, [blocker]);
  const halted = fleet.frames(rolling).find(c => c.id === 'tram-3135')!;
  assert.equal(halted.speed, 0, 'tram immediately halted for obstacle right in front of its 7.665 m bumper');
});

test('[P1-6] 120 Hz kinematic substep interpolation, handle-preserving rebase, and 200 km/h tile-coverage guard', () => {
  const map = new StreetMap(streamed.world);

  // 1. 120 Hz kinematic rail/tram interpolation across 60 Hz ticks (50% on substep 1, 100% on substep 2).
  const city = new CityRigidPhysics(map, () => true, undefined, () => 'asphalt');
  try {
    city.begin({ x: 0, z: 0 });
    const mkTram = (z: number) => ({
      id: 'tram-3135', number: '3135', model: '71-619K' as const, route: '13', evidence: 'dated-route' as const,
      x: 0, y: 0, z, yaw: 0, grade: 0, s: 0, speed: 12, roll: 0, pitch: 0, heave: 0, joint: 0,
      stop: { id: 's', label: 's', distance: 0, direction: 0 as const, terminal: false, access: 'historical-stop' as const },
      destination: 'd', doors: false,
      front: { x: 0, y: 0, z: z + 3.75, yaw: 0 }, rear: { x: 0, y: 0, z: z - 3.75, yaw: 0 },
    });
    city.syncTrams([mkTram(0)]);
    city.step(1 / 60);
    // Advance tram +1.0 m in a single 1/60 s tick (two 1/120 s substeps).
    city.syncTrams([mkTram(1.0)]);
    const substepZ: number[] = [];
    const origHook = city.engine.beforeSubstep!;
    city.engine.beforeSubstep = (sub, total) => {
      origHook(sub, total);
      // Inspect actual translation after each world.step by recording before next substep.
      if (sub === 2) {
        const railBody = [...city.engine.world.bodies.getAll()].find(b => b.isKinematic())!;
        substepZ.push(railBody.translation().z + city.report().origin.z);
      }
    };
    city.step(1 / 60);
    const railBody = [...city.engine.world.bodies.getAll()].find(b => b.isKinematic())!;
    substepZ.push(railBody.translation().z + city.report().origin.z);
    assert.ok(Math.abs(substepZ[0] - 0.5) < 1e-4 && Math.abs(substepZ[1] - 1.0) < 1e-4,
      `expected [0.5, 1.0] m uniform 120 Hz kinematic substeps, got ${JSON.stringify(substepZ)}`);

    // 2. Floating-origin rebase translates existing terrain colliders in-place without wiping handles.
    const handlesAtOrigin = new Set<number>();
    city.engine.world.forEachCollider(c => { if (!c.parent()) handlesAtOrigin.add(c.handle); });
    assert.ok(handlesAtOrigin.size > 5);
    const rebasesBefore = city.report().rebases;
    // Move focus 260 m (triggers 256 m rebase while overlapping cells within 112 m of both 0 and 160 remain wanted if we step to 260 with a vehicle at 160).
    city.drive('bridge-anchor-car', { x: 150, z: 0, yaw: 0, speed: 0, model: 0, occupied: true }, zeroDrive);
    city.begin({ x: 265, z: 0 });
    assert.equal(city.report().rebases, rebasesBefore + 1, 'triggered floating-origin rebase');
    let preservedHandles = 0;
    city.engine.world.forEachCollider(c => { if (!c.parent() && handlesAtOrigin.has(c.handle)) preservedHandles++; });
    assert.ok(preservedHandles > 0, `rebase translated ${preservedHandles} shared terrain collider handles in-place instead of clearing all`);
  } finally {
    city.engine.dispose();
  }

  // 3. High-speed (200 km/h) unstreamed regional tile boundary guard.
  const lookaheadCalls: { x: number; z: number }[] = [];
  const boundedMap = Object.create(map) as StreetMap;
  boundedMap.covered = (_x: number, z: number) => z <= 90;
  const mockRegion = {
    resident: new Map(),
    revision: 0,
    update(x: number, z: number) { lookaheadCalls.push({ x, z }); },
  };
  const guardedCity = new CityRigidPhysics(boundedMap, () => true, mockRegion as never, () => 'asphalt');
  try {
    guardedCity.begin({ x: 0, z: 50 });
    const fastCar = guardedCity.drive('fast-200', { x: 0, z: 50, yaw: 0, speed: 200 / 3.6, model: 2, occupied: true },
      { throttle: 1, steer: 0, brake: 0, turbo: true })!;
    fastCar.body.setLinvel({ x: 0, y: 0, z: 200 / 3.6 }, true);
    for (let i = 0; i < 90; i++) {
      const f = guardedCity.frame('fast-200')!;
      guardedCity.begin({ x: f.position.x, z: f.position.z });
      guardedCity.drive('fast-200', { x: f.position.x, z: f.position.z, yaw: 0, speed: f.speed, model: 2, occupied: true },
        { throttle: 1, steer: 0, brake: 0, turbo: true });
      guardedCity.step(1 / 60);
    }
    const endFrame = guardedCity.frame('fast-200')!;
    assert.ok(lookaheadCalls.some(c => c.z > 90), 'velocity lookahead proactively requested upcoming regional tile');
    assert.ok(endFrame.position.z <= 92, `200 km/h car arrested safely at streaming boundary (z=${endFrame.position.z.toFixed(2)} <= 92)`);
  } finally {
    guardedCity.engine.dispose();
  }
});
