import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { DrivingFrame } from '../simulation/driving';
import { ambientIndex } from '../simulation/car-takeover';
import { vazProfiles, vazModelAt, type VazModel } from '../simulation/vaz-profiles';
import { trafficBodyBase, type TrafficCarFrame } from '../simulation/traffic-car-body';
import { bakeSteeringPose } from './bus-driver';

const models = ['2101', '2114', '21099'] as const;
// Fixed per slot, including after a takeover or portable restore. Alternate cool and warm paints.
const paint = [0xb77542, 0x4a738a, 0xdacdaf, 0x873e3a, 0x59816d, 0xb0b4b8, 0x394350,
  0xbba261, 0x7a929c, 0xe3dfd6, 0x944b36, 0x486357, 0x805354].map(c => new T.Color(c));
export function carPaintIndex(id: number) { return (id * 7 + Math.floor(id / 13) * 3) % paint.length; }
const unlit = new T.Color(1, 1, 1);
const braking = new T.Color(2.8, 1.6, 1.3);
const asset = (model: string) => new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}scenery/cars/vaz-${model}.glb`);
export function loadZhiguli() { return Promise.all(models.map(asset)); }
export type CarAssets = Awaited<ReturnType<typeof loadZhiguli>>;

export function carDriverGeometry(model: T.Object3D, sitting: T.AnimationClip) {
  const mixer = new T.AnimationMixer(model);
  mixer.clipAction(sitting).play();
  mixer.setTime(sitting.duration * .5);
  model.updateWorldMatrix(true, true);
  // Target the two upper quadrants of the steering wheel in the seated rig's coordinates.
  const rig = bakeSteeringPose(model, [new T.Vector3(-.176, 1.01, .078), new T.Vector3(.176, 1.01, .078)]);
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  model.updateWorldMatrix(true, true);
  const parts = rig.children.map(child => {
    const mesh = child as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
    const part = mesh.geometry;
    // The bus rig hangs its feet straight down. Bend the lower legs forward to
    // the pedals so the shoe soles stay above the compact car's floor.
    const pos = part.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const bend = 1 - T.MathUtils.smoothstep(pos.getY(i), .08, .46);
      pos.setXYZ(i, pos.getX(i), pos.getY(i) + .19 * bend, pos.getZ(i) + .17 * bend);
    }
    part.computeVertexNormals();
    const rgb = new Float32Array(part.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) mesh.material.color.toArray(rgb, i);
    const geometry = new T.BufferGeometry().setIndex(part.index);
    geometry.setAttribute('position', part.attributes.position);
    geometry.setAttribute('normal', part.attributes.normal);
    geometry.setAttribute('color', new T.BufferAttribute(rgb, 3));
    return geometry;
  });
  const merged = mergeGeometries(parts)!;
  merged.userData.gripError = rig.userData.gripError;
  return merged;
}

export function plateNumber(index: number) {
  const letters = 'ABEKMHOPCTYX';
  return letters[index % 12] + String((index * 137 + 341) % 1000).padStart(3, '0') +
    letters[Math.floor(index / 12) % 12] + letters[(index * 7 + 3) % 12];
}

// The same atlas row feeds both ends of a car. Its stable vehicle ID survives sorting and takeover.
function numberPlates(root: T.Group, capacity: number) {
  const canvas = document.createElement('canvas');
  const columns = 8;
  canvas.width = 256 * columns;
  const rows = Math.ceil(capacity / columns);
  canvas.height = 64 * rows;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < capacity; i++) {
    ctx.save();
    ctx.translate(i % columns * 256, Math.floor(i / columns) * 64);
    ctx.fillStyle = '#15191d'; ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#f7f7ee'; ctx.fillRect(4, 4, 248, 56);
    ctx.fillStyle = '#16191b'; ctx.fillRect(186, 4, 3, 56);
    ctx.font = 'bold 45px Arial'; ctx.fillText(plateNumber(i), 8, 49, 174);
    ctx.font = 'bold 35px Arial'; ctx.fillText('54', 201, 35);
    ctx.font = 'bold 13px Arial'; ctx.fillText('RUS', 193, 53);
    ctx.fillStyle = '#1557a5'; ctx.fillRect(224, 46, 22, 4);
    ctx.fillStyle = '#ba2323'; ctx.fillRect(224, 50, 22, 4);
    ctx.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const geometry = new T.BufferGeometry();
  const position = new T.BufferAttribute(new Float32Array(capacity * 8 * 3), 3);
  const uv = new T.BufferAttribute(new Float32Array(capacity * 8 * 2), 2);
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', uv);
  const triangles = [];
  for (let i = 0; i < capacity * 8; i += 4) triangles.push(i, i+1, i+2, i, i+2, i+3);
  geometry.setIndex(triangles);
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ map: texture }));
  mesh.name = 'Paired traffic plates 54';
  mesh.frustumCulled = false;
  root.add(mesh);
  const vertex = new T.Vector3();
  let count = 0;
  return {
    add(id: number, model: number, matrix: T.Matrix4) {
      for (const direction of [1, -1]) {
        const y = direction > 0 ? [.385, .46, .509][model] : [.61, .67, .487][model];
        const z = direction > 0 ? [1.784, 2.073, 2.021][model] : [-2.187, -1.914, -2.196][model];
        for (const [u, v] of [[0,0],[1,0],[1,1],[0,1]]) {
          vertex.set(direction * (u - .5) * .52 + (model === 2 && direction < 0 ? -.298 : 0), y + (v - .5) * .112, z).applyMatrix4(matrix);
          position.setXYZ(count, vertex.x, vertex.y, vertex.z);
          uv.setXY(count++, (id % columns + u) / columns, 1 - (Math.floor(id / columns) + 1 - v) / rows);
        }
      }
    },
    flush() {
      geometry.setDrawRange(0, count * 1.5);
      position.needsUpdate = uv.needsUpdate = true;
      count = 0;
    },
  };
}

type Pose = Pick<TrafficCarFrame, 'x' | 'z' | 'yaw' | 'physical' | 'steeringSide'> & {
  pitch?: number; roll?: number; speed?: number; signal?: number; groundHeight?: number;
  telemetry?: DrivingFrame['telemetry'];
  model?: VazModel;
};

function carModel(pose: Pose, index: number) {
  const physical = pose.physical as (Pose['physical'] & { model?: VazModel }) | undefined;
  return pose.model ?? physical?.model ?? vazModelAt(index);
}

function bodyTransform(frame: T.Object3D, pose: Pose, centre: number) {
  const { physical, telemetry } = pose;
  if (physical) {
    frame.position.copy(physical.position);
    frame.quaternion.copy(physical.rotation);
  } else {
    frame.position.set(pose.x, (telemetry?.groundHeight ?? pose.groundHeight ?? trafficBodyBase) + centre +
      (telemetry?.bodyHeave ?? 0), pose.z);
    frame.rotation.set(telemetry?.bodyPitch ?? pose.pitch ?? 0, pose.yaw, telemetry?.bodyRoll ?? pose.roll ?? 0, 'YXZ');
  }
  frame.translateY(-centre);
  frame.updateMatrix();
}

/** All local targets use the same axle-centred frame as the paint, including body roll and pitch. */
export function carCockpit(pose: DrivingFrame) {
  const model = carModel(pose, ambientIndex(pose.vehicleId) ?? -1);
  const samara = model > 0;
  const frame = new T.Object3D();
  bodyTransform(frame, pose, vazProfiles[model].centerHeight);
  const x = (pose.steeringSide === 'right' ? -1 : 1) * (model === 2 ? .322 : samara ? .327 : .399);
  const grip = (side: number) => model === 2 ? new T.Vector3(x + side * .156, .890, .475) :
    new T.Vector3(x + side * (samara ? .145 : .157),
    samara ? .912 : .947, samara ? .352 : .447);
  const pedal = (side: number) => new T.Vector3(x + side * .096, .268, samara ? .607 : .664);
  return { carrier: frame.matrix, model, hip: new T.Vector3(x, .52, samara ? -.039 : .028),
    leftHand: grip(1), rightHand: grip(-1), leftFoot: pedal(1), rightFoot: pedal(-1) };
}

export function createZhiguliFleet(root: T.Group, assets: CarAssets, driver: T.BufferGeometry, capacity: number) {
  const meshes: T.InstancedMesh[] = [];
  function batch(name: string, geometry: T.BufferGeometry, material: T.Material, limit = capacity) {
    const mesh = new T.InstancedMesh(geometry, material, limit);
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    root.add(mesh);
    meshes.push(mesh);
    return mesh;
  }
  const drivers = batch('Seated civilian drivers', driver, new T.MeshStandardMaterial({ vertexColors: true }));
  const plates = numberPlates(root, capacity);
  const signals = batch('Amber turn indicators', new T.BoxGeometry(.10, .065, .035),
    new T.MeshBasicMaterial({ color: 0xffae24 }), capacity * 2);
  const commonWheels: T.InstancedMesh[] = [];
  const groups = assets.map(({ scene }, index) => (index === 2 ? [0, 1, 2, 3] : [0, 1, 2]).map(lod => {
    function part(name: string) {
      const node = scene.getObjectByName(name + lod) as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
      const { geometry, material } = node;
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      material.flatShading = false;
      if (name === 'glass') {
        material.depthWrite = false;
        material.forceSinglePass = true;
        material.roughness = .2;
        material.opacity = lod === 0 ? .36 : lod === 1 ? .65 : .92;
      }
      if (name === 'paint') material.roughness = .37;
      const mesh = batch(`VAZ-${models[index]} ${name} LOD${lod}`, geometry, material, capacity * (name === 'wheel' ? 4 : 1));
      mesh.receiveShadow = lod < 2;
      return mesh;
    }
    return { shell: part('paint'), trim: part('trim'), glass: part('glass'), brake: part('brake'), wheels: commonWheels[Math.min(2, lod)] ??= part('wheel') };
  }));
  const frame = new T.Object3D(), local = new T.Object3D(), matrix = new T.Matrix4();
  const sphere = new T.Sphere(new T.Vector3(), 2.8);
  const roll = new Float64Array(capacity);
  function attach(mesh: T.InstancedMesh, x: number, y: number, z: number, scale = 1) {
    local.position.set(x, y, z);
    local.scale.setScalar(scale);
    local.rotation.set(0, 0, 0);
    local.updateMatrix();
    mesh.setMatrixAt(mesh.count++, matrix.multiplyMatrices(frame.matrix, local.matrix));
  }
  function place(frustum: T.Frustum, eye: T.Vector3, id: number, pose: Pose, occupied: boolean, blink: boolean, dt: number,
    driverCarrier?: T.Matrix4, renderedCarrier?: T.Matrix4) {
    const { physical, telemetry } = pose;
    const model = carModel(pose, id - 1);
    const samara = model > 0;
    const profile = vazProfiles[model];
    const centre = profile.centerHeight;
    if (driverCarrier) {
      frame.matrix.copy(driverCarrier);
      frame.position.setFromMatrixPosition(driverCarrier);
    } else bodyTransform(frame, pose, centre);
    if (!physical) roll[id] = (roll[id] + (pose.speed ?? 0) * dt / profile.wheelRadius) % (2 * Math.PI);
    sphere.center.copy(frame.position);
    if (!frustum.intersectsSphere(sphere)) return false;
    const distance = eye.distanceTo(frame.position);
    // The two Samaras retain detailed authored door frames and light assemblies.
    const lod = distance < (samara ? 14 : 24) ? 0 : distance < (samara ? 48 : 70) ? 1 :
      model === 2 && distance >= 85 ? 3 : 2;
    const { shell, trim, glass, brake, wheels } = groups[model][lod];
    const shellIndex = shell.count;
    shell.setColorAt(shell.count, paint[carPaintIndex(id)]);
    brake.setColorAt(brake.count, (physical?.brake ?? telemetry?.brake ?? 0) > .05 ? braking : unlit);
    for (const mesh of [shell, trim, glass, brake]) mesh.setMatrixAt(mesh.count++, frame.matrix);
    if (renderedCarrier) {
      shell.updateWorldMatrix(true,false);
      shell.getMatrixAt(shellIndex,renderedCarrier);
      renderedCarrier.premultiply(shell.matrixWorld);
    }
    // Only controlled/claimed frames carry telemetry. Their occupant is the player's own rig.
    if (distance < 24 && occupied && !telemetry) attach(drivers, (pose.steeringSide === 'right' ? -1 : 1) * (model === 2 ? .322 : samara ? .327 : .399),
      samara ? .078 : .109, samara ? .287 : .382, .83);
    if (lod < 2) plates.add(id, model, frame.matrix);
    if (blink && pose.signal) {
      attach(signals, pose.signal * [.563, .657, .676][model], [.53, .625, .673][model], [1.749, 1.919, 1.886][model]);
      attach(signals, pose.signal * [.574, .675, .69][model], [.611, .62, .636][model], [-2.217, -1.938, -2.099][model]);
    }
    for (let i = 0; i < 4; i++) {
      const wheel = physical?.wheels[i];
      const side = i % 2 ? -1 : 1;
      const travel = wheel ? wheel.y + centre - profile.wheelRadius : telemetry?.wheelTravel[i] ?? 0;
      local.position.set(wheel?.x ?? profile.wheels[i].x, profile.wheelRadius + travel,
        wheel?.z ?? profile.wheels[i].z);
      local.rotation.set(wheel?.roll ?? roll[id], wheel?.steering ?? (i < 2 ? telemetry?.steeringAngle ?? 0 : 0), 0, 'YXZ');
      if (side < 0) local.rotateY(Math.PI);
      local.scale.setScalar(1);
      local.updateMatrix();
      wheels.setMatrixAt(wheels.count++, matrix.multiplyMatrices(frame.matrix, local.matrix));
    }
    return true;
  }
  return {
    place,
    begin() { for (const mesh of meshes) mesh.count = 0; },
    end() {
      plates.flush();
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0;
        if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
