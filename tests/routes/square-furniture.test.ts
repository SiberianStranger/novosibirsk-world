import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { makeSquarePerimeter } from '../../packages/render/square-perimeter';
import { createStopShelters } from '../../packages/render/stop-shelters';
import { makePlazaLandscape } from '../../packages/render/plaza-landscape';
import { makeOperaStreetDetails } from '../../packages/render/opera-street-details';
import { StreetMap } from '../../packages/world/area';

test('Bulgarian House arcade clears the mapped terrace crossing and retains its lintel and piers', () => {
  const cell = JSON.parse(readFileSync('apps/web/public/world/p2/cells/c-1_-1.json', 'utf8'));
  const loader = {load: () => new T.Texture()} as T.TextureLoader;
  const tower = makeSquarePerimeter(cell, loader).find(building => building.id === 'way/164581843')!;
  tower.mass.updateMatrixWorld();
  const start = new T.Vector2(-97.84, -230.11);
  const along = new T.Vector2(-60.05, -216.68).sub(start).normalize();
  const normal = new T.Vector3(-along.y, 0, along.x);
  function intersects(offset: number, height: number) {
    const p = start.clone().addScaledVector(along, offset);
    const origin = new T.Vector3(p.x, height, p.y).addScaledVector(normal, -1.5);
    return new T.Raycaster(origin, normal, .01, 3).intersectObject(tower.mass, true).length > 0;
  }
  for (const along of [5.8, 6.644, 7.4]) assert.equal(intersects(along, 1.7), false);
  assert.ok(intersects(6.644, 4.05));
  assert.ok(intersects(3.30, 1.7));
});

test('stop furniture faces the road, leaves the curb free, shifts around entrances and unloads', () => {
  const shelters = createStopShelters([
    {id:'a', kind:'bus_stop', position:[0,2], shelter:false},
    {id:'b', kind:'tram_stop', position:[15,-2], shelter:true},
    {id:'c', kind:'platform', position:[600,0]},
  ]);
  const roads = [
    {id:'road', kind:'primary', points:[[-32,0],[32,0]] as [number,number][], width:8},
    {id:'distant-road', kind:'secondary', points:[[580,0],[630,0]] as [number,number][], width:6},
  ];
  const ground = () => .24;
  shelters.update(0,0,roads,ground, x => Math.abs(x) < .9);
  assert.equal(shelters.placements.length,2);
  for (const placement of shelters.placements) {
    assert.ok(Math.abs(placement.benchZ) >= 6.29);
    assert.ok(placement.benchZ * Math.cos(placement.yaw) < 0);
    assert.equal(placement.groundY,.24);
    assert.equal(placement.obstacles.length,4);
  }
  const first = shelters.placements.find(stop => stop.id === 'a')!;
  assert.ok(Math.abs(first.benchX) >= 4.1);
  assert.equal(first.mappedShelter,false);
  shelters.update(0,0,roads,ground, () => true);
  assert.equal(shelters.placements.length,0);
  assert.deepEqual([...shelters.unplaced].sort(),['a','b']);
  shelters.update(600,0,roads,ground);
  assert.deepEqual(shelters.placements.map(stop => stop.id),['c']);
  shelters.dispose();
  assert.equal(shelters.group.children.length,0);
});

test('Theatre Square landscape and central street fittings stay off roadway asphalt and batch cleanly', t => {
  const world = JSON.parse(readFileSync('apps/web/public/world/lenin-square.json', 'utf8'));
  const map = new StreetMap(world);
  const plaza = makePlazaLandscape(world);
  const fittings = makeOperaStreetDetails(world, map);
  assert.ok(plaza.children.length >= 6 && plaza.children.length <= 8);
  assert.ok(fittings.children.length >= 8 && fittings.children.length <= 12);

  // Verify no vertical street post/rail/pavilion triangle sits above roadway asphalt (y > 0.28 m).
  for (const child of fittings.children as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]) {
    const pos = child.geometry.getAttribute('position');
    assert.ok(pos.count > 0);
    if (child.material.name === 'Central crossing paint') {
      assert.equal(child.castShadow, false);
      continue;
    }
    const idx = child.geometry.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const a = new T.Vector3().fromBufferAttribute(pos, idx.getX(i));
      const b = new T.Vector3().fromBufferAttribute(pos, idx.getX(i + 1));
      const c = new T.Vector3().fromBufferAttribute(pos, idx.getX(i + 2));
      const mx = (a.x + b.x + c.x) / 3, my = (a.y + b.y + c.y) / 3, mz = (a.z + b.z + c.z) / 3;
      if (my > 0.35) {
        assert.notEqual(map.ground(mx, mz), 'asphalt', `vertical street prop (${child.material.name}) over asphalt at ${mx.toFixed(1)},${mz.toFixed(1)}`);
      }
    }
  }
  const lampMesh = fittings.children.find(c => (c as T.Mesh<T.BufferGeometry, T.Material>).material.name === 'Central park post lamp glass') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  assert.ok(lampMesh && lampMesh.material.userData.nightEmission > 1);
  t.diagnostic(JSON.stringify({ plazaMeshes: plaza.children.length, fittingMeshes: fittings.children.length }));
});
