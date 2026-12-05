import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { tramModels } from '../simulation/tram';

type Vertex = { position: T.Vector3; normal: T.Vector3 };
type Polygon = Vertex[];
type Plane = { axis: 'x' | 'y' | 'z'; limit: number; direction: number };
type Part = { positions: number[]; normals: number[] };

const interpolate = (a: Vertex, b: Vertex, at: number): Vertex => ({
  position: a.position.clone().lerp(b.position, at),
  normal: a.normal.clone().lerp(b.normal, at).normalize(),
});

function divide(polygon: Polygon, plane: Plane) {
  const inside: Polygon = [], outside: Polygon = [];
  for (let i = 0; i < polygon.length; ++i) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = (a.position[plane.axis] - plane.limit) * plane.direction;
    const db = (b.position[plane.axis] - plane.limit) * plane.direction;
    (da >= 0 ? inside : outside).push(a);
    if ((da < 0) === (db < 0)) continue;
    const crossing = interpolate(a, b, da / (da - db));
    inside.push(crossing);
    outside.push(crossing);
  }
  return { inside, outside };
}

function cut(polygon: Polygon, planes: Plane[]) {
  const remainder: Polygon[] = [];
  let selected = polygon;
  for (const plane of planes) {
    const { inside, outside } = divide(selected, plane);
    if (outside.length >= 3) remainder.push(outside);
    selected = inside;
    if (selected.length < 3) break;
  }
  return { selected, remainder };
}

function append(part: Part, polygon: Polygon, origin: number) {
  for (let j = 1; j + 1 < polygon.length; ++j) {
    for (const { position, normal } of [polygon[0], polygon[j], polygon[j + 1]]) {
      part.positions.push(position.x, position.y, position.z - origin);
      part.normals.push(normal.x, normal.y, normal.z);
    }
  }
}

const vehicle = tramModels['71-605'];
const bodyScale = 15.076 / 25.7708;
const roofScale = 3.15 / 5.39186;
const rawTruckPivots = [6.35009, 18.85009];
const doorInnerWall = -1.10;
export const ktm5PantographAnchor = 7.538 - 18.85 * bodyScale;
const pantographFloor = 3.15;
const rawPantographHeight = 6.53746 * roofScale - pantographFloor;
const doorLeaves = vehicle.doors.flatMap(center => [-1, 1].map(sign => ({
  center,
  sign,
  start: center + Math.min(0, sign * vehicle.doorWidth / 2),
  end: center + Math.max(0, sign * vehicle.doorWidth / 2),
})));

export async function loadKtm5() {
  const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}scenery/trams/ktm5.glb`);
  return prepareKtm5(scene);
}

export function prepareKtm5(scene: T.Object3D) {
  scene.updateMatrixWorld(true);
  const body = new T.Group();
  const leaves = doorLeaves.map(leaf => ({ ...leaf, group: new T.Group() }));
  const trucks = [new T.Group(), new T.Group()];
  const pantograph = new T.Group();
  const groups = [body, ...leaves.map(leaf => leaf.group), ...trucks, pantograph];
  const truckStart = 1 + leaves.length;
  const pantographIndex = groups.length - 1;
  const normalize = new T.Matrix4().set(
    0, 0, 2.65 / 3.40739, 1.325,
    0, roofScale, 0, 0,
    -bodyScale, 0, 0, 7.538,
    0, 0, 0, 1,
  );
  const lower = (axis: Plane['axis'], limit: number) => ({ axis, limit, direction: 1 });
  const upper = (axis: Plane['axis'], limit: number) => ({ axis, limit, direction: -1 });
  const limits = leaves.map(leaf => [
    upper('x', doorInnerWall), lower('y', .37), upper('y', 2.7), lower('z', leaf.start), upper('z', leaf.end),
  ]);
  const calibrated = new Map<string, T.MeshStandardMaterial>();
  scene.traverse(object => {
    if (!(object instanceof T.Mesh) || Array.isArray(object.material)) return;
    const material = object.material as T.MeshStandardMaterial;
    let paint = calibrated.get(material.name);
    if (!paint) {
      paint = material.clone();
      paint.side = T.DoubleSide;
      if (material.name === 'Color_A05') {
        paint.color.set(0xb22228);
        paint.metalness = .13;
      } else if (material.name === 'Translucent_Glass_Blue') {
        paint.color.set(0x8ba2ad);
        paint.transparent = true;
        paint.depthWrite = false;
        paint.opacity = .32;
        paint.roughness = .26;
      } else if (material.name === 'Translucent_Glass_Gold') {
        paint.emissive.set(0xd4a74c);
        paint.emissiveIntensity = .25;
      } else if (material.name === 'auto_4') {
        paint.color.set(0xd5cca7);
      } else if (material.name === 'auto_36') {
        paint.color.set(0x535453);
      } else if (material.name === 'auto_34') {
        paint.color.set(0x373635);
      }
      calibrated.set(material.name, paint);
    }
    const matrix = normalize.clone().multiply(object.matrixWorld);
    const normalMatrix = new T.Matrix3().getNormalMatrix(matrix);
    const positions = object.geometry.getAttribute('position'), normals = object.geometry.getAttribute('normal');
    const sourceIndex = object.geometry.index;
    const parts = groups.map((): Part => ({ positions: [], normals: [] }));
    const vertices = Array.from({ length: positions.count }, (_, i): Vertex => ({
      position: new T.Vector3().fromBufferAttribute(positions, i).applyMatrix4(matrix),
      normal: new T.Vector3().fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix),
    }));
    const count = sourceIndex?.count ?? positions.count;
    for (let i = 0; i < count; i += 3) {
      const triangle = [0, 1, 2].map(j => vertices[sourceIndex?.getX(i + j) ?? i + j]);
      const points = triangle.map(v => v.position);
      if (material.name === 'auto_36' || material.name === 'auto_34') {
        const center = (points[0].z + points[1].z + points[2].z) / 3;
        const truck = rawTruckPivots.findIndex(raw => Math.abs(center - (7.538 - raw * bodyScale)) < 1.32);
        if (truck >= 0) {
          const pivot = 7.538 - rawTruckPivots[truck] * bodyScale;
          const size = new T.Vector3(.92, .89, vehicle.truckBase / (2.88 * bodyScale));
          const local = triangle.map(vertex => ({
            position: vertex.position.clone().sub(new T.Vector3(0, 0, pivot)).multiply(size),
            normal: vertex.normal.clone().divide(size).normalize(),
          }));
          append(parts[truckStart + truck], local, 0);
          continue;
        }
      }
      let remaining = [triangle];
      if (points.some(p => p.y > pantographFloor) && material.name === 'Color_A05') {
        const { selected, remainder } = cut(triangle, [lower('y', pantographFloor)]);
        const lifted = selected.map(vertex => ({
          position: vertex.position.clone().sub(new T.Vector3(0, pantographFloor, ktm5PantographAnchor)),
          normal: vertex.normal,
        }));
        append(parts[pantographIndex], lifted, 0);
        remaining = remainder;
      }
      if (points.some(p => p.x < doorInnerWall) && points.some(p => p.y > .37) && points.some(p => p.y < 2.7)) {
        for (let j = 0; j < leaves.length; ++j) {
          if (points.every(p => p.z < leaves[j].start) || points.every(p => p.z > leaves[j].end)) continue;
          remaining = remaining.flatMap(polygon => {
            const { selected, remainder } = cut(polygon, limits[j]);
            append(parts[j + 1], selected, leaves[j].center);
            return remainder;
          });
        }
      }
      for (const polygon of remaining) append(parts[0], polygon, 0);
    }
    groups.forEach((group, i) => {
      const part = parts[i];
      if (!part.positions.length) return;
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(part.positions, 3));
      geometry.setAttribute('normal', new T.Float32BufferAttribute(part.normals, 3));
      const mesh = new T.Mesh(geometry, paint);
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    object.geometry.dispose();
  });
  body.name = 'KTM-5 body by Darkkostas25';
  const lamps = [calibrated.get('Translucent_Glass_Gold')].filter((material): material is T.MeshStandardMaterial => !!material);
  return { body, leaves, trucks, pantograph, pantographHeight: rawPantographHeight, lamps };
}

export type Ktm5Asset = Awaited<ReturnType<typeof loadKtm5>>;
