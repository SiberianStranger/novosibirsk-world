const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Vite copies its entire public directory. Review additions before they reach an artifact.
const publicFiles = [
  'licenses/Apache-2.0.txt',
  'licenses/credits.html',
  'licenses/jolt-vehicle.txt',
  'licenses/three-MIT.txt',
  'licenses/polygon-clipping.txt',
  'people/NOTICE.txt',
  'people/civilian.glb',
  'rail-stock/NOTICE.txt',
  'rail-stock/tvz-61-4447.glb',
  'people/mature/CREDITS.txt',
  'people/mature/locomotion.json',
  'people/mature/street-atlas.jpg',
  'people/mature/street-lod0.glb',
  'people/mature/street-lod1.glb',
  'people/mature/street-lod2.glb',
  'scenery/NOTICE.txt',
  'scenery/cars/NOTICE.txt',
  'scenery/cars/vaz-2101.glb',
  'scenery/cars/vaz-2114.glb',
  'scenery/cars/vaz-21099.glb',
  'scenery/trams/NOTICE.txt',
  'scenery/trams/ktm5.glb',
  'scenery/centre/arcade-ashlar.jpg',
  'scenery/centre/arcade-clinic-letters.png',
  'scenery/centre/arcade-studio-letters.png',
  'scenery/centre/bank-return.jpg',
  'scenery/centre/bank.jpg',
  'scenery/centre/coop-avenue.jpg',
  'scenery/centre/coop-lettering.png',
  'scenery/centre/coop-plaster.jpg',
  'scenery/centre/coop-store-glazing.jpg',
  'scenery/centre/opera-lettering.png',
  'scenery/centre/coop-square.jpg',
  'scenery/centre/hall-ashlar.jpg',
  'scenery/centre/hall-front.jpg',
  'scenery/centre/hall-side.jpg',
  'scenery/centre/kiosk-menu.jpg',
  'scenery/centre/kiosk-roundel.jpg',
  'scenery/centre/oblast-flag.png',
  'scenery/centre/oriel-a-centre-right.jpg',
  'scenery/centre/oriel-a-front.jpg',
  'scenery/centre/oriel-a-left.jpg',
  'scenery/centre/oriel-a-right.jpg',
  'scenery/centre/oriel-s-front.jpg',
  'scenery/centre/oriel-s-left.jpg',
  'scenery/centre/oriel-s-right.jpg',
  'scenery/centre/telecom.jpg',
  'scenery/centre/university-ashlar.jpg',
  'scenery/centre/university-end.jpg',
  'scenery/centre/university-front.jpg',
  'scenery/asphalt.jpg',
  'scenery/city-hall-details.webp',
  'scenery/city-hall-stone.webp',
  'scenery/coop-pharmacy-door.jpg',
  'scenery/coop-tall-light.jpg',
  'scenery/grass.jpg',
  'scenery/kalinina-book-east.jpg',
  'scenery/kalinina-book-west.jpg',
  'scenery/kalinina-cafe-sign.jpg',
  'scenery/kalinina-cafe-slats.jpg',
  'scenery/metro-platform-stone.webp',
  'scenery/metro-torch-frieze.webp',
  'scenery/nsk-brick.webp',
  'scenery/paving.jpg',
  'scenery/park-branches.webp',
  'scenery/park-crown.webp',
  'scenery/opera-sheet-roofs.webp',
  'scenery/plaza-bond.webp',
  'scenery/plaza-slabs.webp',
  'scenery/sky.jpg',
  'scenery/square-stone.jpg',
  'scenery/square-facades.webp',
  'scenery/station-court-stone.webp',
  'scenery/trade-house-metro.webp',
  'scenery/university-sign.webp',
  'scenery/trade-house-facade.webp',
  'scenery/tree-1.png',
  'scenery/tree-2.png',
  'scenery/waterfront-paving.webp',
  'vegetation/NOTICE.txt',
  'vegetation/fir-atlas.png',
  'vegetation/fir.glb',
  'world/attribution.md',
  'world/lenin-square.json',
  'world/region/manifest.json',
  'world/oblast/catalog.json',
  'world/p2/attribution.md',
  'world/p2/driving.json',
  'world/p2/driving-surface.json',
  'world/p2/manifest.json',
  'world/p2/packs/east.json',
  'world/p2/packs/north.json',
  'world/p2/packs/river-approach.json',
  'world/p2/packs/river-bank.json',
  'world/p2/packs/west-north.json',
  'world/p2/packs/west-south.json',
  'world/p3/attribution.md',
  'world/p3/manifest.json',
  'world/p3/metro-krasnyi-6.json',
  'world/p3/transit.json',
  'world/rail-058/network.json.gz',
  'world/transit/network.json',
  'world/transit/north-corridor.json',
];
for (let x = -3; x < 3; x++) {
  for (let z = -6; z < 3; z++) publicFiles.push(`world/p2/cells/c${x}_${z}.json`);
}

const [mode, root, manifestPath] = process.argv.slice(2);
const commit = process.env.GITHUB_SHA;
assert.ok(mode === 'capture' || mode === 'verify', 'Expected capture or verify');
assert.match(commit ?? '', /^[a-f0-9]{40}$/);
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const district = readJson('world/p2/manifest.json');
if (district.cells.some(cell => cell.iz < -7)) {
  publicFiles.push('world/p2/packs/north-gagarin.json', 'world/p2/packs/north-kalinina.json');
}
const regional = readJson('world/region/manifest.json');
assert.equal(regional.tileSize, 2048);
assert.equal(regional.crs, 'EPSG:32644');
assert.equal(regional.terrainSource.sourceProduct, 'glo30');
const regionalHashes = new Map();
const aerialIndex = 'world/aerial/index.json';
publicFiles.push(aerialIndex);
const aerial = readJson(aerialIndex);
assert.equal(aerial.schemaVersion, 3);
assert.equal(aerial.step, 512);
assert.equal(aerial.cells, 64);
assert.ok(Array.isArray(aerial.pages) && aerial.pages.length > 0 && aerial.pages.length <= 350);
for (const [name, file] of [['region', 'world/region/manifest.json'], ['p2', 'world/p2/manifest.json'],
  ['oblast', 'world/oblast/catalog.json']]) {
  const hash = createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
  assert.equal(aerial.sourceSHA256?.[name], hash, 'Aerial overview source ' + name);
}
const overviewAddresses = new Set();
for (const [x, z, hash] of aerial.pages) {
  assert.ok(Number.isSafeInteger(x) && Number.isSafeInteger(z));
  assert.match(hash, /^[a-f0-9]{64}$/);
  const address = `${x}/${z}`;
  assert.ok(!overviewAddresses.has(address), 'Duplicate aerial overview address ' + address);
  overviewAddresses.add(address);
  const file = 'world/aerial/q' + x + '_' + z + '.' + hash.slice(0, 16) + '.bin';
  assert.ok(!regionalHashes.has(file));
  regionalHashes.set(file, hash);
  publicFiles.push(file);
}
for (const tile of regional.tiles) {
  assert.match(tile.id, /^r-?\d+_-?\d+$/);
  assert.equal(tile.id, 'r' + tile.ix + '_' + tile.iz);
  for (const [folder, url, hash] of [
    ['geometry', tile.url, tile.sha256], ['terrain', tile.terrainUrl, tile.terrainSha256],
  ]) {
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.equal(url, folder + '/' + tile.id + '.' + hash.slice(0,16) + '.bin');
    const file = 'world/region/' + url;
    assert.ok(!regionalHashes.has(file));
    regionalHashes.set(file, hash);
    publicFiles.push(file);
  }
}
const oblast = readJson('world/oblast/catalog.json');
assert.equal(oblast.tileSize, 2048);
assert.equal(oblast.pageSpan, 8);
let indexedMembers = 0;
for (const [px,pz,mask,hash] of oblast.pages) {
  assert.ok(Number.isSafeInteger(px) && Number.isSafeInteger(pz));
  assert.match(mask, /^[a-f0-9]{16}$/);
  assert.match(hash, /^[a-f0-9]{64}$/);
  const base = 'world/oblast/pages/p' + px + '_' + pz + '.';
  const index = base + hash.slice(0,16) + '.json';
  const pack = readJson(index);
  assert.match(pack.packSha256, /^[a-f0-9]{64}$/);
  const data = base + pack.packSha256.slice(0,16) + '.bin';
  publicFiles.push(index, data);
  regionalHashes.set(index, hash);
  regionalHashes.set(data, pack.packSha256);
  indexedMembers += pack.tiles.length;
}
assert.equal(indexedMembers, oblast.tileCount);
const allowed = new Set(publicFiles);
const files = {};

function inventory(directory, prefix = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    const name = prefix + entry.name;
    if (entry.isDirectory()) {
      inventory(filename, name + '/');
    } else {
      assert.ok(entry.isFile(), `Unexpected filesystem entry ${name}`);
      assert.ok(
        name === 'index.html' || allowed.has(name) ||
        /^assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]+\.(?:js|css)$/.test(name),
        `Web file is outside the release allowlist: ${name}`,
      );
      const contents = fs.readFileSync(filename);
      assert.ok(contents.length, `Empty web file: ${name}`);
      files[name] = createHash('sha256').update(contents).digest('hex');
    }
  }
}

inventory(root);
for (const [name, sha] of regionalHashes) assert.equal(files[name], sha, 'Regional checksum ' + name);
for (const name of ['index.html', ...publicFiles]) {
  assert.ok(files[name], `Missing web file: ${name}`);
}
const packages = new Map();
for (const { id, url } of district.cells) {
  const ids = packages.get(`world/p2/${url}`) ?? [];
  ids.push(id);
  packages.set(`world/p2/${url}`, ids);
}
const expectedFiles = publicFiles.filter((name) => /^world\/p2\/(?:cells|packs)\//.test(name));
assert.deepEqual([...packages.keys()].sort(), expectedFiles.sort());
for (const [url, ids] of packages) {
  const payload = readJson(url);
  if (url.startsWith('world/p2/packs/')) {
    assert.equal(payload.schemaVersion, 2);
    assert.equal(payload.sourceSha256, district.source.sha256);
    assert.deepEqual(Object.keys(payload.cells).sort(), ids.sort());
    for (const id of ids) {
      assert.equal(payload.cells[id].id, id);
      for (const layer of ['buildings', 'surfaces', 'roads', 'paths', 'points']) {
        assert.ok(payload.cells[id][layer].every(index => Number.isInteger(index) &&
          index >= 0 && index < payload.features[layer].length), `bad feature reference in ${id}`);
      }
    }
  } else {
    assert.deepEqual(ids, [payload.id]);
  }
}
assert.equal(district.driving, 'driving.json');
assert.ok(readJson('world/p2/driving.json').edges.length > 0, 'P2 road graph is empty');
assert.equal(district.runtimeRoads, 'driving-surface.json');
const pavement = readJson('world/p2/driving-surface.json');
assert.equal(pavement.schemaVersion, 1);
assert.equal(pavement.sourceSha256, district.source.sha256);
assert.ok(pavement.segments.length > 0 && pavement.segments.every(segment =>
  segment.length === 5 && segment.every(Number.isFinite) && segment[4] > 0), 'P2 runtime road data is invalid');
const transit = readJson('world/p3/manifest.json');
assert.equal(transit.transit, 'transit.json');
assert.deepEqual(transit.streetPockets.map(({ url }) => url), ['metro-krasnyi-6.json']);
for (const pocket of transit.streetPockets) {
  assert.equal(files[`world/p3/${pocket.url}`], pocket.sha256, 'P3 street pocket changed');
}
const routes = readJson('world/p3/transit.json');
for (const mode of ['bus', 'metro']) {
  assert.equal(routes[mode].stops.length, 2);
  assert.ok(routes[mode].path.length > 1, `P3 ${mode} path is empty`);
}
const code = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const extension of ['js', 'css']) {
  const pattern = new RegExp(`(?:src|href)="\\./(assets/[^"]+\\.${extension})"`);
  const entry = code.match(pattern)?.[1];
  assert.ok(files[entry], `Missing relative Vite ${extension} entry in index.html`);
}
const report = { commit, files: Object.fromEntries(Object.entries(files).sort()) };
if (mode === 'capture') fs.writeFileSync(manifestPath, JSON.stringify(report, null, 2) + '\n');
else assert.deepEqual(report, JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
console.log(`Verified ${Object.keys(files).length} web files for ${commit}`);
