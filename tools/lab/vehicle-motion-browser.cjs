const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const angle = value => Math.atan2(Math.sin(value), Math.cos(value));
const away = (s, metres, forward) => ({
  x: s.x + metres * Math.cos(s.yaw) + forward * Math.sin(s.yaw),
  z: s.z - metres * Math.sin(s.yaw) + forward * Math.cos(s.yaw),
});

module.exports = async function vehicleMotion({ probe, begin, pause, save, writeSave, importFile, evaluate, key, holdKey, capture, mouse, waitFor }) {
  const output = process.env.NSK_BROWSER_CAPTURES;
  const receipt = {};
  async function observe(name, predicate, timeout = 45000) {
    return waitFor(name, async () => {
      const state = await probe();
      return predicate(state) && state;
    }, timeout).catch(async failure => {
      const state = await probe();
      await capture('failure');
      throw new Error(`${failure.message}: ${JSON.stringify({ x: state.x, z: state.z, driving: state.driving,
        aircraft: state.aircraft, player: state.playerPresentation })}`, { cause: failure });
    });
  }
  async function cockpit(name, expected) {
    const state = await observe(name + ' visible mature occupant', s => expected(s) && s.playerPresentation?.visible &&
      s.playerPresentation.cockpit);
    const errors = state.playerPresentation.cockpit;
    assert.ok(errors.hip < .001 && errors.left.hand < .025 && errors.right.hand < .025 &&
      errors.left.foot < .035 && errors.right.foot < .035, JSON.stringify({ name, errors }));
    return errors;
  }
  async function slowDriver(name, controlled) {
    await evaluate(`(() => {
      const raf = window.requestAnimationFrame;
      let frame = 0;
      window.requestAnimationFrame = callback => raf.call(window, () => {
        setTimeout(() => callback(performance.now()),frame++ % 2 ? 250 : 120);
      });
      window.restoreDriverReplayFrames = () => { window.requestAnimationFrame = raf; };
    })()`);
    const samples = [];
    const matched = state => {
      const error = state.playerPresentation?.renderedCockpit;
      assert.ok(controlled(state) && state.playerPresentation?.visible && error &&
        error.hip < .002 && error.left.hand < .027 && error.right.hand < .027 &&
        error.left.foot < .037 && error.right.foot < .037, JSON.stringify({name,error,state:state.driving}));
      return error;
    };
    try {
      await holdKey('KeyW','w',87,() => waitFor(name + ' moves with the driver fitted at irregular frame intervals',async () => {
        const state = await probe();
        if (samples.at(-1)?.tick !== state.tick) samples.push({tick:state.tick,x:state.driving.x,z:state.driving.z,
          error:matched(state)});
        return samples.length>=7 && Math.hypot(samples.at(-1).x-samples[0].x,samples.at(-1).z-samples[0].z)>1.1;
      },40000));
      await pause();
      const paused = await probe();
      assert.ok(Math.abs(paused.driving.speed) > .3);
      const pauseError = matched(paused);
      await capture(name + '-slow-frame-paused-seat');
      return {samples,pauseError};
    } finally {
      await evaluate('window.restoreDriverReplayFrames()');
    }
  }
  async function orbit(name, yaw) {
    const first = await probe();
    const bearing = angle(yaw - first.cameraYaw);
    if (Math.abs(bearing) > .13) {
      const keys = bearing > 0 ? ['ArrowLeft', 'ArrowLeft', 37] : ['ArrowRight', 'ArrowRight', 39];
      await holdKey(...keys, () => observe(name + ' camera turns', s => Math.abs(angle(s.cameraYaw - yaw)) < .19));
    }
    await observe(name + ' camera arrives', s => {
      const vehicle = s.aircraft.occupied ? s.aircraft : s.driving;
      const [cx, , cz] = s.cameraPosition;
      return Math.abs(angle(Math.atan2(vehicle.x - cx, vehicle.z - cz) - yaw)) < .26;
    });
    return capture(name);
  }
  await begin();
  await pause();
  const { rigidWalker, ...base } = (await save()).snapshot;
  const opening = { ...base, locale: 'en', cameraDistance: 5.3, cameraPitch: -.17, velocityX: 0, velocityZ: 0 };
  const a = base.aircraft;
  if (process.env.NSK_CHARACTER_ONLY === '1') {
    const aircraft = { ...a, y: a.y + 27, occupied: true, grounded: false,
      running: true, rpm: 1, velocityZ: 4, velocityY: 0 };
    await importFile(await writeSave('airborne-occupied', { ...opening, x: aircraft.x, z: aircraft.z,
      yaw: aircraft.yaw, cameraYaw: aircraft.yaw + .51, aircraft }));
    await observe('saved pilot occupied at release height', s => s.aircraft.occupied && !s.aircraft.grounded);
  } else {
  // The ordinary save places each previously owned car in an open mapped
  // parking area. E still has to validate the door and perform the transfer.
  const ids = ['starter-car', 'ambient:1', 'ambient:2'];
  for (const [index, model] of ['2101', '2114', '21099'].entries()) {
    const id = ids[index];
    const car = { ...base.driving, vehicleId: id, model: index, steeringSide: 'left', occupied: false, speed: 0, rigid: undefined };
    const parkedCars = index ? [{ ...base.driving, z: base.driving.z - 16, occupied: false, speed: 0, rigid: undefined }] : [];
    const near = away(car, 1.62, .28);
    await importFile(await writeSave('approach-' + model, { ...opening, ...near, yaw: car.yaw,
      cameraYaw: car.yaw, driving: car, parkedCars }));
    await waitFor('ordinary driver door ' + model, () =>
      evaluate(`document.querySelector('#interact-hint').textContent.includes('Get in the car')`), 18000);
    await key('KeyE', 'e', 69);
    const controls = state => state.driving.occupied && state.driving.vehicleId === id;
    const errors = await cockpit('VAZ ' + model, controls);
    assert.equal(errors.model, index, `the rendered VAZ-${model} must use the expected model index`);
    await orbit(model + '-left-window', car.yaw - 2.47);
    await orbit(model + '-right-window', car.yaw + 2.47);
    await holdKey('KeyW', 'w', 87, () => observe(model + ' moves under ordinary throttle', s =>
      controls(s) && Math.abs(s.driving.speed) > 1.0 && s.playerPresentation.cockpit));
    const slow = process.env.NSK_DRIVER_FRAME_TEST === '1' ? await slowDriver(model,controls) : undefined;
    receipt[model] = { ...errors, ...(slow ? { slow } : {}) };
    if (!slow) await pause();
  }
  const atDoor = away(a, 2, 1.5);
  await importFile(await writeSave('helicopter-door', { ...opening, ...atDoor, yaw: a.yaw, cameraYaw: a.yaw, cameraDistance: 1.5 }));
  await waitFor('ordinary Mi-2 entry prompt', () =>
    evaluate(`document.querySelector('#interact-hint').textContent.includes('Board Mi-2')`), 18000);
  await key('KeyE', 'e', 69);
  receipt.mi2 = await cockpit('Mi-2', s => s.aircraft.occupied);
  await orbit('mi2-left-window', a.yaw - 2.45);
  await orbit('mi2-right-window', a.yaw + 2.63);
  await key('KeyI', 'i', 73);
  await observe('rotor spools normally', s => s.aircraft.rpm > .97);
  await holdKey('ShiftLeft', 'Shift', 16, () => observe('climbs into open air', s => s.aircraft.y > 31, 110000));
  await holdKey('KeyD', 'd', 68, () => observe('player remains fitted while banking', s =>
    s.aircraft.occupied && Math.abs(s.aircraft.roll) > .17 && s.playerPresentation.cockpit));
  await capture('mi2-pilot-bank');
  // Restore a full-body walking distance before E after inspecting the glass up close.
  await mouse('world', { wheel: -240 });
  await mouse('world', { wheel: -240 });
  await observe('camera has room for the full falling body', s => s.cameraDistance > 3.6);
  await holdKey('ArrowUp', 'ArrowUp', 38, () => observe('fall view includes the feet', s => s.cameraPitch > .16));
  }

  await evaluate(`(() => {
    const canvas = document.querySelector('#world');
    const samples = window.occupantBailout = [];
    const next = [0.09, 0.29, 0.50];
    const getUp = [0.1, 0.45, 0.86];
    let impact = false;
    function frame() {
      const state = window.nskProbe();
      const pose = state.playerPresentation.fall;
      const body = state.pedestrianPhysics;
      if (pose?.staged && next.length && pose.age >= next[0]) {
        next.shift();
        samples.push({ phase: 'release', pose, height: body.foot.y, image: canvas.toDataURL() });
      } else if (!impact && pose && !pose.staged && body?.mode === 'falling' && body.orientations) {
        impact = true;
        samples.push({ phase: 'native', pose, height: body.foot.y, image: canvas.toDataURL() });
      } else if (pose && body?.mode === 'rising' && getUp.length && body.age >= getUp[0]) {
        getUp.shift();
        samples.push({ phase: 'get-up', pose, height: body.foot.y, image: canvas.toDataURL() });
      } else if (impact && !pose && body?.mode === 'standing' && body.grounded) {
        samples.push({ phase: 'recovered', height: body.foot.y, image: canvas.toDataURL() });
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })()`);
  await key('KeyE', 'e', 69);
  await holdKey('KeyW','w',87, () => observe('body pitch changes while still airborne', s =>
    s.playerPresentation?.fall?.staged && s.pedestrianPhysics?.bailoutSeed?.pitch > .24, 30000));
  await capture('air-steered');
  if (output) {
    const release = await evaluate('window.occupantBailout[0]');
    if (release?.image) await writeFile(join(output,'seat-release-early.png'),Buffer.from(release.image.split(',')[1],'base64'));
  }
  await waitFor('first articulated impact', () =>
    evaluate(`window.occupantBailout.some(sample=>sample.phase==='native')`), 120000).catch(async failure => {
    const state = await probe();
    await capture('missing-articulated-impact');
    throw new Error(`${failure.message}: ${JSON.stringify({ x:state.x,z:state.z,pedestrian:state.pedestrianPhysics,
      visible:state.playerPresentation?.visible })}`,{ cause:failure });
  });
  const sequence = await waitFor('render captured contact, recovery and standing', () =>
    evaluate(`window.occupantBailout.at(-1)?.phase === 'recovered' && window.occupantBailout`), 120000).catch(async failure => {
    const state = await probe();
    const samples = await evaluate(`window.occupantBailout.map(({image,...sample})=>sample)`);
    await capture('fall-sequence-failure');
    throw new Error(`${failure.message}: ${JSON.stringify({ x:state.x,z:state.z,pedestrian:state.pedestrianPhysics,
      visible:state.playerPresentation?.visible,samples })}`,{ cause:failure });
  });
  const release = sequence.filter(sample => sample.phase === 'release');
  assert.ok(release.length >= 2 && release.at(-1).pose.age - release[0].pose.age > .15,
    JSON.stringify(sequence.map(({ image, ...sample }) => sample)));
  const spread = release.map(sample => Math.max(...sample.pose.armSpread));
  assert.ok(Math.max(...spread) - Math.min(...spread) > .28, JSON.stringify(spread));
  assert.equal(sequence.filter(sample => sample.phase === 'native').length,1);
  assert.ok(sequence.filter(sample => sample.phase === 'get-up').length >= 2);
  if (output) {
    await mkdir(output, { recursive: true });
    for (const [index, sample] of sequence.entries()) {
      const bytes = Buffer.from(sample.image.split(',')[1], 'base64');
      assert.ok(bytes.length > 5000, `WebGL frame ${index} has no visible scene`);
      await writeFile(join(output, `bailout-${index + 1}-${sample.phase}.png`), bytes);
    }
  }
  receipt.bailout = sequence.map(({ image, ...sample }) => sample);
  await observe('physical landing and standing after the fall', s => !s.aircraft.occupied &&
    s.pedestrianPhysics?.mode === 'standing' && s.pedestrianPhysics.grounded, 120000);
  await capture('bailout-recovered');
  await key('KeyC', 'c', 67);
  await observe('squat after recovery', s => s.squatting);
  await key('KeyC', 'c', 67);
  await observe('stand after squat', s => !s.squatting);
  if (output) await writeFile(join(output, 'vehicle-motion.json'), JSON.stringify(receipt, null, 2));
  console.log('Verified the moving aircraft release, native recovery and squat');
};
