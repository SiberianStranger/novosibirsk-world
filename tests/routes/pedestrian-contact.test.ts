import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AnimationClip, AnimationMixer, Box3, Group, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPedestrianFallPose } from '../../packages/render/pedestrian-fall';
import { createJunctionTraffic, type DrivingObstacle } from '../../packages/simulation/driving';
import { approachingVehicle, createPedestrianContact, fallTiming } from '../../packages/simulation/pedestrian-contact';

const dt = 1 / 60;
const open = () => true;
const still = { x: 0, z: 0 };

test('the pedestrian route takes only planar coordinates from a departing native frame', () => {
  const walker = createPedestrianContact();
  const lastPhysicalFrame = { x: 4, y: .3, z: -7, fall: { recovering: true }, rotation: { x: .18,y:0,z:0,w:.98 } };
  walker.reset(lastPhysicalFrame);
  assert.deepEqual(walker.position, { x:4,z:-7 });
  walker.advance(dt, { x:5,z:-7 }, 1.8, [], open);
  assert.ok(walker.velocity.x > 1.7);
  assert.equal(walker.fall(),undefined);
});

test('a recovered pedestrian walks around a stopped car blocking the direct return to its route', () => {
  const walker = createPedestrianContact();
  walker.reset({ x: 0, z: 0 });
  const parkedCar = [vehicle(1.2, 0, 0, 0)];
  let moved = false;
  for (let i = 0; i < 360; i++) {
    walker.advance(dt, { x: 4, z: 0 }, 1.8, parkedCar, open);
    if (Math.hypot(walker.velocity.x, walker.velocity.z) > 0.25) moved = true;
  }
  assert.ok(moved, 'pedestrian should sidestep around a stopped car instead of freezing');
  assert.ok(Math.hypot(walker.position.x - 4, walker.position.z) < 0.2,
    `pedestrian should reach target around stopped car, stopped at (${walker.position.x.toFixed(2)}, ${walker.position.z.toFixed(2)})`);
});

function vehicle(x: number, z: number, vx: number, vz: number): DrivingObstacle {
  return { x, z, radius: 1, body: {
    x, z, velocityX: vx, velocityZ: vz, yawRate: 0, inverseMass: 1 / 900, inverseInertia: 0, restitution: 0,
    applyImpulse() {},
  } };
}

test('pedestrians evade projected contact, then rejoin their route', () => {
  const approaching = vehicle(-0.35, -10, 0, 11);
  assert.deepEqual(approachingVehicle(still, still, [approaching]), { x: 1, z: -0 });
  assert.equal(approachingVehicle(still, still, [vehicle(-0.35, -10, 0, -11)]), undefined);
  assert.equal(approachingVehicle(still, still, [vehicle(-4, -10, 0, 11)]), undefined);
  assert.equal(approachingVehicle(still, still, [vehicle(0, -2, 0, 0)]), undefined);
  const walker = createPedestrianContact();
  walker.reset(still);
  for (let i = 0; i < 27; i++) walker.advance(dt, still, 1.8,
    [vehicle(-0.35, -10 + 11 * i * dt, 0, 11)], open);
  assert.ok(walker.position.x > 1.6, 'the walker runs clear before the car arrives');
  for (let i = 0; i < 150; i++) walker.advance(dt, still, 1.8, [], open);
  assert.ok(Math.abs(walker.position.x) < 1e-6, 'the walker returns to the crossing');
});

test('the production traffic solver knocks an exposed walker away and the walker recovers', () => {
  const walker = createPedestrianContact();
  walker.reset({ x: 0.12, z: 0 });
  const traffic = createJunctionTraffic([
    { path: { length: 100, crossings: [], at: (distance) => ({ x: 0, z: distance - 5, yaw: 0 }) },
      distance: 0, cruise: 10, speed: 10 },
  ]);
  for (let i = 0; i < 22 && !walker.fall(); i++) traffic.step(dt, [walker.obstacle]);
  const fall = walker.fall();
  assert.ok(fall);
  assert.ok(fall.speed > 5);
  assert.ok(walker.velocity.z > 0, 'the collision impulse travels away from the moving vehicle');
  for (let i = 0; i < 34; i++) walker.advance(dt, still, 1.8, [], open);
  assert.ok(walker.position.z > 1.1);
  assert.ok(walker.fall());
  for (let i = 0; i < 260; i++) walker.advance(dt, still, 1.8, [], open);
  assert.equal(walker.fall(), undefined);
  assert.ok(Math.hypot(walker.position.x, walker.position.z) < 1e-5);
});

test('both shipped rigs fall toward the impulse, articulate, and recover their idle transforms', async () => {
  const loader = new GLTFLoader().register(() => ({ name: 'TestAtlas', loadTexture: async () => new Texture() }));
  for (const [file, mature, elbow, head] of [
    ['civilian.glb', false, 'LowerArmL_14', 'Head_10'],
    ['mature/street-lod2.glb', true, 'L_Forearm', 'Head'],
  ] as const) {
    const bytes = readFileSync('apps/web/public/people/' + file);
    const { scene, animations } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
    const root = new Group();
    root.add(scene);
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(AnimationClip.findByName(animations, 'Idle')!).play();
    mixer.update(0);
    root.updateMatrixWorld(true);
    if (!mature) {
      const bounds = new Box3().setFromObject(scene, true);
      const scale = 1.72 / (bounds.max.y - bounds.min.y);
      scene.scale.setScalar(scale);
      scene.position.y = -bounds.min.y * scale;
    }
    const rig = createPedestrianFallPose(root, scene, mature);
    const pose = () => scene.getObjectByName(elbow)!.quaternion.toArray();
    const center = () => scene.getObjectByName(head)!.getWorldPosition(root.position.clone());
    const idle = pose();
    const standing = center();
    const speed = 10;
    const { landing, rise, end } = fallTiming(speed);
    rig.apply({ age: landing + 0.15, direction: Math.PI / 2, speed });
    assert.notDeepEqual(pose(), idle);
    assert.ok(center().y < standing.y * 0.6, file);
    assert.ok(center().x > standing.x + 0.36, 'the upper body falls in the direction of the hit');
    root.updateMatrixWorld(true);
    const lowest = new Box3().setFromObject(scene, true).min.y;
    assert.ok(lowest > -0.13, `${file} mesh clearance during fall was ${lowest.toFixed(3)} m`);
    rig.reset();
    assert.deepEqual(pose(), idle);
    rig.apply({ age: rise + (end - rise) * 0.9, direction: Math.PI / 2, speed });
    assert.ok(center().y > standing.y * 0.9, 'the body returns upright');
    rig.reset();
    assert.deepEqual(pose(), idle);
  }
});
