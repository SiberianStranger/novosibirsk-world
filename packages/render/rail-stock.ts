import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { railStock, type RailStockDoor, type RailStockId } from '../world/rail-stock';
import { buildReferenceRailVehicle } from './rail-vehicle-shell';

export interface RailStockPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Positive pitch raises the +z end. */
  pitch: number;
  roll?: number;
}

export interface RailStockFrame {
  readonly body: RailStockPose;
  readonly bogies: readonly [RailStockPose, RailStockPose];
  readonly wheelDistanceM: number;
  readonly doors: Readonly<Partial<Record<RailStockDoor['id'], number>>>;
  readonly cameraDistanceM: number;
  readonly occupied: boolean;
  readonly cabinLights: boolean;
  readonly interiorViewerZ?: number;
}

export interface RenderedRailCar {
  readonly root: THREE.Group;
  readonly emissiveMaterials: readonly THREE.MeshStandardMaterial[];
  update(frame: RailStockFrame): void;
}

interface CoachTemplate {
  body: THREE.Object3D;
  fittings: THREE.Object3D;
  glazing: THREE.Object3D;
  distantGlazing: THREE.Object3D;
  axle: THREE.Object3D;
  bogie: THREE.Object3D;
  frontCoupler: THREE.Object3D;
  rearCoupler: THREE.Object3D;
  interior: THREE.Object3D;
  door: THREE.Object3D;
  step: THREE.Object3D;
  cabinLight: THREE.MeshStandardMaterial;
  splitDoors?: boolean;
}

class GeometryBatch {
  readonly group = new THREE.Group();
  private readonly geometries = new Map<THREE.Material, THREE.BufferGeometry[]>();

  box(mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number): void {
    const geometry = new THREE.BoxGeometry(w, h, d);
    geometry.translate(x, y, z);
    this.addGeometry(mat, geometry);
  }

  addGeometry(mat: THREE.Material, geometry: THREE.BufferGeometry): void {
    const group = this.geometries.get(mat);
    if (group) group.push(geometry);
    else this.geometries.set(mat, [geometry]);
  }

  finish(): THREE.Group {
    for (const [material, pieces] of this.geometries) {
      const mixed = pieces.some((piece) => piece.index) && pieces.some((piece) => !piece.index);
      const compatible = mixed ? pieces.map((piece) => piece.index ? piece.toNonIndexed() : piece) : pieces;
      const geometry = mergeGeometries(compatible);
      if (mixed) for (const piece of compatible) if (!pieces.includes(piece)) piece.dispose();
      for (const piece of pieces) piece.dispose();
      if (geometry) this.group.add(new THREE.Mesh(geometry, material));
    }
    return this.group;
  }
}

function matte(color: number, roughness = .73): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function roundWindow<T extends THREE.Path>(path: T, w: number, h: number, radius: number, y: number): T {
  const left = -w / 2;
  const right = w / 2;
  const lower = y - h / 2;
  const upper = y + h / 2;
  path.moveTo(left + radius, lower);
  path.lineTo(right - radius, lower);
  path.quadraticCurveTo(right, lower, right, lower + radius);
  path.lineTo(right, upper - radius);
  path.quadraticCurveTo(right, upper, right - radius, upper);
  path.lineTo(left + radius, upper);
  path.quadraticCurveTo(left, upper, left, upper - radius);
  path.lineTo(left, lower + radius);
  path.quadraticCurveTo(left, lower, left + radius, lower);
  return path;
}

function doorWindowGeometry(shape: THREE.Shape, x: number): THREE.ShapeGeometry {
  const geo = new THREE.ShapeGeometry(shape, 6);
  geo.rotateY(Math.PI / 2);
  geo.translate(x, 0, 0);
  return geo;
}

function coachFittings(): Pick<CoachTemplate, 'interior' | 'door' | 'step' | 'cabinLight'> {
  const cabin = railStock['tvz-61-4447'].interior!;
  const cabinLight = new THREE.MeshStandardMaterial({ color: 0xece8dd, emissive: 0xffecd3, emissiveIntensity: .65 });
  const flooring = matte(0x635c52);
  const panel = matte(0xd6c9b5);
  const frame = matte(0x8d8984);
  const fabric = matte(0x267691, .9);
  const mattress = matte(0xbcc5c2, .96);
  const steel = new THREE.MeshStandardMaterial({ color: 0xa4a5a3, metalness: .62, roughness: .42 });
  const glazing = new THREE.MeshStandardMaterial({
    color: 0xa5c0c9, transparent: true, opacity: .28, roughness: .19, depthWrite: false,
  });
  const doorPaint = matte(0x9a242b);
  const interior = new GeometryBatch();
  const floorTop = cabin.floorY;
  const ceiling = cabin.ceilingY;
  interior.box(flooring, 0, floorTop - .04, 0, 2.74, .08, 24.62);
  interior.box(panel, 0, ceiling + .025, 0, 2.98, .05, 24.85);
  const orderedDoors = cabin.doors.filter((door) => door.side === 1).sort((a, b) => a.z - b.z);
  const [rear, front] = orderedDoors;
  for (const side of [-1, 1]) {
    for (const [start, end] of [
      [-12.45, rear.z - rear.width * .5],
      [rear.z + rear.width * .5, front.z - front.width * .5],
      [front.z + front.width * .5, 12.45],
    ]) {
      interior.box(panel, side * 1.43, (floorTop + 2.14) / 2, (start + end) / 2, .08, 2.14 - floorTop, end - start);
      interior.box(panel, side * 1.45, (3.23 + ceiling) / 2, (start + end) / 2, .09, ceiling - 3.23, end - start);
    }
  }
  for (const z of [-12.4, 12.4]) {
    interior.box(panel, 0, (floorTop + ceiling) / 2, z, 2.85, ceiling - floorTop, .08);
    interior.box(frame, 0, floorTop + .93, z * .994, .79, 1.86, .044);
    interior.box(glazing, 0, floorTop + 1.48, z * .991, .47, .45, .027);
  }
  for (let bay = 0; bay < 9; bay++) {
    const z = -8.45 + bay * 1.90;
    for (const offset of [-.64, .64]) {
      interior.box(panel, -.70, floorTop + .22, z + offset, 1.31, .41, .55);
      interior.box(fabric, -.70, floorTop + .42, z + offset, 1.31, .06, .57);
      interior.box(mattress, -.70, floorTop + 1.45, z + offset, 1.31, .095, .56);
      interior.box(steel, -.05, floorTop + 1.57, z + offset, .023, .15, .57);
    }
    interior.box(panel, -1.10, floorTop + .76, z, .55, .051, .68);
    interior.box(steel, -1.23, floorTop + .54, z, .040, .45, .04);
    interior.box(panel, 1.15, floorTop + .22, z, .62, .41, 1.71);
    interior.box(fabric, 1.15, floorTop + .42, z, .64, .06, 1.72);
    interior.box(mattress, 1.14, floorTop + 1.54, z, .61, .085, 1.72);
    interior.box(steel, -.020, floorTop + 1.13, z - .94, .035, 1.57, .035);
    interior.box(cabinLight, .45, ceiling - .015, z, .17, .03, 1.32);
    if (bay < 8) interior.box(panel, -.70, floorTop + .96, z + .95, 1.37, 1.92, .045);
  }
  const door = new GeometryBatch();
  const tall = front.headY - front.y;
  // Door template is authored on +x, reflected when attached on the other side.
  const leafWidth = front.width + .028;
  const windowCenter = 1.48;
  const outer = roundWindow(new THREE.Shape(), leafWidth, tall, .018, tall / 2);
  outer.holes.push(roundWindow(new THREE.Path(), .42, .47, .105, windowCenter));
  const rubber = roundWindow(new THREE.Shape(), .46, .51, .109, windowCenter);
  rubber.holes.push(roundWindow(new THREE.Path(), .38, .435, .092, windowCenter));
  const pane = roundWindow(new THREE.Shape(), .40, .455, .095, windowCenter);
  const doorPanelMat = doorPaint.clone();
  doorPanelMat.side = THREE.DoubleSide;
  const rubberMat = matte(0x232629, .80);
  rubberMat.side = THREE.DoubleSide;
  const paneMat = glazing.clone();
  paneMat.side = THREE.DoubleSide;
  for (const side of [-1, 1]) {
    door.addGeometry(doorPanelMat, doorWindowGeometry(outer, side * .028));
    door.addGeometry(rubberMat, doorWindowGeometry(rubber, side * .031));
  }
  door.addGeometry(paneMat, doorWindowGeometry(pane, 0));
  for (const z of [-leafWidth / 2 + .01, leafWidth / 2 - .01]) {
    door.box(doorPaint, 0, tall / 2, z, .054, tall - .026, .020);
  }
  door.box(doorPaint, 0, .01, 0, .054, .02, leafWidth - .028);
  door.box(doorPaint, 0, tall - .01, 0, .054, .02, leafWidth - .028);
  door.box(steel, .048, .93, .24, .041, .14, .027);
  door.box(frame, -.032, .93, .24, .043, .17, .067);
  const step = new GeometryBatch();
  for (const sample of front.steps) {
    if (sample.y < floorTop) {
      step.box(frame, sample.x - front.x, sample.y - .033, 0, .25, .066, front.width);
      step.box(steel, sample.x - front.x + .095, sample.y + .002, 0, .035, .016, front.width);
    }
  }
  return { interior: interior.finish(), door: door.finish(), step: step.finish(), cabinLight };
}

function place(node: THREE.Object3D, pose: RailStockPose): void {
  node.position.set(pose.x, pose.y, pose.z);
  node.rotation.set(-pose.pitch, pose.yaw, pose.roll ?? 0, 'YXZ');
}

/** Lazily load only rail assets needed by a visible service. Meshes are shared between cars. */
export function createRailStockFactory(assetUrl: (relative: string) => string) {
  let pendingCoach: Promise<CoachTemplate> | undefined;
  const originals = new Map<RailStockId, CoachTemplate>();

  function coachTemplate(): Promise<CoachTemplate> {
    pendingCoach ??= new GLTFLoader().loadAsync(assetUrl('rail-stock/tvz-61-4447.glb')).then(({ scene }) => {
      const loadPart = (name: string): THREE.Object3D => {
        const part = scene.getObjectByName(name);
        if (!part) throw new Error(`TVZ rail stock is missing the ${name} mesh`);
        part.traverse((node) => {
          if (!(node as THREE.Mesh).isMesh) return;
          const mesh = node as THREE.Mesh;
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            if (material.transparent) material.depthWrite = false;
          }
        });
        return part;
      };
      const glazing = loadPart('glazing');
      const distantGlazing = glazing.clone();
      const distantGlass = matte(0x576773, .48);
      distantGlass.side = THREE.DoubleSide;
      distantGlazing.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) (node as THREE.Mesh).material = distantGlass;
      });
      return {
        body: loadPart('body'), fittings: loadPart('fittings'), glazing, distantGlazing,
        axle: loadPart('axle'), bogie: loadPart('bogie'),
        frontCoupler: loadPart('coupler-front'), rearCoupler: loadPart('coupler-rear'), ...coachFittings(),
      };
    }).catch((error: unknown) => {
      pendingCoach = undefined;
      throw error;
    });
    return pendingCoach;
  }

  return {
    async create(id: RailStockId): Promise<RenderedRailCar> {
      const spec = railStock[id];
      let template = id === 'tvz-61-4447' ? await coachTemplate() : originals.get(id);
      if (!template) {
        template = buildReferenceRailVehicle(spec, () => new GeometryBatch());
        originals.set(id, template);
      }
      const root = new THREE.Group();
      root.name = id;
      const body = new THREE.Group();
      root.add(body);
      const shell = template.body.clone();
      const fittings = template.fittings.clone();
      const glass = template.glazing.clone();
      const distantGlass = template.distantGlazing.clone();
      glass.renderOrder = 3;
      const interior = template.interior.clone();
      const cabinLight = template.cabinLight.clone();
      const cabinPool = new THREE.PointLight(0xffe6cf, 12, 10, 2);
      cabinPool.visible = false;
      cabinPool.position.set(.37, (spec.interior?.ceilingY ?? 3.55) - .17, 0);
      interior.traverse((node) => {
        if ((node as THREE.Mesh).material === template.cabinLight) (node as THREE.Mesh).material = cabinLight;
      });
      const frontCoupler = template.frontCoupler.clone();
      const rearCoupler = template.rearCoupler.clone();
      frontCoupler.position.set(0, spec.frontCouplerY, spec.couplerLengthM / 2);
      rearCoupler.position.set(0, spec.rearCouplerY, -spec.couplerLengthM / 2);
      body.add(shell, fittings, glass, distantGlass, interior, frontCoupler, rearCoupler, cabinPool);
      const splitDoors = template.splitDoors;
      const doorFrames = (spec.interior?.doors ?? []).map((door) => {
        const leaves = (splitDoors ? [-1, 1] : [0]).map((direction) => {
          const leaf = template.door.clone();
          leaf.scale.x = door.side;
          body.add(leaf);
          return { leaf, direction };
        });
        const steps = template.step.clone();
        steps.scale.x = door.side;
        steps.position.set(door.x, 0, door.z);
        body.add(steps);
        return { leaves, steps, door };
      });
      const bogies = spec.bogieCenterZ.map(() => {
        const frame = new THREE.Group();
        frame.add(template.bogie.clone());
        const axles = spec.axlesZ.map((z) => {
          const pivot = new THREE.Group();
          pivot.position.set(0, spec.wheelRadiusM, z);
          pivot.add(template.axle.clone());
          frame.add(pivot);
          return pivot;
        });
        root.add(frame);
        return { frame, axles };
      });
      return {
        root,
        emissiveMaterials: [cabinLight],
        update(frame: RailStockFrame) {
          place(body, frame.body);
          const close = frame.occupied || frame.cameraDistanceM <= 120;
          interior.visible = frame.occupied || frame.cameraDistanceM <= 46;
          cabinLight.emissive.setHex(frame.cabinLights ? 0xffecd3 : 0x000000);
          cabinPool.visible = Boolean(spec.interior && frame.cabinLights && frame.occupied);
          cabinPool.position.z = THREE.MathUtils.clamp(frame.interiorViewerZ ?? 0, -11, 11);
          fittings.visible = close;
          glass.visible = frame.occupied || frame.cameraDistanceM <= 46;
          distantGlass.visible = !glass.visible;
          frontCoupler.visible = rearCoupler.visible = close;
          for (const { leaves, steps, door } of doorFrames) {
            const open = THREE.MathUtils.clamp(frame.doors[door.id] ?? 0, 0, 1);
            const slide = Math.max(0, (open - .15) / .85);
            for (const { leaf, direction } of leaves) {
              const z = splitDoors
                ? door.z + direction * (door.width / 4 + slide * (door.width / 2 + .02))
                : door.z - Math.sign(door.z) * slide * .90;
              const x = door.x + door.side * (splitDoors ? -.031 : Math.min(1, open / .15) * .072);
              leaf.position.set(x, door.y, z);
            }
            steps.visible = close && open > .15;
          }
          for (const [index, bogie] of bogies.entries()) {
            place(bogie.frame, frame.bogies[index]!);
            bogie.frame.visible = frame.cameraDistanceM < 360 || frame.occupied;
            for (const axle of bogie.axles) axle.rotation.x = frame.wheelDistanceM / spec.wheelRadiusM;
          }
        },
      };
    },
  };
}
