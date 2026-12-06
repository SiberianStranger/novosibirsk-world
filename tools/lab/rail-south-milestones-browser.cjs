const assert = require('node:assert/strict');
const milestones = require('../../tests/fixtures/rail-south-berths.json');

module.exports = async function check({ begin, pause, save, writeSave, importFile, probe, waitFor, capture, key, resize }) {
  await resize(768,512);
  await begin();
  await pause();
  const { rigidWalker, vehicleDeck, rail, tramRide, ...base } = (await save()).snapshot;
  const selected = process.env.NSK_RAIL_MILESTONE;
  const cases = milestones.filter(item=>!selected || item.destination===selected);
  assert.ok(cases.length);
  for (const { destination, checkpoint } of cases) {
    const label = destination === 'Бердск' ? 'berdsk' : 'iskitim';
    const platform = label === 'berdsk' ? 'way/55562050' : 'way/159071699';
    await importFile(await writeSave(label+'-moving-approach', { ...base, ...checkpoint, velocityX:0, velocityZ:0 }));
    const moving = await waitFor('restored moving approach to '+destination,async()=>{
      const { railRide, railCarVisible } = await probe();
      return railRide?.train.speed > .1 && railCarVisible && railRide;
    },60_000);
    assert.equal(moving.car.id,checkpoint.rail.rider.carId);
    assert.equal(moving.train.next?.name,destination);
    await capture(label+'-approach');
    const stopped = await waitFor('the ordinary train reaches '+destination,async()=>{
      const { railRide } = await probe();
      assert.equal(railRide?.car.id,moving.car.id);
      return railRide.train.stop?.name === destination && railRide.canExit && railRide;
    },240_000);
    assert.equal(stopped.train.stop.platformId,platform);
    assert.ok(stopped.train.distance > moving.train.distance);
    await capture(label+'-car-door');
    await key('KeyE','e',69);
    let latest;
    const landing = await waitFor('ordinary E alights onto '+destination,async()=>{
      const state=await probe();
      const {railRide,railStandingPlatform,pedestrianPhysics,walkingFeet,walkingGround,x,z,tick,phase}=state;
      latest={x,z,tick,phase,walkingFeet,walkingGround,railStandingPlatform,grounded:pedestrianPhysics?.grounded,
        car:railRide?.car.id,ride:railRide?.rider,doors:railRide?.car.doors,doorSeconds:railRide?.car.doorSeconds};
      return !state.railRide && state.railStandingPlatform === platform && pedestrianPhysics?.grounded && state;
    },90_000).catch(async error=>{
      console.error('RAIL_EXIT_BLOCKED '+JSON.stringify({ destination, platform, ...latest }));
      await capture(label+'-alight-blocked');
      throw error;
    });
    await capture(label+'-platform');
    console.log('RAIL_PLATFORM_EXIT '+JSON.stringify({ destination, platform, car:moving.car.id,
      approachSpeed:moving.train.speed, approachDistance:stopped.train.distance-moving.train.distance,
      x:landing.x, z:landing.z, y:landing.walkingFeet }));
    await pause();
  }
};
