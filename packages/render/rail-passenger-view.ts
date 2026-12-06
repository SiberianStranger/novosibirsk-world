import { Euler, ExtrudeGeometry, Group, InstancedMesh, MeshStandardMaterial, Object3D, Path, Quaternion, Shape, Vector3 } from 'three';
import { ed4mGangway, railStock, type RailStockId } from '../world/rail-stock';
import type { RailTrainFrame } from '../simulation/rail-service';
import { railGangwayBetween, railOccupiedSeatIds, type RailRideFrame } from '../simulation/rail-boarding';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';
import { createRailStockFactory, type RenderedRailCar } from './rail-stock';

export function railPassengerView(ride: RailRideFrame, orbit: PassengerOrbit) {
  const { car, local, rider } = ride;
  const spec = railStock[car.model], layout = spec.interior!;
  const body = new Quaternion().setFromEuler(new Euler(-car.pitch, car.yaw, car.roll, 'YXZ'));
  const origin = new Vector3(car.x, car.y, car.z);
  const clear = (x: number, y: number, z: number) => {
    if (rider.gangway) return Math.abs(x) < ed4mGangway.width/2-.09 &&
      Math.abs(z-local.z)<.48 && y<layout.floorY+ed4mGangway.height-.09;
    if (Math.abs(z) > spec.bodyLengthM / 2 - .17 || y > layout.ceilingY - .09) return false;
    if (rider.transition) {
      const door = layout.doors.find(item => item.id === rider.transition!.doorId)!;
      return Math.abs(z - door.z) < door.width / 2 - .10 && Math.abs(x - local.x) < .45;
    }
    return Math.abs(x) < spec.bodyWidthM / 2 - .18 && y > layout.floorY + .08;
  };
  const camera = passengerCamera(local.x, local.y, local.z, rider.yaw, orbit, 0, clear,
    rider.seat ? 1.21 : rider.squatting ? 1.03 : 1.51);
  const position = (p: Vector3) => p.applyQuaternion(body).add(origin);
  const actorRotation = body.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rider.yaw));
  return { ...camera, position: position(camera.position), target: position(camera.target), actor: position(camera.actor),
    actorRotation, yaw: rider.yaw + car.yaw };
}

export function createRailTrainScene(assetUrl: (relative: string) => string, civilian: Object3D) {
  const root = new Group();
  root.name = 'Regional railway services';
  const models = createRailStockFactory(assetUrl);
  const ring = new Shape(), opening = new Path();
  const half=ed4mGangway.width/2, height=ed4mGangway.height;
  ring.moveTo(-half-.10,-.12); ring.lineTo(half+.10,-.12); ring.lineTo(half+.10,height+.10); ring.lineTo(-half-.10,height+.10); ring.closePath();
  opening.moveTo(-half,0); opening.lineTo(-half,height); opening.lineTo(half,height); opening.lineTo(half,0); opening.closePath();
  ring.holes.push(opening);
  const rubber = new ExtrudeGeometry(ring,{ depth:1,bevelEnabled:false });
  const gangways = new InstancedMesh(rubber,new MeshStandardMaterial({color:0x454c4e,roughness:.91}),24);
  gangways.name='ED4M covered gangways';
  gangways.frustumCulled=false;
  gangways.count=0;
  root.add(gangways);
  const part=new Object3D(), forward=new Vector3(0,0,1), separation=new Vector3();
  type Entry = { car: RenderedRailCar; people: Group; model: RailStockId };
  const entries = new Map<string, Entry>(), pending = new Set<string>();
  const idle = new Map<RailStockId, Entry[]>();
  const unavailable = new Set<RailStockId>();
  let wanted = new Set<string>();

  async function obtain(id: string, model: RailStockId) {
    pending.add(id);
    try {
      let entry = idle.get(model)?.pop();
      if (!entry) {
        const car = await models.create(model);
        if (!car) { unavailable.add(model); return; }
        const people = new Group(), layout = railStock[model].interior;
        if (layout) for (const seat of layout.seats.filter(s => railOccupiedSeatIds(model).includes(s.id))) {
          const npc = civilian.clone();
          npc.position.set(seat.x, layout.floorY, seat.z);
          npc.rotation.y = seat.yaw;
          people.add(npc);
        }
        entry = { car, people, model };
      }
      if (wanted.has(id)) {
        entries.set(id,entry);
        root.add(entry.car.root,entry.people);
        entry.car.root.visible = entry.people.visible = false;
      } else stash(entry);
    } catch (error) {
      console.warn('Regional rail stock did not load', model, error);
      unavailable.add(model);
    } finally { pending.delete(id); }
  }

  function stash(entry: Entry) {
    let list = idle.get(entry.model);
    if (!list) idle.set(entry.model,list = []);
    list.push(entry);
  }

  function update(trains: readonly RailTrainFrame[], focus: { x: number; z: number }, riding?: RailRideFrame) {
    const cars = trains.flatMap(train => train.cars).map(car => ({ car,
      distance: Math.hypot(focus.x - car.x, focus.z - car.z), occupied: car.id === riding?.car.id }))
      .filter(frame => frame.occupied || frame.distance < 540)
      .sort((a,b) => Number(b.occupied) - Number(a.occupied) || a.distance - b.distance)
      .slice(0, 24);
    wanted = new Set(cars.map(({ car }) => car.id));
    let connectors=0;
    for (const train of trains) for (let n=1;n<train.cars.length && connectors<24;n++) {
      const a=train.cars[n-1], b=train.cars[n];
      if (!wanted.has(a.id) || !wanted.has(b.id)) continue;
      const link=railGangwayBetween(a,b);
      if (!link) continue;
      const {from,to}=link;
      separation.set(to.edge.x-from.edge.x,to.edge.y-from.edge.y,to.edge.z-from.edge.z);
      const length=separation.length();
      if (length<.03) continue;
      part.quaternion.setFromUnitVectors(forward,separation.normalize());
      part.position.set(from.edge.x,from.edge.y,from.edge.z).addScaledVector(separation,-.09);
      part.scale.set(1,1,length+.18);
      part.updateMatrix();
      gangways.setMatrixAt(connectors++,part.matrix);
    }
    gangways.count=connectors;
    gangways.instanceMatrix.needsUpdate=true;
    for (const [id, entry] of entries) if (!wanted.has(id)) {
      entries.delete(id);
      root.remove(entry.car.root,entry.people);
      stash(entry);
    }
    for (const { car, distance, occupied } of cars) {
      const entry = entries.get(car.id);
      if (!entry) {
        if (!pending.has(car.id) && !unavailable.has(car.model)) void obtain(car.id, car.model);
        continue;
      }
      entry.car.root.visible = true;
      entry.car.update({ body: car, bogies: car.bogies, doors: car.doors,
        wheelDistanceM: car.wheelDistanceM, cameraDistanceM: distance, occupied, cabinLights: true,
        interiorViewerZ: occupied ? riding?.local.z : undefined });
      entry.people.visible = occupied || distance < 28;
      if (entry.people.visible) {
        entry.people.position.set(car.x,car.y,car.z);
        entry.people.rotation.set(-car.pitch,car.yaw,car.roll,'YXZ');
      }
    }
  }

  return { root, update, ready: (id: string) => entries.get(id)?.car.root.visible === true };
}
