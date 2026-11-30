import { createMetroInterior } from './metro-interior';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';
import * as THREE from 'three';
import type { CityRigidFrame } from '../simulation/city-rigid-physics';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type PassengerNetwork, type PassengerPresentation } from '../simulation/passenger';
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
  if(typeof document==='undefined')return box(parent,matte(0xddddcf),x,y,z,width,height,.025);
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

function busGlass(){
  const glass=new THREE.MeshStandardMaterial({color:0xb2cbd0,transparent:true,opacity:.18,depthWrite:false,roughness:.25,side:THREE.DoubleSide});
  glass.name='Bus passenger glazing';return glass;
}

function busCabin(route: string) {
  const group = new THREE.Group();
  group.name='Route bus passenger saloon';
  const cream = matte(0xd3d5c7, 0.28), grey = matte(0x535b60, 0.24);
  const upholstery = matte(0x334d69, 0.3), frame = matte(0x323638, 0.25);
  const window = busGlass(), luminous = matte(0xe8eee2, 1), bars = matte(0xd4a63b, 0.24);
  const half = 4.65, sideX = 1.24;
  box(group, grey, 0, -0.1, 0, sideX * 2, 0.2, half * 2);
  box(group, cream, 0, 2.48, 0, sideX * 2.02, 0.13, half * 2);
  box(group, luminous, 0, 2.402, 0, 0.21, 0.045, 2 * half - 0.7);
  for (const side of [-1, 1]) {
    const x = side * sideX;
    for (const [center, length] of [[-0.5 * (half + 0.75), half - 0.75], [0.5 * (half + 0.75), half - 0.75]]) {
      box(group, cream, x, 0.51, center, 0.15, 1.04, length);
      box(group, window, x, 1.54, center, 0.125, 0.93, length - 0.05);
      box(group, cream, x, 2.17, center, 0.15, 0.34, length);
    }
    const doors=new THREE.Group(); group.add(doors); doors.position.x=x;
    box(doors,cream,0,.43,0,.14,.86,1.49);
    box(doors,cream,0,2.14,0,.14,.24,1.49);
    for(const edge of [-1,1])box(doors,frame,0,1.44,edge*.70,.12,1.17,.088);
    box(doors,window,0,1.44,0,.022,1.17,1.36);
    doors.name = side > 0 ? 'doors-plus' : 'doors-minus';
    for (let z = -half + 1; z < half - 0.7; z += 1.3) {
      box(group, frame, x - side * 0.064, 1.55, z, 0.053, 0.97, 0.07);
      if (Math.abs(z) < 1.15) continue;
      const seatX = side * (sideX - 0.37);
      box(group, upholstery, seatX, 0.47, z, 0.67, 0.13, 0.63);
      box(group, upholstery, seatX, 0.88, z - 0.31, 0.64, 0.74, 0.12);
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
  const door = group.getObjectByName('doors-minus')!;
  batchStatic(group, [door, group.getObjectByName('doors-plus')!]);
  return { group, door };
}

export function streetBus(route: string, destination?: string) {
  const group = new THREE.Group();
  const body = matte(0xd1d3c6), skirt = matte(0x416168), window = busGlass();
  const tires = matte(0x272729), headlight = matte(0xbad9d3, 0.3);
  const doorway = matte(0x242a2b, 0.12);
  const indicator = [matte(0xab742e, 0.11), matte(0xab742e, 0.11)];
  const wheels: THREE.Mesh[] = [];
  box(group, skirt, 0, 0.65, 0, 2.48, 0.61, 10.4);
  box(group, body, 0, 1.38, 0, 2.45, 1.02, 10.4);
  box(group, body, 0, urbanBus.roofHeight - 0.13, 0, 2.46, 0.26, 10.38);
  for (const side of [-1, 1]) {
    for (let z = -4.63; z < 4.7; z += 1.34){
      box(group, window, side * 1.22, 2.34, z, 0.085, 0.86, 1.24);
      box(group, skirt, side*1.22,2.34,z+.64,.087,.88,.074);
      if(Math.abs(z)>1)box(group,skirt,side*.78,1.98,z-.20,.57,.63,.09);
    }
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
  sign(group, destination ? `${route}  ${destination}` : route,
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
  const metro = createMetroInterior(network);
  const bus = busCabin(network.bus.route);
  const roadBus = streetBus(network.bus.route);
  const extraBuses: ReturnType<typeof streetBus>[] = [];
  const streetStops = new THREE.Group();
  const post = matte(0x384346);
  network.bus.stops.forEach((stop) => {
    const [x, z] = stop.boarding ?? stop.position;
    box(streetStops, post, x, 1.22, z, 0.065, 2.45, 0.065);
    const marker = sign(streetStops, `8 · ${stop.label}`, x, 2.39, z, 1.1, 0.29);
    marker.rotation.y = Math.PI / 2;
  });
  root.add(roadBus.group, streetStops,bus.group);
  if (driver) { driver.visible = false; root.add(driver); }
  interiors.add(metro.root);

  function placeRoadBus(model: ReturnType<typeof streetBus>, pose: PassengerPresentation['busPose'],
    visible: boolean, speed: number, opacity = 1, physical?: CityRigidFrame) {
    const wasOnStreet = model.group.visible;
    model.group.visible = visible && pose !== null && opacity > 0;
    if (model.opacity !== opacity && model.group.visible) {
      for (const material of model.materials) {
        const glazing=material.name==='Bus passenger glazing',transparent=glazing||opacity<1;
        material.opacity = opacity*(glazing?.18:1);
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.depthWrite = !transparent;
          material.needsUpdate = true;
        }
      }
      model.opacity = opacity;
    }
    if (!pose) return;
    if (physical) {
      const { rotation: q, position, wheels } = physical;
      const orientation = new THREE.Quaternion(q.x, q.y, q.z, q.w);
      model.group.position.copy(new THREE.Vector3(0, -1.34, 0).applyQuaternion(orientation)
        .add(new THREE.Vector3(position.x, position.y, position.z)));
      model.group.quaternion.copy(orientation);
      [3, 1, 2, 0].forEach((source, index) => {
        const wheel = wheels[source], mesh = model.wheels[index];
        mesh.position.set(wheel.x, wheel.y + 1.34, wheel.z);
        mesh.rotation.set(wheel.roll, wheel.steering, 0, 'YXZ');
      });
      return;
    }
    const travel = Math.hypot(pose.x - model.group.position.x, pose.z - model.group.position.z);
    if (wasOnStreet && model.group.visible && travel < 6)
      for (const wheel of model.wheels) wheel.rotation.x += travel / 0.5 * (speed < 0 ? -1 : 1);
    model.group.position.set(pose.x, 0.05, pose.z);
    model.group.rotation.set(0, pose.yaw, 0);
  }

  function update(presentation: PassengerPresentation, dt = 0, scheduled: readonly ScheduledBusFrame[] = [],ground=0) {
    const { scene, state, busPose, doorsOpen } = presentation;
    metro.update(presentation);
    bus.group.visible = scene === 'bus';
    if(bus.group.visible && presentation.vehiclePose){
      const pose=presentation.vehiclePose;
      bus.group.position.set(pose.x,ground+.59,pose.z);bus.group.rotation.y=pose.yaw;
    }
    placeRoadBus(roadBus, busPose, scene === 'street' || presentation.ambientBusSlot !== undefined,
      presentation.busSpeed, 1, presentation.busPhysical);
    streetStops.visible = scene === 'street'||scene==='bus';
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
        const model = streetBus(network.bus.route, bus.destination);
        model.group.visible = false;
        root.add(model.group);
        extraBuses[index] = model;
      }
      const model = extraBuses[index];
      placeRoadBus(model, bus.pose, index !== presentation.ambientBusSlot && bus.active &&
        (scene === 'street'||scene==='bus'), bus.speed, bus.opacity, bus.physical);
      model.door.position.z = bus.open ? -0.9 : 0;
    }
    bus.door.visible = !doorsOpen;
  }

  function getView(presentation: PassengerPresentation, orbit:PassengerOrbit) {
    const { scene, state } = presentation;
    if (scene === 'street') return null;
    if (scene === 'station' || scene === 'metro') return metro.view(presentation, interiorOffset,orbit);
    const shot=passengerCamera(state.x,0,state.z,state.yaw,orbit,0,(x,y,z)=>Math.abs(x)<1.08&&Math.abs(z)<4.41&&y>.17&&y<2.29);
    for(const point of [shot.position,shot.target,shot.actor])bus.group.localToWorld(point);
    shot.yaw+=bus.group.rotation.y;
    return shot;
  }

  metro.root.visible = bus.group.visible = roadBus.group.visible = false;
  function surveyMetro(index:0|1,open:boolean){
    root.visible=true;
    bus.group.visible=roadBus.group.visible=streetStops.visible=false;
    if(driver)driver.visible=false;
    for(const extra of extraBuses)extra.group.visible=false;
    return interiorOffset+metro.survey(index,open);
  }
  return { root, update, getView, surveyMetro };
}
