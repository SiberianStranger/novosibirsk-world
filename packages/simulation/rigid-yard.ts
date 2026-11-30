import { RigidWorld, rigidBus, type Quaternion, type Vector3 } from './rigid-world';

export type YardLayout = 'street' | 'crossing' | 'ramp' | 'bank';
export type YardSurface = { center: Vector3; size: Vector3; rotation?: Quaternion; grip?: number; color: number };
const asphalt = 0x4b5154;

function ramp(x: number, z: number, width: number, length: number, pitch: number): YardSurface {
  const thickness = 0.30, angle = pitch * Math.PI / 180;
  return {
    center: { x, y: (length * Math.sin(angle) - thickness * Math.cos(angle)) / 2, z },
    size: { x: width, y: thickness, z: length },
    rotation: { x: -Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    color: 0x8a7b69,
  };
}

export function createRigidYard(layout: YardLayout = 'street') {
  const physics = new RigidWorld();
  const surfaces: YardSurface[] = [
    { center: { x: 0, y: -0.50, z: 0 }, size: { x: 76, y: 0.99, z: 108 }, color: 0x677160, grip: 0.65 },
    { center: { x: 0, y: -0.19, z: 0 }, size: { x: 15, y: 0.38, z: 104 }, color: asphalt },
    { center: { x: 0, y: -0.192, z: 14 }, size: { x: 68, y: 0.38, z: 16 }, color: asphalt },
    { center: { x: -8.3, y: 0.066, z: -20 }, size: { x: 0.34, y: 0.132, z: 48 }, color: 0xb9ad9a },
    { center: { x: 8.3, y: 0.066, z: 36 }, size: { x: 0.34, y: 0.132, z: 25 }, color: 0xb9ad9a },
    { center: { x: -37, y: 0.52, z: 0 }, size: { x: 0.55, y: 1.05, z: 106 }, color: 0x848782 },
    { center: { x: 37, y: 0.52, z: 0 }, size: { x: 0.55, y: 1.05, z: 106 }, color: 0x848782 },
    { center: { x: 0, y: 0.52, z: -52 }, size: { x: 74, y: 1.05, z: 0.55 }, color: 0x848782 },
    { center: { x: 0, y: 0.52, z: 52 }, size: { x: 74, y: 1.05, z: 0.55 }, color: 0x848782 },
  ];
  if (layout === 'ramp') surfaces.push(ramp(0, -1, 4.4, 7.3, 16));
  if (layout === 'bank') surfaces.push(ramp(0.93, -0.9, 0.84, 4.5, 27));
  for (const surface of surfaces) physics.addGround(surface);

  const car = physics.addVehicle('sedan', { x: 0, y: 0.01, z: -29, yaw: 0 });
  const other = physics.addVehicle('traffic', { x: -21, y: 0, z: 13.5, yaw: Math.PI / 2 });
  const bus = physics.addVehicle('bus', { x: 4.8, y: 0, z: layout === 'crossing' ? 13 : 29, yaw: Math.PI }, rigidBus);
  const pedestrian = physics.addPedestrian('pedestrian', { x: -3.8, y: 0, z: 20.4, yaw: Math.PI / 2 });
  if (layout === 'street' || layout === 'crossing') physics.setRoute(other, [
    { x: 27, z: 13.5 }, { x: 24, z: 19.15 }, { x: -24, z: 19.15 }, { x: -27, z: 13.5 },
  ], 6.5);
  return { physics, surfaces, car, other, bus, pedestrian };
}
