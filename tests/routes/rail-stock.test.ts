import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { createRailStockFactory, type RailStockFrame } from '../../packages/render/rail-stock';
import { railGangwayEnd, railStock, standardRailGaugeM } from '../../packages/world/rail-stock';

if (!globalThis.ProgressEvent) {
  Object.defineProperty(globalThis, 'ProgressEvent', {
    value: class extends Event {
      constructor(type: string, data: ProgressEventInit) {
        super(type);
        Object.assign(this, data);
      }
    },
  });
}

test('factory stock records preserve gauge, geometry and consist roles', () => {
  assert.equal(standardRailGaugeM, 1.52);
  const head = railStock['ed4m-head'];
  const motor = railStock['ed4m-motor'];
  const trailer = railStock['ed4m-trailer'];
  assert.deepEqual(head.bogieCenterZ, [-7.5, 7.5]);
  assert.deepEqual(motor.axlesZ, [-1.3, 1.3]);
  assert.equal(head.interior?.floorY, 1.398);
  assert.equal(head.interior?.seats.length, 80);
  assert.equal(trailer.interior?.seats.length, 116);
  assert.equal(trailer.motorPowerW, 0);
  assert.equal(motor.motorPowerW, 940_000);
  assert.equal(head.frontCouplerY, 1.06);
  assert.equal(head.rearCouplerY, 1.132);
  assert.equal(railStock.ep2k.interior, null);
});

test('TVZ coach loads as GLTF, opens four real doors and keeps the wheel motion independent', async () => {
  const bytes = await readFile((process.env.NSK_RAIL_ASSETS || 'apps/web/public') + '/rail-stock/tvz-61-4447.glb');
  const dataUri = `data:model/gltf-binary;base64,${bytes.toString('base64')}`;
  const factory = createRailStockFactory(() => dataUri);
  const car = await factory.create('tvz-61-4447');
  assert.ok(car);
  const coach = railStock['tvz-61-4447'];
  const origin = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const frame: RailStockFrame = {
    body: origin, bogies: [{ ...origin, z: -8.5 }, { ...origin, z: 8.5 }],
    wheelDistanceM: 0, doors: {}, cameraDistanceM: 10, occupied: false, cabinLights: true,
  };
  const doorIds = Object.fromEntries(coach.interior!.doors.map(({ id }) => [id, 1]));
  const doorHits = (side: number, z: number, y: number): boolean => {
    const ray = new THREE.Raycaster(new THREE.Vector3(side * 2, y, z), new THREE.Vector3(-side, 0, 0), 0, 0.84);
    return ray.intersectObject(car.root, true).length > 0;
  };
  car.update(frame);
  car.root.updateMatrixWorld(true);
  for (const door of coach.interior!.doors) {
    for (const offset of [-.25, 0, .25]) {
      assert.ok(doorHits(door.side, door.z + offset, 1.95), `closed ${door.id} at ${offset}`);
    }
  }
  car.update({ ...frame, doors: doorIds, wheelDistanceM: Math.PI * coach.wheelRadiusM });
  car.root.updateMatrixWorld(true);
  for (const door of coach.interior!.doors) {
    for (const offset of [-.25, 0, .25]) {
      for (const y of [1.65, 2.20, 2.95]) {
        assert.ok(!doorHits(door.side, door.z + offset, y), `open ${door.id} at ${offset},${y}`);
      }
    }
  }
  for (const x of [.10, .42, .74]) {
    for (const y of [1.55, 2.25, 2.99]) {
      const aisleRay = new THREE.Raycaster(new THREE.Vector3(x, y, -11.90), new THREE.Vector3(0, 0, 1), 0, 23.95);
      assert.equal(aisleRay.intersectObject(car.root, true).length, 0, `continuous aisle at x=${x}, y=${y}`);
    }
  }
  const frontBogie = car.root.children[2]!;
  assert.equal(frontBogie.position.z, 8.5);
  assert.ok(Math.abs(frontBogie.children[1]!.rotation.x - Math.PI) < 1e-8);
  assert.equal(new THREE.Box3().setFromObject(frontBogie.children[1]!).min.y.toFixed(3), '0.000');
  assert.equal(car.emissiveMaterials[0]!.emissive.getHex(), 0xffecd3);
  car.update({ ...frame, body: { ...origin, pitch: .06, yaw: .40 }, cabinLights: false });
  car.root.updateMatrixWorld(true);
  assert.ok(car.root.children[0]!.localToWorld(new THREE.Vector3(0, 0, 10)).y > .59);
  assert.equal(car.emissiveMaterials[0]!.emissive.getHex(), 0);
});

test('ED4M and EP2K render as wire-independent vehicles with traversable EMU doors', async () => {
  const factory = createRailStockFactory(() => { throw new Error('Original railway reconstruction fetched an asset'); });
  const origin = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: .08 };
  for (const id of ['ed4m-head', 'ed4m-motor', 'ed4m-trailer', 'ep2k'] as const) {
    const model = railStock[id];
    const car = await factory.create(id);
    const frame = {
      body: { ...origin, roll: 0 },
      bogies: [{ ...origin, z: model.bogieCenterZ[0] }, { ...origin, z: model.bogieCenterZ[1] }] as const,
      wheelDistanceM: 0, doors: {}, cameraDistanceM: 10, occupied: false, cabinLights: true,
    };
    car.update(frame);
    car.root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(car.root);
    assert.ok(bounds.max.z - bounds.min.z >= model.bodyLengthM);
    assert.ok(bounds.max.y >= 4.2);
    const doors = model.interior?.doors ?? [];
    for (const door of doors) {
      const sample = new THREE.Raycaster(new THREE.Vector3(door.side * 2.20, 2.03, door.z), new THREE.Vector3(-door.side, 0, 0), 0, .63);
      assert.ok(sample.intersectObject(car.root, true).length > 0, `${id} ${door.id} closed`);
    }
    car.update({ ...frame, doors: Object.fromEntries(doors.map((door) => [door.id, 1])) });
    car.root.updateMatrixWorld(true);
    for (const door of doors) for (const dz of [-.30, 0, .30]) {
      const sample = new THREE.Raycaster(new THREE.Vector3(door.side * 2.20, 2.03, door.z + dz), new THREE.Vector3(-door.side, 0, 0), 0, .63);
      assert.equal(sample.intersectObject(car.root, true).length, 0, `${id} ${door.id} open at ${dz}`);
    }
    for (const door of doors) for (const step of door.steps) {
      const overStep = new THREE.Raycaster(new THREE.Vector3(step.x, 1.52, door.z), new THREE.Vector3(0, -1, 0), 0, 1.9);
      const tread = overStep.intersectObject(car.root, true)[0];
      assert.ok(tread && Math.abs(tread.point.y - step.y) < .04, `${id} ${door.id} tread at ${step.x}`);
    }
    for (const end of [-1,1] as const) {
      const sign = new THREE.Vector3(0,0,-end), z = end*(model.bodyLengthM/2+.2);
      const cut = (x:number,y:number) => new THREE.Raycaster(new THREE.Vector3(x,y,z),sign,0,.65).intersectObject(car.root,true);
      if (railGangwayEnd(id,end)) {
        for (const x of [-.27,0,.27]) for (const y of [1.52,2.40,3.12]) assert.equal(cut(x,y).length,0,`${id} gangway interior`);
        assert.ok(cut(.67,2.4).length>0, `${id} gangway jamb`);
      } else assert.ok(cut(0,2.7).length>0, `${id} driver end stays closed`);
    }
    car.update({ ...frame, body: origin });
    car.root.updateMatrixWorld(true);
    assert.ok(car.root.children[0]!.localToWorld(new THREE.Vector3(1, 0, 0)).y > .075);
  }
});
