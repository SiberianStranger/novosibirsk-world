import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCityTraffic } from '../simulation/city-traffic';
import { createJunctionTraffic, type DrivingObstacle, type SignalAspect } from '../simulation/driving';
import { trafficAxles, trafficBodyBase, trafficBodyCabin, trafficBodyRoof, trafficBodyScale, trafficBodyShell,
  trafficCabinBevel, trafficHalfTrack, trafficRoofBevel, trafficShellHalfWidth, trafficWheelRadius } from '../simulation/traffic-car-body';
import { sedan } from '../simulation/car-ground';
import type { Square, Way } from '../world/area';
import { confirmedCrossings, walkLine } from '../world/pedestrian-crossings';
import { leninaStreet } from './lenina-street';
import { sedanShell } from './sedan-shell';

type Point = [number, number];
type Road = { kind: string; points: Point[]; width: number; name?: string; layer?: number };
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

function metroEntrance(position: Point, paths: Road[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Ploshchad Lenina entrance 2';
  group.position.set(position[0], 0, position[1]);
  for (const path of paths) {
    if (path.kind !== 'steps' || path.points.length < 2) continue;
    const last = path.points.length - 1;
    const adjacent = segmentDistance(position, path.points[0], path.points[0]) < 0.2 ? path.points[1]
      : segmentDistance(position, path.points[last], path.points[last]) < 0.2 ? path.points[last - 1] : undefined;
    if (adjacent) {
      group.rotation.y = Math.atan2(position[0] - adjacent[0], position[1] - adjacent[1]);
      break;
    }
  }

  const sideWalls = [-1.65, 1.65].flatMap((x) => [
    box(x, 0.31, -2.5, 0.32, 0.62, 5.0),
    box(x, 0.645, -2.5, 0.46, 0.10, 5.10),
  ]);
  const granite = joined([...sideWalls, box(0, 0.39, -5.02, 3.6, 0.78, 0.30)]);
  group.add(new THREE.Mesh(granite, surface(0x827571)));

  // The P1 surface stays continuous here. Low treads and a shadowed recess mark the entrance.
  const treads = Array.from({ length: 8 }, (_, i) => {
    const top = 0.18 - i * 0.014;
    return box(0, top * 0.5, -0.88 - i * 0.42, 2.97, top, 0.42);
  });
  group.add(new THREE.Mesh(joined(treads), surface(0x6d6561)));
  group.add(new THREE.Mesh(joined([
    box(0, 0.045, -4.46, 2.96, 0.08, 1.08),
    box(0, 0.38, -4.85, 2.95, 0.64, 0.11),
  ]), surface(0x24262a)));
  group.add(new THREE.Mesh(joined([-1.46, 1.46].flatMap((x) => [
    box(x, 0.88, -2.72, 0.047, 0.045, 4.46),
    ...[-0.65, -1.93, -3.28, -4.66].map((z) => box(x, 0.73, z, 0.042, 0.31, 0.042)),
  ])), surface(0x303b3c)));

  const sign = new THREE.Group();
  sign.position.set(2.1, 2.52, -1.1);
  sign.add(new THREE.Mesh(cylinder(0, -1.29, 0, 0.037, 0.065, 2.48), surface(0x374444)));
  const rim = new THREE.CylinderGeometry(0.51, 0.51, 0.10, 32).rotateX(Math.PI / 2);
  const disc = new THREE.CylinderGeometry(0.45, 0.45, 0.109, 32).rotateX(Math.PI / 2);
  sign.add(new THREE.Mesh(rim, surface(0x2c7854)), new THREE.Mesh(disc, surface(0xf7eee1)));
  const letter = outline([
    [-0.33, -0.26], [-0.33, 0.27], [-0.23, 0.27], [0, -0.025], [0.23, 0.27], [0.33, 0.27],
    [0.33, -0.26], [0.219, -0.26], [0.219, 0.091], [0, -0.18], [-0.219, 0.091], [-0.219, -0.26],
  ], 0.026, 0.008);
  const red = surface(0xb52429);
  const front = new THREE.Mesh(letter, red);
  front.position.z = 0.052;
  const back = new THREE.Mesh(letter, red);
  back.position.z = -0.052;
  back.rotation.y = Math.PI;
  sign.add(front, back);
  group.add(sign);
  return group;
}

function segmentDistance(point: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq ? THREE.MathUtils.clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSq, 0, 1) : 0;
  return Math.hypot(point[0] - a[0] - dx * t, point[1] - a[1] - dz * t);
}

function isClear(point: Point, lines: Road[], clearance: number) {
  return lines.every((line) => line.points.slice(1).every((end, i) =>
    segmentDistance(point, line.points[i], end) >= line.width / 2 + clearance,
  ));
}

function furniture(root: THREE.Group, world: World) {
  const solids = [...world.paths, ...world.roads];
  // Offsets are illustrative placements. These strips flank the central pedestrian route.
  const preferredBenches: Point[] = [[115, -114], [137, -116], [160, -119], [108, -164], [136, -173], [157, -182]];
  const preferredLights: Point[] = [[58, -196], [65, -178], [70, -159], [98, -154], [122, -154], [148, -156],
    [174, -159], [96, -114], [125, -113], [154, -115], [177, -117], [45, -229], [66, -223]];
  const benches = preferredBenches.filter((p) => isClear(p, solids, 1.25));
  const lights = preferredLights.filter((p) => isClear(p, solids, 0.75));
  const metal = surface(0x303b3e);
  const wood = surface(0x7b543e);
  const glass = surface(0xe5dfcb, 0.47);
  const frame = new THREE.Object3D();

  function place(geometry: THREE.BufferGeometry, material: THREE.Material, points: Point[], yaw = 0) {
    if (!points.length) { geometry.dispose(); return; }
    const meshes = new THREE.InstancedMesh(geometry, material, points.length);
    points.forEach(([x, z], i) => {
      frame.position.set(x, 0, z);
      frame.rotation.set(0, yaw, 0);
      frame.updateMatrix();
      meshes.setMatrixAt(i, frame.matrix);
    });
    meshes.instanceMatrix.needsUpdate = true;
    root.add(meshes);
  }

  place(joined([-0.68, 0.68].flatMap((x) => [
    box(x, 0.22, 0, 0.065, 0.44, 0.39), box(x, 0.67, -0.19, 0.058, 0.46, 0.058),
  ])), metal, benches, 0.15);
  place(joined([
    ...[-0.149, -0.046, 0.057, 0.16].map((z) => box(0, 0.45, z, 1.79, 0.055, 0.088)),
    ...[0.62, 0.74, 0.86].map((y) => box(0, y, -0.2, 1.79, 0.091, 0.045)),
  ]), wood, benches, 0.15);
  place(joined([
    cylinder(0, 0.14, 0, 0.105, 0.17, 0.28), cylinder(0, 2.07, 0, 0.046, 0.071, 3.95),
    box(0, 3.93, 0.25, 0.067, 0.06, 0.57), box(0, 3.98, 0.57, 0.23, 0.09, 0.44),
  ]), metal, lights, 0.2);
  place(box(0, 3.912, 0.57, 0.19, 0.043, 0.35), glass, lights, 0.2);
}

function parkedCars(world: World): Pose[] {
  const obstacles = [...world.paths, ...world.roads];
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
    if (!isClear(location, obstacles, 2.6)) continue;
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

export function createStreetTraffic(world: World, terrainBlocked?: (x: number, z: number, radius: number) => boolean) {
  const { seeds, signals } = makeCityTraffic(world.roads, world.paths, world.playableCells);
  const parked = [...parkedCars(world), ...leninaStreet(world.roads).cars];
  return { seeds, signals, parked, simulation: createJunctionTraffic(seeds, parked, terrainBlocked) };
}

function traffic(root: THREE.Group, world: World, terrainBlocked?: (x: number, z: number, radius: number) => boolean) {
  const { seeds, parked, signals: signalSites, simulation } = createStreetTraffic(world, terrainBlocked);
  const count = seeds.length + parked.length;
  if (!count) return { step: simulation.step, getObstacles: simulation.obstacles, cars: simulation.states, reseat: simulation.reseat, isGreen: simulation.isGreen };
  const signals = addSignals(root, signalSites, confirmedCrossings(world));

  const lowerShell = sedanShell(trafficBodyShell, trafficShellHalfWidth, 0.37,
    trafficAxles, trafficWheelRadius, sedan.maxCompression, 0.48);
  const cabin = outline(trafficBodyCabin, 1.39, trafficCabinBevel).translate(0, 0, -0.695).rotateY(-Math.PI / 2);
  const roof = outline(trafficBodyRoof, 1.37, trafficRoofBevel).translate(0, 0, -0.685).rotateY(-Math.PI / 2);
  const tires = joined([-trafficHalfTrack, trafficHalfTrack].flatMap((x) => trafficAxles.map((z) =>
    new THREE.CylinderGeometry(trafficWheelRadius, trafficWheelRadius, sedan.tireWidth, 16)
      .rotateZ(Math.PI / 2).translate(x, trafficWheelRadius, z),
  )));
  const lamps = joined([-0.64, 0.64].map((x) => box(x, 0.73, 2.225, 0.39, 0.09, 0.075)));
  const tail = joined([-0.64, 0.64].map((x) => box(x, 0.71, -2.24, 0.43, 0.095, 0.075)));
  const paint = new THREE.InstancedMesh(joined([lowerShell.paint, roof]), surface(0xffffff, 0.42), count);
  const tireMesh = new THREE.InstancedMesh(tires, surface(0x29292c), count);
  const body = [paint, new THREE.InstancedMesh(cabin, surface(0x303c46, 0.34), count),
    new THREE.InstancedMesh(lowerShell.wells, surface(0x22272d), count),
    new THREE.InstancedMesh(lamps, surface(0xd1ddd9, 0.42), count),
    new THREE.InstancedMesh(tail, surface(0x8d2b32, 0.42), count)];
  const pieces = [...body, tireMesh];
  const palette = [0x343d43, 0xa7a8a4, 0x842e32, 0xe3ded1, 0x4d6171, 0xa38b69];
  pieces.forEach((piece) => {
    piece.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Cars span several blocks and their transforms change each frame.
    piece.frustumCulled = false;
    root.add(piece);
  });
  for (let i = 0; i < count; i++) paint.setColorAt(i, new THREE.Color(palette[i % palette.length]));
  const frame = new THREE.Object3D();
  const pivot = new THREE.Vector3();
  function place(pose: Pose & { pitch?: number; roll?: number }, i: number, active = true) {
    frame.position.set(pose.x, trafficBodyBase, pose.z);
    frame.rotation.set(0, pose.yaw, 0, 'YXZ');
    // Modest body dimension changes give hatchback, sedan and wagon proportions.
    frame.scale.set(...trafficBodyScale(i));
    if (!active) frame.scale.setScalar(0);
    frame.updateMatrix();
    tireMesh.setMatrixAt(i, frame.matrix);
    frame.rotation.set(pose.pitch ?? 0, pose.yaw, pose.roll ?? 0, 'YXZ');
    pivot.set(0, 0.53 * frame.scale.y, 0);
    frame.position.y += pivot.y;
    frame.position.sub(pivot.applyQuaternion(frame.quaternion));
    frame.updateMatrix();
    body.forEach((piece) => piece.setMatrixAt(i, frame.matrix));
  }

  function sync() {
    simulation.states().forEach((pose, i) => place(pose, i, pose.active));
    simulation.parkedStates().forEach((pose, i) => place(pose, seeds.length + i));
    pieces.forEach((piece) => { piece.instanceMatrix.needsUpdate = true; });
    signals(simulation.aspect);
  }
  function step(dt: number, externalObstacles?: readonly DrivingObstacle[]) {
    simulation.step(dt, externalObstacles);
    sync();
  }
  function reseat(obstacles: readonly DrivingObstacle[]) {
    simulation.reseat(obstacles);
    sync();
  }

  sync();
  return { step, getObstacles: simulation.obstacles, cars: simulation.states, reseat, isGreen: simulation.isGreen };
}

function addSignals(root: THREE.Group, signals: ReturnType<typeof makeCityTraffic>['signals'],
  pedestrianCrossings: ReturnType<typeof confirmedCrossings>) {
  const group = new THREE.Group();
  group.name = 'Traffic signals';
  const metal = surface(0x3c494a);
  const colors = [0xe7362e, 0xf3aa38, 0x3be973];
  const aspects: SignalAspect[] = ['red', 'amber', 'green'];
  const lampMaterial = (color: number) =>
    new THREE.MeshStandardMaterial({ color: 0x1d2321, emissive: color, emissiveIntensity: 0 }),
    indicators = ([0, 1] as const).map(() => colors.map(lampMaterial)),
    pedestrians = ([0, 1] as const).map(() => [colors[0], colors[2]].map(lampMaterial));
  const positions: Pose[] = [];
  for (const { pose, phase } of signals) {
    if (positions.some((p) => Math.hypot(p.x - pose.x, p.z - pose.z) < 4)) continue;
    positions.push(pose);
    const pole = new THREE.Group();
    pole.position.set(pose.x, 0, pose.z);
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
  for (const { path, phase } of pedestrianCrossings) {
    const route = walkLine(path.points);
    for (const end of [0, route.length]) {
      const { point: [x, z], yaw } = route.at(end);
      const facing = yaw + (end ? Math.PI : 0);
      const pole = new THREE.Group();
      pole.position.set(x + Math.cos(facing) * 1.7, 0, z - Math.sin(facing) * 1.7);
      pole.rotation.y = facing;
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

export function makeStreetProps(world: World, terrainBlocked?: (x: number, z: number, radius: number) => boolean) {
  const root = new THREE.Group();
  root.name = 'Lenin Square street props';
  root.add(metroEntrance(world.landmarks.metro.position, world.paths));
  furniture(root, world);
  return { root, ...traffic(root, world, terrainBlocked) };
}
