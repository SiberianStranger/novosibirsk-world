import type { DrivePose, DrivingFrame, TrafficSeed } from '../simulation/driving';
import * as THREE from 'three';
import { streetBenchSeats } from '../simulation/seating';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCityTraffic } from '../simulation/city-traffic';
import { createJunctionTraffic, type DrivingObstacle, type SignalAspect } from '../simulation/driving';
import type { CityRigidFrame, CityRigidPhysics } from '../simulation/city-rigid-physics';
import { trafficAxles, trafficBodyBase, trafficBodyCabin, trafficBodyRoof, trafficBodyScale, trafficBodyShell,
  trafficCabinBevel, trafficHalfTrack, trafficRoofBevel, trafficShellHalfWidth, trafficWheelRadius } from '../simulation/traffic-car-body';
import { sedan } from '../simulation/car-ground';
import { insideRing, roadLookup, type StreetMap, type Square, type Way } from '../world/area';
import { metroStreetStair, touchesMetroParapet } from '../world/metro-entrances';
import { curbExtraWidth } from '../world/street-levels';
import { confirmedCrossings, walkLine } from '../world/pedestrian-crossings';
import { leninaStreet } from './lenina-street';
import { centralAvenuePavement } from './roadscape';
import { sedanShell } from './sedan-shell';
import { nearbyFeatures } from './nearby-features';

type Point = [number, number];
type World = {
  roads: Way[];
  paths: Way[];
  landmarks: { metro: { position: Point } };
  surfaces?: { id?: string; kind: string; rings: Point[][] }[];
  playableCells?: Square['playableCells'];
};
type Pose = { x: number; z: number; yaw: number };

function box(x: number, y: number, z: number, width: number, height: number, depth: number) {
  return new THREE.BoxGeometry(width, height, depth).translate(x, y, z);
}

function cylinder(x: number, y: number, z: number, top: number, bottom: number, height: number) {
  return new THREE.CylinderGeometry(top, bottom, height, 10).translate(x, y, z);
}

function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const result = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!result) throw new Error('Incompatible street prop geometry');
  return result;
}

function surface(color: number, roughness = 0.83) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function outline(points: Point[], depth: number, bevel: number) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    steps: 1,
  });
}

function segmentDistance(point: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq ? THREE.MathUtils.clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSq, 0, 1) : 0;
  return Math.hypot(point[0] - a[0] - dx * t, point[1] - a[1] - dz * t);
}

// One index covers the maximum clearance used by parking and furniture.
function streetClearance(world: World) {
  const segments = [...world.paths, ...world.roads].flatMap(way =>
    way.points.slice(1).map((b, index) => ({ a: way.points[index], b, halfWidth: way.width / 2 })));
  const nearby = nearbyFeatures(segments, ({ a, b, halfWidth }) => {
    const radius = halfWidth + 2.6;
    return {
      minX: Math.min(a[0], b[0]) - radius, maxX: Math.max(a[0], b[0]) + radius,
      minZ: Math.min(a[1], b[1]) - radius, maxZ: Math.max(a[1], b[1]) + radius,
    };
  });
  return (point: Point, clearance: number) =>
    nearby(...point).every(({ a, b, halfWidth }) => segmentDistance(point, a, b) >= halfWidth + clearance);
}

function furniture(root: THREE.Group, isClear: ReturnType<typeof streetClearance>, map?: StreetMap) {
  // Offsets are illustrative placements. These strips flank the central pedestrian route.
  const preferredBenches: Point[] = [[115, -114], [137, -116], [160, -119], [108, -164], [136, -173], [157, -182]];
  const preferredLights: Point[] = [[58, -196], [65, -178], [70, -159], [98, -154], [122, -154], [148, -156],
    [174, -159], [96, -114], [125, -113], [154, -115], [177, -117], [45, -229], [66, -223]];
  const benches = preferredBenches.filter((p) => isClear(p, 1.25));
  const lights = preferredLights.filter((p) => isClear(p, 0.75));
  const metal = surface(0x303b3e);
  const wood = surface(0x7b543e);
  const glass = surface(0xe5dfcb, 0.47);
  const frame = new THREE.Object3D();

  function place(geometry: THREE.BufferGeometry, material: THREE.Material, points: Point[], yaw = 0, followGround = false) {
    if (!points.length) { geometry.dispose(); return; }
    const meshes = new THREE.InstancedMesh(geometry, material, points.length);
    points.forEach(([x, z], i) => {
      frame.position.set(x, followGround ? map?.elevation(x, z) ?? 0 : 0, z);
      frame.rotation.set(0, yaw, 0);
      frame.updateMatrix();
      meshes.setMatrixAt(i, frame.matrix);
    });
    meshes.instanceMatrix.needsUpdate = true;
    root.add(meshes);
  }

  place(joined([-0.68, 0.68].flatMap((x) => [
    box(x, 0.22, 0, 0.065, 0.44, 0.39), box(x, 0.67, -0.19, 0.058, 0.46, 0.058),
  ])), metal, benches, 0.15, true);
  place(joined([
    ...[-0.149, -0.046, 0.057, 0.16].map((z) => box(0, 0.45, z, 1.79, 0.055, 0.088)),
    ...[0.62, 0.74, 0.86].map((y) => box(0, y, -0.2, 1.79, 0.091, 0.045)),
  ]), wood, benches, 0.15, true);
  place(joined([
    cylinder(0, 0.14, 0, 0.105, 0.17, 0.28), cylinder(0, 2.07, 0, 0.046, 0.071, 3.95),
    box(0, 3.93, 0.25, 0.067, 0.06, 0.57), box(0, 3.98, 0.57, 0.23, 0.09, 0.44),
  ]), metal, lights, 0.2);
  place(box(0, 3.912, 0.57, 0.19, 0.043, 0.35), glass, lights, 0.2);
  return benches.flatMap(([x, z]) => streetBenchSeats(x, z, .15, map?.elevation(x, z)));
}

function parkedCars(world: World, isClear: ReturnType<typeof streetClearance>): Pose[] {
  const entrance = world.landmarks.metro.position;
  const poses: Pose[] = [];
  for (const surface of world.surfaces ?? []) {
    if (surface.kind !== 'parking' || surface.rings.length !== 1 ||
        surface.id?.split(':')[0] === 'way/1568918132') continue;
    const ring = surface.rings[0];
    if (ring.length < 4) continue;
    const [x, z] = ring.slice(0, -1).reduce<Point>((sum, p) => [sum[0] + p[0], sum[1] + p[1]], [0, 0])
      .map((sum) => sum / (ring.length - 1));
    const location: Point = [x, z];
    if (!isClear(location, 2.6)) continue;
    let inside = false;
    let edgeLength = 0;
    let yaw = 0;
    let clearance = Infinity;
    ring.slice(1).forEach((end, i) => {
      const [ax, az] = ring[i], [bx, bz] = end;
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      clearance = Math.min(clearance, segmentDistance(location, ring[i], end));
      const length = Math.hypot(bx - ax, bz - az);
      if (length > edgeLength) {
        edgeLength = length;
        yaw = Math.atan2(bx - ax, bz - az);
      }
    });
    if (inside && clearance >= 2.6) poses.push({ x, z, yaw });
  }
  const distance = (p: Pose) => Math.hypot(p.x - entrance[0], p.z - entrance[1]);
  return poses.sort((a, b) => distance(a) - distance(b)).slice(0, 4);
}

export function createStreetTraffic(world: World, terrainBlocked?: (x: number, z: number, radius: number) => boolean,
  physics?: CityRigidPhysics, isClear = streetClearance(world), takeoverFixture?: DrivePose) {
  const { seeds, signals } = makeCityTraffic(world.roads, world.paths, world.playableCells);
  if (takeoverFixture) {
    const fixture: TrafficSeed = { path: { length: 1, at: () => takeoverFixture, crossings: [] },
      distance: 0, cruise: 0, steeringSide: 'right' };
    seeds.push(fixture);
  }
  const parked = [...parkedCars(world, isClear), ...leninaStreet(world.roads).cars];
  return { seeds, signals, parked, simulation: createJunctionTraffic(seeds, parked, terrainBlocked, physics) };
}

function traffic(root: THREE.Group, world: World, initial: ReturnType<typeof createStreetTraffic>, physics?: CityRigidPhysics, map?: StreetMap) {
  const { seeds, parked, signals: signalSites, simulation } = initial;
  const count = seeds.length + parked.length;
  const controls = { getObstacles: simulation.obstacles, cars: simulation.states,
    claimTraffic: simulation.claim, restoreTrafficClaims: simulation.restoreClaims, isGreen: simulation.isGreen, isWalkGreen: simulation.isWalkGreen };
  if (!count) return { ...controls, step: simulation.step, reseat: simulation.reseat,
    syncPhysical: simulation.syncPhysical, present: (_frustum: THREE.Frustum, _cars: readonly { index: number; frame: DrivingFrame }[]) => {} };
  const signals = addSignals(root, locateSignalPoles(world, signalSites, map), map);

  const lowerShell = sedanShell(trafficBodyShell, trafficShellHalfWidth, 0.37,
    trafficAxles, trafficWheelRadius, sedan.maxCompression, 0.48);
  const cabin = outline(trafficBodyCabin, 1.39, trafficCabinBevel).translate(0, 0, -0.695).rotateY(-Math.PI / 2);
  const roof = outline(trafficBodyRoof, 1.37, trafficRoofBevel).translate(0, 0, -0.685).rotateY(-Math.PI / 2);
  const tires = new THREE.CylinderGeometry(trafficWheelRadius, trafficWheelRadius, sedan.tireWidth, 16).rotateZ(Math.PI / 2);
  const lamps = joined([-0.64, 0.64].map((x) => box(x, 0.73, 2.225, 0.39, 0.09, 0.075)));
  const tail = joined([-0.64, 0.64].map((x) => box(x, 0.71, -2.24, 0.43, 0.095, 0.075)));
  const paint = new THREE.InstancedMesh(joined([lowerShell.paint, roof]), surface(0xffffff, 0.42), count);
  const tireMesh = new THREE.InstancedMesh(tires, surface(0x29292c), count * 4);
  const body = [paint, new THREE.InstancedMesh(cabin, surface(0x303c46, 0.34), count),
    new THREE.InstancedMesh(lowerShell.wells, surface(0x22272d), count),
    new THREE.InstancedMesh(lamps, surface(0xd1ddd9, 0.42), count),
    new THREE.InstancedMesh(tail, surface(0x8d2b32, 0.42), count)];
  const indicators = new THREE.InstancedMesh(joined([
    box(0, .72, 2.265, .13, .105, .055), box(0, .71, -2.28, .13, .105, .055),
  ]), new THREE.MeshStandardMaterial({ color: 0xffc540, emissive: 0xff9200, emissiveIntensity: 1.1 }), seeds.length);
  const pieces = [...body, tireMesh, indicators];
  let time = 0;
  const palette = [0x343d43, 0xa7a8a4, 0x842e32, 0xe3ded1, 0x4d6171, 0xa38b69]
    .map(color => new THREE.Color(color));
  const sphere = new THREE.Sphere();
  function radiusFromOrigin(geometry: THREE.BufferGeometry) {
    geometry.computeBoundingSphere();
    const bounds = geometry.boundingSphere!;
    return bounds.center.length() + bounds.radius;
  }
  const bodyRadius = Math.max(...body.map(piece => radiusFromOrigin(piece.geometry))) + 1.06;
  const tireRadius = radiusFromOrigin(tires);
  pieces.forEach((piece) => {
    piece.name = 'Traffic cars';
    piece.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Cars span several blocks and their transforms change each frame.
    piece.frustumCulled = false;
    root.add(piece);
  });
  const frame = new THREE.Object3D();
  const tire = new THREE.Object3D();
  const wheelPosition = new THREE.Vector3();
  const pivot = new THREE.Vector3();
  const nominalWheels = [trafficAxles[0], trafficAxles[1]].flatMap(z => [trafficHalfTrack, -trafficHalfTrack]
    .map(x => ({ x, y: trafficWheelRadius, z, roll: 0, steering: 0 })));
  function place(frustum: THREE.Frustum, slot: number,
    pose: Pose & { pitch?: number; roll?: number; groundHeight?: number; physical?: CityRigidFrame }, index: number) {
    frame.position.set(pose.x, pose.groundHeight ?? trafficBodyBase, pose.z);
    frame.rotation.set(0, pose.yaw, 0, 'YXZ');
    // Modest body dimension changes give hatchback, sedan and wagon proportions.
    frame.scale.set(...trafficBodyScale(index));
    if (pose.physical) {
      const { position, rotation } = pose.physical;
      frame.scale.setScalar(1);
      frame.position.set(position.x, position.y, position.z);
      frame.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    }
    const wheels = pose.physical?.wheels ?? nominalWheels;
    const wheelRadius = wheels.reduce((largest, wheel) => Math.max(largest, Math.hypot(wheel.x, wheel.y, wheel.z)), 0);
    sphere.set(frame.position, Math.max(bodyRadius, wheelRadius + tireRadius) *
      Math.max(frame.scale.x, frame.scale.y, frame.scale.z));
    if (!frustum.intersectsSphere(sphere)) return false;
    wheels.forEach((wheel, wheelIndex) => {
      wheelPosition.set(wheel.x, wheel.y, wheel.z).multiply(frame.scale).applyQuaternion(frame.quaternion);
      tire.position.copy(frame.position).add(wheelPosition);
      tire.quaternion.copy(frame.quaternion);
      tire.rotateY(wheel.steering);
      tire.rotateX(wheel.roll);
      tire.scale.copy(frame.scale);
      tire.updateMatrix();
      tireMesh.setMatrixAt(slot * 4 + wheelIndex, tire.matrix);
    });
    if (!pose.physical) {
      frame.rotation.set(pose.pitch ?? 0, pose.yaw, pose.roll ?? 0, 'YXZ');
      frame.position.y += 0.53 * frame.scale.y;
    }
    pivot.set(0, 0.53 * frame.scale.y, 0);
    frame.position.sub(pivot.applyQuaternion(frame.quaternion));
    frame.updateMatrix();
    body.forEach(piece => piece.setMatrixAt(slot, frame.matrix));
    paint.setColorAt(slot, palette[index % palette.length]);
    return true;
  }

  function present(frustum: THREE.Frustum, cars: readonly { index: number; frame: DrivingFrame }[]) {
    const acquired = new Map(cars.map(car => [car.index, car.frame]));
    let slot = 0, indicatorCount = 0;
    const blink = Math.floor(time / .42) % 2 === 0;
    simulation.states().forEach((pose, index) => {
      const live = acquired.get(index);
      if (live) {
        const { telemetry } = live;
        if (place(frustum, slot, { ...live, pitch: telemetry.bodyPitch, roll: telemetry.bodyRoll,
          groundHeight: telemetry.groundHeight + telemetry.bodyHeave }, index)) slot++;
        return;
      }
      if (!pose.active || !place(frustum, slot, pose, index)) return;
      slot++;
      if (!blink || !pose.signal) return;
      wheelPosition.set(.77 * pose.signal, 0, 0).multiply(frame.scale).applyQuaternion(frame.quaternion);
      frame.position.add(wheelPosition);
      frame.updateMatrix();
      indicators.setMatrixAt(indicatorCount++, frame.matrix);
    });
    simulation.parkedStates().forEach((pose, index) => {
      if (place(frustum, slot, pose, seeds.length + index)) slot++;
    });
    indicators.count = indicatorCount;
    for (const mesh of body) mesh.count = slot;
    tireMesh.count = slot * 4;
    pieces.forEach(piece => { piece.instanceMatrix.needsUpdate = true; });
    if (paint.instanceColor) paint.instanceColor.needsUpdate = true;
    signals(simulation.aspect);
  }
  function step(dt: number, externalObstacles?: readonly DrivingObstacle[]) {
    time += dt;
    simulation.step(dt, externalObstacles);
  }

  // Physics sync remains on the game tick. Only the final poses feed the renderer.
  return { ...controls, step, reseat: simulation.reseat,
    syncPhysical: simulation.syncPhysical, present };
}

export function locateSignalPoles(world: Pick<World, 'roads' | 'paths'>,
  signals: ReturnType<typeof makeCityTraffic>['signals'], map?: StreetMap) {
  const roads = world.roads.filter(way => (way.layer ?? 0) >= 0);
  const clearance = .45 + curbExtraWidth / 2;
  const onRoad = roadLookup(roads, clearance);
  const nearRoad = roadLookup(roads, 4.5);
  const asphalt = [centralAvenuePavement(world), ...leninaStreet(world.roads).aprons].filter(r => r.length >= 3);
  const crossings = confirmedCrossings(world);
  const onCrossing = roadLookup(crossings.map(({ path }) => ({ ...path, width: Math.max(3.3, path.width) })), .25);
  const clear = (x: number, z: number) => nearRoad(x, z) && !onRoad(x, z) && !onCrossing(x, z) &&
    !touchesMetroParapet(x, z, .35) && metroStreetStair(x, z) === undefined && (map?.open(x, z, .35) ?? true) &&
    !asphalt.some(ring => insideRing(x, z, ring) ||
      ring.some((a, i) => segmentDistance([x, z], a, ring[(i + 1) % ring.length]) <= clearance));
  const vehicles: typeof signals = [];
  for (const { pose, phase } of signals) {
    const { x, z, yaw } = pose;
    const rightX = -Math.cos(yaw), rightZ = Math.sin(yaw);
    const forward = Math.sin(yaw), forwardZ = Math.cos(yaw);
    // Stay upstream of the stop by default. At a skewed junction the
    // cross street may still cover the nominal lane-side mast position.
    const candidates = [0, -2, -4, -6, -9, -12, -16, -20, 2].flatMap(along =>
      [1, -1].flatMap(side => Array.from({ length: 73 }, (_, i) => {
        const across = side * i * .25;
        return { x: x + forward * along + rightX * across, z: z + forwardZ * along + rightZ * across,
          score: Math.abs(across) + Math.abs(along) * 1.4 + (side < 0 ? 4 : 0) };
      }))).sort((a, b) => a.score - b.score);
    const site = candidates.find(p => clear(p.x, p.z));
    if (!site || vehicles.some(({ pose: p, phase: other }) =>
      Math.hypot(site.x - p.x, site.z - p.z) < 1 && Math.cos(p.yaw - yaw) > .9 && other === phase)) continue;
    vehicles.push({ phase, pose: { x: site.x, z: site.z, yaw } });
  }
  const pedestrians = crossings.flatMap(({ path, phase }) => {
    const route = walkLine(path.points);
    return [0, route.length].flatMap(end => {
      const { point: [x, z], yaw } = route.at(end);
      const facing = yaw + (end ? Math.PI : 0);
      const sideX = Math.cos(facing), sideZ = -Math.sin(facing);
      const awayX = -Math.sin(facing), awayZ = -Math.cos(facing);
      for (let away = -.5; away <= 5; away += .25) {
        for (const side of [2, -2, 2.5, -2.5, 3, -3]) {
          const px = x + sideX * side + awayX * away, pz = z + sideZ * side + awayZ * away;
          if (clear(px, pz)) return [{ id: path.id, end, phase, pose: { x: px, z: pz, yaw: facing } }];
        }
      }
      return [];
    });
  });
  return { vehicles, pedestrians };
}

function addSignals(root: THREE.Group, sites: ReturnType<typeof locateSignalPoles>, map?: StreetMap) {
  const group = new THREE.Group();
  group.name = 'Traffic signals';
  const metal = surface(0x3c494a);
  const colors = [0xe7362e, 0xf3aa38, 0x3be973];
  const aspects: SignalAspect[] = ['red', 'amber', 'green'];
  const lampMaterial = (color: number) =>
    new THREE.MeshStandardMaterial({ color: 0x1d2321, emissive: color, emissiveIntensity: 0 }),
    indicators = ([0, 1] as const).map(() => colors.map(lampMaterial)),
    pedestrians = ([0, 1] as const).map(() => [colors[0], colors[2]].map(lampMaterial));
  for (const { pose, phase } of sites.vehicles) {
    const pole = new THREE.Group();
    pole.position.set(pose.x, map?.elevation(pose.x, pose.z) ?? 0, pose.z);
    pole.rotation.y = pose.yaw;
    pole.add(new THREE.Mesh(joined([
      cylinder(0, 1.57, 0, 0.037, 0.07, 3.14),
      box(0, 3.12, -0.04, 0.29, 0.77, 0.18),
    ]), metal));
    indicators[phase].forEach((material, lamp) => {
      const lens = new THREE.CylinderGeometry(0.075, 0.075, 0.025, 10)
        .rotateX(Math.PI / 2).translate(0, 3.36 - 0.24 * lamp, -0.145);
      pole.add(new THREE.Mesh(lens, material));
    });
    group.add(pole);
  }
  for (const { pose: { x, z, yaw }, phase } of sites.pedestrians) {
    const pole = new THREE.Group();
    pole.position.set(x, map?.elevation(x, z) ?? 0, z);
    pole.rotation.y = yaw;
    pole.add(new THREE.Mesh(joined([
      cylinder(0, 1.22, 0, 0.032, 0.052, 2.44),
      box(0, 2.37, -0.04, 0.25, 0.47, 0.18),
    ]), metal));
    pedestrians[phase].forEach((material, i) => {
      const y = 2.47 - i * 0.19;
      pole.add(new THREE.Mesh(joined([
        new THREE.SphereGeometry(0.025, 6, 4).translate(0, y + 0.043, -0.137),
        box(0, y - 0.020, -0.137, 0.049, 0.090, 0.014),
      ]), material));
    });
    group.add(pole);
  }
  root.add(group);
  return (aspectFor: (phase: 0 | 1) => SignalAspect) => {
    for (const phase of [0, 1] as const) {
      const aspect = aspectFor(phase);
      indicators[phase].forEach((material, i) => {
        material.emissiveIntensity = aspect === aspects[i] ? 0.95 : 0.04;
      });
      pedestrians[phase][0].emissiveIntensity = aspect === 'green' ? 0.04 : 0.95;
      pedestrians[phase][1].emissiveIntensity = aspect === 'green' ? 0.95 : 0.04;
    }
  };
}

export async function makeStreetProps(world: World, afterFurniture: () => Promise<void>,
  terrainBlocked?: (x: number, z: number, radius: number) => boolean, physics?: CityRigidPhysics, map?: StreetMap,
  takeoverFixture?: DrivePose) {
  const root = new THREE.Group();
  root.name = 'Lenin Square street props';
  const isClear = streetClearance(world);
  const seats = furniture(root, isClear, map);
  await afterFurniture();
  return { root, seats, ...traffic(root, world, createStreetTraffic(world, terrainBlocked, physics, isClear, takeoverFixture), physics, map) };
}
