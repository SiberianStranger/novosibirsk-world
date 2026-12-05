import { createMetroInterior } from './metro-interior';
import type { MetroStationKind } from '../world/metro-dzerzhinskaya';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';
import * as THREE from 'three';
import type { PersonFrame } from '../simulation/people';
import { busFloor, busPassengerDoorWidth as passengerDoorWidth, busSeatHeight, busSeatRows, busSeatX, hasBusPassengerSeat, seatedCameraDepth, type SeatedPose } from '../simulation/seating';
import type { CityRigidFrame } from '../simulation/city-rigid-physics';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type PassengerNetwork, type PassengerPresentation } from '../simulation/passenger';
import { busDoorHalfClearance, busDoorThreshold, urbanBus } from '../simulation/bus-driving';
import { bakeSteeringPose } from './bus-driver';
import type { ScheduledBusFrame } from '../simulation/scheduled-buses';
import type { VehicleSeatPose } from './mature-vehicle-pose';
import type { Quaternion, Vector3 } from '../simulation/rigid-world';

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
    const indexed = meshes.every(mesh => mesh.geometry.index !== null);
    const transformed = meshes.map((mesh) => {
      mesh.updateMatrix();
      const geometry = !indexed && mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return geometry.applyMatrix4(mesh.matrix);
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

function busCabin() {
  const group = new THREE.Group();
  group.name = 'Route bus passenger saloon';
  const light = new THREE.PointLight(0xdacdd4, 5, 10, 1.6);
  light.position.set(0, 1.78, 0);
  group.add(light);
  return { group };
}

const driverFeet = new THREE.Vector3(.58, .64, urbanBus.driverDoor + .33);
const steeringCentre = new THREE.Vector3(.58, 1.72, urbanBus.driverDoor + .37);
const steeringTilt = .55;
const steeringRadius = .19;
const bodyCentreHeight = 1.34;

export function busDriverGrips(): [THREE.Vector3, THREE.Vector3] {
  const handHeight = steeringRadius * .48;
  const halfSpan = Math.sqrt(steeringRadius ** 2 - handHeight ** 2);
  const grip = (side: number) => new THREE.Vector3(side * halfSpan,
    handHeight * Math.cos(steeringTilt), handHeight * Math.sin(steeringTilt))
    .add(steeringCentre).sub(driverFeet);
  return [grip(-1), grip(1)];
}

export function busCockpit(physical: { position: Vector3; rotation: Quaternion }): VehicleSeatPose {
  const q = physical.rotation;
  const rotation = new THREE.Quaternion(q.x,q.y,q.z,q.w);
  const { x,y,z } = physical.position;
  const position = new THREE.Vector3(0,-bodyCentreHeight,0).applyQuaternion(rotation).add(new THREE.Vector3(x,y,z));
  const [right,left] = busDriverGrips();
  return {
    carrier: new THREE.Matrix4().compose(position,rotation,new THREE.Vector3(1,1,1)),
    hip: new THREE.Vector3(.58,1.28,urbanBus.driverDoor - .13),
    leftHand: left.add(driverFeet), rightHand: right.add(driverFeet),
    leftFoot: new THREE.Vector3(.70,.646,urbanBus.driverDoor + .49),
    rightFoot: new THREE.Vector3(.46,.646,urbanBus.driverDoor + .52),
  };
}

export function bakeBusDriver(model: THREE.Object3D, sitting: THREE.AnimationClip) {
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(sitting).play();
  mixer.setTime(sitting.duration * .5);
  model.updateWorldMatrix(true, true);
  const driver = bakeSteeringPose(model, busDriverGrips());
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  model.updateWorldMatrix(true, true);
  driver.name = 'Bus driver at the wheel';
  driver.position.copy(driverFeet);
  return driver;
}

export function streetBus(route: string, destination?: string, driverTemplate?: THREE.Group) {
  const group = new THREE.Group();
  group.name = 'Low-floor city bus';
  const body = matte(0xd1d3c6), skirt = matte(0x416168), window = busGlass();
  const rubber = matte(0x272729), panel = matte(0x343b3b), metal = matte(0x9b9b91);
  const upholstery = matte(0x334d69, .12), bars = matte(0xd4a63b, .24);
  const headlight = matte(0xbad9d3, .3), taillight = matte(0x7d2529, .2);
  headlight.emissive.setHex(0xffe7c1);
  headlight.userData.nightEmission = 1.5;
  const indicator = [matte(0xab742e, .11), matte(0xab742e, .11)];
  const wheels: THREE.Mesh[] = [];
  const half = urbanBus.length / 2, sideX = urbanBus.width / 2;
  const axle = urbanBus.wheelbase / 2, wheelRadius = .5;
  const archHalfWidth = .73, archBottom = .35, archShoulder = .60, archTop = 1.23;
  const windowBottom = 1.77, windowTop = 2.68;
  const driverWidth = .82;
  const passengerZ = urbanBus.passengerDoor, driverZ = urbanBus.driverDoor;

  // A continuous aisle with separate wheel tubs, stepwell and end equipment.
  box(group, panel, 0, busFloor - .06, 0, 1.52, .12, 2 * half - .18);
  box(group, panel, 0, .42, 0, 1.31, .23, 2 * half - .6);
  box(group, body, 0, 2.82, 0, 2.43, .32, 2 * half - .07);
  box(group, panel, 0, 2.645, 0, 2.27, .035, 2 * half - .25);
  box(group, body, 0, 2.96, -1.45, 1.36, .08, 1.8);
  const stepX = -(sideX + .76) / 2;
  box(group, panel, stepX, .30, passengerZ, sideX - .76, .10, passengerDoorWidth);
  box(group, panel, -.89, .408, passengerZ, .26, .12, passengerDoorWidth);
  box(group, bars, -sideX + .032, .351, passengerZ, .05, .018, passengerDoorWidth - .03);
  box(group, bars, -1.01, .469, passengerZ, .035, .018, passengerDoorWidth - .03);
  box(group, panel, .853, .50, driverZ, .186, .11, driverWidth);

  const rimGeometry = new THREE.CylinderGeometry(.27, .27, .318, 18).rotateZ(Math.PI / 2);
  const tireGeometry = new THREE.CylinderGeometry(wheelRadius, wheelRadius, .29, 24).rotateZ(Math.PI / 2);
  const railing = new THREE.CylinderGeometry(.024, .024, 2 * half - 1.9, 8).rotateX(Math.PI / 2);
  function glaze(parent: THREE.Group, x: number, y: number, z: number, w: number, h: number, side = false) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), window);
    glass.position.set(x, y, z);
    glass.rotation.y = side ? Math.PI / 2 : 0;
    parent.add(glass);
  }

  for (const side of [-1, 1]) {
    const doorWidth = side < 0 ? passengerDoorWidth : driverWidth;
    const doorZ = side < 0 ? passengerZ : driverZ;
    const openStart = doorZ - doorWidth / 2, openEnd = doorZ + doorWidth / 2;
    const sidePanel = (material: THREE.Material, near: number, far: number, bottom: number, top: number, thickness = .085) => {
      if (far - near > .008)
        box(group, material, side * (sideX - thickness / 2), (bottom + top) / 2, (near + far) / 2,
          thickness, top - bottom, far - near);
    };
    sidePanel(body, -half, half, windowTop, 2.87);
    for (const [start, end] of [[-half, openStart], [openEnd, half]]) {
      sidePanel(body, start, end, archTop, windowBottom);
      // Trace the wheel cutouts along the physical axle centers.
      const shape = new THREE.Shape();
      shape.moveTo(start, archTop);
      const outline = [-axle, axle].flatMap(center => Array.from({ length: 13 }, (_, i) => {
        const angle = Math.PI * i / 12;
        return { z: center - archHalfWidth * Math.cos(angle),
          y: archShoulder + (archTop - .035 - archShoulder) * Math.sin(angle) };
      }));
      const bottom = (z: number) => {
        const distance = Math.min(Math.abs(z + axle), Math.abs(z - axle));
        return distance > archHalfWidth ? archBottom : archShoulder + (archTop - .035 - archShoulder) *
          Math.sqrt(Math.max(0, 1 - (distance / archHalfWidth) ** 2));
      };
      shape.lineTo(start, bottom(start));
      for (const point of outline) {
        if (point.z <= start || point.z >= end) continue;
        const edge = point.y <= archShoulder + .00001;
        const leading = point.z < (point.z < 0 ? -axle : axle);
        if (edge && leading) shape.lineTo(point.z, archBottom);
        shape.lineTo(point.z, point.y);
        if (edge && !leading) shape.lineTo(point.z, archBottom);
      }
      shape.lineTo(end, bottom(end));
      shape.lineTo(end, archTop);
      shape.closePath();
      const sill = new THREE.ExtrudeGeometry(shape, { depth: .085, bevelEnabled: false, steps: 1 })
        .rotateY(-Math.PI / 2).translate(side > 0 ? sideX : -sideX + .085, 0, 0);
      group.add(new THREE.Mesh(sill, skirt));
      for (const [from, to] of [[-half, -axle - archHalfWidth], [-axle + archHalfWidth, axle - archHalfWidth],
        [axle + archHalfWidth, half]]) {
        const near = Math.max(start, from), far = Math.min(end, to);
        const reach = sideX - .083;
        if (far > near)
          box(group, panel, side * (.757 + reach) / 2, busFloor - .06, (near + far) / 2,
            reach - .757, .12, far - near);
      }

      // Individual panes and upright ribs leave the glazing see-through.
      const count = Math.max(1, Math.round((end - start) / 1.45));
      const span = (end - start) / count;
      for (let i = 0; i < count; i++) {
        const joint = start + i * span;
        sidePanel(panel, joint, joint + .075, windowBottom, windowTop);
        glaze(group, side * (sideX - .039), (windowBottom + windowTop) / 2, joint + span / 2 + .02,
          span - .075, windowTop - windowBottom, true);
      }
      sidePanel(panel, end - .06, end, windowBottom, windowTop);
    }
    for (const z of [-axle, axle]) {
      const wheel = new THREE.Mesh(tireGeometry, rubber);
      wheel.position.set(side * 1.15, .51, z);
      wheel.add(new THREE.Mesh(rimGeometry, metal));
      group.add(wheel);
      wheels.push(wheel);
      box(group, panel, side * .95, 1.175, z, .38, .105, 1.41);
      box(group, panel, side * .79, .855, z, .07, .64, 1.41);
    }
    for (const z of busSeatRows) {
      if (!hasBusPassengerSeat(side, z) || z + .48 > openStart && z - .48 < openEnd) continue;
      const x = side * busSeatX;
      const y = busSeatHeight(z);
      box(group, upholstery, x, y, z, .49, .105, .49);
      box(group, upholstery, x, y + .29, z - .22, .48, .52, .09);
      box(group, panel, x, (y + busFloor) / 2, z, .095, y - busFloor, .14);
    }
    const rail = new THREE.Mesh(railing, bars);
    rail.position.set(side * .65, 2.51, -.15);
    group.add(rail);
    for (const z of [-2.65, -.84, .84, 2.65]) box(group, bars, side * .68, 1.56, z, .04, 1.89, .04);

    box(group, headlight, side * .85, .81, half + .021, .45, .15, .055);
    box(group, taillight, side * 1.02, .82, -half - .021, .23, .25, .055);
    for (const end of [-1, 1])
      box(group, indicator[side > 0 ? 0 : 1], side * .99, 1.02, end * (half + .021), .34, .11, .055);
    box(group, panel, side * 1.35, 2.44, half - .18, .26, .047, .063);
    box(group, panel, side * 1.46, 2.31, half - .20, .125, .28, .175);
    box(group, metal, side * 1.46, 2.31, half - .295, .09, .22, .025);
    const wiper = box(group, rubber, side * .55, 1.95, half - .027, .69, .023, .025);
    wiper.rotation.z = side * .28;
  }
  for (const end of [-1, 1]) {
    const z = end * (half - .045);
    box(group, skirt, 0, .57, z, 2.45, .46, .112);
    box(group, body, 0, 1.28, z, 2.45, .98, .105);
    box(group, panel, 0, .57, end * (half + .025), 2.40, .18, .085);
    box(group, body, 0, 2.83, z, 2.45, .34, .1);
    for (const side of [-1, 1]) box(group, panel, side * 1.155, 2.22, z, .16, .91, .1);
    glaze(group, 0, 2.22, z, 2.20, .90);
  }
  box(group, panel, .58, 1.47, half - .36, 1.23, .24, .50);
  box(group, upholstery, .58, 1.11, driverZ - .13, .56, .11, .52);
  box(group, upholstery, .58, 1.40, driverZ - .39, .54, .54, .1);
  box(group, panel, .58, .89, driverZ - .13, .19, .48, .19);
  const steering = new THREE.Group();
  steering.name = 'Bus steering wheel';
  steering.position.copy(steeringCentre);
  steering.rotation.x = steeringTilt;
  steering.add(new THREE.Mesh(new THREE.TorusGeometry(steeringRadius, .018, 6, 24), rubber));
  box(steering, panel, 0, 0, 0, .34, .033, .025);
  box(steering, panel, 0, -.09, 0, .038, .18, .025);
  box(steering, panel, 0, 0, .025, .09, .075, .08);
  batchStatic(steering);
  group.add(steering);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(.032, .055, .84, 8), panel);
  const columnAxis = new THREE.Vector3(0, -.30, .78);
  column.position.copy(steeringCentre).addScaledVector(columnAxis, .5);
  column.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), columnAxis.normalize());
  group.add(column);
  box(group, panel, 0, 1.37, -half - .003, 1.66, .36, .038);
  for (const y of [1.28, 1.37, 1.46]) box(group, metal, 0, y, -half - .025, 1.48, .018, .018);
  sign(group, destination ? `${route}  ${destination}` : route,
    0, 2.817, half + .016, 2.13, .24);

  function leaf(parent: THREE.Group, width: number, center: number) {
    box(parent, skirt, 0, 1.07, center, .067, 1.19, width);
    box(parent, panel, 0, 2.63, center, .067, .1, width);
    for (const side of [-1, 1])
      box(parent, panel, 0, 2.11, center + side * (width / 2 - .023), .068, .98, .046);
    glaze(parent, 0, 2.105, center, width - .09, .95, true);
  }
  const door = new THREE.Group();
  door.name = 'Passenger entrance';
  door.position.z = passengerZ;
  const leaves = [-1, 1].map(direction => {
    const panel = new THREE.Group();
    leaf(panel, passengerDoorWidth / 2 - .012, 0);
    batchStatic(panel);
    door.add(panel);
    return { panel, direction };
  });
  function setDoorOpen(open: boolean) {
    for (const { panel, direction } of leaves)
      panel.position.set(-sideX + (open ? -.052 : .037), 0,
        direction * passengerDoorWidth * (open ? .77 : .25));
  }
  setDoorOpen(false);
  group.add(door);

  const driverDoor = new THREE.Group();
  driverDoor.position.set(sideX - .035, 0, driverZ + driverWidth / 2);
  leaf(driverDoor, driverWidth - .014, -driverWidth / 2);
  box(driverDoor, body, .04, 1.42, -.24, .022, .05, .14);
  batchStatic(driverDoor);
  group.add(driverDoor);
  batchStatic(group, wheels);
  const materials = new Set<THREE.Material>();
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && !Array.isArray(object.material)) materials.add(object.material);
  });
  const driver = driverTemplate?.clone();
  if (driver) group.add(driver);
  return { group, door, setDoorOpen, driverDoor, driver, indicator, wheels, materials, opacity: 1 };
}

export function createPassengerScene(network: PassengerNetwork, driver?: THREE.Object3D, animateDriver?: (dt: number, speed: number) => void, seatedDriver?: THREE.Group) {
  const root = new THREE.Group();
  root.name = 'P3 passenger service';
  const interiors = new THREE.Group();
  interiors.position.y = interiorOffset;
  root.add(interiors);
  const metro = createMetroInterior(network);
  const bus = busCabin();
  const roadBus = streetBus(network.bus.route, undefined, seatedDriver);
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
      model.group.position.copy(new THREE.Vector3(0, -bodyCentreHeight, 0).applyQuaternion(orientation)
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
      const physical = presentation.passengerBusPhysical;
      if (physical) {
        const { rotation, position } = physical;
        bus.group.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
        bus.group.position.set(0, busFloor - 1.34, 0).applyQuaternion(bus.group.quaternion);
        bus.group.position.x += position.x;
        bus.group.position.y += position.y;
        bus.group.position.z += position.z;
      } else {
        bus.group.position.set(pose.x, ground + busFloor, pose.z);
        bus.group.rotation.set(0, pose.yaw, 0);
      }
      bus.group.updateMatrixWorld(true);
    }
    const separateService = presentation.separateServiceBus;
    placeRoadBus(roadBus, separateService ? separateService.pose : busPose, scene === 'street' || scene === 'bus' || scene === 'tram',
      separateService?.speed ?? presentation.busSpeed, 1, separateService ? separateService.physical : presentation.busPhysical);
    if (roadBus.driver) roadBus.driver.visible = !!separateService || presentation.driverExit === null;
    streetStops.visible = scene === 'street'||scene==='bus'||scene==='tram';
    roadBus.setDoorOpen(!separateService && presentation.busDoorsOpen);
    const driverDoor = presentation.driverHandover < 0.32
      ? -0.95 * Math.sin(Math.PI * presentation.driverHandover / 0.32) : 0;
    roadBus.driverDoor.rotation.y = separateService ? 0 : driverDoor;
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
        if (!bus.active || scene !== 'street' && scene !== 'bus') continue;
        const model = streetBus(bus.routeNumber, bus.destination, seatedDriver);
        model.group.visible = false;
        root.add(model.group);
        extraBuses[index] = model;
      }
      const model = extraBuses[index];
      placeRoadBus(model, bus.pose, bus.active && (scene === 'street' || scene === 'bus' || scene === 'tram'),
        bus.speed, index === presentation.ambientBusSlot ? 1 : bus.opacity, bus.physical);
      if (model.driver) model.driver.visible = !bus.controlled && (index === presentation.ambientBusSlot || bus.opacity > .6);
      model.driverDoor.rotation.y = bus.controlled ? driverDoor : 0;
      const signal = 'signal' in bus ? bus.signal : 0;
      for (const [i, material] of model.indicator.entries())
        material.emissiveIntensity = blink && signal === (i === 0 ? 1 : -1) ? 2.1 : 0.11;
      model.setDoorOpen(bus.open);
    }
    const occupiedSlot = presentation.ambientBusSlot ?? presentation.controlledBusSlot;
    const occupiedModel = occupiedSlot === undefined ? roadBus : extraBuses[occupiedSlot];
    if (scene === 'bus' && occupiedModel) {
      occupiedModel.setDoorOpen(doorsOpen);
      if (!presentation.passengerBusPhysical) occupiedModel.group.position.y = bus.group.position.y - busFloor;
    }
  }

  function getView(presentation: PassengerPresentation, orbit:PassengerOrbit, seat?: SeatedPose) {
    const { scene, state } = presentation;
    if (scene === 'street') return null;
    if (scene === 'station' || scene === 'metro') return metro.view(presentation, interiorOffset,orbit,seat);
    const depth = seatedCameraDepth(seat);
    const pivotZ = state.z - depth * .29;
    const atDoor = presentation.doorsOpen && state.x < -0.6;
    const y = atDoor ? -busFloor * Math.max(0, (-state.x - 0.6) / (busDoorThreshold - 0.6)) : 0;
    const shot = passengerCamera(state.x, y, pivotZ, state.yaw, orbit, 0, (x, h, z) =>
      Math.abs(z) < 4.41 && h > 0.17 && h < 2.03 &&
      (Math.abs(x) < 1.08 || presentation.doorsOpen && x < 0 && Math.abs(z) < busDoorHalfClearance),
      (state.squatting ? 1.00 : 1.51) - depth * .35);
    if (seat && (shot.distance < .68 || depth > .01 && Math.sign(state.x) * shot.position.x > .53)) {
      const side = Math.sign(state.x);
      shot.position.set(-side * .36, 1.44, Math.min(4.1, pivotZ + .88));
      shot.target.set(state.x, 1.00, pivotZ);
      shot.distance = shot.position.distanceTo(shot.target);
    }
    shot.actor.z = state.z;
    for(const point of [shot.position,shot.target,shot.actor])bus.group.localToWorld(point);
    shot.yaw += presentation.vehiclePose?.yaw ?? 0;
    return shot;
  }

  metro.root.visible = bus.group.visible = roadBus.group.visible = false;
  function surveyMetro(index:MetroStationKind,open:boolean){
    root.visible=true;
    bus.group.visible=roadBus.group.visible=streetStops.visible=false;
    if(driver)driver.visible=false;
    for(const extra of extraBuses)extra.group.visible=false;
    return interiorOffset+metro.survey(index,open);
  }
  function peoplePose(person: PersonFrame) {
    if (!root.visible) return;
    if (!person.space.startsWith('bus/')) return metro.peoplePose(person);
    const slot = Number(person.space.slice(4));
    const carrier = extraBuses[slot]?.group;
    if (!carrier?.visible) return;
    return { position:carrier.localToWorld(new THREE.Vector3(person.x,person.y??busFloor,person.z)),
      yaw:person.yaw+carrier.rotation.y };
  }
  return { root, update, getView, surveyMetro, peoplePose };
}
