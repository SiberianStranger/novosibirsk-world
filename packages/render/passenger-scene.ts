import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stationFloor, type PassengerNetwork, type PassengerPresentation } from '../simulation/passenger';
import { urbanBus } from '../simulation/bus-driving';
import type { ScheduledBusFrame } from '../simulation/scheduled-buses';

const interiorOffset = -128;
const matte = (color: number, emissiveIntensity = 0) => new THREE.MeshStandardMaterial({
  color, roughness: 0.82, emissive: emissiveIntensity ? color : 0, emissiveIntensity,
});

function box(parent: THREE.Group, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, l: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function batchStatic(group: THREE.Group, dynamic: readonly THREE.Object3D[] = []) {
  const materials = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material) || dynamic.includes(child)) continue;
    const meshes = materials.get(child.material);
    if (meshes) meshes.push(child);
    else materials.set(child.material, [child]);
  }
  for (const [material, meshes] of materials) {
    if (meshes.length < 2) continue;
    const transformed = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(transformed);
    transformed.forEach((geometry) => geometry.dispose());
    if (!merged) continue;
    meshes.forEach((mesh) => { mesh.removeFromParent(); mesh.geometry.dispose(); });
    group.add(new THREE.Mesh(merged, material));
  }
}

function sign(parent: THREE.Group, text: string, x: number, y: number, z: number, width: number, height: number, background = '#223642') {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#f0f0e9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 71px system-ui';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2, 730);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return box(parent, new THREE.MeshBasicMaterial({ map }), x, y, z, width, height, 0.025);
}

function floorSegment(parent: THREE.Group, material: THREE.Material, start: number, end: number, width: number) {
  const y = stationFloor(start), endY = stationFloor(end);
  const slab = box(parent, material, 0, (y + endY) / 2 - 0.07, (start + end) / 2,
    width, 0.14, Math.hypot(end - start, y - endY));
  slab.rotation.x = Math.atan2(y - endY, end - start);
}

function station(network: PassengerNetwork) {
  const group = new THREE.Group();
  const stone = matte(0x9f9889, 0.16), floor = matte(0x625b53, 0.24);
  const stripe = matte(0xc7a753, 0.4), iron = matte(0x363a3d, 0.23), luminous = matte(0xe0e3d5, 0.8);
  const track = matte(0x282b30, 0.17), red = matte(0x7f3a38, 0.45);
  const boundaries = [0, 1.2, 13, 14, 36];
  boundaries.slice(1).forEach((z, i) => floorSegment(group, floor, boundaries[i], z, i === 3 ? 9 : 2.85));
  for (let i = 0; i < 13; i++) {
    const z = i + 0.5, y = stationFloor(z);
    for (const side of [-1, 1]) {
      box(group, stone, side * 1.47, y + 1.22, z, 0.18, 2.8, 1.07);
      box(group, iron, side * 1.34, y + 0.87, z, 0.048, 0.052, 1.06);
    }
    box(group, stone, 0, y + 2.73, z, 3.1, 0.18, 1.12);
    if (i % 4 === 0) box(group, luminous, 0, y + 2.65, z, 1.3, 0.055, 0.22);
  }
  const y = stationFloor(18);
  for (const side of [-1, 1]) {
    box(group, stripe, side * 4.25, y + 0.011, 25.2, 0.29, 0.022, 21);
    box(group, track, side * 6.05, y - 0.64, 25.3, 3.6, 0.19, 23);
    box(group, stone, side * 7.75, y + 1.47, 25.3, 0.25, 4.5, 23);
    box(group, red, side * 7.6, y + 0.81, 25.3, 0.04, 1.12, 22.8);
    for (const gap of [-0.69, 0.69]) box(group, iron, side * 5.94 + gap, y - 0.29, 25.3, 0.067, 0.08, 22.8);
  }
  box(group, stone, 0, y + 3.63, 25, 15.85, 0.3, 22.4);
  box(group, stone, 0, y + 1.7, 36.3, 15.9, 3.7, 0.22);
  for (const z of [17, 21.5, 26, 30.5, 34.5]) {
    box(group, luminous, 0, y + 3.425, z, 7.2, 0.055, 0.14);
    for (const side of [-1, 1]) box(group, stone, side * 4.46, y + 1.7, z, 0.31, 3.4, 0.34);
  }
  const boards = network.metro.stops.map(({ label }) => sign(group, label, 0, y + 2.64, 35.95, 5.5, 0.67));
  const back = sign(group, '↑  Выход в город', 0, y + 2.05, 14.13, 2.53, 0.39);
  back.position.z += 0.09;
  const direction = sign(group, `К поездам → ${network.metro.direction}`, 2.4, y + 2.57, 21.6, 4.3, 0.42);
  direction.rotation.y = Math.PI;
  batchStatic(group);
  return { group, boards };
}

function cabin(bus: boolean, route: string) {
  const group = new THREE.Group();
  const cream = matte(bus ? 0xd3d5c7 : 0xe3e4dd, 0.28), grey = matte(0x535b60, 0.24);
  const upholstery = matte(bus ? 0x334d69 : 0x853b39, 0.3), frame = matte(0x323638, 0.25);
  const window = matte(bus ? 0x42657c : 0x344551, 0.25), luminous = matte(0xe8eee2, 1);
  const bars = matte(bus ? 0xd4a63b : 0xb0b6b9, 0.24);
  const reflection = matte(bus ? 0x829a98 : 0xa8aaa0, 0.52);
  const windowMotion: { part: THREE.Mesh; start: number; length: number }[] = [];
  const half = bus ? 4.65 : 8.15;
  const sideX = bus ? 1.24 : 1.42;
  box(group, grey, 0, -0.1, 0, sideX * 2, 0.2, half * 2);
  box(group, cream, 0, 2.48, 0, sideX * 2.02, 0.13, half * 2);
  box(group, luminous, 0, 2.402, 0, 0.21, 0.045, 2 * half - 0.7);
  for (const side of [-1, 1]) {
    const x = side * sideX;
    for (const [center, length] of [[-0.5 * (half + 0.75), half - 0.75], [0.5 * (half + 0.75), half - 0.75]]) {
      box(group, cream, x, 0.51, center, 0.15, 1.04, length);
      box(group, window, x, 1.54, center, 0.125, 0.93, length - 0.05);
      box(group, cream, x, 2.17, center, 0.15, 0.34, length);
      const glint = box(group, reflection, x - side * 0.067, bus ? 1.54 : 1.83, center, 0.009, bus ? 0.49 : 0.12, 0.4);
      windowMotion.push({ part: glint, start: center - length / 2 + 0.31, length: length - 0.62 });
    }
    const doors = box(group, cream, x, 1.13, 0, 0.14, 2.26, 1.49);
    const doorWindow = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.78, 1.17), window);
    doorWindow.position.set(-side * 0.077, 0.45, 0);
    doors.add(doorWindow);
    doors.name = side > 0 ? 'doors-plus' : 'doors-minus';
    for (let z = -half + 1; z < half - 0.7; z += bus ? 1.3 : 1.15) {
      box(group, frame, x - side * 0.064, 1.55, z, 0.053, 0.97, 0.07);
      if (Math.abs(z) < 1.15) continue;
      const seatX = side * (sideX - 0.37);
      box(group, upholstery, seatX, 0.47, z, 0.67, 0.13, 0.63);
      if (bus) box(group, upholstery, seatX, 0.88, z - 0.31, 0.64, 0.74, 0.12);
      else box(group, upholstery, x - side * 0.16, 0.77, z, 0.19, 0.52, 0.64);
      box(group, frame, seatX, 0.22, z, 0.135, 0.43, 0.13);
    }
    const rail = new THREE.CylinderGeometry(0.029, 0.029, 2 * half - 0.95, 8).rotateX(Math.PI / 2);
    const pole = new THREE.Mesh(rail, bars);
    pole.position.set(side * 0.67, 2.15, 0);
    group.add(pole);
  }
  for (const z of [-half + 0.12, half - 0.12]) {
    box(group, cream, 0, 0.45, z, sideX * 2, 0.9, 0.16);
    box(group, window, 0, 1.52, z, sideX * 2 - 0.24, 1.19, 0.17);
  }
  sign(group, route, 0, 2.12, half - 0.25, 1.75, 0.28).rotation.y = Math.PI;
  const pulse = new THREE.PointLight(0xdacdd4, 9, 15, 1.6);
  pulse.position.set(0, 1.78, 0);
  group.add(pulse);
  function moveLight(progress: number) {
    for (const { part, start, length } of windowMotion) {
      part.position.z = start + length * ((1 - (progress * (bus ? 7 : 18)) % 1) % 1);
    }
  }
  const door = group.getObjectByName(bus ? 'doors-minus' : 'doors-plus')!;
  batchStatic(group, [door, group.getObjectByName(bus ? 'doors-plus' : 'doors-minus')!, ...windowMotion.map(({part}) => part)]);
  return { group, door, moveLight };
}

function streetBus(network: PassengerNetwork, destination?: string) {
  const group = new THREE.Group();
  const body = matte(0xd1d3c6), skirt = matte(0x416168), window = matte(0x2b3b46);
  const tires = matte(0x272729), headlight = matte(0xbad9d3, 0.3);
  const doorway = matte(0x242a2b, 0.12);
  const indicator = [matte(0xab742e, 0.11), matte(0xab742e, 0.11)];
  const wheels: THREE.Mesh[] = [];
  box(group, skirt, 0, 0.65, 0, 2.48, 0.61, 10.4);
  box(group, body, 0, 1.53, 0, 2.25, 1.36, 10.4);
  box(group, body, 0, urbanBus.roofHeight - 0.13, 0, 2.46, 0.26, 10.38);
  for (const side of [-1, 1]) {
    for (let z = -4.63; z < 4.7; z += 1.34)
      box(group, window, side * 1.22, 2.34, z, 0.085, 0.86, 1.24);
    for (const z of [-2.97, 3.0]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.31, 18).rotateZ(Math.PI / 2), tires);
      wheel.position.set(side * 1.15, 0.51, z);
      group.add(wheel);
      wheels.push(wheel);
    }
    box(group, headlight, side * 0.86, 0.77, 5.22, 0.48, 0.14, 0.06);
    for (const end of [-1, 1]) box(group, indicator[side > 0 ? 0 : 1], side * 1.02, 0.99, end * 5.22, 0.31, 0.13, 0.06);
  }
  box(group, window, 0, 2.28, 5.19, 2.26, 0.93, 0.08);
  box(group, window, 0, 2.22, -5.19, 2.18, 0.79, 0.08);
  sign(group, destination ? `${network.bus.route}  ${destination}` : network.bus.route,
    0, 2.79, 5.23, 2.17, 0.24);
  const door = new THREE.Group();
  box(group, doorway, -1.249, 1.6, 0, 0.018, 1.92, 1.3);
  door.position.set(-1.22, 0, 0);
  box(door, skirt, 0, 1.22, 0, 0.085, 1.43, 1.37);
  box(door, window, 0, 2.13, 0, 0.086, 0.91, 1.37);
  box(door, body, -0.044, 1.73, 0, 0.025, 1.99, 0.045);
  group.add(door);
  const driverDoor = new THREE.Group();
  box(group, doorway, 1.249, 1.6, urbanBus.driverDoor, 0.018, 1.92, 0.75);
  driverDoor.position.set(1.23, 0, urbanBus.driverDoor);
  box(driverDoor, skirt, 0, 1.21, 0, 0.074, 1.45, 0.82);
  box(driverDoor, window, 0.01, 2.16, 0, 0.076, 0.86, 0.77);
  box(driverDoor, body, 0.05, 1.42, 0.23, 0.019, 0.05, 0.14);
  group.add(driverDoor);
  batchStatic(group, wheels);
  const materials = new Set<THREE.Material>();
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && !Array.isArray(object.material)) materials.add(object.material);
  });
  return { group, door, driverDoor, indicator, wheels, materials, opacity: 1 };
}

export function createPassengerScene(network: PassengerNetwork, driver?: THREE.Object3D, animateDriver?: (dt: number, speed: number) => void) {
  const root = new THREE.Group();
  root.name = 'P3 passenger service';
  const interiors = new THREE.Group();
  interiors.position.y = interiorOffset;
  root.add(interiors);
  const platforms = station(network);
  const metro = cabin(false, network.metro.direction);
  const bus = cabin(true, network.bus.route);
  const roadBus = streetBus(network);
  const extraBuses: ReturnType<typeof streetBus>[] = [];
  const streetStops = new THREE.Group();
  const post = matte(0x384346);
  network.bus.stops.forEach((stop) => {
    const [x, z] = stop.boarding ?? stop.position;
    box(streetStops, post, x, 1.22, z, 0.065, 2.45, 0.065);
    const marker = sign(streetStops, `8 · ${stop.label}`, x, 2.39, z, 1.1, 0.29);
    marker.rotation.y = Math.PI / 2;
  });
  const [exitX, exitZ] = network.metro.stops[1].position;
  sign(streetStops, 'М · 6', exitX, 2.34, exitZ + 0.2, 0.98, 0.45, '#286143');
  sign(streetStops, network.metro.stops[1].label, exitX, 1.97, exitZ + 0.2, 2.35, 0.3);
  root.add(roadBus.group, streetStops);
  if (driver) { driver.visible = false; root.add(driver); }
  interiors.add(platforms.group, metro.group, bus.group);
  const platformTrain = cabin(false, network.metro.direction);
  platformTrain.group.position.set(5.98, stationFloor(20), 25.8);
  platformTrain.group.rotation.y = Math.PI;
  platforms.group.add(platformTrain.group);

  function placeRoadBus(model: ReturnType<typeof streetBus>, pose: PassengerPresentation['busPose'],
    visible: boolean, speed: number, opacity = 1) {
    const wasOnStreet = model.group.visible;
    model.group.visible = visible && pose !== null && opacity > 0;
    if (model.opacity !== opacity && model.group.visible) {
      const transparent = opacity < 1;
      for (const material of model.materials) {
        material.opacity = opacity;
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.depthWrite = !transparent;
          material.needsUpdate = true;
        }
      }
      model.opacity = opacity;
    }
    if (!pose) return;
    const travel = Math.hypot(pose.x - model.group.position.x, pose.z - model.group.position.z);
    if (wasOnStreet && model.group.visible && travel < 6)
      for (const wheel of model.wheels) wheel.rotation.x += travel / 0.5 * (speed < 0 ? -1 : 1);
    model.group.position.set(pose.x, 0.05, pose.z);
    model.group.rotation.y = pose.yaw;
  }

  function update(presentation: PassengerPresentation, dt = 0, scheduled: readonly ScheduledBusFrame[] = []) {
    const { scene, state, busPose, doorsOpen } = presentation;
    platforms.group.visible = scene === 'station';
    platforms.boards.forEach((board, i) => { board.visible = i === state.station; });
    bus.group.visible = scene === 'bus';
    metro.group.visible = scene === 'metro';
    placeRoadBus(roadBus, busPose, scene === 'street', presentation.busSpeed);
    streetStops.visible = scene === 'street';
    roadBus.door.position.z = presentation.busDoorsOpen ? -0.9 : 0;
    roadBus.driverDoor.rotation.y = presentation.driverHandover < 0.32
      ? 0.95 * Math.sin(Math.PI * presentation.driverHandover / 0.32) : 0;
    const blink = Math.floor(state.clock / 0.42) % 2 === 0;
    for (const [i, material] of roadBus.indicator.entries())
      material.emissiveIntensity = blink && presentation.busSignal === (i === 0 ? -1 : 1) ? 2.1 : 0.11;
    if (driver) {
      driver.visible = scene === 'street' && presentation.driverExit !== null;
      if (presentation.driverExit) {
        const { x, z, yaw, height } = presentation.driverExit;
        const pace = driver.visible && presentation.driverHandover > 0 ? Math.min(1.7,
          Math.hypot(driver.position.x - x, driver.position.z - z) / Math.max(dt, 1 / 120)) : 0;
        driver.position.set(x, height, z);
        driver.rotation.y = yaw;
        animateDriver?.(dt, pace);
      }
    }
    for (const [index, bus] of scheduled.entries()) {
      if (!extraBuses[index]) {
        const model = streetBus(network, bus.destination);
        model.group.visible = false;
        root.add(model.group);
        extraBuses[index] = model;
      }
      const model = extraBuses[index];
      placeRoadBus(model, bus.pose, bus.active && scene === 'street', bus.speed, bus.opacity);
      model.door.position.z = bus.open ? -0.9 : 0;
    }
    platformTrain.group.visible = state.station === 1 || doorsOpen;
    platformTrain.door.visible = false;
    bus.door.visible = !doorsOpen;
    metro.door.visible = !doorsOpen;
    if (scene === 'bus') bus.moveLight(presentation.progress);
    if (scene === 'metro') metro.moveLight(presentation.progress);
  }

  function getView(presentation: PassengerPresentation) {
    const { scene, state } = presentation;
    if (scene === 'street') return null;
    const ground = interiorOffset + (scene === 'station' ? stationFloor(state.z) : 0);
    const maxZ = scene === 'station' ? 35 : scene === 'bus' ? 4.3 : 7.6;
    const minZ = scene === 'station' ? 0.02 : -maxZ;
    const back = scene === 'station' ? 1.15 : 0.47;
    const dx = Math.sin(state.yaw), dz = Math.cos(state.yaw);
    const viewX = state.x - back * dx;
    const axisWidth = scene === 'bus' ? 1.1 : scene === 'metro' ? 1.3 : state.z < 15.5 ? 1.36 : 4.34;
    return {
      position: new THREE.Vector3(THREE.MathUtils.clamp(viewX, -axisWidth, axisWidth), ground + 1.52,
        THREE.MathUtils.clamp(state.z - back * dz, minZ, maxZ)),
      target: new THREE.Vector3(state.x + dx * 2.2, ground + 1.36, state.z + dz * 2.2),
      actor: new THREE.Vector3(state.x, ground, state.z),
      yaw: state.yaw,
    };
  }

  platforms.group.visible = bus.group.visible = metro.group.visible = roadBus.group.visible = false;
  return { root, update, getView };
}
