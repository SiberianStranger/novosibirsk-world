import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { Box3, Group, Mesh, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { prepareKtm5 } from '../../packages/render/ktm5';
import { createTramScene } from '../../packages/render/tram-scene';
import { createTrams, readTramRide, tramBoarding, tramConsist, tramModels, tramTraction } from '../../packages/simulation/tram';
import { route13OwnsTrack, tramDistanceAhead, tramLength, tramPhysicalEdges, tramPoint, tramRailHead, tramSample,
  tramServiceRoutes, tramStops, tramTurn, tramTrackPoints } from '../../packages/world/tram-track';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { createSnapshot, exportSave, parseSave } from '../../packages/simulation/save';

const level = { height: () => 0, covered: () => true, open: () => true };
const opera = { x: 407, z: -242 };
const stoppedAtOpera = (fleet: ReturnType<typeof createTrams>) =>
  fleet.frames(opera).find(car => car.id === 'tram-3135')!;

test('the original KTM-5 file supplies the calibrated body, door leaves, trucks and pantograph', async () => {
  const file = await readFile('apps/web/public/scenery/trams/ktm5.glb');
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const { scene } = await new GLTFLoader().parseAsync(bytes, '');
  const asset = prepareKtm5(scene);
  const body = new Box3().setFromObject(asset.body), size = body.getSize(new Vector3());
  for (const [actual, expected] of [[size.x, 2.65], [size.z, 15.076], [body.max.y, 3.15]])
    assert.ok(Math.abs(actual - expected) < .005);
  const triangles = (part: typeof asset.body) => {
    let n = 0;
    part.traverse(object => { if (object instanceof Mesh) n += object.geometry.getAttribute('position').count / 3; });
    return n;
  };
  assert.ok(triangles(asset.body) > 20000);
  assert.equal(asset.leaves.length, 6);
  assert.ok(asset.leaves.every(leaf => triangles(leaf.group) > 200));
  assert.ok(asset.trucks.every(truck => triangles(truck) > 6000));
  assert.ok(triangles(asset.pantograph) > 5000);
  const opened = new Group();
  opened.add(asset.body);
  for (const leaf of asset.leaves) {
    leaf.group.position.set(-.045, 0, leaf.center + leaf.sign * tramModels['71-605'].doorWidth / 2);
    opened.add(leaf.group);
  }
  opened.updateMatrixWorld(true);
  for (const door of tramModels['71-605'].doors) {
    for (const y of [.95, 1.2, 1.5, 1.8, 2.2, 2.5]) {
      const ray = new Raycaster(new Vector3(-1.7, y, door), new Vector3(1, 0, 0), 0, .7);
      assert.deepEqual(ray.intersectObject(opened, true), [], `Door at ${door} m blocks entry at height ${y} m`);
    }
  }
});

test('every scheduled tram has a finite, continuous circuit and direction-specific stops', () => {
  assert.deepEqual([...tramServiceRoutes.keys()].sort(), ['10', '11', '13', '14', '15', '16', '18', '2', '3', '8']);
  assert.equal(tramConsist.length, 21);
  assert.ok(tramPhysicalEdges.some(edge => edge.way.service === 'yard'));
  for (const route of tramServiceRoutes.values()) {
    assert.ok(route.stops.length >= 22, route.id);
    assert.ok(route.length > 10000 && route.length < 38000, route.id);
    assert.equal(route.stops.filter(stop => stop.terminal).length, 2, route.id);
    for (const [i, stop] of route.stops.entries()) {
      if (i) assert.ok(stop.distance > route.stops[i - 1].distance, `${route.id} / ${stop.label}`);
      const p = route.sample(stop.distance), ground = (x: number, z: number) => .003 * x - .006 * z;
      const head = tramRailHead(ground, p);
      for (const side of [-.760, .760]) assert.ok(head - ground(...tramPoint(p, side, 0)) > .05);
    }
    for (let d = 0; d < route.length; d += .43) {
      const a = route.sample(d), b = route.sample(d + .43);
      assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < .9, `Route ${route.id} at ${d.toFixed(2)} m`);
    }
  }
});

test('every added line visits its stops and restores an ordinary saved passenger', t => {
  for (const route of tramServiceRoutes.values()) {
    if (route.id === '13') continue;
    const fleet = createTrams(level, new Set([route.id]));
    const origin = route.sample(route.stops[Math.floor(route.stops.length * .21)].distance);
    let frame = fleet.frames(origin).find(car => car.route === route.id)!;
    const spec = tramModels[frame.model], place = tramBoarding(frame, level)[1];
    const [x, z] = tramPoint(frame, -spec.width / 2 - .44, place.door);
    const [toX, toZ] = tramPoint(frame, -spec.width / 2 - .12, place.door);
    assert.notEqual(fleet.board({ x, z, yaw: frame.yaw }, { x: toX, z: toZ }), undefined, route.id);
    const snapshot = fleet.snapshot();
    assert.ok(snapshot);
    const save = readTramRide(snapshot);
    assert.ok(save, route.id);
    fleet.restore(save);
    assert.deepEqual(fleet.snapshot(), save, route.id);
    const visits = new Set<number>();
    let travelled = 0;
    for (let step = 0; step < 30 * 8200; ++step) {
      fleet.step(1 / 30, frame, []);
      if (step % 15) continue;
      const now = fleet.riding()!;
      travelled += route.ahead(frame.s, now.s);
      if (now.doors) visits.add(now.stop.distance);
      frame = now;
      if (travelled > route.length && visits.size === route.stops.length) break;
    }
    t.diagnostic(JSON.stringify({ route: route.id, visits: visits.size, stops: route.stops.length, travelled }));
    assert.equal(visits.size, route.stops.length, route.id);
  }
});

test('January route track and stops form a continuous circuit in both directions', () => {
  assert.deepEqual(tramTrackPoints[0], tramTrackPoints.at(-1));
  assert.ok(Math.abs(tramTurn - 11888.197) < .05);
  assert.ok(Math.abs(tramLength - tramTurn - 12232.729) < .05);
  assert.equal(tramStops.length, 48);
  assert.equal(tramStops.filter(stop => stop.terminal).length, 2);
  assert.equal(tramStops.filter(stop => stop.access === 'reconstruction').length, 10);
  const firstWay = tramSample(0).way!.id;
  assert.ok(route13OwnsTrack(`way/${firstWay}`));
  assert.ok(route13OwnsTrack(`way/${firstWay}@r0_-1:1`));
  assert.equal(route13OwnsTrack(`relation/${firstWay}`), false);
  assert.equal(route13OwnsTrack('way/910048955'), false);
  for (const [i, stop] of tramStops.entries()) {
    if (i) assert.ok(stop.distance > tramStops[i-1].distance, stop.label);
    const point = tramSample(stop.distance);
    assert.ok(point.way && Number.isFinite(point.yaw), stop.label);
  }
});

test('the fixed-step service covers the complete two-direction circuit, including all stops and wheel-joint events', t => {
  const fleet = createTrams(level);
  const seen = new Map<string, number>();
  let subject = stoppedAtOpera(fleet);
  let maximumSpeed = 0, maxRoll = 0, travelled = 0;
  const dt = 1/120;
  for (let n=0; n<120*5400; ++n) {
    fleet.step(dt, subject, []);
    if (n%60) continue;
    const now = fleet.frames(subject).find(car => car.id===subject.id)!;
    travelled += tramDistanceAhead(subject.s,now.s);
    subject=now;
    if (now.doors) {
      assert.ok(now.speed < .05);
      seen.set(now.stop.id, (seen.get(now.stop.id)??0)+1);
    }
    maximumSpeed=Math.max(maximumSpeed,now.speed);
    maxRoll=Math.max(maxRoll,Math.abs(now.roll));
    if (travelled > tramLength && seen.size === tramStops.length) break;
  }
  t.diagnostic(JSON.stringify({ visits: seen.size, travelled, maximumSpeed, maxRoll, jointEvents: subject.joint }));
  assert.equal(seen.size, tramStops.length);
  assert.ok(travelled > tramLength && travelled < tramLength + 500);
  assert.ok(maximumSpeed > 8 && maximumSpeed <= 13.9);
  assert.ok(subject.joint > 3500 && maxRoll > .005 && maxRoll <= .06);
  const spec = tramModels['71-605'];
  assert.ok(tramTraction('71-605', 13) * 13 <= spec.power);
});

test('open right-hand doors admit a passenger, support seating and crouching, and round-trip a moving ride', () => {
  const fleet=createTrams(level), frame=stoppedAtOpera(fleet), width=tramModels[frame.model].width;
  const door=tramBoarding(frame,level)[1];
  assert.ok(door);
  assert.deepEqual(tramBoarding(frame, { ...level, open: () => false }), []);
  const [x,z]=tramPoint(frame,-width/2-.35,door.door),[ax,az]=tramPoint(frame,-width/2-.22,door.door);
  const enter=fleet.board({x,z,yaw:frame.yaw}, {x:ax,z:az});
  assert.notEqual(enter,undefined);
  assert.equal(fleet.presentation()?.frame.id,'tram-3135');
  fleet.walk(.1,{side:0,forward:0,squat:true});
  assert.equal(fleet.presentation()?.cab.squatting,true);
  fleet.walk(.1,{side:0,forward:0,squat:true});
  fleet.walk(.74,{side:-1,forward:0});
  assert.equal(fleet.seat(),true);
  assert.notEqual(fleet.presentation()?.cab.seat,undefined);
  for(let i=0;i<120*33;++i)fleet.step(1/120,frame,[]);
  assert.ok(fleet.riding()!.speed>1);
  const snapshot = createSnapshot({
    worldRelease:'lenin-square-p1.1',x,z,yaw:0,cameraYaw:0,cameraPitch:0,cameraDistance:3.8,
    jumpElapsed:0,sprintRemaining:0,sprintRecovery:0,tick:4,locale:'ru',tramRide:fleet.snapshot(),
  });
  const save = parseSave(exportSave(snapshot)).tramRide;
  assert.ok(save);
  const restored=createTrams(level);
  restored.restore(save);
  assert.deepEqual(restored.snapshot(),save);
  assert.equal(restored.riding()?.speed,fleet.riding()?.speed);
  assert.equal(restored.presentation()?.canExit,false);
  assert.equal(restored.walk(1,{side:1,forward:0}),undefined);
  assert.equal(readTramRide({ ...save, motion: { ...save.motion, speed: Infinity } }),undefined);
});

test('standing passengers leave through an accessible door at a stop', () => {
  const fleet=createTrams(level), frame=stoppedAtOpera(fleet), width=tramModels[frame.model].width;
  const door=tramBoarding(frame,level)[1];
  const [x,z]=tramPoint(frame,-width/2-.5,door.door),[ax,az]=tramPoint(frame,-width/2-.22,door.door);
  assert.notEqual(fleet.board({x,z,yaw:frame.yaw}, {x:ax,z:az}),undefined);
  assert.equal(fleet.walk(.275,{side:1,forward:0}),undefined);
  const sill = fleet.snapshot();
  assert.ok(sill && sill.x < -1.3);
  const state = createSnapshot({
    worldRelease:'lenin-square-p1.1',x,z,yaw:0,cameraYaw:0,cameraPitch:0,cameraDistance:3.8,
    jumpElapsed:0,sprintRemaining:0,sprintRecovery:0,tick:8,locale:'ru',tramRide:sill,
  });
  assert.deepEqual(parseSave(exportSave(state)).tramRide,sill);
  assert.equal(readTramRide({ ...sill, z: 0 }),undefined);
  const exit=fleet.walk(.16,{side:1,forward:0});
  assert.equal(exit?.x,door.x);
  assert.equal(exit?.z,door.z);
  assert.equal(fleet.riding(),undefined);
});

test('the historical route has resident terrain on both sides of the district boundary', async t => {
  const base = new URL('https://tram-regression.test/world/');
  const fetchWorld: typeof fetch = async input => {
    const url = new URL(input instanceof Request ? input.url : input);
    return new Response(await readFile('apps/web/public' + url.pathname));
  };
  const district = await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:fetchWorld});
  const manifest = await (await fetchWorld(new URL('region/manifest.json',base))).json() as RegionalManifest;
  const map = district.streetMap;
  const region = new RegionalWorld(manifest,new URL('region/manifest.json',base),map,fetchWorld);
  map.regional = region;
  const travelled = new Set<string>();
  const inaccessible: string[] = [];
  const uncovered: object[] = [];
  const ground = { height: (x:number,z:number) => map.elevation(x,z), covered: (x:number,z:number) => map.covered(x,z),
    open: (x:number,z:number,radius:number) => map.open(x,z,radius) };
  const fleet = createTrams(ground);
  let inDistrict = 0, inRegion = 0;
  let currentTile = '';
  for (let s=0; s<tramLength; s+=80) {
    const point=tramSample(s);
    const tile=`${Math.floor(point.x/manifest.tileSize)}/${Math.floor(point.z/manifest.tileSize)}`;
    if (tile !== currentTile || !map.covered(point.x,point.z)) {
      travelled.add(tile);
      await region.prepare([point]);
      currentTile = tile;
    }
    if (map.legacyCovered(point.x,point.z)) ++inDistrict;
    else ++inRegion;
    if (!map.covered(point.x,point.z)) uncovered.push({ s, tile, x: point.x, z: point.z,
      resident: Boolean(region.tileAt(point.x,point.z)), bridge: point.way?.bridge, way: point.way?.id });
  }
  for (const [i, stop] of tramStops.entries()) {
    const point = tramSample(stop.distance);
    await region.prepare([point]);
    fleet.restore({ car:'tram-3135', x:0,z:0,yaw:0,squatting:false,
      motion:{s:stop.distance,speed:0,acceleration:0,next:(i+1)%tramStops.length,dwell:10,roll:0,rollRate:0,
        pitch:0,pitchRate:0,heave:0,heaveRate:0,joint:0} });
    const doors=tramBoarding(fleet.riding()!,ground);
    if (!doors.length) inaccessible.push(`${stop.label} · ${stop.direction} · ${stop.access}`);
  }
  region.releasePins();
  t.diagnostic(JSON.stringify({inDistrict,inRegion,tiles:travelled.size,inaccessible,uncovered}));
  assert.deepEqual(uncovered, []);
  assert.ok(inDistrict>0 && inRegion>0);
  assert.deepEqual(inaccessible, []);
});

test('the rendered rail crown clears the roadway across real district and regional terrain', async t => {
  const base = new URL('https://tram-regression.test/world/');
  const fetchWorld: typeof fetch = async input => {
    const url = new URL(input instanceof Request ? input.url : input);
    return new Response(await readFile('apps/web/public' + url.pathname));
  };
  const district = await loadStreamedSquare(new URL('p2/manifest.json', base), { fetch: fetchWorld });
  const manifest = await (await fetchWorld(new URL('region/manifest.json', base))).json() as RegionalManifest;
  const map = district.streetMap;
  const region = new RegionalWorld(manifest, new URL('region/manifest.json', base), map, fetchWorld);
  map.regional = region;
  const ktm = { body: new Group(), leaves: [], trucks: [], pantograph: new Group(), pantographHeight: 1, lamps: [] };
  const scene = createTramScene(map, new Group(), new Group(), ktm);
  const cases = [
    ['district at Opera', opera],
    ['district seam', { x: 1788, z: 2130 }],
    ['western suburb', tramServiceRoutes.get('2')!.sample(3500)],
    ['western river-plain network', tramServiceRoutes.get('18')!.sample(3600)],
    ['northeastern parallel tracks', tramServiceRoutes.get('11')!.sample(4400)],
  ] as const;
  for (const [label, focus] of cases) {
    await region.prepare([focus]);
    scene.update(focus, [], 0);
    let crowns = 0, lowest = Infinity;
    scene.root.traverse(item => {
      if (!(item instanceof Mesh) || !item.parent?.visible || Array.isArray(item.material) ||
          item.material.name !== 'Tram rail steel') return;
      const positions = item.geometry.getAttribute('position');
      // Each rail section puts the two top triangles before the two sides.
      for (let k = 0; k < positions.count; k += 18) for (let j = 0; j < 6; ++j) {
        const x = positions.getX(k + j), y = positions.getY(k + j), z = positions.getZ(k + j);
        if (Math.hypot(x - focus.x, z - focus.z) > 480 || !map.covered(x, z)) continue;
        const roadFace = !map.legacyCovered(x, z) && map.ground(x, z) === 'asphalt' ? .019 : 0;
        lowest = Math.min(lowest, y - map.elevation(x, z) - roadFace);
        ++crowns;
      }
    });
    t.diagnostic(JSON.stringify({ label, crowns, minimumClearanceM: lowest }));
    assert.ok(crowns > 18, label);
    assert.ok(lowest >= .012, `${label}: rendered rail head clears the road`);
  }
  region.releasePins();
});
