import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import polygonClipping from 'polygon-clipping';
import { facadeBands, genericBuildingSurfaces, hiddenGenericBuildingIds, pitchedRoofGeometry, seriesFacadeDetails, type WallStrip } from '../../packages/render/generic-buildings';
import { districtCoverage } from '../../packages/render/district-detail';
import { polyBounds, type Building, type Point } from '../../packages/world/area';
import { HOUSING_SERIES, resolveBuildingArchetype, type EnrichedBuilding, type HousingSeriesId } from '../../packages/world/housing-series';
function packagedBuildings() {
  const dir = 'apps/web/public/world/p2';
  const read = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const manifest = read('manifest.json'), files = new Map(), records = new Map<string, Building>();
  for (const row of manifest.cells) {
    if (!files.has(row.url))
      files.set(row.url, read(row.url));
    const file = files.get(row.url);
    const layer: Building[] = file.features ? file.cells[row.id].buildings.map((i: number) => file.features.buildings[i]) : file.buildings;
    for (const b of layer)
      if (!records.has(b.id))
        records.set(b.id, b);
  }
  assert.equal(records.size, manifest.featureCounts.buildings);
  return [...records.values()];
}
// Independent X sweep over the actual emitted rectangles. It also catches
// partial matches where the two source walls used different segmentation.
function coincident(walls: WallStrip[]) {
  const edges = walls.map(w => {
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1];
    const a: Point = [w.a[0] + w.start * dx, w.a[1] + w.start * dz], b: Point = [w.a[0] + w.end * dx, w.a[1] + w.end * dz];
    return { ...w, a, b, ux: dx / w.length, uz: dz / w.length, span: (w.end - w.start) * w.length, box: polyBounds([a, b]) };
  }).sort((a, b) => a.box.minX - b.box.minX);
  let count = 0, area = 0;
  const examples: string[] = [];
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].box.minX < a.box.maxX + .025; j++) {
      const b = edges[j], h = Math.min(a.top, b.top) - Math.max(a.low, b.low);
      if (h <= .001 || b.box.minZ > a.box.maxZ + .025 || a.box.minZ > b.box.maxZ + .025)
        continue;
      if (Math.abs(a.ux * b.uz - a.uz * b.ux) > .005)
        continue;
      const x = b.a[0] - a.a[0], z = b.a[1] - a.a[1], u = x * a.ux + z * a.uz;
      const v = u + b.span * (a.ux * b.ux + a.uz * b.uz);
      const lo = Math.max(0, Math.min(u, v)), hi = Math.min(a.span, Math.max(u, v));
      if (hi - lo <= .025)
        continue;
      const distance = (t: number) => Math.abs((x + (t - u) / (v - u) * b.span * b.ux) * a.uz - (z + (t - u) / (v - u) * b.span * b.uz) * a.ux);
      if (Math.max(distance(lo), distance(hi)) > .025)
        continue;
      count++;
      area += h * (hi - lo);
      if (examples.length < 12)
        examples.push(JSON.stringify([a.index, b.index, a.a, a.b, b.a, b.b, Math.round(h * 100) / 100, Math.round((hi - lo) * 100) / 100]));
    }
  }
  return { count, squareMetres: Math.round(area * 100) / 100, examples };
}
function roofOverlap(roofs: ReturnType<typeof genericBuildingSurfaces>['roofs']) {
  const items = roofs.map(r => ({ ...r, box: polyBounds(r.rings[0]) })).sort((a, b) => a.box.minX - b.box.minX);
  let pairs = 0, overlap = 0;
  const area = (r: Point[]) => Math.abs(r.slice(1).reduce((t, p, i) => t + r[i][0] * p[1] - p[0] * r[i][1], 0) / 2);
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    for (let j = i + 1; j < items.length && items[j].box.minX < a.box.maxX - .0001; j++) {
      const b = items[j];
      if (Math.abs(a.height - b.height) > .025 || Math.min(a.box.maxZ, b.box.maxZ) - Math.max(a.box.minZ, b.box.minZ) <= .0001)
        continue;
      const common = polygonClipping.intersection(a.rings, b.rings).reduce((sum, p) => sum + area(p[0]) - p.slice(1).reduce((v, r) => v + area(r), 0), 0);
      if (common > .0001) {
        pairs++;
        overlap += common;
      }
    }
  }
  return { pairs, squareMetres: Math.round(overlap * 100) / 100 };
}
test('every published generic facade and horizontal roof has exclusive coverage', () => {
  const buildings = packagedBuildings(), hidden = hiddenGenericBuildingIds(buildings, new Set(districtCoverage.map(x => x.id)));
  const actual = genericBuildingSurfaces(buildings, hidden);
  const raw: WallStrip[] = [];
  for (const [index, b] of buildings.entries()) {
    if (hidden.has(b.id))
      continue;
    for (const r of b.rings)
      for (let i = 1; i < r.length; i++) {
        const a = r[i - 1], end = r[i], length = Math.hypot(end[0] - a[0], end[1] - a[1]);
        if (length)
          raw.push({ a, b: end, length, index, id: b.id, part: Boolean(b.part), kind: b.kind, start: 0, end: 1, low: b.baseHeight, top: b.height + .17, base: b.baseHeight, height: b.height });
      }
  }
  const previous = coincident(raw), after = coincident(actual.walls);
  const previousRoofs = roofOverlap(buildings.flatMap((b, index) => hidden.has(b.id) ? [] : [{ rings: b.rings, index, height: b.height + .17 }]));
  const afterRoofs = roofOverlap(actual.roofs);
  assert.ok(previous.count > 0);
  assert.equal(after.count, 0, JSON.stringify(after));
  assert.equal(afterRoofs.pairs, 0, JSON.stringify(afterRoofs));
  for (const wall of actual.walls) {
    const bands = facadeBands(wall);
    assert.ok(bands.length);
    assert.ok(Math.abs(bands[0].lo - wall.low) < .00001);
    assert.ok(Math.abs(bands.at(-1)!.hi - wall.top) < .00001);
    for (let i = 1; i < bands.length; i++)
      assert.ok(Math.abs(bands[i - 1].hi - bands[i].lo) < .00001);
  }
  const roofsFor = (id: string) => actual.roofs.filter(r => buildings[r.index].id === id).map(r => Math.round(r.height * 100) / 100);
  assert.deepEqual(roofsFor('relation/17788946'), []);
  assert.deepEqual(roofsFor('relation/17788947'), [50.37]);
  assert.deepEqual(roofsFor('relation/17788948'), [6.57]);
  assert.deepEqual(roofsFor('way/52498758'), [16.17]);
  assert.deepEqual(roofsFor('way/1076367574'), [3.37]);
  console.log('Generic shell census', JSON.stringify({
    buildings: buildings.length, sourceParts: buildings.filter(b => b.part).length,
    rawWallEdges: raw.length, exteriorStrips: actual.walls.length, roofPolygons: actual.roofs.length,
    previous: { count: previous.count, squareMetres: previous.squareMetres }, after: { count: after.count, squareMetres: after.squareMetres }, previousRoofs, afterRoofs
  }));
});
test('courtyards, raised parts, exposed storeys and window UVs survive clipping', () => {
  const rect = (x: number, z: number, w: number, d: number): Point[] => [[x, z], [x + w, z], [x + w, z + d], [x, z + d], [x, z]];
  const shape = (id: string, rings: Point[][], height: number, baseHeight = 0, part = false): Building => ({ id, rings, height, baseHeight, part, kind: 'yes' });
  const walls = genericBuildingSurfaces([
    shape('courtyard', [rect(0, 0, 20, 16), rect(7, 4, 6, 7)], 16),
    shape('raised-part', [rect(0, 0, 5, 16)], 18, 4, true),
    shape('short-adjoining', [rect(8, -4, 6, 4)], 5),
  ]).walls;
  assert.ok(walls.filter(w => w.index === 1).every(w => w.low >= 4));
  assert.ok(walls.some(w => w.index === 0 && [7, 13].includes(w.a[0]) && w.a[0] === w.b[0]), 'the inner courtyard remains open');
  const split = walls.filter(w => w.index === 0 && w.a[1] === 0 && w.b[1] === 0 && w.low > 5 && w.low < 6);
  assert.ok(split.length);
  assert.ok(split.flatMap(facadeBands).some(b => b.kind === 'wall' && b.u0 > 0 && b.v0 > 0), 'UVs remain on the original wall grid');
});
test('legacy square and metro-exit pocket also emit one exterior skin', () => {
  const hidden = new Set(districtCoverage.map(x => x.id));
  for (const name of ['lenin-square.json', 'p3/metro-krasnyi-6.json']) {
    const buildings: Building[] = JSON.parse(fs.readFileSync(path.join('apps/web/public/world', name), 'utf8')).buildings;
    const result = genericBuildingSurfaces(buildings, hiddenGenericBuildingIds(buildings, hidden));
    assert.ok(result.walls.length && result.roofs.length);
    assert.equal(coincident(result.walls).count, 0, name);
    assert.equal(roofOverlap(result.roofs).pairs, 0, name);
  }
});

test('housing series archetypes, OSM roof shapes, materials, colours, and procedural details resolve cleanly', () => {
  const slab: Point[] = [[0, 0], [45, 0], [45, 14], [0, 14], [0, 0]];
  const expectedSeries: HousingSeriesId[] = [
    '1-468', '1-447', '1-464', '111-97', 'stalinka', 'khrushchyovka', 'brezhnevka', 'modern-monolith',
  ];
  for (const id of expectedSeries) {
    assert.ok(HOUSING_SERIES[id]);
    const b: EnrichedBuilding = {
      id: 'way/999001', kind: 'apartments', rings: [slab], height: 16, baseHeight: 0, levels: 5, seriesGroup: id,
    };
    const arch = resolveBuildingArchetype(b);
    assert.equal(arch.series, id);
    const details = seriesFacadeDetails(b, arch, 0, 16);
    assert.ok(details.length > 0, `expected facade details for ${id}`);
  }

  // Era + material + levels inference when seriesGroup is omitted
  const stalinka = resolveBuildingArchetype({
    id: 'way/999002', kind: 'apartments', rings: [slab], height: 14, baseHeight: 0, levels: 4, startDate: '1952',
  });
  assert.equal(stalinka.series, 'stalinka');
  assert.equal(stalinka.roofShape, 'hipped');

  const brickKhrush = resolveBuildingArchetype({
    id: 'way/999003', kind: 'apartments', rings: [slab], height: 14, baseHeight: 0, levels: 5,
    startDate: '1965', buildingMaterial: 'brick',
  });
  assert.equal(brickKhrush.series, '1-447');
  assert.equal(brickKhrush.material, 'brick');

  const explicitOverrides = resolveBuildingArchetype({
    id: 'way/999004', kind: 'house', rings: [slab], height: 7, baseHeight: 0, levels: 2,
    roofShape: 'gabled', buildingColour: '#cc8866', buildingMaterial: 'plaster',
  });
  assert.equal(explicitOverrides.roofShape, 'gabled');
  assert.equal(explicitOverrides.material, 'plaster');
  assert.ok(Math.abs(explicitOverrides.wallTint[0] - 0xcc / 255) < .005);

  const gabled = pitchedRoofGeometry([slab], 14, explicitOverrides.roofRiseM, 'gabled');
  assert.equal(gabled.roofTris.length, 4);
  assert.equal(gabled.gableTris.length, 2);

  const hipped = pitchedRoofGeometry([slab], 14, 2.5, 'hipped');
  assert.equal(hipped.roofTris.length, 6);
  assert.equal(hipped.gableTris.length, 0);
});
