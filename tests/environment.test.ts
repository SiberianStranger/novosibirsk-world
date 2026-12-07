import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector3 } from 'three';
import { defaultEnvironment, environmentQuality, normalizeEnvironment, solarPosition, wrapMinute } from '../packages/render/weather/environment-state';
import { createWeatherParticles } from '../packages/render/weather/particles';

test('the summer solar axis moves east to west across the southern sky', () => {
  const dawn = solarPosition(5 * 60 + 15), noon = solarPosition(13 * 60 + 30), dusk = solarPosition(21 * 60 + 50);
  assert.ok(dawn.azimuth > 35 && dawn.azimuth < 80 && dawn.altitude > -5 && dawn.altitude < 8);
  assert.ok(noon.azimuth > 175 && noon.azimuth < 187 && noon.altitude > 54 && noon.altitude < 59);
  assert.ok(dusk.azimuth > 280 && dusk.azimuth < 320 && dusk.altitude > -5 && dusk.altitude < 8);
  assert.ok(solarPosition(75).altitude < -11);
  for (const point of [dawn, noon, dusk])
    assert.ok(Math.abs(Math.hypot(point.east, point.up, point.south) - 1) < 1e-12);
});

test('environment defaults and typed settings preserve phase across midnight', () => {
  assert.deepEqual(normalizeEnvironment({}), defaultEnvironment);
  assert.equal(wrapMinute(1440.5), .5);
  assert.equal(wrapMinute(-.5), 1439.5);
  const fallback = { minuteOfDay: 1250, mode: 'cloudy', quality: 'low', running: false } as const;
  assert.deepEqual(normalizeEnvironment({ minuteOfDay: Infinity }, fallback), fallback);
  assert.equal(normalizeEnvironment({ minuteOfDay: 1450, mode: 'rain', running: false }).minuteOfDay, 10);
});

test('environment tiers cap the number of shadow passes and particles', () => {
  for (const tier of Object.values(environmentQuality)) {
    assert.ok(tier.spotMaps <= 2 && tier.spotMaps <= tier.spots);
    assert.ok(tier.spots <= 4 && tier.rain <= 1000 && tier.wisps <= 240);
    assert.ok(tier.sunMap <= 1536 && tier.sunHz <= 12);
  }
});

test('moving car and bus poses feed a bounded pool and weather clears the right particles', () => {
  const particles = createWeatherParticles(new Scene());
  const camera = new Vector3(0, 2, 2);
  const vehicles = [
    { id: 'test/car', x: 0, y: 0, z: 0, yaw: Math.PI, speed: 8, dusty: true },
    { id: 'test/bus', x: 5, y: 0, z: -2, yaw: 0, speed: 5, bus: true },
  ];
  const update = (rain: number, outdoor = true) => particles.draw(
    camera, 1 / 30, outdoor, rain, 1, 540, 250, 80, vehicles, [],
  );
  for (let i = 0; i < 45; i++) update(0);
  const dry = particles.stats();
  assert.ok(dry.dustWisps > 0 && dry.exhaustWisps > 0);
  assert.equal(dry.sprayWisps, 0);
  assert.ok(dry.wisps <= 80);
  for (let i = 0; i < 100; i++) update(1);
  const wet = particles.stats();
  assert.equal(wet.rainStrokes, 250);
  assert.equal(wet.dustWisps, 0);
  assert.ok(wet.sprayWisps > 0);
  assert.ok(wet.exhaustWisps > 0);
  assert.ok(wet.wisps <= 80);
  update(1, false);
  assert.deepEqual(particles.stats(), { rainStrokes: 0, wisps: 0, dustWisps: 0, exhaustWisps: 0, sprayWisps: 0 });
});
