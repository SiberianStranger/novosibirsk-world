import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { buildingUseEpoch, classifyBuilding, visualUses } from '../packages/world/building-use';
import { createGenericWindowLighting, genericWindowAddress, genericWindowFraction,
  markGenericWindowMaterial } from '../packages/render/weather/generic-window-lighting';

test('historical use remains unknown for modern/form-only kinds and separately retains a visual profile', () => {
  const house = classifyBuilding('way/987654321@2~west', 'apartments');
  assert.equal(house.canonicalId, 'way/987654321');
  assert.equal(house.usage, 'unknown');
  assert.equal(house.upper, 'home');
  assert.equal(house.epoch, null);
  assert.equal(classifyBuilding('way/987654322', 'apartments', true).upper, 'unknown');
  const mixed = classifyBuilding('way/52078698', 'apartments');
  assert.equal(mixed.usage, 'mixed');
  assert.equal(mixed.upper, 'home');
  assert.equal(mixed.ground, 'retail');
  assert.equal(mixed.epoch, buildingUseEpoch);
  assert.equal(classifyBuilding('way/53454472', 'school').upper, 'school');
  assert.equal(classifyBuilding('way/79883844', 'yes').upper, 'dormitory');
  assert.equal(classifyBuilding('way/987654323', 'hotel').upper, 'lodging');
  assert.equal(classifyBuilding('way/987654324', 'industrial').upper, 'industrial');
});

test('window addressing survives tile aliases and uses distinct edges, curves wrap smoothly', () => {
  assert.deepEqual(genericWindowAddress('way/132', 'apartments', false, [5, 3], [11, 3]),
    genericWindowAddress('way/132~west', 'apartments', false, [6, 3], [9, 3]));
  assert.notEqual(genericWindowAddress('way/132', 'apartments', false, [5, 3], [11, 3])[2],
    genericWindowAddress('way/132', 'apartments', false, [5, 4], [11, 4])[2]);
  assert.ok(genericWindowFraction('home', 1200) > genericWindowFraction('home', 120) * 4);
  assert.equal(genericWindowFraction('dark', 1200), 0);
  for (const profile of visualUses) {
    assert.equal(genericWindowFraction(profile, 0), genericWindowFraction(profile, 1440));
    assert.ok(Math.abs(genericWindowFraction(profile, 1440 - .01) - genericWindowFraction(profile, 0)) < .001);
  }
});

test('generic shader preserves upstream compile hooks, shares uniforms and disables emission by day', () => {
  const material = markGenericWindowMaterial(new T.MeshLambertMaterial());
  let upstream = 0;
  material.onBeforeCompile = () => { upstream++; };
  const lighting = createGenericWindowLighting();
  lighting.register(material);
  lighting.register(material);
  const unmarked = new T.MeshLambertMaterial();
  lighting.register(unmarked);
  const fake = {
    vertexShader: '#include <project_vertex>',
    fragmentShader: '#include <emissivemap_fragment>',
    uniforms: {} as Record<string, { value: number | Float32Array }>,
  };
  material.onBeforeCompile(fake as never, null as never);
  assert.equal(upstream, 1);
  assert.ok(fake.vertexShader.includes('buildingWindow'));
  assert.ok(fake.fragmentShader.includes('transmission'));
  lighting.update(1200, true, -12);
  assert.ok(lighting.stats().strength > .8);
  assert.equal(lighting.stats().materials, 1);
  lighting.update(700, true, 25);
  assert.equal(fake.uniforms.genericWindowStrength.value, 0);
  lighting.update(1200, false, -12);
  assert.equal(fake.uniforms.genericWindowStrength.value, 0);
});

test('compact shipped footprint inventory accounts for every canonical object', () => {
  const root = 'data/catalogs/';
  const report = JSON.parse(readFileSync(root + 'building-use-coverage.json', 'utf-8'));
  const packed = readFileSync(root + report.binary.file);
  assert.equal(createHash('sha256').update(packed).digest('hex'), report.binary.sha256);
  assert.equal(packed.length, report.binary.bytes);
  const bin = gunzipSync(packed);
  assert.equal(bin.subarray(0, 6).toString(), 'NSKBU1');
  let cursor = 6;
  function take() {
    let result = 0;
    for (let shift = 0; shift < 53; shift += 7) {
      const b = bin[cursor++];
      assert.ok(b !== undefined);
      result += (b & 127) * 2 ** shift;
      if (b < 128) return result;
    }
    assert.fail('Malformed varint');
  }
  const counters = [0, 0, 0, 0];
  function accept(code: number) {
    assert.ok((code >> 2 & 15) < visualUses.length && (code >> 6) < visualUses.length);
    counters[code & 3]++;
  }
  for (let group = 0; group < 2; group++) {
    const n = take();
    for (let i = 0; i < n; i++) {
      assert.ok(take() > 0, 'IDs rise strictly within each namespaces');
      accept(take());
    }
  }
  const synthetic = take();
  for (let i = 0; i < synthetic; i++) {
    const bytes = take();
    cursor += bytes;
    accept(take());
  }
  assert.equal(cursor, bin.length);
  assert.equal(counters.reduce((a, b) => a + b, 0), report.objects);
  assert.deepEqual(counters, ['unknown', 'residential', 'nonresidential', 'mixed'].map(k => report.historicalUsage[k] ?? 0));
});

test('2GIS directory and ground-floor retail enrich visual profiles while keeping historical usage unknown', () => {
  const mixedStorefront = classifyBuilding('way/860290499', 'apartments');
  assert.equal(mixedStorefront.usage, 'unknown');
  assert.equal(mixedStorefront.upper, 'home');
  assert.equal(mixedStorefront.ground, 'retail');
  assert.equal(mixedStorefront.epoch, null);

  const dirOffice = classifyBuilding('way/487629733', 'yes');
  assert.equal(dirOffice.usage, 'unknown');
  assert.equal(dirOffice.upper, 'office');

  const partRetained = classifyBuilding('way/860290499', 'apartments', true);
  assert.equal(partRetained.upper, 'unknown');
  assert.equal(partRetained.ground, 'unknown');

  const report = JSON.parse(readFileSync('data/catalogs/building-use-coverage.json', 'utf-8'));
  assert.ok(report.mixedVisualStorefrontCount >= 3000);
  assert.ok(report.estimatedOrHistoricalGroundProfile.retail >= 10000);
  assert.ok(report.corroboratedVisualEvidence.directoryUpper >= 50000);

  const tsSource = readFileSync('packages/world/building-use.ts', 'utf-8');
  assert.equal(/[А-Яа-яЁё]/.test(tsSource), false, 'building-use.ts must contain zero Cyrillic raw 2GIS strings');
});
