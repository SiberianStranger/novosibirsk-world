import * as THREE from 'three';
import { createDrivableCar } from '../../../packages/render/drivable-car';
import { createMaturePedestrian } from '../../../packages/render/mature-pedestrian';
import { streetBus } from '../../../packages/render/passenger-scene';
import { createRigidYard, type YardLayout } from '../../../packages/simulation/rigid-yard';
import { ragdollDirections, ragdollOrientations } from '../../../packages/simulation/human-ragdoll';
import { initRigidPhysics, pedestrianHalfHeight, rigidPose, rigidSpeed, rigidVehicleFrame, rotate, zeroDrive,
  type Quaternion, type RigidVehicle, type Vector3 } from '../../../packages/simulation/rigid-world';

function required<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const labels = {
  ru: { title: 'Полигон движения', layout: 'Сцена', target: 'Управление', reset: 'Начать заново', pause: 'Пауза',
    resume: 'Продолжить', language: 'English', kmh: 'км/ч', wheels: 'Колёса с опорой', tilt: 'Наклон',
    layouts: ['Площадка', 'Перекрёсток', 'Трамплин', 'Односторонний наезд'], targets: ['Седан', 'Автобус', 'Пешеход'],
    motion: 'Движение', brake: 'Тормоз', shift: 'Ручник или шаг', states: { standing: 'На ногах', falling: 'Падение', rising: 'Встаёт' } },
  en: { title: 'Driving yard', layout: 'Course', target: 'Control', reset: 'Restart', pause: 'Pause',
    resume: 'Resume', language: 'Русский', kmh: 'km/h', wheels: 'Wheels on the ground', tilt: 'Tilt',
    layouts: ['Practice yard', 'Junction', 'Ramp', 'One-side ramp'], targets: ['Sedan', 'Bus', 'Pedestrian'],
    motion: 'Move', brake: 'Brake', shift: 'Handbrake or walk', states: { standing: 'Standing', falling: 'Falling', rising: 'Getting up' } },
};

function transform(object: THREE.Object3D, position: Vector3, q: Quaternion, offsetY = 0) {
  const offset = rotate(q, { x: 0, y: offsetY, z: 0 });
  object.position.set(position.x + offset.x, position.y + offset.y, position.z + offset.z);
  object.quaternion.set(q.x, q.y, q.z, q.w);
}

async function play() {
  await initRigidPhysics();
  const canvas = required<HTMLCanvasElement>('rigid-world');
  const layout = required<HTMLSelectElement>('layout');
  const target = required<HTMLSelectElement>('target');
  const pauseButton = required<HTMLButtonElement>('rigid-pause');
  const person = await createMaturePedestrian();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb4c6cc);
  scene.fog = new THREE.Fog(0xb4c6cc, 55, 135);
  const camera = new THREE.PerspectiveCamera(61, 1, 0.12, 170);
  const sun = new THREE.DirectionalLight(0xffedd2, 2.15);
  sun.position.set(-38, 45, -18);
  scene.add(new THREE.HemisphereLight(0xe8f4ff, 0x52605a, 2.25), sun);
  const sedan = createDrivableCar({ color: 0xb87848 });
  const traffic = createDrivableCar({ color: 0x58778a });
  const bus = streetBus('8');
  const floor = new THREE.Group();
  scene.add(floor, sedan.root, traffic.root, bus.group, person.root);

  let locale: 'ru' | 'en' = 'ru';
  let paused = false;
  let yard: ReturnType<typeof createRigidYard>;
  let newCamera = true;
  let distance = 8.2;
  const keys = new Set<string>();
  const drivingKeys = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);

  function translate() {
    const copy = labels[locale];
    document.documentElement.lang = locale;
    document.title = copy.title;
    required('rigid-title').textContent = copy.title;
    required('layout-label').textContent = copy.layout;
    required('target-label').textContent = copy.target;
    required('rigid-reset').textContent = copy.reset;
    required('rigid-language').textContent = copy.language;
    pauseButton.textContent = paused ? copy.resume : copy.pause;
    required('hint-drive').textContent = copy.motion;
    required('hint-brake').textContent = copy.brake;
    required('hint-shift').textContent = copy.shift;
    required('hint-pause').textContent = copy.pause;
    [...layout.options].forEach((el, index) => { el.text = copy.layouts[index]; });
    [...target.options].forEach((el, index) => { el.text = copy.targets[index]; });
  }

  function reset() {
    yard?.physics.dispose();
    for (const child of [...floor.children]) {
      floor.remove(child);
      if (!(child instanceof THREE.Mesh)) continue;
      child.geometry.dispose();
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) material.dispose();
    }
    yard = createRigidYard(layout.value as YardLayout);
    for (const surface of yard.surfaces) {
      const { center, size, rotation, color } = surface;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z),
        new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
      transform(mesh, center, rotation ?? { x: 0, y: 0, z: 0, w: 1 });
      floor.add(mesh);
    }
    for (let z = -46; z <= 48; z += 6) {
      if (z > 5 && z < 23) continue;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 2.6), new THREE.MeshBasicMaterial({ color: 0xd7d4c8 }));
      dash.position.set(-2.05, 0.004, z);
      dash.rotation.x = -Math.PI / 2;
      floor.add(dash);
    }
    keys.clear();
    newCamera = true;
  }
  reset();

  function selected(): RigidVehicle | undefined {
    return target.value === 'bus' ? yard.bus : target.value === 'sedan' ? yard.car : undefined;
  }

  function togglePause() {
    keys.clear();
    paused = !paused;
    translate();
    canvas.focus();
  }
  function changeScene() { reset(); canvas.focus(); }
  pauseButton.onclick = togglePause;
  required('rigid-reset').onclick = changeScene;
  layout.onchange = changeScene;
  target.onchange = () => { newCamera = true; keys.clear(); canvas.focus(); };
  required('rigid-language').onclick = () => { locale = locale === 'ru' ? 'en' : 'ru'; translate(); canvas.focus(); };
  window.addEventListener('keydown', event => {
    if (event.code === 'Escape' && !event.repeat) togglePause();
    if (!paused && drivingKeys.has(event.code)) {
      keys.add(event.code);
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    distance = THREE.MathUtils.clamp(distance + event.deltaY * 0.009, 3.8, 19);
  }, { passive: false });

  function update(dt: number) {
    const drive = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const steer = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    const shift = Number(keys.has('ShiftLeft') || keys.has('ShiftRight'));
    const vehicle = selected();
    yard.car.input = zeroDrive;
    yard.bus.input = zeroDrive;
    yard.pedestrian.target = { x: 0, y: 0, z: 0 };
    if (vehicle) vehicle.input = { throttle: drive, steer, brake: Number(keys.has('Space')), handbrake: shift };
    else if (drive || steer) {
      const ped = yard.pedestrian;
      const pace = (shift ? 1.52 : 4.2) / Math.max(1, Math.hypot(drive, steer));
      const sin = Math.sin(ped.yaw), cos = Math.cos(ped.yaw);
      ped.target = { x: (sin * drive + cos * steer) * pace, y: 0, z: (cos * drive - sin * steer) * pace };
    }
    yard.physics.step(dt);
  }

  function paint(dt: number) {
    const vehicle = selected(), physical = rigidPose(vehicle?.body ?? yard.pedestrian.body);
    sedan.updateRigid(rigidVehicleFrame(yard.car));
    traffic.updateRigid(rigidVehicleFrame(yard.other));
    const busFrame = rigidVehicleFrame(yard.bus);
    transform(bus.group, busFrame.position, busFrame.rotation, -yard.bus.profile.centerHeight);
    [3, 1, 2, 0].forEach((source, index) => {
      const wheel = busFrame.wheels[source], mesh = bus.wheels[index];
      mesh.position.set(wheel.x, wheel.y + yard.bus.profile.centerHeight, wheel.z);
      mesh.rotation.set(wheel.roll, wheel.steering, 0, 'YXZ');
    });
    const ped = rigidPose(yard.pedestrian.body);
    transform(person.root, ped.position, ped.rotation, yard.pedestrian.ragdoll ? -.92 : -pedestrianHalfHeight);
    person.setDistance(camera.position.distanceTo(person.root.position));
    const walker = yard.pedestrian;
    person.setFall(walker.mode === 'standing' ? undefined : {
      bodyDriven: true, direction: walker.yaw, age: walker.age, speed: Math.hypot(ped.velocity.x, ped.velocity.z),
      recoveryFloor: walker.recoveryFloor,
      recovering: walker.mode === 'rising' ? true : undefined,
      directions: walker.ragdoll ? ragdollDirections(walker.ragdoll) : walker.lastDirections,
      orientations: walker.ragdoll && ragdollOrientations(walker.ragdoll),
    });
    person.update(dt, walker.mode === 'standing' ? Math.hypot(ped.velocity.x, ped.velocity.z) : 0);

    const direction = rotate(physical.rotation, { x: 0, y: 0, z: 1 });
    const bearing = vehicle ? Math.atan2(direction.x, direction.z) : yard.pedestrian.yaw;
    const length = distance * (vehicle === yard.bus ? 1.53 : 1);
    const position = physical.position;
    const aim = new THREE.Vector3(position.x, position.y + 0.45, position.z);
    const eye = new THREE.Vector3(position.x - Math.sin(bearing) * length, Math.max(1.5, position.y + 2.8),
      position.z - Math.cos(bearing) * length);
    if (newCamera) camera.position.copy(eye);
    else camera.position.lerp(eye, 1 - Math.exp(-7 * dt));
    newCamera = false;
    camera.lookAt(aim);

    if (canvas.clientWidth !== canvas.width || canvas.clientHeight !== canvas.height) {
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
    const copy = labels[locale];
    required('rigid-speed').textContent = `${Math.round(3.6 * Math.hypot(physical.velocity.x, physical.velocity.z))} ${copy.kmh}`;
    required('rigid-support').textContent = vehicle ? `${copy.wheels} ${rigidVehicleFrame(vehicle).wheels.filter(wheel => wheel.planted).length}/4` :
      copy.states[yard.pedestrian.mode];
    required('rigid-tilt').textContent = `${copy.tilt} ${Math.round(Math.acos(THREE.MathUtils.clamp(physical.upright, -1, 1)) * 180 / Math.PI)}°`;
  }

  const probe = () => ({ ticks: yard.physics.ticks, paused, controlled: target.value, layout: layout.value,
    speed: selected() ? rigidSpeed(selected()!) : null, vehicles: yard.physics.vehicles.map(vehicle =>
      ({ id: vehicle.id, mass: vehicle.body.mass(), impulse: vehicle.impactImpulse, ...rigidVehicleFrame(vehicle) })),
    pedestrian: { mode: yard.pedestrian.mode, impulse: yard.pedestrian.impactImpulse, ...rigidPose(yard.pedestrian.body) } });
  Object.defineProperty(window, 'nskRigidProbe', { value: probe });
  translate();
  canvas.focus();
  document.body.classList.add('rigid-ready');
  let previous = performance.now();
  function render(time: number) {
    const elapsed = Math.min(0.15, Math.max(0, (time - previous) / 1000));
    previous = time;
    if (!paused) update(elapsed);
    paint(elapsed);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}

void play().catch(error => {
  console.error(error);
  required('rigid-loading').textContent = 'Не удалось запустить полигон. Обновите страницу.';
});
