import * as THREE from 'three';
import { starterCar, type DrivingFrame } from '../simulation/driving';
import { sedan } from '../simulation/car-ground';
import type { RigidVehicleFrame } from '../simulation/rigid-world';
import { starterCabin, starterCabinWidth, starterRoof, starterRoofWidth, starterShell, starterUpperBevel } from '../simulation/traffic-car-body';
import { sedanShell } from './sedan-shell';

export function createDrivableCar({ color = 0x576d7a }: { color?: number } = {}) {
  const root = new THREE.Group();
  root.name = 'Civilian passenger car';
  const chassis = new THREE.Group(), body = new THREE.Group();
  chassis.name = 'Suspended chassis';
  chassis.position.y = starterCar.centreHeight;
  root.add(chassis);
  chassis.add(body);
  body.position.y = -starterCar.centreHeight;
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.39, metalness: 0.28 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x283b47, roughness: 0.21, metalness: 0.24 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x202124, roughness: 0.92 });
  const grille = new THREE.MeshStandardMaterial({ color: 0x22272d, roughness: 0.56 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xa5a9ac, roughness: 0.5, metalness: 0.43 });
  const frontLight = new THREE.MeshStandardMaterial({ color: 0xd6e6e8, roughness: 0.28 });
  const rearLight = new THREE.MeshStandardMaterial({ color: 0x9d1927, roughness: 0.29, emissive: 0xc51f29, emissiveIntensity: 0.05 });

  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
    const component = new THREE.Mesh(geometry, material);
    component.position.set(x, y, z);
    component.castShadow = true;
    component.receiveShadow = true;
    body.add(component);
    return component;
  }
  function box(width: number, height: number, depth: number, material: THREE.Material, x: number, y: number, z: number) {
    return mesh(new THREE.BoxGeometry(width, height, depth), material, x, y, z);
  }
  function bodyProfile(points: [number, number][], width: number, bevelSize: number, material: THREE.Material) {
    const profile = new THREE.Shape();
    profile.moveTo(...points[0]);
    for (const point of points.slice(1)) profile.lineTo(...point);
    profile.closePath();
    const geometry = new THREE.ExtrudeGeometry(profile, {
      depth: width, bevelEnabled: true, bevelSize, bevelThickness: bevelSize, bevelSegments: 2, steps: 1,
    });
    geometry.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
    return mesh(geometry, material);
  }
  const { wheelRadius, wheelbase, track } = starterCar;
  const shell = sedanShell(starterShell, sedan.bodyHalfWidth, 0.37,
    [wheelbase / 2, -wheelbase / 2], wheelRadius, sedan.maxCompression, 0.48);
  mesh(shell.paint, paint).name = 'Body shell';
  mesh(shell.wells, grille).name = 'Wheel wells';
  bodyProfile(starterCabin, starterCabinWidth, starterUpperBevel, glass);
  bodyProfile(starterRoof, starterRoofWidth, starterUpperBevel, paint);
  box(1.46, 0.14, 0.07, grille, 0, 0.54, 2.21);
  box(1.54, 0.11, 0.08, grille, 0, 0.48, -2.2);
  box(0.63, 0.09, 0.045, grille, 0, 0.74, 2.215);
  box(0.34, 0.095, 0.027, frontLight, 0, 0.50, 2.265);
  box(0.34, 0.095, 0.027, frontLight, 0, 0.68, -2.245);
  for (const side of [-1, 1]) {
    box(0.37, 0.11, 0.075, frontLight, side * 0.65, 0.765, 2.175);
    box(0.37, 0.12, 0.08, rearLight, side * 0.67, 0.78, -2.164);
    box(0.065, 0.36, 0.075, paint, side * 0.758, 1.19, -0.22);
    box(0.19, 0.095, 0.2, paint, side * 0.925, 1.07, 0.67);
    for (const z of [-0.94, 0.06]) box(0.031, 0.031, 0.17, metal, side * 0.925, 0.9, z);
  }

  const tire = new THREE.CylinderGeometry(wheelRadius, wheelRadius, sedan.tireWidth, 24).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.211, 0.211, 0.244, 16).rotateZ(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(0.016, 0.34, 0.038);
  const wheels = [wheelbase / 2, -wheelbase / 2].flatMap((z) => [1, -1].map((side) => {
    const pivot = new THREE.Group();
    pivot.name = `${z > 0 ? 'Front' : 'Rear'} ${side > 0 ? '+X' : '-X'} wheel`;
    pivot.position.set(side * track / 2, wheelRadius, z);
    root.add(pivot);
    const axle = new THREE.Group();
    pivot.add(axle);
    const tread = new THREE.Mesh(tire, rubber);
    tread.castShadow = true;
    axle.add(tread, new THREE.Mesh(rim, grille));
    for (let i = 0; i < 5; i++) {
      const detail = new THREE.Mesh(spoke, metal);
      detail.position.x = 0.132 * side;
      detail.rotation.x = Math.PI * i / 5;
      axle.add(detail);
    }
    return { pivot, axle, front: z > 0 };
  }));

  function update(state: DrivingFrame, dt = 0) {
    root.position.set(state.x, state.telemetry.groundHeight, state.z);
    root.rotation.set(0, state.yaw, 0);
    const { telemetry, dynamics } = state;
    const elapsed = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    chassis.position.y = starterCar.centreHeight + telemetry.bodyHeave;
    chassis.rotation.set(telemetry.bodyPitch, 0, telemetry.bodyRoll);
    rearLight.emissiveIntensity = 0.05 + 0.8 * telemetry.brake;
    const omega = dynamics
      ? [dynamics.frontRightOmega, dynamics.frontLeftOmega, dynamics.rearRightOmega, dynamics.rearLeftOmega]
      : [telemetry.frontWheelSpeed, telemetry.frontWheelSpeed, telemetry.rearWheelSpeed, telemetry.rearWheelSpeed];
    wheels.forEach((wheel, i) => {
      const travel = Number.isFinite(telemetry.wheelTravel[i]) ? telemetry.wheelTravel[i] : 0;
      wheel.pivot.position.set((i % 2 === 0 ? 1 : -1) * track / 2, wheelRadius + travel,
        (wheel.front ? 1 : -1) * wheelbase / 2);
      wheel.pivot.rotation.y = wheel.front && Number.isFinite(telemetry.steeringAngle) ? telemetry.steeringAngle : 0;
      const rotation = Number.isFinite(wheel.axle.rotation.x) ? wheel.axle.rotation.x : 0;
      wheel.axle.rotation.x = (rotation + (Number.isFinite(omega[i]) ? omega[i] * elapsed : 0)) % (Math.PI * 2);
    });
  }

  function updateRigid(frame: RigidVehicleFrame) {
    const { position, rotation } = frame;
    root.position.set(position.x, position.y, position.z);
    root.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    chassis.position.y = 0;
    chassis.rotation.set(0, 0, 0);
    rearLight.emissiveIntensity = 0.05 + 0.8 * frame.brake;
    wheels.forEach((wheel, i) => {
      const pose = frame.wheels[i];
      wheel.pivot.position.set(pose.x, pose.y, pose.z);
      wheel.pivot.rotation.y = pose.steering;
      wheel.axle.rotation.x = pose.roll;
    });
  }

  return { root, update, updateRigid };
}
